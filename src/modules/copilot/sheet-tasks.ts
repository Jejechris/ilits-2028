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

const HEADER_PATTERN = /^(waktu|jam|time|pukul|sesi|kegiatan|agenda|acara|lokasi|venue|tempat|pic|pj|penanggung)$/i;

/** Memecah teks tempelan Google Sheets (TSV/CSV/semicolon) menjadi matriks baris untuk ekstraksi read-only. */
export function parseTabularSheetText(raw: string): string[][] {
  const lines = raw
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

  if (lines.length === 0) return [];
  const delimiter = lines[0].includes("\t") ? "\t" : lines[0].includes(";") ? ";" : ",";

  const rows = lines.map((line) =>
    line.split(delimiter).map((cell) => cell.trim().replace(/^"(.*)"$/, "$1").trim()),
  );

  // Lewati baris header jika kolom pertama atau kedua merupakan label kolom standar
  const first = rows[0];
  if (first && first.length >= 2 && (HEADER_PATTERN.test(first[0]) || HEADER_PATTERN.test(first[1]))) {
    return rows.slice(1);
  }
  return rows;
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

/** Mengubah daftar draft tugas menjadi teks checklist siap tempel untuk koordinasi Event Hub / WA. */
export function formatTaskDraftsChecklist(sheetTitle: string, drafts: TaskDraft[]): string {
  if (drafts.length === 0) return "";
  const header = `Draft Tugas dari ${sheetTitle} (read-only):`;
  const body = drafts.map((draft) => `- [ ] [${draft.source}] ${draft.title} (${draft.meta})`);
  return [header, ...body].join("\n");
}
