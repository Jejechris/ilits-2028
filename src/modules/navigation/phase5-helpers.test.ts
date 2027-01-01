import { describe, expect, it } from "vitest";
import {
  buildQuickStartSteps,
  countOpsAnomalies,
  resolveFinanceView,
  resolveOpsTab,
  resolveRecruitmentStageTab,
  tabForOpsAnomaly,
  validateSpjWizardStep,
  type SpjWizardDraft,
} from "./phase5-helpers";

describe("phase5-helpers (Ops 5-tab & 3 anomaly chips)", () => {
  it("memetakan tab Ops baru dan alias lama perizinan ke tab sponsor", () => {
    expect(resolveOpsTab(undefined)).toBe("forda");
    expect(resolveOpsTab("ruangan")).toBe("ruangan");
    expect(resolveOpsTab("asistensi")).toBe("asistensi");
    expect(resolveOpsTab("perizinan")).toBe("sponsor");
    expect(resolveOpsTab("sponsor")).toBe("sponsor");
    expect(resolveOpsTab("estafet")).toBe("estafet");
  });

  it("menghitung 3 anomali operasional (Belum Cek AV, Over-Quota, Perlu Eskalasi) secara akurat", () => {
    const counts = countOpsAnomalies(
      [
        { survey_status: "FIKSASI", av_checked_by_lte: false },
        { survey_status: "FIKSASI", av_checked_by_lte: true },
        { survey_status: "TERSURVEY", av_checked_by_lte: false },
      ],
      [
        {
          responsiveness_status: "BUTUH_ESKALASI_INTERNAL",
          delegation_quota: 7,
          confirmed_delegates_count: 9,
        },
        {
          responsiveness_status: "RESPONSIF",
          delegation_quota: 7,
          confirmed_delegates_count: 7,
        },
        {
          responsiveness_status: "LAMBAT",
          delegation_quota: 2,
          confirmed_delegates_count: 4,
        },
      ],
    );

    expect(counts).toEqual({
      needsAvCount: 1,
      overQuotaCount: 2,
      needsEscalationCount: 1,
    });
    expect(tabForOpsAnomaly("NEEDS_AV")).toBe("ruangan");
    expect(tabForOpsAnomaly("OVER_QUOTA")).toBe("asistensi");
    expect(tabForOpsAnomaly("NEEDS_ESCALATION")).toBe("asistensi");
    expect(tabForOpsAnomaly("NONE")).toBeNull();
  });
});

describe("phase5-helpers (Finance 4-tab & 3-step SPJ wizard)", () => {
  it("memetakan query ?view= lama ke 4 tab utama Keuangan tanpa memutus rute", () => {
    expect(resolveFinanceView(undefined)).toEqual({ mainTab: "ringkasan", subTab: "laporan" });
    expect(resolveFinanceView("transaksi")).toEqual({ mainTab: "transaksi", subTab: "laporan" });
    expect(resolveFinanceView("pengajuan")).toEqual({ mainTab: "pengajuan", subTab: "laporan" });
    expect(resolveFinanceView("laporan")).toEqual({ mainTab: "laporan", subTab: "laporan" });
    expect(resolveFinanceView("anggaran")).toEqual({ mainTab: "laporan", subTab: "anggaran" });
    expect(resolveFinanceView("kategori")).toEqual({ mainTab: "laporan", subTab: "kategori" });
    expect(resolveFinanceView("iuran", false)).toEqual({ mainTab: "laporan", subTab: "iuran" });
    expect(resolveFinanceView("iuran", true)).toEqual({ mainTab: "laporan", subTab: "laporan" });
  });

  const baseDraft: SpjWizardDraft = {
    subEventLabel: "One Day Lecture",
    itemName: "Sewa Proyektor Cadangan",
    plannedRabAmount: "1500000",
    requestedAmount: "1200000",
    realizedAmount: "1150000",
    purchaseChannel: "OFFLINE",
    mouDriveUrl: "https://drive.google.com/file/d/abc123",
    spjFolderDriveUrl: "https://drive.google.com/drive/folders/spj123",
    status: "VERIFIED",
    spjChecklist: {},
  };

  it("memvalidasi langkah 1 dan langkah 2 wizard pengajuan dana", () => {
    expect(validateSpjWizardStep(0, { ...baseDraft, itemName: "" })).toMatch(/nama item/i);
    expect(validateSpjWizardStep(0, baseDraft)).toBeNull();
    expect(validateSpjWizardStep(1, { ...baseDraft, mouDriveUrl: "https://evil.example.com/a" })).toMatch(
      /Google Drive/i,
    );
    expect(validateSpjWizardStep(1, baseDraft)).toBeNull();
  });

  it("memblokir VERIFIED/SETTLED pada langkah 3 jika checklist 7 syarat Offline atau 4 syarat Online belum lengkap", () => {
    const errOffline = validateSpjWizardStep(2, baseDraft);
    expect(errOffline).toMatch(/0\/7/);

    const fullOffline: SpjWizardDraft = {
      ...baseDraft,
      spjChecklist: {
        has_priced_receipt: true,
        has_blank_receipt: true,
        has_store_stamp_header: true,
        has_gps_activity_photo: true,
        has_gps_item_photo: true,
        has_gps_usage_photo: true,
        has_pkp_or_non_pkp_letter: true,
      },
    };
    expect(validateSpjWizardStep(2, fullOffline)).toBeNull();

    const errOnline = validateSpjWizardStep(2, {
      ...baseDraft,
      purchaseChannel: "ONLINE",
      status: "SETTLED",
      spjChecklist: {
        has_gps_activity_photo: true,
        has_gps_item_photo: true,
      },
    });
    expect(errOnline).toMatch(/2\/4/);

    const fullOnline: SpjWizardDraft = {
      ...baseDraft,
      purchaseChannel: "ONLINE",
      status: "SETTLED",
      spjChecklist: {
        has_gps_activity_photo: true,
        has_gps_item_photo: true,
        has_courier_tracking_photo: true,
        has_online_invoice: true,
      },
    };
    expect(validateSpjWizardStep(2, fullOnline)).toBeNull();
  });
});

describe("phase5-helpers (Recruitment 4-stage RBAC & Role Quick Start)", () => {
  it("memblokir Tahap 4 Penilaian & Farewell untuk STAFF_AHLI", () => {
    expect(resolveRecruitmentStageTab("evaluations_farewell", false)).toBe("screening");
    expect(resolveRecruitmentStageTab("evaluations_farewell", true)).toBe("evaluations_farewell");
    expect(resolveRecruitmentStageTab("interview", false)).toBe("interview");
    expect(resolveRecruitmentStageTab("allocation", false)).toBe("allocation");
  });

  it("menghasilkan 3 langkah Panduan Cepat spesifik peran tanpa membocorkan rute terlarang untuk STAFF", () => {
    const staffSteps = buildQuickStartSteps("STAFF", "ws-1", "Safari Faculty");
    const leaderSteps = buildQuickStartSteps("UNIT_LEADER", "ws-1", "Operasional");
    const execSteps = buildQuickStartSteps("EXECUTIVE", "ws-1", "Pusat");

    expect(staffSteps).toHaveLength(3);
    expect(leaderSteps).toHaveLength(3);
    expect(execSteps).toHaveLength(3);

    for (const step of staffSteps) {
      expect(step.href).not.toContain("/finance");
      expect(step.href).not.toContain("/recruitment");
    }
    expect(leaderSteps[1]?.href).toBe("/workspace/ws-1/ops");
    expect(execSteps[1]?.href).toBe("/workspace/timeline");
  });
});
