import type { Metadata } from "next";
import { RouteLink } from "@/components/route-link";
import { requireItsSession } from "@/modules/access/server";
import type { CommandTimelineResponse } from "@/modules/timeline/types";
import { TimelineClient } from "./timeline-client";
import "./timeline.css";

export const metadata: Metadata = {
  title: "Timeline & Radar Beban — INI LHO ITS! 2028",
  description:
    "Radar beban kerja lintas divisi, deteksi pekan bentrok timeline, dan peta kesiapan Forda nasional INI LHO ITS! 2028.",
};

function makeEmptyTimeline(): CommandTimelineResponse {
  const now = new Date();
  return {
    generated_at: now.toISOString(),
    today: new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(now),
    is_executive: false,
    units_workload: [],
    timeline_items: [],
    forda_regions: [],
  };
}

export default async function WorkspaceTimelinePage() {
  const { supabase } = await requireItsSession();
  const { data, error } = await supabase.rpc("org_command_timeline");

  const initialData: CommandTimelineResponse = data ?? makeEmptyTimeline();

  return (
    <main id="konten" className="timeline-page page-surface" tabIndex={-1}>
      <header className="timeline-hero">
        <div className="timeline-hero-top">
          <RouteLink href="/workspace" className="timeline-back-link">
            <svg
              width="16"
              height="16"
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
            <span>Kembali ke Workspace</span>
          </RouteLink>
          <span className="timeline-hero-badge">
            {initialData.is_executive ? "Command Radar · PO & BPH" : "Command Timeline · Lintas Divisi"}
          </span>
        </div>

        <div className="timeline-hero-main">
          <div className="timeline-hero-copy">
            <h1>Timeline &amp; Radar Beban</h1>
            <p className="timeline-hero-desc">
              Deteksi dini pekan bentrok lintas divisi, pantau tingkat beban kerja tiap unit organisasi, dan telusuri
              kesiapan seluruh korwil Forum Daerah secara real-time dalam satu layar kendali.
            </p>
          </div>
          <nav className="timeline-hero-nav" aria-label="Navigasi cepat modul kendali">
            <RouteLink href="/workspace/reports" className="timeline-hero-link">
              Laporan Kinerja ↗
            </RouteLink>
            <RouteLink href="/workspace/requests" className="timeline-hero-link">
              Request Divisi ↗
            </RouteLink>
          </nav>
        </div>
      </header>

      {error ? (
        <p role="alert" className="notice notice-error">
          Data timeline dan radar beban kerja belum dapat dimuat. Muat ulang halaman untuk mencoba lagi.
        </p>
      ) : (
        <TimelineClient initialData={initialData} />
      )}
    </main>
  );
}
