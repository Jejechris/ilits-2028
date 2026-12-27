import { RouteLink } from "@/components/route-link";
import { notFound, redirect } from "next/navigation";
import { can, positionLabels } from "@/modules/access/policy";
import { requireItsSession, requireWorkspace } from "@/modules/access/server";
import { DocsExplorer } from "./docs-explorer";
import "./docs.css";

const UUID_PATTERN = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export default async function DocsPage({ params }: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await params;
  if (!UUID_PATTERN.test(workspaceId)) notFound();

  const { supabase } = await requireItsSession();
  const [{ membership, name }, docsResult, subEventsResult] = await Promise.all([
    requireWorkspace(workspaceId),
    supabase.rpc("docs_list", { p_workspace: workspaceId }),
    supabase.from("event_sub_events").select("id, name").eq("workspace_id", workspaceId).order("name"),
  ]);
  if (membership.kind === "PERSONAL") redirect(`/workspace/${workspaceId}/finance`);
  if (!can(membership, workspaceId, "docs.read")) redirect(`/workspace/${workspaceId}`);

  const canManage = can(membership, workspaceId, "docs.manage");

  const apiConfigured = Boolean(process.env.GOOGLE_API_KEY?.trim());

  return (
    <main id="konten" className="team page-surface" tabIndex={-1}>
      <header className="team-header page-heading">
        <RouteLink className="workspace-link" href={`/workspace/${workspaceId}`}>{name}</RouteLink>
        <h1>Dokumen &amp; Spreadsheet</h1>
        <p className="team-muted">{positionLabels[membership.position]} · Google tetap menjadi sumber kebenaran file</p>
      </header>

      {docsResult.error ? (
        <p role="alert" className="notice notice-error">Daftar dokumen belum dapat dimuat.</p>
      ) : (
        <DocsExplorer
          workspaceId={workspaceId}
          resources={docsResult.data ?? []}
          subEvents={subEventsResult.data ?? []}
          canManage={canManage}
          apiConfigured={apiConfigured}
        />
      )}
    </main>
  );
}
