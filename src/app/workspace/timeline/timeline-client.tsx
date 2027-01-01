"use client";

import { memo, useDeferredValue, useMemo, useState } from "react";
import { IndonesiaFordaMap } from "@/components/indonesia-forda-map";
import { RouteLink } from "@/components/route-link";
import {
  commandTrackShortLabels,
  orgCommandTracks,
  type OrgCommandTrack,
} from "@/modules/access/org-blueprint";
import { orgUnitShortLabels } from "@/modules/access/policy";
import { deliverableStatusLabels, fordaPermitLabels, permitStageLabels, subsidyLabels } from "@/modules/ops/types";
import { requestStatusLabels } from "@/modules/requests/types";
import {
  detectTimelineCollisions,
  milestoneKindLabels,
  workloadLevelLabels,
  type CommandTimelineResponse,
  type TimelineMilestoneItem,
  type TimelineMilestoneKind,
  type UnitWorkloadItem,
  type WorkloadLevel,
} from "@/modules/timeline/types";
import { MilestonesBoard } from "./milestones-board";

type ActiveTab = "radar" | "milestones" | "linimasa" | "forda";
type KindFilter = "ALL" | TimelineMilestoneKind;
type TrackFilter = "ALL" | OrgCommandTrack;

const KIND_FILTERS: Array<{ value: KindFilter; label: string }> = [
  { value: "ALL", label: "Semua" },
  { value: "EVENT", label: milestoneKindLabels.EVENT },
  { value: "PERMIT", label: milestoneKindLabels.PERMIT },
  { value: "SPONSOR", label: milestoneKindLabels.SPONSOR },
  { value: "REQUEST", label: milestoneKindLabels.REQUEST },
];

function formatDateId(isoDate: string): { dayNum: string; monthYear: string; full: string } {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(isoDate)) {
    return { dayNum: "—", monthYear: isoDate, full: isoDate };
  }
  const d = new Date(`${isoDate}T00:00:00Z`);
  if (Number.isNaN(d.getTime())) {
    return { dayNum: "—", monthYear: isoDate, full: isoDate };
  }
  try {
    const dayNum = new Intl.DateTimeFormat("id-ID", { day: "2-digit", timeZone: "UTC" }).format(d);
    const monthYear = new Intl.DateTimeFormat("id-ID", {
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    }).format(d);
    const full = new Intl.DateTimeFormat("id-ID", {
      weekday: "short",
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    }).format(d);
    return { dayNum, monthYear, full };
  } catch {
    return { dayNum: isoDate.slice(8, 10), monthYear: isoDate.slice(0, 7), full: isoDate };
  }
}

function formatGeneratedWib(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  try {
    return `${new Intl.DateTimeFormat("id-ID", {
      day: "numeric",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "Asia/Jakarta",
    }).format(d)} WIB`;
  } catch {
    return "";
  }
}

function formatMilestoneStatus(item: TimelineMilestoneItem): string {
  if (item.status === "TERJADWAL") return "Terjadwal";
  if (item.kind === "PERMIT" && item.status in permitStageLabels) {
    return permitStageLabels[item.status as keyof typeof permitStageLabels];
  }
  if (item.kind === "SPONSOR" && item.status in deliverableStatusLabels) {
    return deliverableStatusLabels[item.status as keyof typeof deliverableStatusLabels];
  }
  if (item.kind === "REQUEST" && item.status in requestStatusLabels) {
    return requestStatusLabels[item.status as keyof typeof requestStatusLabels];
  }
  return item.status;
}

function barPercent(score: number, maxScore: number): number {
  if (score <= 0) return 4;
  const ceiling = Math.max(16, maxScore);
  return Math.min(100, Math.max(8, Math.round((score / ceiling) * 100)));
}

