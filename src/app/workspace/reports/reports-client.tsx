"use client";

import { memo, useMemo, useState } from "react";
import { RouteLink } from "@/components/route-link";
import { ActionDropdown } from "@/components/ui/action-dropdown";
import {
  commandTrackLabels,
  ILITS_2028_TARGET_SDM,
  type CommandTrack,
} from "@/modules/access/org-blueprint";
import { rupiah } from "@/modules/finance/types";
import { requestCategoryLabels, type RequestCategory } from "@/modules/requests/types";
import type { OrgPerformanceReport } from "@/modules/timeline/types";

function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.max(0, Math.min(100, Math.round(value)));
}

function escapeCsvCell(raw: string | number | null | undefined): string {
  const text = raw == null ? "" : String(raw);
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

function csvRow(cells: Array<string | number | null | undefined>): string {
  return cells.map(escapeCsvCell).join(",");
}

function formatWibTimestamp(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  try {
    return `${new Intl.DateTimeFormat("id-ID", {
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "Asia/Jakarta",
    }).format(d)} WIB`;
  } catch {
    return iso;
  }
}

function fileSlug(name: string): string {
  return (
    name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "ilits-2028"
  );
}

function categoryLabel(category: string): string {
  if (category in requestCategoryLabels) {
    return requestCategoryLabels[category as RequestCategory];
  }
  return category;
}

function triggerDownload(filename: string, content: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function buildPerformanceCsv(report: OrgPerformanceReport): string {
  const actionRate =
    report.meetings.action_items_total > 0
      ? Math.round((report.meetings.action_items_done / report.meetings.action_items_total) * 100)
      : 0;

  const lines: string[] = [
    csvRow(["LAPORAN KINERJA DATA RIIL — INI LHO ITS! 2028"]),
    csvRow(["Organisasi", report.org_name]),
    csvRow(["Tanggal Acuan (WIB)", report.today]),
    csvRow(["Waktu Snapshot", formatWibTimestamp(report.generated_at)]),
    csvRow([
      "Cakupan Data",
      report.can_see_finance && report.finance !== null
        ? "Operasional & Keuangan Terverifikasi"
        : "Operasional",
    ]),
    "",
    csvRow(["1. KETEPATAN SLA & REQUEST LINTAS DIVISI"]),
    csvRow(["Indikator", "Nilai"]),
    csvRow(["Total Request", report.requests.total]),
    csvRow(["Request Selesai", report.requests.completed]),
    csvRow(["Menunggu Approval", report.requests.pending]),
    csvRow(["Sedang Dikerjakan", report.requests.in_progress]),
    csvRow(["Perlu Revisi", report.requests.revision_requested]),
    csvRow(["Ditolak", report.requests.rejected]),
    csvRow(["Rasio Penyelesaian (%)", `${report.requests.completion_rate}%`]),
    csvRow(["Ketepatan SLA On-Time (%)", `${report.requests.on_time_rate}%`]),
    csvRow(["Rasio Revisi (%)", `${report.requests.revision_rate}%`]),
    csvRow(["Rata-rata Waktu Penyelesaian (Jam)", report.requests.avg_turnaround_hours]),
    "",
    csvRow(["2. BEBAN & PENYELESAIAN REQUEST PER DIVISI"]),
    csvRow(["Unit / Divisi", "Total", "Selesai", "Aktif", "Lewat Tenggat"]),
    ...report.requests.by_division.map((div) =>
      csvRow([div.unit_name, div.total, div.completed, div.active, div.overdue]),
    ),
    "",
    csvRow(["3. SEBARAN REQUEST PER KATEGORI"]),
    csvRow(["Kategori", "Total", "Selesai"]),
    ...report.requests.by_category.map((cat) =>
      csvRow([categoryLabel(cat.category), cat.total, cat.completed]),
    ),
    "",
    csvRow(["4. KESIAPAN EVENT HUB & POS LAPANGAN"]),
    csvRow(["Indikator", "Nilai"]),
    csvRow(["Total Sub-Event", report.events.total_sub_events]),
    csvRow(["Pos Siap / Total Pos", `${report.events.stations_ready} / ${report.events.stations_total}`]),
    csvRow(["Persentase Pos Siap (%)", `${report.events.station_ready_rate}%`]),
    csvRow(["Tugas Tuntas / Total Tugas", `${report.events.tasks_done} / ${report.events.tasks_total}`]),
    csvRow(["Rata-rata Progres Tugas (%)", `${report.events.avg_task_progress}%`]),
    "",
    csvRow(["5. TATA KELOLA RAPAT QR & NOTULENSI"]),
    csvRow(["Indikator", "Nilai"]),
    csvRow(["Total Sesi Rapat", report.meetings.total_meetings]),
    csvRow(["Total Presensi Terverifikasi", report.meetings.total_checkins]),
    csvRow(["Rata-rata Kehadiran per Rapat", report.meetings.avg_attendees]),
    csvRow([
      "Tindak Lanjut Selesai / Total",
      `${report.meetings.action_items_done} / ${report.meetings.action_items_total} (${actionRate}%)`,
    ]),
    "",
    csvRow(["6. KESIAPAN FORDA, PERIZINAN 39 HMD, & SPONSOR"]),
    csvRow(["Indikator", "Nilai"]),
    csvRow([
      "Izin Sekolah Forda Disetujui",
      `${report.forda.permitted_regions} / ${report.forda.total_regions} (${report.forda.permit_rate}%)`,
    ]),
    csvRow([
      "Peserta Forda Terkonfirmasi",
      `${report.forda.confirmed_participants} / ${report.forda.target_participants} (${report.forda.participant_rate}%)`,
    ]),
    csvRow(["Korwil Subsidi Tersalurkan", report.forda.subsidy_disbursed]),
    csvRow([
      "Surat Perizinan 39 HMD Terbit",
      `${report.permits.issued} / ${report.permits.total} (${report.permits.issued_rate}%)`,
    ]),
    csvRow([
      "Deliverables Sponsor Selesai",
      `${report.sponsors.completed} / ${report.sponsors.total} (${report.sponsors.completion_rate}%)`,
    ]),
  ];

  if (report.kpi_scorecard) {
    lines.push(
      "",
      csvRow(["6B. KPI CAPAIAN SUB-EVENT & QC LOGISTIK"]),
      csvRow(["Indikator", "Nilai"]),
      csvRow(["Total Indikator KPI", report.kpi_scorecard.total_indicators]),
      csvRow(["Indikator Mencapai Target", report.kpi_scorecard.on_target_count]),
      csvRow(["Capaian KPI Berbobot (%)", `${report.kpi_scorecard.weighted_achievement_pct}%`]),
    );
    if (report.qc_summary) {
      lines.push(
        csvRow(["Total Item QC Logistik", report.qc_summary.total_items]),
        csvRow(["QC Layak Pakai", report.qc_summary.layak_count]),
        csvRow(["QC Rusak Ringan", report.qc_summary.rusak_ringan_count]),
        csvRow(["QC Tidak Layak", report.qc_summary.tidak_layak_count]),
      );
    }
    if (report.kpi_scorecard.by_sub_event.length > 0) {
      lines.push(
        "",
        csvRow(["Sub-Event", "Unit", "Indikator", "Total Bobot (%)", "Capaian Berbobot (%)"]),
        ...report.kpi_scorecard.by_sub_event.map((row) =>
          csvRow([
            row.sub_event_name,
            row.workspace_name,
            row.indicator_count,
            row.total_weight_pct,
            `${row.weighted_achievement_pct}%`,
          ]),
        ),
      );
    }
  }

  if (report.headcount) {
    lines.push(
      "",
      csvRow(["6C. KETERISIAN SDM PER JALUR KOMANDO & UNIT (TARGET 722 SDM)"]),
      csvRow(["Indikator", "Nilai"]),
      csvRow(["Total Penugasan Terisi", report.headcount.total_filled]),
      csvRow(["Anggota Unik Terdaftar", report.headcount.distinct_members]),
      csvRow(["Total Kuota Unit Terpantau", report.headcount.total_quota]),
      csvRow(["Rasio Keterisian Kuota (%)", `${report.headcount.fill_rate}%`]),
      "",
      csvRow(["Jalur Komando", "Jumlah Unit", "Terisi", "Kuota", "Rasio (%)"]),
      ...report.headcount.by_track.map((row) =>
        csvRow([
          commandTrackLabels[row.track as CommandTrack] ?? row.track,
          row.unit_count,
          row.filled,
          row.quota,
          `${row.fill_rate}%`,
        ]),
      ),
    );
  }

  if (report.can_see_finance && report.finance !== null) {
    lines.push(
      "",
      csvRow(["7. KESEHATAN KAS & REALISASI ANGGARAN (RAB)"]),
      csvRow(["Indikator", "Nilai"]),
      csvRow(["Total Pemasukan Terverifikasi (IDR)", report.finance.total_income]),
      csvRow(["Total Keluar & Simpanan Terverifikasi (IDR)", report.finance.total_outgoing]),
      csvRow(["Saldo Kas Tersedia (IDR)", report.finance.total_balance]),
      csvRow(["Antrean Persetujuan Kas", report.finance.pending_approvals]),
      csvRow(["Total Pagu Anggaran Aktif (IDR)", report.finance.budgets_total_amount]),
      csvRow(["Total Realisasi Anggaran (IDR)", report.finance.budgets_total_realized]),
      csvRow(["Serapan Anggaran (%)", `${report.finance.budget_utilization_rate}%`]),
    );
  }

  return `\uFEFF${lines.join("\r\n")}\r\n`;
}

const RadialGauge = memo(function RadialGauge({
  percent,
  tone,
  label,
}: {
  percent: number;
  tone: "emerald" | "blue" | "amber" | "terracotta";
  label: string;
}) {
  const clamped = clampPercent(percent);
  const radius = 32;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference - (clamped / 100) * circumference;

  return (
    <div className="rpt-gauge" data-tone={tone} role="img" aria-label={`${label}: ${clamped}%`}>
      <svg viewBox="0 0 80 80" width="76" height="76" aria-hidden="true">
        <circle className="rpt-gauge-track" cx="40" cy="40" r={radius} />
        <circle
          className="rpt-gauge-fill"
          cx="40"
          cy="40"
          r={radius}
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
        />
      </svg>
      <span className="rpt-gauge-value">{clamped}%</span>
    </div>
  );
});

const MiniSvgBar = memo(function MiniSvgBar({
  percent,
  tone = "blue",
  label,
}: {
  percent: number;
  tone?: "emerald" | "blue" | "amber" | "terracotta" | "danger";
  label: string;
}) {
  const clamped = clampPercent(percent);
  return (
    <svg
      className="rpt-svg-bar"
      viewBox="0 0 200 10"
      preserveAspectRatio="none"
      role="img"
      aria-label={`${label}: ${clamped}%`}
      data-tone={tone}
    >
      <rect className="rpt-svg-bar-track" x="0" y="0" width="200" height="10" rx="5" />
      <rect
        className="rpt-svg-bar-fill rpt-bar-grow"
        x="0"
        y="0"
        width={Math.max(clamped > 0 ? 6 : 0, clamped * 2)}
        height="10"
        rx="5"
      />
    </svg>
  );
});

export function ReportsClient({ initialReport }: { initialReport: OrgPerformanceReport }) {
  const [report, setReport] = useState<OrgPerformanceReport>(initialReport);
  const [refreshing, setRefreshing] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: "info" | "success" | "error"; text: string } | null>(null);

  const showFinance = Boolean(report.can_see_finance && report.finance !== null);

  const computed = useMemo(() => {
    const meetingActionRate =
      report.meetings.action_items_total > 0
        ? Math.round((report.meetings.action_items_done / report.meetings.action_items_total) * 100)
        : 0;

    const externalMetrics: number[] = [];
    if (report.forda.total_regions > 0) externalMetrics.push(report.forda.permit_rate);
    if (report.permits.total > 0) externalMetrics.push(report.permits.issued_rate);
    if (report.sponsors.total > 0) externalMetrics.push(report.sponsors.completion_rate);
    const externalCompositeRate =
      externalMetrics.length > 0
        ? Math.round(externalMetrics.reduce((sum, n) => sum + n, 0) / externalMetrics.length)
        : 0;

    const maxDivTotal = report.requests.by_division.reduce((max, item) => Math.max(max, item.total), 0);
    const maxCatTotal = report.requests.by_category.reduce((max, item) => Math.max(max, item.total), 0);

    return {
      meetingActionRate,
      externalCompositeRate,
      maxDivTotal: Math.max(1, maxDivTotal),
      maxCatTotal: Math.max(1, maxCatTotal),
    };
  }, [report]);

  async function handleRefresh() {
    setRefreshing(true);
    setFeedback(null);
    try {
      const response = await fetch("/api/reports", { cache: "no-store" });
      const payload = (await response.json().catch(() => null)) as
        | (OrgPerformanceReport & { error?: string })
        | null;
      if (!response.ok || !payload || payload.error) {
        setFeedback({
          kind: "error",
          text: payload?.error ?? "Gagal memperbarui laporan kinerja. Coba beberapa saat lagi.",
        });
        return;
      }
      setReport(payload);
      setFeedback({ kind: "info", text: "Snapshot laporan kinerja data riil telah diperbarui." });
    } catch {
      setFeedback({ kind: "error", text: "Koneksi terputus saat memuat ulang laporan kinerja." });
    } finally {
      setRefreshing(false);
    }
  }

  function handleDownloadCsv() {
    const csv = buildPerformanceCsv(report);
    const filename = `laporan-kinerja-${fileSlug(report.org_name)}-${report.today}.csv`;
    triggerDownload(filename, csv, "text/csv;charset=utf-8");
    setFeedback({
      kind: "success",
      text: `CSV Kinerja (${filename}) berhasil diunduh — siap dibuka di Excel atau Google Sheets.`,
    });
  }

  function handleDownloadJson() {
    const snapshot = {
      schema: "ilits-2028-performance-snapshot-v1",
      pii_free: true,
      ...report,
      finance: showFinance ? report.finance : null,
    };
    const filename = `snapshot-kinerja-${fileSlug(report.org_name)}-${report.today}.json`;
    triggerDownload(filename, `${JSON.stringify(snapshot, null, 2)}\n`, "application/json;charset=utf-8");
    setFeedback({
      kind: "success",
      text: `JSON Snapshot bebas PII (${filename}) berhasil diunduh untuk arsip Estafet 2029.`,
    });
  }

  return (
    <div className="rpt-shell" aria-busy={refreshing}>
      {/* Action Bar & Export Controls */}
      <section className="rpt-action-bar" aria-label="Kontrol pembaruan dan ekspor laporan">
        <div className="rpt-meta-group">
          <span className="rpt-scope-pill" data-finance={showFinance ? "true" : "false"}>
            {showFinance ? "Cakupan: Operasional & Keuangan" : "Cakupan: Kinerja Operasional"}
          </span>
          <span className="rpt-stamp">Snapshot WIB: {formatWibTimestamp(report.generated_at)}</span>
        </div>

        <div className="rpt-export-actions">
          <ActionDropdown
            label={refreshing ? "Menyegarkan…" : "Ekspor Data"}
            variant="primary"
            disabled={refreshing}
            items={[
              {
                id: "csv",
                label: "Unduh CSV Kinerja (.csv)",
                description: "Siap dibuka di Excel atau Google Sheets untuk lampiran LPJ.",
                onSelect: handleDownloadCsv,
              },
              {
                id: "json",
                label: "Unduh JSON Snapshot (.json)",
                description: "Arsip data terstruktur bebas PII untuk Estafet 2029.",
                onSelect: handleDownloadJson,
              },
              {
                id: "refresh",
                label: "Muat Ulang Snapshot",
                description: "Tarik ulang seluruh metrik kinerja terbaru dari database.",
                disabled: refreshing,
                onSelect: () => void handleRefresh(),
              },
            ]}
          />
        </div>
      </section>

      {feedback && (
        <p
          role={feedback.kind === "error" ? "alert" : "status"}
          className={
            feedback.kind === "error"
              ? "notice notice-error"
              : feedback.kind === "success"
                ? "notice notice-success"
                : "notice notice-info"
          }
        >
          {feedback.text}
        </p>
      )}

      {/* Scorecard Utama (4 Radial KPI Cards) */}
      <section className="rpt-scorecard-grid stagger-children" aria-label="Scorecard KPI kinerja utama">
        <article className="rpt-score-card" data-tone="blue">
          <div className="rpt-score-top">
            <div className="rpt-score-copy">
              <span className="rpt-score-kicker">SLA Request Lintas Divisi</span>
              <h2>Ketepatan On-Time</h2>
              <p className="rpt-score-sub">
                Penyelesaian <strong>{report.requests.completion_rate}%</strong> ({report.requests.completed}/
                {report.requests.total} tuntas)
              </p>
            </div>
            <RadialGauge percent={report.requests.on_time_rate} tone="blue" label="Ketepatan SLA on-time" />
          </div>
          <dl className="rpt-score-facts">
            <div>
              <dt>Rata-rata selesai</dt>
              <dd>{report.requests.avg_turnaround_hours} jam</dd>
            </div>
            <div>
              <dt>Rasio revisi</dt>
              <dd>{report.requests.revision_rate}%</dd>
            </div>
          </dl>
        </article>

        <article className="rpt-score-card" data-tone="amber">
          <div className="rpt-score-top">
            <div className="rpt-score-copy">
              <span className="rpt-score-kicker">Event Hub &amp; Lapangan</span>
              <h2>Kesiapan Pos</h2>
              <p className="rpt-score-sub">
                <strong>
                  {report.events.stations_ready}/{report.events.stations_total}
                </strong>{" "}
                pos siap · {report.events.total_sub_events} sub-event
              </p>
            </div>
            <RadialGauge percent={report.events.station_ready_rate} tone="amber" label="Kesiapan pos lapangan" />
          </div>
          <dl className="rpt-score-facts">
            <div>
              <dt>Progres tugas</dt>
              <dd>{report.events.avg_task_progress}%</dd>
            </div>
            <div>
              <dt>Tugas tuntas</dt>
              <dd>
                {report.events.tasks_done}/{report.events.tasks_total}
              </dd>
            </div>
          </dl>
        </article>

        <article className="rpt-score-card" data-tone="emerald">
          <div className="rpt-score-top">
            <div className="rpt-score-copy">
              <span className="rpt-score-kicker">Tata Kelola Rapat QR</span>
              <h2>Tindak Lanjut Rapat</h2>
              <p className="rpt-score-sub">
                <strong>{report.meetings.total_meetings}</strong> sesi ·{" "}
                <strong>{report.meetings.total_checkins}</strong> presensi
              </p>
            </div>
            <RadialGauge percent={computed.meetingActionRate} tone="emerald" label="Rasio tindak lanjut rapat selesai" />
          </div>
          <dl className="rpt-score-facts">
            <div>
              <dt>Rata-rata hadir</dt>
              <dd>{report.meetings.avg_attendees} orang</dd>
            </div>
            <div>
              <dt>Action item</dt>
              <dd>
                {report.meetings.action_items_done}/{report.meetings.action_items_total}
              </dd>
            </div>
          </dl>
        </article>

        <article className="rpt-score-card" data-tone="terracotta">
          <div className="rpt-score-top">
            <div className="rpt-score-copy">
              <span className="rpt-score-kicker">Eksternal &amp; Kemitraan</span>
              <h2>Forda, HMD, Sponsor</h2>
              <p className="rpt-score-sub">
                Forda <strong>{report.forda.permit_rate}%</strong> · HMD <strong>{report.permits.issued_rate}%</strong> ·
                Sponsor <strong>{report.sponsors.completion_rate}%</strong>
              </p>
            </div>
            <RadialGauge
              percent={computed.externalCompositeRate}
              tone="terracotta"
              label="Indeks kesiapan Forda, HMD, dan Sponsor"
            />
          </div>
          <dl className="rpt-score-facts">
            <div>
              <dt>Peserta Forda</dt>
              <dd>{report.forda.participant_rate}%</dd>
            </div>
            <div>
              <dt>Subsidi cair</dt>
              <dd>{report.forda.subsidy_disbursed} korwil</dd>
            </div>
          </dl>
        </article>
      </section>

      {/* Section 1: Analitik Request Lintas Divisi (Grafik Batang SVG) */}
      <section className="rpt-panel" aria-labelledby="sla-analytics-heading">
        <div className="rpt-panel-head">
          <div>
            <h2 id="sla-analytics-heading">Ketepatan SLA &amp; Distribusi Request Lintas Divisi</h2>
            <p className="rpt-panel-sub">
              Memetakan volume permintaan, rasio penyelesaian, serta antrean kritis per divisi dan kategori kerja.
            </p>
          </div>
          <RouteLink href="/workspace/requests" className="rpt-panel-link">
            Buka papan request →
          </RouteLink>
        </div>

        <div className="rpt-status-strip stagger-children" aria-label="Sebaran status request">
          <div className="rpt-status-box">
            <span>Total</span>
            <strong>{report.requests.total}</strong>
          </div>
          <div className="rpt-status-box" data-tone="amber">
            <span>Menunggu</span>
            <strong>{report.requests.pending}</strong>
          </div>
          <div className="rpt-status-box" data-tone="blue">
            <span>Dikerjakan</span>
            <strong>{report.requests.in_progress}</strong>
          </div>
          <div className="rpt-status-box" data-tone="terracotta">
            <span>Revisi</span>
            <strong>{report.requests.revision_requested}</strong>
          </div>
          <div className="rpt-status-box" data-tone="emerald">
            <span>Selesai</span>
            <strong>{report.requests.completed}</strong>
          </div>
          <div className="rpt-status-box" data-tone="danger">
            <span>Ditolak</span>
            <strong>{report.requests.rejected}</strong>
          </div>
        </div>

        <div className="rpt-charts-grid">
          {/* Grafik Batang SVG per Divisi */}
          <div className="rpt-chart-card">
            <div className="rpt-chart-head">
              <h3>Beban &amp; Penyelesaian per Divisi</h3>
              <div className="rpt-chart-legend" aria-hidden="true">
                <span className="rpt-leg rpt-leg-done">Selesai</span>
                <span className="rpt-leg rpt-leg-active">Aktif</span>
                <span className="rpt-leg rpt-leg-overdue">Lewat Tenggat</span>
              </div>
            </div>

            {report.requests.by_division.length > 0 ? (
              <ul className="rpt-bar-list">
                {report.requests.by_division.map((div) => {
                  const totalWidth = Math.max(8, Math.round((div.total / computed.maxDivTotal) * 200));
                  const doneWidth = div.total > 0 ? Math.round((div.completed / div.total) * totalWidth) : 0;
                  const activeNonOverdue = Math.max(0, div.active - div.overdue);
                  const activeWidth = div.total > 0 ? Math.round((activeNonOverdue / div.total) * totalWidth) : 0;
                  const overdueWidth =
                    div.overdue > 0 ? Math.max(6, Math.round((div.overdue / div.total) * totalWidth)) : 0;

                  return (
                    <li key={div.unit_id} className="rpt-bar-row cv-auto">
                      <div className="rpt-bar-row-top">
                        <strong className="rpt-bar-name">{div.unit_name}</strong>
                        <span className="rpt-bar-numbers">
                          {div.completed}/{div.total} selesai
                          {div.active > 0 ? ` · ${div.active} aktif` : ""}
                          {div.overdue > 0 ? ` · ${div.overdue} lewat` : ""}
                        </span>
                      </div>
                      <svg
                        className="rpt-svg-stacked"
                        viewBox="0 0 200 12"
                        preserveAspectRatio="none"
                        role="img"
                        aria-label={`${div.unit_name}: ${div.completed} selesai dari ${div.total} request, ${div.active} aktif, ${div.overdue} lewat tenggat`}
                      >
                        <rect className="rpt-svg-bar-track" x="0" y="0" width="200" height="12" rx="6" />
                        <g className="rpt-bar-grow">
                          <rect className="rpt-bar-total-ghost" x="0" y="0" width={totalWidth} height="12" rx="6" />
                          {doneWidth > 0 && (
                            <rect className="rpt-bar-seg-done" x="0" y="0" width={doneWidth} height="12" rx="4" />
                          )}
                          {activeWidth > 0 && (
                            <rect
                              className="rpt-bar-seg-active"
                              x={doneWidth}
                              y="0"
                              width={Math.min(activeWidth, 200 - doneWidth)}
                              height="12"
                              rx="3"
                            />
                          )}
                          {overdueWidth > 0 && (
                            <rect
                              className="rpt-bar-seg-overdue"
                              x={Math.min(doneWidth + activeWidth, 200 - overdueWidth)}
                              y="0"
                              width={overdueWidth}
                              height="12"
                              rx="3"
                            />
                          )}
                        </g>
                      </svg>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="rpt-empty-note">Belum ada request lintas divisi tercatat pada cakupan Anda.</p>
            )}
          </div>

          {/* Grafik Batang SVG per Kategori */}
          <div className="rpt-chart-card">
            <div className="rpt-chart-head">
              <h3>Sebaran &amp; Ketuntasan per Kategori</h3>
              <span className="rpt-chart-meta">{report.requests.by_category.length} kategori aktif</span>
            </div>

            {report.requests.by_category.length > 0 ? (
              <ul className="rpt-bar-list">
                {report.requests.by_category.map((cat) => {
                  const totalWidth = Math.max(10, Math.round((cat.total / computed.maxCatTotal) * 200));
                  const doneWidth = cat.total > 0 ? Math.round((cat.completed / cat.total) * totalWidth) : 0;
                  const pct = cat.total > 0 ? Math.round((cat.completed / cat.total) * 100) : 0;

                  return (
                    <li key={cat.category} className="rpt-bar-row cv-auto">
                      <div className="rpt-bar-row-top">
                        <strong className="rpt-bar-name">{categoryLabel(cat.category)}</strong>
                        <span className="rpt-bar-numbers">
                          {cat.completed}/{cat.total} ({pct}%)
                        </span>
                      </div>
                      <svg
                        className="rpt-svg-stacked"
                        viewBox="0 0 200 12"
                        preserveAspectRatio="none"
                        role="img"
                        aria-label={`${categoryLabel(cat.category)}: ${cat.completed} selesai dari ${cat.total}`}
                      >
                        <rect className="rpt-svg-bar-track" x="0" y="0" width="200" height="12" rx="6" />
                        <g className="rpt-bar-grow">
                          <rect className="rpt-bar-seg-cat-total" x="0" y="0" width={totalWidth} height="12" rx="6" />
                          {doneWidth > 0 && (
                            <rect className="rpt-bar-seg-done" x="0" y="0" width={doneWidth} height="12" rx="4" />
                          )}
                        </g>
                      </svg>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <p className="rpt-empty-note">Sebaran kategori akan muncul otomatis setelah request pertama dibuat.</p>
            )}
          </div>
        </div>
      </section>

      {/* Section 2: Kesiapan Event Hub, Rapat, & Koordinasi Eksternal */}
      <section className="rpt-bento-grid" aria-label="Rincian kesiapan operasional lintas modul">
        <article className="rpt-bento-card cv-auto">
          <div className="rpt-bento-head">
            <h2>Kesiapan Event Hub &amp; Pos</h2>
            <span className="rpt-bento-tag">{report.events.total_sub_events} sub-event</span>
          </div>

          <div className="rpt-progress-group">
            <div className="rpt-progress-item">
              <div className="rpt-progress-label">
                <span>Kesiapan Pos Lapangan</span>
                <strong>
                  {report.events.stations_ready}/{report.events.stations_total} ({report.events.station_ready_rate}%)
                </strong>
              </div>
              <MiniSvgBar
                percent={report.events.station_ready_rate}
                tone="emerald"
                label="Kesiapan pos lapangan"
              />
            </div>

            <div className="rpt-progress-item">
              <div className="rpt-progress-label">
                <span>Rata-rata Progres Tugas</span>
                <strong>{report.events.avg_task_progress}%</strong>
              </div>
              <MiniSvgBar
                percent={report.events.avg_task_progress}
                tone="blue"
                label="Rata-rata progres tugas"
              />
            </div>
          </div>

          <p className="rpt-bento-foot">
            <strong>{report.events.tasks_done}</strong> dari <strong>{report.events.tasks_total}</strong> tugas Event Hub
            mencapai status 100% tuntas.
          </p>
        </article>

        <article className="rpt-bento-card cv-auto">
          <div className="rpt-bento-head">
            <h2>Tata Kelola Rapat</h2>
            <RouteLink href="/workspace/meetings" className="rpt-panel-link">
              Buka Rapat QR →
            </RouteLink>
          </div>

          <dl className="rpt-mini-grid">
            <div>
              <dt>Sesi Rapat</dt>
              <dd>{report.meetings.total_meetings}</dd>
            </div>
            <div>
              <dt>Presensi Valid</dt>
              <dd>{report.meetings.total_checkins}</dd>
            </div>
            <div>
              <dt>Rata-rata Hadir</dt>
              <dd>{report.meetings.avg_attendees}</dd>
            </div>
            <div>
              <dt>Tindak Lanjut</dt>
              <dd>{computed.meetingActionRate}%</dd>
            </div>
          </dl>

          <div className="rpt-progress-item">
            <div className="rpt-progress-label">
              <span>Realisasi Action Items Notulensi</span>
              <strong>
                {report.meetings.action_items_done}/{report.meetings.action_items_total}
              </strong>
            </div>
            <MiniSvgBar
              percent={computed.meetingActionRate}
              tone="emerald"
              label="Realisasi tindak lanjut rapat"
            />
          </div>
        </article>

        <article className="rpt-bento-card cv-auto">
          <div className="rpt-bento-head">
            <h2>Forda, 39 HMD, &amp; Sponsor</h2>
            <RouteLink href="/workspace/timeline" className="rpt-panel-link">
              Lihat peta &amp; radar →
            </RouteLink>
          </div>

          <div className="rpt-progress-group">
            <div className="rpt-progress-item">
              <div className="rpt-progress-label">
                <span>Izin Sekolah Forda</span>
                <strong>
                  {report.forda.permitted_regions}/{report.forda.total_regions} ({report.forda.permit_rate}%)
                </strong>
              </div>
              <MiniSvgBar percent={report.forda.permit_rate} tone="emerald" label="Izin sekolah Forda" />
            </div>

            <div className="rpt-progress-item">
              <div className="rpt-progress-label">
                <span>Peserta Forda Terkonfirmasi</span>
                <strong>
                  {report.forda.confirmed_participants.toLocaleString("id-ID")}/
                  {report.forda.target_participants.toLocaleString("id-ID")} ({report.forda.participant_rate}%)
                </strong>
              </div>
              <MiniSvgBar percent={report.forda.participant_rate} tone="blue" label="Peserta Forda terkonfirmasi" />
            </div>

            <div className="rpt-progress-item">
              <div className="rpt-progress-label">
                <span>Surat Perizinan 39 HMD Terbit</span>
                <strong>
                  {report.permits.issued}/{report.permits.total} ({report.permits.issued_rate}%)
                </strong>
              </div>
              <MiniSvgBar percent={report.permits.issued_rate} tone="amber" label="Surat HMD terbit" />
            </div>

            <div className="rpt-progress-item">
              <div className="rpt-progress-label">
                <span>Deliverables Sponsor Selesai</span>
                <strong>
                  {report.sponsors.completed}/{report.sponsors.total} ({report.sponsors.completion_rate}%)
                </strong>
              </div>
              <MiniSvgBar percent={report.sponsors.completion_rate} tone="terracotta" label="Deliverables sponsor selesai" />
            </div>
          </div>
        </article>

        {/* KPI Capaian Sub-Event & QC Barang Pinjaman (Migrasi 30) */}
        {(report.kpi_scorecard || report.qc_summary) && (
          <article className="rpt-bento-card cv-auto">
            <div className="rpt-bento-head">
              <h2>KPI Sub-Event &amp; QC Logistik</h2>
              <RouteLink href="/workspace" className="rpt-panel-link">
                Buka Event Hub →
              </RouteLink>
            </div>

            <dl className="rpt-mini-grid">
              <div>
                <dt>KPI Berbobot</dt>
                <dd>{(report.kpi_scorecard?.weighted_achievement_pct ?? 0).toFixed(1)}%</dd>
              </div>
              <div>
                <dt>KPI Tercapai</dt>
                <dd>
                  {report.kpi_scorecard?.on_target_count ?? 0}/{report.kpi_scorecard?.total_indicators ?? 0}
                </dd>
              </div>
              <div>
                <dt>QC Layak</dt>
                <dd>
                  {report.qc_summary?.layak_count ?? 0}/{report.qc_summary?.total_items ?? 0}
                </dd>
              </div>
              <div>
                <dt>QC Catatan/Rusak</dt>
                <dd>
                  {(report.qc_summary?.rusak_ringan_count ?? 0) + (report.qc_summary?.tidak_layak_count ?? 0)}
                </dd>
              </div>
            </dl>

            {report.kpi_scorecard && report.kpi_scorecard.by_sub_event.length > 0 ? (
              <div className="rpt-progress-group">
                {report.kpi_scorecard.by_sub_event.map((sub) => (
                  <div key={sub.sub_event_id} className="rpt-progress-item">
                    <div className="rpt-progress-label">
                      <span>{sub.sub_event_name}</span>
                      <strong>
                        {sub.weighted_achievement_pct.toFixed(1)}% ({sub.indicator_count} KPI)
                      </strong>
                    </div>
                    <MiniSvgBar
                      percent={sub.weighted_achievement_pct}
                      tone={sub.weighted_achievement_pct >= 80 ? "emerald" : "amber"}
                      label={`KPI ${sub.sub_event_name}`}
                    />
                  </div>
                ))}
              </div>
            ) : (
              <p className="rpt-bento-foot">
                Belum ada indikator KPI sub-event yang diisi. Tambahkan KPI melalui tab <strong>KPI Capaian</strong> di Event Hub.
              </p>
            )}
          </article>
        )}

        {/* Keterisian SDM per Jalur Komando & Unit Kerja (Migrasi 34) */}
        {report.headcount && (
          <article className="rpt-bento-card cv-auto">
            <div className="rpt-bento-head">
              <h2>Keterisian SDM (Target {ILITS_2028_TARGET_SDM})</h2>
              <RouteLink href="/workspace/timeline" className="rpt-panel-link">
                Milestone &amp; Jalur →
              </RouteLink>
            </div>

            <dl className="rpt-mini-grid">
              <div>
                <dt>SDM Terisi / Kuota</dt>
                <dd>
                  {report.headcount.total_filled}/{report.headcount.total_quota > 0 ? report.headcount.total_quota : ILITS_2028_TARGET_SDM}
                </dd>
              </div>
              <div>
                <dt>Anggota Unik</dt>
                <dd>{report.headcount.distinct_members}</dd>
              </div>
            </dl>

            {report.headcount.by_track.length > 0 ? (
              <div className="rpt-progress-group">
                {report.headcount.by_track.map((tr) => (
                  <div key={tr.track} className="rpt-progress-item">
                    <div className="rpt-progress-label">
                      <span>
                        {commandTrackLabels[tr.track as CommandTrack] ?? tr.track} ({tr.unit_count} unit)
                      </span>
                      <strong>
                        {tr.filled}/{tr.quota > 0 ? tr.quota : "—"} ({tr.fill_rate}%)
                      </strong>
                    </div>
                    <MiniSvgBar
                      percent={tr.fill_rate}
                      tone={tr.track === "BPH" ? "terracotta" : tr.track === "INTERNAL" ? "blue" : "emerald"}
                      label={`Keterisian ${tr.track}`}
                    />
                  </div>
                ))}
              </div>
            ) : (
              <p className="rpt-bento-foot">
                Atur kuota jabatan tiap unit agar rasio keterisian SDM lintas Jalur Internal &amp; Eksternal terhitung otomatis.
              </p>
            )}

            {report.headcount.by_unit.length > 0 && (
              <ul className="rpt-hc-unit-list" aria-label="Rincian keterisian SDM per unit">
                {report.headcount.by_unit.slice(0, 8).map((u) => (
                  <li key={u.workspace_id} className="rpt-hc-unit-row">
                    <span>{u.name}</span>
                    <strong>
                      {u.filled}/{u.quota > 0 ? u.quota : "—"}
                    </strong>
                  </li>
                ))}
              </ul>
            )}
          </article>
        )}
      </section>

      {/* Section 3: Kesehatan Kas & Realisasi Anggaran — TERISOLASI KETAT (hanya jika can_see_finance && finance !== null) */}
      {showFinance && report.finance ? (
        <section className="rpt-finance-panel" aria-labelledby="finance-health-heading">
          <div className="rpt-panel-head">
            <div>
              <span className="rpt-finance-kicker">Khusus Kasubdiv / Wakasubdiv ke atas</span>
              <h2 id="finance-health-heading">Kesehatan Kas &amp; Realisasi Anggaran</h2>
              <p className="rpt-panel-sub">
                Agregasi pemasukan, pengeluaran terverifikasi, antrean approval maker-checker, serta serapan pagu RAB aktif.
              </p>
            </div>
            {report.finance.pending_approvals > 0 && (
              <span className="rpt-pending-pill">{report.finance.pending_approvals} transaksi menunggu approval</span>
            )}
          </div>

          <div className="rpt-finance-grid stagger-children">
            <div className="rpt-fin-card" data-tone="emerald">
              <span>Total Pemasukan Terverifikasi</span>
              <strong>{rupiah(report.finance.total_income)}</strong>
            </div>
            <div className="rpt-fin-card" data-tone="terracotta">
              <span>Total Keluar &amp; Simpanan</span>
              <strong>{rupiah(report.finance.total_outgoing)}</strong>
            </div>
            <div className="rpt-fin-card" data-tone="navy">
              <span>Saldo Kas Tersedia</span>
              <strong>{rupiah(report.finance.total_balance)}</strong>
            </div>
            <div className="rpt-fin-card" data-tone="amber">
              <span>Antrean Persetujuan Kas</span>
              <strong>{report.finance.pending_approvals}</strong>
            </div>
          </div>

          <div className="rpt-budget-box">
            <div className="rpt-progress-label">
              <span>Realisasi Anggaran (RAB Aktif)</span>
              <strong>
                {rupiah(report.finance.budgets_total_realized)} / {rupiah(report.finance.budgets_total_amount)} (
                {report.finance.budget_utilization_rate}%)
              </strong>
            </div>
            <MiniSvgBar
              percent={report.finance.budget_utilization_rate}
              tone={report.finance.budget_utilization_rate > 90 ? "danger" : "emerald"}
              label="Realisasi anggaran aktif"
            />
          </div>
        </section>
      ) : (
        <aside className="rpt-scope-note" aria-label="Catatan cakupan laporan operasional">
          <strong>Cakupan Laporan Operasional</strong>
          <p>
            Laporan kinerja ini difokuskan pada indikator operasional, ketepatan SLA koordinasi lintas divisi, kesiapan
            Event Hub, tata kelola rapat, serta progres Forda, perizinan, dan deliverables sesuai cakupan peran Anda.
          </p>
        </aside>
      )}
    </div>
  );
}
