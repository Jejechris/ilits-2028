import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { RouteLink } from "@/components/route-link";
import { requireItsSession } from "@/modules/access/server";
import type { RecruitmentOverviewResponse } from "@/modules/recruitment/types";
import { RecruitmentClient } from "./recruitment-client";
import "./recruitment.css";

export const metadata: Metadata = {
  title: "Oprec & Penilaian Staff — INI LHO ITS! 2028",
  description:
    "Notulensi wawancara Open Recruitment staff terstruktur, ekspor CSV roster panitia, penilaian kinerja berkala internal pimpinan, dan shortlist Best Staff Farewell Party ILITS 2028.",
};

const EMPTY_OVERVIEW: RecruitmentOverviewResponse = {
  can_decide_oprec: false,
  can_evaluate_staff: false,
  is_executive: false,
  units: [],
  lgd_codes: [],
  candidates: [],
  evaluable_staff: [],
  evaluations: [],
  farewell_shortlist: [],
};

export default async function WorkspaceRecruitmentPage() {
  const { supabase } = await requireItsSession();
  const { data, error } = await supabase.rpc("recruitment_overview", {});

  // Isolasi bersih untuk Staff biasa agar tidak terlempar ke halaman error 500
  if (error?.code === "42501") {
    redirect("/workspace");
  }

  const initialData: RecruitmentOverviewResponse = data ?? EMPTY_OVERVIEW;

  const accessSummary = initialData.is_executive
    ? "PO/BPH · Penuh"
    : initialData.can_evaluate_staff
      ? "Pimpinan Unit · Oprec & Penilaian Staff"
      : "Staff Ahli · Pewawancara Oprec";

  return (
    <main id="konten" className="recruitment-page page-surface" tabIndex={-1}>
      <header className="recruitment-hero">
        <div className="recruitment-hero-main">
          <div className="recruitment-hero-nav">
            <RouteLink href="/workspace" className="recruitment-back-link">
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
            <span className="recruitment-eyebrow">Rekrutmen &amp; Apresiasi · ILITS 2028</span>
          </div>

          <h1>Oprec &amp; Penilaian Staff</h1>
          <p className="recruitment-hero-desc">
            Dokumentasikan notulensi wawancara Open Recruitment, rubrik penilaian kandidat, hingga evaluasi kinerja
            staff berkala sebagai rujukan objektif penetapan Best Staff &amp; Farewell Party.
          </p>
        </div>

        <div className="recruitment-hero-aside">
          {!error && (
            <div className="recruitment-access-box" aria-label="Ringkasan hak akses rekrutmen">
              <span className="recruitment-access-label">Hak akses Anda</span>
              <strong className="recruitment-access-value">{accessSummary}</strong>
              <span className="recruitment-access-meta">
                {initialData.units.length} unit organisasi dalam cakupan
              </span>
            </div>
          )}
          <RouteLink href="/workspace/meetings" className="recruitment-hero-link">
            <span>Rekap Rapat QR</span>
            <span aria-hidden="true">↗</span>
          </RouteLink>
        </div>
      </header>

      {error ? (
        <p role="alert" className="notice notice-error">
          Data Oprec dan penilaian staff belum dapat dimuat. Muat ulang halaman untuk mencoba lagi.
        </p>
      ) : (
        <RecruitmentClient initialData={initialData} />
      )}
    </main>
  );
}
