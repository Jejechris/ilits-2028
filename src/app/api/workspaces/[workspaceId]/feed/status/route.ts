import { NextResponse } from "next/server";
import { can, isItsEmail } from "@/modules/access/policy";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const UUID_PATTERN = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

/**
 * Endpoint ringkas satu perintah untuk cek status workspace (read-only).
 */
export async function GET(
  _request: Request,
  context: { params: Promise<{ workspaceId: string }> },
) {
  const { workspaceId } = await context.params;
  if (!UUID_PATTERN.test(workspaceId)) {
    return NextResponse.json({ error: "Workspace tidak valid." }, { status: 400 });
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) return NextResponse.json({ error: "Supabase belum dikonfigurasi." }, { status: 503 });

  const { data: { user } } = await supabase.auth.getUser();
  if (!user?.email_confirmed_at || !isItsEmail(user.email ?? "")) {
    return NextResponse.json({ error: "Sesi ITS terverifikasi diperlukan." }, { status: 401 });
  }

  const { data: member } = await supabase
    .from("workspace_members")
    .select("role, position, workspace_kind, workspaces!inner(name)")
    .eq("workspace_id", workspaceId)
    .eq("user_id", user.id)
    .maybeSingle();

  if (
    !member ||
    !can(
      { workspaceId, role: member.role, position: member.position, kind: member.workspace_kind },
      workspaceId,
      "feed.read",
    )
  ) {
    return NextResponse.json({ error: "Status tidak tersedia." }, { status: 403 });
  }

  const [summary, recentFeed, subEvents] = await Promise.all([
    supabase.rpc("finance_summary", { p_workspace: workspaceId }),
    supabase.rpc("feed_list", { p_workspace: workspaceId, p_limit: 1 }),
    supabase.from("event_sub_events").select("id, name").eq("workspace_id", workspaceId).order("name"),
  ]);

  const latest = (recentFeed.data ?? [])[0] ?? null;

  return NextResponse.json({
    workspace: member.workspaces.name,
    subEventCount: subEvents.data?.length ?? 0,
    finance: summary.data ?? null,
    latestAnnouncement: latest
      ? { id: latest.id, kind: latest.kind, title: latest.title, createdAt: latest.created_at }
      : null,
  });
}
