"use client";

import { useMemo } from "react";
import { usePathname } from "next/navigation";
import { RailPinButton } from "@/components/command-palette";
import { NavIcon } from "@/components/nav-icons";
import { RouteLink } from "@/components/route-link";
import { buildUnifiedNavGroups, isNavItemActive } from "@/modules/navigation/nav-config";

export function WorkspaceNav({
  workspace,
  personal,
  finance,
  recruitment = false,
}: {
  workspace: string;
  personal: boolean;
  finance: boolean;
  recruitment?: boolean;
}) {
  const pathname = usePathname();

  const groups = useMemo(
    () =>
      buildUnifiedNavGroups({
        workspaceId: workspace,
        personal,
        canFinance: finance,
        canRecruitment: recruitment,
      }),
    [workspace, personal, finance, recruitment],
  );

  return (
    <div className="rail-nav-stack">
      <nav
        className="rail-nav"
        aria-label={personal ? "Workspace personal" : "Workspace organisasi"}
      >
        {groups.map((group) => (
          <div
            key={group.id}
            className="rail-group"
            role="group"
            aria-label={group.label}
          >
            {/* Tinggi label grup dibuat konstan di CSS agar posisi Y tautan tidak pernah bergeser (maxDeltaY = 0) */}
            <span className="rail-group-label" aria-hidden="true">
              <span className="rail-group-label-text">{group.label}</span>
            </span>
            {group.items.map((item) => {
              const active = isNavItemActive(item, pathname);
              return (
                <RouteLink
                  key={item.id}
                  href={item.href}
                  title={item.label}
                  aria-current={active ? "page" : undefined}
                >
                  <NavIcon name={item.icon} />
                  <span className="rail-label">{item.label}</span>
                </RouteLink>
              );
            })}
          </div>
        ))}
      </nav>
      <div className="rail-pin-wrap">
        <RailPinButton />
      </div>
    </div>
  );
}
