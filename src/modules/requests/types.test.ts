import { describe, expect, it } from "vitest";
import {
  bemSignoffSigners,
  computeSlaState,
  evaluateBemSignoffMatrix,
  formatRequestWaNotification,
  isValidIsoDate,
  isValidReferenceUrl,
  letterStageLabels,
  letterStages,
  letterTemplateLabels,
  letterTemplateTypes,
  requestCategories,
  requestCategoryLabels,
  requestEventLabels,
  requestKindLabels,
  requestKinds,
  requestPriorities,
  requestPriorityLabels,
  requestStatuses,
  requestStatusLabels,
  slaStateLabels,
  sopPresetTemplates,
  sopTemplatesByCategory,
  subtractBusinessDays,
  type RequestEventType,
  type RequestNotifyContext,
  type SlaState,
} from "./types";

describe("requests domain helpers", () => {
  describe("isValidReferenceUrl", () => {
    it("menerima nilai kosong serta tautan HTTPS Google Drive, Google Docs, dan Canva", () => {
      expect(isValidReferenceUrl("")).toBe(true);
      expect(isValidReferenceUrl("   ")).toBe(true);
      expect(isValidReferenceUrl("https://drive.google.com/drive/folders/1AbCdEfGhIjK")).toBe(true);
      expect(isValidReferenceUrl("https://docs.google.com/document/d/1AbCdEfGhIjK/edit")).toBe(true);
      expect(isValidReferenceUrl("https://www.canva.com/design/DAG123456/view")).toBe(true);
      expect(isValidReferenceUrl("https://canva.com/design/DAG123456/edit")).toBe(true);
      expect(isValidReferenceUrl("HTTPS://DRIVE.GOOGLE.COM/file/d/abc/view")).toBe(true);
    });

    it("menolak HTTP non-TLS, domain asing, dan tautan melebihi 500 karakter", () => {
      expect(isValidReferenceUrl("http://drive.google.com/drive/folders/insecure")).toBe(false);
      expect(isValidReferenceUrl("http://www.canva.com/design/DAG123/view")).toBe(false);
      expect(isValidReferenceUrl("https://evil.example.com/brief.pdf")).toBe(false);
      expect(isValidReferenceUrl("https://dropbox.com/s/abc/file.pdf")).toBe(false);
      expect(isValidReferenceUrl("https://drive.google.com.evil.com/file/d/abc")).toBe(false);
      expect(isValidReferenceUrl("https://google.com/drive")).toBe(false);
      expect(isValidReferenceUrl("javascript:alert(1)")).toBe(false);

      const prefix = "https://drive.google.com/file/d/";
      const exact500 = prefix + "a".repeat(500 - prefix.length);
      const over500 = prefix + "a".repeat(501 - prefix.length);
      expect(exact500.length).toBe(500);
      expect(over500.length).toBe(501);
      expect(isValidReferenceUrl(exact500)).toBe(true);
      expect(isValidReferenceUrl(over500)).toBe(false);
    });
  });

  describe("isValidIsoDate", () => {
    it("menerima nilai kosong dan tanggal kalender YYYY-MM-DD yang valid", () => {
      expect(isValidIsoDate("")).toBe(true);
      expect(isValidIsoDate("  ")).toBe(true);
      expect(isValidIsoDate("2026-12-28")).toBe(true);
      expect(isValidIsoDate("2027-01-15")).toBe(true);
      expect(isValidIsoDate("2028-02-29")).toBe(true);
    });

    it("menolak tanggal mustahil dan format tidak standar", () => {
      expect(isValidIsoDate("2026-02-30")).toBe(false);
      expect(isValidIsoDate("2027-02-29")).toBe(false);
      expect(isValidIsoDate("2026-04-31")).toBe(false);
      expect(isValidIsoDate("2026-13-01")).toBe(false);
      expect(isValidIsoDate("2026-00-10")).toBe(false);
      expect(isValidIsoDate("28-12-2026")).toBe(false);
      expect(isValidIsoDate("2026/12/28")).toBe(false);
      expect(isValidIsoDate("2026-1-5")).toBe(false);
      expect(isValidIsoDate("bukan-tanggal")).toBe(false);
    });
  });

  describe("computeSlaState", () => {
    const today = "2026-12-28";

    it("mengembalikan DONE untuk status terminal walau tanggal tenggat sudah lewat", () => {
      expect(computeSlaState("COMPLETED", "2026-12-20", today)).toBe("DONE");
      expect(computeSlaState("REJECTED", "2026-12-20", today)).toBe("DONE");
      expect(computeSlaState("CANCELLED", null, today)).toBe("DONE");
    });

    it("mengembalikan NONE bila tenggat kosong atau tidak valid pada request aktif", () => {
      expect(computeSlaState("PENDING", null, today)).toBe("NONE");
      expect(computeSlaState("IN_PROGRESS", "", today)).toBe("NONE");
      expect(computeSlaState("REVISION_REQUESTED", "2026-02-30", today)).toBe("NONE");
    });

    it("mengembalikan OVERDUE bila tenggat sebelum hari ini pada status aktif", () => {
      expect(computeSlaState("PENDING", "2026-12-27", today)).toBe("OVERDUE");
      expect(computeSlaState("APPROVED", "2026-12-01", today)).toBe("OVERDUE");
      expect(computeSlaState("IN_PROGRESS", "2026-12-26", today)).toBe("OVERDUE");
      expect(computeSlaState("REVISION_REQUESTED", "2026-12-27", today)).toBe("OVERDUE");
    });

    it("mengembalikan DUE_SOON untuk H-0, H-1, dan H-2 pada status aktif", () => {
      expect(computeSlaState("PENDING", "2026-12-28", today)).toBe("DUE_SOON");
      expect(computeSlaState("APPROVED", "2026-12-29", today)).toBe("DUE_SOON");
      expect(computeSlaState("IN_PROGRESS", "2026-12-30", today)).toBe("DUE_SOON");
      expect(computeSlaState("REVISION_REQUESTED", "2026-12-30", today)).toBe("DUE_SOON");
    });

    it("mengembalikan ON_TRACK bila tenggat lebih dari 2 hari ke depan", () => {
      expect(computeSlaState("PENDING", "2026-12-31", today)).toBe("ON_TRACK");
      expect(computeSlaState("IN_PROGRESS", "2027-01-10", today)).toBe("ON_TRACK");
      expect(computeSlaState("REVISION_REQUESTED", "2027-01-05", today)).toBe("ON_TRACK");
    });
  });

  describe("sopTemplatesByCategory", () => {
    it("menyediakan template SOP lengkap dan valid untuk seluruh 8 kategori", () => {
      expect(Object.keys(sopTemplatesByCategory).sort()).toEqual([...requestCategories].sort());

      for (const category of requestCategories) {
        const template = sopTemplatesByCategory[category];
        expect(template.minLeadDays).toBeGreaterThanOrEqual(1);
        expect(template.defaultMaxRevisions).toBeGreaterThanOrEqual(1);
        expect(template.defaultMaxRevisions).toBeLessThanOrEqual(5);
        expect(template.summary.trim().length).toBeGreaterThan(10);
        expect(template.checklist.length).toBeGreaterThanOrEqual(1);

        const keys = new Set<string>();
        let requiredCount = 0;
        for (const item of template.checklist) {
          expect(item.key.trim().length).toBeGreaterThan(0);
          expect(item.label.trim().length).toBeGreaterThan(0);
          expect(keys.has(item.key)).toBe(false);
          keys.add(item.key);
          if (item.required) requiredCount += 1;
        }
        expect(requiredCount).toBeGreaterThanOrEqual(1);
      }

      expect(sopTemplatesByCategory.DESAIN.minLeadDays).toBe(7);
      expect(sopTemplatesByCategory.DESAIN.defaultMaxRevisions).toBe(2);
      expect(sopTemplatesByCategory.PUBLIKASI.minLeadDays).toBe(5);
      expect(sopTemplatesByCategory.SURAT.minLeadDays).toBe(5);
    });
  });

  describe("formatRequestWaNotification", () => {
    const baseCtx: RequestNotifyContext = {
      id: "11111111-2222-3333-4444-555555555555",
      title: "Poster Safari Faculty Jawa Timur",
      category: "DESAIN",
      priority: "HIGH",
      status: "REVISION_REQUESTED",
      due_date: "2027-01-05",
      deliverable_url: "https://www.canva.com/design/DAG123456/view",
      whatsapp_target: "6281234567890",
      revision_count: 1,
      max_revisions: 2,
      source_name: "Divisi Acara",
      target_name: "Divisi Kreatif",
      requester_name: "Alya Pratama",
    };

    it("memformat pesan WA searah dengan konteks lengkap, revisi, dan tautan web tanpa menu bot 2-arah", () => {
      const msg = formatRequestWaNotification({
        eventLabel: "Diminta Revisi SOP",
        ctx: baseCtx,
        actorName: "Alya Pratama",
        note: "Mohon perbesar logo ITS di pojok kiri atas.",
        appUrl: "https://ilits-2028.vercel.app/workspace/requests",
      });

      expect(msg).toContain("[REQUEST ILITS 2028 · DIMINTA REVISI SOP]");
      expect(msg).toContain("Judul: Poster Safari Faculty Jawa Timur");
      expect(msg).toContain("Alur: Divisi Acara -> Divisi Kreatif (Desain & Visual)");
      expect(msg).toContain("Status: Perlu Revisi · Prioritas: Tinggi");
      expect(msg).toContain("Tenggat: 2027-01-05");
      expect(msg).toContain("Putaran revisi: 1/2");
      expect(msg).toContain("Catatan (Alya Pratama): Mohon perbesar logo ITS di pojok kiri atas.");
      expect(msg).toContain("Hasil kerja: https://www.canva.com/design/DAG123456/view");
      expect(msg).toContain("Tindak lanjuti di web: https://ilits-2028.vercel.app/workspace/requests");

      // Pastikan pesan murni 1-arah tanpa instruksi bot interaktif 2-arah
      expect(msg).not.toMatch(/\b(balas|ketik)\s+(1|ya|setuju|approve)\b/i);
      expect(msg).not.toMatch(/\/(approve|reject|status)\b/i);
    });

    it("menangani field opsional yang kosong tanpa menyisakan baris tak perlu", () => {
      const msg = formatRequestWaNotification({
        eventLabel: "Request Baru Masuk",
        ctx: {
          ...baseCtx,
          status: "PENDING",
          source_name: null,
          due_date: null,
          deliverable_url: null,
          revision_count: 0,
        },
        actorName: "Budi Santoso",
        appUrl: "https://ilits-2028.vercel.app/workspace/requests",
      });

      expect(msg).toContain("Alur: Divisi Kreatif (Desain & Visual)");
      expect(msg).toContain("Status: Menunggu Approval · Prioritas: Tinggi");
      expect(msg).not.toContain("Tenggat:");
      expect(msg).not.toContain("Putaran revisi:");
      expect(msg).not.toContain("Catatan (");
      expect(msg).not.toContain("Hasil kerja:");
      expect(msg).toContain("Tindak lanjuti di web: https://ilits-2028.vercel.app/workspace/requests");
    });
  });

  describe("kelengkapan label kategori, status, prioritas, SLA, dan event", () => {
    it("memiliki label bahasa Indonesia yang lengkap untuk semua kategori, prioritas, status, SLA, dan event", () => {
      expect(requestCategories).toHaveLength(8);
      expect(Object.keys(requestCategoryLabels).sort()).toEqual([...requestCategories].sort());
      for (const category of requestCategories) {
        expect(requestCategoryLabels[category].trim().length).toBeGreaterThan(0);
      }

      expect(requestPriorities).toHaveLength(4);
      expect(Object.keys(requestPriorityLabels).sort()).toEqual([...requestPriorities].sort());
      for (const priority of requestPriorities) {
        expect(requestPriorityLabels[priority].trim().length).toBeGreaterThan(0);
      }

      expect(requestStatuses).toHaveLength(7);
      expect(Object.keys(requestStatusLabels).sort()).toEqual([...requestStatuses].sort());
      for (const status of requestStatuses) {
        expect(requestStatusLabels[status].trim().length).toBeGreaterThan(0);
      }

      const slaStates: SlaState[] = ["OVERDUE", "DUE_SOON", "ON_TRACK", "DONE", "NONE"];
      expect(Object.keys(slaStateLabels).sort()).toEqual([...slaStates].sort());
      for (const state of slaStates) {
        expect(slaStateLabels[state].trim().length).toBeGreaterThan(0);
      }

      const eventTypes: RequestEventType[] = [
        "CREATED",
        "APPROVED",
        "REJECTED",
        "STARTED",
        "REVISION_REQUESTED",
        "RESUBMITTED",
        "COMPLETED",
        "CANCELLED",
        "COMMENT",
        "NOTIFIED_WA",
        "LETTER_UPDATED",
      ];
      expect(Object.keys(requestEventLabels).sort()).toEqual([...eventTypes].sort());
      for (const eventType of eventTypes) {
        expect(requestEventLabels[eventType].trim().length).toBeGreaterThan(0);
      }

      expect(requestKinds).toHaveLength(5);
      expect(Object.keys(requestKindLabels).sort()).toEqual([...requestKinds].sort());
      expect(letterStages).toEqual(["DRAFT", "SUBMITTED_BIROKRASI", "ACC_TTD"]);
      expect(Object.keys(letterStageLabels).sort()).toEqual([...letterStages].sort());
    });
  });

  describe("subtractBusinessDays & matriks preset SOP ILITS (Migrasi 28)", () => {
    it("menghitung mundur hari kerja secara deterministik melewati Sabtu & Minggu", () => {
      // 2027-01-18 adalah hari Senin
      expect(subtractBusinessDays("2027-01-18", 0, true)).toBe("2027-01-18");
      expect(subtractBusinessDays("2027-01-18", 1, true)).toBe("2027-01-15"); // Jumat
      expect(subtractBusinessDays("2027-01-18", 5, true)).toBe("2027-01-11"); // Senin minggu lalu
      expect(subtractBusinessDays("2027-01-18", 10, true)).toBe("2027-01-04"); // H-10 HK (BNM-MS / Sekbend)
      expect(subtractBusinessDays("2027-01-18", 14, true)).toBe("2026-12-29"); // H-14 HK (OPR-LTE Perlengkapan Besar)
      // Dari hari Minggu 2027-01-17 mundur 1 HK jatuh ke Jumat 2027-01-15
      expect(subtractBusinessDays("2027-01-17", 1, true)).toBe("2027-01-15");
      // Tahun kabisat 2028-03-01 (Rabu) mundur 2 HK -> 2028-02-28 (Senin)
      expect(subtractBusinessDays("2028-03-01", 2, true)).toBe("2028-02-28");
    });

    it("mendukung mode hari kalender (excludeWeekends = false) dan menolak input tidak valid", () => {
      expect(subtractBusinessDays("2027-01-18", 10, false)).toBe("2027-01-08");
      expect(subtractBusinessDays("2027-01-18", 14, false)).toBe("2027-01-04");
      expect(subtractBusinessDays("", 10, true)).toBeNull();
      expect(subtractBusinessDays("2027-02-30", 5, true)).toBeNull();
      expect(subtractBusinessDays("2027-01-18", -1, true)).toBeNull();
      expect(subtractBusinessDays("2027-01-18", 1.5, true)).toBeNull();
    });

    it("menyediakan matriks preset SOP lengkap untuk OPR-LTE, OPR-SFS, BNM-MS, Sekbend, DECOR, WEBDEV, dan MAMOD", () => {
      const byKey = new Map(sopPresetTemplates.map((item) => [item.key, item]));
      expect(byKey.get("opr-lte-large")?.leadTimeBusinessDays).toBe(14);
      expect(byKey.get("opr-sfs-venue")?.leadTimeBusinessDays).toBe(30);
      expect(byKey.get("bnm-ms-cd")?.leadTimeBusinessDays).toBe(10);
      expect(byKey.get("sekbend-surat")?.leadTimeBusinessDays).toBe(10);
      expect(byKey.get("sekbend-spk")?.requestKind).toBe("SPK_PANITIA");
      expect(byKey.get("decor-install")?.leadTimeBusinessDays).toBe(30);
      expect(byKey.get("webdev-feature")?.leadTimeBusinessDays).toBe(22);
      expect(byKey.get("mamod-content")?.leadTimeBusinessDays).toBe(20);
      for (const preset of sopPresetTemplates) {
        expect(preset.excludeWeekends).toBe(true);
        expect(requestCategories).toContain(preset.category);
        expect(requestKinds).toContain(preset.requestKind);
      }
    });

    it("mencakup seluruh 12 unit layanan SOP riil ILITS serta evaluasi 4 tanda tangan BEM ITS (Migrasi 34)", () => {
      const keys = new Set(sopPresetTemplates.map((item) => item.key));
      for (const expectedKey of [
        "sekbend-surat",
        "sekbend-spk",
        "opr-lte-large",
        "opr-sfs-venue",
        "opr-medical-standby",
        "opr-consumption-order",
        "mamod-content",
        "damen-data-qr",
        "webdev-feature",
        "er-stakeholder-pr",
        "bnm-ms-cd",
        "decor-install",
        "finance-fundraising",
      ]) {
        expect(keys.has(expectedKey)).toBe(true);
      }

      expect(letterTemplateTypes).toHaveLength(8);
      expect(Object.keys(letterTemplateLabels).sort()).toEqual([...letterTemplateTypes].sort());
      expect(bemSignoffSigners).toHaveLength(4);

      expect(evaluateBemSignoffMatrix(null)).toEqual({
        signedCount: 0,
        totalRequired: 4,
        complete: false,
        pendingSigners: ["Ketupel", "Menlu", "Menko", "PresBEM"],
        signedSigners: [],
      });

      expect(
        evaluateBemSignoffMatrix({
          ketupel_signed: true,
          menlu_signed: true,
          menko_signed: false,
          presbem_signed: false,
        }),
      ).toEqual({
        signedCount: 2,
        totalRequired: 4,
        complete: false,
        pendingSigners: ["Menko", "PresBEM"],
        signedSigners: ["Ketupel", "Menlu"],
      });

      expect(
        evaluateBemSignoffMatrix({
          ketupel_signed: true,
          menlu_signed: true,
          menko_signed: true,
          presbem_signed: true,
        }),
      ).toMatchObject({
        signedCount: 4,
        totalRequired: 4,
        complete: true,
        pendingSigners: [],
      });
    });
  });
});
