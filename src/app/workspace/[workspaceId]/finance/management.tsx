import { calendarDay, kindLabels, rupiah, statusLabels, type FinanceDetail } from "@/modules/finance/types";
import { amount, ChangeForm, day, Expand, name, selection } from "./forms";

export function Categories({ workspace, data, admin }: { workspace: string; data: FinanceDetail; admin: boolean }) {
  const kinds = Object.entries(kindLabels).map(([id, name]) => ({ id, name }));
  return (
    <section className="finance-stack">
      <h2>Kategori</h2>
      {admin && <Expand label="Tambah kategori">
        <ChangeForm workspace={workspace} action="CATEGORY_CREATE" fields={[name, selection("kind", "Jenis transaksi", kinds)]} />
      </Expand>}
      {admin && data.categories.length > 0 && <Expand label="Tambah subkategori">
        <ChangeForm workspace={workspace} action="DETAIL_CREATE" fields={[selection("category", "Kategori", data.categories), name]} />
      </Expand>}
      {data.categories.length ? <ul className="finance-list">
        {data.categories.map((category) => <li className="finance-row" key={category.id}>
          <div><strong>{category.name}</strong><p>{kindLabels[category.kind]}</p>
            {category.details.length > 0 && <p>Subkategori · {category.details.map((detail) => detail.name).join(", ")}</p>}
          </div>
        </li>)}
      </ul> : <p className="finance-empty">Belum ada kategori.</p>}
    </section>
  );
}

export function Budgets({ workspace, data, admin }: { workspace: string; data: FinanceDetail; admin: boolean }) {
  const eligible = data.categories.filter((item) => item.kind !== "INCOME");
  return (
    <section className="finance-stack">
      <h2>Anggaran</h2>
      {admin && eligible.length > 0 && <Expand label="Tambah anggaran">
        <ChangeForm workspace={workspace} action="BUDGET_CREATE" fields={[
          name, selection("category", "Kategori anggaran", eligible), amount,
          { name: "start", label: "Tanggal mulai", type: "date" },
          { name: "end", label: "Tanggal akhir", type: "date" },
        ]} />
      </Expand>}
      {admin && eligible.length === 0 && <p className="finance-empty">Buat kategori pengeluaran atau simpanan terlebih dulu.</p>}
      {admin && data.budgets.length > 1 && <Expand label="Transfer limit">
        <ChangeForm workspace={workspace} action="BUDGET_TRANSFER" fields={[
          selection("source", "Anggaran asal", data.budgets), selection("destination", "Anggaran tujuan", data.budgets), amount,
        ]} />
      </Expand>}
      {data.budgets.length ? <ul className="finance-list">
        {data.budgets.map((budget) => <li className="finance-row" key={budget.id}>
          <div><strong>{budget.name}</strong><p>{budget.category} · {calendarDay(budget.start_day)}–{calendarDay(budget.end_day)}</p></div>
          <div className="finance-row-values"><strong>{rupiah(budget.realized)} / {rupiah(budget.amount)}</strong><p>Realisasi / limit</p></div>
        </li>)}
      </ul> : <p className="finance-empty">Belum ada anggaran.</p>}
    </section>
  );
}

export function Goals({ workspace, data, admin }: { workspace: string; data: FinanceDetail; admin: boolean }) {
  return (
    <section className="finance-stack">
      <h2>Target simpanan</h2>
      {admin && <Expand label="Tambah target">
        <ChangeForm workspace={workspace} action="GOAL_CREATE" fields={[
          name, amount, { name: "target_day", label: "Tanggal target (opsional)", type: "date", required: false },
        ]} />
      </Expand>}
      {data.goals.length ? <ul className="finance-list">
        {data.goals.map((goal) => <li className="finance-row" key={goal.id}>
          <div><strong>{goal.name}</strong>{goal.target_day && <p>{calendarDay(goal.target_day)}</p>}</div>
          <div className="finance-row-values"><strong>{rupiah(goal.collected)} / {rupiah(goal.amount)}</strong><p>Terkumpul / target</p></div>
        </li>)}
      </ul> : <p className="finance-empty">Belum ada target simpanan.</p>}
    </section>
  );
}

export function Dues({ workspace, data, admin }: { workspace: string; data: FinanceDetail; admin: boolean }) {
  const income = data.categories.filter(({ kind }) => kind === "INCOME");
  return (
    <section className="finance-stack">
      <h2>Iuran</h2>
      {admin && income.length > 0 && <Expand label="Buat iuran">
        <ChangeForm workspace={workspace} action="DUES_CREATE" fields={[
          name, selection("category", "Kategori pemasukan", income), { ...amount, label: "Nominal per peserta (Rp)" },
          { name: "due_day", label: "Jatuh tempo (opsional)", type: "date", required: false },
          { name: "members", label: "Peserta", type: "checkboxes", options: data.members.map(({ id, label }) => ({ id, name: label })) },
        ]} />
      </Expand>}
      {admin && income.length === 0 && <p className="finance-empty">Buat kategori pemasukan terlebih dulu.</p>}
      {data.dues.length ? <ul className="finance-list">
        {data.dues.map((due) => <li className="ledger-entry" key={due.id}>
          <div className="ledger-line">
            <div><strong>{due.name}</strong><p>{due.due_day ? `Jatuh tempo ${calendarDay(due.due_day)}` : "Tanpa jatuh tempo"}</p></div>
            <div className="ledger-value"><strong>{rupiah(due.amount)}</strong><span>{due.paid}/{due.participants} lunas</span></div>
          </div>
          <Expand label="Status peserta">
            <ul className="finance-shares">{due.shares.map((share) => <li key={share.member}>
              <div><strong>{share.label}</strong><span>{share.status === "BELUM" ? "Belum lunas" : share.status === "APPROVED" ? "Lunas" : statusLabels.PENDING}</span></div>
              {admin && share.status === "BELUM" && <Expand label="Catat pembayaran">
                <ChangeForm workspace={workspace} action="DUES_PAYMENT" fields={[day]}
                  hidden={{ dues: due.id, member: share.member }} compact />
              </Expand>}
            </li>)}</ul>
          </Expand>
        </li>)}
      </ul> : <p className="finance-empty">Belum ada iuran.</p>}
    </section>
  );
}
