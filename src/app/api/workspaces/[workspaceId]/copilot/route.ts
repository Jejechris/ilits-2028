import { NextResponse } from "next/server";
import { can, positionLabels } from "@/modules/access/policy";
import { resolveApiWorkspace } from "@/modules/access/server";
import { askCopilot } from "@/modules/copilot/gemini";
import type { CopilotContext, CopilotSubEventSummary } from "@/modules/copilot/types";

const NO_STORE_HEADERS = { "Cache-Control": "private, no-store" };

function jsonResponse(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: NO_STORE_HEADERS });
}

export async function POST(
  request: Request,
  context: { params: Promise<{ workspaceId: string }> },
) {
  const { workspaceId } = await context.params;
  const resolved = await resolveApiWorkspace(workspaceId);
  if (!resolved.ok) {
    return jsonResponse({ error: resolved.error }, resolved.status);
  }
  const { supabase, membership, context: workspaceContext } = resolved;

  if (!can(membership, workspaceId, "copilot.ask")) {
    return jsonResponse({ error: "AI Copilot tidak tersedia." }, 403);
  }

  const body = (await request.json().catch(() => null)) as { question?: string } | null;
  const question = (body?.question ?? "").trim();
  if (!question || question.length > 500) {
    return jsonResponse({ error: "Pertanyaan wajib diisi (maksimal 500 karakter)." }, 400);
  }

  const canReadFinance = can(membership, workspaceId, "finance.summary");

  const [financeRes, subEventsRes, feedRes, docsRes] = await Promise.all([
    canReadFinance
      ? supabase.rpc("finance_summary", { p_workspace: workspaceId })
      : Promise.resolve({ data: null }),
    supabase.from("event_sub_events").select("id, name").eq("workspace_id", workspaceId).order("name"),
    supabase.rpc("feed_list", { p_workspace: workspaceId, p_limit: 5 }),
    supabase.rpc("docs_list", { p_workspace: workspaceId }),
  ]);

  const subEventsList = subEventsRes.data ?? [];
  const eventSummaries: CopilotSubEventSummary[] = await Promise.all(
    subEventsList.slice(0, 6).map(async (event) => {
      const { data: detail } = await supabase.rpc("event_hub_detail", {
        p_workspace: workspaceId,
        p_event: event.id,
      });
      if (!detail) {
        return {
          id: event.id,
          name: event.name,
          tasksTotal: 0,
          tasksDone: 0,
          pendingProgress: 0,
          stationsTotal: 0,
          stationsReady: 0,
          nextRundown: [],
        };
      }
      return {
        id: event.id,
        name: event.name,
        tasksTotal: detail.tasks.length,
        tasksDone: detail.tasks.filter((task) => task.progress === 100).length,
        pendingProgress: detail.tasks.filter((task) => task.history.some((item) => item.status === "PENDING")).length,
        stationsTotal: detail.stations.length,
        stationsReady: detail.stations.filter((station) => station.ready).length,
        nextRundown: detail.rundown.slice(0, 4).map((slot) => ({
          title: slot.title,
          start: slot.start,
          station: slot.station,
        })),
      };
    }),
  );

  const docs = docsRes.data ?? [];
  const copilotContext: CopilotContext = {
    workspaceName: workspaceContext.name,
    roleLabel: positionLabels[membership.position],
    financeSummary: financeRes.data ?? null,
    subEvents: eventSummaries,
    recentAnnouncements: (feedRes.data ?? []).map((item) => ({
      kind: item.kind,
      title: item.title,
      subEvent: item.sub_event,
      createdAt: item.created_at,
    })),
    docsCount: docs.length,
    docTitles: docs.map((item) => item.title),
  };

  const result = await askCopilot(question, copilotContext);
  return jsonResponse(result);
}
