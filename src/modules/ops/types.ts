import type { OrganizationPosition } from "../access/policy";
import type { FeedKind } from "../feed/types";

export type FordaPermitStatus = "NOT_STARTED" | "IN_PROGRESS" | "APPROVED";
export type SubsidyStatus = "NONE" | "PROPOSED" | "APPROVED" | "DISBURSED";
export type PermitStage = "DRAFT" | "PARAF_PO" | "DIRMAWA" | "DEKANAT" | "TERBIT";
export type DeliverableStatus = "BELUM" | "PROSES" | "SELESAI";
export type VenueSubEventType =
  | "START_POINT"
  | "ODL"
  | "TCP"
  | "SAFARI_FACULTY"
  | "END_POINT"
  | "MUSHOLLA"
  | "RUANG_PANITIA";
export type VenueSurveyStatus = "BELUM_SURVEY" | "PERLU_SURVEY" | "TERSURVEY" | "FIKSASI";
export type StakeholderRoleType = "DEKAN" | "DOSEN_ODL" | "PERWAKILAN_HMD" | "PERWAKILAN_BEMF";
export type StakeholderSubEventType = "START_POINT" | "ODL" | "TCP" | "SAFARI_FACULTY" | "END_POINT" | "UMUM";
export type StakeholderConfirmationStatus =
  | "BELUM_DIHUBUNGI"
  | "DIHUBUNGI"
  | "TERKONFIRMASI"
  | "BERHALANGAN";
export type StakeholderContactStatus =
  | "BELUM_DIHUBUNGI"
  | "DIHUBUNGI"
  | "KONFIRMASI_HADIR"
  | "PERLU_BACKUP";
export type AssistanceMode = "ONLINE" | "OFFLINE";
export type AssistanceStatus = "BELUM" | "TERJADWAL" | "SELESAI";
export type ResponsivenessStatus = "RESPONSIF" | "LAMBAT" | "BUTUH_ESKALASI_INTERNAL";
export type OpsEntity = "FORDA" | "PERMIT" | "SPONSOR" | "VENUE" | "STAKEHOLDER" | "ASSISTANCE";

export interface FordaRegion {
  id: string;
  region_name: string;
  province_code?: string | null;
  coordinator: string;
  school_permit_status: FordaPermitStatus;
  target_participants: number;
  confirmed_participants: number;
  subsidy_status: SubsidyStatus;
  drive_url: string | null;
  note: string | null;
  updated_by: string | null;
  updated_at: string;
}

export interface PermitItem {
  id: string;
  sub_event_id: string | null;
  sub_event: string | null;
  unit_name: string;
  title: string;
  pic_name: string;
  stage: PermitStage;
  target_date: string | null;
  doc_url: string | null;
  note: string | null;
  updated_by: string | null;
  updated_at: string;
}

export interface SponsorIncomeOption {
  id: string;
  note: string;
  amount: string;
  day: string;
  status: "PENDING" | "APPROVED";
  category: string;
}

export interface SponsorDeliverable {
  id: string;
  sponsor_name: string;
  tier_label: string | null;
  obligation: string;
  pic_name: string;
  due_date: string | null;
  status: DeliverableStatus;
  proof_url: string | null;
  note: string | null;
  transaction_id?: string | null;
  has_linked_transaction?: boolean;
  transaction_note?: string | null;
  transaction_amount?: string | null;
  transaction_status?: string | null;
  transaction_day?: string | null;
  updated_by: string | null;
  updated_at: string;
}

export interface VenueAllocation {
  id: string;
  faculty_code: string;
  department_name: string;
  hmd_name?: string | null;
  study_programs?: string[];
  sub_event_type: VenueSubEventType;
  primary_room: string;
  backup_room: string | null;
  capacity: number;
  max_group_capacity?: number;
  can_enter_lab: boolean;
  requires_ppe: boolean;
  toa_available?: boolean;
  maps_url?: string | null;
  red_zone_notes?: string | null;
  lab_sop_notes: string | null;
  opening_priority_order?: number | null;
  av_checked_by_lte?: boolean;
  av_checked_at?: string | null;
  mic_count?: number;
  av_check_notes?: string | null;
  survey_status: VenueSurveyStatus;
  surveyed_at: string | null;
  updated_by: string | null;
  updated_at: string;
}

