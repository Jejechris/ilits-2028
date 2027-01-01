"use client";

import { useEffect, useId, useRef, useState } from "react";

export interface ActionDropdownItem {
  id: string;
  label: string;
  description?: string;
  disabled?: boolean;
  tone?: "default" | "danger";
  onSelect: () => void;
}

export interface ActionDropdownProps {
  /** Label tombol pemicu (mis. "Ekspor Data"). */
  label: string;
  /** Daftar opsi di dalam menu dropdown. */
  items: ActionDropdownItem[];
  /** Varian tombol pemicu. */
  variant?: "primary" | "secondary";
  /** Posisi alignment popover terhadap tombol. */
  align?: "left" | "right";
  disabled?: boolean;
  className?: string;
}

/**
 * Menu dropdown seragam untuk menyatukan aksi sekunder / ekspor (CSV, JSON, Markdown, Cetak)
 * agar header halaman tetap lega dan tidak dipenuhi deretan tombol.
 */
export function ActionDropdown({
  label,
  items,
  variant = "secondary",
  align = "right",
  disabled = false,
  className = "",
}: ActionDropdownProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const menuId = useId();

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
    <div className={`ui-action-dropdown ${className}`.trim()} ref={rootRef}>
      <button
        type="button"
        className={`${variant} ui-action-trigger`}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        disabled={disabled}
        onClick={() => setOpen((prev) => !prev)}
      >
        <span>{label}</span>
        <svg
          className="ui-action-chevron"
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
          role="menu"
          className={`ui-action-menu ui-action-menu-${align}`}
          aria-label={label}
        >
          {items.map((item) => (
            <button
              key={item.id}
              type="button"
              role="menuitem"
              disabled={item.disabled}
              data-tone={item.tone ?? "default"}
              className="ui-action-item"
              onClick={() => {
                setOpen(false);
                item.onSelect();
              }}
            >
              <strong>{item.label}</strong>
              {item.description && <span>{item.description}</span>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
