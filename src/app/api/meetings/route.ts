import { NextResponse } from "next/server";
import { resolveApiSession } from "@/modules/access/server";
import type { MeetingsListResponse } from "@/modules/meetings/types";

const UUID_PATTERN = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const LOCAL_DATETIME_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
const NO_STORE_HEADERS = { "Cache-Control": "private, no-store" };

const EMPTY_MEETINGS_RESPONSE: MeetingsListResponse = {
  manageable_workspaces: [],
  meetings: [],
};

function jsonResponse(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: NO_STORE_HEADERS });
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function GET() {
  const resolved = await resolveApiSession();
  if (!resolved.ok) {
    return jsonResponse({ error: resolved.error }, resolved.status);
  }

  const { data, error } = await resolved.supabase.rpc("meetings_list", { p_limit: 40 });
  if (error) {
    if (error.code === "42501") {
      return jsonResponse({ error: error.message || "Akses ditolak." }, 403);
    }
    if (error.code === "P0001") {
      return jsonResponse({ error: error.message || "Permintaan tidak valid." }, 400);
    }
    return jsonResponse({ error: "Daftar rapat belum dapat dimuat." }, 500);
  }

  return jsonResponse(data ?? EMPTY_MEETINGS_RESPONSE);
}

export async function POST(request: Request) {
  const resolved = await resolveApiSession();
  if (!resolved.ok) {
    return jsonResponse({ error: resolved.error }, resolved.status);
  }

  const body = await request.json().catch(() => null);
  if (!isPlainObject(body)) {
    return jsonResponse({ error: "Format pembuatan rapat tidak valid." }, 400);
  }

  if (typeof body.workspaceId !== "string" || !UUID_PATTERN.test(body.workspaceId.trim())) {
    return jsonResponse({ error: "Pilih workspace penyelenggara rapat yang valid." }, 400);
  }
  const workspaceId = body.workspaceId.trim();

  if (typeof body.title !== "string") {
    return jsonResponse({ error: "Judul rapat wajib diisi." }, 400);
  }
  const title = body.title.trim();
  if (title.length < 3 || title.length > 140) {
    return jsonResponse({ error: "Judul rapat harus antara 3 dan 140 karakter." }, 400);
  }

  let agenda: string | null = null;
  if (body.agenda !== undefined && body.agenda !== null && body.agenda !== "") {
    if (typeof body.agenda !== "string") {
      return jsonResponse({ error: "Format agenda rapat tidak valid." }, 400);
    }
    const trimmed = body.agenda.trim();
    if (trimmed.length > 1000) {
      return jsonResponse({ error: "Agenda rapat maksimal 1000 karakter." }, 400);
    }
    agenda = trimmed || null;
  }

  let location: string | null = null;
  if (body.location !== undefined && body.location !== null && body.location !== "") {
    if (typeof body.location !== "string") {
      return jsonResponse({ error: "Format lokasi atau tautan rapat tidak valid." }, 400);
    }
    const trimmed = body.location.trim();
    if (trimmed.length > 160) {
      return jsonResponse({ error: "Lokasi atau tautan rapat maksimal 160 karakter." }, 400);
    }
    location = trimmed || null;
  }

  let startsAt: string | undefined;
  if (body.startsAt !== undefined && body.startsAt !== null && body.startsAt !== "") {
    if (typeof body.startsAt !== "string") {
      return jsonResponse({ error: "Format waktu mulai rapat tidak valid." }, 400);
    }
    const trimmed = body.startsAt.trim();
    if (trimmed) {
      const validLocal = LOCAL_DATETIME_PATTERN.test(trimmed);
      const validIso = !Number.isNaN(Date.parse(trimmed));
      if (trimmed.length > 40 || (!validLocal && !validIso)) {
        return jsonResponse({ error: "Format waktu mulai rapat tidak valid." }, 400);
      }
      startsAt = trimmed;
    }
  }

  const pInput: Record<string, unknown> = {
    workspace_id: workspaceId,
    title,
    agenda,
    location,
  };
  if (startsAt) {
    pInput.starts_at = startsAt;
  }

  const { data, error } = await resolved.supabase.rpc("meeting_create", {
    p_input: pInput,
  });

  if (error || !data?.id || !data?.checkin_code) {
    if (error?.code === "42501") {
      return jsonResponse({ error: error.message || "Akses ditolak." }, 403);
    }
    if (error?.code === "P0001") {
      return jsonResponse({ error: error.message || "Data sesi rapat tidak valid." }, 400);
    }
    return jsonResponse({ error: "Sesi rapat baru gagal dibuat." }, 500);
  }

  return jsonResponse({ id: data.id, checkin_code: data.checkin_code }, 201);
}
