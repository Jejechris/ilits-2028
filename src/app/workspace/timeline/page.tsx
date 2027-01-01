import type { Metadata } from "next";
import { RouteLink } from "@/components/route-link";
import { PageHeader } from "@/components/ui/page-header";
import { requireItsSession } from "@/modules/access/server";
import type { CommandTimelineResponse } from "@/modules/timeline/types";
import { TimelineClient } from "./timeline-client";
import "./timeline.css";

export const metadata: Metadata = {
  title: "Timeline & Radar Beban — INI LHO ITS! 2028",
  description:
    "Radar beban kerja lintas divisi, deteksi pekan bentrok timeline, milestone gerbang Fase 1–5, dan peta kesiapan Forda nasional INI LHO ITS! 2028.",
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
      <PageHeader
        backHref="/workspace"
        backLabel="Kembali ke Workspace"
        kicker={initialData.is_executive ? "Command Radar · PO & BPH" : "Command Timeline · Lintas Divisi"}
        title="Timeline & Radar Beban"
        subtitle="Deteksi pekan bentrok lintas divisi, pantau beban kerja tiap unit, dan kawal Milestone Gerbang Fase 1–5."
        actions={
          <>
            <RouteLink href="/workspace/reports" className="secondary">
              Laporan Kinerja ↗
            </RouteLink>
            <RouteLink href="/workspace/requests" className="secondary">
              Request Divisi ↗
            </RouteLink>
          </>
        }
      />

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
