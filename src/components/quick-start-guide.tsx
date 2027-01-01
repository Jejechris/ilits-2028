"use client";

import { useEffect, useState } from "react";
import { RouteLink } from "@/components/route-link";

const STORAGE_KEY = "ilits_quick_start_dismissed_v1";

/**
 * Kartu panduan cepat 30 detik yang dapat ditutup (state tersimpan di localStorage)
 * khusus untuk membantu Staff & Staff Ahli langsung tahu langkah awal operasional.
 */
export function QuickStartGuide({
  primaryWorkspaceId,
  primaryWorkspaceName,
}: {
  primaryWorkspaceId: string;
  primaryWorkspaceName: string;
}) {
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    try {
      if (window.localStorage.getItem(STORAGE_KEY) === "true") {
        setDismissed(true);
      }
    } catch {
      // Abaikan jika storage browser tidak tersedia
    }
  }, []);

  function handleDismiss() {
    setDismissed(true);
    try {
      window.localStorage.setItem(STORAGE_KEY, "true");
    } catch {
      // Abaikan jika storage browser tidak tersedia
    }
  }

  function handleReopen() {
    setDismissed(false);
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // Abaikan jika storage browser tidak tersedia
    }
  }

  if (dismissed) {
    return (
      <div className="quick-start-reopen">
        <button type="button" className="quick-start-reopen-btn" onClick={handleReopen}>
          Tampilkan panduan singkat 30 detik
        </button>
      </div>
    );
  }

  return (
    <section className="quick-start-card" aria-label="Panduan cepat panitia">
      <div className="quick-start-head">
        <div>
          <span className="quick-start-kicker">Panduan Cepat 30 Detik</span>
          <h2>Mulai kerja panitia dalam 3 langkah</h2>
        </div>
        <button
          type="button"
          className="quick-start-dismiss"
          onClick={handleDismiss}
        >
          Mengerti, tutup panduan
        </button>
      </div>

      <ol className="quick-start-steps">
        <li className="quick-start-step">
          <span className="quick-start-num" aria-hidden="true">1</span>
          <div className="quick-start-copy">
            <strong>Cek Pengumuman &amp; Konfirmasi Baca</strong>
            <p>Baca arahan resmi terbaru dari PO/BPH dan klik konfirmasi baca.</p>
            <RouteLink href="/workspace/announcements" className="quick-start-link">
              Buka Pengumuman →
            </RouteLink>
          </div>
        </li>
        <li className="quick-start-step">
          <span className="quick-start-num" aria-hidden="true">2</span>
          <div className="quick-start-copy">
            <strong>Presensi Rapat lewat Kode / QR</strong>
            <p>Scan QR atau masukkan kode 6-digit saat rapat dan isi jam luangmu.</p>
            <RouteLink href="/workspace/meetings" className="quick-start-link">
              Buka Rapat QR →
            </RouteLink>
          </div>
        </li>
        <li className="quick-start-step">
          <span className="quick-start-num" aria-hidden="true">3</span>
          <div className="quick-start-copy">
            <strong>Buka Unitmu untuk Rundown &amp; Dokumen</strong>
            <p>Akses jadwal lapangan, pos tugas, dan tautan Drive/Canva {primaryWorkspaceName}.</p>
            <RouteLink href={`/workspace/${primaryWorkspaceId}`} className="quick-start-link">
              Buka {primaryWorkspaceName} →
            </RouteLink>
          </div>
        </li>
      </ol>
    </section>
  );
}
