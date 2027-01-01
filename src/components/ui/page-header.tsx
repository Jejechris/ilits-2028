"use client";

import type { ReactNode } from "react";
import { RouteLink } from "@/components/route-link";

export interface PageHeaderProps {
  /** Tautan kembali opsional di atas judul utama. */
  backHref?: string;
  backLabel?: string;
  /** Label kecil di atas judul (mis. nama modul / status akses). */
  kicker?: ReactNode;
  /** Judul halaman utama (selalu dirender sebagai <h1> agar memenuhi invarian a11y). */
  title: ReactNode;
  /** Deskripsi ringkas 1 kalimat di bawah judul. */
  subtitle?: ReactNode;
  /** Slot aksi utama (1 Primary CTA) dan opsional ActionDropdown. */
  actions?: ReactNode;
  /** Kelas tambahan bila perlu integrasi dengan style halaman spesifik. */
  className?: string;
}

/**
 * Header halaman standar lintas 13 modul ILITS 2028.
 * Menjaga hirarki judul `h1` tetap tegas, tenang, dan tidak penuh tombol berserakan.
 */
export function PageHeader({
  backHref,
  backLabel = "Kembali",
  kicker,
  title,
  subtitle,
  actions,
  className = "",
}: PageHeaderProps) {
  return (
    <header className={`ui-page-header ${className}`.trim()}>
      {(backHref || kicker) && (
        <div className="ui-page-header-top">
          {backHref && (
            <RouteLink href={backHref} className="ui-page-back">
              <svg
                width="15"
                height="15"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="m15 18-6-6 6-6" />
              </svg>
              <span>{backLabel}</span>
            </RouteLink>
          )}
          {kicker && <span className="ui-page-kicker">{kicker}</span>}
        </div>
      )}

      <div className="ui-page-header-main">
        <div className="ui-page-header-copy">
          <h1>{title}</h1>
          {subtitle && <p className="ui-page-subtitle">{subtitle}</p>}
        </div>
        {actions && <div className="ui-page-actions">{actions}</div>}
      </div>
    </header>
  );
}
