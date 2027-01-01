import { redirect } from "next/navigation";
import { PageHeader } from "@/components/ui/page-header";
import { TabStripLinks } from "@/components/ui/tab-strip";
import { can, positionLabels } from "@/modules/access/policy";
import { requireWorkspace } from "@/modules/access/server";
import {
  calendarDay,
  kindLabels,
  rupiah,
  statusLabels,
  type DisbursementListResponse,
  type EntryStatus,
  type FinanceDetail,
  type Summary,
} from "@/modules/finance/types";
import { resolveFinanceView, type FinanceManageSubTab } from "@/modules/navigation/phase5-helpers";
import { CashflowOverview } from "./cashflow-overview";
import { DisbursementsPanel } from "./disbursements-panel";
import { Ledger } from "./ledger";
import { LpjExportActions } from "./lpj-export-button";
import { Budgets, Categories, Dues, Goals } from "./management";
import "./finance.css";

const EMPTY_DISBURSEMENTS: DisbursementListResponse = {
  can_verify: false,
  summary: {
    total_count: 0,
    active_count: 0,
    pending_spj_count: 0,
    settled_count: 0,
    total_planned_rab: "0",
    total_requested: "0",
    total_realized: "0",
    variance_rab_vs_realized: "0",
    by_sub_event: [],
  },
  items: [],
};

const monthLabel = new Intl.DateTimeFormat("id-ID", { month: "long", year: "numeric", timeZone: "Asia/Jakarta" });

function Report({
  workspaceName,
  summary,
  data,
  disbursements,
}: {
  workspaceName: string;
  summary: Summary | null;
  data: FinanceDetail;
  disbursements?: DisbursementListResponse | null;
}) {
  return (
    <section className="finance-stack">
      <div className="finance-section-head">
        <div>
          <h2>Laporan kas</h2>
          <p className="field-hint">Rekap status transaksi, komparasi RAB pesimis vs SPJ, arus kas bulanan, dan ekspor LPJ.</p>
        </div>
        {summary && (
          <LpjExportActions
            workspaceName={workspaceName}
            summary={summary}
            detail={data}
            disbursements={disbursements}
          />
        )}
      </div>
      <h3>Status transaksi</h3>
      <dl className="finance-report-stats">
        {(Object.entries(statusLabels) as Array<[EntryStatus, string]>).map(([status, label]) => (
          <div key={status} data-status={status}>
            <dt>{label}</dt>
            <dd>{data.status_counts[status] ?? 0}</dd>
          </div>
        ))}
      </dl>
      {disbursements && disbursements.summary.total_count > 0 && (
        <>
          <h3>Ringkasan Pengajuan Dana &amp; Komparasi RAB Pesimis</h3>
          <dl className="finance-report-stats">
            <div>
              <dt>RAB Pesimis</dt>
              <dd>{rupiah(disbursements.summary.total_planned_rab)}</dd>
            </div>
            <div>
              <dt>Diajukan</dt>
              <dd>{rupiah(disbursements.summary.total_requested)}</dd>
            </div>
            <div data-status="APPROVED">
              <dt>Realisasi SPJ</dt>
              <dd>{rupiah(disbursements.summary.total_realized)}</dd>
            </div>
            <div data-status={disbursements.summary.variance_rab_vs_realized.startsWith("-") ? "REJECTED" : "APPROVED"}>
              <dt>Selisih RAB</dt>
              <dd>{rupiah(disbursements.summary.variance_rab_vs_realized)}</dd>
            </div>
          </dl>
        </>
      )}
      <h3>Arus kas bulanan</h3>
      {data.monthly.length ? <ul className="finance-list">
        {data.monthly.map(({ month, income, outgoing, balance }) => (
          <li className="finance-row" key={month}>
            <strong>{monthLabel.format(new Date(`${month}-01`))}</strong>
            <div className="finance-row-values">
              <strong>{rupiah(balance)}</strong><p>Masuk {rupiah(income)} · Keluar {rupiah(outgoing)}</p>
            </div>
          </li>
        ))}
      </ul> : <p className="finance-empty">Arus kas muncul setelah transaksi disetujui.</p>}
      <h3>Realisasi per kategori</h3>
      {data.categories.length ? <ul className="finance-list">
        {data.categories.map((category) => (
          <li className="finance-row" key={category.id}>
            <div><strong>{category.name}</strong><p>{kindLabels[category.kind]}</p></div>
            <strong>{rupiah(category.approved_total)}</strong>
          </li>
        ))}
      </ul> : <p className="finance-empty">Belum ada kategori.</p>}
      <h3>Pengeluaran di atas rata-rata</h3>
      {data.above_average.length ? <ul className="finance-list">
        {data.above_average.map((item) => <li className="finance-row" key={item.id}>
          <div><strong>{item.note}</strong><p>{calendarDay(item.day)}</p></div>
          <strong>{rupiah(item.amount)}</strong>
        </li>)}
      </ul> : <p className="finance-empty">Belum ada pengeluaran yang melampaui rata-rata.</p>}
    </section>
  );
}

