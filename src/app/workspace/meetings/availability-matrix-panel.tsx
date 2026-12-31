"use client";

import { useMemo, useState } from "react";
import {
  availabilityDays,
  availabilityHours,
  availabilityStatusLabels,
  availabilityStatuses,
  computeBestMeetingSlots,
  formatHourRange,
  type AvailabilityStatus,
  type MeetingAvailabilityMatrixResponse,
} from "@/modules/meetings/types";

type BrushMode = AvailabilityStatus | "CLEAR";
type MatrixView = "mine" | "heatmap";

function slotKey(day: number, hour: number): string {
  return `${day}:${hour}`;
}

function buildSlotMap(
  slots: MeetingAvailabilityMatrixResponse["my_slots"],
): Record<string, AvailabilityStatus> {
  const map: Record<string, AvailabilityStatus> = {};
  for (const s of slots) {
    map[slotKey(s.day_of_week, s.hour_slot)] = s.status;
  }
  return map;
}

export function AvailabilityMatrixPanel({
  initialMatrix,
}: {
  initialMatrix: MeetingAvailabilityMatrixResponse;
}) {
  const [matrix, setMatrix] = useState<MeetingAvailabilityMatrixResponse>(initialMatrix);
  const [workspaceId, setWorkspaceId] = useState<string>(initialMatrix.active_workspace_id ?? "");
  const [slotMap, setSlotMap] = useState<Record<string, AvailabilityStatus>>(() =>
    buildSlotMap(initialMatrix.my_slots),
  );
  const [dirtyKeys, setDirtyKeys] = useState<Record<string, BrushMode>>({});
  const [brush, setBrush] = useState<BrushMode>("FREE_TIME");
  const [view, setView] = useState<MatrixView>(initialMatrix.can_view_heatmap ? "heatmap" : "mine");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<{ kind: "success" | "error"; text: string } | null>(null);

  const safeView: MatrixView = matrix.can_view_heatmap ? view : "mine";

  const heatmapByKey = useMemo(() => {
    const map = new Map<string, MeetingAvailabilityMatrixResponse["heatmap"][number]>();
    for (const cell of matrix.heatmap) {
      map.set(slotKey(cell.day_of_week, cell.hour_slot), cell);
    }
    return map;
  }, [matrix.heatmap]);

  const bestSlots = useMemo(
    () => computeBestMeetingSlots(matrix.heatmap, matrix.respondent_count, 5),
    [matrix.heatmap, matrix.respondent_count],
  );

  const dirtyCount = Object.keys(dirtyKeys).length;

  async function loadWorkspaceMatrix(nextWorkspaceId: string) {
    setWorkspaceId(nextWorkspaceId);
    setLoading(true);
    setNotice(null);
    try {
      const res = await fetch(
        `/api/meetings/availability?workspace=${encodeURIComponent(nextWorkspaceId)}`,
        { cache: "no-store" },
      );
      const payload = (await res.json().catch(() => null)) as
        | (MeetingAvailabilityMatrixResponse & { error?: string })
        | null;
      if (!res.ok || !payload || !Array.isArray(payload.my_slots)) {
        setNotice({
          kind: "error",
          text: payload?.error || "Matriks Kesibukan Bolo belum dapat dimuat.",
        });
        return;
      }
      setMatrix(payload);
      setSlotMap(buildSlotMap(payload.my_slots));
      setDirtyKeys({});
      if (!payload.can_view_heatmap) {
        setView("mine");
      }
    } catch {
      setNotice({ kind: "error", text: "Koneksi gagal saat memuat Matriks Kesibukan Bolo." });
    } finally {
      setLoading(false);
    }
  }

  function applyBrush(day: number, hour: number) {
    const key = slotKey(day, hour);
    setSlotMap((prev) => {
      const next = { ...prev };
      if (brush === "CLEAR") {
        delete next[key];
      } else {
        next[key] = brush;
      }
      return next;
    });
    setDirtyKeys((prev) => ({ ...prev, [key]: brush }));
    setNotice(null);
  }

  async function handleSave() {
    if (!workspaceId || dirtyCount === 0) return;
    setSaving(true);
    setNotice(null);
    try {
      const slots = Object.entries(dirtyKeys).map(([key, status]) => {
        const [d, h] = key.split(":");
        return {
          day_of_week: Number(d),
          hour_slot: Number(h),
          status,
        };
      });

      const res = await fetch("/api/meetings/availability", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ workspaceId, slots }),
      });
      const payload = (await res.json().catch(() => ({}))) as {
        savedCount?: number;
        error?: string;
      };
      if (!res.ok) {
        setNotice({
          kind: "error",
          text: payload.error || "Gagal menyimpan jadwal Kesibukan Bolo.",
        });
        return;
      }
      setDirtyKeys({});
      await loadWorkspaceMatrix(workspaceId);
      setNotice({
        kind: "success",
        text: "Jadwal Kesibukan Bolo Anda berhasil diperbarui.",
      });
    } catch {
      setNotice({ kind: "error", text: "Koneksi gagal saat menyimpan jadwal Kesibukan Bolo." });
    } finally {
      setSaving(false);
    }
  }

  if (matrix.workspaces.length === 0) {
    return null;
  }

  return (
    <section className="bolo-section" aria-labelledby="bolo-heading">
      <div className="bolo-head">
        <div>
          <span className="meetings-eyebrow">Penjadwalan Tanpa Bentrok · Kesibukan Bolo</span>
          <h2 id="bolo-heading">Matriks Ketersediaan Jam Anggota (07:00–22:00 WIB)</h2>
          <p className="bolo-desc">
            Isi jadwal kuliah, kegiatan non-akademik, dan <em>free time</em> Anda agar pimpinan unit dapat melihat heatmap slot rapat &amp; asistensi paling kosong tanpa bentrok praktikum.
          </p>
        </div>

        <div className="bolo-head-controls">
          <div className="bolo-ws-select">
            <label htmlFor="bolo-workspace" className="sr-only">
              Pilih unit Kesibukan Bolo
            </label>
            <select
              id="bolo-workspace"
              value={workspaceId}
              disabled={loading || saving}
              onChange={(e) => void loadWorkspaceMatrix(e.target.value)}
            >
              {matrix.workspaces.map((ws) => (
                <option key={ws.id} value={ws.id}>
                  {ws.name}
                </option>
              ))}
            </select>
          </div>

          <div className="bolo-mode-tabs" role="tablist" aria-label="Mode tampilan Kesibukan Bolo">
            <button
              type="button"
              role="tab"
              aria-selected={safeView === "mine"}
              className={`bolo-mode-btn ${safeView === "mine" ? "bolo-mode-active" : ""}`}
              onClick={() => setView("mine")}
            >
              Jadwal Saya
            </button>
            {matrix.can_view_heatmap && (
              <button
                type="button"
                role="tab"
                aria-selected={safeView === "heatmap"}
                className={`bolo-mode-btn ${safeView === "heatmap" ? "bolo-mode-active" : ""}`}
                onClick={() => setView("heatmap")}
              >
                Heatmap Unit ({matrix.respondent_count} pengisi)
              </button>
            )}
          </div>
        </div>
      </div>

      {notice && (
        <p
          role={notice.kind === "error" ? "alert" : "status"}
          className={`notice ${notice.kind === "error" ? "notice-error" : "notice-success"}`}
        >
          {notice.text}
        </p>
      )}

      {/* Rekomendasi Top 5 Slot Rapat Paling Kosong (Khusus Pimpinan Unit / PO / BPH) */}
      {matrix.can_view_heatmap && (
        <div className="bolo-recommendations">
          <div className="bolo-rec-head">
            <strong>Rekomendasi Jam Rapat Paling Kosong</strong>
            <span className="bolo-rec-meta">
              {matrix.respondent_count} anggota telah mengisi jadwal
            </span>
          </div>
          {bestSlots.length === 0 ? (
            <p className="bolo-empty-hint">
              Belum ada anggota yang menandai slot Free Time di unit ini. Ajak anggota mengisi jadwal di tab &ldquo;Jadwal Saya&rdquo;.
            </p>
          ) : (
            <ol className="bolo-rec-list">
              {bestSlots.map((slot, idx) => (
                <li key={slotKey(slot.day_of_week, slot.hour_slot)} className="bolo-rec-card">
                  <span className="bolo-rec-rank">#{idx + 1}</span>
                  <div>
                    <strong>
                      {slot.day_label} · {slot.time_range}
                    </strong>
                    <p>
                      {slot.free_count} Free Time ({slot.free_ratio_pct}%) ·{" "}
                      {slot.conflict_count === 0
                        ? "0 bentrok"
                        : `${slot.akademik_count} kuliah, ${slot.non_akademik_count} non-akademik`}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
          )}
        </div>
      )}

      {safeView === "mine" && (
        <div className="bolo-brush-bar">
          <div className="bolo-brushes" role="group" aria-label="Pilih jenis jadwal kuas">
            {availabilityStatuses.map((st) => (
              <button
                key={st}
                type="button"
                className="bolo-brush-btn"
                data-status={st}
                aria-pressed={brush === st}
                onClick={() => setBrush(st)}
              >
                {availabilityStatusLabels[st]}
              </button>
            ))}
            <button
              type="button"
              className="bolo-brush-btn"
              data-status="CLEAR"
              aria-pressed={brush === "CLEAR"}
              onClick={() => setBrush("CLEAR")}
            >
              Kosongkan Slot
            </button>
          </div>

          <button
            type="button"
            className="primary bolo-save-btn"
            disabled={saving || loading || dirtyCount === 0}
            onClick={() => void handleSave()}
          >
            {saving
              ? "Menyimpan..."
              : dirtyCount > 0
                ? `Simpan Perubahan (${dirtyCount} slot)`
                : "Jadwal Tersimpan"}
          </button>
        </div>
      )}

      {/* Grid Matriks (Scrollable internal agar 0px horizontal overflow pada viewport 320px/390px) */}
      <div className="bolo-table-scroll" aria-busy={loading}>
        <table className="bolo-table">
          <thead>
            <tr>
              <th scope="col">Jam WIB</th>
              {availabilityDays.map((d) => (
                <th key={d.day} scope="col" title={d.label}>
                  {d.short}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {availabilityHours.map((hour) => (
              <tr key={hour}>
                <th scope="row" className="bolo-hour-cell">
                  {String(hour).padStart(2, "0")}:00
                </th>
                {availabilityDays.map((d) => {
                  const key = slotKey(d.day, hour);
                  if (safeView === "heatmap") {
                    const cell = heatmapByKey.get(key);
                    const free = cell?.free_count ?? 0;
                    const busy = (cell?.akademik_count ?? 0) + (cell?.non_akademik_count ?? 0);
                    const ratio =
                      matrix.respondent_count > 0
                        ? Math.round((free / matrix.respondent_count) * 100)
                        : 0;
                    const heatTier =
                      free === 0
                        ? "0"
                        : ratio >= 75 && busy === 0
                          ? "3"
                          : ratio >= 50
                            ? "2"
                            : "1";
                    return (
                      <td
                        key={key}
                        className="bolo-heat-cell"
                        data-tier={heatTier}
                        title={`${d.label} ${formatHourRange(hour)} — Free: ${free}, Kuliah: ${cell?.akademik_count ?? 0}, Non-Akademik: ${cell?.non_akademik_count ?? 0}`}
                      >
                        {free > 0 || busy > 0 ? (
                          <span>
                            <strong>{free}</strong>
                            <small>/{busy}</small>
                          </span>
                        ) : (
                          <span className="bolo-dash">—</span>
                        )}
                      </td>
                    );
                  }

                  const st = slotMap[key];
                  return (
                    <td key={key} className="bolo-edit-cell">
                      <button
                        type="button"
                        className="bolo-slot-btn"
                        data-status={st ?? "EMPTY"}
                        aria-label={`${d.label} ${formatHourRange(hour)}: ${st ? availabilityStatusLabels[st] : "Belum diisi"}`}
                        onClick={() => applyBrush(d.day, hour)}
                      >
                        {st === "FREE_TIME"
                          ? "Free"
                          : st === "AKADEMIK"
                            ? "Kuliah"
                            : st === "NON_AKADEMIK"
                              ? "Sibuk"
                              : "·"}
                      </button>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}
