"use client";

import { RouteLink } from "@/components/route-link";

export interface TabStripOption<T extends string = string> {
  id: T;
  label: string;
  badge?: number | string;
  urgent?: boolean;
}

/**
 * Strip tab horizontal interaktif (state-driven) dengan role="tablist"/"tab"
 * dan dukungan navigasi keyboard panah Kiri/Kanan tanpa horizontal overflow halaman.
 */
export function TabStrip<T extends string>({
  ariaLabel,
  tabs,
  activeId,
  onChange,
  className = "",
}: {
  ariaLabel: string;
  tabs: ReadonlyArray<TabStripOption<T>>;
  activeId: T;
  onChange: (id: T) => void;
  className?: string;
}) {
  return (
    <div className={`ui-tabstrip-wrap ${className}`.trim()}>
      <div className="ui-tabstrip" role="tablist" aria-label={ariaLabel}>
        {tabs.map((tab, idx) => {
          const selected = tab.id === activeId;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={selected}
              tabIndex={selected ? 0 : -1}
              className="ui-tab-btn"
              data-active={selected ? "true" : "false"}
              data-urgent={tab.urgent ? "true" : "false"}
              onClick={() => onChange(tab.id)}
              onKeyDown={(event) => {
                if (event.key === "ArrowRight") {
                  event.preventDefault();
                  const next = tabs[(idx + 1) % tabs.length];
                  if (next) onChange(next.id);
                } else if (event.key === "ArrowLeft") {
                  event.preventDefault();
                  const prev = tabs[(idx - 1 + tabs.length) % tabs.length];
                  if (prev) onChange(prev.id);
                }
              }}
            >
              <span>{tab.label}</span>
              {tab.badge !== undefined && tab.badge !== "" && (
                <span className="ui-tab-badge" data-urgent={tab.urgent ? "true" : "false"}>
                  {tab.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}

export interface TabStripLinkItem {
  id: string;
  label: string;
  href: string;
  badge?: number | string;
  urgent?: boolean;
}

/**
 * Strip tab berbasis tautan `<RouteLink>` (prefetch={false}) untuk rute query-param
 * seperti 4 tab operasional Event Hub Hari-H.
 */
export function TabStripLinks({
  ariaLabel,
  tabs,
  activeId,
  className = "",
}: {
  ariaLabel: string;
  tabs: ReadonlyArray<TabStripLinkItem>;
  activeId: string;
  className?: string;
}) {
  return (
    <div className={`ui-tabstrip-wrap ${className}`.trim()}>
      <nav className="ui-tabstrip" aria-label={ariaLabel}>
        {tabs.map((tab) => {
          const active = tab.id === activeId;
          return (
            <RouteLink
              key={tab.id}
              href={tab.href}
              className="ui-tab-btn"
              data-active={active ? "true" : "false"}
              data-urgent={tab.urgent ? "true" : "false"}
              aria-current={active ? "page" : undefined}
            >
              <span>{tab.label}</span>
              {tab.badge !== undefined && tab.badge !== "" && (
                <span className="ui-tab-badge" data-urgent={tab.urgent ? "true" : "false"}>
                  {tab.badge}
                </span>
              )}
            </RouteLink>
          );
        })}
      </nav>
    </div>
  );
}
