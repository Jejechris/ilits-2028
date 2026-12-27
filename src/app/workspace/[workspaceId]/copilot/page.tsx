import { RouteLink } from "@/components/route-link";
import { redirect } from "next/navigation";
import { can, positionLabels } from "@/modules/access/policy";
import { requireWorkspace } from "@/modules/access/server";
import { CopilotClient } from "./copilot-client";
import "./copilot.css";

export default async function CopilotPage({ params }: { params: Promise<{ workspaceId: string }> }) {
  const { workspaceId } = await params;
  const { membership, name } = await requireWorkspace(workspaceId);
  if (membership.kind === "PERSONAL") redirect(`/workspace/${workspaceId}/finance`);
  if (!can(membership, workspaceId, "copilot.ask")) redirect(`/workspace/${workspaceId}`);

  const geminiConfigured = Boolean(process.env.GEMINI_API_KEY?.trim());
  const canReadFinance = can(membership, workspaceId, "finance.summary");

  return (
    <main id="konten" className="team page-surface" tabIndex={-1}>
      <header className="team-header page-heading">
        <RouteLink className="workspace-link" href={`/workspace/${workspaceId}`}>{name}</RouteLink>
        <h1>AI Copilot</h1>
        <p className="team-muted">{positionLabels[membership.position]} · Asisten tanya-jawab read-only</p>
      </header>

      <CopilotClient
        workspaceId={workspaceId}
        geminiConfigured={geminiConfigured}
        canReadFinance={canReadFinance}
      />
    </main>
  );
}
