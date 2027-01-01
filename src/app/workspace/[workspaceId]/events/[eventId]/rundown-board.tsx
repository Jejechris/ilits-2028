"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { RouteLink } from "@/components/route-link";
import { applyDelayToRundown, computeCascadeDelayWarnings } from "@/modules/event/rundown-utils";
import {
  jakartaDateTime,
  jukjukDivisionLabels,
  jukjukDivisions,
  screenCueLabels,
  type EventScope,
  type JukjukDivision,
  type RundownItem,
} from "@/modules/events/types";

const DELAY_PRESETS = [-15, 0, 15, 30, 45, 60] as const;

function localDateTime(value: string): string {
  return jakartaDateTime.format(new Date(`${value}:00+07:00`));
}

function formatDelayLabel(minutes: number): string {
  if (minutes === 0) return "Normal";
  return `${minutes > 0 ? "+" : ""}${minutes} mnt`;
}

export function RundownBoard({
  scope,
  eventName,
  items,
  editPanels,
}: {
  scope: EventScope;
  eventName: string;
  items: RundownItem[];
  editPanels: Record<string, ReactNode>;
}) {
  const [delayMinutes, setDelayMinutes] = useState<number>(0);
  const [selectedDivision, setSelectedDivision] = useState<JukjukDivision | "ALL">("ALL");
  const [selectedRotation, setSelectedRotation] = useState<string>("ALL");
  const [copied, setCopied] = useState(false);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
    };
  }, []);

  const rotationGroups = useMemo(() => {
    const groups = new Set<string>();
    for (const item of items) {
      if (item.rotation_group?.trim()) groups.add(item.rotation_group.trim());
    }
    return [...groups].sort((a, b) => a.localeCompare(b, "id"));
  }, [items]);

  const divisionCounts = useMemo(() => {
    const counts: Record<JukjukDivision, number> = {
      MC: 0,
      SCREEN: 0,
      LTE: 0,
      SFS: 0,
      PR: 0,
      DAMEN: 0,
      MS: 0,
      MEDIC: 0,
      CONSUM: 0,
    };
    for (const item of items) {
      const map = item.division_assignments ?? {};
      for (const div of jukjukDivisions) {
        if (map[div]?.trim()) counts[div] += 1;
      }
    }
    return counts;
  }, [items]);

  const visibleItems = useMemo(() => {
    return items.filter((item) => {
      if (selectedRotation !== "ALL" && (item.rotation_group?.trim() ?? "") !== selectedRotation) {
        return false;
      }
      if (selectedDivision !== "ALL") {
        const text = item.division_assignments?.[selectedDivision]?.trim();
        if (!text) return false;
      }
      return true;
    });
  }, [items, selectedDivision, selectedRotation]);

  const shiftedRows = useMemo(() => {
    const rows = visibleItems.map((item) => ({
      id: item.id,
      start: item.start,
      end: item.end,
      title: item.title,
      location: item.station,
    }));
    return applyDelayToRundown(rows, delayMinutes);
  }, [visibleItems, delayMinutes]);

  const shiftedById = useMemo(
    () => new Map(shiftedRows.map((row) => [row.id, row])),
    [shiftedRows],
  );

  const cascadeWarnings = useMemo(() => {
    return computeCascadeDelayWarnings(
      items.map((item) => ({
        id: item.id,
        start: item.start,
        end: item.end,
        title: item.title,
        location: item.station,
        rotation_group: item.rotation_group,
        max_turnaround_minutes: item.max_turnaround_minutes,
      })),
      delayMinutes,
    );
  }, [items, delayMinutes]);

  const cascadeWarningBySlotId = useMemo(
    () => new Map(cascadeWarnings.map((w) => [w.slotId, w])),
    [cascadeWarnings],
  );

  async function copyAlertSnippet() {
    if (!delayMinutes || !shiftedRows.length) return;
    const direction = delayMinutes > 0 ? `mundur ${delayMinutes} menit` : `maju ${Math.abs(delayMinutes)} menit`;
    const divSuffix = selectedDivision !== "ALL" ? ` · Divisi ${selectedDivision}` : "";
    const previewLines = shiftedRows
      .slice(0, 5)
      .map((row) => `- ${localDateTime(row.start)} WIB · ${row.title}${row.location ? ` (${row.location})` : ""}`)
      .join("\n");
    const text = `[UPDATE RUNDOWN · ${eventName}${divSuffix}]\nJadwal disesuaikan ${direction}:\n${previewLines}`;
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
      }
      timerRef.current = window.setTimeout(() => {
        setCopied(false);
        timerRef.current = null;
      }, 2200);
    } catch {
      // Abaikan jika izin clipboard dibatasi browser
    }
  }

  return (
    <>
      <div className="delay-bar" role="region" aria-label="Simulasi geser jadwal rundown dan filter Jukjuk">
        <div className="delay-bar-head">
          <div>
            <strong>Simulasi geser rundown (WIB)</strong>
            <p className="team-muted">Pratinjau cepat bila agenda di lapangan maju atau mundur tanpa mengubah jadwal resmi.</p>
          </div>
          <div className="delay-pills" role="group" aria-label="Preset pergeseran waktu">
            {DELAY_PRESETS.map((minutes) => (
              <button
                key={minutes}
                type="button"
                className="delay-pill"
                aria-pressed={delayMinutes === minutes}
                onClick={() => {
                  setDelayMinutes(minutes);
                  setCopied(false);
                  if (timerRef.current !== null) {
                    window.clearTimeout(timerRef.current);
                    timerRef.current = null;
                  }
                }}
              >
                {formatDelayLabel(minutes)}
              </button>
            ))}
          </div>
        </div>

        {/* Filter Chip Tampilan Jukjuk per Divisi (Mode HP Lapangan) */}
        <div className="jukjuk-filter-strip">
          <span className="jukjuk-filter-label">Tampilan Jukjuk per Divisi</span>
          <div className="delay-pills" role="group" aria-label="Filter Jukjuk per divisi">
            <button
              type="button"
              className="jukjuk-chip"
              aria-pressed={selectedDivision === "ALL"}
              onClick={() => setSelectedDivision("ALL")}
            >
              Semua ({items.length})
            </button>
            {jukjukDivisions.map((div) => (
              <button
                key={div}
                type="button"
                className="jukjuk-chip"
                aria-pressed={selectedDivision === div}
                title={jukjukDivisionLabels[div]}
                onClick={() => setSelectedDivision(div)}
              >
                {div} {divisionCounts[div] > 0 ? `(${divisionCounts[div]})` : ""}
              </button>
            ))}
          </div>
        </div>

        {/* Filter Grup Rotasi Paralel (Safari Faculty) */}
        {rotationGroups.length > 0 && (
          <div className="jukjuk-filter-strip">
            <span className="jukjuk-filter-label">Mode Rotasi Paralel</span>
            <div className="delay-pills" role="group" aria-label="Filter grup rotasi paralel">
              <button
                type="button"
                className="jukjuk-chip"
                aria-pressed={selectedRotation === "ALL"}
                onClick={() => setSelectedRotation("ALL")}
              >
                Semua Kloter
              </button>
              {rotationGroups.map((group) => (
                <button
                  key={group}
                  type="button"
                  className="jukjuk-chip"
                  aria-pressed={selectedRotation === group}
                  onClick={() => setSelectedRotation(group)}
                >
                  {group}
                </button>
              ))}
            </div>
          </div>
        )}

        {delayMinutes !== 0 && (
          <div className="delay-alert-strip" role="status">
            <span>
              Pratinjau aktif: seluruh sesi digeser <strong>{formatDelayLabel(delayMinutes)}</strong> (belum tersimpan permanen).
            </span>
            <div className="delay-alert-actions">
              <button type="button" className="secondary delay-action-btn" onClick={copyAlertSnippet}>
                {copied ? "Teks alert tersalin ✓" : "Salin teks alert"}
              </button>
              <RouteLink className="secondary delay-action-btn" href={`/workspace/${scope.workspace}/feed`}>
                Terbitkan ke Feed ↗
              </RouteLink>
            </div>
          </div>
        )}

        {cascadeWarnings.length > 0 && (
          <div className="cascade-delay-box" role="alert" aria-label="Peringatan Cascade Delay rotasi paralel">
            <strong>
              Peringatan Cascade Delay ({cascadeWarnings.length} slot rotasi melampaui batas turnaround)
            </strong>
            <ul className="cascade-delay-list">
              {cascadeWarnings.map((warn) => (
                <li key={warn.slotId} data-severity={warn.severity}>
                  {warn.message}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      {visibleItems.length === 0 ? (
        <div className="vip-empty-box">
          <strong>Belum ada instruksi Jukjuk untuk filter ini</strong>
          <p className="team-muted">
            Pilih &ldquo;Semua&rdquo; atau tambahkan instruksi divisi {selectedDivision !== "ALL" ? selectedDivision : ""} pada editor agenda rundown.
          </p>
        </div>
      ) : (
        <ol className="team-list event-list">
          {visibleItems.map((item) => {
            const shifted = shiftedById.get(item.id);
            const displayStart = shifted?.start ?? item.start;
            const displayEnd = shifted?.end ?? item.end;
            const assignments = item.division_assignments ?? {};
            const populatedDivisions = jukjukDivisions.filter((div) => Boolean(assignments[div]?.trim()));
            return (
              <li key={item.id} className="event-plan-row">
                <div className="event-agenda-time">
                  <time
                    dateTime={`${displayStart}:00+07:00`}
                    className={delayMinutes !== 0 ? "event-time-shifted" : undefined}
                  >
                    {localDateTime(displayStart)}
                  </time>
                  {displayEnd && <span>Selesai {localDateTime(displayEnd)}</span>}
                  {delayMinutes !== 0 && (
                    <span className="event-time-origin">Awal {localDateTime(item.start)}</span>
                  )}
                  {item.rotation_group && (
                    <span className="jukjuk-rotation-pill">
                      {item.rotation_group}
                      {item.max_turnaround_minutes ? ` · Maks ${item.max_turnaround_minutes}m` : ""}
                    </span>
                  )}
                </div>
                <div className="jukjuk-slot-body">
                  <div className="jukjuk-title-badges">
                    <h3>{item.title}</h3>
                    {item.screen_cue_type && item.screen_cue_type !== "NONE" && (
                      <span
                        className="screen-cue-badge"
                        data-emphasis={selectedDivision === "LTE" || selectedDivision === "SCREEN" ? "true" : "false"}
                      >
                        Layar LTE: {screenCueLabels[item.screen_cue_type]}
                      </span>
                    )}
                  </div>
                  {item.screen_cue_notes && (
                    <p className="screen-cue-notes">
                      <strong>Cue Operator LTE:</strong> {item.screen_cue_notes}
                    </p>
                  )}
                  {cascadeWarningBySlotId.has(item.id) && (
                    <p className="cascade-slot-warn" role="status">
                      ⚠ {cascadeWarningBySlotId.get(item.id)?.message}
                    </p>
                  )}
                  {item.station && <p className="team-muted">{item.station}</p>}
                  {item.note && <p>{item.note}</p>}

                  {selectedDivision !== "ALL" ? (
                    <div className="jukjuk-focus-callout">
                      <span className="jukjuk-div-tag" data-active="true">
                        {selectedDivision} · {jukjukDivisionLabels[selectedDivision]}
                      </span>
                      <p>{assignments[selectedDivision]}</p>
                    </div>
                  ) : (
                    populatedDivisions.length > 0 && (
                      <dl className="jukjuk-matrix-grid" aria-label="Instruksi simultan lintas divisi">
                        {populatedDivisions.map((div) => (
                          <div key={div} className="jukjuk-matrix-cell">
                            <dt>{div}</dt>
                            <dd>{assignments[div]}</dd>
                          </div>
                        ))}
                      </dl>
                    )
                  )}

                  {editPanels[item.id] ?? null}
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </>
  );
}
