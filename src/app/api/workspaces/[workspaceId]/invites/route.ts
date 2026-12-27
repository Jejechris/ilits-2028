import { NextResponse } from "next/server";
import { can, isItsEmail, type OrganizationPosition } from "@/modules/access/policy";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const UUID_PATTERN = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const VALID_POSITIONS: readonly OrganizationPosition[] = [
  "PO",
  "BPH",
  "KADIV",
  "WAKADIV",
  "KASUBDIV",
  "WAKASUBDIV",
  "STAFF_AHLI",
  "STAFF",
];
const NO_STORE_HEADERS = { "Cache-Control": "private, no-store" };

function isValidOptionalUuid(value: unknown): boolean {
  if (value === undefined || value === null || value === "") return true;
  return typeof value === "string" && UUID_PATTERN.test(value);
}

async function authorizeAdmin(workspaceId: string) {
  if (!UUID_PATTERN.test(workspaceId)) {
    return { error: NextResponse.json({ error: "Workspace tidak valid." }, { status: 400, headers: NO_STORE_HEADERS }) };
  }
  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return { error: NextResponse.json({ error: "Supabase belum dikonfigurasi." }, { status: 503, headers: NO_STORE_HEADERS }) };
  }
  const { data: { user } } = await supabase.auth.getUser();
  if (!user?.email_confirmed_at || !isItsEmail(user.email ?? "")) {
    return { error: NextResponse.json({ error: "Sesi ITS terverifikasi diperlukan." }, { status: 401, headers: NO_STORE_HEADERS }) };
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
    return {
      error: NextResponse.json(
        { error: "Hanya PO, BPH, Kadiv, atau Wakadiv yang dapat mengelola daftar pra-persetujuan panitia." },
        { status: 403, headers: NO_STORE_HEADERS },
      ),
    };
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
    return NextResponse.json({ error: "Daftar undangan belum dapat dimuat." }, { status: 500, headers: NO_STORE_HEADERS });
  }
  return NextResponse.json({ invites: data ?? [] }, { headers: NO_STORE_HEADERS });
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
    return NextResponse.json({ error: "Minimal 1 baris roster valid diperlukan." }, { status: 400, headers: NO_STORE_HEADERS });
  }
  if (body.rows.length > 350) {
    return NextResponse.json({ error: "Maksimal 350 baris per sekali unggah." }, { status: 400, headers: NO_STORE_HEADERS });
  }

  for (const row of body.rows) {
    if (!row || typeof row !== "object" || Array.isArray(row)) {
      return NextResponse.json({ error: "Format baris roster tidak valid." }, { status: 400, headers: NO_STORE_HEADERS });
    }
    if (
      typeof row.position !== "string" ||
      !VALID_POSITIONS.includes(row.position as OrganizationPosition)
    ) {
      return NextResponse.json({ error: "Jabatan pada roster tidak valid." }, { status: 400, headers: NO_STORE_HEADERS });
    }
    if (!isValidOptionalUuid(row.sub_event_id)) {
      return NextResponse.json({ error: "ID sub-event pada roster tidak valid." }, { status: 400, headers: NO_STORE_HEADERS });
    }
  }

  const { data, error } = await auth.supabase.rpc("workspace_invites_bulk_save", {
    p_workspace: workspaceId,
    p_rows: body.rows,
  });

  if (error) {
    const status = error.code === "42501" ? 403 : 400;
    const safeMessage =
      (error.code === "P0001" || error.code === "42501") && error.message
        ? error.message
        : "Gagal menyimpan roster panitia.";
    return NextResponse.json({ error: safeMessage }, { status, headers: NO_STORE_HEADERS });
  }
  return NextResponse.json({ summary: data }, { headers: NO_STORE_HEADERS });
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
    return NextResponse.json({ error: "ID undangan tidak valid." }, { status: 400, headers: NO_STORE_HEADERS });
  }

  const { error } = await auth.supabase.rpc("workspace_invite_revoke", {
    p_workspace: workspaceId,
    p_invite: inviteId,
  });
  if (error) {
    const status = error.code === "42501" ? 403 : 400;
    const safeMessage =
      (error.code === "P0001" || error.code === "42501") && error.message
        ? error.message
        : "Gagal mencabut undangan.";
    return NextResponse.json({ error: safeMessage }, { status, headers: NO_STORE_HEADERS });
  }
  return NextResponse.json({ revoked: inviteId }, { headers: NO_STORE_HEADERS });
}
