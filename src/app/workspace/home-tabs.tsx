"use client";

import { useId, useState, type ReactNode } from "react";

export interface HomeTabItem {
  id: string;
  label: string;
  badge?: string | number;
  content: ReactNode;
}

/**
 * Tab tersegmentasi aksesibel untuk memisahkan meja aksi harian dari struktur organisasi
 * agar layar beranda pimpinan dan eksekutif tetap lega dan fokus.
 */
export function HomeTabs({
  ariaLabel,
  tabs,
  defaultTabId,
}: {
  ariaLabel: string;
  tabs: HomeTabItem[];
  defaultTabId?: string;
}) {
  const baseId = useId();
  const [activeId, setActiveId] = useState(defaultTabId ?? tabs[0]?.id ?? "");

  const activeTab = tabs.find((t) => t.id === activeId) ?? tabs[0];
  if (!activeTab) return null;

  return (
    <div className="editorial-tabs">
      <div className="editorial-tablist" role="tablist" aria-label={ariaLabel}>
        {tabs.map((tab, idx) => {
          const selected = tab.id === activeTab.id;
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
              onClick={() => setActiveId(tab.id)}
              onKeyDown={(event) => {
                if (event.key === "ArrowRight") {
                  event.preventDefault();
                  const next = tabs[(idx + 1) % tabs.length];
                  if (next) setActiveId(next.id);
                } else if (event.key === "ArrowLeft") {
                  event.preventDefault();
                  const prev = tabs[(idx - 1 + tabs.length) % tabs.length];
                  if (prev) setActiveId(prev.id);
                }
              }}
            >
              <span>{tab.label}</span>
              {tab.badge !== undefined && tab.badge !== "" && (
                <span className="editorial-tab-badge">{tab.badge}</span>
              )}
            </button>
          );
        })}
      </div>

      <div
        id={`${baseId}-panel-${activeTab.id}`}
        role="tabpanel"
        aria-labelledby={`${baseId}-tab-${activeTab.id}`}
        className="editorial-tabpanel"
      >
        {activeTab.content}
      </div>
    </div>
  );
}
