"use client";

import { useEffect, useState } from "react";
import { saveEventFieldSnapshot, type EventFieldSnapshot } from "@/modules/events/offline-cache";

/**
 * Menyimpan otomatis snapshot read-only (rundown, pos, VIP) ke localStorage perangkat
 * saat halaman Event Hub dibuka online agar tetap bisa dibaca ketika sinyal kampus drop.
 */
export function EventOfflineSync({ snapshot }: { snapshot: EventFieldSnapshot }) {
  const [savedLabel, setSavedLabel] = useState<string | null>(null);

  useEffect(() => {
    saveEventFieldSnapshot(window.localStorage, snapshot);
    try {
      const timeText = new Intl.DateTimeFormat("id-ID", {
        hour: "2-digit",
        minute: "2-digit",
        timeZone: "Asia/Jakarta",
      }).format(new Date(snapshot.savedAt));
      setSavedLabel(`Tersimpan offline · ${timeText} WIB`);
    } catch {
      setSavedLabel("Tersimpan offline");
    }
  }, [snapshot]);

  return (
    <div className="event-offline-pill">
      <span>{savedLabel ?? "Menyiapkan arsip offline…"}</span>
      <a href="/offline.html" className="workspace-link">Arsip offline ↗</a>
    </div>
  );
}