export interface StakeholderEntry {
  id: string;
  role_type: StakeholderRoleType;
  full_name_with_title: string;
  faculty_code: string;
  department_or_org: string;
  sub_event_type: StakeholderSubEventType;
  confirmation_status: StakeholderConfirmationStatus;
  contact_status?: StakeholderContactStatus;
  invitation_letter_url?: string | null;
  material_ppt_url?: string | null;
  backup_speaker_available?: boolean;
  prepost_quiz_url?: string | null;
  quiz_ready?: boolean;
  responsiveness_status?: ResponsivenessStatus;
  internal_connector_label?: string | null;
  delegation_quota?: number;
  confirmed_delegates_count?: number;
  notes: string | null;
  updated_by: string | null;
  updated_at: string;
}

export interface AssistanceSession {
  id: string;
  stakeholder_id: string | null;
  stakeholder_name: string | null;
  organization_name: string;
  faculty_code: string;
  scheduled_at: string | null;
  mode: AssistanceMode;
  location_or_link: string | null;
  staffli_joined: boolean;
  pic_pr_joined: boolean;
  pic_odl_joined: boolean;
  pic_tcp_joined: boolean;
  pic_spep_joined: boolean;
  pic_sf_joined: boolean;
  quorum_met: boolean;
  joined_pic_count: number;
  ppt_canva_url: string | null;
  minutes_doc_url: string | null;
  status: AssistanceStatus;
  notes: string | null;
  updated_by: string | null;
  updated_at: string;
}

export interface OpsOverview {
  forda: FordaRegion[];
  permits: PermitItem[];
  sponsors: SponsorDeliverable[];
  sponsor_incomes?: SponsorIncomeOption[];
  venues?: VenueAllocation[];
  stakeholders?: StakeholderEntry[];
  assistance_sessions?: AssistanceSession[];
  sub_events: Array<{ id: string; name: string; event_date: string | null }>;
}

export interface HandoffSnapshot {
  generated_at: string;
  workspace: {
    id: string;
    name: string;
    generated_by: string;
    position: OrganizationPosition;
  };
  members: {
    total: number;
    by_position: Record<string, number>;
  };
  finance: {
    income: string;
    outgoing: string;
    balance: string;
    status_counts: Record<string, number>;
    budgets: Array<{
      name: string;
      category: string;
      start_day: string;
      end_day: string;
      amount: string;
      realized: string;
      archived: boolean;
    }>;
    categories: Array<{
      name: string;
      kind: string;
      approved_total: string;
    }>;
  };
  sub_events: Array<{
    id: string;
    name: string;
    event_date: string | null;
    stations_total: number;
    stations_ready: number;
    tasks_total: number;
    tasks_done: number;
    avg_progress: number;
    rundown_count: number;
    vip_count: number;
  }>;
  docs: Array<{
    title: string;
    kind: string;
    url: string;
    sub_event: string | null;
    note: string | null;
  }>;
  ops: {
    forda: Array<Omit<FordaRegion, "id" | "updated_by" | "updated_at">>;
    permits: Array<Omit<PermitItem, "id" | "sub_event_id" | "updated_by" | "updated_at">>;
    sponsors: Array<Omit<SponsorDeliverable, "id" | "updated_by" | "updated_at">>;
    venues?: Array<Omit<VenueAllocation, "id" | "surveyed_at" | "updated_by" | "updated_at">>;
    stakeholders?: Array<Omit<StakeholderEntry, "id" | "notes" | "updated_by" | "updated_at">>;
    assistance_sessions?: Array<{
      organization_name: string;
      faculty_code: string;
      scheduled_at: string | null;
      mode: AssistanceMode;
      location_or_link: string | null;
      staffli_joined: boolean;
      pic_pr_joined: boolean;
      pic_odl_joined: boolean;
      pic_tcp_joined: boolean;
      pic_spep_joined: boolean;
      pic_sf_joined: boolean;
      quorum_met: boolean;
      ppt_canva_url: string | null;
      minutes_doc_url: string | null;
      status: AssistanceStatus;
    }>;
  };
  requests_summary?: {
    total_incoming: number;
    completed_incoming: number;
    revised_incoming: number;
  };
  meetings_summary?: {
    total_meetings: number;
    total_attendances: number;
  };
  feed: {
    total_items: number;
    total_acks: number;
    recent: Array<{
      id: string;
      kind: FeedKind;
      title: string;
      sub_event: string | null;
      created_at: string;
      ack_count: number;
    }>;
  };
}

