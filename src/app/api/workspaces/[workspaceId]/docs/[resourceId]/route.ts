import { NextResponse } from "next/server";
import { can, isItsEmail } from "@/modules/access/policy";
import { fetchDocPreview } from "@/modules/docs/google-client";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const UUID_PATTERN = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const NO_STORE_HEADERS = { "Cache-Control": "private, no-store" };

function jsonResponse(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: NO_STORE_HEADERS });
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ workspaceId: string; resourceId: string }> },
) {
  const { workspaceId, resourceId } = await context.params;
  if (!UUID_PATTERN.test(workspaceId) || !UUID_PATTERN.test(resourceId)) {
    return jsonResponse({ error: "Parameter tidak valid." }, 400);
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) {
    return jsonResponse({ error: "Supabase belum dikonfigurasi." }, 503);
  }

  const { data: { user } } = await supabase.auth.getUser();
  if (!user?.email_confirmed_at || !isItsEmail(user.email ?? "")) {
    return jsonResponse({ error: "Sesi ITS terverifikasi diperlukan." }, 401);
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
      "docs.read",
    )
  ) {
    return jsonResponse({ error: "Dokumen tidak tersedia." }, 403);
  }

  const { data: resources, error } = await supabase.rpc("docs_list", { p_workspace: workspaceId });
  if (error) {
    return jsonResponse({ error: "Daftar dokumen belum dapat dimuat." }, 500);
  }

  const target = (resources ?? []).find((item) => item.id === resourceId);
  if (!target) {
    return jsonResponse({ error: "Sumber dokumen tidak ditemukan." }, 404);
  }

  const preview = await fetchDocPreview(target);
  return jsonResponse(preview);
}
