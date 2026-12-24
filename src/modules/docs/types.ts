export type DocKind = "DRIVE_FOLDER" | "SPREADSHEET" | "CANVA";

export interface DocResource {
  id: string;
  workspace_id: string;
  sub_event_id: string | null;
  sub_event: string | null;
  kind: DocKind;
  title: string;
  external_id: string;
  url: string;
  sheet_range: string | null;
  note: string | null;
  created_at: string;
}

export interface DriveFileItem {
  id: string;
  name: string;
  mimeType: string;
  category: "folder" | "sheet" | "document" | "presentation" | "pdf" | "image" | "file";
  sizeLabel: string;
  modifiedTime: string | null;
  webViewLink: string;
}

export interface SheetPreviewData {
  spreadsheetTitle: string;
  range: string;
  headers: string[];
  rows: string[][];
  truncated: boolean;
}

export interface DocPreviewResponse {
  resource: {
    id: string;
    title: string;
    kind: DocKind;
    url: string;
    externalId: string;
    sheetRange: string | null;
  };
  configured: boolean;
  cached: boolean;
  source: "google_api" | "link_only";
  message?: string;
  files?: DriveFileItem[];
  sheet?: SheetPreviewData;
  embedUrl: string;
}
