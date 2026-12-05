import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { can, isItsEmail, positionLabels, type Membership } from "@/modules/access/policy";
import { calendarDay, kindLabels, rupiah, statusLabels, type EntryStatus, type FinanceDetail } from "@/modules/finance/types";
import { Budgets, Categories, Dues, Goals } from "./management";
import { Ledger } from "./ledger";
import "./finance.css";

const views = {
  transaksi: "Transaksi",
  anggaran: "Anggaran",
  target: "Target simpanan",
  iuran: "Iuran",
  kategori: "Kategori",
  laporan: "Laporan",
};

const monthLabel = new Intl.DateTimeFormat("id-ID", { month: "long", year: "numeric", timeZone: "Asia/Jakarta" });

function Report({ data }: { data: FinanceDetail }) {
  return (
    <section className="finance-stack">
      <h2>Laporan kas</h2>
      <h3>Status transaksi</h3>
      <ul className="finance-list">
        {(Object.entries(statusLabels) as Array<[EntryStatus, string]>).map(([status, label]) => (
          <li className="finance-row" key={status}><span>{label}</span><strong>{data.status_counts[status] ?? 0}</strong></li>
        ))}
      </ul>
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
  searchParams: Promise<{ view?: string; page?: string }>;
}) {
  const [{ workspaceId }, query] = await Promise.all([params, searchParams]);
  if (!/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(workspaceId)) notFound();
  const supabase = await createSupabaseServerClient();
  if (!supabase) redirect("/login");
  const { data: { user } } = await supabase.auth.getUser();
  if (!user?.email_confirmed_at || !isItsEmail(user.email ?? "")) redirect("/login");

  const { data: member, error: accessError } = await supabase.from("workspace_members")
    .select("role, position, workspaces!inner(name)")
    .eq("workspace_id", workspaceId).eq("user_id", user.id)
    .maybeSingle<{ role: Membership["role"]; position: Membership["position"]; workspaces: { name: string } }>();
  if (accessError) throw new Error("Keanggotaan workspace belum dapat dimuat.");
  if (!member) notFound();

  const membership = { workspaceId, role: member.role, position: member.position };
  const showDetail = can(membership, workspaceId, "finance.detail");
  const admin = can(membership, workspaceId, "finance.approve");
  const view = query.view && Object.hasOwn(views, query.view) ? query.view as keyof typeof views : "transaksi";
  const page = view === "transaksi" && /^\d{1,5}$/.test(query.page ?? "") ? Number(query.page) : 0;
  const [summary, detail] = await Promise.all([
    supabase.rpc("finance_summary", { p_workspace: workspaceId }),
    showDetail ? supabase.rpc("finance_detail", { p_workspace: workspaceId, p_page: page }) : null,
  ]);

  return (
    <main className="finance">
      <header className="finance-header">
        <Link href="/workspace" className="finance-back">Semua workspace</Link>
        <h1>Keuangan</h1>
        <p>{member.workspaces.name} · {positionLabels[member.position]}</p>
      </header>
      {summary.data ? (
        <dl className="finance-summary" aria-label="Ringkasan kas">
          <div><dt>Total masuk</dt><dd>{rupiah(summary.data.income)}</dd></div>
          <div><dt>Total keluar</dt><dd>{rupiah(summary.data.outgoing)}</dd></div>
          <div><dt>Saldo berjalan</dt><dd>{rupiah(summary.data.balance)}</dd></div>
        </dl>
      ) : <p role="alert" className="error">Ringkasan kas belum dapat dimuat. Muat ulang halaman.</p>}
      {showDetail && <nav className="finance-tabs" aria-label="Modul keuangan">
        {Object.entries(views).map(([key, label]) => (
          <Link key={key} aria-current={key === view ? "page" : undefined} href={`?view=${key}`}>{label}</Link>
        ))}
      </nav>}
      {showDetail && !detail?.data && <p role="alert" className="error">Detail keuangan belum dapat dimuat. Muat ulang halaman.</p>}
      {detail?.data && (
        view === "anggaran" ? <Budgets workspace={workspaceId} data={detail.data} admin={admin} /> :
        view === "target" ? <Goals workspace={workspaceId} data={detail.data} admin={admin} /> :
        view === "iuran" ? <Dues workspace={workspaceId} data={detail.data} admin={admin} /> :
        view === "kategori" ? <Categories workspace={workspaceId} data={detail.data} admin={admin} /> :
        view === "laporan" ? <Report data={detail.data} /> :
        <Ledger workspace={workspaceId} data={detail.data} admin={admin} user={user.id} page={page} />
      )}
    </main>
  );
}