export const fordaPermitOrder: FordaPermitStatus[] = ["NOT_STARTED", "IN_PROGRESS", "APPROVED"];
export const fordaPermitLabels: Record<FordaPermitStatus, string> = {
  NOT_STARTED: "Belum mulai",
  IN_PROGRESS: "Proses surat",
  APPROVED: "Izin disetujui",
};

export const subsidyOrder: SubsidyStatus[] = ["NONE", "PROPOSED", "APPROVED", "DISBURSED"];
export const subsidyLabels: Record<SubsidyStatus, string> = {
  NONE: "Mandiri / belum diajukan",
  PROPOSED: "Diajukan",
  APPROVED: "Disetujui",
  DISBURSED: "Tersalurkan",
};

export const permitStageOrder: PermitStage[] = ["DRAFT", "PARAF_PO", "DIRMAWA", "DEKANAT", "TERBIT"];
export const permitStageLabels: Record<PermitStage, string> = {
  DRAFT: "Draf surat",
  PARAF_PO: "Paraf PO / Kestari",
  DIRMAWA: "Dirmawa ITS",
  DEKANAT: "Dekanat / HMD",
  TERBIT: "Izin terbit",
};

export const deliverableStatusOrder: DeliverableStatus[] = ["BELUM", "PROSES", "SELESAI"];
export const deliverableStatusLabels: Record<DeliverableStatus, string> = {
  BELUM: "Belum mulai",
  PROSES: "Sedang jalan",
  SELESAI: "Selesai",
};

export const itsFacultyCodes: readonly string[] = [
  "FSAD",
  "FTIRS",
  "FTSPK",
  "FTK",
  "FTEIC",
  "FKK",
  "CREABIZ",
  "FV",
  "PUSAT",
];

export const venueSubEventTypes: readonly VenueSubEventType[] = [
  "START_POINT",
  "ODL",
  "TCP",
  "SAFARI_FACULTY",
  "END_POINT",
  "MUSHOLLA",
  "RUANG_PANITIA",
];

export const venueSubEventLabels: Record<VenueSubEventType, string> = {
  START_POINT: "Start Point",
  ODL: "One Day Lecture (ODL)",
  TCP: "Technocraft Playhouse (TCP)",
  SAFARI_FACULTY: "Safari Faculty",
  END_POINT: "End Point",
  MUSHOLLA: "Musholla / Ibadah",
  RUANG_PANITIA: "Ruang Panitia / Sekre",
};

export const venueSurveyOrder: readonly VenueSurveyStatus[] = [
  "BELUM_SURVEY",
  "PERLU_SURVEY",
  "TERSURVEY",
  "FIKSASI",
];

export const venueSurveyLabels: Record<VenueSurveyStatus, string> = {
  BELUM_SURVEY: "Belum Survei",
  PERLU_SURVEY: "Perlu Survei Ulang",
  TERSURVEY: "Tersurvei",
  FIKSASI: "Fiksasi Ruangan",
};

