import { NextResponse } from "next/server";
import { can, isItsEmail } from "@/modules/access/policy";
import { buildHandoffFilename, buildHandoffMarkdown } from "@/modules/ops/handoff-export";
import { createSupabaseServerClient } from "@/lib/supabase/server";

const UUID_PATTERN = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export async function GET(
  request: Request,
  context: { params: Promise<{ workspaceId: string }> },
) {
  const { workspaceId } = await context.params;
  if (!UUID_PATTERN.test(workspaceId)) {
    return NextResponse.json({ error: "Workspace tidak valid." }, { status: 400 });
  }

  const supabase = await createSupabaseServerClient();
  if (!supabase) return NextResponse.json({ error: "Supabase belum dikonfigurasi." }, { status: 503 });

  const { data: { user } } = await supabase.auth.getUser();
  if (!user?.email_confirmed_at || !isItsEmail(user.email ?? "")) {
    return NextResponse.json({ error: "Sesi ITS terverifikasi diperlukan." }, { status: 401 });
  }

  const { data: member } = await supabase
    .from("workspace_members")
    .select("role, position, workspace_kind")
    .eq("workspace_id", workspaceId)
    .eq("user_id", user.id)
    .maybeSingle();

  if (
    !member ||
    !can(
      { workspaceId, role: member.role, position: member.position, kind: member.workspace_kind },
      workspaceId,
      "handoff.export",
    )
  ) {
    return NextResponse.json(
      { error: "Paket Estafet hanya tersedia untuk Kadiv, Wakadiv, atau Staff Ahli." },
      { status: 403 },
    );
  }

  const { data, error } = await supabase.rpc("handoff_snapshot", { p_workspace: workspaceId });
  if (error || !data) {
    return NextResponse.json({ error: "Snapshot Paket Estafet belum dapat disusun." }, { status: 500 });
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
        "Cache-Control": "no-store",
      },
    });
  }

  return NextResponse.json({ snapshot: data }, { headers: { "Cache-Control": "no-store" } });
}
