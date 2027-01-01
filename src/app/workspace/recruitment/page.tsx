import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { RouteLink } from "@/components/route-link";
import { PageHeader } from "@/components/ui/page-header";
import { requireItsSession } from "@/modules/access/server";
import type { RecruitmentOverviewResponse } from "@/modules/recruitment/types";
import { RecruitmentClient } from "./recruitment-client";
import "./recruitment.css";

export const metadata: Metadata = {
  title: "Oprec & Penilaian Staff — INI LHO ITS! 2028",
  description:
    "Pipeline 4 tahap Open Recruitment staff, bank kode LGD rubrik 1–4, sidang perebutan & onboarding, penilaian berkala staff, dan shortlist Farewell Party ILITS 2028.",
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
    ? `PO/BPH · Penuh (${initialData.units.length} unit)`
    : initialData.can_evaluate_staff
      ? `Pimpinan Unit · Oprec & Penilaian (${initialData.units.length} unit)`
      : `Staff Ahli · Pewawancara Oprec (${initialData.units.length} unit)`;

  return (
    <main id="konten" className="recruitment-page page-surface" tabIndex={-1}>
      <PageHeader
        backHref="/workspace"
        backLabel="Kembali ke Workspace"
        kicker={accessSummary}
        title="Oprec & Penilaian Staff"
        subtitle="Alur 4 tahap dari Screening Berkas, Interview & Kode LGD, Sidang Perebutan & Fiksasi, hingga Penilaian Staff & Farewell Party."
        actions={
          <RouteLink href="/workspace/meetings" className="secondary">
            Rekap Rapat QR ↗
          </RouteLink>
        }
      />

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
