import { normalizeItsIdentifier, type OrganizationPosition } from "./policy";

export interface WorkspaceInvite {
  id: string;
  email: string;
  full_name?: string | null;
  position: OrganizationPosition;
  sub_event_id: string | null;
  sub_event: string | null;
  invited_by: string | null;
  created_at: string;
}

export interface ParsedRosterRow {
  row: number;
  email: string;
  full_name?: string | null;
  position: OrganizationPosition;
  sub_event_id: string | null;
  subEventLabel: string | null;
}

export interface RosterParseError {
  row: number;
  raw: string;
  reason: string;
}

export interface RosterParseResult {
  valid: ParsedRosterRow[];
  errors: RosterParseError[];
}

const POSITION_ALIASES: Record<string, OrganizationPosition> = {
  PO: "PO",
  "PROJECT OFFICER": "PO",
  KETUA: "PO",
  BPH: "BPH",
  "BADAN PENGURUS HARIAN": "BPH",
  KADIV: "KADIV",
  "KEPALA DIVISI": "KADIV",
  WAKADIV: "WAKADIV",
  "WAKIL KADIV": "WAKADIV",
  "WAKIL KEPALA DIVISI": "WAKADIV",
  KASUBDIV: "KASUBDIV",
  "KEPALA SUBDIVISI": "KASUBDIV",
  "KEPALA SUB DIVISI": "KASUBDIV",
  WAKASUBDIV: "WAKASUBDIV",
  "WAKIL KASUBDIV": "WAKASUBDIV",
  "WAKIL KEPALA SUBDIVISI": "WAKASUBDIV",
  "WAKIL SUBDIVISI": "WAKASUBDIV",
  STAFF_AHLI: "STAFF_AHLI",
  "STAFF AHLI": "STAFF_AHLI",
  "STAF AHLI": "STAFF_AHLI",
  EXPERT: "STAFF_AHLI",
  STAFF: "STAFF",
  STAF: "STAFF",
};

function splitLine(line: string): string[] {
  // Mendukung koma (CSV standar), titik koma (Excel lokal ID), dan tab (tempel dari Google Sheets).
  const delimiter = line.includes("\t") ? "\t" : line.includes(";") && !line.includes(",") ? ";" : ",";
  const cells: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === delimiter && !inQuotes) {
      cells.push(current.trim());
      current = "";
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

/**
 * Mengurai teks CSV/TSV roster panitia (`email,jabatan,sub_event,nama` dengan kolom
 * `nama` opsional dan dukungan NRP saja pada kolom 1) menjadi baris valid siap dikirim
 * ke RPC `workspace_invites_bulk_save`, lengkap dengan deteksi duplikat dan kesalahan baris.
 */
export function parseRosterCsv(
  rawText: string,
  subEvents: ReadonlyArray<{ id: string; name: string }>,
): RosterParseResult {
  const valid: ParsedRosterRow[] = [];
  const errors: RosterParseError[] = [];
  const seenEmails = new Set<string>();

  const eventById = new Map(subEvents.map((ev) => [ev.id.toLowerCase(), ev]));
  const eventByName = new Map(subEvents.map((ev) => [ev.name.trim().toLowerCase(), ev]));

  const lines = rawText.replace(/^\uFEFF/, "").split(/\r?\n/);

  for (let idx = 0; idx < lines.length; idx++) {
    const rawLine = lines[idx].trim();
    if (!rawLine || rawLine.startsWith("#")) continue;

    const cells = splitLine(rawLine);
    const firstLower = (cells[0] ?? "").toLowerCase();
    const rawPos = (cells[1] ?? "").trim().toUpperCase().replace(/\s+/g, " ");
    // Lewati baris header (mis. "email,jabatan,sub_event,nama" atau "nrp,jabatan,sub_event,full_name")
    if (
      idx === 0 &&
      !POSITION_ALIASES[rawPos] &&
      (firstLower === "email"
        || firstLower === "nrp"
        || firstLower === "email/nrp"
        || firstLower === "nrp/email"
        || firstLower.includes("email its"))
    ) {
      continue;
    }

    const rowNumber = idx + 1;
    const email = normalizeItsIdentifier(cells[0] ?? "");
    const rawEvent = (cells[2] ?? "").trim();
    const rawName = (cells[3] ?? "").trim().replace(/\s+/g, " ");
    const fullName = rawName ? rawName.slice(0, 120) : null;

    if (!email) {
      errors.push({
        row: rowNumber,
        raw: rawLine,
        reason: "Email harus memakai domain @student.its.ac.id atau NRP ITS yang valid.",
      });
      continue;
    }

    if (seenEmails.has(email)) {
      errors.push({ row: rowNumber, raw: rawLine, reason: "Email duplikat di daftar CSV ini." });
      continue;
    }

    const position = POSITION_ALIASES[rawPos];
    if (!position) {
      errors.push({
        row: rowNumber,
        raw: rawLine,
        reason: `Jabatan "${cells[1] ?? ""}" tidak dikenal (gunakan PO, BPH, KADIV, WAKADIV, KASUBDIV, WAKASUBDIV, STAFF_AHLI, atau STAFF).`,
      });
      continue;
    }

    let matchedEvent: { id: string; name: string } | null = null;
    if (position === "STAFF") {
      if (!rawEvent) {
        errors.push({ row: rowNumber, raw: rawLine, reason: "Jabatan STAFF wajib mencantumkan nama sub-event di kolom ke-3." });
        continue;
      }
      matchedEvent = eventByName.get(rawEvent.toLowerCase()) ?? eventById.get(rawEvent.toLowerCase()) ?? null;
      if (!matchedEvent) {
        errors.push({
          row: rowNumber,
          raw: rawLine,
          reason: `Sub-event "${rawEvent}" tidak cocok dengan sub-event aktif di workspace ini.`,
        });
        continue;
      }
    }

    seenEmails.add(email);
    valid.push({
      row: rowNumber,
      email,
      full_name: fullName,
      position,
      sub_event_id: matchedEvent?.id ?? null,
      subEventLabel: matchedEvent?.name ?? null,
    });
  }

  return { valid, errors };
}

/** Menghasilkan template CSV siap pakai untuk diisi Kestari / Kadiv. */
export function buildRosterCsvTemplate(firstSubEventName?: string): string {
  const sampleEvent = firstSubEventName || "Safari Faculty";
  return [
    "email,jabatan,sub_event,nama",
    "5025261001,KASUBDIV,,Raka Pratama",
    "5025261002@student.its.ac.id,STAFF_AHLI,,Nadia Kusuma",
    `5025261003,STAFF,${sampleEvent},Dimas Mahendra`,
  ].join("\n");
}
