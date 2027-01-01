import {
  evaluateSpjChecklist,
  isValidFinanceDocUrl,
  type DisbursementStatus,
  type PurchaseChannel,
  type SpjChecklist,
} from "../finance/types";
import {
  computeDelegationOverQuota,
  type StakeholderEntry,
  type VenueAllocation,
} from "../ops/types";
import type { HomeProfile } from "./nav-config";

/** 5 tab terstruktur pada modul Koordinasi Ops (Fase 5.1). */
export type OpsTab5 = "forda" | "ruangan" | "asistensi" | "sponsor" | "estafet";

/** 3 chip filter anomali cepat di Koordinasi Ops (Ruangan & Stakeholder). */
export type OpsAnomalyFilter = "NONE" | "NEEDS_AV" | "OVER_QUOTA" | "NEEDS_ESCALATION";

/** Memetakan query `?tab=` (termasuk alias lama `perizinan`) ke 5 tab baru Ops. */
export function resolveOpsTab(raw?: string | null): OpsTab5 {
  switch (raw) {
    case "forda":
      return "forda";
    case "ruangan":
      return "ruangan";
    case "asistensi":
      return "asistensi";
    case "sponsor":
    case "perizinan":
      return "sponsor";
    case "estafet":
      return "estafet";
    default:
      return "forda";
  }
}

export interface OpsAnomalyCounts {
  needsAvCount: number;
  overQuotaCount: number;
  needsEscalationCount: number;
}

/** Menghitung jumlah anomali operasional lintas Ruangan (AV LTE×SFS) & Stakeholder (Kuota + Eskalasi). */
export function countOpsAnomalies(
  venues: readonly Pick<VenueAllocation, "survey_status" | "av_checked_by_lte">[],
  stakeholders: readonly Pick<
    StakeholderEntry,
    "responsiveness_status" | "delegation_quota" | "confirmed_delegates_count"
  >[],
): OpsAnomalyCounts {
  let needsAvCount = 0;
  for (const v of venues) {
    if (v.survey_status === "FIKSASI" && !v.av_checked_by_lte) {
      needsAvCount += 1;
    }
  }

  let overQuotaCount = 0;
  let needsEscalationCount = 0;
  for (const s of stakeholders) {
    if (computeDelegationOverQuota(s.delegation_quota, s.confirmed_delegates_count).isOverQuota) {
      overQuotaCount += 1;
    }
    if (s.responsiveness_status === "BUTUH_ESKALASI_INTERNAL") {
      needsEscalationCount += 1;
    }
  }

  return { needsAvCount, overQuotaCount, needsEscalationCount };
}

/** Menentukan tab Ops mana yang menampilkan anomali terpilih. */
export function tabForOpsAnomaly(anomaly: OpsAnomalyFilter): OpsTab5 | null {
  if (anomaly === "NEEDS_AV") return "ruangan";
  if (anomaly === "OVER_QUOTA" || anomaly === "NEEDS_ESCALATION") return "asistensi";
  return null;
}

/** 4 tab utama pada modul Keuangan & SPJ (Fase 5.2). */
export type FinanceMainTab = "ringkasan" | "transaksi" | "pengajuan" | "laporan";

/** Sub-tampilan di dalam tab 4 Keuangan ("Anggaran, Iuran & LPJ"). */
export type FinanceManageSubTab = "laporan" | "anggaran" | "target" | "iuran" | "kategori";

/**
 * Memetakan query `?view=` (termasuk tautan lama anggaran/target/iuran/kategori)
 * ke 4 tab utama Keuangan tanpa memutus URL lama.
 */
