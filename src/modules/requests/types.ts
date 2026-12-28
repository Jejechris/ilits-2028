import type { OrgUnitType, Position } from "@/modules/access/policy";

export type RequestCategory =
  | "DESAIN"
  | "PUBLIKASI"
  | "SURAT"
  | "LOGISTIK"
  | "DANUS"
  | "ACARA"
  | "IT"
  | "LAINNYA";

export type RequestPriority = "LOW" | "NORMAL" | "HIGH" | "URGENT";

export type RequestStatus =
  | "PENDING"
  | "APPROVED"
  | "IN_PROGRESS"
  | "COMPLETED"
  | "REJECTED"
  | "CANCELLED";

export type RequestAction =
  | "APPROVE"
  | "REJECT"
  | "START"
  | "COMPLETE"
  | "CANCEL"
  | "COMMENT";

export type RequestEventType =
  | "CREATED"
  | "APPROVED"
  | "REJECTED"
  | "STARTED"
  | "COMPLETED"
  | "CANCELLED"
  | "COMMENT";

export interface OrgDirectoryUnit {
  id: string;
  name: string;
  unit_type: OrgUnitType | null;
  parent_workspace_id: string | null;
  parent_name: string | null;
  org_root_id: string | null;
  is_member: boolean;
  can_approve: boolean;
}

export interface RequestEventItem {
  id: string;
  event_type: RequestEventType;
  note: string | null;
  actor_name: string;
  created_at: string;
}

export interface ServiceRequestItem {
  id: string;
  org_root_id: string;
  source_workspace_id: string | null;
  source_name: string | null;
  target_workspace_id: string;
  target_name: string;
  target_unit_type: OrgUnitType | null;
  requester_id: string;
  requester_name: string;
  requester_username: string;
  category: RequestCategory;
  priority: RequestPriority;
  title: string;
  description: string;
  due_date: string | null;
  brief_url: string | null;
  deliverable_url: string | null;
  status: RequestStatus;
  decided_by: string | null;
  decided_by_name: string | null;
  decided_at: string | null;
  decision_note: string | null;
  created_at: string;
  updated_at: string;
  can_approve: boolean;
  can_work: boolean;
  can_cancel: boolean;
  can_comment: boolean;
  events: RequestEventItem[];
}

export interface ServiceRequestsCounts {
  mine: number;
  mine_active: number;
  inbox: number;
  inbox_pending: number;
  all_org: number;
}

export interface ServiceRequestsListResponse {
  is_executive: boolean;
  units: OrgDirectoryUnit[];
  my_workspaces: Array<{
    id: string;
    name: string;
    unit_type: OrgUnitType | null;
    position: Position;
  }>;
  counts: ServiceRequestsCounts;
  requests: ServiceRequestItem[];
}

export const requestCategories: RequestCategory[] = [
  "DESAIN",
  "PUBLIKASI",
  "SURAT",
  "LOGISTIK",
  "DANUS",
  "ACARA",
  "IT",
  "LAINNYA",
];

export const requestCategoryLabels: Record<RequestCategory, string> = {
  DESAIN: "Desain & Visual",
  PUBLIKASI: "Publikasi & Medsos",
  SURAT: "Surat & Perizinan",
  LOGISTIK: "Logistik & Perlengkapan",
  DANUS: "Dana Usaha & Sponsor",
  ACARA: "Dukungan Acara",
  IT: "Website & Sistem IT",
  LAINNYA: "Kebutuhan Lainnya",
};

export const requestPriorities: RequestPriority[] = ["LOW", "NORMAL", "HIGH", "URGENT"];

export const requestPriorityLabels: Record<RequestPriority, string> = {
  LOW: "Santai",
  NORMAL: "Normal",
  HIGH: "Tinggi",
  URGENT: "Mendesak",
};

export const requestStatuses: RequestStatus[] = [
  "PENDING",
  "APPROVED",
  "IN_PROGRESS",
  "COMPLETED",
  "REJECTED",
  "CANCELLED",
];

export const requestStatusLabels: Record<RequestStatus, string> = {
  PENDING: "Menunggu Approval",
  APPROVED: "Disetujui Divisi",
  IN_PROGRESS: "Sedang Dikerjakan",
  COMPLETED: "Selesai",
  REJECTED: "Ditolak",
  CANCELLED: "Dibatalkan",
};

export const requestEventLabels: Record<RequestEventType, string> = {
  CREATED: "Request dibuat",
  APPROVED: "Disetujui divisi tujuan",
  REJECTED: "Ditolak divisi tujuan",
  STARTED: "Mulai dikerjakan",
  COMPLETED: "Selesai & diserahkan",
  CANCELLED: "Dibatalkan pemohon",
  COMMENT: "Catatan diskusi",
};

const REFERENCE_URL_PATTERN = /^https:\/\/(drive\.google\.com|docs\.google\.com|www\.canva\.com|canva\.com)\//i;

/** Memvalidasi tautan brief/hasil kerja agar tetap menunjuk sumber kebenaran Google/Canva. */
export function isValidReferenceUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return true;
  if (trimmed.length > 500) return false;
  return REFERENCE_URL_PATTERN.test(trimmed);
}

/** Memvalidasi format tanggal ISO sederhana YYYY-MM-DD. */
export function isValidIsoDate(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return true;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return false;
  const parsed = new Date(`${trimmed}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(trimmed);
}
