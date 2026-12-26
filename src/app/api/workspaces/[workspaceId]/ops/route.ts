import { NextResponse } from "next/server";
import { can, isItsEmail } from "@/modules/access/policy";
import type { OpsEntity } from "@/modules/ops/types";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const UUID_PATTERN = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const VALID_ENTITIES: OpsEntity[] = ["FORDA", "PERMIT", "SPONSOR"];

async function authorize(workspaceId: string) {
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

  if (!member) {
    return { error: NextResponse.json({ error: "Akses workspace tidak tersedia." }, { status: 403 }) };
  }

  const membership = {
    workspaceId,
    role: member.role,
    position: member.position,
    kind: member.workspace_kind,
  };

  return { supabase, membership };
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ workspaceId: string }> },
) {
  const { workspaceId } = await context.params;
  const auth = await authorize(workspaceId);
  if ("error" in auth) return auth.error;

  if (!can(auth.membership, workspaceId, "ops.read")) {
    return NextResponse.json({ error: "Modul koordinasi tidak tersedia." }, { status: 403 });
  }

  const { data, error } = await auth.supabase.rpc("ops_overview", { p_workspace: workspaceId });
  if (error) {
    return NextResponse.json({ error: "Data koordinasi belum dapat dimuat." }, { status: 500 });
  }

  return NextResponse.json({ data });
}

export async function POST(
  request: Request,
  context: { params: Promise<{ workspaceId: string }> },
) {
  const { workspaceId } = await context.params;
  const auth = await authorize(workspaceId);
  if ("error" in auth) return auth.error;

  const body = (await request.json().catch(() => null)) as {
    entity?: string;
    input?: Record<string, string | number | null>;
  } | null;

  if (!body || !body.entity || !VALID_ENTITIES.includes(body.entity as OpsEntity) || !body.input) {
    return NextResponse.json({ error: "Format permintaan koordinasi tidak valid." }, { status: 400 });
  }

  const isDelete = body.input.action === "DELETE";
  const requiredPermission = isDelete ? "ops.delete" : "ops.write";
  if (!can(auth.membership, workspaceId, requiredPermission)) {
    return NextResponse.json(
      {
        error: isDelete
          ? "Hanya Kadiv atau Wakadiv yang dapat menghapus catatan koordinasi."
          : "Hanya Kadiv, Wakadiv, atau Staff Ahli yang dapat mengubah data koordinasi.",
      },
      { status: 403 },
    );
  }

  const { data: savedId, error } = await auth.supabase.rpc("ops_save", {
    p_workspace: workspaceId,
    p_entity: body.entity as OpsEntity,
    p_input: body.input,
  });

  if (error) {
    const status = error.code === "42501" ? 403 : 400;
    return NextResponse.json({ error: error.message || "Gagal menyimpan data koordinasi." }, { status });
  }

  return NextResponse.json({ id: savedId });
}
