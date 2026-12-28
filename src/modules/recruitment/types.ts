import type { OrgUnitType, Position } from "@/modules/access/policy";

export type CandidateStage = "SCREENING" | "INTERVIEW" | "ACCEPTED" | "WAITLIST" | "REJECTED";

export type InterviewRecommendation =
  | "STRONGLY_RECOMMEND"
  | "RECOMMEND"
  | "CONSIDER"
  | "DO_NOT_RECOMMEND";

export type EvaluationPeriod = "PRA_EVENT" | "MENUJU_HARI_H" | "HARI_H" | "EVALUASI_AKHIR";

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
