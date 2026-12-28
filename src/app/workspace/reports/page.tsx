import type { Metadata } from "next";
import { RouteLink } from "@/components/route-link";
import { requireItsSession } from "@/modules/access/server";
import type { OrgPerformanceReport } from "@/modules/timeline/types";
import { ReportsClient } from "./reports-client";
import "./reports.css";

export const metadata: Metadata = {
  title: "Laporan Kinerja — INI LHO ITS! 2028",
  description:
    "Scorecard kinerja data riil, ketepatan SLA request lintas divisi, kesiapan Event Hub, tata kelola rapat, dan ekspor LPJ INI LHO ITS! 2028.",
};

function makeEmptyReport(): OrgPerformanceReport {
  const now = new Date();
  return {
    generated_at: now.toISOString(),
    today: new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(now),
    org_name: "ILITS 2028",
    is_executive: false,
    can_see_finance: false,
    requests: {
      total: 0,
      completed: 0,
      pending: 0,
      in_progress: 0,
      revision_requested: 0,
      rejected: 0,
      completion_rate: 0,
      on_time_rate: 100,
      revision_rate: 0,
      avg_turnaround_hours: 0,
      by_division: [],
      by_category: [],
    },
    meetings: {
      total_meetings: 0,
      total_checkins: 0,
      avg_attendees: 0,
      action_items_total: 0,
      action_items_done: 0,
    },
    forda: {
      total_regions: 0,
      permitted_regions: 0,
      permit_rate: 0,
      target_participants: 0,
      confirmed_participants: 0,
      participant_rate: 0,
      subsidy_disbursed: 0,
    },
    events: {
      total_sub_events: 0,
      stations_total: 0,
      stations_ready: 0,
      station_ready_rate: 0,
      tasks_total: 0,
      tasks_done: 0,
      avg_task_progress: 0,
    },
    permits: {
      total: 0,
      issued: 0,
      issued_rate: 0,
    },
    sponsors: {
      total: 0,
      completed: 0,
      completion_rate: 0,
    },
    finance: null,
  };
}

export default async function WorkspaceReportsPage() {
  const { supabase } = await requireItsSession();
  const { data, error } = await supabase.rpc("org_performance_report");

  const initialReport: OrgPerformanceReport = data ?? makeEmptyReport();

  return (
    <main id="konten" className="reports-page page-surface" tabIndex={-1}>
      <header className="reports-hero">
        <div className="reports-hero-top">
          <RouteLink href="/workspace" className="reports-back-link">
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
          <span className="reports-hero-badge">
            Bukti Eksekusi Data Riil · {initialReport.org_name}
          </span>
        </div>

        <div className="reports-hero-main">
          <div className="reports-hero-copy">
            <h1>Laporan Kinerja</h1>
            <p className="reports-hero-desc">
              Rekap otomatis berbasis transaksi dan eksekusi nyata — mengukur ketepatan SLA lintas divisi, kesiapan
              Event Hub, tata kelola rapat, progres Forda, perizinan 39 HMD, hingga kesiapan sponsor siap unduh untuk LPJ.
            </p>
          </div>
          <nav className="reports-hero-nav" aria-label="Tautan cepat modul analitik">
            <RouteLink href="/workspace/timeline" className="reports-hero-link">
              Timeline &amp; Radar ↗
            </RouteLink>
            <RouteLink href="/workspace/meetings" className="reports-hero-link">
              Rapat QR ↗
            </RouteLink>
          </nav>
        </div>
      </header>

      {error ? (
        <p role="alert" className="notice notice-error">
          Laporan kinerja organisasi belum dapat dimuat. Muat ulang halaman untuk mencoba lagi.
        </p>
      ) : (
        <ReportsClient initialReport={initialReport} />
      )}
    </main>
  );
}
