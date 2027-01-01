"use client";

import { useEffect, useState, type ReactNode } from "react";
import { SlideOverDrawer } from "@/components/ui/slide-over-drawer";

export const FINANCE_FORM_SAVED_EVENT = "ilits:finance-form-saved";

export interface FinanceDrawerButtonProps {
  /** Label tombol pemicu drawer. */
  triggerLabel: string;
  /** Varian tombol pemicu. */
  variant?: "primary" | "secondary";
  /** Kicker kecil di header drawer. */
  kicker?: string;
  /** Judul drawer. */
  title: string;
  /** Subjudul ringkas drawer. */
  subtitle?: string;
  /** Buka otomatis saat render awal (mis. `?form=pengajuan`). */
  initialOpen?: boolean;
  size?: "md" | "lg";
  children: ReactNode;
}

/**
 * Tombol pemicu SlideOverDrawer untuk formulir keuangan (transaksi, anggaran, kategori, iuran).
 * Menutup drawer otomatis begitu FinanceForm berhasil menyimpan perubahan.
 */
export function FinanceDrawerButton({
  triggerLabel,
  variant = "primary",
  kicker = "Keuangan Unit",
  title,
  subtitle,
  initialOpen = false,
  size = "md",
  children,
}: FinanceDrawerButtonProps) {
  const [open, setOpen] = useState(initialOpen);

  useEffect(() => {
    if (!open) return;
    function handleSaved() {
      setOpen(false);
    }
    window.addEventListener(FINANCE_FORM_SAVED_EVENT, handleSaved);
    return () => window.removeEventListener(FINANCE_FORM_SAVED_EVENT, handleSaved);
  }, [open]);

  return (
    <>
      <button type="button" className={variant} onClick={() => setOpen(true)}>
        {triggerLabel}
      </button>
      <SlideOverDrawer
        open={open}
        onClose={() => setOpen(false)}
        kicker={kicker}
        title={title}
        subtitle={subtitle}
        size={size}
      >
        {children}
      </SlideOverDrawer>
    </>
  );
}
