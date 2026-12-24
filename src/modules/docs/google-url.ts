import type { DocKind, DriveFileItem } from "./types";

const EXTERNAL_ID_PATTERN = /^[A-Za-z0-9_-]{10,200}$/;

/**
 * Ekstrak ID folder Google Drive atau spreadsheet Google Sheets dari URL resmi.
 */
export function parseGoogleResourceUrl(
  rawUrl: string,
  expectedKind?: DocKind,
): { kind: DocKind; externalId: string; normalizedUrl: string } | null {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return null;
  }

  if (parsed.protocol !== "https:") return null;
  const host = parsed.hostname.toLowerCase();

  if (host === "drive.google.com") {
    const folderMatch = parsed.pathname.match(/\/drive(?:\/u\/\d+)?\/folders\/([A-Za-z0-9_-]{10,200})/);
    const queryId = parsed.searchParams.get("id");
    const externalId = folderMatch?.[1] ?? (parsed.pathname.includes("/open") && queryId ? queryId : null);
    if (!externalId || !EXTERNAL_ID_PATTERN.test(externalId)) return null;
    if (expectedKind && expectedKind !== "DRIVE_FOLDER") return null;
    return {
      kind: "DRIVE_FOLDER",
      externalId,
      normalizedUrl: `https://drive.google.com/drive/folders/${externalId}`,
    };
  }

  if (host === "docs.google.com") {
    const sheetMatch = parsed.pathname.match(/\/spreadsheets(?:\/u\/\d+)?\/d\/([A-Za-z0-9_-]{10,200})/);
    const externalId = sheetMatch?.[1] ?? null;
    if (!externalId || !EXTERNAL_ID_PATTERN.test(externalId)) return null;
    if (expectedKind && expectedKind !== "SPREADSHEET") return null;
    return {
      kind: "SPREADSHEET",
      externalId,
      normalizedUrl: `https://docs.google.com/spreadsheets/d/${externalId}/edit`,
    };
  }

  if (host === "www.canva.com" || host === "canva.com") {
    const canvaMatch = parsed.pathname.match(/\/design\/([A-Za-z0-9_-]{10,200})/);
    const externalId = canvaMatch?.[1] ?? null;
    if (!externalId || !EXTERNAL_ID_PATTERN.test(externalId)) return null;
    if (expectedKind && expectedKind !== "CANVA") return null;
    return {
      kind: "CANVA",
      externalId,
      normalizedUrl: `https://www.canva.com/design/${externalId}/view?embed`,
    };
  }

  return null;
}

/**
 * Bangun URL embed read-only untuk tampilan pratinjau langsung dari Google atau Canva.
 * Mengikuti pola asli Central Event:
 * - Google Sheets preview: /htmlembed?widget=true
 * - Google Drive folder: /embeddedfolderview?id=...#list
 * - Canva design: /view?embed
 */
export function buildGoogleEmbedUrl(kind: DocKind, externalId: string): string {
  if (kind === "CANVA") {
    return `https://www.canva.com/design/${encodeURIComponent(externalId)}/view?embed`;
  }
  if (kind === "DRIVE_FOLDER") {
    return `https://drive.google.com/embeddedfolderview?id=${encodeURIComponent(externalId)}#list`;
  }
  return `https://docs.google.com/spreadsheets/d/${encodeURIComponent(externalId)}/htmlembed?widget=true`;
}

/**
 * Bangun URL Full Editor in-app untuk Google Sheets (/edit?embedded=true).
 */
export function buildGoogleEditUrl(kind: DocKind, externalId: string): string | undefined {
  if (kind !== "SPREADSHEET") return undefined;
  return `https://docs.google.com/spreadsheets/d/${encodeURIComponent(externalId)}/edit?embedded=true`;
}

/**
 * Klasifikasikan MIME type Google Drive menjadi kategori tampilan.
 */
export function classifyDriveMime(mimeType: string): DriveFileItem["category"] {
  const mime = mimeType.toLowerCase();
  if (mime === "application/vnd.google-apps.folder") return "folder";
  if (mime.includes("spreadsheet") || mime.includes("excel") || mime === "text/csv") return "sheet";
  if (mime.includes("presentation") || mime.includes("powerpoint")) return "presentation";
  if (mime.includes("document") || mime.includes("word") || mime.startsWith("text/")) return "document";
  if (mime === "application/pdf") return "pdf";
  if (mime.startsWith("image/")) return "image";
  return "file";
}

/**
 * Ubah ukuran byte menjadi label yang mudah dibaca.
 */
export function formatFileSize(bytes?: number | string | null): string {
  const numeric = typeof bytes === "string" ? Number(bytes) : bytes;
  if (!numeric || !Number.isFinite(numeric) || numeric <= 0) return "—";
  const units = ["B", "KB", "MB", "GB"];
  const index = Math.min(Math.floor(Math.log(numeric) / Math.log(1024)), units.length - 1);
  const value = numeric / 1024 ** index;
  return `${index === 0 ? Math.round(value) : value.toFixed(1)} ${units[index]}`;
}
