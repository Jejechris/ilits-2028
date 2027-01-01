"use client";

import { useEffect, useState, type ReactNode } from "react";
import { SlideOverDrawer } from "@/components/ui/slide-over-drawer";

/**
 * Tombol pemicu SlideOverDrawer untuk membungkus form Server Component di Event Hub
 * (Agenda Rundown, Pos Lapangan, Tugas, VIP, Tanggal Acara). Otomatis menutup saat form
 * memancarkan event `ilits:event-form-saved`.
 */
export function EventDrawerTrigger({
  buttonLabel,
  drawerTitle,
  drawerSubtitle,
  kicker,
  variant = "secondary",
  size = "md",
  defaultOpen = false,
  children,
}: {
  buttonLabel: string;
  drawerTitle: string;
  drawerSubtitle?: string;
  kicker?: string;
  variant?: "primary" | "secondary" | "quiet";
  size?: "md" | "lg";
  defaultOpen?: boolean;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);

  useEffect(() => {
    if (!open) return;
    function handleSaved() {
      setOpen(false);
    }
    window.addEventListener("ilits:event-form-saved", handleSaved);
    return () => window.removeEventListener("ilits:event-form-saved", handleSaved);
  }, [open]);

  const btnClass =
    variant === "primary"
      ? "primary event-drawer-btn"
      : variant === "quiet"
        ? "secondary event-drawer-btn event-drawer-btn-quiet"
        : "secondary event-drawer-btn";

  return (
    <>
      <button type="button" className={btnClass} onClick={() => setOpen(true)}>
        {buttonLabel}
      </button>

      <SlideOverDrawer
        open={open}
        onClose={() => setOpen(false)}
        kicker={kicker}
        title={drawerTitle}
        subtitle={drawerSubtitle}
        size={size}
      >
        {children}
      </SlideOverDrawer>
    </>
  );
}
