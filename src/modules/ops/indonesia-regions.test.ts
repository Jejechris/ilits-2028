import { describe, expect, it } from "vitest";
import {
  INDONESIA_ZONES,
  computeZoneReadiness,
  resolveIndonesiaZone,
  summarizeIndonesiaZones,
  type ZoneReadinessInput,
} from "./indonesia-regions";

describe("indonesia-regions", () => {
  it("mendefinisikan 14 korwil utama dengan koordinat SVG proporsional di 960x400", () => {
    expect(INDONESIA_ZONES.length).toBeGreaterThanOrEqual(14);
    const codes = new Set(INDONESIA_ZONES.map((z) => z.code));
    expect(codes.size).toBe(INDONESIA_ZONES.length);

    for (const zone of INDONESIA_ZONES) {
      expect(zone.code).toMatch(/^[A-Z0-9_-]{2,20}$/);
      expect(zone.pinX).toBeGreaterThan(0);
      expect(zone.pinX).toBeLessThan(960);
      expect(zone.pinY).toBeGreaterThan(0);
      expect(zone.pinY).toBeLessThan(400);
      expect(zone.svgPath.startsWith("M ")).toBe(true);
      expect(zone.keywords.length).toBeGreaterThan(0);
    }
  });

  it("memprioritaskan provinceCode eksplisit dibandingkan nama daerah", () => {
    const resolved = resolveIndonesiaZone("PAPUA", "Forda Surabaya");
    expect(resolved?.code).toBe("PAPUA");

    const normalizedCode = resolveIndonesiaZone(" kal_tim ", "Wilayah Khusus");
    expect(normalizedCode?.code).toBe("KAL_TIM");

    const aliasCode = resolveIndonesiaZone("DIY", "Korwil Pelajar");
    expect(aliasCode?.code).toBe("JATENG_DIY");
  });

  it("melakukan fuzzy keyword matching kota-kota utama Indonesia secara akurat", () => {
    const cases: Array<[string, string]> = [
      ["Forda Malang Raya", "JATIM"],
      ["Surabaya Utara & Timur", "JATIM"],
      ["Forda Madura & Bangkalan", "JATIM"],
      ["Forda Banyuwangi", "JATIM"],
      ["Jabodetabek", "JABODETABEK"],
      ["Forda Bogor & Depok", "JABODETABEK"],
      ["Forda Bekasi", "JABODETABEK"],
      ["Forda Bandung Raya", "JABAR"],
      ["Forda Cirebon", "JABAR"],
      ["Forda Jogja & Sleman", "JATENG_DIY"],
      ["Forda Solo", "JATENG_DIY"],
      ["Semarang & Salatiga", "JATENG_DIY"],
      ["Forda Medan", "SUM_UT"],
      ["Banda Aceh", "SUM_UT"],
      ["Forda Padang & Bukittinggi", "SUM_BAR"],
      ["Batam - Kepri", "SUM_BAR"],
      ["Forda Palembang", "SUM_SEL"],
      ["Bandar Lampung", "SUM_SEL"],
      ["Forda Denpasar Bali", "BALI_NUSRA"],
      ["Forda Kupang NTT", "BALI_NUSRA"],
      ["Forda Pontianak", "KAL_BAR"],
      ["Palangkaraya", "KAL_BAR"],
      ["Forda Balikpapan & Samarinda", "KAL_TIM"],
      ["Banjarmasin", "KAL_TIM"],
      ["Forda Makassar", "SUL_SEL"],
      ["Kendari", "SUL_SEL"],
      ["Forda Manado", "SUL_UT"],
      ["Palu & Gorontalo", "SUL_UT"],
      ["Forda Ambon", "MALUKU"],
      ["Ternate Maluku Utara", "MALUKU"],
      ["Forda Jayapura", "PAPUA"],
      ["Sorong & Timika", "PAPUA"],
    ];

    for (const [regionName, expectedCode] of cases) {
      const zone = resolveIndonesiaZone(null, regionName);
      expect(zone?.code, `Gagal memetakan "${regionName}"`).toBe(expectedCode);
    }
  });

  it("menghindari salah cocok substring dan mengembalikan null untuk daerah tak dikenal", () => {
    expect(resolveIndonesiaZone(null, "Konsolidasi Nasional")).toBeNull();
    expect(resolveIndonesiaZone(null, "Wilayah Kembali")).toBeNull();
    expect(resolveIndonesiaZone(null, "")).toBeNull();
    expect(resolveIndonesiaZone("INVALID_CODE", "Banjarmasin Raya")?.code).toBe("KAL_TIM");
  });

  it("menghitung status kesiapan zona (EMPTY, ATTENTION, PROGRESS, READY)", () => {
    expect(computeZoneReadiness([])).toBe("EMPTY");

    const attention: ZoneReadinessInput[] = [
      { school_permit_status: "APPROVED", target_participants: 200, confirmed_participants: 180 },
      { school_permit_status: "NOT_STARTED", target_participants: 150, confirmed_participants: 0 },
    ];
    expect(computeZoneReadiness(attention)).toBe("ATTENTION");

    const progressInProgress: ZoneReadinessInput[] = [
      { school_permit_status: "IN_PROGRESS", target_participants: 200, confirmed_participants: 150 },
    ];
    expect(computeZoneReadiness(progressInProgress)).toBe("PROGRESS");

    const progressLowParticipants: ZoneReadinessInput[] = [
      { school_permit_status: "APPROVED", target_participants: 200, confirmed_participants: 90 },
    ];
    expect(computeZoneReadiness(progressLowParticipants)).toBe("PROGRESS");

    const progressHalfApproved: ZoneReadinessInput[] = [
      { school_permit_status: "APPROVED", target_participants: 100, confirmed_participants: 90 },
      { school_permit_status: "IN_PROGRESS", target_participants: 100, confirmed_participants: 70 },
    ];
    expect(computeZoneReadiness(progressHalfApproved)).toBe("PROGRESS");

    const readyAllApproved: ZoneReadinessInput[] = [
      { school_permit_status: "APPROVED", target_participants: 300, confirmed_participants: 210 },
    ];
    expect(computeZoneReadiness(readyAllApproved)).toBe("READY");

    const readyMajorityApproved: ZoneReadinessInput[] = [
      { school_permit_status: "APPROVED", target_participants: 100, confirmed_participants: 80 },
      { school_permit_status: "APPROVED", target_participants: 100, confirmed_participants: 70 },
      { school_permit_status: "IN_PROGRESS", target_participants: 100, confirmed_participants: 40 },
    ];
    expect(computeZoneReadiness(readyMajorityApproved)).toBe("READY");
  });

  it("merangkum sebaran korwil dan statistik nasional termasuk daerah tak terpetakan", () => {
    const summary = summarizeIndonesiaZones([
      {
        region_name: "Forda Surabaya",
        province_code: null,
        school_permit_status: "APPROVED",
        target_participants: 400,
        confirmed_participants: 320,
      },
      {
        region_name: "Forda Malang",
        province_code: "JATIM",
        school_permit_status: "APPROVED",
        target_participants: 300,
        confirmed_participants: 240,
      },
      {
        region_name: "Forda Medan",
        province_code: null,
        school_permit_status: "NOT_STARTED",
        target_participants: 200,
        confirmed_participants: 20,
      },
      {
        region_name: "Diaspora Luar Negeri",
        province_code: null,
        school_permit_status: "IN_PROGRESS",
        target_participants: 100,
        confirmed_participants: 40,
      },
    ]);

    expect(summary.activeZoneCount).toBe(2);
    expect(summary.totalForda).toBe(4);
    expect(summary.approvedForda).toBe(2);
    expect(summary.attentionForda).toBe(1);
    expect(summary.totalTarget).toBe(1000);
    expect(summary.totalConfirmed).toBe(620);
    expect(summary.participantPercent).toBe(62);
    expect(summary.unmatched).toHaveLength(1);

    const jatim = summary.zones.find((z) => z.zone.code === "JATIM");
    expect(jatim?.readiness).toBe("READY");
    expect(jatim?.regions).toHaveLength(2);
    expect(jatim?.participantPercent).toBe(80);

    const sumut = summary.zones.find((z) => z.zone.code === "SUM_UT");
    expect(sumut?.readiness).toBe("ATTENTION");
  });
});
