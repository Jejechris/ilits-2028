import { NextResponse } from "next/server";
import { resolveApiSession } from "@/modules/access/server";
import type { MeetingActionItem } from "@/modules/meetings/types";

const UUID_PATTERN = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const ISO_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;
const NO_STORE_HEADERS = { "Cache-Control": "private, no-store" };

function jsonResponse(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: NO_STORE_HEADERS });
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isValidIsoDate(raw: string): boolean {
  const match = ISO_DATE_PATTERN.exec(raw);
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const dt = new Date(Date.UTC(year, month - 1, day));
  return (
    dt.getUTCFullYear() === year &&
    dt.getUTCMonth() === month - 1 &&
    dt.getUTCDate() === day
  );
}

function parseActionItems(raw: unknown): { ok: true; items: MeetingActionItem[] } | { ok: false; error: string } {
  if (!Array.isArray(raw)) {
    return { ok: false, error: "Format daftar tindak lanjut tidak valid." };
  }
  if (raw.length > 40) {
    return { ok: false, error: "Daftar tindak lanjut maksimal 40 item." };
  }

  const items: MeetingActionItem[] = [];
  for (let i = 0; i < raw.length; i++) {
    const entry = raw[i];
    if (!isPlainObject(entry)) {
      return { ok: false, error: `Format item tindak lanjut #${i + 1} tidak valid.` };
    }

    if (typeof entry.id !== "string" || !entry.id.trim() || entry.id.trim().length > 64) {
      return { ok: false, error: `ID item tindak lanjut #${i + 1} tidak valid.` };
    }
    if (typeof entry.text !== "string") {
      return { ok: false, error: `Deskripsi tindak lanjut #${i + 1} wajib diisi.` };
    }
    const text = entry.text.trim();
    if (text.length < 1 || text.length > 300) {
      return { ok: false, error: `Deskripsi tindak lanjut #${i + 1} harus antara 1 dan 300 karakter.` };
    }

    let owner = "";
    if (entry.owner !== undefined && entry.owner !== null) {
      if (typeof entry.owner !== "string") {
        return { ok: false, error: `PIC tindak lanjut #${i + 1} tidak valid.` };
      }
      owner = entry.owner.trim();
      if (owner.length > 100) {
        return { ok: false, error: `PIC tindak lanjut #${i + 1} maksimal 100 karakter.` };
      }
    }

    if (typeof entry.done !== "boolean") {
      return { ok: false, error: `Status selesai tindak lanjut #${i + 1} tidak valid.` };
    }

    let dueDate: string | null = null;
    if (entry.due_date !== undefined && entry.due_date !== null && entry.due_date !== "") {
      if (typeof entry.due_date !== "string" || !isValidIsoDate(entry.due_date.trim())) {
        return { ok: false, error: `Format tenggat tindak lanjut #${i + 1} harus YYYY-MM-DD.` };
      }
      dueDate = entry.due_date.trim();
    }

    let convertedRequestId: string | null = null;
    if (
      entry.converted_request_id !== undefined &&
      entry.converted_request_id !== null &&
      entry.converted_request_id !== ""
    ) {
      if (typeof entry.converted_request_id !== "string" || !UUID_PATTERN.test(entry.converted_request_id.trim())) {
        return { ok: false, error: `ID request terhubung pada item #${i + 1} tidak valid.` };
      }
      convertedRequestId = entry.converted_request_id.trim();
    }

    const sanitized: MeetingActionItem = {
      id: entry.id.trim(),
      text,
      owner,
      done: entry.done,
    };
    if (dueDate) sanitized.due_date = dueDate;
    if (convertedRequestId) sanitized.converted_request_id = convertedRequestId;
    items.push(sanitized);
  }

  return { ok: true, items };
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ meetingId: string }> },
) {
  const { meetingId } = await context.params;
  if (!UUID_PATTERN.test(meetingId)) {
    return jsonResponse({ error: "ID rapat tidak valid." }, 400);
  }

  const resolved = await resolveApiSession();
  if (!resolved.ok) {
    return jsonResponse({ error: resolved.error }, resolved.status);
  }

  const body = await request.json().catch(() => null);
  if (!isPlainObject(body)) {
    return jsonResponse({ error: "Format pembaruan rapat tidak valid." }, 400);
  }

  const pInput: Record<string, unknown> = {};

  if (body.checkinOpen !== undefined) {
    if (typeof body.checkinOpen !== "boolean") {
      return jsonResponse({ error: "Status buka/tutup presensi harus boolean." }, 400);
    }
    pInput.checkin_open = body.checkinOpen;
  }

  if (body.minutesMd !== undefined) {
    if (typeof body.minutesMd !== "string") {
      return jsonResponse({ error: "Format notulensi rapat tidak valid." }, 400);
    }
    if (body.minutesMd.length > 8000) {
      return jsonResponse({ error: "Notulensi rapat maksimal 8000 karakter." }, 400);
    }
    pInput.minutes_md = body.minutesMd;
  }

  if (body.actionItems !== undefined) {
    const parsed = parseActionItems(body.actionItems);
    if (!parsed.ok) {
      return jsonResponse({ error: parsed.error }, 400);
    }
    pInput.action_items = parsed.items;
  }

  if (Object.keys(pInput).length === 0) {
    return jsonResponse({ error: "Tidak ada perubahan rapat yang dikirim." }, 400);
  }

  const { data: id, error } = await resolved.supabase.rpc("meeting_update", {
    p_meeting_id: meetingId,
    p_input: pInput,
  });

  if (error || !id) {
    if (error?.code === "42501") {
      return jsonResponse({ error: error.message || "Akses ditolak." }, 403);
    }
    if (error?.code === "P0001") {
      return jsonResponse({ error: error.message || "Pembaruan rapat tidak valid." }, 400);
    }
    return jsonResponse({ error: "Data rapat gagal diperbarui." }, 500);
  }

  return jsonResponse({ id });
}
