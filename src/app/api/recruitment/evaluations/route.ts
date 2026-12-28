import { NextResponse } from "next/server";
import { resolveApiSession } from "@/modules/access/server";
import { evaluationPeriods, type EvaluationPeriod } from "@/modules/recruitment/types";

const UUID_PATTERN = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const NO_STORE_HEADERS = { "Cache-Control": "private, no-store" };

function jsonResponse(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: NO_STORE_HEADERS });
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

type ParseResult<T> = { ok: true; value: T } | { ok: false; error: string };

function parseRequiredScore(raw: unknown, label: string): ParseResult<number> {
  if (typeof raw === "number") {
    if (!Number.isInteger(raw) || raw < 1 || raw > 5) {
      return { ok: false, error: `${label} wajib berupa angka bulat 1 sampai 5.` };
    }
    return { ok: true, value: raw };
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (/^[1-5]$/.test(trimmed)) {
      return { ok: true, value: Number(trimmed) };
    }
  }
  return { ok: false, error: `${label} wajib berupa angka bulat 1 sampai 5.` };
}

function parseOptionalText(raw: unknown, label: string, max: number): ParseResult<string | null> {
  if (raw === undefined || raw === null || raw === "") {
    return { ok: true, value: null };
  }
  if (typeof raw !== "string") {
    return { ok: false, error: `Format ${label} tidak valid.` };
  }
  const trimmed = raw.trim();
  if (!trimmed) return { ok: true, value: null };
  if (trimmed.length > max) {
    return { ok: false, error: `${label} maksimal ${max} karakter.` };
  }
  return { ok: true, value: trimmed };
}

export async function POST(request: Request) {
  const resolved = await resolveApiSession();
  if (!resolved.ok) {
    return jsonResponse({ error: resolved.error }, resolved.status);
  }

  const body = await request.json().catch(() => null);
  if (!isPlainObject(body)) {
    return jsonResponse({ error: "Format penilaian kinerja staff tidak valid." }, 400);
  }

  if (typeof body.workspaceId !== "string" || !UUID_PATTERN.test(body.workspaceId.trim())) {
    return jsonResponse({ error: "Pilih unit organisasi yang valid." }, 400);
  }
  const workspaceId = body.workspaceId.trim();

  if (typeof body.staffUserId !== "string" || !UUID_PATTERN.test(body.staffUserId.trim())) {
    return jsonResponse({ error: "Pilih nama staff yang akan dinilai." }, 400);
  }
  const staffUserId = body.staffUserId.trim();

  if (typeof body.period !== "string") {
    return jsonResponse({ error: "Periode penilaian wajib dipilih." }, 400);
  }
  const normalizedPeriod = body.period.trim().toUpperCase();
  if (!evaluationPeriods.includes(normalizedPeriod as EvaluationPeriod)) {
    return jsonResponse({ error: "Periode penilaian tidak valid." }, 400);
  }
  const period = normalizedPeriod as EvaluationPeriod;

  const attendanceScore = parseRequiredScore(body.attendanceScore, "Skor kehadiran & ketepatan");
  if (!attendanceScore.ok) return jsonResponse({ error: attendanceScore.error }, 400);

  const deliveryScore = parseRequiredScore(body.deliveryScore, "Skor kualitas & ketuntasan tugas");
  if (!deliveryScore.ok) return jsonResponse({ error: deliveryScore.error }, 400);

  const initiativeScore = parseRequiredScore(body.initiativeScore, "Skor inisiatif & kolaborasi");
  if (!initiativeScore.ok) return jsonResponse({ error: initiativeScore.error }, 400);

  const communicationScore = parseRequiredScore(body.communicationScore, "Skor komunikasi & sikap");
  if (!communicationScore.ok) return jsonResponse({ error: communicationScore.error }, 400);

  const appreciationNote = parseOptionalText(body.appreciationNote, "Catatan apresiasi", 1000);
  if (!appreciationNote.ok) return jsonResponse({ error: appreciationNote.error }, 400);

  const improvementNote = parseOptionalText(body.improvementNote, "Catatan perbaikan", 1000);
  if (!improvementNote.ok) return jsonResponse({ error: improvementNote.error }, 400);

  let farewellNominee = false;
  if (body.farewellNominee !== undefined && body.farewellNominee !== null) {
    if (typeof body.farewellNominee !== "boolean") {
      return jsonResponse({ error: "Status nominasi Farewell Party harus berupa boolean." }, 400);
    }
    farewellNominee = body.farewellNominee;
  }

  const farewellAwardTag = parseOptionalText(body.farewellAwardTag, "Label kategori Farewell Party", 80);
  if (!farewellAwardTag.ok) return jsonResponse({ error: farewellAwardTag.error }, 400);

  const { data: savedId, error } = await resolved.supabase.rpc("staff_evaluation_save", {
    p_input: {
      workspace_id: workspaceId,
      staff_user_id: staffUserId,
      period,
      attendance_score: attendanceScore.value,
      delivery_score: deliveryScore.value,
      initiative_score: initiativeScore.value,
      communication_score: communicationScore.value,
      appreciation_note: appreciationNote.value,
      improvement_note: improvementNote.value,
      farewell_nominee: farewellNominee,
      farewell_award_tag: farewellNominee ? farewellAwardTag.value : null,
    },
  });

  if (error || !savedId) {
    if (error?.code === "42501") {
      return jsonResponse({ error: error.message || "Akses penilaian kinerja staff ditolak." }, 403);
    }
    if (error?.code === "P0001") {
      return jsonResponse({ error: error.message || "Data penilaian kinerja staff tidak valid." }, 400);
    }
    return jsonResponse({ error: "Penilaian kinerja staff gagal disimpan." }, 500);
  }

  return jsonResponse({ id: savedId }, 200);
}
