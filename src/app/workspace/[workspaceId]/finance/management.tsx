import { calendarDay, kindLabels, rupiah, statusLabels, type FinanceAction, type FinanceDetail, type Named } from "@/modules/finance/types";
import { amount, ChangeForm, day, Expand, name, selection } from "./forms";

function CategorySettings({ workspace, item, rename, archive }: {
  workspace: string; item: Named & { archived: boolean }; rename: FinanceAction; archive: FinanceAction;
}) {
  return (
    <Expand label={`Kelola ${item.name}`}>
      <ChangeForm workspace={workspace} action={rename} hidden={{ id: item.id }} fields={[{ ...name, defaultValue: item.name }]} compact />
      {!item.archived && <ChangeForm workspace={workspace} action={archive} hidden={{ id: item.id }} compact />}
    </Expand>
  );
}

export function Categories({ workspace, data, admin }: { workspace: string; data: FinanceDetail; admin: boolean }) {
  const kinds = Object.entries(kindLabels).map(([id, name]) => ({ id, name }));
  const active = data.categories.filter((item) => !item.archived);
  return (
    <section className="finance-stack">
      <h2>Kategori</h2>
      {admin && <Expand label="Tambah kategori">
        <ChangeForm workspace={workspace} action="CATEGORY_CREATE" fields={[name, selection("kind", "Jenis transaksi", kinds)]} />
      </Expand>}
      {admin && active.length > 0 && <Expand label="Tambah subkategori">
        <ChangeForm workspace={workspace} action="DETAIL_CREATE" fields={[selection("category", "Kategori", active), name]} />
      </Expand>}
      {data.categories.length ? <ul className="finance-list">
        {data.categories.map((category) => <li className="ledger-entry" key={category.id}>
          <div><strong>{category.name}</strong><p>{kindLabels[category.kind]}{category.archived ? " · Diarsipkan" : ""}</p></div>
          {admin && <CategorySettings workspace={workspace} item={category} rename="CATEGORY_RENAME" archive="CATEGORY_ARCHIVE" />}
          {category.details.length > 0 && <Expand label="Subkategori">
            <ul className="finance-shares">{category.details.map((detail) => <li key={detail.id}>
              <strong>{detail.name}</strong>{detail.archived && <p>Diarsipkan</p>}
              {admin && <CategorySettings workspace={workspace} item={detail} rename="DETAIL_RENAME" archive="DETAIL_ARCHIVE" />}
            </li>)}</ul>
          </Expand>}
        </li>)}
      </ul> : <p className="finance-empty">Belum ada kategori.</p>}
    </section>
  );
}

function ratioStats(current: string, target: string) {
  const cur = Number(current);
  const max = Number(target);
  if (!Number.isFinite(cur) || !Number.isFinite(max) || max <= 0) {
    return { pct: 0, rounded: 0, over: false };
  }
  const pct = Math.max(0, (cur / max) * 100);
  return { pct, rounded: Math.round(pct), over: cur > max };
}

export function Budgets({ workspace, data, admin }: { workspace: string; data: FinanceDetail; admin: boolean }) {
  const eligible = data.categories.filter((item) => item.kind !== "INCOME" && !item.archived);
  const active = data.budgets.filter((item) => !item.archived).map((item) => ({
    ...item, name: `${item.name} · ${calendarDay(item.start_day)}–${calendarDay(item.end_day)}`,
  }));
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
      {admin && active.length > 1 && <Expand label="Transfer limit">
        <ChangeForm workspace={workspace} action="BUDGET_TRANSFER" fields={[
          selection("source", "Anggaran asal", active), selection("destination", "Anggaran tujuan", active), amount,
        ]} />
      </Expand>}
      {data.budgets.length ? <ul className="finance-list">
        {data.budgets.map((budget) => {
          const { pct, rounded, over } = ratioStats(budget.realized, budget.amount);
          const warn = !over && pct >= 80;
          return (
            <li className="ledger-entry" key={budget.id}>
              <div className="finance-row budget-row">
                <div><strong>{budget.name}</strong><p>{budget.category} · {calendarDay(budget.start_day)}–{calendarDay(budget.end_day)}</p></div>
                <div className="finance-row-values"><strong>{rupiah(budget.realized)} / {rupiah(budget.amount)}</strong><p>Realisasi / limit{budget.archived ? " · Diarsipkan" : ""}</p></div>
              </div>
              <div className="finance-meter">
                <div className="mini-progress" aria-hidden="true">
                  <div
                    className="mini-progress-fill"
                    data-over={over ? "true" : undefined}
                    data-warn={warn ? "true" : undefined}
                    style={{ width: `${Math.min(100, pct)}%` }}
                  />
                </div>
                <div className="finance-meter-meta">
                  <span className="finance-meter-badge" data-state={over ? "over" : warn ? "warn" : "safe"}>
                    {over ? "Over" : warn ? "Waspada" : "Aman"}
                  </span>
                  <span>{rounded}% terpakai</span>
                </div>
              </div>
              {admin && !budget.archived && <Expand label="Kelola anggaran">
                <ChangeForm workspace={workspace} action="BUDGET_UPDATE" hidden={{ id: budget.id }}
                  fields={[{ ...name, defaultValue: budget.name }, { ...amount, defaultValue: budget.amount }]} compact />
                <ChangeForm workspace={workspace} action="BUDGET_ARCHIVE" hidden={{ id: budget.id }} compact />
              </Expand>}
            </li>
          );
        })}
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
        {data.goals.map((goal) => {
          const { pct, rounded } = ratioStats(goal.collected, goal.amount);
          const complete = goal.completed || pct >= 100;
          return (
            <li className="ledger-entry" key={goal.id}>
              <div className="finance-row">
                <div><strong>{goal.name}</strong>{goal.target_day && <p>{calendarDay(goal.target_day)}</p>}</div>
                <div className="finance-row-values"><strong>{rupiah(goal.collected)} / {rupiah(goal.amount)}</strong><p>{goal.completed ? "Target tercapai" : "Terkumpul / target"}</p></div>
              </div>
              <div className="finance-meter">
                <div className="mini-progress" aria-hidden="true">
                  <div
                    className="mini-progress-fill"
                    data-complete={complete ? "true" : undefined}
                    style={{ width: `${Math.min(100, pct)}%` }}
                  />
                </div>
                <div className="finance-meter-meta">
                  <span className="finance-meter-badge" data-state={complete ? "safe" : "progress"}>
                    {complete ? "Tercapai" : "Berjalan"}
                  </span>
                  <span>{rounded}% terkumpul</span>
                </div>
              </div>
            </li>
          );
        })}
      </ul> : <p className="finance-empty">Belum ada target simpanan.</p>}
    </section>
  );
}

export function Dues({ workspace, data, admin }: { workspace: string; data: FinanceDetail; admin: boolean }) {
  const income = data.categories.filter(({ kind, archived }) => kind === "INCOME" && !archived);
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
            <div><strong>{due.name}</strong><p>{due.due_day ? `Jatuh tempo ${calendarDay(due.due_day)}` : "Tanpa jatuh tempo"}{due.overdue ? " · Terlambat" : ""}</p></div>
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
