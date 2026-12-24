/**
 * Ekstraksi heuristik draft tugas dari baris spreadsheet rundown (read-only, tanpa auto-write).
 * Setara mekanisme analyzeSpreadsheetTasks fallback di Central Event.
 */
export interface TaskDraft {
  id: string;
  title: string;
  meta: string;
  source: string;
}

export function extractTaskDraftsFromRows(
  sheetTitle: string,
  rows: string[][],
  maxDrafts = 6,
): TaskDraft[] {
  return rows
    .filter((row) => row.length >= 2 && row[1]?.trim())
    .slice(0, maxDrafts)
    .map((row, idx) => {
      const time = row[0]?.trim() || "Jadwal";
      const session = row[1].trim();
      const location = row[2]?.trim() || "Venue";
      const pic = row[3]?.trim() || "PIC";
      return {
        id: `draft-${idx + 1}`,
        title: `Siapkan: ${session}`,
        meta: `PJ: ${pic} · ${location} · Dari ${sheetTitle}`,
        source: `Sesi ${time}`,
      };
    });
}
