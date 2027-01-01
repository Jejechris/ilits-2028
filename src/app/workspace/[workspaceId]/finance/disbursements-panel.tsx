"use client";

import { useMemo, useState } from "react";
import { EmptyState } from "@/components/ui/empty-state";
import { SlideOverDrawer } from "@/components/ui/slide-over-drawer";
import { StepWizard, type WizardStepMeta } from "@/components/ui/step-wizard";
import {
  calendarDay,
  disbursementMethodLabels,
  disbursementMethods,
  disbursementStatusLabels,
  disbursementStatuses,
  evaluateSpjChecklist,
  normalizeSpjChecklist,
  purchaseCategoryLabels,
  purchaseCategories,
  purchaseChannelLabels,
  rupiah,
  spjChecklistRulesByChannel,
  type Budget,
  type DisbursementListResponse,
  type DisbursementMethod,
  type DisbursementStatus,
  type FundDisbursementItem,
  type PurchaseCategory,
  type PurchaseChannel,
  type SpjChecklist,
  type SpjChecklistKey,
} from "@/modules/finance/types";
import { validateSpjWizardStep } from "@/modules/navigation/phase5-helpers";

interface DisbursementsPanelProps {
  workspaceId: string;
  initialData: DisbursementListResponse;
  budgets: Budget[];
  admin: boolean;
}

const NON_ADMIN_STATUSES: readonly DisbursementStatus[] = ["DRAFT", "SUBMITTED", "SPJ_SUBMITTED"];

const WIZARD_STEPS: readonly WizardStepMeta[] = [
  { id: "rab", title: "Detail & RAB", subtitle: "Sub-event, item, nominal RAB & metode pencairan" },
  { id: "channel", title: "Kanal & Drive", subtitle: "Pilih Offline/Online & tautan MoU / Folder SPJ" },
  { id: "spj", title: "Checklist SPJ", subtitle: "Verifikasi 7 syarat Offline atau 4 syarat Online" },
];

function isNegativeAmount(raw: string): boolean {
  return raw.trim().startsWith("-") && /[1-9]/.test(raw);
}

function ratioPct(realized: string, planned: string): number {
  const r = Number(realized);
  const p = Number(planned);
  if (!Number.isFinite(r) || !Number.isFinite(p) || p <= 0) return 0;
  return Math.max(0, Math.round((r / p) * 100));
}