export const stakeholderRoleTypes: readonly StakeholderRoleType[] = [
  "DEKAN",
  "DOSEN_ODL",
  "PERWAKILAN_HMD",
  "PERWAKILAN_BEMF",
];

export const stakeholderRoleLabels: Record<StakeholderRoleType, string> = {
  DEKAN: "Dekan / Pimpinan Fakultas",
  DOSEN_ODL: "Dosen Pemateri ODL",
  PERWAKILAN_HMD: "Perwakilan HMD",
  PERWAKILAN_BEMF: "Perwakilan BEM-F",
};

export const stakeholderSubEventTypes: readonly StakeholderSubEventType[] = [
  "START_POINT",
  "ODL",
  "TCP",
  "SAFARI_FACULTY",
  "END_POINT",
  "UMUM",
];

export const stakeholderSubEventLabels: Record<StakeholderSubEventType, string> = {
  START_POINT: "Start Point",
  ODL: "One Day Lecture",
  TCP: "Technocraft Playhouse",
  SAFARI_FACULTY: "Safari Faculty",
  END_POINT: "End Point",
  UMUM: "Koordinasi Umum",
};

export const stakeholderConfirmationOrder: readonly StakeholderConfirmationStatus[] = [
  "BELUM_DIHUBUNGI",
  "DIHUBUNGI",
  "TERKONFIRMASI",
  "BERHALANGAN",
];

export const stakeholderConfirmationLabels: Record<StakeholderConfirmationStatus, string> = {
  BELUM_DIHUBUNGI: "Belum Dihubungi",
  DIHUBUNGI: "Sudah Dihubungi",
  TERKONFIRMASI: "Terkonfirmasi",
  BERHALANGAN: "Berhalangan",
};

export const stakeholderContactOrder: readonly StakeholderContactStatus[] = [
  "BELUM_DIHUBUNGI",
  "DIHUBUNGI",
  "KONFIRMASI_HADIR",
  "PERLU_BACKUP",
];

export const stakeholderContactLabels: Record<StakeholderContactStatus, string> = {
  BELUM_DIHUBUNGI: "Belum Dihubungi",
  DIHUBUNGI: "Sudah Dihubungi",
  KONFIRMASI_HADIR: "Konfirmasi Hadir",
  PERLU_BACKUP: "Perlu Backup HMD",
};

export const assistanceStatusOrder: readonly AssistanceStatus[] = ["BELUM", "TERJADWAL", "SELESAI"];

export const assistanceStatusLabels: Record<AssistanceStatus, string> = {
  BELUM: "Belum Dijadwalkan",
  TERJADWAL: "Terjadwal",
  SELESAI: "Selesai Asistensi",
};

export const responsivenessStatusOrder: readonly ResponsivenessStatus[] = [
  "RESPONSIF",
  "LAMBAT",
  "BUTUH_ESKALASI_INTERNAL",
];

export const responsivenessStatusLabels: Record<ResponsivenessStatus, string> = {
  RESPONSIF: "Responsif",
  LAMBAT: "Lambat Merespons",
  BUTUH_ESKALASI_INTERNAL: "Butuh Eskalasi Internal",
};

/** Menentukan apakah ruangan yang sudah FIKSASI masih butuh pengecekan AV oleh tim LTE. */
export function needsLteAvCheck(venue: {
  survey_status: VenueSurveyStatus;
  av_checked_by_lte?: boolean;
}): boolean {
  return venue.survey_status === "FIKSASI" && !venue.av_checked_by_lte;
}

