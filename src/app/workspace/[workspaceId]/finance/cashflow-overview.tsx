import { RouteLink } from "@/components/route-link";
import { EmptyState } from "@/components/ui/empty-state";
import { calendarDay, kindLabels, rupiah, type FinanceDetail } from "@/modules/finance/types";
import { ChangeForm, Expand, reason } from "./forms";

const fallbackWindow = 24 * 60 * 60 * 1000;
const shortMonthFmt = new Intl.DateTimeFormat("id-ID", { month: "short", year: "2-digit", timeZone: "Asia/Jakarta" });

function CashflowSvgChart({ monthly }: { monthly: FinanceDetail["monthly"] }) {
  const series = monthly.slice(-6);
  if (series.length === 0) {
    return (
      <EmptyState
        icon="wallet"
        title="Grafik arus kas belum tersedia"
        description="Grafik pemasukan vs pengeluaran bulanan akan muncul otomatis setelah transaksi pertama disetujui."
      />
    );
  }

  const parsed = series.map((item) => ({
    ...item,
    label: shortMonthFmt.format(new Date(`${item.month}-01`)),
    incomeNum: Math.max(0, Number(item.income) || 0),
    outgoingNum: Math.max(0, Number(item.outgoing) || 0),
  }));

  const maxVal = Math.max(
    1,
    ...parsed.map((item) => Math.max(item.incomeNum, item.outgoingNum)),
  );

  const chartHeight = 148;
  const topPad = 14;
  const bottomPad = 28;
  const usableHeight = chartHeight - topPad - bottomPad;
  const colWidth = 86;
  const totalWidth = Math.max(280, parsed.length * colWidth + 24);

  return (
    <div className="finance-cashflow-card">
      <div className="finance-cashflow-head">
        <div>
          <h3>Grafik Arus Kas Bulanan</h3>
          <p className="field-hint">Perbandingan total pemasukan vs pengeluaran disetujui (6 bulan terakhir).</p>
        </div>
        <div className="finance-cashflow-legend" aria-label="Legenda grafik arus kas">
          <span className="finance-legend-item">
            <span className="finance-legend-dot finance-legend-in" aria-hidden="true" />
            Pemasukan
          </span>
          <span className="finance-legend-item">
            <span className="finance-legend-dot finance-legend-out" aria-hidden="true" />
            Pengeluaran
          </span>
        </div>
      </div>

      <div className="finance-svg-wrap">
        <svg
          className="finance-cashflow-svg"
          viewBox={`0 0 ${totalWidth} ${chartHeight}`}
          role="img"
          aria-label={`Grafik arus kas ${parsed.length} bulan terakhir`}
        >
          {/* Garis bantu horizontal */}
          {[0, 0.5, 1].map((tick) => {
            const y = topPad + usableHeight * (1 - tick);
            return (
              <line
                key={tick}
                x1={12}
                x2={totalWidth - 12}
                y1={y}
                y2={y}
                stroke="currentColor"
                strokeOpacity={tick === 0 ? 0.22 : 0.1}
                strokeDasharray={tick === 0 ? undefined : "3 3"}
              />
            );
          })}

          {parsed.map((item, idx) => {
            const groupX = 16 + idx * colWidth;
            const inH = Math.max(item.incomeNum > 0 ? 4 : 0, (item.incomeNum / maxVal) * usableHeight);
            const outH = Math.max(item.outgoingNum > 0 ? 4 : 0, (item.outgoingNum / maxVal) * usableHeight);
            const baseline = topPad + usableHeight;

            return (
              <g key={item.month} transform={`translate(${groupX}, 0)`}>
                <rect
                  x={10}
                  y={baseline - inH}
                  width={22}
                  height={inH}
                  rx={5}
                  className="finance-svg-bar-in"
                >
                  <title>{`${item.label} · Pemasukan ${rupiah(item.income)}`}</title>
                </rect>
                <rect
                  x={36}
                  y={baseline - outH}
                  width={22}
                  height={outH}
                  rx={5}
                  className="finance-svg-bar-out"
                >
                  <title>{`${item.label} · Pengeluaran ${rupiah(item.outgoing)}`}</title>
                </rect>
                <text
                  x={34}
                  y={chartHeight - 8}
                  textAnchor="middle"
                  className="finance-svg-label"
                >
                  {item.label}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
    </div>
  );
}

/**
 * Tab 1 — Ringkasan Kas:
 * Menampilkan antrean persetujuan maker-checker paling atas agar Bendahara/Admin
 * langsung bisa mengeksekusi approval, diikuti grafik cashflow SVG bulanan.
 */
export function CashflowOverview({
  workspace,
  data,
  user,
  admin,
  personal,
}: {
  workspace: string;
  data: FinanceDetail;
  user: string;
  admin: boolean;
  personal: boolean;
}) {
  const pendingEntries = data.transactions.filter((entry) => entry.status === "PENDING");
  const nowMs = Date.now();

  return (
    <section className="finance-stack" aria-labelledby="cashflow-overview-heading">
      <div className="finance-section-head">
        <div>
          <h2 id="cashflow-overview-heading">Ringkasan Kas &amp; Antrean Persetujuan</h2>
          <p className="field-hint">
            Tinjau pengajuan kas yang menunggu persetujuan maker-checker sebelum memeriksa tren arus kas bulanan.
          </p>
        </div>
        <div className="finance-quick-links">
          <RouteLink href="?view=transaksi" className="secondary">
            Buka Buku Kas
          </RouteLink>
          {!personal && (
            <RouteLink href="?view=pengajuan" className="primary">
              Pengajuan Dana &amp; SPJ
            </RouteLink>
          )}
        </div>
      </div>

      {/* Antrean Persetujuan Maker-Checker di Paling Atas */}
      <div className="finance-queue-section">
        <div className="finance-section-head">
          <h3>Antrean Persetujuan Maker-Checker ({pendingEntries.length})</h3>
          {pendingEntries.length > 0 && (
            <RouteLink href="?view=transaksi" className="workspace-link">
              Lihat seluruh buku kas →
            </RouteLink>
          )}
        </div>

        {pendingEntries.length === 0 ? (
          <EmptyState
            icon="check"
            title="Antrean persetujuan kas bersih"
            description="Tidak ada transaksi berstatus Menunggu yang memerlukan persetujuan maker-checker saat ini."
            action={
              <RouteLink href="?view=transaksi&form=pengajuan" className="secondary">
                {personal ? "+ Catat Transaksi Baru" : "+ Ajukan Transaksi Baru"}
              </RouteLink>
            }
          />
        ) : (
          <ul className="finance-list">
            {pendingEntries.map((entry) => {
              const own = entry.created_by === user;
              const canFallback = nowMs >= Date.parse(entry.created_at) + fallbackWindow;
              const hidden = { id: entry.id };
              return (
                <li key={entry.id} className="ledger-entry cash-entry">
                  <div className="ledger-line">
                    <div className="ledger-date">
                      <time dateTime={entry.day}>{calendarDay(entry.day)}</time>
                      <p>{kindLabels[entry.kind]}</p>
                    </div>
                    <div className="ledger-copy">
                      <strong>{entry.note}</strong>
                      <p>
                        {entry.category}
                        {entry.category_detail ? ` / ${entry.category_detail}` : ""} · Diajukan {entry.maker}
                      </p>
                    </div>
                    <div className="ledger-value">
                      <strong className="ledger-amount" data-kind={entry.kind}>
                        {rupiah(entry.amount)}
                      </strong>
                      <span className="finance-status" data-status="PENDING">Menunggu</span>
                    </div>
                  </div>
                  {admin && (
                    <div className="finance-review">
                      {!own && <ChangeForm action="APPROVE" workspace={workspace} hidden={hidden} compact />}
                      {own && canFallback && (
                        <Expand label="Persetujuan sendiri">
                          <ChangeForm action="SELF_APPROVE" workspace={workspace} hidden={hidden} fields={[reason]} compact />
                        </Expand>
                      )}
                      {own && !canFallback && (
                        <p>Menunggu admin lain. Persetujuan sendiri tersedia setelah 24 jam.</p>
                      )}
                      <Expand label="Penolakan">
                        <ChangeForm action="REJECT" workspace={workspace} hidden={hidden} fields={[reason]} compact />
                      </Expand>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </div>

      {/* Grafik Cashflow Bulanan SVG */}
      <CashflowSvgChart monthly={data.monthly} />
    </section>
  );
}
