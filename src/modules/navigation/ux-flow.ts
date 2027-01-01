import type {
  RequestKind,
  RequestStatus,
  SopChecklistItem,
} from "../requests/types";
import { isValidIsoDate, isValidReferenceUrl } from "../requests/types";

/** 4 tab Inbox utama pada modul Request Lintas Divisi (ditambah `all` khusus Eksekutif). */
export type RequestInboxTab = "action_needed" | "mine" | "letters" | "history" | "all";

/** 4 tab operasional terfokus pada Field Mode Event Hub Hari-H. */
export type EventHubFieldTab = "rundown" | "lapangan" | "tugas" | "kpi";

const TERMINAL_REQUEST_STATUSES: ReadonlySet<RequestStatus> = new Set([
  "COMPLETED",
  "REJECTED",
  "CANCELLED",
]);

export function isTerminalRequestStatus(status: RequestStatus): boolean {
  return TERMINAL_REQUEST_STATUSES.has(status);
}

export function isLetterKind(kind: RequestKind | undefined): boolean {
  return kind === "SPK_PANITIA" || kind === "PERSURATAN_BIROKRASI";
}

export interface RequestInboxEntry {
  status: RequestStatus;
  requester_id: string;
  target_workspace_id: string;
  request_kind?: RequestKind;
  can_approve?: boolean;
  can_work?: boolean;
  can_resubmit?: boolean;
}

/**
 * Menentukan apakah sebuah request masuk ke tab Inbox tertentu.
 * - `action_needed`: request aktif yang masuk ke unit user (atau butuh approval/kerja/resubmit user).
 * - `mine`: request aktif yang diajukan oleh user saat ini.
 * - `letters`: seluruh request Persuratan Birokrasi & SPK Panitia (aktif maupun selesai).
 * - `history`: request yang sudah selesai, ditolak, atau dibatalkan.
 * - `all`: seluruh pantauan lintas divisi (eksekutif).
 */
export function matchesRequestInboxTab(
  req: RequestInboxEntry,
  tab: RequestInboxTab,
  currentUserId: string,
  memberUnitIds: ReadonlySet<string>,
): boolean {
  const isTerminal = isTerminalRequestStatus(req.status);
  switch (tab) {
    case "action_needed": {
      if (isTerminal) return false;
      const targetsMyUnit = memberUnitIds.has(req.target_workspace_id);
      const actionable = Boolean(req.can_approve || req.can_work || req.can_resubmit);
      return targetsMyUnit || actionable;
    }
    case "mine":
      return !isTerminal && req.requester_id === currentUserId;
    case "letters":
      return isLetterKind(req.request_kind);
    case "history":
      return isTerminal;
    case "all":
      return true;
  }
}

export interface RequestWizardDraftInput {
  targetWorkspaceId: string;
  title: string;
  description: string;
  dueDate: string;
  targetEventDate: string;
  leadTimeBusinessDays: string;
  briefUrl: string;
  draftDocUrl: string;
  signedDocUrl: string;
  sopChecklist: ReadonlyArray<Pick<SopChecklistItem, "required" | "checked">>;
}

/**
 * Memvalidasi satu langkah Wizard Pembuatan Request (0: Divisi & Jenis, 1: Detail & Jadwal, 2: Checklist SOP).
 * Mengembalikan pesan galat Bahasa Indonesia yang jelas atau `null` jika valid.
 */
export function validateRequestWizardStep(
  step: number,
  draft: RequestWizardDraftInput,
): string | null {
  if (step === 0) {
    if (!draft.targetWorkspaceId.trim()) {
      return "Pilih Divisi atau Sub-Divisi tujuan terlebih dahulu sebelum lanjut.";
    }
    return null;
  }

  if (step === 1) {
    const cleanTitle = draft.title.trim();
    const cleanDesc = draft.description.trim();
    const cleanDue = draft.dueDate.trim();
    const cleanTargetEvent = draft.targetEventDate.trim();
    const cleanLeadRaw = draft.leadTimeBusinessDays.trim();
    const cleanBrief = draft.briefUrl.trim();
    const cleanDraftDoc = draft.draftDocUrl.trim();
    const cleanSignedDoc = draft.signedDocUrl.trim();

    if (cleanTitle.length < 3 || cleanTitle.length > 140) {
      return "Judul request harus antara 3 dan 140 karakter.";
    }
    if (cleanDesc.length < 5 || cleanDesc.length > 3000) {
      return "Deskripsi & spesifikasi harus antara 5 dan 3000 karakter.";
    }
    if (cleanDue && !isValidIsoDate(cleanDue)) {
      return "Format tenggat waktu harus tanggal yang valid (YYYY-MM-DD).";
    }
    if (cleanTargetEvent && !isValidIsoDate(cleanTargetEvent)) {
      return "Format tanggal target acara harus tanggal yang valid (YYYY-MM-DD).";
    }
    if (cleanLeadRaw && (!/^\d{1,3}$/.test(cleanLeadRaw) || Number(cleanLeadRaw) > 120)) {
      return "Lead time hari kerja harus berupa angka bulat antara 0 dan 120.";
    }
    if (cleanBrief && !isValidReferenceUrl(cleanBrief)) {
      return "Tautan brief hanya menerima HTTPS Google Drive, Google Docs, atau Canva.";
    }
    if (cleanDraftDoc && !isValidReferenceUrl(cleanDraftDoc)) {
      return "Tautan draf surat hanya menerima HTTPS Google Drive, Google Docs, atau Canva.";
    }
    if (cleanSignedDoc && !isValidReferenceUrl(cleanSignedDoc)) {
      return "Tautan surat ACC/TTD hanya menerima HTTPS Google Drive, Google Docs, atau Canva.";
    }
    return null;
  }

  if (step === 2) {
    const missingRequired = draft.sopChecklist.filter((item) => item.required && !item.checked).length;
    if (missingRequired > 0) {
      return `Checklist SOP wajib belum lengkap: centang ${missingRequired} butir wajib terlebih dahulu.`;
    }
    return null;
  }

  return null;
}

/**
 * Memetakan query `?view=...` Event Hub (termasuk tautan lama Wave 1–3) ke 4 tab Field Mode
 * serta mendeteksi permintaan pembukaan otomatis drawer Playbook Darurat.
 */
export function resolveEventHubView(rawView?: string): {
  tab: EventHubFieldTab;
  openPlaybook: boolean;
} {
  switch (rawView) {
    case "lapangan":
    case "zona":
    case "pos":
      return { tab: "lapangan", openPlaybook: false };
    case "tugas":
    case "progres":
    case "vip":
      return { tab: "tugas", openPlaybook: false };
    case "kpi":
    case "qc":
      return { tab: "kpi", openPlaybook: false };
    case "playbook":
      return { tab: "rundown", openPlaybook: true };
    case "rundown":
    default:
      return { tab: "rundown", openPlaybook: false };
  }
}
