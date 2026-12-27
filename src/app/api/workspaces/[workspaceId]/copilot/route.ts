import { NextResponse } from "next/server";
import { can, isItsEmail, positionLabels } from "@/modules/access/policy";
import { askCopilot } from "@/modules/copilot/gemini";
import type { CopilotContext, CopilotSubEventSummary } from "@/modules/copilot/types";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const UUID_PATTERN = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const NO_STORE_HEADERS = { "Cache-Control": "private, no-store" };

function jsonResponse(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: NO_STORE_HEADERS });
}

export async function POST(
  request: Request,
  context: { params: Promise<{ workspaceId: string }> },
) {
  const { workspaceId } = await context.params;
  if (!UUID_PATTERN.test(workspaceId)) {
    return jsonResponse({ error: "Workspace tidak valid." }, 400);
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) return jsonResponse({ error: "Supabase belum dikonfigurasi." }, 503);

  const { data: { user } } = await supabase.auth.getUser();
  if (!user?.email_confirmed_at || !isItsEmail(user.email ?? "")) {
    return jsonResponse({ error: "Sesi ITS terverifikasi diperlukan." }, 401);
  }

  const { data: member } = await supabase
    .from("workspace_members")
    .select("role, position, workspace_kind, workspaces!inner(name)")
    .eq("workspace_id", workspaceId)
    .eq("user_id", user.id)
    .maybeSingle();

  if (!member) {
    return jsonResponse({ error: "AI Copilot tidak tersedia." }, 403);
  }

  const membership = {
    workspaceId,
    role: member.role,
    position: member.position,
    kind: member.workspace_kind,
  };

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
    workspaceName: member.workspaces.name,
    roleLabel: positionLabels[member.position],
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
