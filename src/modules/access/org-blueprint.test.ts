import { describe, expect, it } from "vitest";
import {
  ILITS_2028_ORG_BLUEPRINT,
  ILITS_2028_TARGET_SDM,
  summarizeBlueprintByTrack,
  sumHeadcountQuota,
} from "./org-blueprint";

describe("org-blueprint ILITS 2028 (722 SDM)", () => {
  it("memiliki tepat 10 Divisi, 17 Sub-Divisi, dan total kuota 722 SDM lintas jalur", () => {
    const summary = summarizeBlueprintByTrack(ILITS_2028_ORG_BLUEPRINT);

    expect(summary.executiveCount).toBe(1);
    expect(summary.divisionCount).toBe(10);
    expect(summary.subDivisionCount).toBe(17);
    expect(summary.totalSdm).toBe(ILITS_2028_TARGET_SDM);
    expect(summary.totalSdm).toBe(722);

    expect(summary.byTrack.BPH.sdmQuota).toBe(10);
    expect(summary.byTrack.INTERNAL.sdmQuota).toBe(432);
    expect(summary.byTrack.EXTERNAL.sdmQuota).toBe(280);
    expect(
      summary.byTrack.BPH.sdmQuota + summary.byTrack.INTERNAL.sdmQuota + summary.byTrack.EXTERNAL.sdmQuota,
    ).toBe(722);
  });

  it("mendukung struktur ramping tanpa Wakasubdiv pada Web Development & Game Development", () => {
    const webDev = ILITS_2028_ORG_BLUEPRINT.find((u) => u.code === "SUB-WEBDEV");
    const gameDev = ILITS_2028_ORG_BLUEPRINT.find((u) => u.code === "SUB-GAMEDEV");

    expect(webDev).toBeDefined();
    expect(webDev?.quota.WAKASUBDIV).toBe(0);
    expect(webDev?.quota.STAFF_AHLI).toBe(9);
    expect(webDev?.quota.STAFF).toBe(10);
    expect(sumHeadcountQuota(webDev?.quota)).toBe(20);

    expect(gameDev).toBeDefined();
    expect(gameDev?.quota.WAKASUBDIV).toBe(0);
    expect(sumHeadcountQuota(gameDev?.quota)).toBe(16);
  });

  it("mengabaikan nilai negatif atau NaN saat menjumlahkan kuota", () => {
    expect(sumHeadcountQuota(null)).toBe(0);
    expect(sumHeadcountQuota({ KADIV: 1, WAKADIV: 1, STAFF: -5 })).toBe(2);
  });
});
