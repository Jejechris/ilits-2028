import { NextResponse } from "next/server";
import { can } from "@/modules/access/policy";
import { resolveApiWorkspace } from "@/modules/access/server";

const NO_STORE_HEADERS = { "Cache-Control": "private, no-store" };

function jsonResponse(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: NO_STORE_HEADERS });
}

/**
 * Endpoint ringkas satu perintah untuk cek status workspace (read-only).
 */
export async function GET(
  _request: Request,
  context: { params: Promise<{ workspaceId: string }> },
) {
  const { workspaceId } = await context.params;
  const resolved = await resolveApiWorkspace(workspaceId);
  if (!resolved.ok) {
    return jsonResponse({ error: resolved.error }, resolved.status);
  }
  const { supabase, membership, context: workspaceContext } = resolved;

  if (!can(membership, workspaceId, "feed.read")) {
    return jsonResponse({ error: "Status tidak tersedia." }, 403);
  }

  const canReadFinance = can(membership, workspaceId, "finance.summary");
  const [summary, recentFeed, subEvents] = await Promise.all([
    canReadFinance
      ? supabase.rpc("finance_summary", { p_workspace: workspaceId })
      : Promise.resolve({ data: null }),
    supabase.rpc("feed_list", { p_workspace: workspaceId, p_limit: 1 }),
    supabase.from("event_sub_events").select("id, name").eq("workspace_id", workspaceId).order("name"),
  ]);

  const latest = (recentFeed.data ?? [])[0] ?? null;

  return jsonResponse({
    workspace: workspaceContext.name,
    subEventCount: subEvents.data?.length ?? 0,
    finance: summary.data ?? null,
    latestAnnouncement: latest
      ? { id: latest.id, kind: latest.kind, title: latest.title, createdAt: latest.created_at }
      : null,
  });
}
