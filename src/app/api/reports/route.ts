import { NextResponse } from "next/server";
import { resolveApiSession } from "@/modules/access/server";
import type { OrgPerformanceReport } from "@/modules/timeline/types";

const NO_STORE_HEADERS = { "Cache-Control": "private, no-store" };

function jsonResponse(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: NO_STORE_HEADERS });
}

function emptyReportResponse(): OrgPerformanceReport {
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

export async function GET() {
  const resolved = await resolveApiSession();
  if (!resolved.ok) {
    return jsonResponse({ error: resolved.error }, resolved.status);
  }

  const { data, error } = await resolved.supabase.rpc("org_performance_report");
  if (error) {
    if (error.code === "42501") {
      return jsonResponse({ error: error.message || "Akses ditolak." }, 403);
    }
    if (error.code === "P0001") {
      return jsonResponse({ error: error.message || "Permintaan laporan tidak valid." }, 400);
    }
    return jsonResponse({ error: "Laporan kinerja organisasi belum dapat dimuat." }, 500);
  }

  return jsonResponse(data ?? emptyReportResponse());
}