export default async function FinancePage({ params, searchParams }: {
  params: Promise<{ workspaceId: string }>;
  searchParams: Promise<{ view?: string; page?: string; form?: string }>;
}) {
  const [{ workspaceId }, query] = await Promise.all([params, searchParams]);
  const { supabase, user, membership, name } = await requireWorkspace(workspaceId);
  if (!can(membership, workspaceId, "finance.summary")) redirect(`/workspace/${workspaceId}`);
  const showDetail = can(membership, workspaceId, "finance.detail");
  const admin = can(membership, workspaceId, "finance.configure");
  const personal = membership.kind === "PERSONAL";

  const resolved = resolveFinanceView(query.view, personal);
  const mainTab = personal && resolved.mainTab === "pengajuan" ? "ringkasan" : resolved.mainTab;
  const subTab: FinanceManageSubTab = resolved.subTab;
  const page = mainTab === "transaksi" && /^\d{1,5}$/.test(query.page ?? "") ? Number(query.page) : 0;
  const loadDisbursements =
    showDetail && !personal && (mainTab === "pengajuan" || (mainTab === "laporan" && subTab === "laporan"));

  const [summary, detail, disbursements] = await Promise.all([
    supabase.rpc("finance_summary", { p_workspace: workspaceId }),
    showDetail ? supabase.rpc("finance_detail", { p_workspace: workspaceId, p_page: page }) : null,
    loadDisbursements ? supabase.rpc("finance_disbursement_list", { p_workspace: workspaceId }) : null,
  ]);

  const pendingCount = detail?.data?.status_counts?.PENDING ?? 0;

  const primaryTabs = [
    {
      id: "ringkasan",
      label: "Ringkasan Kas",
      href: "?view=ringkasan",
      badge: pendingCount > 0 ? pendingCount : undefined,
      urgent: pendingCount > 0,
    },
    {
      id: "transaksi",
      label: "Buku Kas & Approval",
      href: "?view=transaksi",
    },
    ...(!personal
      ? [
          {
            id: "pengajuan",
            label: "Pengajuan Dana & SPJ",
            href: "?view=pengajuan",
          },
        ]
      : []),
    {
      id: "laporan",
      label: "Anggaran, Iuran & LPJ",
      href: "?view=laporan",
    },
  ];

  const manageSubTabs = [
    { id: "laporan", label: "Laporan & LPJ", href: "?view=laporan" },
    { id: "anggaran", label: "Anggaran", href: "?view=anggaran" },
    { id: "target", label: "Target simpanan", href: "?view=target" },
    ...(!personal ? [{ id: "iuran", label: "Iuran", href: "?view=iuran" }] : []),
    { id: "kategori", label: "Kategori", href: "?view=kategori" },
  ];

  return (
    <main id="konten" className="finance page-surface" tabIndex={-1}>
      <PageHeader
        backHref={personal ? "/workspace" : `/workspace/${workspaceId}`}
        backLabel={personal ? "Semua workspace" : "Beranda workspace"}
        kicker={positionLabels[membership.position]}
        title="Keuangan"
        subtitle={`${name} · Pencatatan kas transparan, verifikasi maker-checker, siklus dana SPJ, dan ekspor LPJ.`}
      />

      {summary.data ? (
        <dl className="finance-summary" aria-label="Ringkasan kas">
          <div className="finance-balance"><dt>Saldo berjalan</dt><dd>{rupiah(summary.data.balance)}</dd></div>
          <div><dt>Total masuk</dt><dd>{rupiah(summary.data.income)}</dd></div>
          <div><dt>Total keluar</dt><dd>{rupiah(summary.data.outgoing)}</dd></div>
        </dl>
      ) : <p role="alert" className="error">Ringkasan kas belum dapat dimuat. Muat ulang halaman.</p>}

      {showDetail && (
        <TabStripLinks
          ariaLabel="Modul keuangan"
          activeId={mainTab}
          tabs={primaryTabs}
        />
      )}

      {showDetail && !detail?.data && (
        <p role="alert" className="error">Detail keuangan belum dapat dimuat. Muat ulang halaman.</p>
      )}

      {detail?.data && (
        mainTab === "ringkasan" ? (
          <CashflowOverview
            workspace={workspaceId}
            data={detail.data}
            user={user.id}
            admin={admin}
            personal={personal}
          />
        ) : mainTab === "transaksi" ? (
          <Ledger
            workspace={workspaceId}
            data={detail.data}
            admin={admin}
            personal={personal}
            user={user.id}
            page={page}
            showForm={query.form === "pengajuan"}
          />
        ) : mainTab === "pengajuan" ? (
          <DisbursementsPanel
            workspaceId={workspaceId}
            initialData={disbursements?.data ?? EMPTY_DISBURSEMENTS}
            budgets={detail.data.budgets}
            admin={admin}
          />
        ) : (
          <div className="finance-stack">
            <TabStripLinks
              ariaLabel="Sub-bagian anggaran, iuran, dan LPJ"
              activeId={subTab}
              tabs={manageSubTabs}
            />
            {subTab === "anggaran" ? (
              <Budgets workspace={workspaceId} data={detail.data} admin={admin} />
            ) : subTab === "target" ? (
              <Goals workspace={workspaceId} data={detail.data} admin={admin} />
            ) : subTab === "iuran" ? (
              <Dues workspace={workspaceId} data={detail.data} admin={admin} />
            ) : subTab === "kategori" ? (
              <Categories workspace={workspaceId} data={detail.data} admin={admin} />
            ) : (
              <Report
                workspaceName={name}
                summary={summary.data}
                data={detail.data}
                disbursements={disbursements?.data ?? null}
              />
            )}
          </div>
        )
      )}
    </main>
  );
}
