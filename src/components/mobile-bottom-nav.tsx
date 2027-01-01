"use client";

import { useEffect, useId, useMemo, useState, useTransition } from "react";
import { usePathname, useRouter } from "next/navigation";
import { NavIcon } from "@/components/nav-icons";
import { LogoutForm } from "@/components/pwa-register";
import { RouteLink } from "@/components/route-link";
import type { OrgUnitType, Position } from "@/modules/access/policy";
import { orgUnitShortLabels, positionLabels } from "@/modules/access/policy";
import {
  buildMobileBottomSlots,
  buildUnifiedNavGroups,
  extractWorkspaceIdFromPath,
  isNavItemActive,
} from "@/modules/navigation/nav-config";

export interface MobileUnitOption {
  id: string;
  name: string;
  unitType: OrgUnitType | null;
  position: Position;
  canFinance: boolean;
  canRecruitment: boolean;
  personal: boolean;
}

export interface MobileBottomNavProps {
  primaryWorkspaceId: string | null;
  units: MobileUnitOption[];
  defaultCanFinance: boolean;
  defaultCanRecruitment: boolean;
  userFullName: string | null;
  userUsername: string | null;
  logoutAction: () => Promise<void>;
}

/**
 * Bilah navigasi bawah ala aplikasi mobile-native (< 768px) beserta Bottom Sheet
 * yang memuat seluruh modul terkelompok sesuai RBAC + switcher unit + menu akun.
 */