const WorkloadCard = memo(function WorkloadCard({
  unit,
  maxScore,
}: {
  unit: UnitWorkloadItem;
  maxScore: number;
}) {
  const fillPct = barPercent(unit.load_score, maxScore);
  const totalActive =
    unit.pending_requests
    + unit.in_progress_requests
    + unit.revision_requests
    + unit.pending_permits
    + unit.pending_sponsors;

  return (
    <article className="tl-workload-card cv-auto" data-level={unit.load_level}>
      <div className="tl-workload-head">
        <div className="tl-workload-identity">
          <div className="tl-workload-pills">
            {unit.unit_type && (
              <span className="tl-unit-tag" data-unit={unit.unit_type}>
                {orgUnitShortLabels[unit.unit_type]}
              </span>
            )}
            {unit.command_track && unit.command_track !== "PERSONAL" && (
              <span className="tl-track-badge" data-track={unit.command_track}>
                {commandTrackShortLabels[unit.command_track]}
              </span>
            )}
            {typeof unit.member_count === "number" && (
              <span className="tl-parent-tag">
                {unit.headcount_quota_total && unit.headcount_quota_total > 0
                  ? `${unit.member_count}/${unit.headcount_quota_total} SDM`
                  : `${unit.member_count} SDM`}
              </span>
            )}
            {unit.parent_name && <span className="tl-parent-tag">Induk: {unit.parent_name}</span>}
          </div>
          <h3 className="tl-workload-title">
            <RouteLink href={`/workspace/${unit.id}`} className="tl-unit-link">
              {unit.name}
            </RouteLink>
          </h3>
        </div>

        <span className="tl-level-badge" data-level={unit.load_level}>
          {workloadLevelLabels[unit.load_level]}
        </span>
      </div>

      <div className="tl-load-meter" aria-label={`Skor beban ${unit.name}: ${unit.load_score}`}>
        <div className="tl-load-meter-top">
          <span className="tl-load-meter-label">Indeks beban aktif ({totalActive} item)</span>
          <strong className="tl-load-score">Skor {unit.load_score}</strong>
        </div>
        <div className="tl-load-track" role="presentation">
          <span
            className="tl-load-fill"
            data-level={unit.load_level}
            style={{ width: `${fillPct}%` }}
          />
        </div>
      </div>

      <dl className="tl-workload-metrics">
        <div className="tl-metric-cell" data-warn={unit.pending_requests > 0 ? "true" : undefined}>
          <dt>Menunggu</dt>
          <dd>{unit.pending_requests}</dd>
        </div>
        <div className="tl-metric-cell">
          <dt>Dikerjakan</dt>
          <dd>{unit.in_progress_requests}</dd>
        </div>
        <div className="tl-metric-cell" data-warn={unit.revision_requests > 0 ? "true" : undefined}>
          <dt>Revisi</dt>
          <dd>{unit.revision_requests}</dd>
        </div>
        <div className="tl-metric-cell" data-danger={unit.overdue_requests > 0 ? "true" : undefined}>
          <dt>Lewat Tenggat</dt>
          <dd>{unit.overdue_requests}</dd>
        </div>
        <div className="tl-metric-cell">
          <dt>Izin HMD Aktif</dt>
          <dd>{unit.pending_permits}</dd>
        </div>
        <div className="tl-metric-cell">
          <dt>Sponsor Aktif</dt>
          <dd>{unit.pending_sponsors}</dd>
        </div>
      </dl>

      <div className="tl-workload-foot">
        <RouteLink href={`/workspace/${unit.id}`} className="tl-foot-link">
          Buka unit →
        </RouteLink>
        <RouteLink href="/workspace/requests" className="tl-foot-link">
          Lihat antrean request
        </RouteLink>
      </div>
    </article>
  );
});

