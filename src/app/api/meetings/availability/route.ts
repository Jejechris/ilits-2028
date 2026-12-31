import { NextResponse } from "next/server";
import { resolveApiSession } from "@/modules/access/server";
import {
  availabilityStatuses,
  type AvailabilityStatus,
  type MeetingAvailabilityMatrixResponse,
} from "@/modules/meetings/types";

const UUID_PATTERN = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const NO_STORE_HEADERS = { "Cache-Control": "private, no-store" };

const EMPTY_MATRIX: MeetingAvailabilityMatrixResponse = {
  active_workspace_id: null,
  can_view_heatmap: false,
  workspaces: [],
  my_slots: [],
  respondent_count: 0,
  respondents: [],
  heatmap: [],
};

function jsonResponse(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: NO_STORE_HEADERS });
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const rawWorkspace = searchParams.get("workspace")?.trim() || null;
  if (rawWorkspace && !UUID_PATTERN.test(rawWorkspace)) {
    return jsonResponse({ error: "ID workspace tidak valid." }, 400);
  }

  const resolved = await resolveApiSession();
  if (!resolved.ok) {
    return jsonResponse({ error: resolved.error }, resolved.status);
  }

  const { data, error } = await resolved.supabase.rpc("meeting_availability_matrix", {
    p_workspace: rawWorkspace,
  });

  if (error) {
    const status = error.code === "42501" ? 403 : error.code === "P0001" ? 400 : 500;
    return jsonResponse(
      { error: (status === 403 || status === 400) && error.message ? error.message : "Matriks Kesibukan Bolo belum dapat dimuat." },
      status,
    );
  }

  return jsonResponse(data ?? EMPTY_MATRIX);
}

export async function POST(request: Request) {
  const resolved = await resolveApiSession();
  if (!resolved.ok) {
    return jsonResponse({ error: resolved.error }, resolved.status);
  }

  const body = await request.json().catch(() => null);
  if (!isPlainObject(body)) {
    return jsonResponse({ error: "Format data Kesibukan Bolo tidak valid." }, 400);
  }

  if (typeof body.workspaceId !== "string" || !UUID_PATTERN.test(body.workspaceId.trim())) {
    return jsonResponse({ error: "Pilih unit organisasi yang valid." }, 400);
  }
  const workspaceId = body.workspaceId.trim();

  if (!Array.isArray(body.slots) || body.slots.length > 112) {
    return jsonResponse({ error: "Daftar slot jam harus berupa array (maksimal 112 slot)." }, 400);
  }

  const validatedSlots: Array<{ day_of_week: number; hour_slot: number; status: string }> = [];
  for (const raw of body.slots) {
    if (!isPlainObject(raw)) {
      return jsonResponse({ error: "Format item slot jam tidak valid." }, 400);
    }
    const day = Number(raw.day_of_week);
    const hour = Number(raw.hour_slot);
    if (!Number.isInteger(day) || day < 1 || day > 7 || !Number.isInteger(hour) || hour < 7 || hour > 22) {
      return jsonResponse({ error: "Hari wajib 1–7 (Senin–Minggu) dan jam wajib 7–22." }, 400);
    }
    const status = typeof raw.status === "string" ? raw.status.trim().toUpperCase() : "";
    if (status !== "CLEAR" && !availabilityStatuses.includes(status as AvailabilityStatus)) {
      return jsonResponse({ error: "Status slot harus AKADEMIK, NON_AKADEMIK, FREE_TIME, atau CLEAR." }, 400);
    }
    validatedSlots.push({ day_of_week: day, hour_slot: hour, status });
  }

  const { data: savedCount, error } = await resolved.supabase.rpc("meeting_availability_save", {
    p_workspace: workspaceId,
    p_slots: validatedSlots,
  });

  if (error) {
    const status = error.code === "42501" ? 403 : error.code === "P0001" ? 400 : 500;
    return jsonResponse(
      { error: (status === 403 || status === 400) && error.message ? error.message : "Jadwal Kesibukan Bolo gagal disimpan." },
      status,
    );
  }

  return jsonResponse({ savedCount: savedCount ?? 0 }, 200);
}
