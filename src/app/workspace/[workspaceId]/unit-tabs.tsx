"use client";

import { useEffect, useId, useState, type ReactNode } from "react";

export type UnitTabKey = "ringkasan" | "anggota";

/**
 * Pemisah tab pada halaman Ringkasan Unit khusus pimpinan (`workspace.manage`),
 * agar panel kelola anggota & import CSV tidak memenuhi layar utama operasional.
 */
export function UnitTabs({
  initialTab = "ringkasan",
  memberCount,
  overviewContent,
  membersContent,
}: {
  initialTab?: UnitTabKey;
  memberCount: number;
  overviewContent: ReactNode;
  membersContent: ReactNode;
}) {
  const baseId = useId();
  const [active, setActive] = useState<UnitTabKey>(initialTab);

  // Buka otomatis tab Anggota & Roster jika user datang melalui anchor `#anggota`
  useEffect(() => {
    function syncFromHash() {
      if (window.location.hash === "#anggota") {
        setActive("anggota");
      }
    }
    syncFromHash();
    window.addEventListener("hashchange", syncFromHash);
    return () => window.removeEventListener("hashchange", syncFromHash);
  }, []);

  const tabs: Array<{ id: UnitTabKey; label: string; badge?: number }> = [
    { id: "ringkasan", label: "Ringkasan Unit" },
    { id: "anggota", label: "Anggota & Roster", badge: memberCount },
  ];

  return (
    <div className="editorial-tabs">
      <div className="editorial-tablist" role="tablist" aria-label="Tampilan unit kerja">
        {tabs.map((tab, idx) => {
          const selected = active === tab.id;
          return (
            <button
              key={tab.id}
              id={`${baseId}-tab-${tab.id}`}
              type="button"
              role="tab"
              aria-selected={selected}
              aria-controls={`${baseId}-panel-${tab.id}`}
              tabIndex={selected ? 0 : -1}
              className="editorial-tab"
              data-active={selected ? "true" : "false"}
              onClick={() => setActive(tab.id)}
              onKeyDown={(event) => {
                if (event.key === "ArrowRight" || event.key === "ArrowLeft") {
                  event.preventDefault();
                  const next = tabs[(idx + 1) % tabs.length];
                  if (next) setActive(next.id);
                }
              }}
            >
              <span>{tab.label}</span>
              {tab.badge !== undefined && (
                <span className="editorial-tab-badge">{tab.badge}</span>
              )}
            </button>
          );
        })}
      </div>

      <div
        id={`${baseId}-panel-${active}`}
        role="tabpanel"
        aria-labelledby={`${baseId}-tab-${active}`}
        className="editorial-tabpanel"
      >
        {active === "ringkasan" ? overviewContent : membersContent}
      </div>
    </div>
  );
}
