import { NextResponse } from "next/server";
import { resolveApiSession } from "@/modules/access/server";
import type { LgdCriterionItem } from "@/modules/recruitment/types";

const UUID_PATTERN = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const NO_STORE_HEADERS = { "Cache-Control": "private, no-store" };

function jsonResponse(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: NO_STORE_HEADERS });
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

type ParseResult<T> = { ok: true; value: T } | { ok: false; error: string };

function parseCriteria(raw: unknown): ParseResult<LgdCriterionItem[]> {
  if (raw === undefined || raw === null) {
    return { ok: true, value: [] };
  }
  if (!Array.isArray(raw)) {
    return { ok: false, error: "Rubrik kriteria LGD harus berupa daftar." };
  }
  if (raw.length > 12) {
    return { ok: false, error: "Rubrik kriteria LGD maksimal 12 indikator." };
  }

  const parsed: LgdCriterionItem[] = [];
  for (let i = 0; i < raw.length; i++) {
    const item = raw[i];
    if (!isPlainObject(item)) {
      return { ok: false, error: `Format kriteria LGD ke-${i + 1} tidak valid.` };
    }
    const label = typeof item.label === "string" ? item.label.trim() : "";
    if (label.length < 2 || label.length > 120) {
      return {
        ok: false,
        error: `Label kriteria LGD ke-${i + 1} harus antara 2 dan 120 karakter.`,
      };
    }
    const rawKey =
      typeof item.key === "string" && item.key.trim().length > 0
        ? item.key.trim().toLowerCase()
        : label
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, "_")
            .replace(/^_+|_+$/g, "")
            .slice(0, 48) || `kriteria_${i + 1}`;
    const scaleMin =
      typeof item.scale_min === "number" && Number.isInteger(item.scale_min) ? item.scale_min : 1;
    const scaleMax =
      typeof item.scale_max === "number" && Number.isInteger(item.scale_max) ? item.scale_max : 4;
    if (scaleMin < 1 || scaleMax > 4 || scaleMin >= scaleMax) {
      return { ok: false, error: "Skala rubrik LGD wajib berada dalam rentang 1 sampai 4." };
    }
    parsed.push({
      key: rawKey.slice(0, 48),
      label,
      scale_min: scaleMin,
      scale_max: scaleMax,
    });
  }
  return { ok: true, value: parsed };
}

export async function POST(request: Request) {
  const resolved = await resolveApiSession();
  if (!resolved.ok) {
    return jsonResponse({ error: resolved.error }, resolved.status);
  }

  const body = await request.json().catch(() => null);
  if (!isPlainObject(body)) {
    return jsonResponse({ error: "Format data kode soal LGD tidak valid." }, 400);
  }

  let action: "SAVE" | "DELETE" = "SAVE";
  if (body.action !== undefined && body.action !== null && body.action !== "") {
    if (typeof body.action !== "string") {
      return jsonResponse({ error: "Aksi kode soal LGD tidak valid." }, 400);
    }
    const normalized = body.action.trim().toUpperCase();
    if (normalized !== "SAVE" && normalized !== "DELETE") {
      return jsonResponse({ error: "Aksi kode soal LGD harus SAVE atau DELETE." }, 400);
    }
    action = normalized;
  }

  if (action === "DELETE") {
    if (typeof body.id !== "string" || !UUID_PATTERN.test(body.id.trim())) {
      return jsonResponse({ error: "ID kode soal LGD wajib valid untuk menghapus." }, 400);
    }
    const { data: deletedId, error } = await resolved.supabase.rpc("recruitment_lgd_code_save", {
      p_input: {
        action: "DELETE",
        id: body.id.trim(),
      },
    });
    if (error || !deletedId) {
      if (error?.code === "42501") {
        return jsonResponse({ error: error.message || "Akses ditolak." }, 403);
      }
      if (error?.code === "P0001") {
        return jsonResponse({ error: error.message || "Kode soal LGD tidak ditemukan." }, 400);
      }
      return jsonResponse({ error: "Kode soal LGD gagal dihapus." }, 500);
    }
    return jsonResponse({ id: deletedId }, 200);
  }

  let id: string | null = null;
  if (body.id !== undefined && body.id !== null && body.id !== "") {
    if (typeof body.id !== "string" || !UUID_PATTERN.test(body.id.trim())) {
      return jsonResponse({ error: "ID kode soal LGD tidak valid." }, 400);
    }
    id = body.id.trim();
  }

  if (typeof body.workspaceId !== "string" || !UUID_PATTERN.test(body.workspaceId.trim())) {
    return jsonResponse({ error: "Pilih unit organisasi pemilik bank soal LGD." }, 400);
  }
  const workspaceId = body.workspaceId.trim();

  if (typeof body.dayLabel !== "string") {
    return jsonResponse({ error: "Label hari LGD wajib diisi." }, 400);
  }
  const dayLabel = body.dayLabel.trim();
  if (dayLabel.length < 1 || dayLabel.length > 40) {
    return jsonResponse({ error: "Label hari LGD harus antara 1 dan 40 karakter." }, 400);
  }

  if (typeof body.questionCode !== "string") {
    return jsonResponse({ error: "Kode soal LGD wajib diisi." }, 400);
  }
  const questionCode = body.questionCode.trim().toUpperCase();
  if (questionCode.length < 2 || questionCode.length > 32) {
    return jsonResponse({ error: "Kode soal LGD harus antara 2 dan 32 karakter." }, 400);
  }

  if (typeof body.promptSummary !== "string") {
    return jsonResponse({ error: "Ringkasan kasus LGD wajib diisi." }, 400);
  }
  const promptSummary = body.promptSummary.trim();
  if (promptSummary.length < 5 || promptSummary.length > 1500) {
    return jsonResponse({ error: "Ringkasan kasus LGD harus antara 5 dan 1500 karakter." }, 400);
  }

  const criteriaParsed = parseCriteria(body.criteriaJson);
  if (!criteriaParsed.ok) {
    return jsonResponse({ error: criteriaParsed.error }, 400);
  }

  const isActive = body.isActive === undefined ? true : Boolean(body.isActive);

  const pInput: Record<string, unknown> = {
    action: "SAVE",
    workspace_id: workspaceId,
    day_label: dayLabel,
    question_code: questionCode,
    prompt_summary: promptSummary,
    criteria_json: criteriaParsed.value,
    is_active: isActive,
  };
  if (id) pInput.id = id;

  const { data: savedId, error } = await resolved.supabase.rpc("recruitment_lgd_code_save", {
    p_input: pInput,
  });

  if (error || !savedId) {
    if (error?.code === "42501") {
      return jsonResponse({ error: error.message || "Akses ditolak." }, 403);
    }
    if (error?.code === "23505") {
      return jsonResponse(
        { error: `Kode soal ${questionCode} sudah terdaftar pada unit tersebut.` },
        409,
      );
    }
    if (error?.code === "P0001") {
      return jsonResponse({ error: error.message || "Data kode soal LGD tidak valid." }, 400);
    }
    return jsonResponse({ error: "Kode soal LGD gagal disimpan." }, 500);
  }

  return jsonResponse({ id: savedId }, id ? 200 : 201);
}