/** Menghitung selisih kelebihan delegasi (Over-Quota) untuk peringatan konsumsi & kapasitas SFS. */
export function computeDelegationOverQuota(
  quota: number | null | undefined,
  confirmed: number | null | undefined,
): { isOverQuota: boolean; excessCount: number; quota: number; confirmed: number } {
  const safeQuota = typeof quota === "number" && Number.isFinite(quota) && quota >= 0 ? Math.floor(quota) : 7;
  const safeConfirmed = typeof confirmed === "number" && Number.isFinite(confirmed) && confirmed >= 0 ? Math.floor(confirmed) : 0;
  const excessCount = Math.max(0, safeConfirmed - safeQuota);
  return {
    isOverQuota: excessCount > 0,
    excessCount,
    quota: safeQuota,
    confirmed: safeConfirmed,
  };
}

/** Memeriksa kuorum wajib asistensi HMD/BEM-F: minimal 1 Staffli + 5 PIC lintas sub-event. */
export function computeAssistanceQuorum(session: {
  staffli_joined: boolean;
  pic_pr_joined: boolean;
  pic_odl_joined: boolean;
  pic_tcp_joined: boolean;
  pic_spep_joined: boolean;
  pic_sf_joined: boolean;
}): { quorumMet: boolean; joinedPicCount: number; missingRoles: string[] } {
  const missingRoles: string[] = [];
  if (!session.staffli_joined) missingRoles.push("Staff Ahli");
  if (!session.pic_pr_joined) missingRoles.push("PIC PR");
  if (!session.pic_odl_joined) missingRoles.push("PIC ODL");
  if (!session.pic_tcp_joined) missingRoles.push("PIC TCP");
  if (!session.pic_spep_joined) missingRoles.push("PIC Start/End Point");
  if (!session.pic_sf_joined) missingRoles.push("PIC Safari Faculty");

  const joinedPicCount =
    Number(session.pic_pr_joined)
    + Number(session.pic_odl_joined)
    + Number(session.pic_tcp_joined)
    + Number(session.pic_spep_joined)
    + Number(session.pic_sf_joined);

  return {
    quorumMet: session.staffli_joined && joinedPicCount === 5,
    joinedPicCount,
    missingRoles,
  };
}

/** Mengembalikan tahap perizinan berikutnya atau null jika sudah TERBIT. */
export function getNextPermitStage(stage: PermitStage): PermitStage | null {
  const index = permitStageOrder.indexOf(stage);
  if (index < 0 || index >= permitStageOrder.length - 1) return null;
  return permitStageOrder[index + 1];
}

/** Mengembalikan status deliverables berikutnya (berputar dari SELESAI kembali ke PROSES hanya jika diminta manual). */
export function getNextDeliverableStatus(status: DeliverableStatus): DeliverableStatus | null {
  const index = deliverableStatusOrder.indexOf(status);
  if (index < 0 || index >= deliverableStatusOrder.length - 1) return null;
  return deliverableStatusOrder[index + 1];
}