export function resolveFinanceView(
  raw?: string | null,
  isPersonal = false,
): { mainTab: FinanceMainTab; subTab: FinanceManageSubTab } {
  switch (raw) {
    case "transaksi":
      return { mainTab: "transaksi", subTab: "laporan" };
    case "pengajuan":
      return { mainTab: "pengajuan", subTab: "laporan" };
    case "laporan":
      return { mainTab: "laporan", subTab: "laporan" };
    case "anggaran":
      return { mainTab: "laporan", subTab: "anggaran" };
    case "target":
      return { mainTab: "laporan", subTab: "target" };
    case "iuran":
      return { mainTab: "laporan", subTab: isPersonal ? "laporan" : "iuran" };
    case "kategori":
      return { mainTab: "laporan", subTab: "kategori" };
    case "ringkasan":
    default:
      return { mainTab: "ringkasan", subTab: "laporan" };
  }
}

export interface SpjWizardDraft {
  subEventLabel: string;
  itemName: string;
  plannedRabAmount: string;
  requestedAmount: string;
  realizedAmount: string;
  purchaseChannel: PurchaseChannel;
  mouDriveUrl: string;
  spjFolderDriveUrl: string;
  status: DisbursementStatus;
  spjChecklist: SpjChecklist;
}

function parseNonNegativeNumber(raw: string): number {
  const cleaned = raw.trim().replaceAll(".", "").replace(",", ".");
  const parsed = Number(cleaned);
  return Number.isFinite(parsed) && parsed >= 0 ? parsed : -1;
}

/**
 * Validasi per langkah pada Wizard 3 Langkah Pengajuan Dana & SPJ:
 * - Langkah 0: Detail Sub-Event, Item, & Nominal RAB/Pengajuan.
 * - Langkah 1: Kanal Pembelian (Offline/Online) & Tautan MoU/Folder SPJ Drive.
 * - Langkah 2: Checklist Dinamis SPJ (7 wajib Offline / 4 wajib Online) saat VERIFIED/SETTLED.
 */
export function validateSpjWizardStep(stepIndex: number, draft: SpjWizardDraft): string | null {
  if (stepIndex === 0) {
    if (!draft.subEventLabel.trim()) {
      return "Isi nama Sub-Event atau divisi terlebih dahulu.";
    }
    if (!draft.itemName.trim()) {
      return "Isi nama item kebutuhan dana terlebih dahulu.";
    }
    const rab = parseNonNegativeNumber(draft.plannedRabAmount);
    const req = parseNonNegativeNumber(draft.requestedAmount);
    const real = parseNonNegativeNumber(draft.realizedAmount);
    if (rab < 0 || req < 0 || real < 0) {
      return "Nominal RAB, dana diajukan, dan realisasi harus berupa angka ≥ 0.";
    }
    return null;
  }

  if (stepIndex === 1) {
    if (!isValidFinanceDocUrl(draft.mouDriveUrl)) {
      return "Tautan MoU / penawaran harus berupa URL HTTPS Google Drive, Docs, atau Canva.";
    }
    if (!isValidFinanceDocUrl(draft.spjFolderDriveUrl)) {
      return "Tautan Folder SPJ harus berupa URL HTTPS Google Drive, Docs, atau Canva.";
    }
    return null;
  }

  if (stepIndex === 2) {
    if (draft.status === "VERIFIED" || draft.status === "SETTLED") {
      const evaluation = evaluateSpjChecklist(draft.purchaseChannel, draft.spjChecklist);
      if (!evaluation.complete) {
        return `Syarat berkas SPJ (${draft.purchaseChannel === "ONLINE" ? "Online" : "Offline"}) belum lengkap (${evaluation.completedCount}/${evaluation.requiredCount}). Lengkapi: ${evaluation.missingLabels.join(", ")}.`;
      }
    }
    return null;
  }

  return null;
}

/** 4 tahap pipeline pada modul Oprec & Penilaian Staff (Fase 5.3). */
export type RecruitmentStageTab = "screening" | "interview" | "allocation" | "evaluations_farewell";

/**
 * Mengunci RBAC tab Oprec & Penilaian:
 * `STAFF_AHLI` (`canEvaluateStaff === false`) TIDAK PERNAH boleh membuka Tahap 4 (Penilaian & Farewell).
 */
