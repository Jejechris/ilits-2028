import { NextResponse } from "next/server";
import { resolveApiSession } from "@/modules/access/server";
import { normalizeCheckinCode } from "@/modules/meetings/types";

const NO_STORE_HEADERS = { "Cache-Control": "private, no-store" };

function jsonResponse(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: NO_STORE_HEADERS });
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function POST(request: Request) {
  const resolved = await resolveApiSession();
  if (!resolved.ok) {
    return jsonResponse({ error: resolved.error }, resolved.status);
  }

  const body = await request.json().catch(() => null);
  if (!isPlainObject(body)) {
    return jsonResponse({ error: "Format presensi rapat tidak valid." }, 400);
  }

  if (typeof body.code !== "string") {
    return jsonResponse({ error: "Masukkan kode presensi rapat 6 karakter yang valid." }, 400);
  }
  const alnumOnly = body.code.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const code = normalizeCheckinCode(body.code);
  if (alnumOnly.length !== 6 || code.length !== 6) {
    return jsonResponse({ error: "Kode presensi rapat harus tepat 6 karakter alfanumerik." }, 400);
  }

  let note: string | null = null;
  if (body.note !== undefined && body.note !== null && body.note !== "") {
    if (typeof body.note !== "string") {
      return jsonResponse({ error: "Format catatan kehadiran tidak valid." }, 400);
    }
    const trimmed = body.note.trim();
    if (trimmed.length > 200) {
      return jsonResponse({ error: "Catatan kehadiran maksimal 200 karakter." }, 400);
    }
    note = trimmed || null;
  }

  const { data, error } = await resolved.supabase.rpc("meeting_checkin", {
    p_code: code,
    p_note: note,
  });

  if (error || !data?.meeting_id) {
    if (error?.code === "42501") {
      return jsonResponse({ error: error.message || "Akses ditolak." }, 403);
    }
    if (error?.code === "P0001") {
      return jsonResponse({ error: error.message || "Presensi tidak dapat dicatat." }, 400);
    }
    return jsonResponse({ error: "Presensi rapat gagal dicatat." }, 500);
  }

  return jsonResponse({
    meeting_id: data.meeting_id,
    title: data.title,
    checked_in_at: data.checked_in_at,
  });
}
