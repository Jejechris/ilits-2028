import { NextResponse } from "next/server";
import { resolveApiSession } from "@/modules/access/server";
import type { CommandTimelineResponse } from "@/modules/timeline/types";

const NO_STORE_HEADERS = { "Cache-Control": "private, no-store" };

function jsonResponse(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: NO_STORE_HEADERS });
}

function emptyTimelineResponse(): CommandTimelineResponse {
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

export async function GET() {
  const resolved = await resolveApiSession();
  if (!resolved.ok) {
    return jsonResponse({ error: resolved.error }, resolved.status);
  }

  const { data, error } = await resolved.supabase.rpc("org_command_timeline");
  if (error) {
    if (error.code === "42501") {
      return jsonResponse({ error: error.message || "Akses ditolak." }, 403);
    }
    if (error.code === "P0001") {
      return jsonResponse({ error: error.message || "Permintaan timeline tidak valid." }, 400);
    }
    return jsonResponse({ error: "Data timeline & radar beban kerja belum dapat dimuat." }, 500);
  }

  return jsonResponse(data ?? emptyTimelineResponse());
}
