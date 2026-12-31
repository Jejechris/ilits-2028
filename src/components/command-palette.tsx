"use client";

import { useDeferredValue, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { usePathname, useRouter } from "next/navigation";
import { RouteLink } from "@/components/route-link";

export type CommandItem = {
  id: string;
  label: string;
  hint: string;
  href?: string;
  action?: () => void;
};

type WorkspaceNavScope = {
  personal: boolean;
  hasMembers: boolean;
  hasFinance: boolean;
  hasRecruitment: boolean;
};

const RESERVED_WORKSPACE_SEGMENTS = new Set(["announcements", "requests", "meetings", "timeline", "reports", "recruitment"]);

function readWorkspaceNavScope(): WorkspaceNavScope {
  if (typeof document === "undefined") {
    return { personal: false, hasMembers: false, hasFinance: false, hasRecruitment: false };
  }
  const hasRecruitment = Boolean(document.querySelector('a[href="/workspace/recruitment"]'));
  const nav = document.querySelector("nav.rail-nav");
  if (!nav) {
    return { personal: false, hasMembers: false, hasFinance: false, hasRecruitment };
  }
  return {
    personal: nav.getAttribute("aria-label") === "Workspace personal",
    hasMembers: Boolean(nav.querySelector('a[href$="#anggota"]')),
    hasFinance: Boolean(nav.querySelector('a[href$="/finance"]')),
    hasRecruitment,
  };
}

function defaultWorkspaceItems(pathname: string | null, scope: WorkspaceNavScope): CommandItem[] {
  const match = pathname?.match(/^\/workspace\/([^/]+)/);
  const segment = match?.[1] ?? null;
  const base = segment && !RESERVED_WORKSPACE_SEGMENTS.has(segment) ? `/workspace/${segment}` : null;

  const globalItems: CommandItem[] = [
    {
      id: "global-announcements",
      label: "Pengumuman Pusat",
      hint: "Arahan resmi PO & BPH untuk seluruh panitia",
      href: "/workspace/announcements",
    },
    {
      id: "cross-requests",
      label: "Request Lintas Divisi",
      hint: "Ajukan & pantau permintaan kerja antar divisi",
      href: "/workspace/requests",
    },
    {
      id: "meetings-qr",
      label: "Rapat QR & Notulensi",
      hint: "Presensi kode 6-digit, QR rapat & tindak lanjut",
      href: "/workspace/meetings",
    },
    {
      id: "command-timeline",
      label: "Timeline & Radar Beban",
      hint: "Deteksi bentrok pekan, radar beban divisi & peta Forda",
      href: "/workspace/timeline",
    },
    {
      id: "performance-reports",
      label: "Laporan Kinerja",
      hint: "Scorecard data riil SLA, rapat, Forda & ekspor CSV/JSON",
      href: "/workspace/reports",
    },
    ...(scope.hasRecruitment
      ? [{
          id: "recruitment",
          label: "Oprec & Penilaian Staff",
          hint: "Notulensi wawancara Oprec, evaluasi kinerja & shortlist Farewell Party",
          href: "/workspace/recruitment",
        }]
      : []),
  ];

  if (!base) {
    return [
      { id: "all", label: "Semua workspace", hint: "Daftar organisasi & personal", href: "/workspace" },
      ...globalItems,
    ];
  }
  if (scope.personal) {
    return [
      { id: "finance", label: "Keuangan", hint: "Saldo, ledger & catatan kas pribadi", href: `${base}/finance` },
      ...globalItems,
      { id: "all", label: "Semua workspace", hint: "Pindah workspace lain", href: "/workspace" },
    ];
  }
  return [
    {
      id: "home",
      label: "Ringkasan",
      hint: scope.hasFinance ? "Overview saldo, sub-event & anggota" : "Overview sub-event, dokumen & pengumuman",
      href: base,
    },
    { id: "events", label: "Sub-event", hint: "Daftar sub-event & Event Hub", href: `${base}#sub-event` },
    ...(scope.hasFinance
      ? [{ id: "finance", label: "Keuangan", hint: "Saldo, ledger, anggaran & approval", href: `${base}/finance` }]
      : []),
    { id: "docs", label: "Dokumen & Sheets", hint: "Google Drive & Sheets Explorer", href: `${base}/docs` },
    { id: "feed", label: "Pengumuman & Feed", hint: "Kanal satu pintu, konfirmasi pos & fan-out", href: `${base}/feed` },
    {
      id: "ops",
      label: scope.hasFinance ? "Koordinasi & Estafet" : "Koordinasi",
      hint: scope.hasFinance ? "Forda, Perizinan 39 HMD, Sponsor & Estafet 2029" : "Forda, Perizinan 39 HMD & Sponsor",
      href: `${base}/ops`,
    },
    { id: "copilot", label: "AI Copilot", hint: "Asisten read-only sesuai jabatan", href: `${base}/copilot` },
    ...(scope.hasMembers
      ? [{ id: "members", label: "Anggota", hint: "Roster & role akses workspace", href: `${base}#anggota` }]
      : []),
    ...globalItems,
    { id: "all", label: "Semua workspace", hint: "Pindah workspace lain", href: "/workspace" },
  ];
}

/**
 * Navigasi global ringkas pada topbar untuk berpindah antara Hub Workspace,
 * Pengumuman Pusat, dan Request Lintas Divisi menggunakan RouteLink (prefetch={false}).
 */
export function TopbarNav() {
  const pathname = usePathname();
  const isAnnouncements = pathname === "/workspace/announcements" || Boolean(pathname?.startsWith("/workspace/announcements/"));
  const isRequests = pathname === "/workspace/requests" || Boolean(pathname?.startsWith("/workspace/requests/"));
  const isWorkspace = !isAnnouncements && !isRequests && Boolean(pathname?.startsWith("/workspace"));

  return (
    <nav className="topbar-nav" aria-label="Navigasi utama">
      <RouteLink
        href="/workspace"
        className="topbar-nav-link"
        aria-current={isWorkspace ? "page" : undefined}
      >
        <svg className="topbar-nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <rect x="3" y="3" width="7" height="7" rx="1.5" />
          <rect x="14" y="3" width="7" height="7" rx="1.5" />
          <rect x="3" y="14" width="7" height="7" rx="1.5" />
          <rect x="14" y="14" width="7" height="7" rx="1.5" />
        </svg>
        <span>Workspace</span>
      </RouteLink>
      <RouteLink
        href="/workspace/announcements"
        className="topbar-nav-link"
        aria-current={isAnnouncements ? "page" : undefined}
      >
        <svg className="topbar-nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M4.9 19.1C1 15.2 1 8.8 4.9 4.9" />
          <path d="M7.8 16.2c-2.3-2.3-2.3-6.1 0-8.4" />
          <circle cx="12" cy="12" r="2" />
          <path d="M16.2 7.8c2.3 2.3 2.3 6.1 0 8.4" />
          <path d="M19.1 4.9C23 8.8 23 15.2 19.1 19.1" />
        </svg>
        <span>Pengumuman</span>
      </RouteLink>
      <RouteLink
        href="/workspace/requests"
        className="topbar-nav-link"
        aria-current={isRequests ? "page" : undefined}
      >
        <svg className="topbar-nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M7 17 17 7" />
          <path d="M7 7h10v10" />
        </svg>
        <span>Request</span>
      </RouteLink>
    </nav>
  );
}

export function CommandPalette({ items }: { items?: CommandItem[] }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [scope, setScope] = useState<WorkspaceNavScope>({
    personal: false,
    hasMembers: false,
    hasFinance: false,
    hasRecruitment: false,
  });
  const [navigating, startTransition] = useTransition();
  const inputRef = useRef<HTMLInputElement>(null);
  const pathname = usePathname();
  const router = useRouter();

  const deferredQuery = useDeferredValue(query);

  const resolvedItems = useMemo(
    () => items ?? defaultWorkspaceItems(pathname, scope),
    [items, pathname, scope],
  );

  const filtered = useMemo(() => {
    const q = deferredQuery.trim().toLowerCase();
    if (!q) return resolvedItems;
    return resolvedItems.filter(
      (item) => item.label.toLowerCase().includes(q) || item.hint.toLowerCase().includes(q),
    );
  }, [deferredQuery, resolvedItems]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        if (!open) {
          setScope(readWorkspaceNavScope());
          setQuery("");
          setActiveIndex(0);
        }
        setOpen(!open);
      } else if (event.key === "Escape") {
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open]);

  useEffect(() => {
    if (open) {
      setScope(readWorkspaceNavScope());
      setQuery("");
      setActiveIndex(0);
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open, pathname]);

  function runItem(item: CommandItem) {
    setOpen(false);
    if (item.action) {
      item.action();
    } else if (item.href) {
      const target = item.href;
      startTransition(() => {
        router.push(target);
      });
    }
  }

  return (
    <>
      {navigating && <span className="route-progress-bar" data-route-loading="true" aria-hidden="true" />}
      <button
        type="button"
        className="cmd-trigger"
        onClick={() => {
          setScope(readWorkspaceNavScope());
          setQuery("");
          setActiveIndex(0);
          setOpen(true);
        }}
        aria-label="Buka pencarian cepat (Ctrl+K)"
      >
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <circle cx="11" cy="11" r="7" />
          <path d="m20 20-3.5-3.5" />
        </svg>
        <span className="cmd-trigger-text">Cari modul…</span>
        <kbd className="cmd-kbd">Ctrl K</kbd>
      </button>

      {open && (
        <div
          className="cmd-backdrop"
          role="presentation"
          onClick={() => setOpen(false)}
        >
          <div
            className="cmd-dialog"
            role="dialog"
            aria-modal="true"
            aria-label="Navigasi cepat"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="cmd-input-wrap">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="11" cy="11" r="7" />
                <path d="m20 20-3.5-3.5" />
              </svg>
              <input
                ref={inputRef}
                type="search"
                value={query}
                onChange={(e) => {
                  setQuery(e.target.value);
                  setActiveIndex(0);
                }}
                onKeyDown={(e) => {
                  if (e.key === "ArrowDown") {
                    e.preventDefault();
                    setActiveIndex((prev) => Math.min(prev + 1, Math.max(filtered.length - 1, 0)));
                  } else if (e.key === "ArrowUp") {
                    e.preventDefault();
                    setActiveIndex((prev) => Math.max(prev - 1, 0));
                  } else if (e.key === "Enter" && filtered[activeIndex]) {
                    e.preventDefault();
                    runItem(filtered[activeIndex]);
                  }
                }}
                placeholder="Lompat ke modul atau fitur…"
                aria-label="Cari modul"
              />
              <button type="button" className="cmd-esc" onClick={() => setOpen(false)}>Esc</button>
            </div>

            <ul className="cmd-list" role="listbox">
              {filtered.length ? filtered.map((item, idx) => (
                <li key={item.id}>
                  <button
                    type="button"
                    role="option"
                    aria-selected={idx === activeIndex}
                    className={idx === activeIndex ? "cmd-item cmd-item-active" : "cmd-item"}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={() => runItem(item)}
                  >
                    <strong>{item.label}</strong>
                    <span>{item.hint}</span>
                  </button>
                </li>
              )) : (
                <li className="cmd-empty">Tidak ada modul yang cocok.</li>
              )}
            </ul>
          </div>
        </div>
      )}
    </>
  );
}

export function RailPinButton() {
  const [pinned, setPinned] = useState(false);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem("ilits_sidebar_pinned") === "true";
      setPinned(saved);
      document.documentElement.dataset.railPinned = saved ? "true" : "false";
    } catch {
      // Abaikan jika storage tidak tersedia
    }
  }, []);

  function togglePin() {
    const next = !pinned;
    setPinned(next);
    document.documentElement.dataset.railPinned = next ? "true" : "false";
    try {
      window.localStorage.setItem("ilits_sidebar_pinned", String(next));
    } catch {
      // Abaikan jika storage tidak tersedia
    }
  }

  return (
    <button
      type="button"
      className="rail-pin-btn"
      onClick={togglePin}
      aria-pressed={pinned}
      title={pinned ? "Lepas pin sidebar (auto-hide)" : "Pin sidebar agar tetap terbuka"}
    >
      <svg className="rail-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.85} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {pinned ? (
          <path d="M12 17v5M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V17h14v-1.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V6a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v4.76Z" />
        ) : (
          <>
            <path d="m12 17 0 5" />
            <path d="M9 10.76a2 2 0 0 1-1.11 1.79l-1.78.9A2 2 0 0 0 5 15.24V17h14v-1.76a2 2 0 0 0-1.11-1.79l-1.78-.9A2 2 0 0 1 15 10.76V6a1 1 0 0 0-1-1h-4a1 1 0 0 0-1 1v4.76Z" />
          </>
        )}
      </svg>
      <span className="rail-label">{pinned ? "Auto-hide" : "Pin sidebar"}</span>
    </button>
  );
}
