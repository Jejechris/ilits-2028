import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import type { WorkspaceContextData } from "@/lib/supabase/database";
import { can, type Membership } from "@/modules/access/policy";
import { resolveApiSession } from "@/modules/access/server";
import {
  dispatchFeedFanout,
  formatFeedNotification,
  isValidTelegramChatId,
  isValidWhatsappTarget,
} from "@/modules/feed/fanout";
import { feedKinds, type FeedChannel, type FeedKind } from "@/modules/feed/types";

const UUID_PATTERN = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const NO_STORE_HEADERS = { "Cache-Control": "private, no-store" };

function jsonResponse(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: NO_STORE_HEADERS });
}

export async function GET() {
  const resolved = await resolveApiSession();
  if (!resolved.ok) {
    return jsonResponse({ error: resolved.error }, resolved.status);
  }
  const { supabase } = resolved;

  const { data, error } = await supabase.rpc("feed_global_list", { p_limit: 50 });
  if (error) {
    const isUnauthorized = error.code === "42501";
    return jsonResponse(
      { error: isUnauthorized ? error.message : "Pengumuman panitia belum dapat dimuat." },
      isUnauthorized ? 403 : 500,
    );
  }

  const payload = data ?? {
    can_post_global: false,
    executive_workspaces: [],
    postable_workspaces: [],
    items: [],
  };

  return jsonResponse({ ...payload });
}

export async function POST(request: Request) {
  const resolved = await resolveApiSession();
  if (!resolved.ok) {
    return jsonResponse({ error: resolved.error }, resolved.status);
  }
  const { supabase, user } = resolved;

  const body = (await request.json().catch(() => null)) as {
    workspaceId?: unknown;
    kind?: unknown;
    title?: unknown;
    body?: unknown;
    isGlobal?: unknown;
    channels?: unknown;
    whatsappTarget?: unknown;
    telegramChatId?: unknown;
    requestId?: unknown;
  } | null;

  if (!body || typeof body !== "object") {
    return jsonResponse({ error: "Format permintaan tidak valid." }, 400);
  }

  const workspaceId = typeof body.workspaceId === "string" ? body.workspaceId.trim() : "";
  if (!UUID_PATTERN.test(workspaceId)) {
    return jsonResponse({ error: "Workspace asal pengumuman tidak valid." }, 400);
  }

  const kind = typeof body.kind === "string" ? (body.kind as FeedKind) : ("" as FeedKind);
  const title = typeof body.title === "string" ? body.title.trim() : "";
  const messageBody = typeof body.body === "string" ? body.body.trim() : "";

  if (!feedKinds.includes(kind)) {
    return jsonResponse({ error: "Jenis pengumuman tidak valid." }, 400);
  }
  if (!title || title.length > 120) {
    return jsonResponse({ error: "Judul wajib diisi (maksimal 120 karakter)." }, 400);
  }
  if (!messageBody || messageBody.length > 2000) {
    return jsonResponse({ error: "Isi pengumuman wajib diisi (maksimal 2000 karakter)." }, 400);
  }
  if (body.isGlobal !== undefined && typeof body.isGlobal !== "boolean") {
    return jsonResponse({ error: "Format opsi pengumuman pusat tidak valid." }, 400);
  }
  const isGlobal = Boolean(body.isGlobal);

  if (body.channels !== undefined && !Array.isArray(body.channels)) {
    return jsonResponse({ error: "Format kanal notifikasi tidak valid." }, 400);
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

  let workspaceContext: WorkspaceContextData | null = null;

  // Target kustom WA/Telegram hanya boleh diisi oleh pimpinan workspace (workspace.manage).
  if (hasCustomWhatsapp || hasCustomTelegram) {
    const { data: ctxData, error: ctxError } = await supabase.rpc("workspace_context", {
      p_workspace: workspaceId,
    });
    if (ctxError) {
      const status = ctxError.code === "42501" ? 403 : 500;
      return jsonResponse(
        { error: ctxError.code === "42501" ? "Sesi ITS terverifikasi diperlukan." : "Gagal memeriksa izin workspace." },
        status,
      );
    }
    if (!ctxData) {
      return jsonResponse({ error: "Akses workspace ditolak." }, 403);
    }

    workspaceContext = ctxData;
    const membership: Membership = {
      workspaceId,
      role: ctxData.role,
      position: ctxData.position,
      kind: ctxData.kind,
    };
    const canManageWorkspace = can(membership, workspaceId, "workspace.manage");

    if (!canManageWorkspace) {
      return jsonResponse(
        { error: "Hanya PO, BPH, Kadiv, atau Wakadiv yang dapat mengubah target notifikasi kustom." },
        403,
      );
    }

    if (hasCustomWhatsapp && !isValidWhatsappTarget(rawWhatsappTarget)) {
      return jsonResponse({ error: "Target nomor atau ID grup WhatsApp tidak valid." }, 400);
    }
    if (hasCustomTelegram && !isValidTelegramChatId(rawTelegramChatId)) {
      return jsonResponse({ error: "Chat ID Telegram tidak valid." }, 400);
    }
  }

  const whatsappTarget = hasCustomWhatsapp ? rawWhatsappTarget.trim() : undefined;
  const telegramChatId = hasCustomTelegram ? rawTelegramChatId.trim() : undefined;

  const channels = ((body.channels as unknown[] | undefined) ?? []).filter(
    (ch): ch is FeedChannel => ch === "WHATSAPP" || ch === "TELEGRAM",
  );

  const requestId =
    typeof body.requestId === "string" && UUID_PATTERN.test(body.requestId)
      ? body.requestId
      : randomUUID();

  const [createResult, contextResult] = await Promise.all([
    supabase.rpc("feed_create", {
      p_workspace: workspaceId,
      p_input: {
        kind,
        title,
        body: messageBody,
        sub_event_id: null,
        is_global: isGlobal,
      },
      p_request: requestId,
    }),
    channels.length > 0 && !workspaceContext
      ? supabase.rpc("workspace_context", { p_workspace: workspaceId })
      : Promise.resolve({ data: workspaceContext, error: null }),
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
    const resolvedContext = workspaceContext ?? contextResult.data;
    const baseAppUrl = (process.env.NEXT_PUBLIC_APP_URL?.trim() || "https://ilits-2028.vercel.app").replace(/\/+$/, "");

    const text = formatFeedNotification({
      workspaceName: isGlobal
        ? "Pengumuman Pusat ILITS 2028"
        : (resolvedContext?.name ?? "Unit Panitia ILITS 2028"),
      subEventName: null,
      kind,
      title,
      body: messageBody,
      author: resolvedContext?.user_full_name?.trim() || (user.email ?? "panitia").split("@")[0],
      appUrl: `${baseAppUrl}/workspace/announcements`,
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
        console.error("[announcements] gagal mencatat delivery notifikasi", {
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
