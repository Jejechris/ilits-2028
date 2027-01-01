import { notFound, redirect } from "next/navigation";
import { PageHeader } from "@/components/ui/page-header";
import { can, positionLabels } from "@/modules/access/policy";
import { requireItsSession, requireWorkspace } from "@/modules/access/server";
import { resolveOpsTab } from "@/modules/navigation/phase5-helpers";
import type { HandoffSnapshot, OpsOverview } from "@/modules/ops/types";
import { OpsClient } from "./ops-client";
import "./ops.css";

const UUID_PATTERN = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

const EMPTY_OVERVIEW: OpsOverview = {
  forda: [],
  permits: [],
  sponsors: [],
  sponsor_incomes: [],
  venues: [],
  stakeholders: [],
  assistance_sessions: [],
  sub_events: [],
};

export default async function OpsPage({
  params,
  searchParams,
}: {
  params: Promise<{ workspaceId: string }>;
  searchParams: Promise<{ tab?: string }>;
}) {
  const [{ workspaceId }, query] = await Promise.all([params, searchParams]);
  if (!UUID_PATTERN.test(workspaceId)) notFound();

  const { supabase } = await requireItsSession();
  const [{ membership, name }, overviewRes] = await Promise.all([
    requireWorkspace(workspaceId),
    supabase.rpc("ops_overview", { p_workspace: workspaceId }),
  ]);
  if (membership.kind === "PERSONAL") redirect(`/workspace/${workspaceId}/finance`);
  if (!can(membership, workspaceId, "ops.read")) redirect(`/workspace/${workspaceId}`);

  const canWrite = can(membership, workspaceId, "ops.write");
  const canDelete = can(membership, workspaceId, "ops.delete");
  const canExport = can(membership, workspaceId, "handoff.export");

  const initialTab = resolveOpsTab(query.tab);

  const handoffRes = canExport && initialTab === "estafet"
    ? await supabase.rpc("handoff_snapshot", { p_workspace: workspaceId })
    : { data: null, error: null };

  const rawOverview = (overviewRes.data as OpsOverview | null) ?? EMPTY_OVERVIEW;
  const initialOverview: OpsOverview = canExport
    ? rawOverview
    : { ...rawOverview, sponsor_incomes: [] };

  return (
    <main id="konten" className="team page-surface" tabIndex={-1}>
      <PageHeader
        backHref={`/workspace/${workspaceId}`}
        backLabel={name}
        kicker={positionLabels[membership.position]}
        title="Koordinasi & Estafet"
        subtitle="Peta Forda 14 zona, matriks ruangan & cek AV LTE×SFS, stakeholder & asistensi HMD, perizinan & sponsor, hingga Paket Estafet ILITS 2029."
      />

      {overviewRes.error ? (
        <p role="alert" className="notice notice-error">Data koordinasi belum dapat dimuat.</p>
      ) : (
        <OpsClient
          workspaceId={workspaceId}
          initialOverview={initialOverview}
          initialHandoff={(handoffRes.data as HandoffSnapshot | null) ?? null}
          initialTab={initialTab}
          canWrite={canWrite}
          canDelete={canDelete}
          canExport={canExport}
        />
      )}
    </main>
  );
}
