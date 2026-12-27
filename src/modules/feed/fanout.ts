import { feedKindLabels, type FeedChannel, type FeedFanoutResult, type FeedKind } from "./types";

const FONNTE_SEND_URL = "https://api.fonnte.com/send";
const REQUEST_TIMEOUT_MS = 8_000;
const WHATSAPP_TARGET_PATTERN = /^(?:\+?[0-9 -]{8,20}|[0-9-]{8,30}@g\.us)$/;
const TELEGRAM_CHAT_ID_PATTERN = /^-?[0-9]{5,20}$/;

export function isValidWhatsappTarget(raw: string): boolean {
  if (/[\r\n,]/.test(raw)) return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 64) return false;
  if (!WHATSAPP_TARGET_PATTERN.test(trimmed)) return false;
  return trimmed.replace(/\D/g, "").length >= 8;
}

export function isValidTelegramChatId(raw: string): boolean {
  if (/[\r\n]/.test(raw)) return false;
  const trimmed = raw.trim();
  return TELEGRAM_CHAT_ID_PATTERN.test(trimmed);
}

export function sanitizeWhatsappTarget(rawTarget: string): string {
  const trimmed = rawTarget.trim();
  if (trimmed.includes("@g.us")) return trimmed;
  return trimmed.replace(/[\s\-+]/g, "");
}

/**
 * Format pengumuman searah untuk WhatsApp/Telegram.
 * Tidak menyediakan menu interaktif dua arah; arahkan kembali ke web app.
 */
export function formatFeedNotification(input: {
  workspaceName: string;
  subEventName?: string | null;
  kind: FeedKind;
  title: string;
  body: string;
  author: string;
  appUrl?: string | null;
}): string {
  const scope = input.subEventName ? `${input.workspaceName} · ${input.subEventName}` : input.workspaceName;
  const lines = [
    `[${feedKindLabels[input.kind].toUpperCase()}] ${scope}`,
    "",
    input.title.trim(),
    input.body.trim(),
    "",
    `Oleh: ${input.author}`,
  ];
  if (input.appUrl) {
    lines.push(`Detail lengkap: ${input.appUrl}`);
  }
  return lines.join("\n");
}

async function postWithTimeout(url: string, init: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: controller.signal, cache: "no-store" });
  } finally {
    clearTimeout(timeout);
  }
}

export async function sendWhatsappNotification(
  message: string,
  targetOverride?: string,
): Promise<FeedFanoutResult> {
  const token = process.env.FONNTE_TOKEN?.trim();
  const targetRaw = (targetOverride?.trim() || process.env.FONNTE_DEFAULT_TARGET?.trim() || "");

  if (!token) {
    return {
      channel: "WHATSAPP",
      target: targetRaw || "belum-diatur",
      status: "SKIPPED",
      detail: "FONNTE_TOKEN belum dikonfigurasi.",
    };
  }
  if (!targetRaw) {
    return {
      channel: "WHATSAPP",
      target: "belum-diatur",
      status: "SKIPPED",
      detail: "Target nomor/grup WhatsApp belum diisi.",
    };
  }

  const target = sanitizeWhatsappTarget(targetRaw);
  const isGroup = target.includes("@g.us");
  const payload: Record<string, string> = { target, message };
  if (!isGroup) payload.countryCode = "62";

  try {
    const res = await postWithTimeout(FONNTE_SEND_URL, {
      method: "POST",
      headers: {
        Authorization: token,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    });
    const data = (await res.json().catch(() => ({}))) as { status?: boolean | string; reason?: string; id?: string };
    if (res.ok && (data.status === true || data.status === "true" || Boolean(data.id))) {
      return {
        channel: "WHATSAPP",
        target,
        status: "SENT",
        detail: `Terkirim melalui Fonnte${data.id ? ` (id: ${data.id})` : ""}.`,
      };
    }
    return {
      channel: "WHATSAPP",
      target,
      status: "FAILED",
      detail: data.reason || `Fonnte mengembalikan status HTTP ${res.status}.`,
    };
  } catch (error) {
    return {
      channel: "WHATSAPP",
      target,
      status: "FAILED",
      detail: error instanceof Error ? error.message : "Gagal menghubungi Fonnte.",
    };
  }
}

export async function sendTelegramNotification(
  message: string,
  chatIdOverride?: string,
): Promise<FeedFanoutResult> {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  const chatId = chatIdOverride?.trim() || process.env.TELEGRAM_CHAT_ID?.trim() || "";

  if (!token) {
    return {
      channel: "TELEGRAM",
      target: chatId || "belum-diatur",
      status: "SKIPPED",
      detail: "TELEGRAM_BOT_TOKEN belum dikonfigurasi.",
    };
  }
  if (!chatId) {
    return {
      channel: "TELEGRAM",
      target: "belum-diatur",
      status: "SKIPPED",
      detail: "TELEGRAM_CHAT_ID belum diisi.",
    };
  }

  try {
    const res = await postWithTimeout(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text: message,
        disable_web_page_preview: true,
      }),
    });
    const data = (await res.json().catch(() => ({}))) as { ok?: boolean; description?: string };
    if (res.ok && data.ok) {
      return {
        channel: "TELEGRAM",
        target: chatId,
        status: "SENT",
        detail: "Terkirim melalui Telegram Bot API.",
      };
    }
    return {
      channel: "TELEGRAM",
      target: chatId,
      status: "FAILED",
      detail: data.description || `Telegram API mengembalikan status HTTP ${res.status}.`,
    };
  } catch {
    return {
      channel: "TELEGRAM",
      target: chatId,
      status: "FAILED",
      detail: "Gagal menghubungi Telegram API.",
    };
  }
}

export async function dispatchFeedFanout(params: {
  channels: FeedChannel[];
  message: string;
  whatsappTarget?: string;
  telegramChatId?: string;
}): Promise<FeedFanoutResult[]> {
  const uniqueChannels = Array.from(new Set(params.channels));
  const tasks = uniqueChannels.map((channel) =>
    channel === "WHATSAPP"
      ? sendWhatsappNotification(params.message, params.whatsappTarget)
      : sendTelegramNotification(params.message, params.telegramChatId),
  );
  return Promise.all(tasks);
}
