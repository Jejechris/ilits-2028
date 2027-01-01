import { EmptyState } from "@/components/ui/empty-state";
import { calendarDay, kindLabels, rupiah, statusLabels, type FinanceAction, type FinanceDetail, type Named } from "@/modules/finance/types";
import { FinanceDrawerButton } from "./finance-drawer";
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
      <div className="finance-section-head">
        <div>
          <h2>Kategori</h2>
          <p className="field-hint">Kelompokkan jenis pemasukan, pengeluaran, dan setoran agar laporan kas selalu rapi.</p>
        </div>
        {admin && (
          <div className="finance-quick-links">
            <FinanceDrawerButton
              triggerLabel="Tambah kategori"
              kicker="Pengaturan Kas"
              title="Tambah Kategori Baru"
              subtitle="Tentukan nama kategori dan jenis transaksi utamanya."
            >
              <ChangeForm workspace={workspace} action="CATEGORY_CREATE" fields={[name, selection("kind", "Jenis transaksi", kinds)]} />
            </FinanceDrawerButton>
            {active.length > 0 && (
              <FinanceDrawerButton
                triggerLabel="Tambah subkategori"
                variant="secondary"
                kicker="Pengaturan Kas"
                title="Tambah Subkategori"
                subtitle="Rinci pos di bawah kategori aktif."
              >
                <ChangeForm workspace={workspace} action="DETAIL_CREATE" fields={[selection("category", "Kategori", active), name]} />
              </FinanceDrawerButton>
            )}
          </div>
        )}
      </div>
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
      </ul> : (
        <EmptyState
          icon="folder"
          title="Belum ada kategori kas"
          description="Tambahkan kategori pemasukan atau pengeluaran untuk mulai membuka buku kas."
        />
      )}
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
      <div className="finance-section-head">
        <div>
          <h2>Anggaran</h2>
          <p className="field-hint">Pantau pagu anggaran RAB dan serapan realisasi tiap pos pengeluaran.</p>
        </div>
        {admin && eligible.length > 0 && (
          <div className="finance-quick-links">
            <FinanceDrawerButton
              triggerLabel="Tambah anggaran"
              kicker="Pagu RAB"
              title="Tambah Anggaran Baru"
              subtitle="Tetapkan batas pagu, kategori pengeluaran, dan rentang tanggal."
            >
              <ChangeForm workspace={workspace} action="BUDGET_CREATE" fields={[
                name, selection("category", "Kategori anggaran", eligible), amount,
                { name: "start", label: "Tanggal mulai", type: "date" },
                { name: "end", label: "Tanggal akhir", type: "date" },
              ]} />
            </FinanceDrawerButton>
            {active.length > 1 && (
              <FinanceDrawerButton
                triggerLabel="Transfer limit"
                variant="secondary"
                kicker="Realokasi RAB"
                title="Transfer Limit Anggaran"
                subtitle="Pindahkan sisa limit dari satu pos anggaran ke pos lain."
              >
                <ChangeForm workspace={workspace} action="BUDGET_TRANSFER" fields={[
                  selection("source", "Anggaran asal", active), selection("destination", "Anggaran tujuan", active), amount,
                ]} />
              </FinanceDrawerButton>
            )}
          </div>
        )}
      </div>
      {admin && eligible.length === 0 && (
        <p className="notice notice-info">Buat kategori pengeluaran atau simpanan terlebih dulu di tab Kategori.</p>
      )}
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
      </ul> : (
        <EmptyState
          icon="wallet"
          title="Belum ada anggaran tercatat"
          description="Tambahkan pagu anggaran agar realisasi pengeluaran bisa dipantau secara otomatis."
        />
      )}
    </section>
  );
}

export function Goals({ workspace, data, admin }: { workspace: string; data: FinanceDetail; admin: boolean }) {
  return (
    <section className="finance-stack">
      <div className="finance-section-head">
        <div>
          <h2>Target simpanan</h2>
          <p className="field-hint">Pantau progres dana cadangan atau target penghimpunan dana unit.</p>
        </div>
        {admin && (
          <FinanceDrawerButton
            triggerLabel="Tambah target"
            kicker="Target Simpanan"
            title="Tambah Target Simpanan"
            subtitle="Catat nominal target dan tanggal capaian opsional."
          >
            <ChangeForm workspace={workspace} action="GOAL_CREATE" fields={[
              name, amount, { name: "target_day", label: "Tanggal target (opsional)", type: "date", required: false },
            ]} />
          </FinanceDrawerButton>
        )}
      </div>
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
      </ul> : (
        <EmptyState
          icon="spark"
          title="Belum ada target simpanan"
          description="Buat target simpanan untuk memantau akumulasi setoran dana kegiatan."
        />
      )}
    </section>
  );
}

export function Dues({ workspace, data, admin }: { workspace: string; data: FinanceDetail; admin: boolean }) {
  const income = data.categories.filter(({ kind, archived }) => kind === "INCOME" && !archived);
  return (
    <section className="finance-stack">
      <div className="finance-section-head">
        <div>
          <h2>Iuran</h2>
          <p className="field-hint">Kelola tagihan iuran kas 1:1 per anggota beserta status pelunasannya.</p>
        </div>
        {admin && income.length > 0 && (
          <FinanceDrawerButton
            triggerLabel="Buat iuran"
            kicker="Iuran Anggota"
            title="Buat Tagihan Iuran Baru"
            subtitle="Pilih kategori pemasukan, nominal per peserta, dan daftar anggota."
          >
            <ChangeForm workspace={workspace} action="DUES_CREATE" fields={[
              name, selection("category", "Kategori pemasukan", income), { ...amount, label: "Nominal per peserta (Rp)" },
              { name: "due_day", label: "Jatuh tempo (opsional)", type: "date", required: false },
              { name: "members", label: "Peserta", type: "checkboxes", options: data.members.map(({ id, label }) => ({ id, name: label })) },
            ]} />
          </FinanceDrawerButton>
        )}
      </div>
      {admin && income.length === 0 && (
        <p className="notice notice-info">Buat kategori pemasukan terlebih dulu di tab Kategori.</p>
      )}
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
      </ul> : (
        <EmptyState
          icon="users"
          title="Belum ada iuran anggota"
          description="Buat iuran kas untuk memantau pelunasan tiap anggota panitia secara transparan."
        />
      )}
    </section>
  );
}
