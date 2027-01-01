import type { ReactNode } from "react";
import { Brand } from "@/components/brand";
import { CommandPalette, TopbarNav } from "@/components/command-palette";
import { MobileBottomNav, type MobileUnitOption } from "@/components/mobile-bottom-nav";
import { PwaRegister } from "@/components/pwa-register";
import { RouteLink } from "@/components/route-link";
import { TopbarAccountMenu } from "@/components/topbar-account-menu";
import { can, positionLabels } from "@/modules/access/policy";
import { fetchAccessibleWorkspaces } from "@/modules/access/server";
import { pickPrimaryWorkspace } from "@/modules/navigation/nav-config";
import { logout } from "./actions";
import "@/components/ui/ui.css";
import "./workspace.css";

export default async function WorkspaceLayout({ children }: { children: ReactNode }) {
  const shell = await fetchAccessibleWorkspaces();
  const profile = shell?.data?.profile ?? null;
  const accessible = (shell?.data?.workspaces ?? []).filter((item) =>
    can(
      {
        workspaceId: item.workspace_id,
        role: item.role,
        position: item.position,
        kind: item.kind,
      },
      item.workspace_id,
      "workspace.read",
    ),
  );

  const orgWorkspaces = accessible.filter((w) => w.kind === "ORGANISASI");
  const primaryOrg = pickPrimaryWorkspace(orgWorkspaces);
  const defaultUnit = primaryOrg ?? accessible[0] ?? null;

  const canFinanceDefault = defaultUnit ? defaultUnit.can_access_finance : false;
  const canRecruitmentDefault = orgWorkspaces.some(
    (w) => w.position !== "STAFF" && w.position !== "OWNER",
  );

  const mobileUnits: MobileUnitOption[] = accessible.map((w) => ({
    id: w.workspace_id,
    name: w.name,
    unitType: w.unit_type,
    position: w.position,
    canFinance: w.can_access_finance,
    canRecruitment: w.kind === "ORGANISASI" && w.position !== "STAFF" && w.position !== "OWNER",
    personal: w.kind === "PERSONAL",
  }));

  const contextLabel = primaryOrg?.name ?? "Operasional Panitia";
  const primaryPositionLabel = primaryOrg ? positionLabels[primaryOrg.position] : null;

  return (
    <div className="app-frame">
      <a className="skip-link" href="#konten">Lewati ke konten</a>
      <header className="app-top">
        <div className="app-top-inner">
          <div className="app-top-left">
            <RouteLink href="/workspace" className="brand-link"><Brand /></RouteLink>
            <span className="header-sep" aria-hidden="true">/</span>
            <span className="header-context" title={contextLabel}>{contextLabel}</span>
          </div>
          <TopbarNav />
          <div className="app-top-right">
            <CommandPalette
              defaultWorkspaceId={defaultUnit?.workspace_id ?? null}
              defaultPersonal={defaultUnit?.kind === "PERSONAL"}
              canFinance={canFinanceDefault}
              canRecruitment={canRecruitmentDefault}
            />
            <TopbarAccountMenu
              fullName={profile?.full_name ?? null}
              username={profile?.username ?? null}
              positionLabel={primaryPositionLabel}
              logoutAction={logout}
            />
          </div>
        </div>
      </header>
      <PwaRegister />
      {children}
      <MobileBottomNav
        primaryWorkspaceId={defaultUnit?.workspace_id ?? null}
        units={mobileUnits}
        defaultCanFinance={canFinanceDefault}
        defaultCanRecruitment={canRecruitmentDefault}
        userFullName={profile?.full_name ?? null}
        userUsername={profile?.username ?? null}
        logoutAction={logout}
      />
    </div>
  );
}
