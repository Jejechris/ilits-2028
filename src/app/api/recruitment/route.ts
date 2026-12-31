import { NextResponse } from "next/server";
import { resolveApiSession } from "@/modules/access/server";
import {
  allocationStatuses,
  berkasStatuses,
  candidateStages,
  interviewRecommendations,
  onboardingRsvpStatuses,
  type AllocationStatus,
  type BerkasStatus,
  type CandidateStage,
  type InterviewRecommendation,
  type OnboardingRsvp,
  type RecruitmentOverviewResponse,
} from "@/modules/recruitment/types";
import { isValidReferenceUrl } from "@/modules/requests/types";

const UUID_PATTERN = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const LOCAL_DATETIME_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
const NO_STORE_HEADERS = { "Cache-Control": "private, no-store" };

const EMPTY_RECRUITMENT_OVERVIEW: RecruitmentOverviewResponse = {
  can_decide_oprec: false,
  can_evaluate_staff: false,
  is_executive: false,
  units: [],
  lgd_codes: [],
  candidates: [],
  evaluable_staff: [],
  evaluations: [],
  farewell_shortlist: [],
};

function jsonResponse(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: NO_STORE_HEADERS });
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

type ParseResult<T> = { ok: true; value: T } | { ok: false; error: string };

function parseOptionalText(
  raw: unknown,
  label: string,
  options: { min?: number; max: number },
): ParseResult<string | null> {
  if (raw === undefined || raw === null || raw === "") {
    return { ok: true, value: null };
  }
  if (typeof raw !== "string") {
    return { ok: false, error: `Format ${label} tidak valid.` };
  }
  const trimmed = raw.trim();
  if (!trimmed) {
    return { ok: true, value: null };
  }
  if (options.min !== undefined && trimmed.length < options.min) {
    return { ok: false, error: `${label} minimal ${options.min} karakter.` };
  }
  if (trimmed.length > options.max) {
    return { ok: false, error: `${label} maksimal ${options.max} karakter.` };
  }
  return { ok: true, value: trimmed };
}

function parseOptionalScore(raw: unknown, label: string): ParseResult<number | null> {
  if (raw === undefined || raw === null || raw === "") {
    return { ok: true, value: null };
  }
  if (typeof raw === "number") {
    if (!Number.isInteger(raw) || raw < 1 || raw > 5) {
      return { ok: false, error: `${label} harus berupa angka bulat 1 sampai 5.` };
    }
    return { ok: true, value: raw };
  }
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return { ok: true, value: null };
    if (!/^[1-5]$/.test(trimmed)) {
      return { ok: false, error: `${label} harus berupa angka bulat 1 sampai 5.` };
    }
    return { ok: true, value: Number(trimmed) };
  }
  return { ok: false, error: `${label} harus berupa angka bulat 1 sampai 5.` };
}

function parseOptionalDecimal(
  raw: unknown,
  label: string,
  min: number,
  max: number,
): ParseResult<number | null> {
  if (raw === undefined || raw === null || raw === "") {
    return { ok: true, value: null };
  }
  let parsed: number;
  if (typeof raw === "number") {
    parsed = raw;
  } else if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) return { ok: true, value: null };
    parsed = Number(trimmed);
  } else {
    return { ok: false, error: `${label} harus berupa angka antara ${min} dan ${max}.` };
  }

  if (!Number.isFinite(parsed) || parsed < min || parsed > max) {
    return { ok: false, error: `${label} harus berupa angka antara ${min} dan ${max}.` };
  }
  return { ok: true, value: Math.round(parsed * 100) / 100 };
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const rawWorkspace = searchParams.get("workspace")?.trim() || null;
  if (rawWorkspace && !UUID_PATTERN.test(rawWorkspace)) {
    return jsonResponse({ error: "Filter unit workspace tidak valid." }, 400);
  }

  const resolved = await resolveApiSession();
  if (!resolved.ok) {
    return jsonResponse({ error: resolved.error }, resolved.status);
  }

  const { data, error } = await resolved.supabase.rpc("recruitment_overview", {
    p_workspace: rawWorkspace,
  });

  if (error) {
    if (error.code === "42501") {
      return jsonResponse({ error: error.message || "Akses ditolak." }, 403);
    }
    if (error.code === "P0001") {
      return jsonResponse({ error: error.message || "Permintaan tidak valid." }, 400);
    }
    return jsonResponse({ error: "Data Oprec dan penilaian staff belum dapat dimuat." }, 500);
  }

  return jsonResponse(data ?? EMPTY_RECRUITMENT_OVERVIEW);
}