export function TimelineClient({ initialData }: { initialData: CommandTimelineResponse }) {
  const [data, setData] = useState<CommandTimelineResponse>(initialData);
  const [activeTab, setActiveTab] = useState<ActiveTab>("radar");
  const [radarTrackFilter, setRadarTrackFilter] = useState<TrackFilter>("ALL");
  const [kindFilter, setKindFilter] = useState<KindFilter>("ALL");
  const [overdueOnly, setOverdueOnly] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const deferredSearchQuery = useDeferredValue(searchQuery);
  const [selectedRegionId, setSelectedRegionId] = useState<string | null>(
    initialData.forda_regions[0]?.id ?? null,
  );
  const [refreshing, setRefreshing] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{ kind: "info" | "error"; text: string } | null>(null);

  const collisions = useMemo(() => detectTimelineCollisions(data.timeline_items), [data.timeline_items]);

  const summaryStats = useMemo(() => {
    let overloadCount = 0;
    let padatCount = 0;
    let maxScore = 0;
    for (const u of data.units_workload) {
      if (u.load_level === "OVERLOAD") overloadCount += 1;
      else if (u.load_level === "PADAT") padatCount += 1;
      if (u.load_score > maxScore) maxScore = u.load_score;
    }
    let overdueItems = 0;
    for (const i of data.timeline_items) {
      if (i.overdue) overdueItems += 1;
    }
    let fordaApproved = 0;
    for (const r of data.forda_regions) {
      if (r.school_permit_status === "APPROVED") fordaApproved += 1;
    }
    return {
      overloadCount,
      padatCount,
      overdueItems,
      fordaApproved,
      maxScore,
    };
  }, [data]);

  const filteredItems = useMemo(() => {
    const q = deferredSearchQuery.trim().toLowerCase();
    return data.timeline_items.filter((item) => {
      if (kindFilter !== "ALL" && item.kind !== kindFilter) return false;
      if (overdueOnly && !item.overdue) return false;
      if (q) {
        const hay = `${item.title} ${item.unit_name} ${milestoneKindLabels[item.kind]}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [data.timeline_items, kindFilter, overdueOnly, deferredSearchQuery]);

  const filteredUnitsWorkload = useMemo(() => {
    if (radarTrackFilter === "ALL") return data.units_workload;
    return data.units_workload.filter((unit) => unit.command_track === radarTrackFilter);
  }, [data.units_workload, radarTrackFilter]);

  const orgMilestones = data.org_milestones ?? [];
  const manageableUnits = data.manageable_units ?? [];

  const regionsById = useMemo(
    () => new Map(data.forda_regions.map((region) => [region.id, region])),
    [data.forda_regions],
  );

  const selectedRegion = useMemo(
    () => (selectedRegionId ? (regionsById.get(selectedRegionId) ?? null) : null),
    [regionsById, selectedRegionId],
  );

  async function handleRefresh() {
    setRefreshing(true);
    setStatusMessage(null);
    try {
      const response = await fetch("/api/timeline", { cache: "no-store" });
      const payload = (await response.json().catch(() => null)) as
        | (CommandTimelineResponse & { error?: string })
        | null;
      if (!response.ok || !payload || payload.error) {
        setStatusMessage({
          kind: "error",
          text: payload?.error ?? "Gagal memuat ulang data timeline. Coba lagi sebentar.",
        });
        return;
      }
      setData(payload);
      setStatusMessage({ kind: "info", text: "Data radar beban dan linimasa telah diperbarui." });
    } catch {
      setStatusMessage({ kind: "error", text: "Koneksi terputus saat memperbarui data timeline." });
    } finally {
      setRefreshing(false);
    }
  }

  const workloadLegend: WorkloadLevel[] = ["OVERLOAD", "PADAT", "SEDANG", "RINGAN"];
  const generatedLabel = formatGeneratedWib(data.generated_at);

  return (
    <div className="tl-shell" aria-busy={refreshing}>
      {/* Strip Telemetri Ringkas */}
      <section className="tl-kpi-strip stagger-children" aria-label="Ringkasan radar beban dan linimasa">
        <button
          type="button"
          className="tl-kpi-card"
          data-tone={summaryStats.overloadCount > 0 ? "danger" : "amber"}
          data-active={activeTab === "radar" ? "true" : "false"}
          onClick={() => setActiveTab("radar")}
        >
          <span className="tl-kpi-label">Beban Divisi Kritis</span>
          <strong className="tl-kpi-value">{summaryStats.overloadCount}</strong>
          <span className="tl-kpi-hint">
            {summaryStats.overloadCount > 0
              ? `Overload · ${summaryStats.padatCount} padat dari ${data.units_workload.length} unit`
              : `${summaryStats.padatCount} padat dari ${data.units_workload.length} unit terpantau`}
          </span>
        </button>

        <button
          type="button"
          className="tl-kpi-card"
          data-tone={collisions.length > 0 ? "amber" : "emerald"}
          data-active={activeTab === "radar" ? "true" : "false"}
          onClick={() => setActiveTab("radar")}
        >
          <span className="tl-kpi-label">Pekan Bentrok Terdeteksi</span>
          <strong className="tl-kpi-value">{collisions.length}</strong>
          <span className="tl-kpi-hint">
            {collisions.length > 0
              ? "≥ 3 tenggat atau ≥ 2 divisi bertabrakan"
              : "Distribusi pekan lintas divisi terkendali"}
          </span>
        </button>

        <button
          type="button"
          className="tl-kpi-card"
          data-tone={summaryStats.overdueItems > 0 ? "danger" : "blue"}
          data-active={activeTab === "linimasa" ? "true" : "false"}
          onClick={() => setActiveTab("linimasa")}
        >
          <span className="tl-kpi-label">Linimasa Lintas Divisi</span>
          <strong className="tl-kpi-value">{data.timeline_items.length}</strong>
          <span className="tl-kpi-hint">
            {summaryStats.overdueItems > 0
              ? `${summaryStats.overdueItems} agenda lewat tenggat`
              : "Seluruh tenggat masih dalam jadwal"}
          </span>
        </button>

        <button
          type="button"
          className="tl-kpi-card"
          data-tone="emerald"
          data-active={activeTab === "forda" ? "true" : "false"}
          onClick={() => setActiveTab("forda")}
        >
          <span className="tl-kpi-label">Kesiapan Forda Nasional</span>
          <strong className="tl-kpi-value">
            {summaryStats.fordaApproved}/{data.forda_regions.length}
          </strong>
          <span className="tl-kpi-hint">Korwil dengan izin sekolah disetujui</span>
        </button>
      </section>

      {/* Toolbar Tab & Refresh */}
      <div className="tl-toolbar">
        <div className="tl-tablist" role="tablist" aria-label="Tampilan Command Timeline">
          <button
            type="button"
            role="tab"
            id="tab-radar"
            aria-selected={activeTab === "radar"}
            aria-controls="panel-radar"
            className="tl-tab"
            onClick={() => setActiveTab("radar")}
          >
            <span>Radar Beban &amp; Bentrok</span>
            <span className="tl-tab-count" data-alert={summaryStats.overloadCount + collisions.length > 0 ? "true" : undefined}>
              {data.units_workload.length}
            </span>
          </button>

          <button
            type="button"
            role="tab"
            id="tab-milestones"
            aria-selected={activeTab === "milestones"}
            aria-controls="panel-milestones"
            className="tl-tab"
            onClick={() => setActiveTab("milestones")}
          >
            <span>Milestone Gerbang</span>
            <span className="tl-tab-count">{orgMilestones.length}</span>
          </button>

          <button
            type="button"
            role="tab"
            id="tab-linimasa"
            aria-selected={activeTab === "linimasa"}
            aria-controls="panel-linimasa"
            className="tl-tab"
            onClick={() => setActiveTab("linimasa")}
          >
            <span>Linimasa Terpadu</span>
            <span className="tl-tab-count">{data.timeline_items.length}</span>
          </button>

          <button
            type="button"
            role="tab"
            id="tab-forda"
            aria-selected={activeTab === "forda"}
            aria-controls="panel-forda"
            className="tl-tab"
            onClick={() => setActiveTab("forda")}
          >
            <span>Peta Forda Nasional</span>
            <span className="tl-tab-count">{data.forda_regions.length}</span>
          </button>
        </div>

        <div className="tl-toolbar-meta">
          {generatedLabel && <span className="tl-updated-note">Pembaruan: {generatedLabel}</span>}
          <button
            type="button"
            className="secondary tl-refresh-btn"
            onClick={handleRefresh}
            disabled={refreshing}
          >
            {refreshing ? "Memuat…" : "Muat ulang"}
          </button>
        </div>
      </div>

      {statusMessage && (
        <p
          role={statusMessage.kind === "error" ? "alert" : "status"}
          className={statusMessage.kind === "error" ? "notice notice-error" : "notice notice-info"}
        >
          {statusMessage.text}
        </p>
      )}

      {/* TAB 1: Radar Beban Kerja & Deteksi Bentrok */}
      {activeTab === "radar" && (
        <div id="panel-radar" role="tabpanel" aria-labelledby="tab-radar" className="tl-panel">
          {/* Peringatan Pekan Bentrok (Collision Detector) */}
          <section className="tl-section" aria-labelledby="collision-heading">
            <div className="tl-section-head">
              <div>
                <h2 id="collision-heading">Peringatan Pekan Bentrok (Collision Detector)</h2>
                <p className="tl-section-sub">
                  Menyorot pekan Senin–Minggu dengan ≥ 3 tenggat atau ≥ 2 divisi yang bertabrakan jadwal agar PO &amp; Kadiv
                  bisa menggeser prioritas sebelum bottleneck terjadi.
                </p>
              </div>
              <span className="tl-section-pill" data-alert={collisions.length > 0 ? "true" : "false"}>
                {collisions.length > 0 ? `${collisions.length} pekan padat` : "Aman · 0 bentrok"}
              </span>
            </div>

            {collisions.length > 0 ? (
              <div className="tl-collision-grid">
                {collisions.map((bucket) => (
                  <article
                    key={bucket.weekStart}
                    className="tl-collision-card cv-auto"
                    data-has-overdue={bucket.overdueCount > 0 ? "true" : "false"}
                  >
                    <div className="tl-collision-head">
                      <div>
                        <span className="tl-collision-kicker">Pekan Bentrok</span>
                        <h3 className="tl-collision-week">{bucket.weekLabel}</h3>
                      </div>
                      <div className="tl-collision-badges">
                        <span className="tl-collision-count">{bucket.count} tenggat</span>
                        {bucket.overdueCount > 0 && (
                          <span className="tl-overdue-badge">{bucket.overdueCount} lewat tenggat</span>
                        )}
                      </div>
                    </div>

                    <div className="tl-collision-units" aria-label="Divisi terdampak">
                      {bucket.units.map((unitName) => (
                        <span key={unitName} className="tl-collision-unit-chip">
                          {unitName}
                        </span>
                      ))}
                    </div>

                    <ul className="tl-collision-items">
                      {bucket.items.map((item) => (
                        <li key={`${item.kind}-${item.id}`} className="tl-collision-item">
                          <div className="tl-collision-item-main">
                            <span className="tl-kind-dot" data-kind={item.kind} aria-hidden="true" />
                            <span className="tl-collision-item-date">{formatDateId(item.target_date).full}</span>
                            <span className="tl-kind-chip" data-kind={item.kind}>
                              {milestoneKindLabels[item.kind]}
                            </span>
                            {item.overdue && <span className="tl-inline-overdue">Lewat</span>}
                          </div>
                          <div className="tl-collision-item-row">
                            <div className="tl-collision-item-copy">
                              <strong>{item.title}</strong>
                              <span>{item.unit_name}</span>
                            </div>
                            <RouteLink href={item.href} className="tl-inline-link">
                              Buka →
                            </RouteLink>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </article>
                ))}
              </div>
            ) : (
              <div className="tl-empty-card tl-empty-calm">
                <span className="tl-empty-badge">Jadwal Seimbang</span>
                <h3>Tidak ada pekan bentrok lintas divisi saat ini</h3>
                <p>
                  Pekan dengan penumpukan ≥ 3 tenggat atau tabrakan ≥ 2 divisi akan muncul otomatis di sini beserta daftar
                  agenda terkait.
                </p>
              </div>
            )}
          </section>

          {/* Radar Beban per Divisi / Sub-Divisi */}
          <section className="tl-section" aria-labelledby="workload-heading">
            <div className="tl-section-head">
              <div>
                <h2 id="workload-heading">Radar Beban per Divisi &amp; Sub-Divisi</h2>
                <p className="tl-section-sub">
                  Agregasi antrean request masuk, revisi aktif, keterlambatan SLA, perizinan 39 HMD, dan deliverables
                  sponsor pada unit yang Anda pantau.
                </p>
              </div>

              <div className="tl-legend" aria-label="Legenda tingkat beban kerja">
                {workloadLegend.map((level) => (
                  <span key={level} className="tl-level-badge tl-level-badge-sm" data-level={level}>
                    {workloadLevelLabels[level]}
                  </span>
                ))}
              </div>
            </div>

            <div className="tl-kind-filters" role="group" aria-label="Filter jalur komando radar beban">
              <button
                type="button"
                className="tl-filter-pill"
                aria-pressed={radarTrackFilter === "ALL"}
                onClick={() => setRadarTrackFilter("ALL")}
              >
                Semua Jalur ({data.units_workload.length})
              </button>
              {orgCommandTracks.map((track) => (
                <button
                  key={track}
                  type="button"
                  className="tl-filter-pill"
                  aria-pressed={radarTrackFilter === track}
                  data-track={track}
                  onClick={() => setRadarTrackFilter(track)}
                >
                  {commandTrackShortLabels[track]} ({data.units_workload.filter((u) => u.command_track === track).length})
                </button>
              ))}
            </div>

            {filteredUnitsWorkload.length > 0 ? (
              <div className="tl-workload-grid">
                {filteredUnitsWorkload.map((unit) => (
                  <WorkloadCard key={unit.id} unit={unit} maxScore={summaryStats.maxScore} />
                ))}
              </div>
            ) : (
              <div className="tl-empty-card">
                <h3>Belum ada unit organisasi yang terpantau</h3>
                <p>
                  Pastikan akun ITS Anda sudah terdaftar pada minimal satu workspace organisasi ILITS 2028 untuk melihat
                  radar beban kerja unit.
                </p>
                <RouteLink href="/workspace" className="secondary">
                  Kembali ke daftar workspace
                </RouteLink>
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB 1B: Milestone Gate Tracker Lintas Divisi (Fase 1-5) */}
      {activeTab === "milestones" && (
        <div id="panel-milestones" role="tabpanel" aria-labelledby="tab-milestones" className="tl-panel">
          <MilestonesBoard
            milestones={orgMilestones}
            manageableUnits={manageableUnits}
            isExecutive={data.is_executive}
            onMutated={handleRefresh}
          />
        </div>
      )}

      {/* TAB 2: Linimasa Terpadu Lintas Divisi */}
      {activeTab === "linimasa" && (
        <div id="panel-linimasa" role="tabpanel" aria-labelledby="tab-linimasa" className="tl-panel">
          <section className="tl-section" aria-labelledby="linimasa-heading">
            <div className="tl-section-head">
              <div>
                <h2 id="linimasa-heading">Linimasa Terpadu Lintas Divisi</h2>
                <p className="tl-section-sub">
                  Seluruh tenggat sub-event, surat perizinan 39 HMD, kewajiban sponsor, dan request divisi aktif dalam satu
                  urutan kronologis.
                </p>
              </div>
              <span className="tl-section-pill" data-alert="false">
                Menampilkan {filteredItems.length} dari {data.timeline_items.length}
              </span>
            </div>

            <div className="tl-filter-card">
              <div className="tl-kind-filters" role="group" aria-label="Filter jenis agenda timeline">
                {KIND_FILTERS.map((opt) => (
                  <button
                    key={opt.value}
                    type="button"
                    className="tl-filter-pill"
                    aria-pressed={kindFilter === opt.value}
                    data-kind={opt.value}
                    onClick={() => setKindFilter(opt.value)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>

              <div className="tl-filter-controls">
                <label className="tl-check-filter">
                  <input
                    type="checkbox"
                    checked={overdueOnly}
                    onChange={(e) => setOverdueOnly(e.target.checked)}
                  />
                  <span>Hanya Lewat Tenggat ({summaryStats.overdueItems})</span>
                </label>

                <div className="tl-search-box">
                  <label htmlFor="tl-search" className="sr-only">
                    Cari judul atau unit
                  </label>
                  <input
                    id="tl-search"
                    type="search"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Cari agenda, HMD, sponsor, atau unit…"
                  />
                </div>

                {(kindFilter !== "ALL" || overdueOnly || searchQuery.trim() !== "") && (
                  <button
                    type="button"
                    className="secondary tl-reset-btn"
                    onClick={() => {
                      setKindFilter("ALL");
                      setOverdueOnly(false);
                      setSearchQuery("");
                    }}
                  >
                    Reset filter
                  </button>
                )}
              </div>
            </div>

            {filteredItems.length > 0 ? (
              <ol className="tl-stream">
                {filteredItems.map((item) => {
                  const dt = formatDateId(item.target_date);
                  return (
                    <li
                      key={`${item.kind}-${item.id}`}
                      className="tl-stream-item cv-auto"
                      data-kind={item.kind}
                      data-overdue={item.overdue ? "true" : "false"}
                    >
                      <div className="tl-date-stamp" aria-label={`Tanggal target ${dt.full}`}>
                        <span className="tl-date-day">{dt.dayNum}</span>
                        <span className="tl-date-month">{dt.monthYear}</span>
                      </div>

                      <div className="tl-stream-body">
                        <div className="tl-stream-badges">
                          <span className="tl-kind-chip" data-kind={item.kind}>
                            {milestoneKindLabels[item.kind]}
                          </span>
                          <span className="tl-unit-inline">{item.unit_name}</span>
                          <span className="tl-status-chip">{formatMilestoneStatus(item)}</span>
                          {item.overdue && <span className="tl-overdue-badge">Lewat Tenggat</span>}
                        </div>

                        <h3 className="tl-stream-title">{item.title}</h3>
                        <p className="tl-stream-date-full">Target: {dt.full}</p>
                      </div>

                      <div className="tl-stream-action">
                        <RouteLink href={item.href} className="secondary tl-open-btn">
                          Buka modul →
                        </RouteLink>
                      </div>
                    </li>
                  );
                })}
              </ol>
            ) : (
              <div className="tl-empty-card">
                <h3>Tidak ada agenda yang cocok dengan filter</h3>
                <p>
                  {data.timeline_items.length === 0
                    ? "Belum ada tanggal sub-event, tenggat perizinan HMD, sponsor, atau request aktif yang tercatat."
                    : "Ubah pilihan kategori atau matikan filter lewat tenggat untuk melihat agenda lainnya."}
                </p>
                {data.timeline_items.length > 0 && (
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => {
                      setKindFilter("ALL");
                      setOverdueOnly(false);
                      setSearchQuery("");
                    }}
                  >
                    Tampilkan semua agenda
                  </button>
                )}
              </div>
            )}
          </section>
        </div>
      )}

      {/* TAB 3: Peta Kesiapan Forda Nasional */}
      {activeTab === "forda" && (
        <div id="panel-forda" role="tabpanel" aria-labelledby="tab-forda" className="tl-panel">
          <section className="tl-section" aria-label="Peta kesiapan Forum Daerah nasional">
            <IndonesiaFordaMap
              regions={data.forda_regions}
              selectedRegionId={selectedRegionId}
              onSelectRegion={(region) => setSelectedRegionId(region?.id ?? null)}
              title="Peta Kesiapan Forda Nusantara"
              subtitle="Agregasi real-time izin sekolah, target peserta, dan status subsidi seluruh korwil"
            />

            {selectedRegion && (
              <aside className="tl-forda-detail" aria-label={`Detail korwil ${selectedRegion.region_name}`}>
                <div className="tl-forda-detail-main">
                  <div className="tl-workload-pills">
                    <span className="tl-kind-chip" data-kind="EVENT">
                      {selectedRegion.workspace_name}
                    </span>
                    <span className="tl-status-chip">
                      {fordaPermitLabels[selectedRegion.school_permit_status]}
                    </span>
                    <span className="tl-status-chip">
                      Subsidi: {subsidyLabels[selectedRegion.subsidy_status]}
                    </span>
                  </div>
                  <h3>{selectedRegion.region_name}</h3>
                  <p className="tl-forda-detail-meta">
                    Koordinator: <strong>{selectedRegion.coordinator}</strong>
                    <span aria-hidden="true"> · </span>
                    Peserta terkonfirmasi:{" "}
                    <strong className="tl-tabular">
                      {selectedRegion.confirmed_participants.toLocaleString("id-ID")} /{" "}
                      {selectedRegion.target_participants.toLocaleString("id-ID")}
                    </strong>
                  </p>
                  {selectedRegion.note && <p className="tl-forda-detail-note">{selectedRegion.note}</p>}
                </div>

                <div className="tl-forda-detail-actions">
                  <RouteLink href={`/workspace/${selectedRegion.workspace_id}/ops`} className="primary">
                    Kelola di Koordinasi →
                  </RouteLink>
                  {selectedRegion.drive_url && (
                    <a
                      href={selectedRegion.drive_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="secondary"
                    >
                      Berkas Drive ↗
                    </a>
                  )}
                </div>
              </aside>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
