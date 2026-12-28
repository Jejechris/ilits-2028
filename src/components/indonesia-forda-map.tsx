"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import {
  INDONESIA_ZONES,
  ISLAND_GROUPS,
  ITS_SURABAYA_POINT,
  MAP_VIEWBOX_HEIGHT,
  MAP_VIEWBOX_WIDTH,
  ZONE_READINESS_META,
  resolveIndonesiaZone,
  summarizeIndonesiaZones,
  type IslandFilter,
  type ZoneReadiness,
  type ZoneSummary,
} from "@/modules/ops/indonesia-regions";
import {
  fordaPermitLabels,
  subsidyLabels,
  type FordaPermitStatus,
  type SubsidyStatus,
} from "@/modules/ops/types";
import "./indonesia-forda-map.css";

export interface FordaMapItem {
  id: string;
  region_name: string;
  province_code?: string | null;
  coordinator: string;
  school_permit_status: FordaPermitStatus;
  target_participants: number;
  confirmed_participants: number;
  subsidy_status: SubsidyStatus;
  drive_url: string | null;
  note: string | null;
  workspace_name?: string | null;
}

type ViewBoxTuple = readonly [number, number, number, number];

const READINESS_PRIORITY: Record<ZoneReadiness, number> = {
  ATTENTION: 0,
  PROGRESS: 1,
  READY: 2,
  EMPTY: 3,
};

const LAT_LINES = [
  { y: 60, label: "5°LU", equator: false },
  { y: 155, label: "0° KHATULISTIWA", equator: true },
  { y: 250, label: "5°LS", equator: false },
  { y: 345, label: "10°LS", equator: false },
] as const;

const LON_LINES = [
  { x: 127, label: "100°BT" },
  { x: 320, label: "110°BT" },
  { x: 514, label: "120°BT" },
  { x: 708, label: "130°BT" },
  { x: 901, label: "140°BT" },
] as const;

function buildConnectionArc(targetX: number, targetY: number): string {
  const sx = ITS_SURABAYA_POINT.x;
  const sy = ITS_SURABAYA_POINT.y;
  const dx = targetX - sx;
  const dy = targetY - sy;
  const dist = Math.hypot(dx, dy);
  const lift = Math.min(54, Math.max(14, dist * 0.16));
  const mx = (sx + targetX) / 2;
  const my = (sy + targetY) / 2 - lift;
  return `M ${sx} ${sy} Q ${mx.toFixed(1)} ${my.toFixed(1)} ${targetX} ${targetY}`;
}