export function DisbursementsPanel({
  workspaceId,
  initialData,
  budgets,
  admin,
}: DisbursementsPanelProps) {
  const [data, setData] = useState<DisbursementListResponse>(initialData);
  const [statusFilter, setStatusFilter] = useState<string>("");
  const [subEventFilter, setSubEventFilter] = useState<string>("");
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: "success" | "error"; text: string } | null>(null);

  // Drawer + Wizard 3 Langkah
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [wizardStep, setWizardStep] = useState(0);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [budgetId, setBudgetId] = useState("");
  const [subEventLabel, setSubEventLabel] = useState("");
  const [itemName, setItemName] = useState("");
  const [purchaseCategory, setPurchaseCategory] = useState<PurchaseCategory>("VENDOR");
  const [purchaseChannel, setPurchaseChannel] = useState<PurchaseChannel>("OFFLINE");
  const [spjChecklist, setSpjChecklist] = useState<SpjChecklist>({});
  const [disbursementMethod, setDisbursementMethod] = useState<DisbursementMethod>("PENGAJUAN_DANA");
  const [plannedRabAmount, setPlannedRabAmount] = useState("");
  const [requestedAmount, setRequestedAmount] = useState("");
  const [realizedAmount, setRealizedAmount] = useState("0");
  const [neededOnDate, setNeededOnDate] = useState("");
  const [spjDueDate, setSpjDueDate] = useState("");
  const [mouDriveUrl, setMouDriveUrl] = useState("");
  const [spjFolderDriveUrl, setSpjFolderDriveUrl] = useState("");
  const [documentsVerified, setDocumentsVerified] = useState(false);
  const [status, setStatus] = useState<DisbursementStatus>("SUBMITTED");
  const [submissionCode, setSubmissionCode] = useState("");
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const activeBudgets = useMemo(
    () => budgets.filter((b) => !b.archived),
    [budgets],
  );

  const subEventOptions = useMemo(() => {
    const unique = new Set<string>();
    for (const item of data.items) {
      if (item.sub_event_label.trim()) unique.add(item.sub_event_label.trim());
    }
    return [...unique].sort((a, b) => a.localeCompare(b, "id"));
  }, [data.items]);

  const visibleItems = useMemo(() => {
    return data.items.filter((item) => {
      if (statusFilter && item.status !== statusFilter) return false;
      if (subEventFilter && item.sub_event_label !== subEventFilter) return false;
      return true;
    });
  }, [data.items, statusFilter, subEventFilter]);

  const availableStatuses = admin ? disbursementStatuses : NON_ADMIN_STATUSES;
  const activeChannelRules = spjChecklistRulesByChannel[purchaseChannel];
  const formSpjEval = useMemo(
    () => evaluateSpjChecklist(purchaseChannel, spjChecklist),
    [purchaseChannel, spjChecklist],
  );
  const spjPct = formSpjEval.requiredCount > 0
    ? Math.round((formSpjEval.completedCount / formSpjEval.requiredCount) * 100)
    : 0;

  function toggleChecklistKey(key: SpjChecklistKey) {
    setSpjChecklist((prev) => ({ ...prev, [key]: !prev[key] }));
  }

  function markAllChannelChecklist(checked: boolean) {
    setSpjChecklist((prev) => {
      const next: SpjChecklist = { ...prev };
      for (const rule of spjChecklistRulesByChannel[purchaseChannel]) {
        next[rule.key] = checked;
      }
      return next;
    });
  }

  function resetForm() {
    setEditingId(null);
    setWizardStep(0);
    setBudgetId("");
    setSubEventLabel("");
    setItemName("");
    setPurchaseCategory("VENDOR");
    setPurchaseChannel("OFFLINE");
    setSpjChecklist({});
    setDisbursementMethod("PENGAJUAN_DANA");
    setPlannedRabAmount("");
    setRequestedAmount("");
    setRealizedAmount("0");
    setNeededOnDate("");
    setSpjDueDate("");
    setMouDriveUrl("");
    setSpjFolderDriveUrl("");
    setDocumentsVerified(false);
    setStatus("SUBMITTED");
    setSubmissionCode("");
    setNotes("");
    setFormError(null);
  }

  function startCreate() {
    resetForm();
    setDrawerOpen(true);
    setNotice(null);
  }

  function startEdit(item: FundDisbursementItem, initialStep = 0) {
    setEditingId(item.id);
    setWizardStep(initialStep);
    setBudgetId(item.budget_id ?? "");
    setSubEventLabel(item.sub_event_label);
    setItemName(item.item_name);
    setPurchaseCategory(item.purchase_category);
    setPurchaseChannel(item.purchase_channel ?? "OFFLINE");
    setSpjChecklist(normalizeSpjChecklist(item.spj_checklist));
    setDisbursementMethod(item.disbursement_method);
    setPlannedRabAmount(item.planned_rab_amount);
    setRequestedAmount(item.requested_amount);
    setRealizedAmount(item.realized_amount);
    setNeededOnDate(item.needed_on_date ?? "");
    setSpjDueDate(item.spj_due_date ?? "");
    setMouDriveUrl(item.mou_drive_url ?? "");
    setSpjFolderDriveUrl(item.spj_folder_drive_url ?? "");
    setDocumentsVerified(item.documents_verified);
    setStatus(admin ? item.status : (NON_ADMIN_STATUSES.includes(item.status) ? item.status : "SPJ_SUBMITTED"));
    setSubmissionCode(item.submission_code);
    setNotes(item.notes ?? "");
    setFormError(null);
    setDrawerOpen(true);
    setNotice(null);
  }

  function currentDraft() {
    return {
      subEventLabel,
      itemName,
      plannedRabAmount: plannedRabAmount || "0",
      requestedAmount: requestedAmount || "0",
      realizedAmount: realizedAmount || "0",
      purchaseChannel,
      mouDriveUrl,
      spjFolderDriveUrl,
      status,
      spjChecklist,
    };
  }

  function handleNextStep() {
    const err = validateSpjWizardStep(wizardStep, currentDraft());
    if (err) {
      setFormError(err);
      return;
    }
    setFormError(null);
    setWizardStep((prev) => Math.min(WIZARD_STEPS.length - 1, prev + 1));
  }

  async function refreshList() {
    setLoading(true);
    try {
      const res = await fetch(`/api/workspaces/${workspaceId}/finance/disbursements`, {
        cache: "no-store",
      });
      const payload = (await res.json().catch(() => null)) as {
        data?: DisbursementListResponse;
        error?: string;
      } | null;
      if (!res.ok || !payload?.data) {
        setNotice({
          kind: "error",
          text: payload?.error || "Gagal memuat ulang daftar pengajuan dana.",
        });
        return;
      }
      setData(payload.data);
    } catch {
      setNotice({ kind: "error", text: "Koneksi gagal saat memuat daftar pengajuan dana." });
    } finally {
      setLoading(false);
    }
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setFormError(null);
    setNotice(null);

    const draft = currentDraft();
    for (let s = 0; s < WIZARD_STEPS.length; s++) {
      const err = validateSpjWizardStep(s, draft);
      if (err) {
        setWizardStep(s);
        setFormError(err);
        return;
      }
    }

    if (!requestedAmount.trim()) {
      setWizardStep(0);
      setFormError("Nominal dana yang diajukan wajib diisi.");
      return;
    }

    setSaving(true);
    try {
      const res = await fetch(`/api/workspaces/${workspaceId}/finance/disbursements`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "SAVE",
          id: editingId,
          budgetId: budgetId || null,
          subEventLabel: subEventLabel.trim(),
          itemName: itemName.trim(),
          purchaseCategory,
          purchaseChannel,
          spjChecklist,
          disbursementMethod,
          plannedRabAmount: plannedRabAmount.trim() || "0",
          requestedAmount: requestedAmount.trim(),
          realizedAmount: realizedAmount.trim() || "0",
          neededOnDate: neededOnDate.trim() || null,
          spjDueDate: spjDueDate.trim() || null,
          mouDriveUrl: mouDriveUrl.trim() || null,
          spjFolderDriveUrl: spjFolderDriveUrl.trim() || null,
          documentsVerified: admin ? documentsVerified : false,
          status,
          submissionCode: submissionCode.trim() || null,
          notes: notes.trim() || null,
        }),
      });
      const payload = (await res.json().catch(() => ({}))) as { id?: string; error?: string };
      if (!res.ok) {
        setFormError(payload.error || "Pengajuan dana gagal disimpan.");
        return;
      }

      setNotice({
        kind: "success",
        text: editingId
          ? "Perubahan pengajuan dana dan checklist SPJ tersimpan."
          : "Pengajuan dana baru berhasil dicatat.",
      });
      resetForm();
      setDrawerOpen(false);
      await refreshList();
    } catch {
      setFormError("Koneksi gagal saat menyimpan pengajuan dana.");
    } finally {
      setSaving(false);
    }
  }

  async function quickUpdateItem(
    item: FundDisbursementItem,
    patch: { status: DisbursementStatus; documentsVerified?: boolean },
    successText: string,
  ) {
    if (busyId) return;
    setBusyId(item.id);
    setNotice(null);
    try {
      const res = await fetch(`/api/workspaces/${workspaceId}/finance/disbursements`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "SAVE",
          id: item.id,
          budgetId: item.budget_id,
          subEventLabel: item.sub_event_label,
          itemName: item.item_name,
          purchaseCategory: item.purchase_category,
          purchaseChannel: item.purchase_channel ?? "OFFLINE",
          spjChecklist: normalizeSpjChecklist(item.spj_checklist),
          disbursementMethod: item.disbursement_method,
          plannedRabAmount: item.planned_rab_amount,
          requestedAmount: item.requested_amount,
          realizedAmount: item.realized_amount,
          neededOnDate: item.needed_on_date,
          spjDueDate: item.spj_due_date,
          mouDriveUrl: item.mou_drive_url,
          spjFolderDriveUrl: item.spj_folder_drive_url,
          documentsVerified: patch.documentsVerified ?? item.documents_verified,
          status: patch.status,
          submissionCode: item.submission_code,
          notes: item.notes,
        }),
      });
      const payload = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setNotice({ kind: "error", text: payload.error || "Status pengajuan gagal diperbarui." });
        return;
      }
      setNotice({ kind: "success", text: successText });
      await refreshList();
    } catch {
      setNotice({ kind: "error", text: "Koneksi gagal saat memperbarui status pengajuan." });
    } finally {
      setBusyId(null);
    }
  }

  async function handleDelete(item: FundDisbursementItem) {
    if (!admin || busyId) return;
    setBusyId(item.id);
    setNotice(null);
    try {
      const res = await fetch(`/api/workspaces/${workspaceId}/finance/disbursements`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "DELETE", id: item.id }),
      });
      const payload = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setNotice({ kind: "error", text: payload.error || "Gagal menghapus pengajuan dana." });
        return;
      }
      setNotice({ kind: "success", text: `Pengajuan ${item.submission_code} dihapus.` });
      await refreshList();
    } catch {
      setNotice({ kind: "error", text: "Koneksi gagal saat menghapus pengajuan dana." });
    } finally {
      setBusyId(null);
    }
  }

  const varianceNegative = isNegativeAmount(data.summary.variance_rab_vs_realized);

  return (
    <section className="finance-stack" aria-labelledby="disbursement-heading">
      <div className="finance-section-head">
        <div>
          <h2 id="disbursement-heading">Pengajuan Dana &amp; SPJ (RAB Pesimis vs Realisasi)</h2>
          <p className="field-hint">
            Pantau serapan RAB pesimis, kelengkapan berkas SPJ Offline (7 syarat) / Online (4 syarat), dan status pencairan.
          </p>
        </div>
        <button type="button" className="primary" onClick={startCreate}>
          Ajukan Dana / Lengkapi SPJ
        </button>
      </div>

      {/* Ringkasan Komparasi RAB Pesimis vs Realisasi */}
      <dl className="finance-disb-kpis" aria-label="Ringkasan pengajuan dana dan RAB">
        <div className="finance-disb-kpi finance-disb-kpi-primary">
          <dt>Total RAB Pesimis</dt>
          <dd>{rupiah(data.summary.total_planned_rab)}</dd>
          <span className="finance-disb-kpi-meta">{data.summary.active_count} item aktif</span>
        </div>
        <div className="finance-disb-kpi">
          <dt>Total Diajukan</dt>
          <dd>{rupiah(data.summary.total_requested)}</dd>
          <span className="finance-disb-kpi-meta">{data.summary.pending_spj_count} menunggu SPJ</span>
        </div>
        <div className="finance-disb-kpi">
          <dt>Total Realisasi SPJ</dt>
          <dd>{rupiah(data.summary.total_realized)}</dd>
          <span className="finance-disb-kpi-meta">{data.summary.settled_count} SPJ tuntas</span>
        </div>
        <div className="finance-disb-kpi" data-tone={varianceNegative ? "over" : "safe"}>
          <dt>Selisih RAB − Realisasi</dt>
          <dd>{rupiah(data.summary.variance_rab_vs_realized)}</dd>
          <span className="finance-disb-kpi-meta">
            {varianceNegative ? "Melebihi pagu RAB pesimis" : "Dalam batas aman RAB"}
          </span>
        </div>
      </dl>

      {/* Komparasi RAB per Sub-Event (ringkas/collapsible jika banyak) */}
      {data.summary.by_sub_event.length > 0 && (
        <details className="finance-rab-box" open={data.summary.by_sub_event.length <= 4}>
          <summary className="finance-rab-summary">
            Komparasi RAB Pesimis vs Realisasi per Sub-Event ({data.summary.by_sub_event.length} sub-event)
          </summary>
          <ul className="finance-rab-list">
            {data.summary.by_sub_event.map((row) => {
              const pct = ratioPct(row.realized, row.planned_rab);
              const over = isNegativeAmount(row.variance);
              return (
                <li key={row.sub_event_label} className="finance-rab-row">
                  <div className="finance-rab-head">
                    <div>
                      <strong>{row.sub_event_label}</strong>
                      <span className="finance-rab-count">{row.item_count} item</span>
                    </div>
                    <span className="finance-meter-badge" data-state={over ? "over" : pct >= 85 ? "warn" : "safe"}>
                      {over ? "Over RAB" : `${pct}% terserap`}
                    </span>
                  </div>
                  <div className="finance-rab-numbers">
                    <span>RAB: <strong>{rupiah(row.planned_rab)}</strong></span>
                    <span>Diajukan: <strong>{rupiah(row.requested)}</strong></span>
                    <span>Realisasi: <strong>{rupiah(row.realized)}</strong></span>
                    <span>Selisih: <strong>{rupiah(row.variance)}</strong></span>
                  </div>
                  <div className="mini-progress" aria-hidden="true">
                    <div
                      className="mini-progress-fill"
                      data-over={over ? "true" : undefined}
                      data-warn={!over && pct >= 85 ? "true" : undefined}
                      style={{ width: `${Math.min(100, pct)}%` }}
                    />
                  </div>
                </li>
              );
            })}
          </ul>
        </details>
      )}

      {notice && (
        <p
          role={notice.kind === "error" ? "alert" : "status"}
          className={`notice ${notice.kind === "error" ? "notice-error" : "notice-success"}`}
        >
          {notice.text}
        </p>
      )}

      {/* Filter Bar */}
      <div className="finance-disb-filters">
        <div className="finance-field">
          <label htmlFor="disb-filter-status">Filter Status</label>
          <select
            id="disb-filter-status"
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
          >
            <option value="">Semua Status ({data.items.length})</option>
            {disbursementStatuses.map((st) => (
              <option key={st} value={st}>{disbursementStatusLabels[st]}</option>
            ))}
          </select>
        </div>

        <div className="finance-field">
          <label htmlFor="disb-filter-sub">Filter Sub-Event</label>
          <select
            id="disb-filter-sub"
            value={subEventFilter}
            onChange={(e) => setSubEventFilter(e.target.value)}
          >
            <option value="">Semua Sub-Event</option>
            {subEventOptions.map((sub) => (
              <option key={sub} value={sub}>{sub}</option>
            ))}
          </select>
        </div>

        <button type="button" className="secondary" disabled={loading} onClick={() => void refreshList()}>
          {loading ? "Memuat..." : "Muat Ulang"}
        </button>
      </div>

      {/* Daftar Pengajuan Dana */}
      {loading ? (
        <div className="finance-disb-skeleton" aria-busy="true" aria-label="Memuat pengajuan dana">
          {[0, 1].map((idx) => (
            <div key={idx} className="finance-disb-skeleton-card">
              <span className="skeleton-bar skeleton-bar-lg" />
              <span className="skeleton-bar skeleton-bar-sm" />
            </div>
          ))}
        </div>
      ) : visibleItems.length === 0 ? (
        <EmptyState
          icon="wallet"
          title={
            data.items.length === 0
              ? "Belum ada pengajuan dana RAB → SPJ"
              : "Tidak ada pengajuan dana yang cocok dengan filter"
          }
          description={
            data.items.length === 0
              ? "Mulai catat pengajuan dana dari RAB pesimis dan lengkapi checklist SPJ Offline/Online lewat wizard 3 langkah."
              : "Ubah filter status atau sub-event untuk menampilkan daftar pengajuan dana lainnya."
          }
          action={
            data.items.length === 0 ? (
              <button type="button" className="primary" onClick={startCreate}>
                Ajukan Dana / Lengkapi SPJ
              </button>
            ) : (
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  setStatusFilter("");
                  setSubEventFilter("");
                }}
              >
                Reset Filter
              </button>
            )
          }
        />
      ) : (
        <ul className="finance-list">
          {visibleItems.map((item) => {
            const over = isNegativeAmount(item.variance_amount);
            const busy = busyId === item.id;
            const canEdit = admin || !["SETTLED", "REJECTED"].includes(item.status);
            const itemChannel = item.purchase_channel ?? "OFFLINE";
            const itemSpj = evaluateSpjChecklist(itemChannel, item.spj_checklist);
            const itemSpjPct = itemSpj.requiredCount > 0
              ? Math.round((itemSpj.completedCount / itemSpj.requiredCount) * 100)
              : 0;
            return (
              <li key={item.id} className="ledger-entry finance-disb-card">
                <div className="finance-disb-card-top">
                  <div className="finance-disb-badges">
                    <code className="finance-disb-code">{item.submission_code}</code>
                    <span className="finance-disb-status" data-status={item.status}>
                      {disbursementStatusLabels[item.status]}
                    </span>
                    <span className="finance-disb-chip">
                      {itemChannel === "ONLINE" ? "Online" : "Offline"}
                    </span>
                    <span className="finance-disb-chip">{purchaseCategoryLabels[item.purchase_category]}</span>
                    <span className="finance-disb-chip">{disbursementMethodLabels[item.disbursement_method]}</span>
                    {item.documents_verified && (
                      <span className="finance-meter-badge" data-state="safe">Berkas Terverifikasi ✓</span>
                    )}
                  </div>
                </div>

                <div className="finance-row">
                  <div>
                    <strong>{item.item_name}</strong>
                    <p>
                      {item.sub_event_label}
                      {item.budget_name ? ` · Pagu: ${item.budget_name}` : ""}
                      {" · "}Diajukan oleh {item.requester_name}
                      {item.verifier_name ? ` · Diverifikasi ${item.verifier_name}` : ""}
                    </p>
                  </div>
                  <div className="finance-row-values">
                    <strong>{rupiah(item.requested_amount)}</strong>
                    <p>Diajukan</p>
                  </div>
                </div>

                {/* Progress Bar Kelengkapan SPJ (X/7 Offline atau X/4 Online) */}
                <div className="finance-meter">
                  <div className="mini-progress" aria-hidden="true">
                    <div
                      className="mini-progress-fill"
                      data-complete={itemSpj.complete ? "true" : undefined}
                      data-warn={!itemSpj.complete ? "true" : undefined}
                      style={{ width: `${itemSpjPct}%` }}
                    />
                  </div>
                  <div className="finance-meter-meta">
                    <span
                      className="finance-meter-badge"
                      data-state={itemSpj.complete ? "safe" : "warn"}
                    >
                      Kelengkapan SPJ {itemChannel === "ONLINE" ? "Online" : "Offline"}: {itemSpj.completedCount}/{itemSpj.requiredCount}
                      {itemSpj.complete ? " ✓" : ""}
                    </span>
                    <span>{itemSpjPct}% syarat terpenuhi</span>
                  </div>
                </div>

                <dl className="finance-disb-amounts">
                  <div>
                    <dt>RAB Pesimis</dt>
                    <dd>{rupiah(item.planned_rab_amount)}</dd>
                  </div>
                  <div>
                    <dt>Realisasi SPJ</dt>
                    <dd>{rupiah(item.realized_amount)}</dd>
                  </div>
                  <div data-over={over ? "true" : "false"}>
                    <dt>Selisih RAB</dt>
                    <dd>{rupiah(item.variance_amount)}</dd>
                  </div>
                  <div>
                    <dt>Jadwal</dt>
                    <dd>
                      {item.needed_on_date ? `Butuh ${calendarDay(item.needed_on_date)}` : "Butuh —"}
                      {" · "}
                      {item.spj_due_date ? `SPJ ${calendarDay(item.spj_due_date)}` : "SPJ —"}
                    </dd>
                  </div>
                </dl>

                {!itemSpj.complete && item.status !== "REJECTED" && (
                  <p className="finance-spj-missing-note">
                    Syarat SPJ ({itemChannel}) kurang {itemSpj.missingLabels.length}: {itemSpj.missingLabels.join(" · ")}
                  </p>
                )}

                {item.notes && <p className="field-hint">{item.notes}</p>}

                <div className="finance-disb-card-actions">
                  {item.mou_drive_url && (
                    <a
                      href={item.mou_drive_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="ledger-receipt"
                    >
                      MoU / Penawaran ↗
                    </a>
                  )}
                  {item.spj_folder_drive_url && (
                    <a
                      href={item.spj_folder_drive_url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="ledger-receipt"
                    >
                      Folder SPJ Drive ↗
                    </a>
                  )}

                  {canEdit && (
                    <button
                      type="button"
                      className="secondary"
                      disabled={busy}
                      onClick={() => startEdit(item, itemSpj.complete ? 0 : 2)}
                    >
                      {itemSpj.complete ? "Ubah Detail" : "Lengkapi Checklist SPJ"}
                    </button>
                  )}

                  {admin && item.status === "SUBMITTED" && (
                    <button
                      type="button"
                      className="primary"
                      disabled={busy || !itemSpj.complete}
                      title={
                        itemSpj.complete
                          ? "Verifikasi berkas dan lanjutkan pencairan"
                          : "Lengkapi seluruh checklist SPJ terlebih dahulu"
                      }
                      onClick={() =>
                        void quickUpdateItem(
                          item,
                          { status: "VERIFIED", documentsVerified: true },
                          `${item.submission_code} terverifikasi.`,
                        )
                      }
                    >
                      Verifikasi Berkas
                    </button>
                  )}

                  {admin && item.status === "VERIFIED" && (
                    <button
                      type="button"
                      className="primary"
                      disabled={busy}
                      onClick={() =>
                        void quickUpdateItem(
                          item,
                          { status: "DISBURSED", documentsVerified: true },
                          `${item.submission_code} ditandai Dana Turun.`,
                        )
                      }
                    >
                      Tandai Dana Turun
                    </button>
                  )}

                  {admin && (item.status === "DISBURSED" || item.status === "SPJ_SUBMITTED") && (
                    <button
                      type="button"
                      className="primary"
                      disabled={busy || !itemSpj.complete}
                      title={
                        itemSpj.complete
                          ? "Tandai SPJ Tuntas (Settled)"
                          : "Lengkapi seluruh checklist SPJ sebelum menuntaskan SPJ"
                      }
                      onClick={() =>
                        void quickUpdateItem(
                          item,
                          { status: "SETTLED", documentsVerified: true },
                          `SPJ ${item.submission_code} ditandai Tuntas.`,
                        )
                      }
                    >
                      Selesaikan SPJ
                    </button>
                  )}

                  {admin && item.status !== "SETTLED" && item.status !== "REJECTED" && (
                    <button
                      type="button"
                      className="secondary"
                      disabled={busy}
                      onClick={() =>
                        void quickUpdateItem(
                          item,
                          { status: "REJECTED" },
                          `${item.submission_code} ditandai Ditolak.`,
                        )
                      }
                    >
                      Tolak
                    </button>
                  )}

                  {admin && (
                    <button
                      type="button"
                      className="secondary"
                      disabled={busy}
                      onClick={() => void handleDelete(item)}
                    >
                      Hapus
                    </button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}

      {/* SlideOverDrawer dengan Wizard 3 Langkah Pengajuan Dana & SPJ */}
      <SlideOverDrawer
        open={drawerOpen}
        onClose={() => {
          resetForm();
          setDrawerOpen(false);
        }}
        kicker="Siklus Dana RAB → SPJ"
        title={editingId ? "Perbarui Pengajuan Dana & SPJ" : "Ajukan Dana / Lengkapi SPJ"}
        subtitle="Isi detail RAB, pilih kanal pembelian Offline/Online, lalu verifikasi checklist berkas SPJ."
        size="lg"
      >
        <form onSubmit={handleSubmit} noValidate>
          <StepWizard
            steps={WIZARD_STEPS}
            currentStep={wizardStep}
            onStepChange={(idx) => {
              setFormError(null);
              setWizardStep(idx);
            }}
            onNext={handleNextStep}
            onCancel={() => {
              resetForm();
              setDrawerOpen(false);
            }}
            isSubmitting={saving}
            submittingLabel="Menyimpan…"
            submitLabel={editingId ? "Simpan Perubahan SPJ" : "Kirim Pengajuan Dana"}
            error={formError}
          >
          {/* LANGKAH 1: DETAIL SUB-EVENT, ITEM, RAB & METODE */}
          {wizardStep === 0 && (
            <div className="finance-fields">
              <div className="finance-field">
                <label htmlFor="disb-sub-event">Sub-Event / Unit *</label>
                <input
                  id="disb-sub-event"
                  type="text"
                  value={subEventLabel}
                  onChange={(e) => setSubEventLabel(e.target.value)}
                  required
                  maxLength={120}
                  placeholder="Mis. Safari Faculty / One Day Lecture / Start-End Point"
                />
              </div>

              <div className="finance-field">
                <label htmlFor="disb-item-name">Nama Item Kebutuhan *</label>
                <input
                  id="disb-item-name"
                  type="text"
                  value={itemName}
                  onChange={(e) => setItemName(e.target.value)}
                  required
                  minLength={2}
                  maxLength={160}
                  placeholder="Mis. Sewa Sound System & Mic Wireless Graha ITS"
                />
              </div>

              <div className="finance-field">
                <label htmlFor="disb-budget">Tautkan Pagu Anggaran RAB (opsional)</label>
                <select
                  id="disb-budget"
                  value={budgetId}
                  onChange={(e) => setBudgetId(e.target.value)}
                >
                  <option value="">Tidak ditautkan ke satu anggaran</option>
                  {activeBudgets.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.name} ({b.category} · Pagu {rupiah(b.amount)})
                    </option>
                  ))}
                </select>
              </div>

              <div className="finance-field">
                <label htmlFor="disb-purchase-cat">Kategori Pembelian / Pajak</label>
                <select
                  id="disb-purchase-cat"
                  value={purchaseCategory}
                  onChange={(e) => setPurchaseCategory(e.target.value as PurchaseCategory)}
                >
                  {purchaseCategories.map((cat) => (
                    <option key={cat} value={cat}>{purchaseCategoryLabels[cat]}</option>
                  ))}
                </select>
              </div>

              <div className="finance-field">
                <label htmlFor="disb-method">Metode Pencairan</label>
                <select
                  id="disb-method"
                  value={disbursementMethod}
                  onChange={(e) => setDisbursementMethod(e.target.value as DisbursementMethod)}
                >
                  {disbursementMethods.map((method) => (
                    <option key={method} value={method}>{disbursementMethodLabels[method]}</option>
                  ))}
                </select>
              </div>

              <div className="finance-field">
                <label htmlFor="disb-code">Kode Pengajuan (opsional)</label>
                <input
                  id="disb-code"
                  type="text"
                  value={submissionCode}
                  onChange={(e) => setSubmissionCode(e.target.value)}
                  maxLength={48}
                  placeholder="Otomatis: PD-YYYYMM-XXXXXX"
                />
              </div>

              <div className="finance-field">
                <label htmlFor="disb-rab">Nominal RAB Pesimis (Rp)</label>
                <input
                  id="disb-rab"
                  type="text"
                  inputMode="decimal"
                  value={plannedRabAmount}
                  onChange={(e) => setPlannedRabAmount(e.target.value)}
                  placeholder="Mis. 5000000"
                />
              </div>

              <div className="finance-field">
                <label htmlFor="disb-requested">Nominal Diajukan (Rp) *</label>
                <input
                  id="disb-requested"
                  type="text"
                  inputMode="decimal"
                  value={requestedAmount}
                  onChange={(e) => setRequestedAmount(e.target.value)}
                  required
                  placeholder="Mis. 4200000"
                />
              </div>

              <div className="finance-field">
                <label htmlFor="disb-realized">Realisasi SPJ (Rp)</label>
                <input
                  id="disb-realized"
                  type="text"
                  inputMode="decimal"
                  value={realizedAmount}
                  onChange={(e) => setRealizedAmount(e.target.value)}
                  placeholder="0"
                />
              </div>

              <div className="finance-field">
                <label htmlFor="disb-needed-date">Tanggal Dana Dibutuhkan</label>
                <input
                  id="disb-needed-date"
                  type="date"
                  value={neededOnDate}
                  onChange={(e) => setNeededOnDate(e.target.value)}
                />
              </div>

              <div className="finance-field">
                <label htmlFor="disb-spj-due">Tenggat Pengumpulan SPJ</label>
                <input
                  id="disb-spj-due"
                  type="date"
                  value={spjDueDate}
                  onChange={(e) => setSpjDueDate(e.target.value)}
                />
              </div>
            </div>
          )}

          {/* LANGKAH 2: KANAL PEMBELIAN (OFFLINE VS ONLINE) & TAUTAN DRIVE */}
          {wizardStep === 1 && (
            <div className="finance-stack">
              <fieldset className="finance-channel-picker">
                <legend>Pilih Kanal Pembelian (Menentukan Syarat Berkas SPJ)</legend>
                <div className="finance-channel-grid">
                  {(["OFFLINE", "ONLINE"] as const).map((channel) => {
                    const active = purchaseChannel === channel;
                    const ruleCount = spjChecklistRulesByChannel[channel].length;
                    return (
                      <button
                        key={channel}
                        type="button"
                        className={`finance-channel-card ${active ? "finance-channel-card-active" : ""}`}
                        aria-pressed={active}
                        onClick={() => setPurchaseChannel(channel)}
                      >
                        <strong>{purchaseChannelLabels[channel]}</strong>
                        <span>
                          {channel === "OFFLINE"
                            ? `${ruleCount} syarat wajib: nota bernominal + kosong, kop/stempel toko, 3 foto GPS Cam, surat PKP/Non-PKP.`
                            : `${ruleCount} syarat wajib: invoice/faktur online, foto perjalanan kurir, 2 foto GPS Cam.`}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </fieldset>

              <div className="finance-fields">
                <div className="finance-field">
                  <label htmlFor="disb-mou-url">Tautan MoU / Penawaran Vendor (Drive/Docs/Canva)</label>
                  <input
                    id="disb-mou-url"
                    type="url"
                    value={mouDriveUrl}
                    onChange={(e) => setMouDriveUrl(e.target.value)}
                    maxLength={500}
                    placeholder="https://drive.google.com/file/d/..."
                  />
                </div>

                <div className="finance-field">
                  <label htmlFor="disb-spj-url">Tautan Folder SPJ &amp; Nota (Google Drive)</label>
                  <input
                    id="disb-spj-url"
                    type="url"
                    value={spjFolderDriveUrl}
                    onChange={(e) => setSpjFolderDriveUrl(e.target.value)}
                    maxLength={500}
                    placeholder="https://drive.google.com/drive/folders/..."
                  />
                </div>

                <div className="finance-field">
                  <label htmlFor="disb-notes">Catatan Sekbend / Vendor (opsional)</label>
                  <textarea
                    id="disb-notes"
                    rows={3}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    maxLength={1000}
                    placeholder="Mis. Pembayaran termin 1 (DP 50%), pelunasan setelah nota pajak PKP lengkap."
                  />
                </div>
              </div>
            </div>
          )}

          {/* LANGKAH 3: CHECKLIST DINAMIS SPJ & KIRIM */}
          {wizardStep === 2 && (
            <div className="finance-stack">
              <fieldset className="finance-spj-box">
                <div className="finance-spj-head">
                  <div>
                    <legend>
                      Checklist Berkas SPJ — {purchaseChannel === "ONLINE" ? "Pembelian Online (4 Syarat)" : "Pembelian Offline (7 Syarat)"}
                    </legend>
                    <p className="field-hint">
                      Wajib lengkap 100% sebelum status dinaikkan ke <strong>Terverifikasi</strong> atau <strong>SPJ Tuntas</strong>.
                    </p>
                  </div>
                  <div className="finance-spj-head-right">
                    <span
                      className="finance-meter-badge"
                      data-state={formSpjEval.complete ? "safe" : "warn"}
                    >
                      {formSpjEval.completedCount}/{formSpjEval.requiredCount} syarat ({spjPct}%)
                    </span>
                    <button
                      type="button"
                      className="secondary finance-spj-toggle-all"
                      onClick={() => markAllChannelChecklist(!formSpjEval.complete)}
                    >
                      {formSpjEval.complete ? "Kosongkan Checklist" : "Tandai Semua Lengkap"}
                    </button>
                  </div>
                </div>

                <div className="mini-progress" aria-hidden="true">
                  <div
                    className="mini-progress-fill"
                    data-complete={formSpjEval.complete ? "true" : undefined}
                    data-warn={!formSpjEval.complete ? "true" : undefined}
                    style={{ width: `${spjPct}%` }}
                  />
                </div>

                <div className="finance-spj-grid">
                  {activeChannelRules.map((rule) => {
                    const checked = spjChecklist[rule.key] === true;
                    return (
                      <label
                        key={rule.key}
                        className="finance-spj-item"
                        data-checked={checked ? "true" : "false"}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleChecklistKey(rule.key)}
                        />
                        <span>
                          <strong>{rule.label}</strong>
                          <small>{rule.hint}</small>
                        </span>
                      </label>
                    );
                  })}
                </div>
              </fieldset>

              <div className="finance-fields">
                <div className="finance-field">
                  <label htmlFor="disb-status">Status Siklus Pengajuan</label>
                  <select
                    id="disb-status"
                    value={status}
                    onChange={(e) => setStatus(e.target.value as DisbursementStatus)}
                  >
                    {availableStatuses.map((st) => (
                      <option key={st} value={st}>{disbursementStatusLabels[st]}</option>
                    ))}
                  </select>
                </div>
              </div>

              {admin && (
                <label className="finance-check">
                  <input
                    type="checkbox"
                    checked={documentsVerified}
                    onChange={(e) => setDocumentsVerified(e.target.checked)}
                  />
                  <span>Berkas syarat (RAB, MoU/Penawaran, atau folder SPJ) sudah diverifikasi Sekbend/Admin</span>
                </label>
              )}
            </div>
          )}
          </StepWizard>
        </form>
      </SlideOverDrawer>
    </section>
  );
}
