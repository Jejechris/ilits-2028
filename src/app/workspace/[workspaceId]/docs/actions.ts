"use server";

import { revalidatePath } from "next/cache";
import { can } from "@/modules/access/policy";
import { requireWorkspace } from "@/modules/access/server";
import { parseGoogleResourceUrl } from "@/modules/docs/google-url";
import type { DocKind } from "@/modules/docs/types";

export interface DocActionState {
  status: "idle" | "success" | "error";
  message: string;
}

export async function saveDocResourceAction(
  workspaceId: string,
  _prev: DocActionState,
  formData: FormData,
): Promise<DocActionState> {
  const { supabase, membership } = await requireWorkspace(workspaceId);
  if (!can(membership, workspaceId, "docs.manage")) {
    return { status: "error", message: "Hanya Kadiv atau Wakadiv yang dapat mengelola tautan dokumen." };
  }

  const title = String(formData.get("title") ?? "").trim();
  const kind = String(formData.get("kind") ?? "") as DocKind;
  const rawUrl = String(formData.get("url") ?? "").trim();
  const subEventId = String(formData.get("sub_event_id") ?? "").trim() || null;
  const sheetRange = String(formData.get("sheet_range") ?? "").trim() || null;
  const note = String(formData.get("note") ?? "").trim() || null;

  if (!title) {
    return { status: "error", message: "Judul dokumen wajib diisi." };
  }
  if (kind !== "DRIVE_FOLDER" && kind !== "SPREADSHEET" && kind !== "CANVA") {
    return { status: "error", message: "Pilih jenis sumber Google Drive, Google Sheets, atau Canva." };
  }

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
    return { status: "error", message: error.message || "Tautan dokumen belum dapat disimpan." };
  }

  revalidatePath(`/workspace/${workspaceId}/docs`);
  return { status: "success", message: `Tautan "${title}" berhasil disimpan.` };
}

export async function archiveDocResourceAction(
  workspaceId: string,
  resourceId: string,
): Promise<DocActionState> {
  const { supabase, membership } = await requireWorkspace(workspaceId);
  if (!can(membership, workspaceId, "docs.manage")) {
    return { status: "error", message: "Hanya Kadiv atau Wakadiv yang dapat mengarsipkan tautan." };
  }

  const { error } = await supabase.rpc("docs_save", {
    p_workspace: workspaceId,
    p_input: { action: "ARCHIVE", id: resourceId },
  });

  if (error) {
    return { status: "error", message: error.message || "Tautan belum dapat diarsipkan." };
  }

  revalidatePath(`/workspace/${workspaceId}/docs`);
  return { status: "success", message: "Tautan dokumen telah diarsipkan." };
}
