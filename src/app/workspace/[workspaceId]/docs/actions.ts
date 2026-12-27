"use server";

import { can } from "@/modules/access/policy";
import { requireWorkspace } from "@/modules/access/server";
import { parseGoogleResourceUrl } from "@/modules/docs/google-url";
import type { DocKind } from "@/modules/docs/types";

export interface DocFormValues {
  title: string;
  kind: DocKind;
  url: string;
  sub_event_id: string;
  sheet_range: string;
  note: string;
}

export interface DocActionState {
  status: "idle" | "success" | "error";
  message: string;
  revision?: number;
  values?: DocFormValues;
}

function maskRpcError(error: { code?: string; message?: string }, fallback: string): string {
  if ((error.code === "P0001" || error.code === "42501") && error.message) {
    return error.message;
  }
  return fallback;
}

export async function saveDocResourceAction(
  workspaceId: string,
  prev: DocActionState,
  formData: FormData,
): Promise<DocActionState> {
  const title = String(formData.get("title") ?? "").trim();
  const rawKind = String(formData.get("kind") ?? "");
  const normalizedKind: DocKind =
    rawKind === "DRIVE_FOLDER" || rawKind === "SPREADSHEET" || rawKind === "CANVA"
      ? rawKind
      : "DRIVE_FOLDER";
  const rawUrl = String(formData.get("url") ?? "").trim();
  const subEventIdRaw = String(formData.get("sub_event_id") ?? "").trim();
  const sheetRangeRaw = String(formData.get("sheet_range") ?? "").trim();
  const noteRaw = String(formData.get("note") ?? "").trim();

  const values: DocFormValues = {
    title,
    kind: normalizedKind,
    url: rawUrl,
    sub_event_id: subEventIdRaw,
    sheet_range: sheetRangeRaw,
    note: noteRaw,
  };

  const { supabase, membership } = await requireWorkspace(workspaceId);
  if (!can(membership, workspaceId, "docs.manage")) {
    return {
      status: "error",
      message: "Hanya PO, BPH, Kadiv, atau Wakadiv yang dapat mengelola tautan dokumen.",
      revision: prev.revision,
      values,
    };
  }

  if (!title) {
    return { status: "error", message: "Judul dokumen wajib diisi.", revision: prev.revision, values };
  }
  if (rawKind !== "DRIVE_FOLDER" && rawKind !== "SPREADSHEET" && rawKind !== "CANVA") {
    return {
      status: "error",
      message: "Pilih jenis sumber Google Drive, Google Sheets, atau Canva.",
      revision: prev.revision,
      values,
    };
  }

  const kind: DocKind = rawKind;
  const subEventId = subEventIdRaw || null;
  const sheetRange = sheetRangeRaw || null;
  const note = noteRaw || null;

  const parsed = parseGoogleResourceUrl(rawUrl, kind);
  if (!parsed) {
    return {
      status: "error",
      message:
        kind === "DRIVE_FOLDER"
          ? "Masukkan tautan folder drive.google.com yang valid."
          : kind === "CANVA"
            ? "Masukkan tautan desain canva.com/design/... yang valid."
            : "Masukkan tautan spreadsheet docs.google.com yang valid.",
      revision: prev.revision,
      values,
    };
  }

  const { error } = await supabase.rpc("docs_save", {
    p_workspace: workspaceId,
    p_input: {
      action: "SAVE",
      title,
      kind: parsed.kind,
      external_id: parsed.externalId,
      url: parsed.normalizedUrl,
      sub_event_id: subEventId,
      sheet_range: kind === "SPREADSHEET" ? sheetRange : null,
      note,
    },
  });

  if (error) {
    return {
      status: "error",
      message: maskRpcError(error, "Tautan dokumen belum dapat disimpan."),
      revision: prev.revision,
      values,
    };
  }

  return {
    status: "success",
    message: `Tautan "${title}" berhasil disimpan.`,
    revision: (prev.revision ?? 0) + 1,
  };
}

export async function archiveDocResourceAction(
  workspaceId: string,
  resourceId: string,
): Promise<DocActionState> {
  const { supabase, membership } = await requireWorkspace(workspaceId);
  if (!can(membership, workspaceId, "docs.manage")) {
    return { status: "error", message: "Hanya PO, BPH, Kadiv, atau Wakadiv yang dapat mengarsipkan tautan." };
  }

  const { error } = await supabase.rpc("docs_save", {
    p_workspace: workspaceId,
    p_input: { action: "ARCHIVE", id: resourceId },
  });

  if (error) {
    return {
      status: "error",
      message: maskRpcError(error, "Tautan belum dapat diarsipkan."),
    };
  }

  return { status: "success", message: "Tautan dokumen telah diarsipkan." };
}
