import { RouteLink } from "@/components/route-link";
import { EmptyState } from "@/components/ui/empty-state";
import { randomUUID } from "node:crypto";
import { actionLabels, calendarDay, kindLabels, rupiah, statusLabels, type FinanceDetail, type LedgerEntry } from "@/modules/finance/types";
import { FinanceDrawerButton } from "./finance-drawer";
import { FinanceForm } from "./finance-form";
import { amount, ChangeForm, day, Expand, reason } from "./forms";

const auditTime = new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta" });
const fallbackWindow = 24 * 60 * 60 * 1000;

function Entry({ workspace, entry, user, admin, personal, nowMs }: {
  workspace: string; entry: LedgerEntry; user: string; admin: boolean; personal: boolean; nowMs: number;
}) {
  const own = entry.created_by === user;
  const canFallback = nowMs >= Date.parse(entry.created_at) + fallbackWindow;
  const hidden = { id: entry.id };

  return (
    <li className="ledger-entry cash-entry cv-auto">
      <div className="ledger-line">
        <div className="ledger-date">
          <time dateTime={entry.day}>{calendarDay(entry.day)}</time>
          <p>{kindLabels[entry.kind]}</p>
        </div>
        <div className="ledger-copy">
          <strong>{entry.note}</strong>
          <p>{entry.category}{entry.category_detail ? ` / ${entry.category_detail}` : ""} · {entry.maker}</p>
          {entry.receipt_url && (
            <p className="ledger-receipt-wrap">
              <a className="ledger-receipt" href={entry.receipt_url} target="_blank" rel="noopener noreferrer">
                Bukti nota Drive ↗
              </a>
            </p>
          )}
        </div>
        <div className="ledger-value">
          <strong className="ledger-amount" data-kind={entry.kind}>{rupiah(entry.amount)}</strong>
          <span className="finance-status" data-status={entry.status}>
            {personal && entry.status === "APPROVED" ? "Tercatat" : statusLabels[entry.status]}{entry.self_approved ? " sendiri" : ""}
          </span>
        </div>
      </div>
      {admin && entry.status === "PENDING" && (
        <div className="finance-review">
          {!own && <ChangeForm action="APPROVE" workspace={workspace} hidden={hidden} compact />}
          {own && canFallback && <Expand label="Persetujuan sendiri">
            <ChangeForm action="SELF_APPROVE" workspace={workspace} hidden={hidden} fields={[reason]} compact />
          </Expand>}
          {own && !canFallback && <p>Menunggu admin lain. Persetujuan sendiri tersedia setelah 24 jam.</p>}
          <Expand label="Penolakan"><ChangeForm action="REJECT" workspace={workspace} hidden={hidden} fields={[reason]} compact /></Expand>
        </div>
      )}
      <div className="ledger-secondary">
        <Expand label="Jejak audit">
          <ol className="finance-audit">
            {entry.audit.map((event, index) => (
              <li key={`${event.at}-${index}`}>
                <strong>{actionLabels[event.action]}</strong>
                <span>{event.actor} · {auditTime.format(new Date(event.at))} WIB</span>
                {event.reason && <p>{event.reason}</p>}
              </li>
            ))}
          </ol>
        </Expand>
        {admin && entry.status === "APPROVED" && (
          <Expand label="Pembatalan">
            <ChangeForm action="VOID" workspace={workspace} hidden={hidden} fields={[reason]} compact />
          </Expand>
        )}
      </div>
    </li>
  );
}

export function Ledger({ workspace, data, user, admin, personal, page, showForm }: {
  workspace: string; data: FinanceDetail; user: string; admin: boolean; personal: boolean; page: number; showForm: boolean;
}) {
  const activeCategories = data.categories.filter((category) => !category.archived).map((item) => ({
    ...item,
    name: `${item.name} · ${kindLabels[item.kind]}`,
    details: item.details.filter((detail) => !detail.archived),
  }));
  const entries = [...data.transactions].sort((left, right) =>
    Number(right.status === "PENDING") - Number(left.status === "PENDING"));
  const nowMs = Date.now();
  return (
    <section aria-labelledby="ledger-heading" className="finance-stack">
      <div className="finance-section-head">
        <div>
          <h2 id="ledger-heading">Transaksi</h2>
          <p className="field-hint">
            Buku kas lengkap dengan persetujuan maker-checker, pembatalan (VOID), dan jejak audit permanen.
          </p>
        </div>
        {activeCategories.length > 0 && (
          <FinanceDrawerButton
            triggerLabel={personal ? "Pencatatan baru" : "Pengajuan baru"}
            kicker="Buku Kas"
            title={personal ? "Catat Transaksi Pribadi" : "Ajukan Transaksi Kas Baru"}
            subtitle="Pilih kategori, nominal rupiah, tanggal transaksi, dan tautan bukti nota Google Drive."
            initialOpen={showForm}
          >
            <FinanceForm
              workspace={workspace}
              action="TRANSACTION_SUBMIT"
              request={randomUUID()}
              submitLabel={personal ? "Catat transaksi" : undefined}
              transaction={{ categories: activeCategories, goals: data.goals.filter((goal) => !goal.completed) }}
              fields={[
                amount,
                day,
                {
                  name: "receipt_url",
                  label: "Tautan bukti nota Drive (opsional)",
                  type: "url",
                  required: false,
                  maxLength: 500,
                  placeholder: "https://drive.google.com/file/d/…",
                },
                { name: "note", label: "Keterangan", maxLength: 500 },
              ]}
            />
          </FinanceDrawerButton>
        )}
      </div>

      {!activeCategories.length && (
        <EmptyState
          icon="wallet"
          title="Belum ada kategori kas aktif"
          description="Buat minimal satu kategori pemasukan atau pengeluaran terlebih dahulu sebelum mencatat transaksi."
          action={
            admin ? (
              <RouteLink href="?view=kategori" className="primary">
                Buka Pengaturan Kategori
              </RouteLink>
            ) : undefined
          }
        />
      )}

      {activeCategories.length > 0 && entries.length === 0 && (
        <EmptyState
          icon="wallet"
          title="Belum ada transaksi di halaman ini"
          description="Klik tombol Pengajuan baru di kanan atas untuk mencatat pemasukan, pengeluaran, atau setoran."
        />
      )}

      {entries.length > 0 && (
        <ul className="finance-list">
          {entries.map((entry) => (
            <Entry
              key={entry.id}
              workspace={workspace}
              entry={entry}
              user={user}
              admin={admin}
              personal={personal}
              nowMs={nowMs}
            />
          ))}
        </ul>
      )}

      {(page > 0 || data.has_next) && (
        <nav className="finance-pages" aria-label="Halaman transaksi">
          {page > 0 && <RouteLink href={`?view=transaksi&page=${page - 1}`}>Sebelumnya</RouteLink>}
          <span>Halaman {page + 1}</span>
          {data.has_next && <RouteLink href={`?view=transaksi&page=${page + 1}`}>Berikutnya</RouteLink>}
        </nav>
      )}
    </section>
  );
}