export function MobileBottomNav({
  primaryWorkspaceId,
  units,
  defaultCanFinance,
  defaultCanRecruitment,
  userFullName,
  userUsername,
  logoutAction,
}: MobileBottomNavProps) {
  const pathname = usePathname();
  const router = useRouter();
  const [sheetOpen, setSheetOpen] = useState(false);
  const [switching, startTransition] = useTransition();
  const switcherId = useId();
  const sheetTitleId = useId();

  const pathWorkspaceId = extractWorkspaceIdFromPath(pathname);
  const effectiveWorkspaceId = pathWorkspaceId ?? primaryWorkspaceId;

  const activeUnit = useMemo(
    () => units.find((u) => u.id === effectiveWorkspaceId) ?? units[0] ?? null,
    [units, effectiveWorkspaceId],
  );

  const slots = useMemo(
    () =>
      buildMobileBottomSlots({
        activeWorkspaceId: pathWorkspaceId,
        primaryWorkspaceId,
      }),
    [pathWorkspaceId, primaryWorkspaceId],
  );

  const navGroups = useMemo(
    () =>
      buildUnifiedNavGroups({
        workspaceId: activeUnit?.id ?? effectiveWorkspaceId,
        personal: activeUnit?.personal ?? false,
        canFinance: activeUnit ? activeUnit.canFinance : defaultCanFinance,
        canRecruitment: activeUnit ? activeUnit.canRecruitment : defaultCanRecruitment,
      }),
    [activeUnit, effectiveWorkspaceId, defaultCanFinance, defaultCanRecruitment],
  );

  // Tutup sheet otomatis setiap kali rute berubah
  useEffect(() => {
    setSheetOpen(false);
  }, [pathname]);

  // Kunci scroll latar & dukung tombol Escape saat Bottom Sheet terbuka
  useEffect(() => {
    if (!sheetOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSheetOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [sheetOpen]);

  function isSlotActive(slotId: string): boolean {
    if (!pathname) return false;
    switch (slotId) {
      case "home":
        return pathname === "/workspace";
      case "meetings":
        return pathname === "/workspace/meetings" || pathname.startsWith("/workspace/meetings/");
      case "requests":
        return pathname === "/workspace/requests" || pathname.startsWith("/workspace/requests/");
      case "unit":
        return Boolean(pathWorkspaceId);
      case "menu":
        return sheetOpen;
      default:
        return false;
    }
  }

  function handleUnitSwitch(event: React.ChangeEvent<HTMLSelectElement>) {
    const nextId = event.target.value;
    if (!nextId) return;
    setSheetOpen(false);
    startTransition(() => {
      router.push(`/workspace/${nextId}`);
    });
  }

  return (
    <>
      <nav className="mobile-bottom-nav" aria-label="Navigasi bawah mobile">
        {slots.map((slot) => {
          const active = isSlotActive(slot.id);
          if (slot.isSheetTrigger) {
            return (
              <button
                key={slot.id}
                type="button"
                className="mobile-bottom-item"
                data-active={active ? "true" : "false"}
                aria-expanded={sheetOpen}
                aria-haspopup="dialog"
                onClick={() => setSheetOpen((prev) => !prev)}
              >
                <NavIcon name={slot.icon} className="mobile-bottom-icon" />
                <span className="mobile-bottom-label">{slot.label}</span>
              </button>
            );
          }

          return (
            <RouteLink
              key={slot.id}
              href={slot.href ?? "/workspace"}
              className="mobile-bottom-item"
              data-active={active ? "true" : "false"}
              aria-current={active ? "page" : undefined}
            >
              <NavIcon name={slot.icon} className="mobile-bottom-icon" />
              <span className="mobile-bottom-label">{slot.label}</span>
            </RouteLink>
          );
        })}
      </nav>

      {sheetOpen && (
        <div
          className="mobile-sheet-backdrop"
          role="presentation"
          onClick={() => setSheetOpen(false)}
        >
          <div
            className="mobile-sheet"
            role="dialog"
            aria-modal="true"
            aria-labelledby={sheetTitleId}
            onClick={(event) => event.stopPropagation()}
          >
            <div className="mobile-sheet-handle" aria-hidden="true" />
            <div className="mobile-sheet-head">
              <div>
                <h2 id={sheetTitleId} className="mobile-sheet-title">Menu Panitia</h2>
                <p className="mobile-sheet-sub">
                  {userFullName || (userUsername ? `@${userUsername}` : "ILITS 2028")}
                  {activeUnit ? ` · ${positionLabels[activeUnit.position]}` : ""}
                </p>
              </div>
              <button
                type="button"
                className="mobile-sheet-close"
                aria-label="Tutup menu panitia"
                onClick={() => setSheetOpen(false)}
              >
                Tutup
              </button>
            </div>

            {units.length > 1 && activeUnit && (
              <div className="mobile-sheet-switcher">
                <label htmlFor={switcherId} className="mobile-sheet-group-label">
                  Unit Aktif
                </label>
                <select
                  id={switcherId}
                  className="mobile-sheet-select"
                  value={activeUnit.id}
                  disabled={switching}
                  onChange={handleUnitSwitch}
                >
                  {units.map((unit) => (
                    <option key={unit.id} value={unit.id}>
                      {unit.name} · {unit.unitType ? orgUnitShortLabels[unit.unitType] : "Personal"}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="mobile-sheet-body">
              {navGroups.map((group) => (
                <section key={group.id} className="mobile-sheet-group" aria-label={group.label}>
                  <p className="mobile-sheet-group-label">{group.label}</p>
                  <div className="mobile-sheet-grid">
                    {group.items.map((item) => {
                      const active = isNavItemActive(item, pathname);
                      return (
                        <RouteLink
                          key={item.id}
                          href={item.href}
                          className="mobile-sheet-link"
                          aria-current={active ? "page" : undefined}
                          onClick={() => setSheetOpen(false)}
                        >
                          <NavIcon name={item.icon} className="mobile-sheet-icon" />
                          <span>{item.label}</span>
                        </RouteLink>
                      );
                    })}
                  </div>
                </section>
              ))}
            </div>

            <div className="mobile-sheet-foot">
              <RouteLink
                href="/setup-password"
                className="mobile-sheet-account-link"
                onClick={() => setSheetOpen(false)}
              >
                Akun &amp; Password
              </RouteLink>
              <LogoutForm action={logoutAction} />
            </div>
          </div>
        </div>
      )}
    </>
  );
}
