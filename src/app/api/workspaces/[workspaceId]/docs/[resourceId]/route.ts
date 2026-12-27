import { NextResponse } from "next/server";
import { can } from "@/modules/access/policy";
import { resolveApiWorkspace } from "@/modules/access/server";
import { fetchDocPreview } from "@/modules/docs/google-client";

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
  if (!UUID_PATTERN.test(resourceId)) {
    return jsonResponse({ error: "Parameter tidak valid." }, 400);
  }

  const resolved = await resolveApiWorkspace(workspaceId);
  if (!resolved.ok) {
    return jsonResponse({ error: resolved.error }, resolved.status);
  }
  const { supabase, membership } = resolved;

  if (!can(membership, workspaceId, "docs.read")) {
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