export function resolveRecruitmentStageTab(
  requested: RecruitmentStageTab,
  canEvaluateStaff: boolean,
): RecruitmentStageTab {
  if (requested === "evaluations_farewell" && !canEvaluateStaff) {
    return "screening";
  }
  return requested;
}

export interface QuickStartStepItem {
  number: number;
  title: string;
  description: string;
  ctaLabel: string;
  href: string;
}

/**
 * Menghasilkan 3 langkah Panduan Cepat 30 Detik yang spesifik untuk tiap profil jabatan
 * tanpa pernah membocorkan tautan Keuangan atau Oprec ke jabatan yang diblokir.
 */
export function buildQuickStartSteps(
  profile: HomeProfile,
  primaryWorkspaceId: string,
  primaryWorkspaceName: string,
): QuickStartStepItem[] {
  if (profile === "EXECUTIVE") {
    return [
      {
        number: 1,
        title: "Terbitkan Pengumuman Pusat & Cek Konfirmasi",
        description: "Kirim arahan resmi satu pintu untuk seluruh 10 divisi & 17 sub-divisi lalu pantau tanda bacanya.",
        ctaLabel: "Buka Pengumuman Pusat →",
        href: "/workspace/announcements",
      },
      {
        number: 2,
        title: "Pantau Milestone Fase 1–5 & Radar Beban",
        description: "Deteksi pekan bentrok lintas Jalur Internal/Eksternal dan kunci gate milestone kabinet.",
        ctaLabel: "Buka Timeline & Milestone →",
        href: "/workspace/timeline",
      },
      {
        number: 3,
        title: "Audit Kinerja 722 SDM & Realisasi Kas",
        description: "Tinjau SLA request, kesiapan Forda/HMD, keterisian kuota SDM, dan ekspor data LPJ.",
        ctaLabel: "Buka Laporan Kinerja →",
        href: "/workspace/reports",
      },
    ];
  }

  if (profile === "UNIT_LEADER") {
    return [
      {
        number: 1,
        title: "Tinjau Antrean Request Masuk Divisi",
        description: "Setujui atau beri catatan revisi pada permintaan lintas divisi sebelum tenggat SLA hari kerja.",
        ctaLabel: "Buka Antrean Request →",
        href: "/workspace/requests",
      },
      {
        number: 2,
        title: "Pantau Ruangan, Cek AV & Asistensi HMD",
        description: "Pastikan seluruh ruang fiksasi sudah dicek AV oleh LTE dan kuorum 5 PIC asistensi terpenuhi.",
        ctaLabel: "Buka Koordinasi Ops →",
        href: `/workspace/${primaryWorkspaceId}/ops`,
      },
      {
        number: 3,
        title: "Buka Rapat QR & Cek Jam Kosong Tim",
        description: "Buat kode presensi rapat 6-digit dan gunakan matriks Kesibukan Bolo agar rapat tidak bentrok kuliah.",
        ctaLabel: "Buka Rapat QR →",
        href: "/workspace/meetings",
      },
    ];
  }

  // Default: STAFF & STAFF_AHLI
  return [
    {
      number: 1,
      title: "Cek Pengumuman & Konfirmasi Baca",
      description: "Baca arahan resmi terbaru dari PO/BPH dan klik tombol konfirmasi baca 1-ketukan.",
      ctaLabel: "Buka Pengumuman →",
      href: "/workspace/announcements",
    },
    {
      number: 2,
      title: "Presensi Rapat lewat Kode / QR",
      description: "Masukkan kode 6-digit saat rapat berlangsung dan isi jadwal luangmu di Kesibukan Bolo.",
      ctaLabel: "Buka Rapat QR →",
      href: "/workspace/meetings",
    },
    {
      number: 3,
      title: "Buka Unitmu untuk Rundown & Dokumen",
      description: `Akses jadwal lapangan, jukjuk divisimu, dan tautan Drive/Canva ${primaryWorkspaceName}.`,
      ctaLabel: `Buka ${primaryWorkspaceName} →`,
      href: `/workspace/${primaryWorkspaceId}`,
    },
  ];
}
