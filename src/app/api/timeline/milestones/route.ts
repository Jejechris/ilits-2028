import { NextResponse } from "next/server";
import { resolveApiSession } from "@/modules/access/server";
import { isValidReferenceUrl } from "@/modules/requests/types";

const NO_STORE_HEADERS = { "Cache-Control": "private, no-store" };
const UUID_PATTERN = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function jsonResponse(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: NO_STORE_HEADERS });
}

export async function POST(request: Request) {
  const session = await resolveApiSession();
  if (!session.ok) {
    return jsonResponse({ error: session.error }, session.status);
  }

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return jsonResponse({ error: "Format payload milestone organisasi tidak valid." }, 400);
  }

  const action = typeof body.action === "string" ? body.action.trim().toUpperCase() : "SAVE";
  const id = typeof body.id === "string" && body.id.trim() ? body.id.trim() : null;
  const targetWorkspaceId =
    typeof body.target_workspace_id === "string" && body.target_workspace_id.trim()
      ? body.target_workspace_id.trim()
      : null;

  if (id && !UUID_PATTERN.test(id)) {
    return jsonResponse({ error: "ID milestone tidak valid." }, 400);
  }
  if (targetWorkspaceId && !UUID_PATTERN.test(targetWorkspaceId)) {
    return jsonResponse({ error: "ID unit target tidak valid." }, 400);
  }

  if (action === "DELETE") {
    if (!id) return jsonResponse({ error: "ID milestone wajib diisi untuk menghapus." }, 400);
    const { data, error } = await session.supabase.rpc("org_milestone_save", {
      p_input: { action: "DELETE", id },
    });
    if (error) {
      const status = error.code === "42501" ? 403 : 400;
      return jsonResponse(
        { error: ["P0001", "42501"].includes(error.code ?? "") ? error.message : "Milestone gagal dihapus." },
        status,
      );
    }
    return jsonResponse({ id: data });
  }

  const outputDocUrl =
    typeof body.output_doc_url === "string" && body.output_doc_url.trim()
      ? body.output_doc_url.trim()
      : null;
  if (outputDocUrl && !isValidReferenceUrl(outputDocUrl)) {
    return jsonResponse(
      { error: "Tautan output milestone hanya menerima HTTPS Google Drive, Google Docs, atau Canva." },
      400,
    );
  }

  const { data, error } = await session.supabase.rpc("org_milestone_save", {
    p_input: {
      action: "SAVE",
      id,
      phase_number: body.phase_number ?? 1,
      milestone_title: typeof body.milestone_title === "string" ? body.milestone_title.trim() : "",
      start_gate_label: typeof body.start_gate_label === "string" ? body.start_gate_label.trim() || null : null,
      end_gate_label: typeof body.end_gate_label === "string" ? body.end_gate_label.trim() || null : null,
      target_workspace_id: targetWorkspaceId,
      task_summary: typeof body.task_summary === "string" ? body.task_summary.trim() : "",
      output_doc_url: outputDocUrl,
      status: typeof body.status === "string" ? body.status.trim().toUpperCase() : "BELUM",
    },
  });

  if (error) {
    const status = error.code === "42501" ? 403 : 400;
    return jsonResponse(
      { error: ["P0001", "42501"].includes(error.code ?? "") ? error.message : "Milestone gagal disimpan." },
      status,
    );
  }

  return jsonResponse({ id: data });
}
