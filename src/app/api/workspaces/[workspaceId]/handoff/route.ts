import { NextResponse } from "next/server";
import { can } from "@/modules/access/policy";
import { resolveApiWorkspace } from "@/modules/access/server";
import { buildHandoffFilename, buildHandoffMarkdown } from "@/modules/ops/handoff-export";

const NO_STORE_HEADERS = { "Cache-Control": "private, no-store" };

function jsonResponse(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: NO_STORE_HEADERS });
}

export async function GET(
  request: Request,
  context: { params: Promise<{ workspaceId: string }> },
) {
  const { workspaceId } = await context.params;
  const resolved = await resolveApiWorkspace(workspaceId);
  if (!resolved.ok) {
    return jsonResponse({ error: resolved.error }, resolved.status);
  }
  const { supabase, membership } = resolved;

  if (!can(membership, workspaceId, "handoff.export")) {
    return jsonResponse(
      { error: "Paket Estafet 2029 hanya tersedia untuk Kasubdiv/Wakasubdiv ke atas." },
      403,
    );
  }

  const { data, error } = await supabase.rpc("handoff_snapshot", { p_workspace: workspaceId });
  if (error || !data) {
    return jsonResponse({ error: "Snapshot Paket Estafet belum dapat disusun." }, 500);
  }

  const format = new URL(request.url).searchParams.get("format");
  if (format === "md") {
    const markdown = buildHandoffMarkdown(data);
    const filename = buildHandoffFilename(data.workspace.name, "md");
    return new NextResponse(markdown, {
      status: 200,
      headers: {
        "Content-Type": "text/markdown; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "private, no-store",
      },
    });
  }

  return NextResponse.json({ snapshot: data }, { headers: NO_STORE_HEADERS });
}
