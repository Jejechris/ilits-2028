import { NextResponse } from "next/server";
import { resolveApiSession } from "@/modules/access/server";
import { isValidReferenceUrl, type RequestAction } from "@/modules/requests/types";

const UUID_PATTERN = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const VALID_ACTIONS: readonly RequestAction[] = [
  "APPROVE",
  "REJECT",
  "START",
  "COMPLETE",
  "CANCEL",
  "COMMENT",
];
const NO_STORE_HEADERS = { "Cache-Control": "private, no-store" };

function jsonResponse(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: NO_STORE_HEADERS });
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function PATCH(
  request: Request,
  context: { params: Promise<{ requestId: string }> },
) {
  const { requestId } = await context.params;
  if (!UUID_PATTERN.test(requestId)) {
    return jsonResponse({ error: "ID request tidak valid." }, 400);
  }

  const resolved = await resolveApiSession();
  if (!resolved.ok) {
    return jsonResponse({ error: resolved.error }, resolved.status);
  }

  const body = await request.json().catch(() => null);
  if (!isPlainObject(body)) {
    return jsonResponse({ error: "Format permintaan tidak valid." }, 400);
  }

  if (typeof body.action !== "string") {
    return jsonResponse({ error: "Aksi transisi request wajib diisi." }, 400);
  }
  const normalizedAction = body.action.trim().toUpperCase();
  if (!VALID_ACTIONS.includes(normalizedAction as RequestAction)) {
    return jsonResponse({ error: "Aksi transisi request tidak valid." }, 400);
  }
  const action = normalizedAction as RequestAction;

  let note: string | null = null;
  if (body.note !== undefined && body.note !== null) {
    if (typeof body.note !== "string") {
      return jsonResponse({ error: "Format catatan tidak valid." }, 400);
    }
    const trimmed = body.note.trim();
    if (trimmed.length > 1000) {
      return jsonResponse({ error: "Catatan maksimal 1000 karakter." }, 400);
    }
    note = trimmed || null;
  }

  if (action === "REJECT" && !note) {
    return jsonResponse({ error: "Alasan penolakan wajib diisi." }, 400);
  }
  if (action === "COMMENT" && !note) {
    return jsonResponse({ error: "Isi komentar tidak boleh kosong." }, 400);
  }

  let deliverableUrl: string | null = null;
  if (body.deliverableUrl !== undefined && body.deliverableUrl !== null && body.deliverableUrl !== "") {
    if (typeof body.deliverableUrl !== "string") {
      return jsonResponse({ error: "Format tautan hasil kerja tidak valid." }, 400);
    }
    const trimmed = body.deliverableUrl.trim();
    if (trimmed) {
      if (!isValidReferenceUrl(trimmed) || /[\s<>|"']/.test(trimmed)) {
        return jsonResponse(
          { error: "Tautan hasil kerja harus menggunakan domain drive.google.com, docs.google.com, atau canva.com." },
          400,
        );
      }
      deliverableUrl = trimmed;
    }
  }

  const { data: status, error } = await resolved.supabase.rpc("service_request_transition", {
    p_request_id: requestId,
    p_action: action,
    p_note: note,
    p_deliverable_url: deliverableUrl,
  });

  if (error || !status) {
    if (error?.code === "42501") {
      return jsonResponse({ error: error.message || "Akses ditolak." }, 403);
    }
    if (error?.code === "P0001") {
      return jsonResponse({ error: error.message || "Transisi status request tidak valid." }, 400);
    }
    return jsonResponse({ error: "Status request gagal diperbarui." }, 500);
  }

  return jsonResponse({ status });
}
