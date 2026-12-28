"use client";

import { useMemo, useState } from "react";
import { orgUnitShortLabels, positionLabels, type OrgUnitType } from "@/modules/access/policy";
import {
  isValidIsoDate,
  isValidReferenceUrl,
  requestCategories,
  requestCategoryLabels,
  requestEventLabels,
  requestPriorities,
  requestPriorityLabels,
  requestStatuses,
  requestStatusLabels,
  type OrgDirectoryUnit,
  type RequestAction,
  type RequestCategory,
  type RequestPriority,
  type RequestStatus,
  type ServiceRequestItem,
  type ServiceRequestsListResponse,
} from "@/modules/requests/types";

type RequestScope = "mine" | "inbox" | "all";

interface CardDraft {
  note: string;
  deliverableUrl: string;
  comment: string;
  confirmCancel: boolean;
  showCompleteForm: boolean;
}

const EMPTY_DRAFT: CardDraft = {
  note: "",
  deliverableUrl: "",
  comment: "",
  confirmCancel: false,
  showCompleteForm: false,
};

function formatTimestamp(iso: string | null): string {
  if (!iso) return "";
  try {
    return (
      new Intl.DateTimeFormat("id-ID", {
        dateStyle: "medium",
        timeStyle: "short",
        timeZone: "Asia/Jakarta",
      }).format(new Date(iso)) + " WIB"
    );
  } catch {
    return iso;
  }
}

function formatDueDate(isoDate: string): string {
  try {
    return new Intl.DateTimeFormat("id-ID", {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    }).format(new Date(`${isoDate}T00:00:00Z`));
  } catch {
    return isoDate;
  }
}

function isDueOverdue(isoDate: string | null, status: RequestStatus): boolean {
  if (!isoDate) return false;
  if (status === "COMPLETED" || status === "REJECTED" || status === "CANCELLED") return false;
  try {
    const todayJakarta = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Jakarta",
    }).format(new Date());
    return isoDate < todayJakarta;
  } catch {
    return false;
  }
}

function formatUnitOptionLabel(unit: OrgDirectoryUnit): string {
  const unitTag = unit.unit_type ? orgUnitShortLabels[unit.unit_type] : "Organisasi";
  if (unit.unit_type === "SUB_DIVISION" && unit.parent_name) {
    return `${unit.name} (${unitTag} · Induk: ${unit.parent_name})`;
  }
  return `${unit.name} (${unitTag})`;
}

function unitTypeLabel(unitType: OrgUnitType | null): string {
  if (!unitType) return "Unit";
  return orgUnitShortLabels[unitType];
}

function groupUnitsByType(units: OrgDirectoryUnit[]) {
  const divisions = units.filter((u) => u.unit_type === "DIVISION");
  const subDivisions = units.filter((u) => u.unit_type === "SUB_DIVISION");
  const executives = units.filter((u) => u.unit_type === "EXECUTIVE" || u.unit_type === null);
  return { divisions, subDivisions, executives };
}

function resolveInitialTab(data: ServiceRequestsListResponse): RequestScope {
  if (data.counts.inbox_pending > 0) return "inbox";
  if (data.counts.mine > 0) return "mine";
  if (data.counts.inbox > 0) return "inbox";
  if (data.is_executive) return "all";
  return "mine";
}

function pickInitialSourceId(
  myWorkspaces: ServiceRequestsListResponse["my_workspaces"],
  preferredId: string,
): string {
  if (preferredId && myWorkspaces.some((w) => w.id === preferredId)) {
    return preferredId;
  }
  return myWorkspaces[0]?.id ?? "";
}

function pickInitialTargetId(units: OrgDirectoryUnit[], sourceId: string): string {
  const otherDivision = units.find((u) => u.id !== sourceId && u.unit_type === "DIVISION");
  if (otherDivision) return otherDivision.id;
  const otherUnit = units.find((u) => u.id !== sourceId);
  if (otherUnit) return otherUnit.id;
  return units[0]?.id ?? "";
}

