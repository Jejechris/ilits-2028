import type { ReactNode } from "react";
import { requireWorkspace } from "@/modules/access/server";
import { can, orgUnitShortLabels, positionLabels } from "@/modules/access/policy";
import { WorkspaceNav } from "./workspace-nav";
import { WorkspaceSwitcher } from "./workspace-switcher";

export default async function WorkspaceScopeLayout({ children, params }: {
  children: ReactNode; params: Promise<{ workspaceId: string }>;
}) {
  const { workspaceId } = await params;
  const { membership, name, context } = await requireWorkspace(workspaceId);
  const hasSwitcher = membership.kind === "ORGANISASI" && context.switcher.length > 1;
  const unitLabel = context.unit_type ? orgUnitShortLabels[context.unit_type] : "Personal";

  return (
    <div className="workspace-shell">
      <aside className="workspace-rail">
        <div className="rail-context" data-has-switcher={hasSwitcher ? "true" : "false"}>
          <div className="rail-context-meta">
            <span className="rail-unit-pill" data-unit={context.unit_type ?? "PERSONAL"}>{unitLabel}</span>
            <span className="rail-role-text">{positionLabels[membership.position]}</span>
          </div>
          <strong className="rail-workspace-name" title={name}>{name}</strong>
          {hasSwitcher && (
            <WorkspaceSwitcher currentId={workspaceId} items={context.switcher} />
          )}
        </div>
        <WorkspaceNav
          workspace={workspaceId}
          personal={membership.kind === "PERSONAL"}
          admin={can(membership, workspaceId, "workspace.manage")}
          finance={can(membership, workspaceId, "finance.summary")}
          recruitment={membership.kind === "ORGANISASI" && membership.position !== "STAFF"}
        />
      </aside>
      <div className="workspace-content">{children}</div>
    </div>
  );
}
