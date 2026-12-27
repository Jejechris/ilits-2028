import { NextResponse } from "next/server";
import { can, isItsEmail, type OrganizationPosition } from "@/modules/access/policy";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const UUID_PATTERN = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

async function authorizeAdmin(workspaceId: string) {
  if (!UUID_PATTERN.test(workspaceId)) {
    return { error: NextResponse.json({ error: "Workspace tidak valid." }, { status: 400 }) };
  }
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return { error: NextResponse.json({ error: "Supabase belum dikonfigurasi." }, { status: 503 }) };
  }
  const { data: { user } } = await supabase.auth.getUser();
  if (!user?.email_confirmed_at || !isItsEmail(user.email ?? "")) {
    return { error: NextResponse.json({ error: "Sesi ITS terverifikasi diperlukan." }, { status: 401 }) };
  }
  const { data: member } = await supabase
    .from("workspace_members")
    .select("role, position, workspace_kind")
    .eq("workspace_id", workspaceId)
    .eq("user_id", user.id)
    .maybeSingle();

  if (
    !member ||
    !can(
      { workspaceId, role: member.role, position: member.position, kind: member.workspace_kind },
      workspaceId,
      "workspace.manage",
    )
  ) {
    return { error: NextResponse.json({ error: "Hanya Kadiv atau Wakadiv yang dapat mengelola pre-approved roster." }, { status: 403 }) };
  }
  return { supabase };
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ workspaceId: string }> },
) {
  const { workspaceId } = await context.params;
  const auth = await authorizeAdmin(workspaceId);
  if ("error" in auth) return auth.error;

  const { data, error } = await auth.supabase.rpc("workspace_invites_list", { p_workspace: workspaceId });
  if (error) {
    return NextResponse.json({ error: "Daftar undangan belum dapat dimuat." }, { status: 500 });
  }
  return NextResponse.json({ invites: data ?? [] });
}

export async function POST(
  request: Request,
  context: { params: Promise<{ workspaceId: string }> },
) {
  const { workspaceId } = await context.params;
  const auth = await authorizeAdmin(workspaceId);
  if ("error" in auth) return auth.error;

  const body = (await request.json().catch(() => null)) as {
    rows?: Array<{ email: string; position: OrganizationPosition; sub_event_id: string | null }>;
  } | null;

  if (!body || !Array.isArray(body.rows) || body.rows.length === 0) {
    return NextResponse.json({ error: "Minimal 1 baris roster valid diperlukan." }, { status: 400 });
  }
  if (body.rows.length > 350) {
    return NextResponse.json({ error: "Maksimal 350 baris per sekali unggah." }, { status: 400 });
  }

  const { data, error } = await auth.supabase.rpc("workspace_invites_bulk_save", {
    p_workspace: workspaceId,
    p_rows: body.rows,
  });

  if (error) {
    return NextResponse.json({ error: error.message || "Gagal menyimpan roster panitia." }, { status: 400 });
  }
  return NextResponse.json({ summary: data });
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ workspaceId: string }> },
) {
  const { workspaceId } = await context.params;
  const auth = await authorizeAdmin(workspaceId);
  if ("error" in auth) return auth.error;

  const inviteId = new URL(request.url).searchParams.get("id") ?? "";
  if (!UUID_PATTERN.test(inviteId)) {
    return NextResponse.json({ error: "ID undangan tidak valid." }, { status: 400 });
  }

  const { error } = await auth.supabase.rpc("workspace_invite_revoke", {
    p_workspace: workspaceId,
    p_invite: inviteId,
  });
  if (error) {
    return NextResponse.json({ error: error.message || "Gagal mencabut undangan." }, { status: 400 });
  }
  return NextResponse.json({ revoked: inviteId });
}
