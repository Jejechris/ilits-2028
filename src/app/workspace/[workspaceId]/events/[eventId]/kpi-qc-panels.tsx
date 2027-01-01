"use client";

import { useActionState, useEffect, useId, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { FormNotice } from "@/components/form-notice";
import { SlideOverDrawer } from "@/components/ui/slide-over-drawer";
import {
  computeWeightedKpiSummary,
  jakartaDateTime,
  qcFeasibilityLabels,
  qcFeasibilityStatuses,
  type EventScope,
  type LogisticsQcLogItem,
  type QcFeasibilityStatus,
  type SubEventKpiItem,
} from "@/modules/events/types";
import { isValidReferenceUrl } from "@/modules/requests/types";
import { saveKpi, saveQcLog } from "./actions";

function KpiForm({
  scope,
  item,
  submitLabel,
  onSaved,
}: {
  scope: EventScope;
  item?: SubEventKpiItem;
  submitLabel: string;
  onSaved?: () => void;
}) {
  const [state, action, pending] = useActionState(saveKpi.bind(null, scope), {});
  const router = useRouter();
  const [refreshing, startTransition] = useTransition();
  const lastRefreshed = useRef<number | undefined>(undefined);
  const id = useId();

  useEffect(() => {
    if (!state.message || lastRefreshed.current === state.attempt) return;
    lastRefreshed.current = state.attempt;
    onSaved?.();
    startTransition(() => router.refresh());
  }, [state.message, state.attempt, router, onSaved]);

  return (
    <form action={action} className="vip-inline-form">
      <input type="hidden" name="action" value="SAVE" />
      {item && <input type="hidden" name="id" value={item.id} />}
      <div className="vip-inline-fields">
        <div className="team-field">
          <label htmlFor={`${id}-name`}>Indikator KPI</label>
          <input
            id={`${id}-name`}
            name="indicator_name"
            required
            maxLength={160}
            defaultValue={state.values?.indicator_name ?? item?.indicator_name ?? ""}
            placeholder="Mis. Jumlah Peserta Hadir ODL"
          />
        </div>
        <div className="team-field">
          <label htmlFor={`${id}-weight`}>Bobot (%)</label>
          <input
            id={`${id}-weight`}
            name="weight_pct"
            type="number"
            min={0}
            max={100}
            step="0.01"
            required
            defaultValue={state.values?.weight_pct ?? String(item?.weight_pct ?? 25)}
          />
        </div>
        <div className="team-field">
          <label htmlFor={`${id}-target`}>Target</label>
          <input
            id={`${id}-target`}
            name="target_value"
            type="number"
            min={0.01}
            step="0.01"
            required
            defaultValue={state.values?.target_value ?? String(item?.target_value ?? 100)}
          />
        </div>
        <div className="team-field">
          <label htmlFor={`${id}-actual`}>Aktual</label>
          <input
            id={`${id}-actual`}
            name="actual_value"
            type="number"
            min={0}
            step="0.01"
            required
            defaultValue={state.values?.actual_value ?? String(item?.actual_value ?? 0)}
          />
        </div>
        <div className="team-field">
          <label htmlFor={`${id}-unit`}>Satuan</label>
          <input
            id={`${id}-unit`}
            name="unit_label"
            required
            maxLength={40}
            defaultValue={state.values?.unit_label ?? item?.unit_label ?? "peserta"}
            placeholder="peserta / % / sekolah"
          />
        </div>
        <div className="team-field">
          <label htmlFor={`${id}-notes`}>Catatan (opsional)</label>
          <input
            id={`${id}-notes`}
            name="notes"
            maxLength={500}
            defaultValue={state.values?.notes ?? item?.notes ?? ""}
            placeholder="Sumber data / metode hitung"
          />
        </div>
      </div>
      <FormNotice error={state.error} message={state.message} revision={state.attempt} />
      <button type="submit" className="primary" disabled={pending || refreshing}>
        {pending ? "Menyimpan..." : submitLabel}
      </button>
    </form>
  );
}

function DeleteEntityButton({
  scope,
  id,
  mode,
  onDeleted,
}: {
  scope: EventScope;
  id: string;
  mode: "kpi" | "qc";
  onDeleted?: () => void;
}) {
  const fn = mode === "kpi" ? saveKpi.bind(null, scope) : saveQcLog.bind(null, scope);
  const [state, action, pending] = useActionState(fn, {});
  const router = useRouter();
  const [refreshing, startTransition] = useTransition();
  const lastRefreshed = useRef<number | undefined>(undefined);

  useEffect(() => {
    if (!state.message || lastRefreshed.current === state.attempt) return;
    lastRefreshed.current = state.attempt;
    onDeleted?.();
    startTransition(() => router.refresh());
  }, [state.message, state.attempt, router, onDeleted]);

  return (
    <form action={action} className="vip-delete-form">
      <input type="hidden" name="action" value="DELETE" />
      <input type="hidden" name="id" value={id} />
      <FormNotice error={state.error} message={state.message} revision={state.attempt} />
      <button type="submit" className="plain-button team-danger" disabled={pending || refreshing}>
        {pending ? "Menghapus..." : "Hapus"}
      </button>
    </form>
  );
}

export function KpiScorecardSection({
  scope,
  kpis,
  admin,
}: {
  scope: EventScope;
  kpis: SubEventKpiItem[];
  admin: boolean;
}) {
  const summary = useMemo(() => computeWeightedKpiSummary(kpis), [kpis]);
  const [kpiDrawer, setKpiDrawer] = useState<{ open: boolean; item?: SubEventKpiItem }>({ open: false });

  return (
    <section className="team-section event-section" aria-labelledby="event-kpi-heading">
      <div className="event-section-bar">
        <div>
          <h2 id="event-kpi-heading">KPI Capaian Sub-Event</h2>
          <p className="team-muted">
            Scorecard ketercapaian indikator berbobot otomatis untuk evaluasi performa sub-event &amp; Laporan Kinerja.
          </p>
        </div>
        <div className="event-panel-actions">
          <div className="vip-mini-stats">
            <span>Skor: <strong>{summary.weightedAchievementPct.toFixed(1)}%</strong></span>
            <span>Bobot: <strong>{summary.totalWeightPct}%</strong></span>
            <span>Tercapai: <strong>{summary.onTargetCount}/{summary.totalIndicators}</strong></span>
          </div>
          {admin && (
            <button type="button" className="primary" onClick={() => setKpiDrawer({ open: true })}>
              + Tambah KPI
            </button>
          )}
        </div>
      </div>

      {kpis.length === 0 ? (
        <div className="vip-empty-box">
          <strong>Belum ada indikator KPI sub-event</strong>
          <p className="team-muted">
            {admin
              ? "Tambahkan indikator KPI beserta bobot dan target agar ketercapaian terhitung otomatis."
              : "Pimpinan unit (Kasubdiv/Wakasubdiv ke atas) dapat menambahkan indikator KPI di sini."}
          </p>
        </div>
      ) : (
        <ul className="team-list event-list">
          {kpis.map((item) => {
            const pct = Math.min(100, Math.round(item.achievement_pct));
            const weightedContribution = Math.round(((item.achievement_pct * item.weight_pct) / 100) * 100) / 100;
            return (
              <li key={item.id} className="event-task">
                <div className="event-row-head">
                  <div>
                    <h3>{item.indicator_name}</h3>
                    <p className="team-muted">
                      Aktual <strong>{item.actual_value.toLocaleString("id-ID")}</strong> / Target{" "}
                      <strong>{item.target_value.toLocaleString("id-ID")}</strong> {item.unit_label}
                      {" · "}Bobot {item.weight_pct}% (Kontribusi {weightedContribution}%)
                    </p>
                  </div>
                  <span className="event-percent">{item.achievement_pct.toFixed(1)}%</span>
                </div>
                <progress max={100} value={pct} aria-label={`${item.indicator_name}: ${pct}%`} />
                {item.notes && <p className="team-muted">{item.notes}</p>}
                {admin && (
                  <div className="event-review-actions">
                    <button
                      type="button"
                      className="secondary"
                      onClick={() => setKpiDrawer({ open: true, item })}
                    >
                      Perbarui KPI
                    </button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <SlideOverDrawer
        open={kpiDrawer.open}
        onClose={() => setKpiDrawer({ open: false })}
        kicker="Scorecard Sub-Event"
        title={kpiDrawer.item ? `Perbarui KPI — ${kpiDrawer.item.indicator_name}` : "Tambah Indikator KPI"}
      >
        <KpiForm
          scope={scope}
          item={kpiDrawer.item}
          submitLabel={kpiDrawer.item ? "Simpan Perubahan KPI" : "Tambah Indikator KPI"}
          onSaved={() => setKpiDrawer({ open: false })}
        />
        {kpiDrawer.item && admin && (
          <div className="vip-danger-zone">
            <DeleteEntityButton
              scope={scope}
              id={kpiDrawer.item.id}
              mode="kpi"
              onDeleted={() => setKpiDrawer({ open: false })}
            />
          </div>
        )}
      </SlideOverDrawer>
    </section>
  );
}

function QcForm({
  scope,
  item,
  submitLabel,
  onSaved,
}: {
  scope: EventScope;
  item?: LogisticsQcLogItem;
  submitLabel: string;
  onSaved?: () => void;
}) {
  const [state, action, pending] = useActionState(saveQcLog.bind(null, scope), {});
  const router = useRouter();
  const [refreshing, startTransition] = useTransition();
  const lastRefreshed = useRef<number | undefined>(undefined);
  const id = useId();

  useEffect(() => {
    if (!state.message || lastRefreshed.current === state.attempt) return;
    lastRefreshed.current = state.attempt;
    onSaved?.();
    startTransition(() => router.refresh());
  }, [state.message, state.attempt, router, onSaved]);

  return (
    <form action={action} className="vip-inline-form">
      <input type="hidden" name="action" value="SAVE" />
      {item && <input type="hidden" name="id" value={item.id} />}
      <div className="vip-inline-fields">
        <div className="team-field">
          <label htmlFor={`${id}-vendor`}>Departemen / Vendor Pemilik</label>
          <input
            id={`${id}-vendor`}
            name="department_or_vendor"
            required
            maxLength={140}
            defaultValue={state.values?.department_or_vendor ?? item?.department_or_vendor ?? ""}
            placeholder="Mis. HMTC / Vendor Sound Graha"
          />
        </div>
        <div className="team-field">
          <label htmlFor={`${id}-item`}>Nama Barang</label>
          <input
            id={`${id}-item`}
            name="item_name"
            required
            maxLength={160}
            defaultValue={state.values?.item_name ?? item?.item_name ?? ""}
            placeholder="Mis. HT Baofeng UV-5R + Headset"
          />
        </div>
        <div className="team-field">
          <label htmlFor={`${id}-spec`}>Spesifikasi (opsional)</label>
          <input
            id={`${id}-spec`}
            name="specification"
            maxLength={300}
            defaultValue={state.values?.specification ?? item?.specification ?? ""}
            placeholder="UHF 400-470 MHz, baterai penuh"
          />
        </div>
        <div className="team-field">
          <label htmlFor={`${id}-qty`}>Jumlah Unit</label>
          <input
            id={`${id}-qty`}
            name="quantity"
            type="number"
            min={1}
            max={100000}
            required
            defaultValue={state.values?.quantity ?? String(item?.quantity ?? 1)}
          />
        </div>
        <div className="team-field">
          <label htmlFor={`${id}-feas`}>Status Kelayakan</label>
          <select
            id={`${id}-feas`}
            name="feasibility_status"
            defaultValue={state.values?.feasibility_status ?? item?.feasibility_status ?? "LAYAK"}
          >
            {qcFeasibilityStatuses.map((st) => (
              <option key={st} value={st}>{qcFeasibilityLabels[st]}</option>
            ))}
          </select>
        </div>
        <div className="team-field">
          <label htmlFor={`${id}-before`}>Kondisi Sebelum Pakai</label>
          <input
            id={`${id}-before`}
            name="condition_before"
            maxLength={400}
            defaultValue={state.values?.condition_before ?? item?.condition_before ?? ""}
            placeholder="Mulus, tombol PTT & audio jernih"
          />
        </div>
        <div className="team-field">
          <label htmlFor={`${id}-after`}>Kondisi Sesudah Pakai</label>
          <input
            id={`${id}-after`}
            name="condition_after"
            maxLength={400}
            defaultValue={state.values?.condition_after ?? item?.condition_after ?? ""}
            placeholder="Lengkap, kembali tanpa lecet"
          />
        </div>
        <div className="team-field">
          <label htmlFor={`${id}-bphoto`}>Foto QC Sebelum (Google Drive / Canva)</label>
          <input
            id={`${id}-bphoto`}
            name="before_photo_url"
            type="url"
            maxLength={500}
            defaultValue={state.values?.before_photo_url ?? item?.before_photo_url ?? ""}
            placeholder="https://drive.google.com/file/d/..."
          />
        </div>
        <div className="team-field">
          <label htmlFor={`${id}-aphoto`}>Foto QC Sesudah (Google Drive / Canva)</label>
          <input
            id={`${id}-aphoto`}
            name="after_photo_url"
            type="url"
            maxLength={500}
            defaultValue={state.values?.after_photo_url ?? item?.after_photo_url ?? ""}
            placeholder="https://drive.google.com/file/d/..."
          />
        </div>
      </div>
      <FormNotice error={state.error} message={state.message} revision={state.attempt} />
      <button type="submit" className="primary" disabled={pending || refreshing}>
        {pending ? "Menyimpan..." : submitLabel}
      </button>
    </form>
  );
}

export function LogisticsQcSection({
  scope,
  logs,
  admin,
}: {
  scope: EventScope;
  logs: LogisticsQcLogItem[];
  admin: boolean;
}) {
  const [filter, setFilter] = useState<QcFeasibilityStatus | "ALL">("ALL");
  const [qcDrawer, setQcDrawer] = useState<{ open: boolean; item?: LogisticsQcLogItem }>({ open: false });

  const visibleLogs = useMemo(
    () => (filter === "ALL" ? logs : logs.filter((l) => l.feasibility_status === filter)),
    [logs, filter],
  );

  const counts = useMemo(() => {
    let layak = 0;
    let rusakRingan = 0;
    let tidakLayak = 0;
    for (const item of logs) {
      if (item.feasibility_status === "LAYAK") layak += 1;
      else if (item.feasibility_status === "RUSAK_RINGAN") rusakRingan += 1;
      else tidakLayak += 1;
    }
    return { layak, rusakRingan, tidakLayak };
  }, [logs]);

  return (
    <section className="team-section event-section" aria-labelledby="event-qc-heading">
      <div className="event-section-bar">
        <div>
          <h2 id="event-qc-heading">Log QC Barang Pinjaman &amp; Vendor</h2>
          <p className="team-muted">
            Catat kondisi sebelum/sesudah pemakaian beserta tautan foto Google Drive untuk mencegah sengketa pengembalian.
          </p>
        </div>
        <div className="event-panel-actions">
          <div className="vip-mini-stats">
            <span>Layak: <strong>{counts.layak}</strong></span>
            <span>Rusak Ringan: <strong>{counts.rusakRingan}</strong></span>
            <span>Tidak Layak: <strong>{counts.tidakLayak}</strong></span>
          </div>
          <button type="button" className="primary" onClick={() => setQcDrawer({ open: true })}>
            + Catat Barang QC
          </button>
        </div>
      </div>

      <div className="delay-pills" role="group" aria-label="Filter status kelayakan QC">
        <button type="button" className="jukjuk-chip" aria-pressed={filter === "ALL"} onClick={() => setFilter("ALL")}>
          Semua ({logs.length})
        </button>
        {qcFeasibilityStatuses.map((st) => (
          <button key={st} type="button" className="jukjuk-chip" aria-pressed={filter === st} onClick={() => setFilter(st)}>
            {qcFeasibilityLabels[st]}
          </button>
        ))}
      </div>

      {visibleLogs.length === 0 ? (
        <div className="vip-empty-box">
          <strong>{logs.length === 0 ? "Belum ada log QC barang pinjaman" : "Tidak ada barang pada status ini"}</strong>
          <p className="team-muted">Catat serah terima perlengkapan dari departemen/vendor beserta tautan foto kondisi awal &amp; akhir.</p>
        </div>
      ) : (
        <ul className="team-list event-list">
          {visibleLogs.map((item) => (
            <li key={item.id} className="event-task">
              <div className="event-row-head">
                <div>
                  <h3>
                    {item.item_name} <span className="team-muted">×{item.quantity}</span>
                  </h3>
                  <p className="team-muted">
                    {item.department_or_vendor}
                    {item.specification ? ` · ${item.specification}` : ""}
                  </p>
                </div>
                <span className="qc-status-pill" data-status={item.feasibility_status}>
                  {qcFeasibilityLabels[item.feasibility_status]}
                </span>
              </div>

              <div className="vip-meta">
                <span>Sebelum: <strong>{item.condition_before ?? "Belum dicatat"}</strong></span>
                <span>Sesudah: <strong>{item.condition_after ?? "Belum dicatat"}</strong></span>
                <span>PIC QC: <strong>{item.pic_name ?? "Panitia"}</strong> · {jakartaDateTime.format(new Date(item.checked_at))} WIB</span>
              </div>

              {(item.before_photo_url || item.after_photo_url) && (
                <div className="qc-photo-links">
                  {item.before_photo_url && isValidReferenceUrl(item.before_photo_url) && (
                    <a href={item.before_photo_url} target="_blank" rel="noopener noreferrer" className="workspace-link">
                      Foto Sebelum ↗
                    </a>
                  )}
                  {item.after_photo_url && isValidReferenceUrl(item.after_photo_url) && (
                    <a href={item.after_photo_url} target="_blank" rel="noopener noreferrer" className="workspace-link">
                      Foto Sesudah ↗
                    </a>
                  )}
                </div>
              )}

              <div className="event-review-actions">
                <button
                  type="button"
                  className="secondary"
                  onClick={() => setQcDrawer({ open: true, item })}
                >
                  Perbarui QC
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}

      <SlideOverDrawer
        open={qcDrawer.open}
        onClose={() => setQcDrawer({ open: false })}
        kicker="Quality Control Logistik"
        title={qcDrawer.item ? `Perbarui QC — ${qcDrawer.item.item_name}` : "Catat Barang QC Baru"}
      >
        <QcForm
          scope={scope}
          item={qcDrawer.item}
          submitLabel={qcDrawer.item ? "Simpan Pembaruan QC" : "Simpan Log QC"}
          onSaved={() => setQcDrawer({ open: false })}
        />
        {qcDrawer.item && admin && (
          <div className="vip-danger-zone">
            <DeleteEntityButton
              scope={scope}
              id={qcDrawer.item.id}
              mode="qc"
              onDeleted={() => setQcDrawer({ open: false })}
            />
          </div>
        )}
      </SlideOverDrawer>
    </section>
  );
}
