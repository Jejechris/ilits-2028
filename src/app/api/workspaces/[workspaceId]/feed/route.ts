import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { can, isItsEmail } from "@/modules/access/policy";
import {
  dispatchFeedFanout,
  formatFeedNotification,
  isValidTelegramChatId,
  isValidWhatsappTarget,
} from "@/modules/feed/fanout";
import { feedKinds, type FeedChannel, type FeedKind } from "@/modules/feed/types";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const UUID_PATTERN = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const NO_STORE_HEADERS = { "Cache-Control": "private, no-store" };

function jsonResponse(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: NO_STORE_HEADERS });
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ workspaceId: string }> },
) {
  const { workspaceId } = await context.params;
  if (!UUID_PATTERN.test(workspaceId)) {
    return jsonResponse({ error: "Workspace tidak valid." }, 400);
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
      "feed.read",
    )
  ) {
    return jsonResponse({ error: "Pengumuman tidak tersedia." }, 403);
  }

  const { data, error } = await supabase.rpc("feed_list", { p_workspace: workspaceId, p_limit: 30 });
  if (error) {
    return jsonResponse({ error: "Pengumuman belum dapat dimuat." }, 500);
  }

  return jsonResponse({ items: data ?? [] });
}

export async function POST(
  request: Request,
  context: { params: Promise<{ workspaceId: string }> },
) {
  const { workspaceId } = await context.params;
  if (!UUID_PATTERN.test(workspaceId)) {
    return jsonResponse({ error: "Workspace tidak valid." }, 400);
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) return jsonResponse({ error: "Supabase belum dikonfigurasi." }, 503);

  const { data: { user } } = await supabase.auth.getUser();
  if (!user?.email_confirmed_at || !isItsEmail(user.email ?? "")) {
    return jsonResponse({ error: "Sesi ITS terverifikasi diperlukan." }, 401);
  }

  const { data: member } = await supabase
    .from("workspace_members")
    .select("role, position, workspace_kind, workspaces!inner(name)")
    .eq("workspace_id", workspaceId)
    .eq("user_id", user.id)
    .maybeSingle();

  if (!member) {
    return jsonResponse({ error: "Hanya jabatan Staff Ahli ke atas yang dapat mengirim pengumuman." }, 403);
  }

  const membership = {
    workspaceId,
    role: member.role,
    position: member.position,
    kind: member.workspace_kind,
  };

  if (!can(membership, workspaceId, "feed.post")) {
    return jsonResponse({ error: "Hanya jabatan Staff Ahli ke atas yang dapat mengirim pengumuman." }, 403);
  }

  const body = (await request.json().catch(() => null)) as {
    kind?: string;
    title?: string;
    body?: string;
    subEventId?: string | null;
    channels?: string[];
    whatsappTarget?: unknown;
    telegramChatId?: unknown;
    requestId?: string;
  } | null;

  if (!body) {
    return jsonResponse({ error: "Format permintaan tidak valid." }, 400);
  }

  const kind = body.kind as FeedKind;
  const title = (body.title ?? "").trim();
  const messageBody = (body.body ?? "").trim();
  const subEventId = body.subEventId?.trim() || null;

  if (!feedKinds.includes(kind)) {
    return jsonResponse({ error: "Jenis pengumuman tidak valid." }, 400);
  }
  if (!title || title.length > 120) {
    return jsonResponse({ error: "Judul wajib diisi (maksimal 120 karakter)." }, 400);
  }
  if (!messageBody || messageBody.length > 2000) {
    return jsonResponse({ error: "Isi pengumuman wajib diisi (maksimal 2000 karakter)." }, 400);
  }
  if (subEventId && !UUID_PATTERN.test(subEventId)) {
    return jsonResponse({ error: "Sub-event tidak valid." }, 400);
  }

  if (
    (body.whatsappTarget !== undefined && body.whatsappTarget !== null && typeof body.whatsappTarget !== "string")
    || (body.telegramChatId !== undefined && body.telegramChatId !== null && typeof body.telegramChatId !== "string")
  ) {
    return jsonResponse({ error: "Format target notifikasi tidak valid." }, 400);
  }

  const rawWhatsappTarget = typeof body.whatsappTarget === "string" ? body.whatsappTarget : "";
  const rawTelegramChatId = typeof body.telegramChatId === "string" ? body.telegramChatId : "";
  const hasCustomWhatsapp = rawWhatsappTarget.trim().length > 0 || /[\r\n,]/.test(rawWhatsappTarget);
  const hasCustomTelegram = rawTelegramChatId.trim().length > 0 || /[\r\n]/.test(rawTelegramChatId);
  const canManageWorkspace = can(membership, workspaceId, "workspace.manage");

  if ((hasCustomWhatsapp || hasCustomTelegram) && !canManageWorkspace) {
    return jsonResponse(
      { error: "Hanya PO, BPH, Kadiv, atau Wakadiv yang dapat mengubah target notifikasi kustom." },
      403,
    );
  }

  if (hasCustomWhatsapp && !isValidWhatsappTarget(rawWhatsappTarget)) {
    return jsonResponse(
      { error: "Target nomor atau ID grup WhatsApp tidak valid." },
      400,
    );
  }

  if (hasCustomTelegram && !isValidTelegramChatId(rawTelegramChatId)) {
    return jsonResponse(
      { error: "Chat ID Telegram tidak valid." },
      400,
    );
  }

  const whatsappTarget = hasCustomWhatsapp ? rawWhatsappTarget.trim() : undefined;
  const telegramChatId = hasCustomTelegram ? rawTelegramChatId.trim() : undefined;

  const channels = (body.channels ?? []).filter(
    (ch): ch is FeedChannel => ch === "WHATSAPP" || ch === "TELEGRAM",
  );

  const requestId = body.requestId && UUID_PATTERN.test(body.requestId) ? body.requestId : randomUUID();

  const [createResult, subEventResult] = await Promise.all([
    supabase.rpc("feed_create", {
      p_workspace: workspaceId,
      p_input: {
        kind,
        title,
        body: messageBody,
        sub_event_id: subEventId,
      },
      p_request: requestId,
    }),
    channels.length > 0 && subEventId
      ? supabase
          .from("event_sub_events")
          .select("name")
          .eq("workspace_id", workspaceId)
          .eq("id", subEventId)
          .maybeSingle()
      : Promise.resolve({ data: null }),
  ]);

  const { data: itemId, error: createError } = createResult;

  if (createError || !itemId) {
    const isSafeError = createError?.code === "P0001" || createError?.code === "42501";
    const status = createError?.code === "42501" ? 403 : createError?.code === "P0001" ? 400 : 500;
    return jsonResponse(
      { error: isSafeError ? createError.message : "Pengumuman gagal disimpan." },
      status,
    );
  }

  let deliveries = [] as Awaited<ReturnType<typeof dispatchFeedFanout>>;
  if (channels.length > 0) {
    const subEventName = subEventResult.data?.name ?? null;
    const baseAppUrl = (process.env.NEXT_PUBLIC_APP_URL?.trim() || "https://ilits-2028.vercel.app").replace(/\/+$/, "");

    const text = formatFeedNotification({
      workspaceName: member.workspaces.name,
      subEventName,
      kind,
      title,
      body: messageBody,
      author: (user.email ?? "panitia").split("@")[0],
      appUrl: `${baseAppUrl}/workspace/${workspaceId}/feed`,
    });

    deliveries = await dispatchFeedFanout({
      channels,
      message: text,
      whatsappTarget,
      telegramChatId,
    });

    const recordResults = await Promise.all(
      deliveries.map((result) =>
        supabase.rpc("feed_record_delivery", {
          p_workspace: workspaceId,
          p_item: itemId,
          p_channel: result.channel,
          p_target: result.target.slice(0, 200),
          p_status: result.status,
          p_detail: result.detail,
        }),
      ),
    );

    for (const [idx, rec] of recordResults.entries()) {
      if (rec.error) {
        console.error("[feed] gagal mencatat delivery notifikasi", {
          workspaceId,
          itemId,
          channel: deliveries[idx]?.channel,
          code: rec.error.code,
        });
      }
    }
  }

  return jsonResponse({ id: itemId, deliveries }, 201);
}
