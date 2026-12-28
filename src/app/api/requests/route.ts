import { NextResponse } from "next/server";
import { resolveApiSession } from "@/modules/access/server";
import { isValidWhatsappTarget, sendWhatsappNotification } from "@/modules/feed/fanout";
import type { FeedFanoutResult } from "@/modules/feed/types";
import {
  formatRequestWaNotification,
  isValidIsoDate,
  isValidReferenceUrl,
  requestCategories,
  requestPriorities,
  requestStatuses,
  type RequestCategory,
  type RequestPriority,
  type RequestStatus,
  type ServiceRequestsListResponse,
  type SopChecklistItem,
} from "@/modules/requests/types";

const UUID_PATTERN = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const VALID_SCOPES = ["all", "mine", "inbox"] as const;
const NO_STORE_HEADERS = { "Cache-Control": "private, no-store" };

const EMPTY_LIST_RESPONSE: ServiceRequestsListResponse = {
  is_executive: false,
  units: [],
  my_workspaces: [],
  counts: {
    mine: 0,
    mine_active: 0,
    inbox: 0,
    inbox_pending: 0,
    all_org: 0,
    sla_alert: 0,
  },
  requests: [],
};

function jsonResponse(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: NO_STORE_HEADERS });
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const rawScope = (searchParams.get("scope") ?? "all").trim().toLowerCase() || "all";
  if (!VALID_SCOPES.includes(rawScope as (typeof VALID_SCOPES)[number])) {
    return jsonResponse({ error: "Scope request tidak valid." }, 400);
  }

  const rawStatus = searchParams.get("status")?.trim().toUpperCase() || null;
  if (rawStatus && !requestStatuses.includes(rawStatus as RequestStatus)) {
    return jsonResponse({ error: "Filter status request tidak valid." }, 400);
  }

  const rawTargetWorkspace = searchParams.get("targetWorkspace")?.trim() || null;
  if (rawTargetWorkspace && !UUID_PATTERN.test(rawTargetWorkspace)) {
    return jsonResponse({ error: "Filter divisi tujuan tidak valid." }, 400);
  }

  const resolved = await resolveApiSession();
  if (!resolved.ok) {
    return jsonResponse({ error: resolved.error }, resolved.status);
  }

  const { data, error } = await resolved.supabase.rpc("service_requests_list", {
    p_scope: rawScope,
    p_status: rawStatus,
    p_target_workspace: rawTargetWorkspace,
  });

  if (error) {
    if (error.code === "42501") {
      return jsonResponse({ error: error.message || "Akses ditolak." }, 403);
    }
    if (error.code === "P0001") {
      return jsonResponse({ error: error.message || "Permintaan tidak valid." }, 400);
    }
    return jsonResponse({ error: "Daftar request lintas divisi belum dapat dimuat." }, 500);
  }

  return jsonResponse(data ?? EMPTY_LIST_RESPONSE);
}

