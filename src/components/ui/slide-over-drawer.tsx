"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";

export interface SlideOverDrawerProps {
  open: boolean;
  onClose: () => void;
  title: string;
  subtitle?: string;
  kicker?: string;
  size?: "md" | "lg";
  footer?: ReactNode;
  children: ReactNode;
}

/**
 * Panel geser samping (desktop) / bottom-sheet (mobile < 768px) yang ringan dan aksesibel.
 * Mendukung tutup via tombol Escape, klik backdrop, tombol tutup, serta mengunci scroll latar.
 */
export function SlideOverDrawer({
  open,
  onClose,
  title,
  subtitle,
  kicker,
  size = "md",
  footer,
  children,
}: SlideOverDrawerProps) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!open) return;
    previousFocusRef.current = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";

    const raf = window.requestAnimationFrame(() => {
      panelRef.current?.focus();
    });

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.stopPropagation();
        onClose();
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.cancelAnimationFrame(raf);
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKeyDown);
      previousFocusRef.current?.focus?.();
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="ui-drawer-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        ref={panelRef}
        className={`ui-drawer-panel ui-drawer-${size}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        <div className="ui-drawer-handle" aria-hidden="true" />
        <header className="ui-drawer-head">
          <div className="ui-drawer-head-copy">
            {kicker && <span className="ui-drawer-kicker">{kicker}</span>}
            <h2 id={titleId} className="ui-drawer-title">{title}</h2>
            {subtitle && <p className="ui-drawer-subtitle">{subtitle}</p>}
          </div>
          <button
            type="button"
            className="ui-drawer-close"
            onClick={onClose}
            aria-label={`Tutup ${title}`}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.1} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M18 6 6 18" />
              <path d="m6 6 12 12" />
            </svg>
            <span className="sr-only">Tutup</span>
          </button>
        </header>

        <div className="ui-drawer-body">{children}</div>

        {footer && <footer className="ui-drawer-foot">{footer}</footer>}
      </div>
    </div>
  );
}
