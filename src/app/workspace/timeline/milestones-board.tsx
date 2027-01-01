"use client";

import { useMemo, useState } from "react";
import { EmptyState } from "@/components/ui/empty-state";
import { SlideOverDrawer } from "@/components/ui/slide-over-drawer";
import {
  commandTrackShortLabels,
  orgCommandTracks,
  type OrgCommandTrack,
} from "@/modules/access/org-blueprint";
import { isValidReferenceUrl } from "@/modules/requests/types";
import {
  orgMilestonePhaseLabels,
  orgMilestoneStatusLabels,
  orgMilestoneStatusOrder,
  type ManageableUnitOption,
  type OrgMilestoneItem,
  type OrgMilestoneStatus,
} from "@/modules/timeline/types";

type TrackFilter = "ALL" | OrgCommandTrack;
type PhaseNumber = 1 | 2 | 3 | 4 | 5;
const PHASES: readonly PhaseNumber[] = [1, 2, 3, 4, 5];

export function MilestonesBoard({
  milestones,
  manageableUnits,
  isExecutive,
  onMutated,
}: {
  milestones: OrgMilestoneItem[];
  manageableUnits: ManageableUnitOption[];
  isExecutive: boolean;
  onMutated: () => Promise<void>;
}) {
  const [trackFilter, setTrackFilter] = useState<TrackFilter>("ALL");
  const [phaseFilter, setPhaseFilter] = useState<PhaseNumber | "ALL">("ALL");
  const [drawerOpen, setDrawerOpen] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [phaseNumber, setPhaseNumber] = useState<PhaseNumber>(1);
  const [milestoneTitle, setMilestoneTitle] = useState("");
  const [startGateLabel, setStartGateLabel] = useState("");
  const [endGateLabel, setEndGateLabel] = useState("");
  const [targetWorkspaceId, setTargetWorkspaceId] = useState<string>(() => manageableUnits[0]?.id ?? "");
  const [taskSummary, setTaskSummary] = useState("");
  const [outputDocUrl, setOutputDocUrl] = useState("");
  const [status, setStatus] = useState<OrgMilestoneStatus>("BELUM");
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: "success" | "error"; text: string } | null>(null);

  const canCreate = isExecutive || manageableUnits.length > 0;

  const filtered = useMemo(() => {
    return milestones.filter((item) => {
      if (trackFilter !== "ALL" && item.command_track !== trackFilter) return false;
      if (phaseFilter !== "ALL" && item.phase_number !== phaseFilter) return false;
      return true;
    });
  }, [milestones, trackFilter, phaseFilter]);

  const groupedByPhase = useMemo(() => {
    const map = new Map<PhaseNumber, OrgMilestoneItem[]>();
    for (const p of PHASES) map.set(p, []);
    for (const item of filtered) {
      const list = map.get(item.phase_number) ?? [];
      list.push(item);
      map.set(item.phase_number, list);
    }
    return map;
  }, [filtered]);

  const doneCount = useMemo(
    () => filtered.filter((m) => m.status === "SUDAH").length,
    [filtered],
  );

  function resetForm() {
    setEditingId(null);
    setPhaseNumber(1);
    setMilestoneTitle("");
    setStartGateLabel("");
    setEndGateLabel("");
    setTargetWorkspaceId(isExecutive ? "" : (manageableUnits[0]?.id ?? ""));
    setTaskSummary("");
    setOutputDocUrl("");
    setStatus("BELUM");
  }

  function startCreate() {
    resetForm();
    setNotice(null);
    setDrawerOpen(true);
  }

  function startEdit(item: OrgMilestoneItem) {
    setEditingId(item.id);
    setPhaseNumber(item.phase_number);
    setMilestoneTitle(item.milestone_title);
    setStartGateLabel(item.start_gate_label ?? "");
    setEndGateLabel(item.end_gate_label ?? "");
    setTargetWorkspaceId(item.target_workspace_id ?? "");
    setTaskSummary(item.task_summary);
    setOutputDocUrl(item.output_doc_url ?? "");
    setStatus(item.status);
    setNotice(null);
    setDrawerOpen(true);
  }

  async function saveMilestone(payload: Record<string, unknown>, key: string, okText: string): Promise<boolean> {
    setBusyKey(key);
    setNotice(null);
    try {
      const res = await fetch("/api/timeline/milestones", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json().catch(() => null)) as { id?: string; error?: string } | null;
      if (!res.ok) {
        setNotice({ kind: "error", text: data?.error ?? "Gagal menyimpan milestone organisasi." });
        return false;
      }
      setNotice({ kind: "success", text: okText });
      await onMutated();
      return true;
    } catch {
      setNotice({ kind: "error", text: "Koneksi gagal saat menyimpan milestone." });
      return false;
    } finally {
      setBusyKey(null);
    }
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (milestoneTitle.trim().length < 2 || taskSummary.trim().length < 2) {
      setNotice({ kind: "error", text: "Judul milestone dan ringkasan tugas minimal 2 karakter." });
      return;
    }
    if (outputDocUrl.trim() && !isValidReferenceUrl(outputDocUrl.trim())) {
      setNotice({
        kind: "error",
        text: "Tautan output hanya menerima HTTPS dari Google Drive, Google Docs, atau Canva.",
      });
      return;
    }
    if (!isExecutive && !targetWorkspaceId) {
      setNotice({ kind: "error", text: "Pilih unit kerja target milestone terlebih dahulu." });
      return;
    }
    const ok = await saveMilestone(
      {
        action: "SAVE",
        id: editingId,
        phase_number: phaseNumber,
        milestone_title: milestoneTitle.trim(),
        start_gate_label: startGateLabel.trim() || null,
        end_gate_label: endGateLabel.trim() || null,
        target_workspace_id: targetWorkspaceId || null,
        task_summary: taskSummary.trim(),
        output_doc_url: outputDocUrl.trim() || null,
        status,
      },
      "ms-submit",
      editingId ? "Milestone diperbarui." : "Milestone lintas divisi ditambahkan.",
    );
    if (ok) {
      resetForm();
      setDrawerOpen(false);
    }
  }

  async function quickAdvanceStatus(item: OrgMilestoneItem) {
    const nextStatus: OrgMilestoneStatus =
      item.status === "BELUM" ? "PROSES" : item.status === "PROSES" ? "SUDAH" : "BELUM";
    await saveMilestone(
      {
        action: "SAVE",
        id: item.id,
        phase_number: item.phase_number,
        milestone_title: item.milestone_title,
        start_gate_label: item.start_gate_label,
        end_gate_label: item.end_gate_label,
        target_workspace_id: item.target_workspace_id,
        task_summary: item.task_summary,
        output_doc_url: item.output_doc_url,
        status: nextStatus,
      },
      `ms-status-${item.id}`,
      `Status "${item.milestone_title}" diubah ke ${orgMilestoneStatusLabels[nextStatus]}.`,
    );
  }

  return (
    <section className="tl-section" aria-labelledby="milestones-heading">
      <div className="tl-section-head">
        <div>
          <h2 id="milestones-heading">Milestone Pusat Fase 1–5</h2>
          <p className="tl-section-sub">
            Gerbang kerja berbasis momen dari Forming Kabinet hingga Pasca Pelaksanaan di Jalur BPH, Internal, dan Eksternal.
          </p>
        </div>
        <div className="tl-ms-head-actions">
          <span className="tl-section-pill" data-alert="false">
            {doneCount}/{filtered.length} tuntas
          </span>
          {canCreate && (
            <button type="button" className="primary tl-ms-cta" onClick={startCreate}>
              + Tambah Milestone
            </button>
          )}
        </div>
      </div>

      {/* Filter 1-Baris Jalur Komando & Fase */}
      <div className="tl-filter-card">
        <div className="tl-kind-filters" role="group" aria-label="Filter jalur komando milestone">
          <button
            type="button"
            className="tl-filter-pill"
            aria-pressed={trackFilter === "ALL"}
            onClick={() => setTrackFilter("ALL")}
          >
            Semua ({milestones.length})
          </button>
          {orgCommandTracks.map((track) => (
            <button
              key={track}
              type="button"
              className="tl-filter-pill"
              aria-pressed={trackFilter === track}
              data-track={track}
              onClick={() => setTrackFilter(track)}
            >
              {commandTrackShortLabels[track]} ({milestones.filter((m) => m.command_track === track).length})
            </button>
          ))}
        </div>

        <div className="tl-filter-controls">
          <label htmlFor="tl-phase-select" className="sr-only">
            Filter fase milestone
          </label>
          <select
            id="tl-phase-select"
            className="tl-phase-select"
            value={String(phaseFilter)}
            onChange={(e) =>
              setPhaseFilter(e.target.value === "ALL" ? "ALL" : (Number(e.target.value) as PhaseNumber))
            }
          >
            <option value="ALL">Semua Fase (1–5)</option>
            {PHASES.map((p) => (
              <option key={p} value={String(p)}>
                {orgMilestonePhaseLabels[p]}
              </option>
            ))}
          </select>
        </div>
      </div>

      {notice && (
        <p
          role={notice.kind === "error" ? "alert" : "status"}
          className={notice.kind === "error" ? "notice notice-error" : "notice notice-success"}
        >
          {notice.text}
        </p>
      )}

      {filtered.length === 0 ? (
        <EmptyState
          icon="calendar"
          title="Belum ada milestone gerbang pada filter ini"
          description="Susun gerbang momen antar-fase (Forming Kabinet, Recruitment, Planning, Pelaksanaan, hingga LPJ) untuk mengawal target lintas jalur."
          action={
            canCreate ? (
              <button type="button" className="primary" onClick={startCreate}>
                + Tambah Milestone Pertama
              </button>
            ) : undefined
          }
        />
      ) : (
        <div className="tl-ms-phases">
          {PHASES.map((phase) => {
            const list = groupedByPhase.get(phase) ?? [];
            if (list.length === 0) return null;
            return (
              <div key={phase} className="tl-ms-phase-block">
                <div className="tl-ms-phase-head">
                  <h3>{orgMilestonePhaseLabels[phase]}</h3>
                  <span className="tl-ms-phase-count">
                    {list.filter((m) => m.status === "SUDAH").length}/{list.length} selesai
                  </span>
                </div>
                <ul className="tl-ms-list">
                  {list.map((item) => (
                    <li key={item.id} className="tl-ms-card cv-auto" data-status={item.status}>
                      <div className="tl-ms-card-top">
                        <div className="tl-workload-pills">
                          <span className="tl-track-badge" data-track={item.command_track}>
                            {commandTrackShortLabels[item.command_track]}
                          </span>
                          <span className="tl-unit-inline">{item.target_workspace_name}</span>
                        </div>
                        <span className="tl-ms-status" data-status={item.status}>
                          {orgMilestoneStatusLabels[item.status]}
                        </span>
                      </div>

                      <h4 className="tl-ms-title">{item.milestone_title}</h4>

                      {(item.start_gate_label || item.end_gate_label) && (
                        <div className="tl-ms-gates" aria-label="Rentang gerbang momen">
                          <span className="tl-ms-gate-chip">
                            Mulai: <strong>{item.start_gate_label ?? "Awal fase"}</strong>
                          </span>
                          <span className="tl-ms-gate-arrow" aria-hidden="true">→</span>
                          <span className="tl-ms-gate-chip">
                            Batas: <strong>{item.end_gate_label ?? "Akhir fase"}</strong>
                          </span>
                        </div>
                      )}

                      <p className="tl-ms-summary">{item.task_summary}</p>

                      <div className="tl-ms-card-foot">
                        <div className="tl-ms-links">
                          {item.output_doc_url && isValidReferenceUrl(item.output_doc_url) && (
                            <a
                              href={item.output_doc_url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="tl-inline-link"
                            >
                              Berkas Output ↗
                            </a>
                          )}
                          {item.updated_by && (
                            <span className="tl-ms-meta">Diperbarui {item.updated_by}</span>
                          )}
                        </div>

                        {(item.can_edit || item.can_delete) && (
                          <div className="tl-ms-actions">
                            {item.can_edit && (
                              <>
                                <button
                                  type="button"
                                  className="secondary tl-ms-btn-sm"
                                  disabled={busyKey !== null}
                                  onClick={() => void quickAdvanceStatus(item)}
                                >
                                  {item.status === "BELUM"
                                    ? "Mulai"
                                    : item.status === "PROSES"
                                      ? "✓ Tandai Tuntas"
                                      : "Buka Kembali"}
                                </button>
                                <button
                                  type="button"
                                  className="secondary tl-ms-btn-sm"
                                  disabled={busyKey !== null}
                                  onClick={() => startEdit(item)}
                                >
                                  Ubah
                                </button>
                              </>
                            )}
                            {item.can_delete && (
                              <button
                                type="button"
                                className="plain-button team-danger tl-ms-btn-sm"
                                disabled={busyKey !== null}
                                onClick={() =>
                                  void saveMilestone(
                                    { action: "DELETE", id: item.id },
                                    `ms-del-${item.id}`,
                                    `Milestone "${item.milestone_title}" dihapus.`,
                                  )
                                }
                              >
                                Hapus
                              </button>
                            )}
                          </div>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            );
          })}
        </div>
      )}

      {/* SlideOverDrawer Tambah / Edit Milestone */}
      <SlideOverDrawer
        open={canCreate && drawerOpen}
        onClose={() => {
          resetForm();
          setDrawerOpen(false);
        }}
        kicker="Milestone Gerbang Fase 1–5"
        title={editingId ? "Perbarui Milestone Gate" : "Tambah Milestone Gate Lintas Divisi"}
        subtitle="Tetapkan momen mulai, gerbang batas, deliverable utama, dan tautan hasil Google Drive/Canva."
        size="lg"
      >
        <form className="tl-ms-drawer-form" onSubmit={handleSubmit}>
          <div className="tl-ms-form-grid">
            <div className="field">
              <label htmlFor="ms-phase">Fase Kepanitiaan</label>
              <select
                id="ms-phase"
                value={String(phaseNumber)}
                onChange={(e) => setPhaseNumber(Number(e.target.value) as PhaseNumber)}
              >
                {PHASES.map((p) => (
                  <option key={p} value={String(p)}>
                    {orgMilestonePhaseLabels[p]}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="ms-unit">Unit Kerja Target</label>
              <select
                id="ms-unit"
                value={targetWorkspaceId}
                onChange={(e) => setTargetWorkspaceId(e.target.value)}
                required={!isExecutive}
              >
                {isExecutive && <option value="">Lintas Organisasi (BPH Pusat)</option>}
                {manageableUnits.map((unit) => (
                  <option key={unit.id} value={unit.id}>
                    {unit.name} · {commandTrackShortLabels[unit.command_track]}
                  </option>
                ))}
              </select>
            </div>
            <div className="field">
              <label htmlFor="ms-status">Status</label>
              <select
                id="ms-status"
                value={status}
                onChange={(e) => setStatus(e.target.value as OrgMilestoneStatus)}
              >
                {orgMilestoneStatusOrder.map((st) => (
                  <option key={st} value={st}>
                    {orgMilestoneStatusLabels[st]}
                  </option>
                ))}
              </select>
            </div>
            <div className="field tl-ms-span-2">
              <label htmlFor="ms-title">Judul Milestone</label>
              <input
                id="ms-title"
                required
                minLength={2}
                maxLength={160}
                value={milestoneTitle}
                onChange={(e) => setMilestoneTitle(e.target.value)}
                placeholder="Mis. Finalisasi Konsep Grand Design & Kuota 722 SDM"
              />
            </div>
            <div className="field">
              <label htmlFor="ms-start-gate">Gerbang Mulai (Momen Awal)</label>
              <input
                id="ms-start-gate"
                maxLength={120}
                value={startGateLabel}
                onChange={(e) => setStartGateLabel(e.target.value)}
                placeholder="Mis. VPO Internal & Eksternal Terpilih"
              />
            </div>
            <div className="field">
              <label htmlFor="ms-end-gate">Gerbang Batas (Momen Target)</label>
              <input
                id="ms-end-gate"
                maxLength={120}
                value={endGateLabel}
                onChange={(e) => setEndGateLabel(e.target.value)}
                placeholder="Mis. Sidang Konsep Dirpen / Welcome Party"
              />
            </div>
            <div className="field tl-ms-span-2">
              <label htmlFor="ms-doc">Tautan Output Drive / Docs / Canva (opsional)</label>
              <input
                id="ms-doc"
                type="url"
                maxLength={500}
                value={outputDocUrl}
                onChange={(e) => setOutputDocUrl(e.target.value)}
                placeholder="https://drive.google.com/... atau https://docs.google.com/..."
              />
            </div>
          </div>

          <div className="field">
            <label htmlFor="ms-summary">Ringkasan Deliverable &amp; Kriteria Selesai</label>
            <textarea
              id="ms-summary"
              required
              minLength={2}
              maxLength={1000}
              rows={3}
              value={taskSummary}
              onChange={(e) => setTaskSummary(e.target.value)}
              placeholder="Jabarkan output konkret yang wajib rampung sebelum gerbang batas tercapai..."
            />
          </div>

          <div className="tl-ms-form-actions">
            <button type="submit" className="primary" disabled={busyKey !== null}>
              {busyKey === "ms-submit" ? "Menyimpan..." : editingId ? "Simpan Perubahan" : "Simpan Milestone"}
            </button>
            <button
              type="button"
              className="secondary"
              disabled={busyKey !== null}
              onClick={() => {
                resetForm();
                setDrawerOpen(false);
              }}
            >
              Batal
            </button>
          </div>
        </form>
      </SlideOverDrawer>
    </section>
  );
}
