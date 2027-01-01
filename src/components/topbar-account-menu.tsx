"use client";

import { useEffect, useId, useRef, useState } from "react";
import { LogoutForm } from "@/components/pwa-register";
import { RouteLink } from "@/components/route-link";
import { getFirstName, getInitials } from "@/modules/navigation/nav-config";

export interface TopbarAccountMenuProps {
  fullName: string | null;
  username: string | null;
  positionLabel: string | null;
  logoutAction: () => Promise<void>;
}

/**
 * Menu akun ringkas di pojok kanan topbar (menggantikan deretan badge & tombol teks berjejer).
 * Menyediakan akses cepat ke `Akun & Password` serta `Keluar` yang ramah keyboard & screen reader.
 */
export function TopbarAccountMenu({
  fullName,
  username,
  positionLabel,
  logoutAction,
}: TopbarAccountMenuProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

  const initials = getInitials(fullName, username);
  const shortName = getFirstName(fullName, username);

  useEffect(() => {
    if (!open) return;

    function handlePointerDown(event: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
      }
    }

    document.addEventListener("mousedown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  return (
    <div className="account-menu" ref={rootRef}>
      <button
        type="button"
        className="account-trigger"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        aria-label="Menu akun dan keluar"
        onClick={() => setOpen((prev) => !prev)}
      >
        <span className="account-avatar" aria-hidden="true">{initials}</span>
        <span className="account-trigger-name">{shortName}</span>
        <svg
          className="account-chevron"
          data-open={open ? "true" : "false"}
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden="true"
        >
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>

      {open && (
        <div
          id={menuId}
          className="account-popover"
          role="menu"
          aria-label="Pengaturan akun panitia"
        >
          <div className="account-popover-head">
            <div className="account-popover-identity">
              <strong className="account-popover-name">
                {fullName || (username ? `@${username}` : "Panitia ITS")}
              </strong>
              {username && <span className="account-popover-user">@{username}</span>}
            </div>
            <div className="account-popover-badges">
              <span className="account-verified-badge">
                <span className="status-dot" aria-hidden="true" />
                ITS Terverifikasi
              </span>
              {positionLabel && <span className="account-role-badge">{positionLabel}</span>}
            </div>
          </div>

          <div className="account-popover-actions">
            <RouteLink
              href="/setup-password"
              className="account-popover-link"
              role="menuitem"
              onClick={() => setOpen(false)}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.85} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="12" cy="8" r="4" />
                <path d="M5 20a7 7 0 0 1 14 0" />
              </svg>
              <span>Akun &amp; Password</span>
            </RouteLink>
            <div className="account-popover-divider" role="separator" />
            <div className="account-popover-logout" role="menuitem">
              <LogoutForm action={logoutAction} />
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
