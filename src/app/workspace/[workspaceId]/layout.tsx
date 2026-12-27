import type { ReactNode } from "react";
import { requireWorkspace } from "@/modules/access/server";
import { can, positionLabels } from "@/modules/access/policy";
import { WorkspaceNav } from "./workspace-nav";

export default async function WorkspaceScopeLayout({ children, params }: {
  children: ReactNode; params: Promise<{ workspaceId: string }>;
}) {
  const { workspaceId } = await params;
  const { membership, name } = await requireWorkspace(workspaceId);
  return (
    <div className="workspace-shell">
      <aside className="workspace-rail">
        <div className="rail-context">
          <strong>{name}</strong>
          <span>{positionLabels[membership.position]}</span>
        </div>
        <WorkspaceNav
          workspace={workspaceId}
          personal={membership.kind === "PERSONAL"}
          admin={can(membership, workspaceId, "workspace.manage")}
          finance={can(membership, workspaceId, "finance.summary")}
        />
      </aside>
      <div className="workspace-content">{children}</div>
    </div>
  );
}