export async function POST(request: Request) {
  const resolved = await resolveApiSession();
  if (!resolved.ok) {
    return jsonResponse({ error: resolved.error }, resolved.status);
  }

  const body = await request.json().catch(() => null);
  if (!isPlainObject(body)) {
    return jsonResponse({ error: "Format permintaan tidak valid." }, 400);
  }

  if (typeof body.targetWorkspaceId !== "string" || !UUID_PATTERN.test(body.targetWorkspaceId.trim())) {
    return jsonResponse({ error: "Pilih Divisi atau Sub-Divisi tujuan yang valid." }, 400);
  }
  const targetWorkspaceId = body.targetWorkspaceId.trim();

  let sourceWorkspaceId: string | null = null;
  if (body.sourceWorkspaceId !== undefined && body.sourceWorkspaceId !== null && body.sourceWorkspaceId !== "") {
    if (typeof body.sourceWorkspaceId !== "string" || !UUID_PATTERN.test(body.sourceWorkspaceId.trim())) {
      return jsonResponse({ error: "Unit asal request tidak valid." }, 400);
    }
    sourceWorkspaceId = body.sourceWorkspaceId.trim();
  }

  let category: RequestCategory = "LAINNYA";
  if (body.category !== undefined && body.category !== null && body.category !== "") {
    if (typeof body.category !== "string") {
      return jsonResponse({ error: "Kategori request tidak valid." }, 400);
    }
    const normalized = body.category.trim().toUpperCase();
    if (!requestCategories.includes(normalized as RequestCategory)) {
      return jsonResponse({ error: "Kategori request tidak valid." }, 400);
    }
    category = normalized as RequestCategory;
  }

  let priority: RequestPriority = "NORMAL";
  if (body.priority !== undefined && body.priority !== null && body.priority !== "") {
    if (typeof body.priority !== "string") {
      return jsonResponse({ error: "Prioritas request tidak valid." }, 400);
    }
    const normalized = body.priority.trim().toUpperCase();
    if (!requestPriorities.includes(normalized as RequestPriority)) {
      return jsonResponse({ error: "Prioritas request tidak valid." }, 400);
    }
    priority = normalized as RequestPriority;
  }

  if (typeof body.title !== "string") {
    return jsonResponse({ error: "Judul request wajib diisi." }, 400);
  }
  const title = body.title.trim();
  if (title.length < 3 || title.length > 140) {
    return jsonResponse({ error: "Judul request harus antara 3 dan 140 karakter." }, 400);
  }

  if (typeof body.description !== "string") {
    return jsonResponse({ error: "Deskripsi kebutuhan wajib diisi." }, 400);
  }
  const description = body.description.trim();
  if (description.length < 5 || description.length > 3000) {
    return jsonResponse({ error: "Deskripsi kebutuhan harus antara 5 dan 3000 karakter." }, 400);
  }

  let dueDate: string | null = null;
  if (body.dueDate !== undefined && body.dueDate !== null && body.dueDate !== "") {
    if (typeof body.dueDate !== "string") {
      return jsonResponse({ error: "Format tenggat waktu harus YYYY-MM-DD." }, 400);
    }
    const trimmed = body.dueDate.trim();
    if (trimmed) {
      if (!isValidIsoDate(trimmed)) {
        return jsonResponse({ error: "Format tenggat waktu harus YYYY-MM-DD yang valid." }, 400);
      }
      dueDate = trimmed;
    }
  }

  let briefUrl: string | null = null;
  if (body.briefUrl !== undefined && body.briefUrl !== null && body.briefUrl !== "") {
    if (typeof body.briefUrl !== "string") {
      return jsonResponse({ error: "Format tautan brief tidak valid." }, 400);
    }
    const trimmed = body.briefUrl.trim();
    if (trimmed) {
      if (!isValidReferenceUrl(trimmed) || /[\s<>|"']/.test(trimmed)) {
        return jsonResponse(
          { error: "Tautan brief/referensi harus menggunakan domain drive.google.com, docs.google.com, atau canva.com." },
          400,
        );
      }
      briefUrl = trimmed;
    }
  }

  let sopChecklist: SopChecklistItem[] = [];
  if (body.sopChecklist !== undefined && body.sopChecklist !== null) {
    if (!Array.isArray(body.sopChecklist) || body.sopChecklist.length > 20) {
      return jsonResponse({ error: "Format checklist SOP tidak valid (maksimal 20 butir)." }, 400);
    }
    const sanitizedChecklist: SopChecklistItem[] = [];
    for (const rawItem of body.sopChecklist) {
      if (!isPlainObject(rawItem)) {
        return jsonResponse({ error: "Setiap butir checklist SOP harus berupa objek valid." }, 400);
      }
      if (typeof rawItem.key !== "string" || typeof rawItem.label !== "string" || typeof rawItem.checked !== "boolean") {
        return jsonResponse({ error: "Setiap butir checklist SOP wajib memiliki key, label, dan status centang." }, 400);
      }
      const key = rawItem.key.trim();
      const label = rawItem.label.trim();
      if (!key || key.length > 64 || !label || label.length > 240) {
        return jsonResponse({ error: "Isi butir checklist SOP tidak valid atau terlalu panjang." }, 400);
      }
      if (rawItem.required !== undefined && typeof rawItem.required !== "boolean") {
        return jsonResponse({ error: "Atribut wajib pada checklist SOP harus bernilai boolean." }, 400);
      }
      let detail: string | undefined;
      if (rawItem.detail !== undefined && rawItem.detail !== null && rawItem.detail !== "") {
        if (typeof rawItem.detail !== "string") {
          return jsonResponse({ error: "Detail butir checklist SOP harus berupa teks." }, 400);
        }
        const trimmedDetail = rawItem.detail.trim();
        if (trimmedDetail.length > 300) {
          return jsonResponse({ error: "Detail butir checklist SOP maksimal 300 karakter." }, 400);
        }
        if (trimmedDetail) detail = trimmedDetail;
      }

      const cleanItem: SopChecklistItem = {
        key,
        label,
        checked: rawItem.checked,
      };
      if (typeof rawItem.required === "boolean") {
        cleanItem.required = rawItem.required;
      }
      if (detail) {
        cleanItem.detail = detail;
      }
      sanitizedChecklist.push(cleanItem);
    }
    sopChecklist = sanitizedChecklist;
  }

  let maxRevisions = 2;
  if (body.maxRevisions !== undefined && body.maxRevisions !== null && body.maxRevisions !== "") {
    if (
      typeof body.maxRevisions !== "number"
      || !Number.isInteger(body.maxRevisions)
      || body.maxRevisions < 1
      || body.maxRevisions > 5
    ) {
      return jsonResponse({ error: "Batas putaran revisi SOP harus angka bulat antara 1 dan 5." }, 400);
    }
    maxRevisions = body.maxRevisions;
  }

  let whatsappTarget: string | null = null;
  if (body.whatsappTarget !== undefined && body.whatsappTarget !== null && body.whatsappTarget !== "") {
    if (typeof body.whatsappTarget !== "string") {
      return jsonResponse({ error: "Format target nomor atau grup WhatsApp tidak valid." }, 400);
    }
    const rawWa = body.whatsappTarget;
    const hasValue = rawWa.trim().length > 0 || /[\r\n,]/.test(rawWa);
    if (hasValue) {
      if (!isValidWhatsappTarget(rawWa)) {
        return jsonResponse({ error: "Target nomor atau ID grup WhatsApp tidak valid." }, 400);
      }
      whatsappTarget = rawWa.trim();
    }
  }

  if (body.notifyWhatsapp !== undefined && typeof body.notifyWhatsapp !== "boolean") {
    return jsonResponse({ error: "Format opsi notifikasi WhatsApp tidak valid." }, 400);
  }
  const notifyWhatsapp = body.notifyWhatsapp !== false;

  const { data: createdId, error } = await resolved.supabase.rpc("service_request_create", {
    p_input: {
      target_workspace_id: targetWorkspaceId,
      source_workspace_id: sourceWorkspaceId,
      category,
      priority,
      title,
      description,
      due_date: dueDate,
      brief_url: briefUrl,
      sop_checklist: sopChecklist,
      max_revisions: maxRevisions,
      whatsapp_target: whatsappTarget,
    },
  });

  if (error || !createdId) {
    if (error?.code === "42501") {
      return jsonResponse({ error: error.message || "Akses ditolak." }, 403);
    }
    if (error?.code === "P0001") {
      return jsonResponse({ error: error.message || "Data request tidak valid." }, 400);
    }
    return jsonResponse({ error: "Request lintas divisi gagal disimpan." }, 500);
  }

  const fonnteConfigured = Boolean(process.env.FONNTE_TOKEN?.trim());
  let waNotification: FeedFanoutResult = {
    channel: "WHATSAPP",
    target: whatsappTarget || "belum-diatur",
    status: "SKIPPED",
    detail: !notifyWhatsapp
      ? "Notifikasi WhatsApp dinonaktifkan untuk request ini."
      : "FONNTE_TOKEN belum dikonfigurasi.",
  };

  if (notifyWhatsapp && (fonnteConfigured || Boolean(whatsappTarget))) {
    try {
      const { data: ctx } = await resolved.supabase.rpc("service_request_notify_context", {
        p_request_id: createdId,
      });

      if (ctx) {
        const baseAppUrl = (process.env.NEXT_PUBLIC_APP_URL?.trim() || "https://ilits-2028.vercel.app").replace(
          /\/+$/,
          "",
        );
        const actorName = ctx.requester_name || (resolved.user.email ?? "panitia").split("@")[0];
        const message = formatRequestWaNotification({
          eventLabel: "Request Baru Masuk",
          ctx,
          actorName,
          appUrl: `${baseAppUrl}/workspace/requests`,
        });

        waNotification = await sendWhatsappNotification(message, ctx.whatsapp_target ?? undefined);

        if (waNotification.status !== "SKIPPED" || fonnteConfigured) {
          const recordRes = await resolved.supabase.rpc("service_request_record_wa", {
            p_request_id: createdId,
            p_status: waNotification.status,
            p_detail: `${waNotification.target}: ${waNotification.detail}`,
          });
          if (recordRes.error) {
            console.error("[requests] gagal mencatat log WA Fonnte saat pembuatan", {
              requestId: createdId,
              code: recordRes.error.code,
            });
          }
        }
      } else {
        waNotification = {
          channel: "WHATSAPP",
          target: whatsappTarget || "belum-diatur",
          status: "SKIPPED",
          detail: "Konteks notifikasi request tidak tersedia.",
        };
      }
    } catch (waError) {
      console.error("[requests] error mengirim notifikasi WA Fonnte saat pembuatan", {
        requestId: createdId,
        message: waError instanceof Error ? waError.message : "unknown",
      });
      waNotification = {
        channel: "WHATSAPP",
        target: whatsappTarget || "belum-diatur",
        status: "FAILED",
        detail: "Gagal memproses notifikasi WhatsApp.",
      };
    }
  }

  return jsonResponse({ id: createdId, waNotification }, 201);
}
