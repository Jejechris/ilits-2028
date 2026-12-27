import { NextResponse } from "next/server";
import { can, type OrganizationPosition } from "@/modules/access/policy";
import { resolveApiWorkspace } from "@/modules/access/server";

const UUID_PATTERN = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const VALID_POSITIONS: readonly OrganizationPosition[] = [
  "PO",
  "BPH",
  "KADIV",
  "WAKADIV",
  "KASUBDIV",
  "WAKASUBDIV",
  "STAFF_AHLI",
  "STAFF",
];
const NO_STORE_HEADERS = { "Cache-Control": "private, no-store" };

function jsonResponse(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: NO_STORE_HEADERS });
}

function isValidOptionalUuid(value: unknown): boolean {
  if (value === undefined || value === null || value === "") return true;
  return typeof value === "string" && UUID_PATTERN.test(value);
}

async function authorizeAdmin(workspaceId: string) {
  const resolved = await resolveApiWorkspace(workspaceId);
  if (!resolved.ok) {
    return { error: jsonResponse({ error: resolved.error }, resolved.status) };
  }
  if (!can(resolved.membership, workspaceId, "workspace.manage")) {
    return {
      error: jsonResponse(
        { error: "Hanya PO, BPH, Kadiv, atau Wakadiv yang dapat mengelola daftar pra-persetujuan panitia." },
        403,
      ),
    };
  }
  return { supabase: resolved.supabase };
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ workspaceId: string }> },
) {
  const { workspaceId } = await context.params;
  const auth = await authorizeAdmin(workspaceId);
  if ("error" in auth) return auth.error;

  const { data, error } = await auth.supabase.rpc("workspace_invites_list", { p_workspace: workspaceId });
  if (error) {
    return NextResponse.json({ error: "Daftar undangan belum dapat dimuat." }, { status: 500, headers: NO_STORE_HEADERS });
  }
  return NextResponse.json({ invites: data ?? [] }, { headers: NO_STORE_HEADERS });
}

export async function POST(
  request: Request,
  context: { params: Promise<{ workspaceId: string }> },
) {
  const { workspaceId } = await context.params;
  const auth = await authorizeAdmin(workspaceId);
  if ("error" in auth) return auth.error;

  const body = (await request.json().catch(() => null)) as {
    rows?: Array<{
      email?: unknown;
      full_name?: unknown;
      position?: unknown;
      sub_event_id?: unknown;
    }>;
  } | null;

  if (!body || !Array.isArray(body.rows) || body.rows.length === 0) {
    return jsonResponse({ error: "Minimal 1 baris roster valid diperlukan." }, 400);
  }
  if (body.rows.length > 350) {
    return jsonResponse({ error: "Maksimal 350 baris per sekali unggah." }, 400);
  }

  const sanitizedRows: Array<{
    email: string;
    full_name: string | null;
    position: OrganizationPosition;
    sub_event_id: string | null;
  }> = [];

  for (const row of body.rows) {
    if (!row || typeof row !== "object" || Array.isArray(row)) {
      return jsonResponse({ error: "Format baris roster tidak valid." }, 400);
    }
    if (row.email !== undefined && typeof row.email !== "string") {
      return jsonResponse({ error: "Format email pada roster tidak valid." }, 400);
    }
    if (
      typeof row.position !== "string" ||
      !VALID_POSITIONS.includes(row.position as OrganizationPosition)
    ) {
      return jsonResponse({ error: "Jabatan pada roster tidak valid." }, 400);
    }
    if (!isValidOptionalUuid(row.sub_event_id)) {
      return jsonResponse({ error: "ID sub-event pada roster tidak valid." }, 400);
    }
    if (row.full_name !== undefined && row.full_name !== null && typeof row.full_name !== "string") {
      return jsonResponse({ error: "Nama lengkap pada roster tidak valid." }, 400);
    }
    const trimmedName = typeof row.full_name === "string" ? row.full_name.trim() : "";
    if (trimmedName.length > 120) {
      return jsonResponse({ error: "Nama lengkap pada roster maksimal 120 karakter." }, 400);
    }

    sanitizedRows.push({
      email: typeof row.email === "string" ? row.email : "",
      full_name: trimmedName || null,
      position: row.position as OrganizationPosition,
      sub_event_id: typeof row.sub_event_id === "string" && row.sub_event_id ? row.sub_event_id : null,
    });
  }

  const { data, error } = await auth.supabase.rpc("workspace_invites_bulk_save", {
    p_workspace: workspaceId,
    p_rows: sanitizedRows,
  });

  if (error) {
    const status = error.code === "42501" ? 403 : 400;
    const safeMessage =
      (error.code === "P0001" || error.code === "42501") && error.message
        ? error.message
        : "Gagal menyimpan roster panitia.";
    return NextResponse.json({ error: safeMessage }, { status, headers: NO_STORE_HEADERS });
  }
  return NextResponse.json({ summary: data }, { headers: NO_STORE_HEADERS });
}

export async function DELETE(
  request: Request,
  context: { params: Promise<{ workspaceId: string }> },
) {
  const { workspaceId } = await context.params;
  const auth = await authorizeAdmin(workspaceId);
  if ("error" in auth) return auth.error;

  const inviteId = new URL(request.url).searchParams.get("id") ?? "";
  if (!UUID_PATTERN.test(inviteId)) {
    return NextResponse.json({ error: "ID undangan tidak valid." }, { status: 400, headers: NO_STORE_HEADERS });
  }

  const { error } = await auth.supabase.rpc("workspace_invite_revoke", {
    p_workspace: workspaceId,
    p_invite: inviteId,
  });
  if (error) {
    const status = error.code === "42501" ? 403 : 400;
    const safeMessage =
      (error.code === "P0001" || error.code === "42501") && error.message
        ? error.message
        : "Gagal mencabut undangan.";
    return NextResponse.json({ error: safeMessage }, { status, headers: NO_STORE_HEADERS });
  }
  return NextResponse.json({ revoked: inviteId }, { headers: NO_STORE_HEADERS });
}
