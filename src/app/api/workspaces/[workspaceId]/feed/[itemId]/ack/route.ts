import { NextResponse } from "next/server";
import { can, isItsEmail } from "@/modules/access/policy";
import { createSupabaseServerClient } from "@/lib/supabase/server";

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
  if (!UUID_PATTERN.test(workspaceId) || !UUID_PATTERN.test(itemId)) {
    return jsonResponse({ error: "Parameter workspace atau pengumuman tidak valid." }, 400);
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) return jsonResponse({ error: "Supabase belum dikonfigurasi." }, 503);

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
      "feed.ack",
    )
  ) {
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
