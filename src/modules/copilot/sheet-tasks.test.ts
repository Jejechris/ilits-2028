import { describe, expect, it } from "vitest";
import {
  extractTaskDraftsFromRows,
  formatTaskDraftsChecklist,
  parseTabularSheetText,
} from "./sheet-tasks";

describe("sheet-tasks heuristic parser", () => {
  it("memecah tempelan TSV dari Google Sheets dan melewati baris header standar", () => {
    const raw = [
      "Waktu\tKegiatan\tLokasi\tPIC",
      "07:30\tBriefing Panitia\tGraha ITS\tDivisi Acara",
      "08:30\tPembukaan Safari\tPlaza Dr. Angka\tMC & LO",
    ].join("\n");

    const rows = parseTabularSheetText(raw);
    expect(rows).toEqual([
      ["07:30", "Briefing Panitia", "Graha ITS", "Divisi Acara"],
      ["08:30", "Pembukaan Safari", "Plaza Dr. Angka", "MC & LO"],
    ]);

    const drafts = extractTaskDraftsFromRows("Master Rundown SF-01", rows);
    expect(drafts).toHaveLength(2);
    expect(drafts[0]).toEqual({
      id: "draft-1",
      title: "Siapkan: Briefing Panitia",
      meta: "PJ: Divisi Acara · Graha ITS · Dari Master Rundown SF-01",
      source: "Sesi 07:30",
    });

    const checklist = formatTaskDraftsChecklist("Master Rundown SF-01", drafts);
    expect(checklist).toContain("Draft Tugas dari Master Rundown SF-01");
    expect(checklist).toContain("- [ ] [Sesi 07:30] Siapkan: Briefing Panitia");
  });

  it("mendukung input CSV/semicolon tanpa header dan membatasi jumlah draft", () => {
    const raw = [
      "09:00;Registrasi Peserta;Lobby Tower 2;Kestari",
      "10:00;One Day Lecture;Teater A;Akademik",
      "11:00;Istirahat;;",
    ].join("\n");

    const rows = parseTabularSheetText(raw);
    const drafts = extractTaskDraftsFromRows("Rundown ODL", rows, 2);
    expect(drafts).toHaveLength(2);
    expect(drafts[1]?.title).toBe("Siapkan: One Day Lecture");
  });
});
