import type { Metadata } from "next";
import { RouteLink } from "@/components/route-link";
import { requireItsSession } from "@/modules/access/server";
import {
  normalizeCheckinCode,
  type MeetingAvailabilityMatrixResponse,
  type MeetingsListResponse,
} from "@/modules/meetings/types";
import { MeetingsClient } from "./meetings-client";
import "./meetings.css";

export const metadata: Metadata = {
  title: "Rapat QR & Notulensi — INI LHO ITS! 2028",
  description:
    "Presensi rapat cepat dengan kode 6 karakter & QR Code, rekap kehadiran terverifikasi NRP, serta notulensi dan tindak lanjut terhubung ke Request Lintas Divisi.",
};

const EMPTY_MEETINGS: MeetingsListResponse = {
  manageable_workspaces: [],
  meetings: [],
};

const EMPTY_AVAILABILITY: MeetingAvailabilityMatrixResponse = {
  active_workspace_id: null,
  can_view_heatmap: false,
  workspaces: [],
  my_slots: [],
  respondent_count: 0,
  respondents: [],
  heatmap: [],
};

export default async function WorkspaceMeetingsPage({
  searchParams,
}: {
  searchParams: Promise<{ checkin?: string | string[] }>;
}) {
  const [{ supabase, user }, resolvedParams] = await Promise.all([
    requireItsSession(),
    searchParams,
  ]);

  const rawCheckin = Array.isArray(resolvedParams.checkin)
    ? resolvedParams.checkin[0]
    : resolvedParams.checkin;
  const initialCheckinCode =
    typeof rawCheckin === "string" ? normalizeCheckinCode(rawCheckin) : "";

  const [{ data, error }, availabilityResult] = await Promise.all([
    supabase.rpc("meetings_list", { p_limit: 40 }),
    supabase.rpc("meeting_availability_matrix", { p_workspace: null }),
  ]);
  const initialData: MeetingsListResponse = data ?? EMPTY_MEETINGS;
  const initialAvailability: MeetingAvailabilityMatrixResponse =
    availabilityResult.data ?? EMPTY_AVAILABILITY;

  const manageableCount = initialData.manageable_workspaces.length;
  const accessScopeLabel =
    manageableCount > 0
      ? `Pengelola Rapat · ${manageableCount} Unit`
      : "Panitia · Presensi & Baca Notulensi";

  return (
    <main id="konten" className="meetings-page page-surface" tabIndex={-1}>
      <header className="meetings-hero">
        <div className="meetings-hero-main">
          <div className="meetings-hero-nav">
            <RouteLink href="/workspace" className="meetings-back-link">
              <svg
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
            <span className="meetings-eyebrow">Presensi QR &amp; Notulensi · ILITS 2028</span>
          </div>

          <h1>Rapat QR &amp; Notulensi</h1>
          <p className="meetings-hero-desc">
            Catat kehadiran rapat panitia lewat pemindaian QR atau kode 6 karakter, dokumentasikan notulensi bersama,
            dan ubah tindak lanjut rapat menjadi Request Lintas Divisi dalam 1 klik.
          </p>
        </div>

        <div className="meetings-hero-aside">
          {!error && (
            <div className="meetings-access-box" aria-label="Cakupan akses rapat">
              <span className="meetings-access-label">Cakupan akses Anda</span>
              <strong className="meetings-access-value">{accessScopeLabel}</strong>
            </div>
          )}
          <RouteLink href="/workspace/requests" className="meetings-hero-link">
            <span>Request Lintas Divisi</span>
            <span aria-hidden="true">↗</span>
          </RouteLink>
        </div>
      </header>

      {error ? (
        <p role="alert" className="notice notice-error">
          Daftar rapat dan notulensi belum dapat dimuat. Muat ulang halaman untuk mencoba lagi.
        </p>
      ) : (
        <MeetingsClient
          initialData={initialData}
          initialAvailability={initialAvailability}
          initialCheckinCode={initialCheckinCode}
          currentUserId={user.id}
        />
      )}
    </main>
  );
}
