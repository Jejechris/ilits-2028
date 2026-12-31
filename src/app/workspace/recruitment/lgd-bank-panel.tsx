"use client";

import { useMemo, useState, type FormEvent } from "react";
import { orgUnitShortLabels } from "@/modules/access/policy";
import {
  defaultLgdCriteria,
  type LgdCriterionItem,
  type LgdQuestionCodeItem,
  type RecruitmentUnitOption,
} from "@/modules/recruitment/types";

interface LgdBankPanelProps {
  units: RecruitmentUnitOption[];
  codes: LgdQuestionCodeItem[];
  activeUnitFilter: string;
  onChanged: (notice: { kind: "success" | "error"; text: string }) => Promise<void>;
}

interface LgdFormState {
  id: string | null;
  workspaceId: string;
  dayLabel: string;
  questionCode: string;
  promptSummary: string;
  criteria: LgdCriterionItem[];
  isActive: boolean;
}

function createEmptyLgdForm(defaultWorkspaceId: string): LgdFormState {
  return {
    id: null,
    workspaceId: defaultWorkspaceId,
    dayLabel: "Hari 1",
    questionCode: "",
    promptSummary: "",
    criteria: defaultLgdCriteria.map((item) => ({ ...item })),
    isActive: true,
  };
}

function toFormState(item: LgdQuestionCodeItem): LgdFormState {
  const criteria =
    Array.isArray(item.criteria_json) && item.criteria_json.length > 0
      ? item.criteria_json.map((c, idx) => ({
          key: c.key || `kriteria_${idx + 1}`,
          label: c.label || `Kriteria ${idx + 1}`,
          scale_min: c.scale_min ?? 1,
          scale_max: c.scale_max ?? 4,
        }))
      : defaultLgdCriteria.map((c) => ({ ...c }));

  return {
    id: item.id,
    workspaceId: item.workspace_id,
    dayLabel: item.day_label,
    questionCode: item.question_code,
    promptSummary: item.prompt_summary,
    criteria,
    isActive: item.is_active,
  };
}

