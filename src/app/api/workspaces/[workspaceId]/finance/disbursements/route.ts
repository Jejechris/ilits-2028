import { NextResponse } from "next/server";
import { can } from "@/modules/access/policy";
import { resolveApiWorkspace } from "@/modules/access/server";
import {
  disbursementMethods,
  disbursementStatuses,
  evaluateSpjChecklist,
  isValidFinanceDocUrl,
  normalizeSpjChecklist,
  purchaseCategories,
  purchaseChannels,
  type DisbursementMethod,
  type DisbursementStatus,
  type PurchaseCategory,
  type PurchaseChannel,
} from "@/modules/finance/types";

const UUID_PATTERN = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const ISO_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const THOUSANDS_AMOUNT_RE = /^\d{1,3}(\.\d{3})+(,\d{1,2})?$/;
const PLAIN_AMOUNT_RE = /^\d+([.,]\d{1,2})?$/;
const NO_STORE_HEADERS = { "Cache-Control": "private, no-store" };

function jsonResponse(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: NO_STORE_HEADERS });
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function normalizeDecimal(raw: unknown, allowZero: boolean): string | null {
  if (raw === undefined || raw === null || raw === "") {
    return allowZero ? "0" : null;
  }
  const text = typeof raw === "number" ? String(raw) : typeof raw === "string" ? raw.trim() : "";
  if (!text) return allowZero ? "0" : null;
  const normalized = THOUSANDS_AMOUNT_RE.test(text)
    ? text.replaceAll(".", "").replace(",", ".")
    : PLAIN_AMOUNT_RE.test(text)
      ? text.replace(",", ".")
      : null;
  if (!normalized) return null;
  if (!allowZero && !/[1-9]/.test(normalized)) return null;
  return normalized;
}