const GOOGLE_DRIVE_HOSTS = new Set(["drive.google.com", "docs.google.com"]);
const PROOF_URL_HOSTS = new Set(["drive.google.com", "docs.google.com", "www.canva.com", "canva.com"]);
const QUIZ_URL_HOSTS = new Set([
  "drive.google.com",
  "docs.google.com",
  "www.canva.com",
  "canva.com",
  "forms.gle",
  "app.wooclap.com",
]);
const UNSAFE_URL_CHAR_RE = /[\s|<>"']/;

function isAllowedExternalUrl(raw: string, allowedHosts: ReadonlySet<string>): boolean {
  if (/[\r\n]/.test(raw)) return false;
  const value = raw.trim();
  if (!value) return true;
  if (value.length > 500 || UNSAFE_URL_CHAR_RE.test(value)) return false;
  try {
    const parsed = new URL(value);
    return (
      parsed.protocol === "https:" &&
      !parsed.username &&
      !parsed.password &&
      !parsed.port &&
      allowedHosts.has(parsed.hostname) &&
      value.toLowerCase().startsWith(`https://${parsed.hostname}/`)
    );
  } catch {
    return false;
  }
}

/** Memvalidasi tautan berkas Google Drive/Docs opsional agar tidak menduplikasi penyimpanan file. */
export function isValidGoogleDriveUrl(raw: string): boolean {
  return isAllowedExternalUrl(raw, GOOGLE_DRIVE_HOSTS);
}

/** Memvalidasi tautan bukti deliverables (Google Drive, Docs, atau Canva). */
export function isValidProofUrl(raw: string): boolean {
  return isAllowedExternalUrl(raw, PROOF_URL_HOSTS);
}

/** Memvalidasi tautan bank soal Pre/Post-Test & Wooclap/Forms opsional. */
export function isValidQuizOrDocUrl(raw: string): boolean {
  return isAllowedExternalUrl(raw, QUIZ_URL_HOSTS);
}

/** Memvalidasi tautan Google Maps resmi (titik kumpul gedung/departemen). */
export function isValidGoogleMapsUrl(raw: string): boolean {
  if (/[\r\n]/.test(raw)) return false;
  const value = raw.trim();
  if (!value) return true;
  if (value.length > 500 || UNSAFE_URL_CHAR_RE.test(value)) return false;
  try {
    const parsed = new URL(value);
    if (parsed.protocol !== "https:" || parsed.username || parsed.password || parsed.port) {
      return false;
    }
    const host = parsed.hostname.toLowerCase();
    if (host === "maps.app.goo.gl" || host === "maps.google.com") {
      return value.toLowerCase().startsWith(`https://${host}/`);
    }
    if (host === "goo.gl") {
      return parsed.pathname.toLowerCase().startsWith("/maps/");
    }
    if (host === "www.google.com") {
      return parsed.pathname.toLowerCase().startsWith("/maps");
    }
    return false;
  } catch {
    return false;
  }
}

/** Memecah input teks daftar program studi (dipisahkan koma/baris baru) menjadi array bersih maksimal 20 prodi. */
export function parseStudyProgramsInput(raw: string): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const part of raw.split(/[,\r\n;]+/)) {
    const cleaned = part.trim();
    if (!cleaned || cleaned.length > 120) continue;
    const key = cleaned.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(cleaned);
    if (result.length >= 20) break;
  }
  return result;
}

export interface OpsMetrics {
  fordaTotal: number;
  fordaReady: number;
  fordaTargetParticipants: number;
  fordaConfirmedParticipants: number;
  permitsTotal: number;
  permitsIssued: number;
  permitsInProgress: number;
  sponsorsTotal: number;
  sponsorsDone: number;
  readinessPercent: number;
}

/** Menghitung ringkasan kesiapan lintas modul koordinasi (Forda, Perizinan, Sponsor). */
export function computeOpsMetrics(overview: OpsOverview): OpsMetrics {
  const fordaTotal = overview.forda.length;
  const fordaReady = overview.forda.filter((item) => item.school_permit_status === "APPROVED").length;
  const fordaTargetParticipants = overview.forda.reduce((sum, item) => sum + Math.max(0, item.target_participants), 0);
  const fordaConfirmedParticipants = overview.forda.reduce((sum, item) => sum + Math.max(0, item.confirmed_participants), 0);

  const permitsTotal = overview.permits.length;
  const permitsIssued = overview.permits.filter((item) => item.stage === "TERBIT").length;
  const permitsInProgress = permitsTotal - permitsIssued;

  const sponsorsTotal = overview.sponsors.length;
  const sponsorsDone = overview.sponsors.filter((item) => item.status === "SELESAI").length;

  const totalItems = fordaTotal + permitsTotal + sponsorsTotal;
  const doneItems = fordaReady + permitsIssued + sponsorsDone;
  const readinessPercent = totalItems > 0 ? Math.round((doneItems / totalItems) * 100) : 0;

  return {
    fordaTotal,
    fordaReady,
    fordaTargetParticipants,
    fordaConfirmedParticipants,
    permitsTotal,
    permitsIssued,
    permitsInProgress,
    sponsorsTotal,
    sponsorsDone,
    readinessPercent,
  };
}
