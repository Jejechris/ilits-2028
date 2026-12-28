import type { OrganizationPosition } from "../access/policy";
import type { FeedKind } from "../feed/types";

export type FordaPermitStatus = "NOT_STARTED" | "IN_PROGRESS" | "APPROVED";
export type SubsidyStatus = "NONE" | "PROPOSED" | "APPROVED" | "DISBURSED";
export type PermitStage = "DRAFT" | "PARAF_PO" | "DIRMAWA" | "DEKANAT" | "TERBIT";
export type DeliverableStatus = "BELUM" | "PROSES" | "SELESAI";
export type OpsEntity = "FORDA" | "PERMIT" | "SPONSOR";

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

export interface OpsOverview {
  forda: FordaRegion[];
  permits: PermitItem[];
  sponsors: SponsorDeliverable[];
  sponsor_incomes?: SponsorIncomeOption[];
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
