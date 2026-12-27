"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { RouteLink } from "@/components/route-link";
import { applyDelayToRundown } from "@/modules/event/rundown-utils";
import { jakartaDateTime, type EventScope, type RundownItem } from "@/modules/events/types";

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

  const shiftedRows = useMemo(() => {
    const rows = items.map((item) => ({
      id: item.id,
      start: item.start,
      end: item.end,
      title: item.title,
      location: item.station,
    }));
    return applyDelayToRundown(rows, delayMinutes);
  }, [items, delayMinutes]);

  const shiftedById = useMemo(
    () => new Map(shiftedRows.map((row) => [row.id, row])),
    [shiftedRows],
  );

  async function copyAlertSnippet() {
    if (!delayMinutes || !shiftedRows.length) return;
    const direction = delayMinutes > 0 ? `mundur ${delayMinutes} menit` : `maju ${Math.abs(delayMinutes)} menit`;
    const previewLines = shiftedRows
      .slice(0, 5)
      .map((row) => `- ${localDateTime(row.start)} WIB · ${row.title}${row.location ? ` (${row.location})` : ""}`)
      .join("\n");
    const text = `[UPDATE RUNDOWN · ${eventName}]\nJadwal disesuaikan ${direction}:\n${previewLines}`;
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
      <div className="delay-bar" role="region" aria-label="Simulasi geser jadwal rundown">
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
      </div>

      <ol className="team-list event-list">
        {items.map((item) => {
          const shifted = shiftedById.get(item.id);
          const displayStart = shifted?.start ?? item.start;
          const displayEnd = shifted?.end ?? item.end;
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
              </div>
              <div>
                <h3>{item.title}</h3>
                {item.station && <p className="team-muted">{item.station}</p>}
                {item.note && <p>{item.note}</p>}
                {editPanels[item.id] ?? null}
              </div>
            </li>
          );
        })}
      </ol>
    </>
  );
}
