"use client";

import { useEffect, useState } from "react";
import { clearAllOfflineSnapshots } from "@/modules/events/offline-cache";

/**
 * Mendaftarkan Service Worker (/sw.js) untuk mode baca offline lapangan
 * serta menampilkan banner status hanya saat perangkat benar-benar offline.
 */
export function PwaRegister() {
  const [offline, setOffline] = useState(false);

  useEffect(() => {
    setOffline(!navigator.onLine);
    const onOffline = () => setOffline(true);
    const onOnline = () => setOffline(false);
    window.addEventListener("offline", onOffline);
    window.addEventListener("online", onOnline);

    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {
        // Abaikan jika browser memblokir pendaftaran SW (mis. mode incognito ketat).
      });
    }

    return () => {
      window.removeEventListener("offline", onOffline);
      window.removeEventListener("online", onOnline);
    };
  }, []);

  if (!offline) return null;

  return (
    <div className="offline-banner" role="status">
      <span>Sinyal terputus — mode baca offline siap digunakan untuk rundown &amp; pos tersimpan.</span>
      <a href="/offline.html" className="workspace-link">Buka arsip offline ↗</a>
    </div>
  );
}

/** Tombol Keluar yang sekaligus menghapus cache snapshot offline dari perangkat ini. */
export function LogoutForm({ action }: { action: () => Promise<void> }) {
  return (
    <form
      action={action}
      onSubmit={() => {
        if (typeof window !== "undefined") {
          clearAllOfflineSnapshots(window.localStorage);
        }
      }}
    >
      <button className="plain-button header-logout">Keluar</button>
    </form>
  );
}