export function LgdBankPanel({
  units,
  codes,
  activeUnitFilter,
  onChanged,
}: LgdBankPanelProps) {
  const [expanded, setExpanded] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState<LgdFormState>(() =>
    createEmptyLgdForm(units[0]?.id ?? ""),
  );
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const visibleCodes = useMemo(() => {
    if (activeUnitFilter === "ALL") return codes;
    return codes.filter((c) => c.workspace_id === activeUnitFilter);
  }, [codes, activeUnitFilter]);

  const activeCount = useMemo(
    () => visibleCodes.filter((c) => c.is_active).length,
    [visibleCodes],
  );

  function openCreate() {
    const preferredUnit =
      activeUnitFilter !== "ALL" ? activeUnitFilter : (units[0]?.id ?? "");
    setForm(createEmptyLgdForm(preferredUnit));
    setFormError(null);
    setConfirmDeleteId(null);
    setExpanded(true);
    setShowForm(true);
  }

  function openEdit(item: LgdQuestionCodeItem) {
    setForm(toFormState(item));
    setFormError(null);
    setConfirmDeleteId(null);
    setExpanded(true);
    setShowForm(true);
  }

  function updateCriterionLabel(index: number, label: string) {
    setForm((prev) => ({
      ...prev,
      criteria: prev.criteria.map((item, idx) =>
        idx === index
          ? {
              ...item,
              label,
              key:
                label
                  .trim()
                  .toLowerCase()
                  .replace(/[^a-z0-9]+/g, "_")
                  .replace(/^_+|_+$/g, "")
                  .slice(0, 48) || `kriteria_${idx + 1}`,
            }
          : item,
      ),
    }));
  }

  function addCriterion() {
    if (form.criteria.length >= 12) return;
    setForm((prev) => ({
      ...prev,
      criteria: [
        ...prev.criteria,
        {
          key: `kriteria_${prev.criteria.length + 1}`,
          label: "",
          scale_min: 1,
          scale_max: 4,
        },
      ],
    }));
  }

  function removeCriterion(index: number) {
    setForm((prev) => ({
      ...prev,
      criteria: prev.criteria.filter((_, idx) => idx !== index),
    }));
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);

    if (!form.workspaceId) {
      setFormError("Pilih unit organisasi pemilik kode soal LGD.");
      return;
    }
    const dayLabel = form.dayLabel.trim();
    if (dayLabel.length < 1 || dayLabel.length > 40) {
      setFormError("Label hari LGD harus antara 1 dan 40 karakter.");
      return;
    }
    const questionCode = form.questionCode.trim().toUpperCase();
    if (questionCode.length < 2 || questionCode.length > 32) {
      setFormError("Kode soal LGD harus antara 2 dan 32 karakter (mis. LGD-D1-A).");
      return;
    }
    const promptSummary = form.promptSummary.trim();
    if (promptSummary.length < 5 || promptSummary.length > 1500) {
      setFormError("Ringkasan kasus LGD harus antara 5 dan 1500 karakter.");
      return;
    }

    const cleanedCriteria = form.criteria
      .map((item, idx) => ({
        key:
          item.key.trim() ||
          item.label
            .trim()
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, "_")
            .slice(0, 48) ||
          `kriteria_${idx + 1}`,
        label: item.label.trim(),
        scale_min: 1,
        scale_max: 4,
      }))
      .filter((item) => item.label.length > 0);

    for (const item of cleanedCriteria) {
      if (item.label.length < 2 || item.label.length > 120) {
        setFormError("Setiap label kriteria rubrik LGD harus antara 2 dan 120 karakter.");
        return;
      }
    }

    setSaving(true);
    try {
      const response = await fetch("/api/recruitment/lgd-codes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "SAVE",
          id: form.id,
          workspaceId: form.workspaceId,
          dayLabel,
          questionCode,
          promptSummary,
          criteriaJson: cleanedCriteria,
          isActive: form.isActive,
        }),
      });
      const payload = (await response.json().catch(() => null)) as
        | { id?: string; error?: string }
        | null;

      if (!response.ok || !payload?.id) {
        setFormError(payload?.error || "Kode soal LGD gagal disimpan.");
        return;
      }

      const wasEdit = Boolean(form.id);
      setShowForm(false);
      setForm(createEmptyLgdForm(form.workspaceId));
      await onChanged({
        kind: "success",
        text: wasEdit
          ? `Kode soal LGD ${questionCode} berhasil diperbarui.`
          : `Kode soal LGD ${questionCode} berhasil ditambahkan ke bank soal.`,
      });
    } catch {
      setFormError("Koneksi terganggu saat menyimpan kode soal LGD.");
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(item: LgdQuestionCodeItem) {
    setDeletingId(item.id);
    try {
      const response = await fetch("/api/recruitment/lgd-codes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "DELETE", id: item.id }),
      });
      const payload = (await response.json().catch(() => null)) as
        | { id?: string; error?: string }
        | null;

      if (!response.ok || !payload?.id) {
        await onChanged({
          kind: "error",
          text: payload?.error || "Kode soal LGD gagal dihapus.",
        });
        return;
      }

      setConfirmDeleteId(null);
      if (form.id === item.id) {
        setShowForm(false);
      }
      await onChanged({
        kind: "success",
        text: `Kode soal LGD ${item.question_code} berhasil dihapus.`,
      });
    } catch {
      await onChanged({
        kind: "error",
        text: "Koneksi terganggu saat menghapus kode soal LGD.",
      });
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <section className="recruitment-lgd-bank" aria-label="Bank Kode Soal LGD">
      <div className="recruitment-lgd-head">
        <div className="recruitment-lgd-title-wrap">
          <span className="recruitment-kicker">Leaderless Group Discussion · Rubrik 1–4</span>
          <h2>Bank Kode Soal LGD</h2>
          <p className="recruitment-lgd-subtitle">
            Kelola kode soal LGD per hari seleksi dan kriteria rubrik skala 1–4 agar tiap
            pewawancara &amp; Staff Ahli menggunakan standar kasus yang seragam.
          </p>
        </div>

        <div className="recruitment-lgd-head-actions">
          <span className="recruitment-lgd-summary-pill">
            {activeCount} aktif / {visibleCodes.length} total
          </span>
          <button
            type="button"
            className="secondary recruitment-btn-sm"
            onClick={() => setExpanded((prev) => !prev)}
            aria-expanded={expanded}
          >
            {expanded ? "Sembunyikan Bank Soal" : "Buka Bank Soal LGD"}
          </button>
          <button
            type="button"
            className="primary recruitment-primary-navy recruitment-btn-sm"
            disabled={units.length === 0}
            onClick={openCreate}
          >
            + Kode Soal LGD
          </button>
        </div>
      </div>

      {expanded && (
        <div className="recruitment-lgd-body">
          {showForm && (
            <form className="recruitment-lgd-form" onSubmit={handleSubmit} noValidate>
              <div className="recruitment-lgd-form-head">
                <h3>
                  {form.id
                    ? `Edit Kode Soal ${form.questionCode || "LGD"}`
                    : "Tambah Kode Soal LGD Baru"}
                </h3>
                <button
                  type="button"
                  className="secondary recruitment-btn-sm"
                  onClick={() => {
                    setShowForm(false);
                    setFormError(null);
                  }}
                >
                  Tutup
                </button>
              </div>

              {formError && (
                <p role="alert" className="notice notice-error">
                  {formError}
                </p>
              )}

              <div className="recruitment-form-grid">
                <div className="field">
                  <label htmlFor="lgd-unit">Unit Organisasi *</label>
                  <select
                    id="lgd-unit"
                    required
                    value={form.workspaceId}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, workspaceId: e.target.value }))
                    }
                  >
                    <option value="">Pilih unit…</option>
                    {units.map((u) => (
                      <option key={u.id} value={u.id}>
                        {u.name} ({u.unit_type ? orgUnitShortLabels[u.unit_type] : "Unit"})
                      </option>
                    ))}
                  </select>
                </div>

                <div className="field">
                  <label htmlFor="lgd-day">Label Hari Seleksi *</label>
                  <input
                    id="lgd-day"
                    type="text"
                    required
                    maxLength={40}
                    placeholder="Mis. Hari 1 · Sabtu"
                    value={form.dayLabel}
                    onChange={(e) =>
                      setForm((prev) => ({ ...prev, dayLabel: e.target.value }))
                    }
                  />
                </div>

                <div className="field">
                  <label htmlFor="lgd-code">Kode Soal LGD *</label>
                  <input
                    id="lgd-code"
                    type="text"
                    required
                    maxLength={32}
                    placeholder="Mis. LGD-D1-A"
                    value={form.questionCode}
                    onChange={(e) =>
                      setForm((prev) => ({
                        ...prev,
                        questionCode: e.target.value.toUpperCase(),
                      }))
                    }
                  />
                </div>

                <div className="field recruitment-lgd-toggle-field">
                  <label htmlFor="lgd-active">Status Pemakaian</label>
                  <label className="recruitment-checkbox-inline" htmlFor="lgd-active">
                    <input
                      id="lgd-active"
                      type="checkbox"
                      checked={form.isActive}
                      onChange={(e) =>
                        setForm((prev) => ({ ...prev, isActive: e.target.checked }))
                      }
                    />
                    <span>Aktif dipakai di pilihan kode LGD kandidat</span>
                  </label>
                </div>
              </div>

              <div className="field">
                <div className="recruitment-label-row">
                  <label htmlFor="lgd-prompt">Ringkasan Studi Kasus LGD *</label>
                  <span className="recruitment-char-count">
                    {form.promptSummary.length} / 1500
                  </span>
                </div>
                <textarea
                  id="lgd-prompt"
                  rows={3}
                  maxLength={1500}
                  required
                  placeholder="Mis. H-3 Central Event terjadi hujan deras di Plaza Dr. Angka dan 2 bus peserta Forda terlambat 45 menit. Rumuskan mitigasi lintas divisi..."
                  value={form.promptSummary}
                  onChange={(e) =>
                    setForm((prev) => ({ ...prev, promptSummary: e.target.value }))
                  }
                />
              </div>

              <div className="recruitment-lgd-criteria-box">
                <div className="recruitment-lgd-criteria-head">
                  <div>
                    <span className="recruitment-rubric-label">
                      Kriteria Rubrik LGD (Skala 1–4)
                    </span>
                    <span className="field-hint">
                      Maksimal 12 indikator per kode soal.
                    </span>
                  </div>
                  <button
                    type="button"
                    className="secondary recruitment-btn-sm"
                    disabled={form.criteria.length >= 12}
                    onClick={addCriterion}
                  >
                    + Tambah Kriteria
                  </button>
                </div>

                <div className="recruitment-lgd-criteria-list">
                  {form.criteria.map((criterion, index) => (
                    <div key={`crit-${index}`} className="recruitment-lgd-criterion-row">
                      <span className="recruitment-lgd-scale-tag">1–4</span>
                      <input
                        type="text"
                        maxLength={120}
                        aria-label={`Kriteria LGD ke-${index + 1}`}
                        placeholder="Mis. Analisis Masalah & Kritis"
                        value={criterion.label}
                        onChange={(e) => updateCriterionLabel(index, e.target.value)}
                      />
                      <button
                        type="button"
                        className="secondary recruitment-btn-sm"
                        aria-label={`Hapus kriteria ke-${index + 1}`}
                        onClick={() => removeCriterion(index)}
                      >
                        ×
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <div className="recruitment-form-actions">
                <button type="submit" className="primary" disabled={saving}>
                  {saving
                    ? "Menyimpan…"
                    : form.id
                      ? "Simpan Perubahan Kode LGD"
                      : "Simpan Kode Soal LGD"}
                </button>
                <button
                  type="button"
                  className="secondary"
                  disabled={saving}
                  onClick={() => {
                    setShowForm(false);
                    setFormError(null);
                  }}
                >
                  Batal
                </button>
              </div>
            </form>
          )}

          {visibleCodes.length === 0 ? (
            <div className="recruitment-lgd-empty">
              <p>
                Belum ada kode soal LGD pada cakupan unit saat ini. Tambahkan bank kode soal
                per hari seleksi agar pewawancara dapat langsung memilih kode kasus kandidat.
              </p>
              <button
                type="button"
                className="secondary recruitment-btn-sm"
                disabled={units.length === 0}
                onClick={openCreate}
              >
                + Tambah Kode Soal LGD Pertama
              </button>
            </div>
          ) : (
            <div className="recruitment-lgd-grid">
              {visibleCodes.map((item) => {
                const isConfirming = confirmDeleteId === item.id;
                return (
                  <article
                    key={item.id}
                    className={`recruitment-lgd-card ${item.is_active ? "" : "recruitment-lgd-card-muted"}`}
                  >
                    <header className="recruitment-lgd-card-head">
                      <div className="recruitment-badge-row">
                        <span className="recruitment-lgd-code-badge">{item.question_code}</span>
                        <span className="recruitment-lgd-day-badge">{item.day_label}</span>
                        <span className="recruitment-unit-chip">{item.workspace_name}</span>
                        <span
                          className={`recruitment-lgd-status-badge ${item.is_active ? "active" : "archived"}`}
                        >
                          {item.is_active ? "Aktif" : "Arsip"}
                        </span>
                      </div>
                    </header>

                    <p className="recruitment-lgd-prompt">{item.prompt_summary}</p>

                    {Array.isArray(item.criteria_json) && item.criteria_json.length > 0 && (
                      <div className="recruitment-lgd-rubric-pills" aria-label="Indikator rubrik LGD">
                        {item.criteria_json.map((crit, idx) => (
                          <span key={`${item.id}-c-${idx}`} className="recruitment-lgd-rubric-pill">
                            {crit.label} ({crit.scale_min ?? 1}–{crit.scale_max ?? 4})
                          </span>
                        ))}
                      </div>
                    )}

                    <footer className="recruitment-lgd-card-footer">
                      <span className="recruitment-lgd-author">
                        {item.created_by_name ? `Disusun oleh ${item.created_by_name}` : "Bank soal unit"}
                      </span>
                      <div className="recruitment-card-actions">
                        <button
                          type="button"
                          className="secondary recruitment-btn-sm"
                          onClick={() => openEdit(item)}
                        >
                          Edit
                        </button>
                        {item.can_delete && !isConfirming && (
                          <button
                            type="button"
                            className="secondary recruitment-btn-sm recruitment-btn-danger"
                            onClick={() => setConfirmDeleteId(item.id)}
                          >
                            Hapus
                          </button>
                        )}
                        {item.can_delete && isConfirming && (
                          <div className="recruitment-confirm-delete">
                            <button
                              type="button"
                              className="primary recruitment-btn-sm recruitment-btn-danger-solid"
                              disabled={deletingId === item.id}
                              onClick={() => void handleDelete(item)}
                            >
                              {deletingId === item.id ? "Menghapus…" : "Konfirmasi"}
                            </button>
                            <button
                              type="button"
                              className="secondary recruitment-btn-sm"
                              disabled={deletingId === item.id}
                              onClick={() => setConfirmDeleteId(null)}
                            >
                              Batal
                            </button>
                          </div>
                        )}
                      </div>
                    </footer>
                  </article>
                );
              })}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
