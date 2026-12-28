import type { Metadata } from "next";
import { RouteLink } from "@/components/route-link";
import { requireItsSession } from "@/modules/access/server";
import type { ServiceRequestsListResponse } from "@/modules/requests/types";
import { RequestsClient } from "./requests-client";
import "./requests.css";

export const metadata: Metadata = {
  title: "Request Lintas Divisi — INI LHO ITS! 2028",
  description: "Kerangka pengajuan dan persetujuan kerja lintas divisi panitia INI LHO ITS! 2028.",
};

const UUID_PATTERN = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

const EMPTY_DATA: ServiceRequestsListResponse = {
  is_executive: false,
  units: [],
  my_workspaces: [],
  counts: {
    mine: 0,
    mine_active: 0,
    inbox: 0,
    inbox_pending: 0,
    all_org: 0,
  },
  requests: [],
};

export default async function WorkspaceRequestsPage({
  searchParams,
}: {
  searchParams: Promise<{ from?: string | string[] }>;
}) {
  const [{ supabase, user }, resolvedParams] = await Promise.all([
    requireItsSession(),
    searchParams,
  ]);

  const rawFrom = Array.isArray(resolvedParams.from) ? resolvedParams.from[0] : resolvedParams.from;
  const initialSourceWorkspaceId =
    typeof rawFrom === "string" && UUID_PATTERN.test(rawFrom.trim()) ? rawFrom.trim() : "";

  const { data, error } = await supabase.rpc("service_requests_list", {
    p_scope: "all",
  });

  const initialData: ServiceRequestsListResponse = data ?? EMPTY_DATA;

  return (
    <main id="konten" className="requests-page page-surface" tabIndex={-1}>
      <header className="requests-hero">
        <div className="requests-hero-top">
          <RouteLink href="/workspace" className="requests-back-link">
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
          <span className="requests-hero-badge">Kerangka Lintas Unit · SOP Ready</span>
        </div>

        <div className="requests-hero-main">
          <div className="requests-hero-copy">
            <h1>Request Lintas Divisi</h1>
            <p className="requests-hero-desc">
              Ajukan kebutuhan desain, publikasi, surat, logistik, dana usaha, dukungan acara, hingga IT antar-unit
              dalam satu alur teraudit. Persetujuan sepenuhnya menjadi wewenang pimpinan divisi atau sub-divisi tujuan.
            </p>
          </div>
          <nav className="requests-hero-nav" aria-label="Tautan cepat pusat organisasi">
            <RouteLink href="/workspace/announcements" className="requests-hero-link">
              Pengumuman Panitia ↗
            </RouteLink>
          </nav>
        </div>
      </header>

      {error ? (
        <p role="alert" className="notice notice-error">
          Daftar request lintas divisi belum dapat dimuat. Muat ulang halaman untuk mencoba lagi.
        </p>
      ) : (
        <RequestsClient
          currentUserId={user.id}
          initialData={initialData}
          initialSourceWorkspaceId={initialSourceWorkspaceId}
        />
      )}
    </main>
  );
}
