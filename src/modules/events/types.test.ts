import { describe, expect, it } from "vitest";
import {
  computeWeightedKpiSummary,
  jukjukDivisionLabels,
  jukjukDivisions,
  qcFeasibilityLabels,
  qcFeasibilityStatuses,
} from "./types";

describe("events domain helpers (Migrasi 30)", () => {
  it("menghitung ketercapaian KPI berbobot secara deterministik dengan cap 100% per indikator", () => {
    expect(computeWeightedKpiSummary([])).toEqual({
      totalIndicators: 0,
      totalWeightPct: 0,
      weightedAchievementPct: 0,
      onTargetCount: 0,
    });

    const summary = computeWeightedKpiSummary([
      { weight_pct: 60, target_value: 200, actual_value: 240 }, // >100% di-cap 100%
      { weight_pct: 40, target_value: 100, actual_value: 50 }, // 50%
    ]);
    // (100 * 60 + 50 * 40) / 100 = 80
    expect(summary).toEqual({
      totalIndicators: 2,
      totalWeightPct: 100,
      weightedAchievementPct: 80,
      onTargetCount: 1,
    });

    // Normalisasi bila bobot belum total 100%
    const partialWeight = computeWeightedKpiSummary([
      { weight_pct: 30, target_value: 100, actual_value: 100 },
      { weight_pct: 30, target_value: 100, actual_value: 50 },
    ]);
    expect(partialWeight).toEqual({
      totalIndicators: 2,
      totalWeightPct: 60,
      weightedAchievementPct: 75,
      onTargetCount: 1,
    });
  });

  it("menyediakan 9 divisi Jukjuk standar dan 3 status kelayakan QC logistik", () => {
    expect(jukjukDivisions).toEqual([
      "MC",
      "SCREEN",
      "LTE",
      "SFS",
      "PR",
      "DAMEN",
      "MS",
      "MEDIC",
      "CONSUM",
    ]);
    for (const div of jukjukDivisions) {
      expect(jukjukDivisionLabels[div].length).toBeGreaterThan(2);
    }
    expect(qcFeasibilityStatuses).toEqual(["LAYAK", "RUSAK_RINGAN", "TIDAK_LAYAK"]);
    for (const st of qcFeasibilityStatuses) {
      expect(qcFeasibilityLabels[st].length).toBeGreaterThan(2);
    }
  });
});