export function RequestsClient({
  currentUserId,
  initialData,
  initialSourceWorkspaceId,
}: {
  currentUserId: string;
  initialData: ServiceRequestsListResponse;
  initialSourceWorkspaceId: string;
}) {
  const [data, setData] = useState<ServiceRequestsListResponse>(initialData);
  const [loadedScope, setLoadedScope] = useState<RequestScope>("all");
  const [activeTab, setActiveTab] = useState<RequestScope>(() => resolveInitialTab(initialData));
  const [statusFilter, setStatusFilter] = useState<string>("");
  const [targetFilter, setTargetFilter] = useState<string>("");
  const [loading, setLoading] = useState(false);
  const [globalNotice, setGlobalNotice] = useState<{ kind: "success" | "error"; text: string } | null>(null);

  // Form Buat Request Baru
  const defaultSourceId = pickInitialSourceId(initialData.my_workspaces, initialSourceWorkspaceId);
  const [composerOpen, setComposerOpen] = useState(false);
  const [targetWorkspaceId, setTargetWorkspaceId] = useState<string>(() =>
    pickInitialTargetId(initialData.units, defaultSourceId),
  );
  const [sourceWorkspaceId, setSourceWorkspaceId] = useState<string>(defaultSourceId);
  const [category, setCategory] = useState<RequestCategory>("DESAIN");
  const [priority, setPriority] = useState<RequestPriority>("NORMAL");
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [briefUrl, setBriefUrl] = useState("");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  // Per-card interactive draft & busy states
  const [drafts, setDrafts] = useState<Record<string, CardDraft>>({});
  const [busyIds, setBusyIds] = useState<Set<string>>(() => new Set());
  const [cardNotice, setCardNotice] = useState<Record<string, { kind: "success" | "error"; text: string }>>({});

  const groupedUnits = useMemo(() => groupUnitsByType(data.units), [data.units]);
  const memberUnitIds = useMemo(
    () => new Set(data.units.filter((u) => u.is_member).map((u) => u.id)),
    [data.units],
  );
  const selectedTargetUnit = useMemo(
    () => data.units.find((u) => u.id === targetWorkspaceId) ?? null,
    [data.units, targetWorkspaceId],
  );

  // Jika data saat ini berasal dari SSR `scope=all`, saring di sisi klien agar sesuai tab awal tanpa fetch ganda saat mount.
  const visibleRequests = useMemo(() => {
    return data.requests.filter((req) => {
      if (loadedScope === "all") {
        if (activeTab === "mine" && req.requester_id !== currentUserId) return false;
        if (activeTab === "inbox" && !memberUnitIds.has(req.target_workspace_id)) return false;
      }
      if (statusFilter && req.status !== statusFilter) return false;
      if (targetFilter && req.target_workspace_id !== targetFilter) return false;
      return true;
    });
  }, [data.requests, loadedScope, activeTab, currentUserId, memberUnitIds, statusFilter, targetFilter]);

  function getDraft(requestId: string): CardDraft {
    return drafts[requestId] ?? EMPTY_DRAFT;
  }

  function updateDraft(requestId: string, patch: Partial<CardDraft>) {
    setDrafts((prev) => ({
      ...prev,
      [requestId]: { ...(prev[requestId] ?? EMPTY_DRAFT), ...patch },
    }));
  }

  async function fetchRequests(
    nextScope: RequestScope,
    nextStatus: string,
    nextTarget: string,
    options?: { silentError?: boolean },
  ): Promise<boolean> {
    setLoading(true);
    try {
      const params = new URLSearchParams({ scope: nextScope });
      if (nextStatus) params.set("status", nextStatus);
      if (nextTarget) params.set("targetWorkspace", nextTarget);

      const res = await fetch(`/api/requests?${params.toString()}`, { cache: "no-store" });
      const payload = (await res.json().catch(() => null)) as
        | (ServiceRequestsListResponse & { error?: string })
        | null;

      if (!res.ok || !payload || !Array.isArray(payload.requests)) {
        if (!options?.silentError) {
          setGlobalNotice({
            kind: "error",
            text: payload?.error || "Gagal memuat daftar request lintas divisi.",
          });
        }
        return false;
      }

      setData(payload);
      setLoadedScope(nextScope);
      return true;
    } catch {
      if (!options?.silentError) {
        setGlobalNotice({
          kind: "error",
          text: "Koneksi gagal saat memuat daftar request.",
        });
      }
      return false;
    } finally {
      setLoading(false);
    }
  }

  function handleTabChange(nextTab: RequestScope) {
    if (nextTab === "all" && !data.is_executive) return;
    setActiveTab(nextTab);
    setGlobalNotice(null);
    void fetchRequests(nextTab, statusFilter, targetFilter);
  }

  function handleStatusFilterChange(nextStatus: string) {
    setStatusFilter(nextStatus);
    void fetchRequests(activeTab, nextStatus, targetFilter);
  }

  function handleTargetFilterChange(nextTarget: string) {
    setTargetFilter(nextTarget);
    void fetchRequests(activeTab, statusFilter, nextTarget);
  }

  function handleResetFilters() {
    setStatusFilter("");
    setTargetFilter("");
    void fetchRequests(activeTab, "", "");
  }

  async function handleCreateSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setCreateError(null);
    setGlobalNotice(null);

    const cleanTitle = title.trim();
    const cleanDesc = description.trim();
    const cleanDue = dueDate.trim();
    const cleanBrief = briefUrl.trim();

    if (!targetWorkspaceId) {
      setCreateError("Pilih Divisi atau Sub-Divisi tujuan terlebih dahulu.");
      return;
    }
    if (cleanTitle.length < 3 || cleanTitle.length > 140) {
      setCreateError("Judul request harus antara 3 dan 140 karakter.");
      return;
    }
    if (cleanDesc.length < 5 || cleanDesc.length > 3000) {
      setCreateError("Deskripsi & spesifikasi harus antara 5 dan 3000 karakter.");
      return;
    }
    if (cleanDue && !isValidIsoDate(cleanDue)) {
      setCreateError("Format tenggat waktu harus tanggal yang valid (YYYY-MM-DD).");
      return;
    }
    if (cleanBrief && !isValidReferenceUrl(cleanBrief)) {
      setCreateError(
        "Tautan brief/referensi hanya menerima tautan HTTPS dari Google Drive, Google Docs, atau Canva.",
      );
      return;
    }

    setCreating(true);
    try {
      const res = await fetch("/api/requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetWorkspaceId,
          sourceWorkspaceId: sourceWorkspaceId || null,
          category,
          priority,
          title: cleanTitle,
          description: cleanDesc,
          dueDate: cleanDue || null,
          briefUrl: cleanBrief || null,
        }),
      });

      const payload = (await res.json().catch(() => ({}))) as { id?: string; error?: string };
      if (!res.ok) {
        setCreateError(payload.error || "Request lintas divisi gagal dikirim.");
        return;
      }

      setTitle("");
      setDescription("");
      setDueDate("");
      setBriefUrl("");
      setCategory("DESAIN");
      setPriority("NORMAL");
      setComposerOpen(false);
      setStatusFilter("");
      setTargetFilter("");

      const nextScope: RequestScope = activeTab === "all" && data.is_executive ? "all" : "mine";
      setActiveTab(nextScope);
      setGlobalNotice({
        kind: "success",
        text: selectedTargetUnit
          ? `Request berhasil dikirim ke ${selectedTargetUnit.name} dan menunggu approval pimpinan unit tujuan.`
          : "Request lintas divisi berhasil dikirim.",
      });
      await fetchRequests(nextScope, "", "", { silentError: true });
    } catch {
      setCreateError("Koneksi gagal saat mengirim request baru.");
    } finally {
      setCreating(false);
    }
  }

  async function runTransition(
    req: ServiceRequestItem,
    action: RequestAction,
    options?: { note?: string; deliverableUrl?: string },
  ) {
    if (busyIds.has(req.id)) return;
    setCardNotice((prev) => {
      const next = { ...prev };
      delete next[req.id];
      return next;
    });

    const cleanNote = (options?.note ?? "").trim();
    const cleanDeliverable = (options?.deliverableUrl ?? "").trim();

    if (action === "REJECT" && !cleanNote) {
      setCardNotice((prev) => ({
        ...prev,
        [req.id]: { kind: "error", text: "Isi alasan penolakan terlebih dahulu sebelum menolak request." },
      }));
      return;
    }
    if (action === "COMMENT" && !cleanNote) {
      setCardNotice((prev) => ({
        ...prev,
        [req.id]: { kind: "error", text: "Isi catatan diskusi tidak boleh kosong." },
      }));
      return;
    }
    if (cleanDeliverable && !isValidReferenceUrl(cleanDeliverable)) {
      setCardNotice((prev) => ({
        ...prev,
        [req.id]: {
          kind: "error",
          text: "Tautan hasil kerja harus menggunakan HTTPS Google Drive, Google Docs, atau Canva.",
        },
      }));
      return;
    }

    setBusyIds((prev) => {
      const next = new Set(prev);
      next.add(req.id);
      return next;
    });

    let succeeded = false;
    try {
      const res = await fetch(`/api/requests/${req.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action,
          note: cleanNote || null,
          deliverableUrl: cleanDeliverable || null,
        }),
      });
      const payload = (await res.json().catch(() => ({}))) as { status?: string; error?: string };
      if (!res.ok) {
        setCardNotice((prev) => ({
          ...prev,
          [req.id]: { kind: "error", text: payload.error || "Aksi request gagal diproses." },
        }));
        return;
      }

      succeeded = true;
      const successMessage: Record<RequestAction, string> = {
        APPROVE: "Request disetujui dan siap dikerjakan unit tujuan.",
        REJECT: "Request ditolak dengan alasan tercatat.",
        START: "Status berubah menjadi Sedang Dikerjakan.",
        COMPLETE: "Request ditandai Selesai dan diserahkan ke pemohon.",
        CANCEL: "Request berhasil dibatalkan.",
        COMMENT: "Catatan diskusi berhasil ditambahkan.",
      };

      updateDraft(req.id, {
        note: action === "COMMENT" ? getDraft(req.id).note : "",
        deliverableUrl: action === "COMPLETE" ? "" : getDraft(req.id).deliverableUrl,
        comment: action === "COMMENT" ? "" : getDraft(req.id).comment,
        confirmCancel: false,
        showCompleteForm: false,
      });

      setCardNotice((prev) => ({
        ...prev,
        [req.id]: { kind: "success", text: successMessage[action] },
      }));
    } catch {
      setCardNotice((prev) => ({
        ...prev,
        [req.id]: { kind: "error", text: "Koneksi gagal saat memperbarui status request." },
      }));
    } finally {
      setBusyIds((prev) => {
        const next = new Set(prev);
        next.delete(req.id);
        return next;
      });
    }

    if (succeeded) {
      await fetchRequests(activeTab, statusFilter, targetFilter, { silentError: true });
    }
  }

  const hasFilters = Boolean(statusFilter || targetFilter);
  const canCreate = data.units.length > 0;

  return (
    <div className="requests-shell">
      {/* Ringkasan Cepat */}
      <section aria-label="Ringkasan antrean request lintas divisi" className="req-summary-grid">
        <button
          type="button"
          className="req-metric-card"
          data-tone="mine"
          data-active={activeTab === "mine" ? "true" : "false"}
          onClick={() => handleTabChange("mine")}
        >
          <div className="req-metric-top">
            <span className="req-metric-label">Request Aktif Saya</span>
            <span className="req-metric-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.85} strokeLinecap="round" strokeLinejoin="round">
                <path d="M22 2 11 13" />
                <path d="m22 2-7 20-4-9-9-4 20-7Z" />
              </svg>
            </span>
          </div>
          <strong className="req-metric-value">{data.counts.mine_active}</strong>
          <span className="req-metric-hint">
            {data.counts.mine > 0
              ? `Dari total ${data.counts.mine} pengajuan saya`
              : "Belum ada pengajuan aktif"}
          </span>
        </button>

        <button
          type="button"
          className="req-metric-card"
          data-tone="inbox"
          data-urgent={data.counts.inbox_pending > 0 ? "true" : "false"}
          data-active={activeTab === "inbox" ? "true" : "false"}
          onClick={() => handleTabChange("inbox")}
        >
          <div className="req-metric-top">
            <span className="req-metric-label">Menunggu Approval Unit Saya</span>
            <span className="req-metric-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.85} strokeLinecap="round" strokeLinejoin="round">
                <circle cx="12" cy="12" r="9" />
                <path d="M12 7v5l3 2" />
              </svg>
            </span>
          </div>
          <strong className="req-metric-value">{data.counts.inbox_pending}</strong>
          <span className="req-metric-hint">
            {data.counts.inbox > 0
              ? `${data.counts.inbox} total request masuk ke unit saya`
              : "Antrean unit saya bersih"}
          </span>
        </button>

        {data.is_executive && (
          <button
            type="button"
            className="req-metric-card"
            data-tone="exec"
            data-active={activeTab === "all" ? "true" : "false"}
            onClick={() => handleTabChange("all")}
          >
            <div className="req-metric-top">
              <span className="req-metric-label">Total Pantauan Organisasi</span>
              <span className="req-metric-icon" aria-hidden="true">
                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.85} strokeLinecap="round" strokeLinejoin="round">
                  <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z" />
                  <circle cx="12" cy="12" r="3" />
                </svg>
              </span>
            </div>
            <strong className="req-metric-value">{data.counts.all_org}</strong>
            <span className="req-metric-hint">Pantauan PO &amp; BPH seluruh divisi</span>
          </button>
        )}
      </section>

      {/* Tab Ruang Kerja + Tombol Utama */}
      <section className="req-workspace-bar" aria-label="Navigasi dan filter request">
        <div className="req-tabs-row">
          <div className="req-tablist" role="tablist" aria-label="Ruang kerja request lintas divisi">
            <button
              type="button"
              role="tab"
              id="req-tab-mine"
              aria-selected={activeTab === "mine"}
              className="req-tab"
              onClick={() => handleTabChange("mine")}
            >
              <span>Request Saya</span>
              <span className="req-tab-count">{data.counts.mine}</span>
            </button>

            <button
              type="button"
              role="tab"
              id="req-tab-inbox"
              aria-selected={activeTab === "inbox"}
              className="req-tab"
              onClick={() => handleTabChange("inbox")}
            >
              <span>Masuk ke Unit Saya</span>
              {data.counts.inbox_pending > 0 ? (
                <span className="req-tab-badge-pending" title="Menunggu approval">
                  {data.counts.inbox_pending}
                </span>
              ) : (
                <span className="req-tab-count">{data.counts.inbox}</span>
              )}
            </button>

            {data.is_executive && (
              <button
                type="button"
                role="tab"
                id="req-tab-all"
                aria-selected={activeTab === "all"}
                className="req-tab"
                onClick={() => handleTabChange("all")}
              >
                <span>Pantauan Semua Divisi</span>
                <span className="req-tab-count">{data.counts.all_org}</span>
              </button>
            )}
          </div>

          <div className="req-primary-cta-wrap">
            <button
              type="button"
              className="primary req-create-btn"
              aria-expanded={composerOpen}
              disabled={!canCreate}
              onClick={() => {
                setCreateError(null);
                setComposerOpen((open) => !open);
              }}
            >
              {composerOpen ? "Tutup Form" : "+ Buat Request Baru"}
            </button>
          </div>
        </div>

        {activeTab === "all" && data.is_executive && (
          <aside className="req-exec-banner" aria-label="Kebijakan wewenang approval eksekutif">
            <span className="req-exec-dot" aria-hidden="true" />
            <p>
              <strong>Mode Pantauan Eksekutif (PO &amp; BPH):</strong> Anda dapat memantau seluruh request antar-divisi
              dan memberi catatan diskusi. Wewenang <strong>Setujui / Tolak</strong> tetap mutlak milik pimpinan divisi
              atau sub-divisi tujuan terkait.
            </p>
          </aside>
        )}

        <div className="req-filter-bar">
          <div className="req-filter-fields">
            <div className="req-filter-item">
              <label htmlFor="req-filter-status" className="req-filter-label">
                Status
              </label>
              <select
                id="req-filter-status"
                value={statusFilter}
                onChange={(e) => handleStatusFilterChange(e.target.value)}
              >
                <option value="">Semua Status</option>
                {requestStatuses.map((status) => (
                  <option key={status} value={status}>
                    {requestStatusLabels[status]}
                  </option>
                ))}
              </select>
            </div>

            <div className="req-filter-item">
              <label htmlFor="req-filter-target" className="req-filter-label">
                Divisi / Sub-Divisi Tujuan
              </label>
              <select
                id="req-filter-target"
                value={targetFilter}
                onChange={(e) => handleTargetFilterChange(e.target.value)}
              >
                <option value="">Semua Unit Tujuan</option>
                {groupedUnits.divisions.length > 0 && (
                  <optgroup label="Divisi">
                    {groupedUnits.divisions.map((unit) => (
                      <option key={unit.id} value={unit.id}>
                        {formatUnitOptionLabel(unit)}
                      </option>
                    ))}
                  </optgroup>
                )}
                {groupedUnits.subDivisions.length > 0 && (
                  <optgroup label="Sub-Divisi">
                    {groupedUnits.subDivisions.map((unit) => (
                      <option key={unit.id} value={unit.id}>
                        {formatUnitOptionLabel(unit)}
                      </option>
                    ))}
                  </optgroup>
                )}
                {groupedUnits.executives.length > 0 && (
                  <optgroup label="Pusat Eksekutif">
                    {groupedUnits.executives.map((unit) => (
                      <option key={unit.id} value={unit.id}>
                        {formatUnitOptionLabel(unit)}
                      </option>
                    ))}
                  </optgroup>
                )}
              </select>
            </div>
          </div>

          <div className="req-filter-actions">
            {hasFilters && (
              <button type="button" className="secondary req-btn-sm" onClick={handleResetFilters}>
                Reset Filter
              </button>
            )}
            <button
              type="button"
              className="secondary req-btn-sm"
              disabled={loading}
              onClick={() => void fetchRequests(activeTab, statusFilter, targetFilter)}
            >
              {loading ? "Memuat..." : "Muat Ulang"}
            </button>
          </div>
        </div>
      </section>

      {globalNotice && (
        <p
          className={`notice ${globalNotice.kind === "error" ? "notice-error" : "notice-success"}`}
          role={globalNotice.kind === "error" ? "alert" : "status"}
        >
          {globalNotice.text}
        </p>
      )}

      {/* Panel Form Pembuatan Request Baru */}
      {composerOpen && canCreate && (
        <section className="req-composer" aria-labelledby="req-composer-heading">
          <div className="req-composer-head">
            <div>
              <h2 id="req-composer-heading">Buat Request Lintas Divisi</h2>
              <p className="field-hint">
                Lengkapi brief dengan jelas agar divisi tujuan dapat langsung meninjau dan memproses tanpa bolak-balik.
              </p>
            </div>
            <button
              type="button"
              className="secondary req-btn-sm"
              onClick={() => setComposerOpen(false)}
            >
              Tutup
            </button>
          </div>

          <form onSubmit={handleCreateSubmit} className="req-form">
            {createError && (
              <p role="alert" className="notice notice-error">
                {createError}
              </p>
            )}

            <div className="req-form-grid-2">
              <div className="field">
                <label htmlFor="req-target-unit">Divisi / Sub-Divisi Tujuan</label>
                <select
                  id="req-target-unit"
                  value={targetWorkspaceId}
                  onChange={(e) => setTargetWorkspaceId(e.target.value)}
                  required
                >
                  <option value="" disabled>
                    Pilih unit tujuan...
                  </option>
                  {groupedUnits.divisions.length > 0 && (
                    <optgroup label="Divisi">
                      {groupedUnits.divisions.map((unit) => (
                        <option key={unit.id} value={unit.id}>
                          {formatUnitOptionLabel(unit)}
                        </option>
                      ))}
                    </optgroup>
                  )}
                  {groupedUnits.subDivisions.length > 0 && (
                    <optgroup label="Sub-Divisi">
                      {groupedUnits.subDivisions.map((unit) => (
                        <option key={unit.id} value={unit.id}>
                          {formatUnitOptionLabel(unit)}
                        </option>
                      ))}
                    </optgroup>
                  )}
                  {groupedUnits.executives.length > 0 && (
                    <optgroup label="Pusat Eksekutif">
                      {groupedUnits.executives.map((unit) => (
                        <option key={unit.id} value={unit.id}>
                          {formatUnitOptionLabel(unit)}
                        </option>
                      ))}
                    </optgroup>
                  )}
                </select>
                {selectedTargetUnit && (
                  <small className="field-hint">
                    Approval akan diproses pimpinan unit: <strong>{selectedTargetUnit.name}</strong>
                    {selectedTargetUnit.parent_name ? ` (Induk: ${selectedTargetUnit.parent_name})` : ""}.
                  </small>
                )}
              </div>

              <div className="field">
                <label htmlFor="req-source-unit">Unit Asal (opsional)</label>
                <select
                  id="req-source-unit"
                  value={sourceWorkspaceId}
                  onChange={(e) => setSourceWorkspaceId(e.target.value)}
                >
                  <option value="">Otomatis dari keanggotaan utama saya</option>
                  {data.my_workspaces.map((ws) => (
                    <option key={ws.id} value={ws.id}>
                      {ws.name} ({unitTypeLabel(ws.unit_type)} · {positionLabels[ws.position]})
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="req-form-grid-3">
              <div className="field">
                <label htmlFor="req-category">Kategori</label>
                <select
                  id="req-category"
                  value={category}
                  onChange={(e) => setCategory(e.target.value as RequestCategory)}
                  required
                >
                  {requestCategories.map((cat) => (
                    <option key={cat} value={cat}>
                      {requestCategoryLabels[cat]}
                    </option>
                  ))}
                </select>
              </div>

              <div className="field">
                <label htmlFor="req-priority">Prioritas</label>
                <select
                  id="req-priority"
                  value={priority}
                  onChange={(e) => setPriority(e.target.value as RequestPriority)}
                  required
                >
                  {requestPriorities.map((prio) => (
                    <option key={prio} value={prio}>
                      {requestPriorityLabels[prio]}
                    </option>
                  ))}
                </select>
              </div>

              <div className="field">
                <label htmlFor="req-due-date">Tenggat Waktu (opsional)</label>
                <input
                  id="req-due-date"
                  type="date"
                  value={dueDate}
                  onChange={(e) => setDueDate(e.target.value)}
                />
              </div>
            </div>

            <div className="field">
              <label htmlFor="req-title">Judul Request</label>
              <input
                id="req-title"
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
                minLength={3}
                maxLength={140}
                placeholder="Pembuatan Poster & Logo Safari Faculty"
              />
            </div>

            <div className="field">
              <label htmlFor="req-description">Deskripsi &amp; Spesifikasi</label>
              <textarea
                id="req-description"
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                required
                minLength={5}
                maxLength={3000}
                rows={4}
                placeholder="Tuliskan detail ukuran, format berkas, pesan utama, PIC kontak, atau kebutuhan lapangan..."
              />
            </div>

            <div className="field">
              <label htmlFor="req-brief-url">Tautan Brief / Referensi (opsional)</label>
              <input
                id="req-brief-url"
                type="url"
                value={briefUrl}
                onChange={(e) => setBriefUrl(e.target.value)}
                maxLength={500}
                placeholder="https://drive.google.com/... atau https://www.canva.com/..."
              />
              <small className="field-hint">
                Hanya menerima tautan HTTPS dari Google Drive, Google Docs, atau Canva agar dokumen tetap terpusat.
              </small>
            </div>

            <div className="req-form-actions">
              <button type="submit" className="primary" disabled={creating}>
                {creating ? "Mengirim Request..." : "Kirim Request"}
              </button>
              <button
                type="button"
                className="secondary"
                disabled={creating}
                onClick={() => setComposerOpen(false)}
              >
                Batal
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Daftar Kartu Request / Skeleton / Empty State */}
      <section aria-label="Daftar request lintas divisi" className="req-list-section">
        {loading ? (
          <div className="req-skeleton-list" aria-busy="true" aria-label="Memuat daftar request">
            {[0, 1, 2].map((idx) => (
              <div key={idx} className="req-skeleton-card">
                <div className="req-skeleton-row">
                  <span className="skeleton-bar req-sk-pill" />
                  <span className="skeleton-bar req-sk-pill-sm" />
                </div>
                <span className="skeleton-bar skeleton-bar-lg" />
                <span className="skeleton-bar skeleton-bar-sm" />
              </div>
            ))}
          </div>
        ) : visibleRequests.length === 0 ? (
          <div className="req-empty-state">
            <div className="req-empty-icon" aria-hidden="true">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.65} strokeLinecap="round" strokeLinejoin="round">
                <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z" />
                <path d="M14 2v6h6" />
                <path d="M9 15h6" />
                <path d="M9 11h3" />
              </svg>
            </div>
            <div className="req-empty-copy">
              <h2>
                {!canCreate
                  ? "Belum tergabung di workspace organisasi"
                  : hasFilters
                    ? "Tidak ada request yang cocok dengan filter"
                    : activeTab === "inbox"
                      ? "Belum ada request masuk ke unit Anda"
                      : activeTab === "all"
                        ? "Belum ada request lintas divisi di organisasi"
                        : "Belum ada request yang Anda ajukan"}
              </h2>
              <p className="field-hint">
                {!canCreate
                  ? "Minta PO, BPH, Kadiv, atau Wakadiv menambahkan akun ITS Anda ke workspace organisasi terlebih dahulu."
                  : hasFilters
                    ? "Ubah filter status atau unit tujuan untuk melihat antrean request lainnya."
                    : activeTab === "inbox"
                      ? "Request dari divisi lain yang ditujukan ke unit Anda akan muncul di sini untuk ditinjau."
                      : "Ajukan kebutuhan desain, publikasi, surat, logistik, atau dukungan teknis ke unit terkait."}
              </p>
            </div>
            <div className="req-empty-actions">
              {hasFilters ? (
                <button type="button" className="secondary" onClick={handleResetFilters}>
                  Reset Filter
                </button>
              ) : (
                canCreate && (
                  <button
                    type="button"
                    className="primary"
                    onClick={() => {
                      setCreateError(null);
                      setComposerOpen(true);
                    }}
                  >
                    + Buat Request Baru
                  </button>
                )
              )}
            </div>
          </div>
        ) : (
          <ol className="req-list">
            {visibleRequests.map((req) => {
              const draft = getDraft(req.id);
              const isBusy = busyIds.has(req.id);
              const feedback = cardNotice[req.id];
              const overdue = isDueOverdue(req.due_date, req.status);
              const safeBriefUrl =
                req.brief_url && isValidReferenceUrl(req.brief_url) ? req.brief_url : null;
              const safeDeliverableUrl =
                req.deliverable_url && isValidReferenceUrl(req.deliverable_url)
                  ? req.deliverable_url
                  : null;
              const hasActionControls = req.can_approve || req.can_work || req.can_cancel;

              return (
                <li key={req.id} className="req-list-item">
                  <article className="req-card" data-status={req.status}>
                    {/* Meta Header */}
                    <div className="req-card-meta">
                      <span className="req-status-pill" data-status={req.status}>
                        {requestStatusLabels[req.status]}
                      </span>
                      <span className="req-priority-pill" data-priority={req.priority}>
                        Prioritas: {requestPriorityLabels[req.priority]}
                      </span>
                      <span className="req-cat-pill">{requestCategoryLabels[req.category]}</span>
                      {req.due_date && (
                        <span className="req-due-pill" data-overdue={overdue ? "true" : "false"}>
                          {overdue ? "Lewat tenggat · " : "Tenggat: "}
                          {formatDueDate(req.due_date)}
                        </span>
                      )}
                    </div>

                    {/* Alur Unit Asal -> Unit Tujuan */}
                    <div className="req-flow-bar">
                      <span className="req-flow-unit">{req.source_name ?? "Panitia"}</span>
                      <span className="req-flow-arrow" aria-hidden="true">→</span>
                      <span className="req-flow-target">
                        <strong>{req.target_name}</strong>
                        {req.target_unit_type && (
                          <span className="req-flow-type">{unitTypeLabel(req.target_unit_type)}</span>
                        )}
                      </span>
                    </div>

                    {/* Judul & Deskripsi */}
                    <div className="req-card-body">
                      <h3 className="req-card-title">{req.title}</h3>
                      <p className="req-card-desc">{req.description}</p>
                    </div>

                    {/* Info Pemohon & Keputusan */}
                    <div className="req-provenance">
                      <span>
                        Pemohon: <strong>{req.requester_name}</strong>{" "}
                        <code className="req-username">@{req.requester_username}</code>
                      </span>
                      <span>Diajukan {formatTimestamp(req.created_at)}</span>
                    </div>

                    {req.decided_by_name && (
                      <div className="req-decision-box" data-status={req.status}>
                        <p className="req-decision-head">
                          {req.status === "REJECTED" ? "Ditolak" : "Disetujui"} oleh{" "}
                          <strong>{req.decided_by_name}</strong>
                          {req.decided_at ? ` · ${formatTimestamp(req.decided_at)}` : ""}
                        </p>
                        {req.decision_note && <p className="req-decision-note">“{req.decision_note}”</p>}
                      </div>
                    )}

                    {/* Tautan Eksternal Aman (Brief & Hasil Kerja) */}
                    {(safeBriefUrl || safeDeliverableUrl) && (
                      <div className="req-links-row">
                        {safeBriefUrl && (
                          <a
                            href={safeBriefUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="req-ext-link"
                          >
                            Brief / Referensi ↗
                          </a>
                        )}
                        {safeDeliverableUrl && (
                          <a
                            href={safeDeliverableUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="req-ext-link req-ext-link-deliverable"
                          >
                            ✓ Hasil Kerja / Deliverable ↗
                          </a>
                        )}
                      </div>
                    )}

                    {feedback && (
                      <p
                        className={`notice ${feedback.kind === "error" ? "notice-error" : "notice-success"}`}
                        role={feedback.kind === "error" ? "alert" : "status"}
                      >
                        {feedback.text}
                      </p>
                    )}

                    {/* Panel Aksi Berbasis Izin DB */}
                    {hasActionControls && (
                      <div className="req-actions-panel">
                        {req.can_approve && (
                          <div className="req-action-block">
                            <label htmlFor={`req-approve-note-${req.id}`} className="req-action-label">
                              Keputusan Pimpinan Unit Tujuan
                            </label>
                            <input
                              id={`req-approve-note-${req.id}`}
                              type="text"
                              value={draft.note}
                              onChange={(e) => updateDraft(req.id, { note: e.target.value })}
                              maxLength={1000}
                              disabled={isBusy}
                              placeholder="Catatan persetujuan (opsional) atau alasan penolakan (wajib untuk Tolak)..."
                            />
                            <div className="req-action-buttons">
                              <button
                                type="button"
                                className="primary req-btn-approve"
                                disabled={isBusy}
                                onClick={() => void runTransition(req, "APPROVE", { note: draft.note })}
                              >
                                {isBusy ? "Memproses..." : "Setujui"}
                              </button>
                              <button
                                type="button"
                                className="secondary req-btn-reject"
                                disabled={isBusy}
                                onClick={() => void runTransition(req, "REJECT", { note: draft.note })}
                              >
                                Tolak
                              </button>
                            </div>
                          </div>
                        )}

                        {req.can_work && req.status === "APPROVED" && (
                          <div className="req-action-block">
                            <span className="req-action-label">Eksekusi Divisi Tujuan</span>
                            <div className="req-action-buttons">
                              <button
                                type="button"
                                className="primary"
                                disabled={isBusy}
                                onClick={() => void runTransition(req, "START")}
                              >
                                {isBusy ? "Memproses..." : "Mulai Kerjakan"}
                              </button>
                              <button
                                type="button"
                                className="secondary"
                                disabled={isBusy}
                                aria-expanded={draft.showCompleteForm}
                                onClick={() =>
                                  updateDraft(req.id, { showCompleteForm: !draft.showCompleteForm })
                                }
                              >
                                {draft.showCompleteForm ? "Tutup Form Selesai" : "Tandai Selesai"}
                              </button>
                            </div>

                            {draft.showCompleteForm && (
                              <div className="req-complete-drawer">
                                <div className="field">
                                  <label htmlFor={`req-deliv-${req.id}`}>
                                    Tautan Hasil Kerja (opsional, Google Drive / Docs / Canva)
                                  </label>
                                  <input
                                    id={`req-deliv-${req.id}`}
                                    type="url"
                                    value={draft.deliverableUrl}
                                    onChange={(e) =>
                                      updateDraft(req.id, { deliverableUrl: e.target.value })
                                    }
                                    maxLength={500}
                                    disabled={isBusy}
                                    placeholder="https://www.canva.com/design/... atau https://drive.google.com/..."
                                  />
                                </div>
                                <div className="field">
                                  <label htmlFor={`req-done-note-${req.id}`}>
                                    Catatan Penyerahan (opsional)
                                  </label>
                                  <input
                                    id={`req-done-note-${req.id}`}
                                    type="text"
                                    value={draft.note}
                                    onChange={(e) => updateDraft(req.id, { note: e.target.value })}
                                    maxLength={1000}
                                    disabled={isBusy}
                                    placeholder="Mis. File final PNG & PDF siap cetak sudah diunggah."
                                  />
                                </div>
                                <div className="req-action-buttons">
                                  <button
                                    type="button"
                                    className="primary req-btn-approve"
                                    disabled={isBusy}
                                    onClick={() =>
                                      void runTransition(req, "COMPLETE", {
                                        note: draft.note,
                                        deliverableUrl: draft.deliverableUrl,
                                      })
                                    }
                                  >
                                    {isBusy ? "Menyimpan..." : "Konfirmasi Selesai"}
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                        )}

                        {req.can_work && req.status === "IN_PROGRESS" && (
                          <div className="req-action-block">
                            <span className="req-action-label">Penyerahan Hasil Kerja</span>
                            <div className="req-complete-drawer">
                              <div className="field">
                                <label htmlFor={`req-deliv-prog-${req.id}`}>
                                  Tautan Hasil Kerja (opsional, Google Drive / Docs / Canva)
                                </label>
                                <input
                                  id={`req-deliv-prog-${req.id}`}
                                  type="url"
                                  value={draft.deliverableUrl}
                                  onChange={(e) =>
                                    updateDraft(req.id, { deliverableUrl: e.target.value })
                                  }
                                  maxLength={500}
                                  disabled={isBusy}
                                  placeholder="https://www.canva.com/design/... atau https://drive.google.com/..."
                                />
                              </div>
                              <div className="field">
                                <label htmlFor={`req-done-prog-note-${req.id}`}>
                                  Catatan Penyerahan (opsional)
                                </label>
                                <input
                                  id={`req-done-prog-note-${req.id}`}
                                  type="text"
                                  value={draft.note}
                                  onChange={(e) => updateDraft(req.id, { note: e.target.value })}
                                  maxLength={1000}
                                  disabled={isBusy}
                                  placeholder="Mis. Revisi terakhir selesai, siap dipublikasikan."
                                />
                              </div>
                              <div className="req-action-buttons">
                                <button
                                  type="button"
                                  className="primary req-btn-approve"
                                  disabled={isBusy}
                                  onClick={() =>
                                    void runTransition(req, "COMPLETE", {
                                      note: draft.note,
                                      deliverableUrl: draft.deliverableUrl,
                                    })
                                  }
                                >
                                  {isBusy ? "Menyimpan..." : "Tandai Selesai"}
                                </button>
                              </div>
                            </div>
                          </div>
                        )}

                        {req.can_cancel && (
                          <div className="req-cancel-row">
                            {!draft.confirmCancel ? (
                              <button
                                type="button"
                                className="secondary req-btn-reject req-btn-sm"
                                disabled={isBusy}
                                onClick={() => updateDraft(req.id, { confirmCancel: true })}
                              >
                                Batalkan
                              </button>
                            ) : (
                              <div className="req-cancel-confirm" role="group" aria-label="Konfirmasi pembatalan request">
                                <span>Yakin batalkan request ini?</span>
                                <button
                                  type="button"
                                  className="secondary req-btn-reject req-btn-sm"
                                  disabled={isBusy}
                                  onClick={() => void runTransition(req, "CANCEL")}
                                >
                                  {isBusy ? "Membatalkan..." : "Ya, Batalkan"}
                                </button>
                                <button
                                  type="button"
                                  className="secondary req-btn-sm"
                                  disabled={isBusy}
                                  onClick={() => updateDraft(req.id, { confirmCancel: false })}
                                >
                                  Tidak
                                </button>
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Jejak Audit & Diskusi */}
                    <details className="req-audit">
                      <summary>Jejak Audit &amp; Diskusi ({req.events.length})</summary>
                      <div className="req-audit-body">
                        {req.events.length > 0 ? (
                          <ol className="req-timeline">
                            {req.events.map((ev) => (
                              <li key={ev.id} className="req-timeline-item" data-event={ev.event_type}>
                                <div className="req-timeline-head">
                                  <strong>{requestEventLabels[ev.event_type]}</strong>
                                  <span>
                                    {ev.actor_name} · {formatTimestamp(ev.created_at)}
                                  </span>
                                </div>
                                {ev.note && <p className="req-timeline-note">{ev.note}</p>}
                              </li>
                            ))}
                          </ol>
                        ) : (
                          <p className="field-hint">Belum ada riwayat aktivitas.</p>
                        )}

                        {req.can_comment && (
                          <form
                            className="req-comment-form"
                            onSubmit={(e) => {
                              e.preventDefault();
                              void runTransition(req, "COMMENT", { note: draft.comment });
                            }}
                          >
                            <label htmlFor={`req-comment-${req.id}`} className="sr-only">
                              Tambah komentar diskusi
                            </label>
                            <input
                              id={`req-comment-${req.id}`}
                              type="text"
                              value={draft.comment}
                              onChange={(e) => updateDraft(req.id, { comment: e.target.value })}
                              maxLength={1000}
                              disabled={isBusy}
                              placeholder="Tulis catatan koordinasi atau pertanyaan tindak lanjut..."
                            />
                            <button
                              type="submit"
                              className="secondary req-btn-sm"
                              disabled={isBusy || !draft.comment.trim()}
                            >
                              Kirim Catatan
                            </button>
                          </form>
                        )}
                      </div>
                    </details>
                  </article>
                </li>
              );
            })}
          </ol>
        )}
      </section>
    </div>
  );
}
