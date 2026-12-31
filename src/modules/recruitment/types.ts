import {
  canManageEventPosition,
  isOrgAdminPosition,
  type OrgUnitType,
  type Position,
} from "../access/policy";

export type CandidateStage = "SCREENING" | "INTERVIEW" | "ACCEPTED" | "WAITLIST" | "REJECTED";

export type BerkasStatus = "PENDING" | "LOLOS_BERKAS" | "GUGUR";

export type AllocationStatus = "PENDING" | "DIPEREBUTKAN" | "FIKSASI";

export type OnboardingRsvp = "BELUM_KONFIRMASI" | "HADIR" | "IZIN";

export type InterviewRecommendation =
  | "STRONGLY_RECOMMEND"
  | "RECOMMEND"
  | "CONSIDER"
  | "DO_NOT_RECOMMEND";

export type EvaluationPeriod = "PRA_EVENT" | "MENUJU_HARI_H" | "HARI_H" | "EVALUASI_AKHIR";

export interface LgdCriterionItem {
  key: string;
  label: string;
  scale_min?: number;
  scale_max?: number;
}

export interface LgdQuestionCodeItem {
  id: string;
  workspace_id: string;
  workspace_name: string;
  day_label: string;
  question_code: string;
  prompt_summary: string;
  criteria_json: LgdCriterionItem[];
  is_active: boolean;
  created_by_name: string | null;
  can_delete: boolean;
  updated_at: string;
}

export interface RecruitmentUnitOption {
  id: string;
  name: string;
  unit_type: OrgUnitType | null;
  parent_name: string | null;
  position: Position;
  can_decide: boolean;
  can_evaluate: boolean;
}

export interface RecruitmentCandidate {
  id: string;
  org_root_id: string;
  target_workspace_id: string;
  target_name: string;
  target_unit_type: OrgUnitType | null;
  secondary_workspace_id: string | null;
  secondary_name: string | null;
  full_name: string;
  nrp: string | null;
  email: string | null;
  department: string | null;
  batch_year: string | null;
  portfolio_url: string | null;
  stage: CandidateStage;
  berkas_score?: number | null;
  berkas_status?: BerkasStatus;
  division_asset_notes?: string | null;
  lgd_code?: string | null;
  interview_rubric_avg?: number | null;
  allocation_status?: AllocationStatus;
  onboarding_rsvp?: OnboardingRsvp;
  onboarding_notes?: string | null;
  interview_at: string | null;
  recommendation: InterviewRecommendation | null;
  score_commitment: number | null;
  score_communication: number | null;
  score_skill: number | null;
  score_teamwork: number | null;
  avg_score: number | null;
  minutes_notes: string;
  strengths: string | null;
  concerns: string | null;
  decision_note: string | null;
  interviewer_name: string;
  decided_by_name: string | null;
  decided_at: string | null;
  created_at: string;
  updated_at: string;
  can_edit: boolean;
  can_decide: boolean;
  can_delete: boolean;
}

export interface EvaluableStaffMember {
  user_id: string;
  workspace_id: string;
  workspace_name: string;
  workspace_unit_type: OrgUnitType | null;
  position: Position;
  name: string;
  username: string;
  email: string;
  meeting_checkins_count: number;
  completed_tasks_count: number;
}

export interface StaffEvaluationItem {
  id: string;
  workspace_id: string;
  workspace_name: string;
  staff_user_id: string;
  staff_name: string;
  staff_username: string;
  staff_position: string;
  evaluator_id: string;
  evaluator_name: string;
  period: EvaluationPeriod;
  attendance_score: number;
  delivery_score: number;
  initiative_score: number;
  communication_score: number;
  avg_score: number;
  appreciation_note: string | null;
  improvement_note: string | null;
  farewell_nominee: boolean;
  farewell_award_tag: string | null;
  meeting_checkins_count: number;
  created_at: string;
  updated_at: string;
}

export interface FarewellShortlistItem {
  staff_user_id: string;
  staff_name: string;
  staff_username: string;
  workspace_name: string;
  eval_count: number;
  avg_total: number;
  nominee_votes: number;
  award_tags: string[];
  meeting_checkins_count: number;
}

export interface RecruitmentOverviewResponse {
  can_decide_oprec: boolean;
  can_evaluate_staff: boolean;
  is_executive: boolean;
  units: RecruitmentUnitOption[];
  lgd_codes?: LgdQuestionCodeItem[];
  candidates: RecruitmentCandidate[];
  evaluable_staff: EvaluableStaffMember[];
  evaluations: StaffEvaluationItem[];
  farewell_shortlist: FarewellShortlistItem[];
}

export const candidateStages: CandidateStage[] = [
  "SCREENING",
  "INTERVIEW",
  "ACCEPTED",
  "WAITLIST",
  "REJECTED",
];

export const candidateStageLabels: Record<CandidateStage, string> = {
  SCREENING: "Screening Berkas",
  INTERVIEW: "Wawancara",
  ACCEPTED: "Diterima",
  WAITLIST: "Waitlist / Cadangan",
  REJECTED: "Belum Lolos",
};

export const berkasStatuses: BerkasStatus[] = ["PENDING", "LOLOS_BERKAS", "GUGUR"];

export const berkasStatusLabels: Record<BerkasStatus, string> = {
  PENDING: "Menunggu Screening",
  LOLOS_BERKAS: "Lolos Berkas",
  GUGUR: "Gugur Berkas",
};

export const allocationStatuses: AllocationStatus[] = ["PENDING", "DIPEREBUTKAN", "FIKSASI"];

export const allocationStatusLabels: Record<AllocationStatus, string> = {
  PENDING: "Belum Pleno",
  DIPEREBUTKAN: "Diperebutkan",
  FIKSASI: "Fiksasi Alokasi",
};

