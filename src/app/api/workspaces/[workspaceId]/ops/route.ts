import { NextResponse } from "next/server";
import { can } from "@/modules/access/policy";
import { resolveApiWorkspace } from "@/modules/access/server";
import type { OpsEntity } from "@/modules/ops/types";

const UUID_PATTERN = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const VALID_ENTITIES: OpsEntity[] = ["FORDA", "PERMIT", "SPONSOR", "VENUE", "STAKEHOLDER", "ASSISTANCE"];
const NO_STORE_HEADERS = { "Cache-Control": "private, no-store" };

function jsonResponse(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: NO_STORE_HEADERS });
}

function isValidOptionalUuid(value: unknown): boolean {
  if (value === undefined || value === null || value === "") return true;
  return typeof value === "string" && UUID_PATTERN.test(value);
}

async function authorize(workspaceId: string) {
  const resolved = await resolveApiWorkspace(workspaceId);
  if (!resolved.ok) {
    return { error: jsonResponse({ error: resolved.error }, resolved.status) };
  }
  return { supabase: resolved.supabase, membership: resolved.membership };
}

export async function GET(
  _request: Request,
  context: { params: Promise<{ workspaceId: string }> },
) {
  const { workspaceId } = await context.params;
  const auth = await authorize(workspaceId);
  if ("error" in auth) return auth.error;

  if (!can(auth.membership, workspaceId, "ops.read")) {
    return NextResponse.json({ error: "Modul koordinasi tidak tersedia." }, { status: 403, headers: NO_STORE_HEADERS });
  }

  const { data, error } = await auth.supabase.rpc("ops_overview", { p_workspace: workspaceId });
  if (error) {
    return NextResponse.json({ error: "Data koordinasi belum dapat dimuat." }, { status: 500, headers: NO_STORE_HEADERS });
  }

  return NextResponse.json({ data }, { headers: NO_STORE_HEADERS });
}

export async function POST(
  request: Request,
  context: { params: Promise<{ workspaceId: string }> },
) {
  const { workspaceId } = await context.params;
  const auth = await authorize(workspaceId);
  if ("error" in auth) return auth.error;

  const body = (await request.json().catch(() => null)) as {
    entity?: string;
    input?: Record<string, string | number | boolean | string[] | null>;
  } | null;

  if (
    !body ||
    !body.entity ||
    !VALID_ENTITIES.includes(body.entity as OpsEntity) ||
    !body.input ||
    typeof body.input !== "object" ||
    Array.isArray(body.input)
  ) {
    return NextResponse.json(
      { error: "Format permintaan koordinasi tidak valid." },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  const isDelete = body.input.action === "DELETE";
  const requiredPermission = isDelete ? "ops.delete" : "ops.write";
  if (!can(auth.membership, workspaceId, requiredPermission)) {
    return NextResponse.json(
      {
        error: isDelete
          ? "Hanya PO, BPH, Kadiv, atau Wakadiv yang dapat menghapus catatan koordinasi."
          : "Hanya jabatan Staff Ahli ke atas yang dapat mengubah data koordinasi.",
      },
      { status: 403, headers: NO_STORE_HEADERS },
    );
  }

  if (
    !isValidOptionalUuid(body.input.id) ||
    !isValidOptionalUuid(body.input.sub_event_id) ||
    !isValidOptionalUuid(body.input.transaction_id) ||
    !isValidOptionalUuid(body.input.stakeholder_id) ||
    (isDelete && (typeof body.input.id !== "string" || !UUID_PATTERN.test(body.input.id)))
  ) {
    return NextResponse.json(
      { error: "ID referensi koordinasi tidak valid." },
      { status: 400, headers: NO_STORE_HEADERS },
    );
  }

  const entity = body.entity as OpsEntity;
  let savedId: string | null = null;
  let error: { code?: string; message?: string } | null = null;

  if (entity === "VENUE") {
    const res = await auth.supabase.rpc("ops_venue_save", {
      p_workspace: workspaceId,
      p_input: body.input,
    });
    savedId = res.data;
    error = res.error;
  } else if (entity === "STAKEHOLDER" || entity === "ASSISTANCE") {
    const res = await auth.supabase.rpc("ops_assistance_save", {
      p_workspace: workspaceId,
      p_input: { ...body.input, record_type: entity },
    });
    savedId = res.data;
    error = res.error;
  } else {
    const scalarInput: Record<string, string | number | null> = {};
    for (const [k, v] of Object.entries(body.input)) {
      scalarInput[k] = typeof v === "boolean" ? String(v) : Array.isArray(v) ? v.join(", ") : v;
    }
    const res = await auth.supabase.rpc("ops_save", {
      p_workspace: workspaceId,
      p_entity: entity,
      p_input: scalarInput,
    });
    savedId = res.data;
    error = res.error;
  }

  if (error) {
    const status = error.code === "42501" ? 403 : 400;
    const safeMessage =
      (error.code === "P0001" || error.code === "42501") && error.message
        ? error.message
        : "Gagal menyimpan data koordinasi.";
    return NextResponse.json({ error: safeMessage }, { status, headers: NO_STORE_HEADERS });
  }

  return NextResponse.json({ id: savedId }, { headers: NO_STORE_HEADERS });
}
