import { describe, expect, it } from "vitest";
import {
  candidateStageLabels,
  candidateStages,
  computeRubricAverage,
  escapeCsvCell,
  evaluationGradeLabel,
  evaluationPeriodLabels,
  evaluationPeriods,
  interviewRecommendationLabels,
  interviewRecommendations,
  suggestedAwardTags,
} from "./types";

describe("recruitment & staff evaluation domain helpers", () => {
  describe("computeRubricAverage", () => {
    it("menghitung rata-rata 4 skor rubrik valid dan membulatkan hingga 2 desimal", () => {
      expect(computeRubricAverage([5, 4, 4, 4])).toBe(4.25);
      expect(computeRubricAverage([5, 5, 4])).toBe(4.67);
      expect(computeRubricAverage([3, 3, 3, 3])).toBe(3);
      expect(computeRubricAverage([1, 2, 3, 4])).toBe(2.5);
    });

    it("mengabaikan nilai null, undefined, di luar rentang 1..5, dan non-finite", () => {
      expect(computeRubricAverage([5, null, undefined, 3])).toBe(4);
      expect(computeRubricAverage([0, 6, -2, Number.NaN, Number.POSITIVE_INFINITY, 4, 5])).toBe(4.5);
    });

    it("mengembalikan null bila semua skor kosong atau tidak valid", () => {
      expect(computeRubricAverage([])).toBeNull();
      expect(computeRubricAverage([null, undefined, null, undefined])).toBeNull();
      expect(computeRubricAverage([0, 6, Number.NaN])).toBeNull();
    });
  });

  describe("evaluationGradeLabel", () => {
    it("memetakan batas predikat evaluasi kinerja secara akurat", () => {
      expect(evaluationGradeLabel(5)).toBe("Istimewa (Kandidat Best Staff)");
      expect(evaluationGradeLabel(4.5)).toBe("Istimewa (Kandidat Best Staff)");
      expect(evaluationGradeLabel(4.49)).toBe("Sangat Baik");
      expect(evaluationGradeLabel(3.8)).toBe("Sangat Baik");
      expect(evaluationGradeLabel(3.79)).toBe("Baik / Stabil");
      expect(evaluationGradeLabel(3.0)).toBe("Baik / Stabil");
      expect(evaluationGradeLabel(2.99)).toBe("Perlu Pendampingan");
      expect(evaluationGradeLabel(1.0)).toBe("Perlu Pendampingan");
    });
  });

  describe("escapeCsvCell", () => {
    it("membungkus nilai teks, angka, boolean, dan nilai kosong dengan tanda kutip ganda", () => {
      expect(escapeCsvCell("Nadia Kusuma")).toBe('"Nadia Kusuma"');
      expect(escapeCsvCell(4.75)).toBe('"4.75"');
      expect(escapeCsvCell(true)).toBe('"true"');
      expect(escapeCsvCell(null)).toBe('""');
      expect(escapeCsvCell(undefined)).toBe('""');
    });

    it("mengamankan tanda kutip ganda internal dan koma/baris baru di dalam sel", () => {
      expect(escapeCsvCell('Ketua "Acara", Subdivisi A')).toBe('"Ketua ""Acara"", Subdivisi A"');
      expect(escapeCsvCell("Baris 1\nBaris 2")).toBe('"Baris 1\nBaris 2"');
    });

    it("mencegah formula injection untuk awalan =, +, -, @, tab, dan carriage return", () => {
      expect(escapeCsvCell("=SUM(A1:A5)")).toBe(`"'=SUM(A1:A5)"`);
      expect(escapeCsvCell("+1+2")).toBe(`"'+1+2"`);
      expect(escapeCsvCell("-cmd|' /C calc'!A0")).toBe(`"'-cmd|' /C calc'!A0"`);
      expect(escapeCsvCell("@SUM(1,2)")).toBe(`"'@SUM(1,2)"`);
      expect(escapeCsvCell("\t=HYPERLINK(\"https://evil.test\")")).toBe(
        `"'	=HYPERLINK(""https://evil.test"")"`,
      );
      expect(escapeCsvCell("\r=1+1")).toBe(`"'\r=1+1"`);
    });
  });

  describe("kelengkapan label tahap Oprec, rekomendasi, periode, dan tag penghargaan", () => {
    it("menyediakan label lengkap untuk seluruh tahap seleksi Oprec", () => {
      expect(Object.keys(candidateStageLabels).sort()).toEqual([...candidateStages].sort());
      for (const stage of candidateStages) {
        expect(candidateStageLabels[stage].trim().length).toBeGreaterThan(0);
      }
    });

    it("menyediakan label lengkap untuk seluruh rekomendasi pewawancara", () => {
      expect(Object.keys(interviewRecommendationLabels).sort()).toEqual(
        [...interviewRecommendations].sort(),
      );
      for (const rec of interviewRecommendations) {
        expect(interviewRecommendationLabels[rec].trim().length).toBeGreaterThan(0);
      }
    });

    it("menyediakan label lengkap untuk seluruh periode penilaian staff", () => {
      expect(Object.keys(evaluationPeriodLabels).sort()).toEqual([...evaluationPeriods].sort());
      for (const period of evaluationPeriods) {
        expect(evaluationPeriodLabels[period].trim().length).toBeGreaterThan(0);
      }
    });

    it("menyediakan daftar saran tag nominasi Farewell Party yang unik dan sesuai batas panjang DB", () => {
      expect(suggestedAwardTags.length).toBeGreaterThanOrEqual(3);
      const unique = new Set(suggestedAwardTags);
      expect(unique.size).toBe(suggestedAwardTags.length);
      for (const tag of suggestedAwardTags) {
        expect(tag.trim().length).toBeGreaterThan(0);
        expect(tag.length).toBeLessThanOrEqual(80);
      }
    });
  });
});
