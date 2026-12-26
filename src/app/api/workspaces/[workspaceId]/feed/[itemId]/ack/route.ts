import { NextResponse } from "next/server";
import { can, isItsEmail } from "@/modules/access/policy";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const UUID_PATTERN = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export async function POST(
  request: Request,
  context: { params: Promise<{ workspaceId: string; itemId: string }> },
) {
  const { workspaceId, itemId } = await context.params;
  if (!UUID_PATTERN.test(workspaceId) || !UUID_PATTERN.test(itemId)) {
    return NextResponse.json({ error: "Parameter workspace atau pengumuman tidak valid." }, { status: 400 });
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) return NextResponse.json({ error: "Supabase belum dikonfigurasi." }, { status: 503 });

  const { data: { user } } = await supabase.auth.getUser();
  if (!user?.email_confirmed_at || !isItsEmail(user.email ?? "")) {
    return NextResponse.json({ error: "Sesi ITS terverifikasi diperlukan." }, { status: 401 });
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
    return NextResponse.json({ error: "Konfirmasi pengumuman tidak tersedia." }, { status: 403 });
  }

  const body = (await request.json().catch(() => ({}))) as { posLabel?: string | null } | null;
  const posLabel = (body?.posLabel ?? "").trim() || null;
  if (posLabel && posLabel.length > 80) {
    return NextResponse.json({ error: "Nama pos atau unit maksimal 80 karakter." }, { status: 400 });
  }

  const { data, error } = await supabase.rpc("feed_acknowledge", {
    p_workspace: workspaceId,
    p_item: itemId,
    p_pos_label: posLabel,
  });

  if (error) {
    const status = error.code === "42501" ? 403 : 400;
    return NextResponse.json({ error: error.message || "Gagal mencatat konfirmasi baca." }, { status });
  }

  return NextResponse.json({ acknowledgement: data });
}
