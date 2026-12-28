import { NextResponse } from "next/server";
import { resolveApiSession } from "@/modules/access/server";
import {
  isValidIsoDate,
  isValidReferenceUrl,
  requestCategories,
  requestPriorities,
  requestStatuses,
  type RequestCategory,
  type RequestPriority,
  type RequestStatus,
  type ServiceRequestsListResponse,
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

  const { data: id, error } = await resolved.supabase.rpc("service_request_create", {
    p_input: {
      target_workspace_id: targetWorkspaceId,
      source_workspace_id: sourceWorkspaceId,
      category,
      priority,
      title,
      description,
      due_date: dueDate,
      brief_url: briefUrl,
    },
  });

  if (error || !id) {
    if (error?.code === "42501") {
      return jsonResponse({ error: error.message || "Akses ditolak." }, 403);
    }
    if (error?.code === "P0001") {
      return jsonResponse({ error: error.message || "Data request tidak valid." }, 400);
    }
    return jsonResponse({ error: "Request lintas divisi gagal disimpan." }, 500);
  }

  return jsonResponse({ id }, 201);
}
