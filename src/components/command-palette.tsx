"use client";

import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { usePathname, useRouter } from "next/navigation";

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
};

function readWorkspaceNavScope(): WorkspaceNavScope {
  if (typeof document === "undefined") return { personal: false, hasMembers: false, hasFinance: false };
  const nav = document.querySelector("nav.rail-nav");
  if (!nav) return { personal: false, hasMembers: false, hasFinance: false };
  return {
    personal: nav.getAttribute("aria-label") === "Workspace personal",
    hasMembers: Boolean(nav.querySelector('a[href$="#anggota"]')),
    hasFinance: Boolean(nav.querySelector('a[href$="/finance"]')),
  };
}

function defaultWorkspaceItems(pathname: string | null, scope: WorkspaceNavScope): CommandItem[] {
  const match = pathname?.match(/^\/workspace\/([^/]+)/);
  const base = match ? `/workspace/${match[1]}` : null;
  if (!base) {
    return [{ id: "all", label: "Semua workspace", hint: "Daftar organisasi & personal", href: "/workspace" }];
  }
  if (scope.personal) {
    return [
      { id: "finance", label: "Keuangan", hint: "Saldo, ledger & catatan kas pribadi", href: `${base}/finance` },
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
    { id: "all", label: "Semua workspace", hint: "Pindah workspace lain", href: "/workspace" },
  ];
}

export function CommandPalette({ items }: { items?: CommandItem[] }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);
  const [scope, setScope] = useState<WorkspaceNavScope>({ personal: false, hasMembers: false, hasFinance: false });
  const [navigating, startTransition] = useTransition();
  const inputRef = useRef<HTMLInputElement>(null);
  const pathname = usePathname();
  const router = useRouter();

  const resolvedItems = useMemo(
    () => items ?? defaultWorkspaceItems(pathname, scope),
    [items, pathname, scope],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return resolvedItems;
    return resolvedItems.filter(
      (item) => item.label.toLowerCase().includes(q) || item.hint.toLowerCase().includes(q),
    );
  }, [query, resolvedItems]);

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