export const onboardingRsvpStatuses: OnboardingRsvp[] = [
  "BELUM_KONFIRMASI",
  "HADIR",
  "IZIN",
];

export const onboardingRsvpLabels: Record<OnboardingRsvp, string> = {
  BELUM_KONFIRMASI: "Belum Konfirmasi",
  HADIR: "Hadir First Gathering",
  IZIN: "Izin / Berhalangan",
};

/** Rubrik bawaan penilaian LGD skala 1–4 sesuai standar Oprec ILITS. */
export const defaultLgdCriteria: LgdCriterionItem[] = [
  { key: "problem_analysis", label: "Analisis Masalah & Kritis", scale_min: 1, scale_max: 4 },
  { key: "communication", label: "Komunikasi & Artikulasi", scale_min: 1, scale_max: 4 },
  { key: "teamwork", label: "Kolaborasi & Mendengarkan", scale_min: 1, scale_max: 4 },
  { key: "solution_initiative", label: "Inisiatif & Solusi Realistis", scale_min: 1, scale_max: 4 },
];

export type RecruitmentFeature =
  | "oprec_interview"
  | "lgd_bank_write"
  | "lgd_bank_delete"
  | "oprec_decision_and_fiksasi"
  | "staff_evaluation";

/**
 * Memverifikasi matriks RBAC modul Rekrutmen & Penilaian Staff (selaras dengan RPC SQL Migrasi 27 & 31):
 * - `STAFF` (dan `OWNER` workspace personal) diblokir total dari seluruh fitur `recruitment_ops`.
 * - `STAFF_AHLI` hanya boleh mengakses Oprec, notulensi wawancara, & penulisan bank kode LGD
 *   (diblokir dari keputusan akhir / `FIKSASI`, penghapusan kode LGD, dan penilaian berkala staff).
 * - `KASUBDIV`/`WAKASUBDIV` dapat menetapkan keputusan akhir & `FIKSASI` serta menilai staff.
 * - `PO`/`BPH`/`KADIV`/`WAKADIV` memiliki akses penuh termasuk penghapusan arsip.
 */
export function canAccessRecruitmentFeature(
  position: Position,
  feature: RecruitmentFeature,
): boolean {
  if (position === "STAFF" || position === "OWNER") {
    return false;
  }
  switch (feature) {
    case "oprec_interview":
    case "lgd_bank_write":
      return true;
    case "oprec_decision_and_fiksasi":
    case "staff_evaluation":
      return canManageEventPosition(position);
    case "lgd_bank_delete":
      return isOrgAdminPosition(position);
  }
}

/** Menghitung rata-rata rubrik LGD skala 1–4 yang terisi (mengembalikan null jika semua kosong). */
export function computeLgdScaleAverage(scores: Array<number | null | undefined>): number | null {
  const valid = scores.filter(
    (s): s is number => typeof s === "number" && Number.isFinite(s) && s >= 1 && s <= 4,
  );
  if (valid.length === 0) return null;
  const total = valid.reduce((sum, val) => sum + val, 0);
  return Math.round((total / valid.length) * 100) / 100;
}

export const interviewRecommendations: InterviewRecommendation[] = [
  "STRONGLY_RECOMMEND",
  "RECOMMEND",
  "CONSIDER",
  "DO_NOT_RECOMMEND",
];

export const interviewRecommendationLabels: Record<InterviewRecommendation, string> = {
  STRONGLY_RECOMMEND: "Sangat Direkomendasikan",
  RECOMMEND: "Direkomendasikan",
  CONSIDER: "Dipertimbangkan",
  DO_NOT_RECOMMEND: "Tidak Direkomendasikan",
};

export const evaluationPeriods: EvaluationPeriod[] = [
  "PRA_EVENT",
  "MENUJU_HARI_H",
  "HARI_H",
  "EVALUASI_AKHIR",
];

export const evaluationPeriodLabels: Record<EvaluationPeriod, string> = {
  PRA_EVENT: "Periode 1 · Pra-Event",
  MENUJU_HARI_H: "Periode 2 · Menuju Hari-H",
  HARI_H: "Periode 3 · Eksekusi Hari-H",
  EVALUASI_AKHIR: "Evaluasi Akhir · Nominasi Farewell",
};

export const suggestedAwardTags: string[] = [
  "Best Staff Divisi",
  "Most Responsive",
  "Unsung Hero",
  "Best Team Player",
  "Rookie of ILITS 2028",
];

/** Menghitung rata-rata skor rubrik 1..5 yang terisi (mengembalikan null jika semua kosong). */
export function computeRubricAverage(scores: Array<number | null | undefined>): number | null {
  const valid = scores.filter((s): s is number => typeof s === "number" && Number.isFinite(s) && s >= 1 && s <= 5);
  if (valid.length === 0) return null;
  const total = valid.reduce((sum, val) => sum + val, 0);
  return Math.round((total / valid.length) * 100) / 100;
}

/** Memetakan skor rata-rata 1..5 ke predikat evaluasi kinerja yang mudah dibaca. */
export function evaluationGradeLabel(avgScore: number): string {
  if (avgScore >= 4.5) return "Istimewa (Kandidat Best Staff)";
  if (avgScore >= 3.8) return "Sangat Baik";
  if (avgScore >= 3.0) return "Baik / Stabil";
  return "Perlu Pendampingan";
}

/** Menghasilkan baris CSV bersih (aman dari formula injection) untuk daftar kandidat diterima atau penilaian staff. */
export function escapeCsvCell(raw: string | number | boolean | null | undefined): string {
  const str = String(raw ?? "");
  const safe = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str;
  return `"${safe.replace(/"/g, '""')}"`;
}
