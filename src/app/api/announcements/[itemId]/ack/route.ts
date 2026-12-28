import { NextResponse } from "next/server";
import { resolveApiSession } from "@/modules/access/server";

const UUID_PATTERN = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const NO_STORE_HEADERS = { "Cache-Control": "private, no-store" };

function jsonResponse(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: NO_STORE_HEADERS });
}

export async function POST(
  request: Request,
  context: { params: Promise<{ itemId: string }> },
) {
  const { itemId } = await context.params;
  if (!UUID_PATTERN.test(itemId)) {
    return jsonResponse({ error: "ID pengumuman tidak valid." }, 400);
  }

  const resolved = await resolveApiSession();
  if (!resolved.ok) {
    return jsonResponse({ error: resolved.error }, resolved.status);
  }
  const { supabase } = resolved;

  const body = (await request.json().catch(() => ({}))) as { posLabel?: unknown } | null;
  if (body?.posLabel !== undefined && body?.posLabel !== null && typeof body.posLabel !== "string") {
    return jsonResponse({ error: "Format nama pos atau unit tidak valid." }, 400);
  }

  const posLabel = typeof body?.posLabel === "string" ? body.posLabel.trim() || null : null;
  if (posLabel && posLabel.length > 80) {
    return jsonResponse({ error: "Nama pos atau unit maksimal 80 karakter." }, 400);
  }

  const { data, error } = await supabase.rpc("feed_acknowledge_global", {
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