function useAnimatedViewBox(target: ViewBoxTuple): ViewBoxTuple {
  const [current, setCurrent] = useState<ViewBoxTuple>(target);
  const currentRef = useRef<ViewBoxTuple>(target);

  useEffect(() => {
    const start = currentRef.current;
    if (
      start[0] === target[0] &&
      start[1] === target[1] &&
      start[2] === target[2] &&
      start[3] === target[3]
    ) {
      return;
    }

    const prefersReduced =
      typeof window !== "undefined" &&
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

    if (prefersReduced || typeof window === "undefined") {
      currentRef.current = target;
      setCurrent(target);
      return;
    }

    let rafId = 0;
    const duration = 360;
    const startTime = performance.now();

    const step = (now: number) => {
      const elapsed = now - startTime;
      const t = Math.min(1, elapsed / duration);
      // Cubic ease-out
      const eased = 1 - Math.pow(1 - t, 3);
      const next: ViewBoxTuple = [
        start[0] + (target[0] - start[0]) * eased,
        start[1] + (target[1] - start[1]) * eased,
        start[2] + (target[2] - start[2]) * eased,
        start[3] + (target[3] - start[3]) * eased,
      ];
      currentRef.current = next;
      setCurrent(next);
      if (t < 1) {
        rafId = window.requestAnimationFrame(step);
      }
    };

    rafId = window.requestAnimationFrame(step);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [target]);

  return current;
}

export function IndonesiaFordaMap({
  regions,
  selectedRegionId,
  onSelectRegion,
  title,
  subtitle,
}: {
  regions: FordaMapItem[];
  selectedRegionId?: string | null;
  onSelectRegion?: (region: FordaMapItem | null) => void;
  title?: string;
  subtitle?: string;
}) {
  const [islandFilter, setIslandFilter] = useState<IslandFilter>("ALL");
  const [lockedZoneCode, setLockedZoneCode] = useState<string | null>(null);
  const [hoveredZoneCode, setHoveredZoneCode] = useState<string | null>(null);
  const prevSelectedRegionIdRef = useRef<string | null | undefined>(selectedRegionId);

  useEffect(() => {
    if (prevSelectedRegionIdRef.current && !selectedRegionId) {
      setLockedZoneCode(null);
    }
    prevSelectedRegionIdRef.current = selectedRegionId;
  }, [selectedRegionId]);

  const summary = useMemo(() => summarizeIndonesiaZones(regions), [regions]);

  const zoneMap = useMemo(() => {
    const map = new Map<string, ZoneSummary<FordaMapItem>>();
    for (const item of summary.zones) {
      map.set(item.zone.code, item);
    }
    return map;
  }, [summary.zones]);

  const selectedRegionZoneCode = useMemo(() => {
    if (!selectedRegionId) return null;
    const found = regions.find((r) => r.id === selectedRegionId);
    if (!found) return null;
    return resolveIndonesiaZone(found.province_code, found.region_name)?.code ?? null;
  }, [regions, selectedRegionId]);

  const islandCounts = useMemo(() => {
    const counts: Record<IslandFilter, number> = {
      ALL: regions.length,
      SUMATRA: 0,
      JAWA: 0,
      BALI_NUSRA: 0,
      KALIMANTAN: 0,
      SULAWESI: 0,
      MALUKU_PAPUA: 0,
    };
    for (const z of summary.zones) {
      counts[z.zone.islandGroup] += z.regions.length;
    }
    return counts;
  }, [regions.length, summary.zones]);

  const activeIslandMeta = useMemo(
    () => ISLAND_GROUPS.find((g) => g.id === islandFilter) ?? ISLAND_GROUPS[0],
    [islandFilter],
  );

  const animatedViewBox = useAnimatedViewBox(activeIslandMeta.viewBox);
  const zoomScale = Math.max(0.28, animatedViewBox[2] / MAP_VIEWBOX_WIDTH);

  // Tentukan korwil yang sedang ditampilkan di panel inspektor:
  // prioritas: pilihan eksplisit pengguna -> selectedRegionId dari parent -> hover sementara
  const inspectedZoneCode = lockedZoneCode ?? selectedRegionZoneCode ?? hoveredZoneCode;
  const inspectedZone = inspectedZoneCode ? (zoneMap.get(inspectedZoneCode) ?? null) : null;
  const hoveredZone = hoveredZoneCode ? (zoneMap.get(hoveredZoneCode) ?? null) : null;

  const activeZonesSorted = useMemo(() => {
    return summary.zones
      .filter((z) => z.regions.length > 0)
      .filter((z) => islandFilter === "ALL" || z.zone.islandGroup === islandFilter)
      .sort((a, b) => {
        const diff = READINESS_PRIORITY[a.readiness] - READINESS_PRIORITY[b.readiness];
        if (diff !== 0) return diff;
        return b.regions.length - a.regions.length;
      });
  }, [summary.zones, islandFilter]);

  const attentionRegions = useMemo(() => {
    return regions.filter((r) => {
      if (r.school_permit_status !== "NOT_STARTED") return false;
      if (islandFilter === "ALL") return true;
      const z = resolveIndonesiaZone(r.province_code, r.region_name);
      return z?.islandGroup === islandFilter;
    });
  }, [regions, islandFilter]);

  function handleZoneActivate(zoneSummary: ZoneSummary<FordaMapItem>) {
    const code = zoneSummary.zone.code;
    const isSameLocked = lockedZoneCode === code;

    if (isSameLocked) {
      setLockedZoneCode(null);
      if (onSelectRegion) onSelectRegion(null);
      return;
    }

    setLockedZoneCode(code);
    if (onSelectRegion) {
      if (zoneSummary.regions.length > 0) {
        const alreadyInZone = zoneSummary.regions.find((r) => r.id === selectedRegionId);
        onSelectRegion(alreadyInZone ?? zoneSummary.regions[0]);
      } else {
        onSelectRegion(null);
      }
    }
  }

  function handleClearSelection() {
    setLockedZoneCode(null);
    setHoveredZoneCode(null);
    if (onSelectRegion) onSelectRegion(null);
  }

  const headingTitle = title ?? "Peta Kesiapan Forda Nusantara";
  const headingSubtitle =
    subtitle ??
    "Pantau sebaran korwil, status izin sekolah, capaian peserta, dan prioritas pendampingan awal lintas kepulauan Indonesia.";

  const viewBoxAttr = `${animatedViewBox[0].toFixed(1)} ${animatedViewBox[1].toFixed(1)} ${animatedViewBox[2].toFixed(1)} ${animatedViewBox[3].toFixed(1)}`;

  return (
    <section className="ifm-root" aria-label={headingTitle}>
      {/* HEADER + NATIONAL TELEMETRY */}
      <div className="ifm-header">
        <div className="ifm-header-copy">
          <div className="ifm-eyebrow">
            <span className="ifm-eyebrow-dot" aria-hidden="true" />
            <span>KARTOGRAFI FORDA · INI LHO ITS! 2028</span>
          </div>
          <h3 className="ifm-title">{headingTitle}</h3>
          <p className="ifm-subtitle">{headingSubtitle}</p>
        </div>

        <dl className="ifm-national-grid" aria-label="Ringkasan kesiapan nasional">
          <div className="ifm-metric">
            <dt>Korwil aktif</dt>
            <dd>
              <strong>{summary.activeZoneCount}</strong>
              <span>/ {summary.totalZoneCount}</span>
            </dd>
          </div>
          <div className="ifm-metric">
            <dt>Izin terbit</dt>
            <dd>
              <strong>{summary.approvedForda}</strong>
              <span>/ {summary.totalForda} daerah</span>
            </dd>
          </div>
          <div className="ifm-metric">
            <dt>Peserta terkonfirmasi</dt>
            <dd>
              <strong>{summary.totalConfirmed.toLocaleString("id-ID")}</strong>
              <span>
                / {summary.totalTarget.toLocaleString("id-ID")} ({summary.participantPercent}%)
              </span>
            </dd>
          </div>
          <div
            className={`ifm-metric ${summary.attentionForda > 0 ? "ifm-metric-alert" : "ifm-metric-ok"}`}
          >
            <dt>Butuh pendampingan</dt>
            <dd>
              <strong>{summary.attentionForda}</strong>
              <span>{summary.attentionForda > 0 ? "belum mulai izin" : "semua bergerak"}</span>
            </dd>
          </div>
        </dl>
      </div>

      {/* ISLAND FILTER BAR */}
      <div className="ifm-toolbar">
        <div className="ifm-island-bar" role="group" aria-label="Filter kepulauan Indonesia">
          {ISLAND_GROUPS.map((group) => {
            const active = islandFilter === group.id;
            const count = islandCounts[group.id];
            return (
              <button
                key={group.id}
                type="button"
                className={active ? "ifm-island-btn ifm-island-btn-active" : "ifm-island-btn"}
                aria-pressed={active}
                onClick={() => {
                  setIslandFilter(group.id);
                  if (group.id !== "ALL" && lockedZoneCode) {
                    const locked = zoneMap.get(lockedZoneCode);
                    if (locked && locked.zone.islandGroup !== group.id) {
                      setLockedZoneCode(null);
                    }
                  }
                }}
              >
                <span>{group.label}</span>
                {count > 0 && <span className="ifm-island-count">{count}</span>}
              </button>
            );
          })}
        </div>

        {(lockedZoneCode || selectedRegionId) && (
          <button type="button" className="ifm-reset-btn" onClick={handleClearSelection}>
            Reset pilihan korwil
          </button>
        )}
      </div>

      {/* MAIN SPLIT: CARTOGRAPHIC CANVAS + INSPECTOR */}
      <div className="ifm-workspace">
        <div className="ifm-stage-col">
          <div className="ifm-stage">
            <svg
              className="ifm-svg"
              viewBox={viewBoxAttr}
              preserveAspectRatio="xMidYMid meet"
              role="img"
              aria-label={`Peta interaktif kesiapan Forda Indonesia. ${summary.activeZoneCount} dari ${summary.totalZoneCount} korwil aktif, ${summary.approvedForda} izin sekolah disetujui.`}
            >
              <defs>
                <linearGradient id="ifm-ocean-grad" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#081426" />
                  <stop offset="52%" stopColor="#0d223f" />
                  <stop offset="100%" stopColor="#091a30" />
                </linearGradient>
                <radialGradient id="ifm-shelf-glow" cx="46%" cy="54%" r="55%">
                  <stop offset="0%" stopColor="#163a66" stopOpacity="0.48" />
                  <stop offset="70%" stopColor="#0e2645" stopOpacity="0.16" />
                  <stop offset="100%" stopColor="#081426" stopOpacity="0" />
                </radialGradient>
                <filter id="ifm-zone-glow" x="-15%" y="-15%" width="130%" height="130%">
                  <feDropShadow dx="0" dy="0" stdDeviation="3.2" floodColor="#38bdf8" floodOpacity="0.55" />
                </filter>
              </defs>

              {/* Latar laut deep navy */}
              <rect x="0" y="0" width={MAP_VIEWBOX_WIDTH} height={MAP_VIEWBOX_HEIGHT} fill="url(#ifm-ocean-grad)" />
              <rect x="0" y="0" width={MAP_VIEWBOX_WIDTH} height={MAP_VIEWBOX_HEIGHT} fill="url(#ifm-shelf-glow)" />

              {/* Graticule garis lintang & bujur */}
              <g className="ifm-graticule" aria-hidden="true">
                {LAT_LINES.map((lat) => (
                  <g key={lat.label}>
                    <line
                      x1="0"
                      y1={lat.y}
                      x2={MAP_VIEWBOX_WIDTH}
                      y2={lat.y}
                      className={lat.equator ? "ifm-graticule-equator" : "ifm-graticule-line"}
                      strokeWidth={Math.max(0.45, (lat.equator ? 0.95 : 0.65) * zoomScale)}
                    />
                    <text
                      x={12}
                      y={lat.y - 4 * zoomScale}
                      className={lat.equator ? "ifm-graticule-equator-label" : "ifm-graticule-label"}
                      fontSize={Math.max(5.5, 8.5 * zoomScale)}
                    >
                      {lat.label}
                    </text>
                  </g>
                ))}
                {LON_LINES.map((lon) => (
                  <g key={lon.label}>
                    <line
                      x1={lon.x}
                      y1="0"
                      x2={lon.x}
                      y2={MAP_VIEWBOX_HEIGHT}
                      className="ifm-graticule-line"
                      strokeWidth={Math.max(0.45, 0.65 * zoomScale)}
                    />
                    <text
                      x={lon.x + 4 * zoomScale}
                      y={16}
                      className="ifm-graticule-label"
                      fontSize={Math.max(5.5, 8.5 * zoomScale)}
                    >
                      {lon.label}
                    </text>
                  </g>
                ))}
              </g>

              {/* Busur koneksi maritim halus dari Kampus ITS Surabaya ke korwil aktif */}
              <g className="ifm-arcs" aria-hidden="true">
                {summary.zones.map((z) => {
                  if (z.regions.length === 0 || z.zone.code === "JATIM") return null;
                  const dimmed = islandFilter !== "ALL" && z.zone.islandGroup !== islandFilter;
                  const emphasized =
                    lockedZoneCode === z.zone.code ||
                    selectedRegionZoneCode === z.zone.code ||
                    hoveredZoneCode === z.zone.code;
                  return (
                    <path
                      key={`arc-${z.zone.code}`}
                      d={buildConnectionArc(z.zone.pinX, z.zone.pinY)}
                      className={
                        emphasized
                          ? "ifm-arc ifm-arc-active"
                          : dimmed
                            ? "ifm-arc ifm-arc-dim"
                            : "ifm-arc"
                      }
                      strokeWidth={Math.max(0.55, (emphasized ? 1.5 : 0.9) * zoomScale)}
                    />
                  );
                })}
              </g>

              {/* 14 Siluet Korwil Kepulauan Indonesia */}
              <g className="ifm-zones-layer">
                {summary.zones.map((zoneSummary) => {
                  const { zone, readiness } = zoneSummary;
                  const meta = ZONE_READINESS_META[readiness];
                  const isInFilter = islandFilter === "ALL" || zone.islandGroup === islandFilter;
                  const isLocked = lockedZoneCode === zone.code;
                  const isSelectedFromParent = selectedRegionZoneCode === zone.code;
                  const isHovered = hoveredZoneCode === zone.code;
                  const isActive = isLocked || isSelectedFromParent;

                  const ariaSummary =
                    zoneSummary.regions.length === 0
                      ? `${zone.label}: belum ada Forda terdaftar.`
                      : `${zone.label}: ${zoneSummary.regions.length} Forda, status ${meta.label}, ${zoneSummary.approvedCount} izin disetujui, ${zoneSummary.confirmedParticipants} dari ${zoneSummary.targetParticipants} peserta terkonfirmasi.`;

                  return (
                    <g
                      key={zone.code}
                      className={[
                        "ifm-zone",
                        `ifm-zone-${readiness.toLowerCase()}`,
                        !isInFilter ? "ifm-zone-dimmed" : "",
                        isActive ? "ifm-zone-selected" : "",
                        isHovered ? "ifm-zone-hovered" : "",
                      ]
                        .filter(Boolean)
                        .join(" ")}
                      role="button"
                      tabIndex={0}
                      aria-pressed={isActive}
                      aria-label={ariaSummary}
                      onClick={() => handleZoneActivate(zoneSummary)}
                      onMouseEnter={() => setHoveredZoneCode(zone.code)}
                      onMouseLeave={() => setHoveredZoneCode((prev) => (prev === zone.code ? null : prev))}
                      onFocus={() => setHoveredZoneCode(zone.code)}
                      onBlur={() => setHoveredZoneCode((prev) => (prev === zone.code ? null : prev))}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          handleZoneActivate(zoneSummary);
                        }
                      }}
                    >
                      <path
                        d={zone.svgPath}
                        fill={meta.fill}
                        stroke={isActive || isHovered ? "#e0f2fe" : meta.stroke}
                        strokeWidth={Math.max(0.65, (isActive ? 1.9 : isHovered ? 1.55 : 0.95) * zoomScale)}
                        strokeLinejoin="round"
                        filter={isActive || isHovered ? "url(#ifm-zone-glow)" : undefined}
                      />

                      {/* Pin kota berpendar lembut untuk korwil yang memiliki Forda */}
                      {zoneSummary.regions.length > 0 && (
                        <g className="ifm-pin-group">
                          <circle
                            cx={zone.pinX}
                            cy={zone.pinY}
                            r={Math.max(4.5, 9.5 * zoomScale)}
                            className={`ifm-pin-halo ifm-pin-halo-${readiness.toLowerCase()}`}
                          />
                          <circle
                            cx={zone.pinX}
                            cy={zone.pinY}
                            r={Math.max(2.6, (isActive ? 5.8 : 4.6) * zoomScale)}
                            className="ifm-pin-core"
                            fill={meta.stroke}
                            stroke="#081426"
                            strokeWidth={Math.max(0.8, 1.5 * zoomScale)}
                          />
                          {zoneSummary.regions.length > 1 && (
                            <g className="ifm-pin-count-pill">
                              <circle
                                cx={zone.pinX + 8 * zoomScale}
                                cy={zone.pinY - 7 * zoomScale}
                                r={Math.max(3.6, 6.2 * zoomScale)}
                                fill="#081426"
                                stroke={meta.stroke}
                                strokeWidth={Math.max(0.6, 1 * zoomScale)}
                              />
                              <text
                                x={zone.pinX + 8 * zoomScale}
                                y={zone.pinY - 7 * zoomScale + 2.3 * zoomScale}
                                textAnchor="middle"
                                className="ifm-pin-count-text"
                                fontSize={Math.max(4.2, 7 * zoomScale)}
                              >
                                {zoneSummary.regions.length}
                              </text>
                            </g>
                          )}
                        </g>
                      )}
                    </g>
                  );
                })}
              </g>

              {/* Penanda Referensi Kampus ITS Surabaya */}
              <g className="ifm-its-origin" aria-hidden="true">
                <circle
                  cx={ITS_SURABAYA_POINT.x}
                  cy={ITS_SURABAYA_POINT.y}
                  r={Math.max(4.2, 7.6 * zoomScale)}
                  fill="rgba(56, 189, 248, 0.18)"
                  stroke="#7dd3fc"
                  strokeWidth={Math.max(0.55, 0.9 * zoomScale)}
                  strokeDasharray={`${Math.max(1.2, 2.2 * zoomScale)} ${Math.max(1.2, 2 * zoomScale)}`}
                />
                <polygon
                  points={`${ITS_SURABAYA_POINT.x},${ITS_SURABAYA_POINT.y - 4.4 * zoomScale} ${ITS_SURABAYA_POINT.x + 4.4 * zoomScale},${ITS_SURABAYA_POINT.y} ${ITS_SURABAYA_POINT.x},${ITS_SURABAYA_POINT.y + 4.4 * zoomScale} ${ITS_SURABAYA_POINT.x - 4.4 * zoomScale},${ITS_SURABAYA_POINT.y}`}
                  fill="#f8fafc"
                  stroke="#0284c7"
                  strokeWidth={Math.max(0.7, 1.2 * zoomScale)}
                />
                <text
                  x={ITS_SURABAYA_POINT.x + 7 * zoomScale}
                  y={ITS_SURABAYA_POINT.y - 5.5 * zoomScale}
                  className="ifm-its-label"
                  fontSize={Math.max(4.8, 7.8 * zoomScale)}
                >
                  ITS · SBY
                </text>
              </g>
            </svg>

            {/* Tooltip kartografi ringan saat hover korwil */}
            {hoveredZone && (
              <div className="ifm-hover-pill" aria-hidden="true">
                <span
                  className="ifm-dot"
                  style={{ backgroundColor: ZONE_READINESS_META[hoveredZone.readiness].fill }}
                />
                <strong>{hoveredZone.zone.shortLabel}</strong>
                <span className="ifm-hover-meta">
                  {hoveredZone.regions.length > 0
                    ? `${hoveredZone.regions.length} Forda · ${hoveredZone.participantPercent}% peserta`
                    : "Belum terdaftar"}
                </span>
              </div>
            )}

            <div className="ifm-compass-tag" aria-hidden="true">
              N ↑ · 95°BT–141°BT
            </div>
          </div>

          {/* LEGENDA WARNA */}
          <ul className="ifm-legend" aria-label="Legenda warna peta kesiapan">
            <li>
              <span className="ifm-legend-swatch" style={{ backgroundColor: ZONE_READINESS_META.READY.fill }} />
              <span>Siap (izin terbit &amp; ≥60%)</span>
            </li>
            <li>
              <span className="ifm-legend-swatch" style={{ backgroundColor: ZONE_READINESS_META.PROGRESS.fill }} />
              <span>Proses surat / progres</span>
            </li>
            <li>
              <span className="ifm-legend-swatch" style={{ backgroundColor: ZONE_READINESS_META.ATTENTION.fill }} />
              <span>Butuh pendampingan awal</span>
            </li>
            <li>
              <span className="ifm-legend-swatch" style={{ backgroundColor: ZONE_READINESS_META.EMPTY.fill }} />
              <span>Belum terdaftar</span>
            </li>
            <li className="ifm-legend-its">
              <span className="ifm-legend-diamond" aria-hidden="true" />
              <span>Pusat ITS Surabaya</span>
            </li>
          </ul>
        </div>

        {/* PANEL DETAIL KORWIL / PRIORITAS */}
        <aside className="ifm-inspector" aria-live="polite" aria-label="Detail korwil terpilih">
          {inspectedZone ? (
            <div className="ifm-inspector-body">
              <div className="ifm-inspector-head">
                <div className="ifm-inspector-title-wrap">
                  <span className="ifm-zone-code">{inspectedZone.zone.code}</span>
                  <h4>{inspectedZone.zone.label}</h4>
                  <p className="ifm-zone-cities">{inspectedZone.zone.majorCities}</p>
                </div>
                <span
                  className="ifm-status-badge"
                  style={{
                    backgroundColor: ZONE_READINESS_META[inspectedZone.readiness].badgeBg,
                    color: ZONE_READINESS_META[inspectedZone.readiness].badgeText,
                  }}
                >
                  {ZONE_READINESS_META[inspectedZone.readiness].shortLabel}
                </span>
              </div>

              {lockedZoneCode && (
                <button type="button" className="ifm-back-btn" onClick={handleClearSelection}>
                  ← Kembali ke ringkasan prioritas
                </button>
              )}

              {inspectedZone.regions.length === 0 ? (
                <div className="ifm-empty-zone">
                  <strong>Belum ada Forda terdaftar di korwil ini</strong>
                  <p>
                    Tambahkan daerah dari wilayah {inspectedZone.zone.label} ({inspectedZone.zone.majorCities}) untuk memantau izin sekolah dan target peserta di peta.
                  </p>
                </div>
              ) : (
                <>
                  <div className="ifm-zone-progress">
                    <div className="ifm-zone-progress-row">
                      <span>Capaian peserta korwil</span>
                      <strong>
                        {inspectedZone.confirmedParticipants.toLocaleString("id-ID")} /{" "}
                        {inspectedZone.targetParticipants.toLocaleString("id-ID")} (
                        {inspectedZone.participantPercent}%)
                      </strong>
                    </div>
                    <div className="ifm-bar-track">
                      <div
                        className="ifm-bar-fill"
                        style={{
                          width: `${inspectedZone.participantPercent}%`,
                          backgroundColor: ZONE_READINESS_META[inspectedZone.readiness].stroke,
                        }}
                      />
                    </div>
                    <div className="ifm-zone-counts">
                      <span>{inspectedZone.approvedCount} izin disetujui</span>
                      <span>·</span>
                      <span>{inspectedZone.inProgressCount} proses</span>
                      {inspectedZone.notStartedCount > 0 && (
                        <>
                          <span>·</span>
                          <span className="ifm-text-alert">
                            {inspectedZone.notStartedCount} butuh pendampingan
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  <ul className="ifm-region-list">
                    {inspectedZone.regions.map((item) => {
                      const ratio =
                        item.target_participants > 0
                          ? Math.min(100, Math.round((item.confirmed_participants / item.target_participants) * 100))
                          : 0;
                      const needsSupport = item.school_permit_status === "NOT_STARTED";
                      const isItemSelected = selectedRegionId === item.id;

                      return (
                        <li
                          key={item.id}
                          className={[
                            "ifm-region-card",
                            needsSupport ? "ifm-region-card-alert" : "",
                            isItemSelected ? "ifm-region-card-selected" : "",
                          ]
                            .filter(Boolean)
                            .join(" ")}
                        >
                          <div className="ifm-region-card-head">
                            <div>
                              <strong>{item.region_name}</strong>
                              <span className="ifm-region-pic">PIC: {item.coordinator}</span>
                            </div>
                            {item.workspace_name && (
                              <span className="ifm-region-ws">{item.workspace_name}</span>
                            )}
                          </div>

                          {needsSupport && (
                            <p className="ifm-support-callout">
                              Butuh Pendampingan Awal — surat izin sekolah belum dimulai
                            </p>
                          )}

                          <div className="ifm-region-pills">
                            <span className={`ifm-pill ifm-pill-${item.school_permit_status.toLowerCase()}`}>
                              Izin: {fordaPermitLabels[item.school_permit_status]}
                            </span>
                            <span className="ifm-pill ifm-pill-neutral">
                              Subsidi: {subsidyLabels[item.subsidy_status]}
                            </span>
                          </div>

                          <div className="ifm-region-progress">
                            <div className="ifm-region-progress-row">
                              <span>Peserta</span>
                              <strong>
                                {item.confirmed_participants.toLocaleString("id-ID")} /{" "}
                                {item.target_participants.toLocaleString("id-ID")} ({ratio}%)
                              </strong>
                            </div>
                            <div className="ifm-bar-track ifm-bar-track-sm">
                              <div
                                className="ifm-bar-fill"
                                style={{
                                  width: `${ratio}%`,
                                  backgroundColor: needsSupport
                                    ? "#fb923c"
                                    : item.school_permit_status === "APPROVED"
                                      ? "#34d399"
                                      : "#fbbf24",
                                }}
                              />
                            </div>
                          </div>

                          {item.note && <p className="ifm-region-note">{item.note}</p>}

                          <div className="ifm-region-foot">
                            {item.drive_url ? (
                              <a
                                className="ifm-drive-link"
                                href={item.drive_url}
                                target="_blank"
                                rel="noreferrer"
                              >
                                Buka Drive ↗
                              </a>
                            ) : (
                              <span className="ifm-no-drive">Belum ada tautan Drive</span>
                            )}

                            {onSelectRegion && (
                              <button
                                type="button"
                                className={
                                  isItemSelected
                                    ? "ifm-select-btn ifm-select-btn-active"
                                    : "ifm-select-btn"
                                }
                                onClick={() => onSelectRegion(isItemSelected ? null : item)}
                              >
                                {isItemSelected ? "Dipilih ✓" : "Sorot daerah"}
                              </button>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                </>
              )}
            </div>
          ) : (
            <div className="ifm-inspector-body">
              <div className="ifm-inspector-head">
                <div className="ifm-inspector-title-wrap">
                  <span className="ifm-zone-code">RINGKASAN KORWIL</span>
                  <h4>
                    {islandFilter === "ALL"
                      ? "Prioritas Nasional"
                      : `Fokus ${activeIslandMeta.label}`}
                  </h4>
                  <p className="ifm-zone-cities">
                    Klik pulau atau pilih korwil di bawah untuk melihat detail izin sekolah, peserta, dan berkas Drive.
                  </p>
                </div>
              </div>

              {attentionRegions.length > 0 && (
                <div className="ifm-priority-box">
                  <div className="ifm-priority-head">
                    <strong>Butuh Pendampingan Awal ({attentionRegions.length})</strong>
                    <span>Izin sekolah belum dimulai</span>
                  </div>
                  <ul className="ifm-priority-list">
                    {attentionRegions.slice(0, 5).map((item) => {
                      const z = resolveIndonesiaZone(item.province_code, item.region_name);
                      return (
                        <li key={item.id}>
                          <button
                            type="button"
                            className="ifm-priority-item"
                            onClick={() => {
                              if (z) setLockedZoneCode(z.code);
                              if (onSelectRegion) onSelectRegion(item);
                            }}
                          >
                            <span>
                              <strong>{item.region_name}</strong>
                              <small>
                                PIC: {item.coordinator}
                                {z ? ` · ${z.shortLabel}` : ""}
                              </small>
                            </span>
                            <span className="ifm-priority-arrow" aria-hidden="true">→</span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}

              {activeZonesSorted.length === 0 ? (
                <div className="ifm-empty-zone">
                  <strong>
                    {regions.length === 0
                      ? "Belum ada Forda terpetakan"
                      : `Belum ada Forda pada pulau ${activeIslandMeta.label}`}
                  </strong>
                  <p>
                    {regions.length === 0
                      ? "Tambahkan data Forum Daerah agar sebaran kesiapan nasional tampil otomatis di peta."
                      : "Pilih pulau lain atau klik Semua Nusantara untuk melihat korwil yang sudah aktif."}
                  </p>
                </div>
              ) : (
                <div className="ifm-quick-zones">
                  <span className="ifm-quick-label">
                    Korwil aktif ({activeZonesSorted.length})
                  </span>
                  <ul className="ifm-quick-list">
                    {activeZonesSorted.map((z) => {
                      const meta = ZONE_READINESS_META[z.readiness];
                      return (
                        <li key={z.zone.code}>
                          <button
                            type="button"
                            className="ifm-quick-btn"
                            onClick={() => handleZoneActivate(z)}
                          >
                            <span className="ifm-quick-left">
                              <span
                                className="ifm-dot"
                                style={{ backgroundColor: meta.fill }}
                                aria-hidden="true"
                              />
                              <span className="ifm-quick-text">
                                <strong>{z.zone.shortLabel}</strong>
                                <small>
                                  {z.regions.length} Forda · {z.approvedCount} izin terbit ·{" "}
                                  {z.participantPercent}% peserta
                                </small>
                              </span>
                            </span>
                            <span
                              className="ifm-quick-tag"
                              style={{ backgroundColor: meta.badgeBg, color: meta.badgeText }}
                            >
                              {meta.shortLabel}
                            </span>
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}

              {summary.unmatched.length > 0 && islandFilter === "ALL" && (
                <div className="ifm-unmatched-box">
                  <span className="ifm-quick-label">
                    Daerah di luar 14 korwil ({summary.unmatched.length})
                  </span>
                  <ul className="ifm-unmatched-list">
                    {summary.unmatched.map((item) => (
                      <li key={item.id}>
                        <button
                          type="button"
                          className="ifm-unmatched-btn"
                          onClick={() => onSelectRegion?.(item)}
                        >
                          <span>{item.region_name}</span>
                          <small>{fordaPermitLabels[item.school_permit_status]}</small>
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </aside>
      </div>
    </section>
  );
}

export { INDONESIA_ZONES };