function isValidIsoDate(raw: string): boolean {
  if (!ISO_DATE_PATTERN.test(raw)) return false;
  const parsed = new Date(`${raw}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(raw);
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ workspaceId: string }> },
) {
  const { workspaceId } = await context.params;
  const resolved = await resolveApiWorkspace(workspaceId);
  if (!resolved.ok) {
    return jsonResponse({ error: resolved.error }, resolved.status);
  }

  if (!can(resolved.membership, workspaceId, "finance.detail")) {
    return jsonResponse(
      { error: "Akses pengajuan dana dan SPJ hanya tersedia untuk Kasubdiv/Wakasubdiv ke atas." },
      403,
    );
  }

  const { data, error } = await resolved.supabase.rpc("finance_disbursement_list", {
    p_workspace: workspaceId,
  });

  if (error) {
    const status = error.code === "42501" ? 403 : 500;
    const message = error.code === "42501"
      ? (error.message || "Akses ditolak.")
      : "Daftar pengajuan dana dan SPJ belum dapat dimuat.";
    return jsonResponse({ error: message }, status);
  }

  return jsonResponse({ data });
}

export async function POST(
  request: Request,
  context: { params: Promise<{ workspaceId: string }> },
) {
  const { workspaceId } = await context.params;
  const resolved = await resolveApiWorkspace(workspaceId);
  if (!resolved.ok) {
    return jsonResponse({ error: resolved.error }, resolved.status);
  }

  if (!can(resolved.membership, workspaceId, "finance.submit")) {
    return jsonResponse(
      { error: "Pengelolaan pengajuan dana dan SPJ hanya tersedia untuk Kasubdiv/Wakasubdiv ke atas." },
      403,
    );
  }

  const body = await request.json().catch(() => null);
  if (!isPlainObject(body)) {
    return jsonResponse({ error: "Format data pengajuan dana tidak valid." }, 400);
  }

  const action = typeof body.action === "string" ? body.action.trim().toUpperCase() : "SAVE";
  if (action !== "SAVE" && action !== "DELETE") {
    return jsonResponse({ error: "Aksi pengajuan dana tidak valid." }, 400);
  }

  const isAdmin = can(resolved.membership, workspaceId, "finance.configure");

  if (action === "DELETE") {
    if (!isAdmin) {
      return jsonResponse(
        { error: "Hanya PO, BPH, Kadiv, atau Wakadiv yang dapat menghapus pengajuan dana." },
        403,
      );
    }
    if (typeof body.id !== "string" || !UUID_PATTERN.test(body.id.trim())) {
      return jsonResponse({ error: "ID pengajuan dana tidak valid." }, 400);
    }
    const { data: deletedId, error } = await resolved.supabase.rpc("finance_disbursement_save", {
      p_workspace: workspaceId,
      p_input: { action: "DELETE", id: body.id.trim() },
    });
    if (error) {
      const status = error.code === "42501" ? 403 : 400;
      return jsonResponse({ error: error.message || "Gagal menghapus pengajuan dana." }, status);
    }
    return jsonResponse({ id: deletedId });
  }

  let id: string | null = null;
  if (body.id !== undefined && body.id !== null && body.id !== "") {
    if (typeof body.id !== "string" || !UUID_PATTERN.test(body.id.trim())) {
      return jsonResponse({ error: "ID pengajuan dana tidak valid." }, 400);
    }
    id = body.id.trim();
  }

  let budgetId: string | null = null;
  if (body.budgetId !== undefined && body.budgetId !== null && body.budgetId !== "") {
    if (typeof body.budgetId !== "string" || !UUID_PATTERN.test(body.budgetId.trim())) {
      return jsonResponse({ error: "Anggaran RAB tidak valid." }, 400);
    }
    budgetId = body.budgetId.trim();
  }

  const subEventLabel = typeof body.subEventLabel === "string" ? body.subEventLabel.trim() : "";
  if (subEventLabel.length < 1 || subEventLabel.length > 120) {
    return jsonResponse({ error: "Label sub-event atau divisi harus antara 1 dan 120 karakter." }, 400);
  }

  const itemName = typeof body.itemName === "string" ? body.itemName.trim() : "";
  if (itemName.length < 2 || itemName.length > 160) {
    return jsonResponse({ error: "Nama item pengajuan harus antara 2 dan 160 karakter." }, 400);
  }

  const purchaseCategory = typeof body.purchaseCategory === "string"
    ? body.purchaseCategory.trim().toUpperCase()
    : "INTERNAL_OPERATIONAL";
  if (!purchaseCategories.includes(purchaseCategory as PurchaseCategory)) {
    return jsonResponse({ error: "Kategori pembelian/pajak tidak valid." }, 400);
  }

  const purchaseChannel = typeof body.purchaseChannel === "string"
    ? body.purchaseChannel.trim().toUpperCase()
    : "OFFLINE";
  if (!purchaseChannels.includes(purchaseChannel as PurchaseChannel)) {
    return jsonResponse({ error: "Kanal pembelian harus OFFLINE atau ONLINE." }, 400);
  }
  const spjChecklist = normalizeSpjChecklist(body.spjChecklist);

  const disbursementMethod = typeof body.disbursementMethod === "string"
    ? body.disbursementMethod.trim().toUpperCase()
    : "PENGAJUAN_DANA";
  if (!disbursementMethods.includes(disbursementMethod as DisbursementMethod)) {
    return jsonResponse({ error: "Metode pencairan dana tidak valid." }, 400);
  }

  const status = typeof body.status === "string" ? body.status.trim().toUpperCase() : "SUBMITTED";
  if (!disbursementStatuses.includes(status as DisbursementStatus)) {
    return jsonResponse({ error: "Status pengajuan dana tidak valid." }, 400);
  }

  const documentsVerified = body.documentsVerified === true;
  if (!isAdmin && (["VERIFIED", "DISBURSED", "SETTLED", "REJECTED"].includes(status) || documentsVerified)) {
    return jsonResponse(
      { error: "Hanya PO, BPH, Kadiv, atau Wakadiv yang dapat memverifikasi atau mencairkan dana." },
      403,
    );
  }

  if (status === "VERIFIED" || status === "SETTLED") {
    const spjEval = evaluateSpjChecklist(purchaseChannel as PurchaseChannel, spjChecklist);
    if (!spjEval.complete) {
      return jsonResponse(
        {
          error: `Status ${status} ditolak karena checklist berkas SPJ (${purchaseChannel}) belum lengkap (${spjEval.completedCount}/${spjEval.requiredCount}). Syarat yang masih kurang: ${spjEval.missingLabels.join("; ")}.`,
        },
        400,
      );
    }
  }

  const plannedRabAmount = normalizeDecimal(body.plannedRabAmount, true);
  const requestedAmount = normalizeDecimal(body.requestedAmount, false);
  const realizedAmount = normalizeDecimal(body.realizedAmount, true);
  if (plannedRabAmount === null || requestedAmount === null || realizedAmount === null) {
    return jsonResponse(
      { error: "Masukkan nominal pengajuan di atas Rp 0, serta RAB & realisasi yang valid (maksimal 2 desimal)." },
      400,
    );
  }

  let neededOnDate: string | null = null;
  if (typeof body.neededOnDate === "string" && body.neededOnDate.trim()) {
    const trimmed = body.neededOnDate.trim();
    if (!isValidIsoDate(trimmed)) {
      return jsonResponse({ error: "Format tanggal butuh dana harus YYYY-MM-DD." }, 400);
    }
    neededOnDate = trimmed;
  }

  let spjDueDate: string | null = null;
  if (typeof body.spjDueDate === "string" && body.spjDueDate.trim()) {
    const trimmed = body.spjDueDate.trim();
    if (!isValidIsoDate(trimmed)) {
      return jsonResponse({ error: "Format tenggat SPJ harus YYYY-MM-DD." }, 400);
    }
    spjDueDate = trimmed;
  }

  const mouDriveUrl = typeof body.mouDriveUrl === "string" ? body.mouDriveUrl.trim() : "";
  if (mouDriveUrl && !isValidFinanceDocUrl(mouDriveUrl)) {
    return jsonResponse(
      { error: "Tautan MoU/penawaran harus menggunakan domain drive.google.com, docs.google.com, atau canva.com." },
      400,
    );
  }

  const spjFolderDriveUrl = typeof body.spjFolderDriveUrl === "string" ? body.spjFolderDriveUrl.trim() : "";
  if (spjFolderDriveUrl && !isValidFinanceDocUrl(spjFolderDriveUrl)) {
    return jsonResponse(
      { error: "Tautan folder SPJ harus menggunakan domain drive.google.com, docs.google.com, atau canva.com." },
      400,
    );
  }

  const submissionCode = typeof body.submissionCode === "string" ? body.submissionCode.trim().toUpperCase() : "";
  if (submissionCode && (submissionCode.length < 3 || submissionCode.length > 48)) {
    return jsonResponse({ error: "Kode pengajuan harus antara 3 dan 48 karakter." }, 400);
  }

  const notes = typeof body.notes === "string" ? body.notes.trim() : "";
  if (notes.length > 1000) {
    return jsonResponse({ error: "Catatan pengajuan dana maksimal 1000 karakter." }, 400);
  }

  const { data: savedId, error } = await resolved.supabase.rpc("finance_disbursement_save", {
    p_workspace: workspaceId,
    p_input: {
      action: "SAVE",
      id,
      budget_id: budgetId,
      sub_event_label: subEventLabel,
      item_name: itemName,
      purchase_category: purchaseCategory,
      purchase_channel: purchaseChannel,
      spj_checklist: spjChecklist,
      disbursement_method: disbursementMethod,
      planned_rab_amount: plannedRabAmount,
      requested_amount: requestedAmount,
      realized_amount: realizedAmount,
      needed_on_date: neededOnDate,
      spj_due_date: spjDueDate,
      mou_drive_url: mouDriveUrl || null,
      spj_folder_drive_url: spjFolderDriveUrl || null,
      documents_verified: documentsVerified,
      status,
      submission_code: submissionCode || null,
      notes: notes || null,
    },
  });

  if (error || !savedId) {
    const statusCode = error?.code === "42501" ? 403 : error?.code === "23505" ? 409 : 400;
    const message = error?.code === "23505"
      ? "Kode pengajuan dana tersebut sudah digunakan."
      : (error?.code === "42501" || error?.code === "P0001") && error.message
        ? error.message
        : "Data pengajuan dana belum dapat disimpan.";
    return jsonResponse({ error: message }, statusCode);
  }

  return jsonResponse({ id: savedId }, id ? 200 : 201);
}