export async function POST(request: Request) {
  const resolved = await resolveApiSession();
  if (!resolved.ok) {
    return jsonResponse({ error: resolved.error }, resolved.status);
  }

  const body = await request.json().catch(() => null);
  if (!isPlainObject(body)) {
    return jsonResponse({ error: "Format data kandidat Oprec tidak valid." }, 400);
  }

  let action: "SAVE" | "DELETE" = "SAVE";
  if (body.action !== undefined && body.action !== null && body.action !== "") {
    if (typeof body.action !== "string") {
      return jsonResponse({ error: "Aksi kandidat tidak valid." }, 400);
    }
    const normalizedAction = body.action.trim().toUpperCase();
    if (normalizedAction !== "SAVE" && normalizedAction !== "DELETE") {
      return jsonResponse({ error: "Aksi kandidat harus SAVE atau DELETE." }, 400);
    }
    action = normalizedAction;
  }

  if (action === "DELETE") {
    if (typeof body.id !== "string" || !UUID_PATTERN.test(body.id.trim())) {
      return jsonResponse({ error: "ID kandidat wajib diisi dan valid untuk menghapus." }, 400);
    }
    const { data: deletedId, error } = await resolved.supabase.rpc("recruitment_candidate_save", {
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
        return jsonResponse({ error: error.message || "Kandidat tidak ditemukan atau tidak valid." }, 400);
      }
      return jsonResponse({ error: "Data kandidat gagal dihapus." }, 500);
    }
    return jsonResponse({ id: deletedId }, 200);
  }

  let candidateId: string | null = null;
  if (body.id !== undefined && body.id !== null && body.id !== "") {
    if (typeof body.id !== "string" || !UUID_PATTERN.test(body.id.trim())) {
      return jsonResponse({ error: "ID kandidat tidak valid." }, 400);
    }
    candidateId = body.id.trim();
  }

  if (typeof body.targetWorkspaceId !== "string" || !UUID_PATTERN.test(body.targetWorkspaceId.trim())) {
    return jsonResponse({ error: "Pilih Divisi atau Sub-Divisi tujuan pendaftar yang valid." }, 400);
  }
  const targetWorkspaceId = body.targetWorkspaceId.trim();

  let secondaryWorkspaceId: string | null = null;
  if (
    body.secondaryWorkspaceId !== undefined &&
    body.secondaryWorkspaceId !== null &&
    body.secondaryWorkspaceId !== ""
  ) {
    if (typeof body.secondaryWorkspaceId !== "string" || !UUID_PATTERN.test(body.secondaryWorkspaceId.trim())) {
      return jsonResponse({ error: "Unit pilihan kedua tidak valid." }, 400);
    }
    secondaryWorkspaceId = body.secondaryWorkspaceId.trim();
  }

  if (typeof body.fullName !== "string") {
    return jsonResponse({ error: "Nama lengkap pendaftar wajib diisi." }, 400);
  }
  const fullName = body.fullName.trim();
  if (fullName.length < 2 || fullName.length > 120) {
    return jsonResponse({ error: "Nama lengkap pendaftar harus antara 2 dan 120 karakter." }, 400);
  }

  const nrpParsed = parseOptionalText(body.nrp, "NRP", { min: 4, max: 32 });
  if (!nrpParsed.ok) return jsonResponse({ error: nrpParsed.error }, 400);

  const emailParsed = parseOptionalText(body.email, "Email pendaftar", { max: 160 });
  if (!emailParsed.ok) return jsonResponse({ error: emailParsed.error }, 400);

  const departmentParsed = parseOptionalText(body.department, "Departemen", { max: 120 });
  if (!departmentParsed.ok) return jsonResponse({ error: departmentParsed.error }, 400);

  const batchYearParsed = parseOptionalText(body.batchYear, "Angkatan", { max: 16 });
  if (!batchYearParsed.ok) return jsonResponse({ error: batchYearParsed.error }, 400);

  let portfolioUrl: string | null = null;
  if (body.portfolioUrl !== undefined && body.portfolioUrl !== null && body.portfolioUrl !== "") {
    if (typeof body.portfolioUrl !== "string") {
      return jsonResponse({ error: "Format tautan CV/portofolio tidak valid." }, 400);
    }
    const trimmed = body.portfolioUrl.trim();
    if (trimmed) {
      if (!isValidReferenceUrl(trimmed) || /[\s<>|"']/.test(trimmed)) {
        return jsonResponse(
          {
            error:
              "Tautan CV/portofolio harus menggunakan domain drive.google.com, docs.google.com, atau canva.com.",
          },
          400,
        );
      }
      portfolioUrl = trimmed;
    }
  }

  let stage: CandidateStage = "SCREENING";
  if (body.stage !== undefined && body.stage !== null && body.stage !== "") {
    if (typeof body.stage !== "string") {
      return jsonResponse({ error: "Tahap seleksi tidak valid." }, 400);
    }
    const normalizedStage = body.stage.trim().toUpperCase();
    if (!candidateStages.includes(normalizedStage as CandidateStage)) {
      return jsonResponse({ error: "Tahap seleksi tidak valid." }, 400);
    }
    stage = normalizedStage as CandidateStage;
  }

  let interviewAt: string | null = null;
  if (body.interviewAt !== undefined && body.interviewAt !== null && body.interviewAt !== "") {
    if (typeof body.interviewAt !== "string") {
      return jsonResponse({ error: "Format jadwal wawancara tidak valid." }, 400);
    }
    const trimmed = body.interviewAt.trim();
    if (trimmed) {
      const validLocal = LOCAL_DATETIME_PATTERN.test(trimmed);
      const validIso = !Number.isNaN(Date.parse(trimmed));
      if (trimmed.length > 40 || (!validLocal && !validIso)) {
        return jsonResponse({ error: "Format jadwal wawancara tidak valid." }, 400);
      }
      interviewAt = trimmed;
    }
  }

  let recommendation: InterviewRecommendation | null = null;
  if (body.recommendation !== undefined && body.recommendation !== null && body.recommendation !== "") {
    if (typeof body.recommendation !== "string") {
      return jsonResponse({ error: "Rekomendasi pewawancara tidak valid." }, 400);
    }
    const normalizedRec = body.recommendation.trim().toUpperCase();
    if (!interviewRecommendations.includes(normalizedRec as InterviewRecommendation)) {
      return jsonResponse({ error: "Rekomendasi pewawancara tidak valid." }, 400);
    }
    recommendation = normalizedRec as InterviewRecommendation;
  }

  const scoreCommitment = parseOptionalScore(body.scoreCommitment, "Skor komitmen");
  if (!scoreCommitment.ok) return jsonResponse({ error: scoreCommitment.error }, 400);

  const scoreCommunication = parseOptionalScore(body.scoreCommunication, "Skor komunikasi");
  if (!scoreCommunication.ok) return jsonResponse({ error: scoreCommunication.error }, 400);

  const scoreSkill = parseOptionalScore(body.scoreSkill, "Skor keahlian bidang");
  if (!scoreSkill.ok) return jsonResponse({ error: scoreSkill.error }, 400);

  const scoreTeamwork = parseOptionalScore(body.scoreTeamwork, "Skor kerja tim");
  if (!scoreTeamwork.ok) return jsonResponse({ error: scoreTeamwork.error }, 400);

  let minutesNotes = "";
  if (body.minutesNotes !== undefined && body.minutesNotes !== null) {
    if (typeof body.minutesNotes !== "string") {
      return jsonResponse({ error: "Format notulensi wawancara tidak valid." }, 400);
    }
    if (body.minutesNotes.length > 6000) {
      return jsonResponse({ error: "Notulensi wawancara maksimal 6000 karakter." }, 400);
    }
    minutesNotes = body.minutesNotes;
  }

  const strengthsParsed = parseOptionalText(body.strengths, "Catatan kelebihan", { max: 1000 });
  if (!strengthsParsed.ok) return jsonResponse({ error: strengthsParsed.error }, 400);

  const concernsParsed = parseOptionalText(body.concerns, "Catatan risiko", { max: 1000 });
  if (!concernsParsed.ok) return jsonResponse({ error: concernsParsed.error }, 400);

  const decisionNoteParsed = parseOptionalText(body.decisionNote, "Catatan keputusan", { max: 500 });
  if (!decisionNoteParsed.ok) return jsonResponse({ error: decisionNoteParsed.error }, 400);

  // Field Migrasi 31: Seleksi Berkas, Aset Divisi, Kode Soal LGD, Sidang Perebutan, & Onboarding
  const berkasScoreParsed = parseOptionalDecimal(body.berkasScore, "Skor seleksi berkas", 0, 99.99);
  if (!berkasScoreParsed.ok) return jsonResponse({ error: berkasScoreParsed.error }, 400);

  let berkasStatus: BerkasStatus = "PENDING";
  if (body.berkasStatus !== undefined && body.berkasStatus !== null && body.berkasStatus !== "") {
    if (typeof body.berkasStatus !== "string") {
      return jsonResponse({ error: "Status seleksi berkas tidak valid." }, 400);
    }
    const normalizedBerkas = body.berkasStatus.trim().toUpperCase();
    if (!berkasStatuses.includes(normalizedBerkas as BerkasStatus)) {
      return jsonResponse({ error: "Status seleksi berkas tidak valid." }, 400);
    }
    berkasStatus = normalizedBerkas as BerkasStatus;
  }

  const divisionAssetNotesParsed = parseOptionalText(
    body.divisionAssetNotes,
    "Catatan ketersediaan alat/aset divisi",
    { max: 500 },
  );
  if (!divisionAssetNotesParsed.ok) {
    return jsonResponse({ error: divisionAssetNotesParsed.error }, 400);
  }

  const lgdCodeParsed = parseOptionalText(body.lgdCode, "Kode soal LGD", { min: 2, max: 32 });
  if (!lgdCodeParsed.ok) return jsonResponse({ error: lgdCodeParsed.error }, 400);

  const interviewRubricAvgParsed = parseOptionalDecimal(
    body.interviewRubricAvg,
    "Rata-rata rubrik wawancara",
    1,
    5,
  );
  if (!interviewRubricAvgParsed.ok) {
    return jsonResponse({ error: interviewRubricAvgParsed.error }, 400);
  }

  let allocationStatus: AllocationStatus = "PENDING";
  if (
    body.allocationStatus !== undefined &&
    body.allocationStatus !== null &&
    body.allocationStatus !== ""
  ) {
    if (typeof body.allocationStatus !== "string") {
      return jsonResponse({ error: "Status sidang perebutan alokasi tidak valid." }, 400);
    }
    const normalizedAlloc = body.allocationStatus.trim().toUpperCase();
    if (!allocationStatuses.includes(normalizedAlloc as AllocationStatus)) {
      return jsonResponse({ error: "Status sidang perebutan alokasi tidak valid." }, 400);
    }
    allocationStatus = normalizedAlloc as AllocationStatus;
  }

  let onboardingRsvp: OnboardingRsvp = "BELUM_KONFIRMASI";
  if (
    body.onboardingRsvp !== undefined &&
    body.onboardingRsvp !== null &&
    body.onboardingRsvp !== ""
  ) {
    if (typeof body.onboardingRsvp !== "string") {
      return jsonResponse({ error: "Status RSVP onboarding tidak valid." }, 400);
    }
    const normalizedRsvp = body.onboardingRsvp.trim().toUpperCase();
    if (!onboardingRsvpStatuses.includes(normalizedRsvp as OnboardingRsvp)) {
      return jsonResponse({ error: "Status RSVP onboarding tidak valid." }, 400);
    }
    onboardingRsvp = normalizedRsvp as OnboardingRsvp;
  }

  const onboardingNotesParsed = parseOptionalText(body.onboardingNotes, "Catatan onboarding", {
    max: 500,
  });
  if (!onboardingNotesParsed.ok) {
    return jsonResponse({ error: onboardingNotesParsed.error }, 400);
  }

  const pInput: Record<string, unknown> = {
    action: "SAVE",
    target_workspace_id: targetWorkspaceId,
    secondary_workspace_id: secondaryWorkspaceId,
    full_name: fullName,
    nrp: nrpParsed.value,
    email: emailParsed.value ? emailParsed.value.toLowerCase() : null,
    department: departmentParsed.value,
    batch_year: batchYearParsed.value,
    portfolio_url: portfolioUrl,
    stage,
    berkas_score: berkasScoreParsed.value,
    berkas_status: berkasStatus,
    division_asset_notes: divisionAssetNotesParsed.value,
    lgd_code: lgdCodeParsed.value ? lgdCodeParsed.value.toUpperCase() : null,
    interview_rubric_avg: interviewRubricAvgParsed.value,
    allocation_status: allocationStatus,
    onboarding_rsvp: onboardingRsvp,
    onboarding_notes: onboardingNotesParsed.value,
    interview_at: interviewAt,
    recommendation,
    score_commitment: scoreCommitment.value,
    score_communication: scoreCommunication.value,
    score_skill: scoreSkill.value,
    score_teamwork: scoreTeamwork.value,
    minutes_notes: minutesNotes,
    strengths: strengthsParsed.value,
    concerns: concernsParsed.value,
    decision_note: decisionNoteParsed.value,
  };
  if (candidateId) {
    pInput.id = candidateId;
  }

  const { data: savedId, error } = await resolved.supabase.rpc("recruitment_candidate_save", {
    p_input: pInput,
  });

  if (error || !savedId) {
    if (error?.code === "42501") {
      return jsonResponse({ error: error.message || "Akses ditolak." }, 403);
    }
    if (error?.code === "P0001") {
      return jsonResponse({ error: error.message || "Data kandidat Oprec tidak valid." }, 400);
    }
    return jsonResponse({ error: "Data kandidat Oprec gagal disimpan." }, 500);
  }

  return jsonResponse({ id: savedId }, candidateId ? 200 : 201);
}
