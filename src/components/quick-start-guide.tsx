"use client";

import { useEffect, useState } from "react";
import { RouteLink } from "@/components/route-link";
import type { HomeProfile } from "@/modules/navigation/nav-config";
import { buildQuickStartSteps } from "@/modules/navigation/phase5-helpers";

export const QUICK_START_STORAGE_KEY = "ilits_quick_start_dismissed_v1";
export const QUICK_START_OPEN_EVENT = "ilits:open-quick-start";

const PROFILE_TITLES: Record<HomeProfile, { kicker: string; heading: string }> = {
  STAFF: {
    kicker: "Panduan Cepat 30 Detik · Staff",
    heading: "Mulai kerja panitia dalam 3 langkah",
  },
  UNIT_LEADER: {
    kicker: "Panduan Cepat 30 Detik · Pimpinan Unit",
    heading: "Kendalikan ritme unitmu dalam 3 langkah",
  },
  EXECUTIVE: {
    kicker: "Panduan Cepat 30 Detik · PO & BPH",
    heading: "Pantau komando pusat ILITS 2028 dalam 3 langkah",
  },
};

/**
 * Kartu panduan cepat 30 detik yang dapat ditutup (state tersimpan di localStorage)
 * dan menampilkan 3 langkah yang disesuaikan spesifik untuk profil jabatan panitia.
 * Dapat dibuka kembali kapan saja lewat tombol "Lihat Panduan Cepat" di menu akun topbar.
 */
export function QuickStartGuide({
  profile = "STAFF",
  primaryWorkspaceId,
  primaryWorkspaceName,
  defaultCollapsed = false,
}: {
  profile?: HomeProfile;
  primaryWorkspaceId: string;
  primaryWorkspaceName: string;
  defaultCollapsed?: boolean;
}) {
  const [dismissed, setDismissed] = useState(defaultCollapsed);

  useEffect(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      if (params.get("guide") === "1") {
        window.localStorage.removeItem(QUICK_START_STORAGE_KEY);
        setDismissed(false);
      } else {
        const stored = window.localStorage.getItem(QUICK_START_STORAGE_KEY);
        if (stored === "true") {
          setDismissed(true);
        } else if (stored === "false") {
          setDismissed(false);
        }
      }
    } catch {
      // Abaikan jika storage browser tidak tersedia
    }

    function handleForceOpen() {
      try {
        window.localStorage.removeItem(QUICK_START_STORAGE_KEY);
      } catch {
        // Abaikan jika storage browser tidak tersedia
      }
      setDismissed(false);
    }

    window.addEventListener(QUICK_START_OPEN_EVENT, handleForceOpen);
    return () => window.removeEventListener(QUICK_START_OPEN_EVENT, handleForceOpen);
  }, []);

  function handleDismiss() {
    setDismissed(true);
    try {
      window.localStorage.setItem(QUICK_START_STORAGE_KEY, "true");
    } catch {
      // Abaikan jika storage browser tidak tersedia
    }
  }

  function handleReopen() {
    setDismissed(false);
    try {
      window.localStorage.setItem(QUICK_START_STORAGE_KEY, "false");
    } catch {
      // Abaikan jika storage browser tidak tersedia
    }
  }

  if (dismissed) {
    if (defaultCollapsed) return null;
    return (
      <div className="quick-start-reopen">
        <button type="button" className="quick-start-reopen-btn" onClick={handleReopen}>
          Tampilkan panduan singkat 30 detik
        </button>
      </div>
    );
  }

  const copy = PROFILE_TITLES[profile];
  const steps = buildQuickStartSteps(profile, primaryWorkspaceId, primaryWorkspaceName);

  return (
    <section className="quick-start-card" aria-label="Panduan cepat panitia">
      <div className="quick-start-head">
        <div>
          <span className="quick-start-kicker">{copy.kicker}</span>
          <h2>{copy.heading}</h2>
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
        {steps.map((step) => (
          <li key={step.number} className="quick-start-step">
            <span className="quick-start-num" aria-hidden="true">{step.number}</span>
            <div className="quick-start-copy">
              <strong>{step.title}</strong>
              <p>{step.description}</p>
              <RouteLink href={step.href} className="quick-start-link">
                {step.ctaLabel}
              </RouteLink>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
