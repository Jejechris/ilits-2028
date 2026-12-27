import { NextResponse } from "next/server";
import { can } from "@/modules/access/policy";
import { resolveApiWorkspace } from "@/modules/access/server";

const UUID_PATTERN = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const NO_STORE_HEADERS = { "Cache-Control": "private, no-store" };

function jsonResponse(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: NO_STORE_HEADERS });
}

export async function POST(
  request: Request,
  context: { params: Promise<{ workspaceId: string; itemId: string }> },
) {
  const { workspaceId, itemId } = await context.params;
  if (!UUID_PATTERN.test(itemId)) {
    return jsonResponse({ error: "Parameter workspace atau pengumuman tidak valid." }, 400);
  }

  const resolved = await resolveApiWorkspace(workspaceId);
  if (!resolved.ok) {
    return jsonResponse({ error: resolved.error }, resolved.status);
  }
  const { supabase, membership } = resolved;

  if (!can(membership, workspaceId, "feed.ack")) {
    return jsonResponse({ error: "Konfirmasi pengumuman tidak tersedia." }, 403);
  }

  const body = (await request.json().catch(() => ({}))) as { posLabel?: string | null } | null;
  const posLabel = (body?.posLabel ?? "").trim() || null;
  if (posLabel && posLabel.length > 80) {
    return jsonResponse({ error: "Nama pos atau unit maksimal 80 karakter." }, 400);
  }

  const { data, error } = await supabase.rpc("feed_acknowledge", {
    p_workspace: workspaceId,
    p_item: itemId,
    p_pos_label: posLabel,
  });

  if (error) {
    const isSafeError = error.code === "P0001" || error.code === "42501";
    const status = error.code === "42501" ? 403 : error.code === "P0001" ? 400 : 500;
    return jsonResponse(
      { error: isSafeError ? error.message : "Gagal mencatat konfirmasi baca." },
      status,
    );
  }

  return jsonResponse({ acknowledgement: data });
}
