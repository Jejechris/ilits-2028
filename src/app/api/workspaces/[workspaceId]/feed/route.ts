import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { can, isItsEmail } from "@/modules/access/policy";
import { dispatchFeedFanout, formatFeedNotification } from "@/modules/feed/fanout";
import { feedKinds, type FeedChannel, type FeedKind } from "@/modules/feed/types";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const UUID_PATTERN = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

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
    .select("role, position, workspace_kind")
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
    return NextResponse.json({ error: "Pengumuman tidak tersedia." }, { status: 403 });
  }

  const { data, error } = await supabase.rpc("feed_list", { p_workspace: workspaceId, p_limit: 30 });
  if (error) {
    return NextResponse.json({ error: "Pengumuman belum dapat dimuat." }, { status: 500 });
  }

  return NextResponse.json({ items: data ?? [] });
}

export async function POST(
  request: Request,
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
      "feed.post",
    )
  ) {
    return NextResponse.json({ error: "Hanya Kadiv, Wakadiv, atau Staff Ahli yang dapat mengirim pengumuman." }, { status: 403 });
  }

  const body = (await request.json().catch(() => null)) as {
    kind?: string;
    title?: string;
    body?: string;
    subEventId?: string | null;
    channels?: string[];
    whatsappTarget?: string;
    telegramChatId?: string;
    requestId?: string;
  } | null;

  if (!body) {
    return NextResponse.json({ error: "Format permintaan tidak valid." }, { status: 400 });
  }

  const kind = body.kind as FeedKind;
  const title = (body.title ?? "").trim();
  const messageBody = (body.body ?? "").trim();
  const subEventId = body.subEventId?.trim() || null;

  if (!feedKinds.includes(kind)) {
    return NextResponse.json({ error: "Jenis pengumuman tidak valid." }, { status: 400 });
  }
  if (!title || title.length > 120) {
    return NextResponse.json({ error: "Judul wajib diisi (maksimal 120 karakter)." }, { status: 400 });
  }
  if (!messageBody || messageBody.length > 2000) {
    return NextResponse.json({ error: "Isi pengumuman wajib diisi (maksimal 2000 karakter)." }, { status: 400 });
  }
  if (subEventId && !UUID_PATTERN.test(subEventId)) {
    return NextResponse.json({ error: "Sub-event tidak valid." }, { status: 400 });
  }

  const requestId = body.requestId && UUID_PATTERN.test(body.requestId) ? body.requestId : randomUUID();

  const { data: itemId, error: createError } = await supabase.rpc("feed_create", {
    p_workspace: workspaceId,
    p_input: {
      kind,
      title,
      body: messageBody,
      sub_event_id: subEventId,
    },
    p_request: requestId,
  });

  if (createError || !itemId) {
    return NextResponse.json(
      { error: createError?.message || "Pengumuman gagal disimpan." },
      { status: 400 },
    );
  }

  const channels = (body.channels ?? []).filter(
    (ch): ch is FeedChannel => ch === "WHATSAPP" || ch === "TELEGRAM",
  );

  let deliveries = [] as Awaited<ReturnType<typeof dispatchFeedFanout>>;
  if (channels.length > 0) {
    let subEventName: string | null = null;
    if (subEventId) {
      const { data: subEvent } = await supabase
        .from("event_sub_events")
        .select("name")
        .eq("workspace_id", workspaceId)
        .eq("id", subEventId)
        .maybeSingle();
      subEventName = subEvent?.name ?? null;
    }

    const origin = new URL(request.url).origin;
    const text = formatFeedNotification({
      workspaceName: member.workspaces.name,
      subEventName,
      kind,
      title,
      body: messageBody,
      author: (user.email ?? "panitia").split("@")[0],
      appUrl: `${origin}/workspace/${workspaceId}/feed`,
    });

    deliveries = await dispatchFeedFanout({
      channels,
      message: text,
      whatsappTarget: body.whatsappTarget,
      telegramChatId: body.telegramChatId,
    });

    await Promise.all(
      deliveries.map((result) =>
        supabase.rpc("feed_record_delivery", {
          p_workspace: workspaceId,
          p_item: itemId,
          p_channel: result.channel,
          p_target: result.target,
          p_status: result.status,
          p_detail: result.detail,
        }),
      ),
    );
  }

  return NextResponse.json({ id: itemId, deliveries }, { status: 201 });
}
