import { buildGoogleEmbedUrl, classifyDriveMime, formatFileSize } from "./google-url";
import type { DocPreviewResponse, DocResource, DriveFileItem, SheetPreviewData } from "./types";

const CACHE_TTL_MS = 90_000;
const REQUEST_TIMEOUT_MS = 8_000;

interface CacheEntry<T> {
  expiresAt: number;
  value: T;
}

const previewCache = new Map<string, CacheEntry<DocPreviewResponse>>();

function getGoogleApiKey(): string | null {
  const key = process.env.GOOGLE_API_KEY?.trim();
  return key ? key : null;
}

async function fetchJsonWithTimeout(url: string): Promise<Response> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    return await fetch(url, {
      signal: controller.signal,
      headers: { Accept: "application/json" },
      cache: "no-store",
    });
  } finally {
    clearTimeout(timeout);
  }
}

async function loadDriveFolder(folderId: string, apiKey: string): Promise<DriveFileItem[]> {
  const query = encodeURIComponent(`'${folderId}' in parents and trashed = false`);
  const fields = encodeURIComponent("files(id,name,mimeType,size,modifiedTime,webViewLink)");
  const endpoint = `https://www.googleapis.com/drive/v3/files?q=${query}&fields=${fields}&pageSize=50&orderBy=folder,name&key=${encodeURIComponent(apiKey)}`;

  const res = await fetchJsonWithTimeout(endpoint);
  if (!res.ok) {
    throw new Error(`Google Drive API mengembalikan status ${res.status}.`);
  }

  const data = (await res.json()) as {
    files?: Array<{
      id: string;
      name: string;
      mimeType: string;
      size?: string;
      modifiedTime?: string;
      webViewLink?: string;
    }>;
  };

  return (data.files ?? []).map((file) => ({
    id: file.id,
    name: file.name,
    mimeType: file.mimeType,
    category: classifyDriveMime(file.mimeType),
    sizeLabel: formatFileSize(file.size),
    modifiedTime: file.modifiedTime ?? null,
    webViewLink: file.webViewLink ?? `https://drive.google.com/file/d/${encodeURIComponent(file.id)}/view`,
  }));
}

async function loadSpreadsheet(spreadsheetId: string, rawRange: string | null, apiKey: string): Promise<SheetPreviewData> {
  const range = rawRange?.trim() || "A1:Z50";
  const metaUrl = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}?fields=properties.title&key=${encodeURIComponent(apiKey)}`;
  const valuesUrl = `https://sheets.googleapis.com/v4/spreadsheets/${encodeURIComponent(spreadsheetId)}/values/${encodeURIComponent(range)}?key=${encodeURIComponent(apiKey)}`;

  const [metaRes, valuesRes] = await Promise.all([
    fetchJsonWithTimeout(metaUrl),
    fetchJsonWithTimeout(valuesUrl),
  ]);

  if (!valuesRes.ok) {
    throw new Error(`Google Sheets API mengembalikan status ${valuesRes.status}.`);
  }

  const meta = metaRes.ok
    ? ((await metaRes.json()) as { properties?: { title?: string } })
    : { properties: { title: undefined } };
  const payload = (await valuesRes.json()) as { range?: string; values?: string[][] };
  const allRows = payload.values ?? [];
  const headers = allRows[0] ?? [];
  const maxRows = 40;
  const dataRows = allRows.slice(1, maxRows + 1);

  return {
    spreadsheetTitle: meta.properties?.title || "Spreadsheet",
    range: payload.range || range,
    headers,
    rows: dataRows,
    truncated: allRows.length - 1 > maxRows,
  };
}

/**
 * Ambil pratinjau read-only dari Google Drive atau Google Sheets dengan cache singkat.
 * Jika GOOGLE_API_KEY belum dipasang, tetap mengembalikan tautan embed Google langsung.
 */
export async function fetchDocPreview(resource: DocResource): Promise<DocPreviewResponse> {
  const embedUrl = buildGoogleEmbedUrl(resource.kind, resource.external_id);
  const baseResource = {
    id: resource.id,
    title: resource.title,
    kind: resource.kind,
    url: resource.url,
    externalId: resource.external_id,
    sheetRange: resource.sheet_range,
  };

  if (resource.kind === "CANVA") {
    return {
      resource: baseResource,
      configured: true,
      cached: false,
      source: "link_only",
      message: "Tampilan embed Canva read-only (sumber asli tetap di Canva).",
      embedUrl,
    };
  }

  const apiKey = getGoogleApiKey();
  if (!apiKey) {
    return {
      resource: baseResource,
      configured: false,
      cached: false,
      source: "link_only",
      message: "GOOGLE_API_KEY belum dipasang. Pratinjau embed langsung tetap tersedia tanpa menyalin file.",
      embedUrl,
    };
  }

  const cacheKey = `${resource.id}:${resource.kind}:${resource.external_id}:${resource.sheet_range ?? ""}`;
  const cached = previewCache.get(cacheKey);
  if (cached && cached.expiresAt > Date.now()) {
    return { ...cached.value, cached: true };
  }

  try {
    const response: DocPreviewResponse =
      resource.kind === "DRIVE_FOLDER"
        ? {
            resource: baseResource,
            configured: true,
            cached: false,
            source: "google_api",
            files: await loadDriveFolder(resource.external_id, apiKey),
            embedUrl,
          }
        : {
            resource: baseResource,
            configured: true,
            cached: false,
            source: "google_api",
            sheet: await loadSpreadsheet(resource.external_id, resource.sheet_range, apiKey),
            embedUrl,
          };

    previewCache.set(cacheKey, { expiresAt: Date.now() + CACHE_TTL_MS, value: response });
    return response;
  } catch (error) {
    const detail = error instanceof Error ? error.message : "Gagal menghubungi Google API.";
    return {
      resource: baseResource,
      configured: true,
      cached: false,
      source: "link_only",
      message: `${detail} Menampilkan tautan embed cadangan.`,
      embedUrl,
    };
  }
}
