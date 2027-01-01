import { NextResponse } from "next/server";
import { resolveApiSession } from "@/modules/access/server";
import { sendWhatsappNotification } from "@/modules/feed/fanout";
import type { FeedFanoutResult } from "@/modules/feed/types";
import {
  formatRequestWaNotification,
  isValidReferenceUrl,
  letterStages,
  letterTemplateTypes,
  type LetterStage,
  type LetterTemplateType,
  type RequestAction,
} from "@/modules/requests/types";

const UUID_PATTERN = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const VALID_ACTIONS: readonly RequestAction[] = [
  "APPROVE",
  "REJECT",
  "START",
  "REQUEST_REVISION",
  "RESUBMIT",
  "COMPLETE",
  "CANCEL",
  "COMMENT",
  "UPDATE_LETTER",
];
const WA_EVENT_LABELS: Partial<Record<RequestAction, string>> = {
  APPROVE: "Disetujui Divisi",
  REJECT: "Ditolak Divisi",
  REQUEST_REVISION: "Diminta Revisi SOP",
  RESUBMIT: "Hasil Revisi Dikirim",
  COMPLETE: "Request Selesai",
};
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
  if (action === "REQUEST_REVISION" && !note) {
    return jsonResponse({ error: "Detail poin revisi wajib diisi agar tim tujuan tidak bingung." }, 400);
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

  let meta: Record<string, unknown> | null = null;
  if (body.meta !== undefined && body.meta !== null) {
    if (!isPlainObject(body.meta)) {
      return jsonResponse({ error: "Format metadata surat tidak valid." }, 400);
    }
    meta = {};
    if ("letterNumber" in body.meta) {
      const val = body.meta.letterNumber;
      if (val !== null && val !== "" && typeof val !== "string") {
        return jsonResponse({ error: "Format nomor surat tidak valid." }, 400);
      }
      const trimmed = typeof val === "string" ? val.trim() : "";
      if (trimmed.length > 120) {
        return jsonResponse({ error: "Nomor surat maksimal 120 karakter." }, 400);
      }
      meta.letter_number = trimmed || null;
    }
    if ("recipientName" in body.meta) {
      const val = body.meta.recipientName;
      if (val !== null && val !== "" && typeof val !== "string") {
        return jsonResponse({ error: "Format nama penerima surat tidak valid." }, 400);
      }
      const trimmed = typeof val === "string" ? val.trim() : "";
      if (trimmed.length > 160) {
        return jsonResponse({ error: "Nama penerima surat maksimal 160 karakter." }, 400);
      }
      meta.recipient_name = trimmed || null;
    }
    if ("letterStage" in body.meta) {
      const val = body.meta.letterStage;
      if (val !== null && val !== "") {
        if (typeof val !== "string" || !letterStages.includes(val.trim().toUpperCase() as LetterStage)) {
          return jsonResponse({ error: "Tahap persuratan tidak valid." }, 400);
        }
        meta.letter_stage = val.trim().toUpperCase();
      } else {
        meta.letter_stage = null;
      }
    }
    if ("draftDocUrl" in body.meta) {
      const val = body.meta.draftDocUrl;
      if (val !== null && val !== "" && typeof val !== "string") {
        return jsonResponse({ error: "Format tautan draf surat tidak valid." }, 400);
      }
      const trimmed = typeof val === "string" ? val.trim() : "";
      if (trimmed && (!isValidReferenceUrl(trimmed) || /[\s<>|"']/.test(trimmed))) {
        return jsonResponse(
          { error: "Tautan draf surat harus menggunakan domain drive.google.com, docs.google.com, atau canva.com." },
          400,
        );
      }
      meta.draft_doc_url = trimmed || null;
    }
    if ("signedDocUrl" in body.meta) {
      const val = body.meta.signedDocUrl;
      if (val !== null && val !== "" && typeof val !== "string") {
        return jsonResponse({ error: "Format tautan surat ACC/TTD tidak valid." }, 400);
      }
      const trimmed = typeof val === "string" ? val.trim() : "";
      if (trimmed && (!isValidReferenceUrl(trimmed) || /[\s<>|"']/.test(trimmed))) {
        return jsonResponse(
          { error: "Tautan surat ACC/TTD harus menggunakan domain drive.google.com, docs.google.com, atau canva.com." },
          400,
        );
      }
      meta.signed_doc_url = trimmed || null;
    }
    if ("letterTemplateType" in body.meta) {
      const val = body.meta.letterTemplateType;
      if (val !== null && val !== "") {
        if (typeof val !== "string" || !letterTemplateTypes.includes(val.trim().toUpperCase() as LetterTemplateType)) {
          return jsonResponse({ error: "Jenis template surat resmi tidak valid." }, 400);
        }
        meta.letter_template_type = val.trim().toUpperCase();
      } else {
        meta.letter_template_type = null;
      }
    }
    if ("signoffMatrix" in body.meta) {
      const val = body.meta.signoffMatrix;
      if (val !== null) {
        if (!isPlainObject(val)) {
          return jsonResponse({ error: "Format matriks 4 tanda tangan BEM ITS tidak valid." }, 400);
        }
        meta.signoff_matrix = {
          ketupel_signed: val.ketupel_signed === true,
          menlu_signed: val.menlu_signed === true,
          menko_signed: val.menko_signed === true,
          presbem_signed: val.presbem_signed === true,
        };
      }
    }
  }

  if (action === "UPDATE_LETTER" && (!meta || Object.keys(meta).length === 0)) {
    return jsonResponse({ error: "Isi pembaruan berkas surat/SPK wajib diisi." }, 400);
  }

  const { data: status, error } = await resolved.supabase.rpc("service_request_transition", {
    p_request_id: requestId,
    p_action: action,
    p_note: note,
    p_deliverable_url: deliverableUrl,
    p_meta: meta,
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

  const waEventLabel = WA_EVENT_LABELS[action];
  if (!waEventLabel) {
    return jsonResponse({ status });
  }

  const fonnteConfigured = Boolean(process.env.FONNTE_TOKEN?.trim());
  let waNotification: FeedFanoutResult = {
    channel: "WHATSAPP",
    target: "belum-diatur",
    status: "SKIPPED",
    detail: "FONNTE_TOKEN belum dikonfigurasi.",
  };

  if (fonnteConfigured) {
    try {
      const [ctxResult, profileResult] = await Promise.all([
        resolved.supabase.rpc("service_request_notify_context", { p_request_id: requestId }),
        resolved.supabase.rpc("profile_self"),
      ]);
      const ctx = ctxResult.data;
      if (ctx) {
        const actorName =
          profileResult.data?.full_name?.trim()
          || profileResult.data?.username
          || (resolved.user.email ?? "panitia").split("@")[0];
        const baseAppUrl = (process.env.NEXT_PUBLIC_APP_URL?.trim() || "https://ilits-2028.vercel.app").replace(
          /\/+$/,
          "",
        );
        const message = formatRequestWaNotification({
          eventLabel: waEventLabel,
          ctx,
          actorName,
          note,
          appUrl: `${baseAppUrl}/workspace/requests`,
        });
        waNotification = await sendWhatsappNotification(message, ctx.whatsapp_target ?? undefined);

        const recordRes = await resolved.supabase.rpc("service_request_record_wa", {
          p_request_id: requestId,
          p_status: waNotification.status,
          p_detail: `${waNotification.target}: ${waNotification.detail}`,
        });
        if (recordRes.error) {
          console.error("[requests] gagal mencatat log WA Fonnte pada transisi", {
            requestId,
            action,
            code: recordRes.error.code,
          });
        }
      } else {
        waNotification = {
          channel: "WHATSAPP",
          target: "belum-diatur",
          status: "SKIPPED",
          detail: "Konteks notifikasi request tidak tersedia.",
        };
      }
    } catch (waError) {
      console.error("[requests] error mengirim notifikasi WA Fonnte pada transisi", {
        requestId,
        action,
        message: waError instanceof Error ? waError.message : "unknown",
      });
      waNotification = {
        channel: "WHATSAPP",
        target: "belum-diatur",
        status: "FAILED",
        detail: "Gagal memproses notifikasi WhatsApp.",
      };
    }
  }

  return jsonResponse({ status, waNotification });
}
