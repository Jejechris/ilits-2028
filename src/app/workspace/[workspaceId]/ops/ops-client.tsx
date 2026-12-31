"use client";

import { useEffect, useMemo, useState } from "react";
import { IndonesiaFordaMap } from "@/components/indonesia-forda-map";
import { buildHandoffFilename, buildHandoffMarkdown } from "@/modules/ops/handoff-export";
import { INDONESIA_ZONES, resolveIndonesiaZone } from "@/modules/ops/indonesia-regions";
import {
  computeOpsMetrics,
  deliverableStatusLabels,
  deliverableStatusOrder,
  fordaPermitLabels,
  fordaPermitOrder,
  getNextDeliverableStatus,
  getNextPermitStage,
  isValidGoogleDriveUrl,
  isValidProofUrl,
  permitStageLabels,
  permitStageOrder,
  subsidyLabels,
  subsidyOrder,
  type DeliverableStatus,
  type FordaPermitStatus,
  type FordaRegion,
  type HandoffSnapshot,
  type OpsEntity,
  type OpsOverview,
  type PermitItem,
  type PermitStage,
  type SponsorDeliverable,
  type SubsidyStatus,
} from "@/modules/ops/types";

import { AssistanceStakeholdersPanel, VenueAllocationsPanel } from "./venues-assistance-panels";

export type OpsTab = "forda" | "perizinan" | "ruangan" | "asistensi" | "sponsor" | "estafet";

function formatRupiah(raw: string): string {
  const num = Number(raw);
  if (!Number.isFinite(num)) return "Rp0";
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 0,
  }).format(num);
}

function downloadBlob(content: string, filename: string, mimeType: string) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export function OpsClient({
  workspaceId,
  initialOverview,
  initialHandoff,
  initialTab,
  canWrite,
  canDelete,
  canExport,
}: {
  workspaceId: string;
  initialOverview: OpsOverview;
  initialHandoff: HandoffSnapshot | null;
  initialTab: OpsTab;
  canWrite: boolean;
  canDelete: boolean;
  canExport: boolean;
}) {
  const [tab, setTab] = useState<OpsTab>(initialTab);
  const [overview, setOverview] = useState<OpsOverview>(initialOverview);
  const [handoff, setHandoff] = useState<HandoffSnapshot | null>(initialHandoff);
  const [handoffLoading, setHandoffLoading] = useState(false);
  const [handoffError, setHandoffError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: "success" | "error"; text: string } | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  // Filter state
  const [selectedMapRegionId, setSelectedMapRegionId] = useState<string | null>(null);
  const [permitFilter, setPermitFilter] = useState<PermitStage | "ALL">("ALL");
  const [sponsorFilter, setSponsorFilter] = useState<DeliverableStatus | "ALL">("ALL");

  // Form state: Forda
  const [fordaFormOpen, setFordaFormOpen] = useState(false);
  const [fordaId, setFordaId] = useState<string | null>(null);
  const [regionName, setRegionName] = useState("");
  const [provinceCode, setProvinceCode] = useState("");
  const [coordinator, setCoordinator] = useState("");
  const [schoolPermit, setSchoolPermit] = useState<FordaPermitStatus>("NOT_STARTED");
  const [targetParticipants, setTargetParticipants] = useState("100");
  const [confirmedParticipants, setConfirmedParticipants] = useState("0");
  const [subsidyStatus, setSubsidyStatus] = useState<SubsidyStatus>("NONE");
  const [fordaDriveUrl, setFordaDriveUrl] = useState("");
  const [fordaNote, setFordaNote] = useState("");

  // Form state: Perizinan 39 HMD & Gedung
  const [permitFormOpen, setPermitFormOpen] = useState(false);
  const [permitId, setPermitId] = useState<string | null>(null);
  const [permitSubEventId, setPermitSubEventId] = useState("");
  const [unitName, setUnitName] = useState("");
  const [permitTitle, setPermitTitle] = useState("");
  const [permitPic, setPermitPic] = useState("");
  const [permitStage, setPermitStage] = useState<PermitStage>("DRAFT");
  const [permitTargetDate, setPermitTargetDate] = useState("");
  const [permitDocUrl, setPermitDocUrl] = useState("");
  const [permitNote, setPermitNote] = useState("");

  // Form state: Deliverables Sponsor
  const [sponsorFormOpen, setSponsorFormOpen] = useState(false);
  const [sponsorId, setSponsorId] = useState<string | null>(null);
  const [sponsorName, setSponsorName] = useState("");
  const [tierLabel, setTierLabel] = useState("");
  const [obligation, setObligation] = useState("");
  const [sponsorPic, setSponsorPic] = useState("");
  const [dueDate, setDueDate] = useState("");
  const [sponsorStatus, setSponsorStatus] = useState<DeliverableStatus>("BELUM");
  const [proofUrl, setProofUrl] = useState("");
  const [sponsorNote, setSponsorNote] = useState("");
  const [sponsorTxId, setSponsorTxId] = useState("");

  const metrics = useMemo(() => computeOpsMetrics(overview), [overview]);

  const permitCountsByStage = useMemo(() => {
    const counts: Record<PermitStage, number> = {
      DRAFT: 0,
      PARAF_PO: 0,
      DIRMAWA: 0,
      DEKANAT: 0,
      TERBIT: 0,
    };
    for (const item of overview.permits) {
      counts[item.stage] = (counts[item.stage] ?? 0) + 1;
    }
    return counts;
  }, [overview.permits]);

  const sponsorCountsByStatus = useMemo(() => {
    const counts: Record<DeliverableStatus, number> = {
      BELUM: 0,
      PROSES: 0,
      SELESAI: 0,
    };
    for (const item of overview.sponsors) {
      counts[item.status] = (counts[item.status] ?? 0) + 1;
    }
    return counts;
  }, [overview.sponsors]);

  const selectedMapRegion = useMemo(
    () => (selectedMapRegionId ? overview.forda.find((item) => item.id === selectedMapRegionId) ?? null : null),
    [overview.forda, selectedMapRegionId],
  );

  const selectedMapZone = useMemo(
    () => (selectedMapRegion ? resolveIndonesiaZone(selectedMapRegion.province_code, selectedMapRegion.region_name) : null),
    [selectedMapRegion],
  );

  const visibleForda = useMemo(() => {
    if (!selectedMapRegion) return overview.forda;
    if (!selectedMapZone) return [selectedMapRegion];
    const inZone = overview.forda.filter((item) => {
      const z = resolveIndonesiaZone(item.province_code, item.region_name);
      return z?.code === selectedMapZone.code;
    });
    return inZone.sort((a, b) => {
      if (a.id === selectedMapRegion.id) return -1;
      if (b.id === selectedMapRegion.id) return 1;
      return 0;
    });
  }, [overview.forda, selectedMapRegion, selectedMapZone]);

  const autoDetectedZone = useMemo(
    () => (!provinceCode && regionName.trim() ? resolveIndonesiaZone(null, regionName) : null),
    [provinceCode, regionName],
  );

  const filteredPermits = useMemo(
    () => (permitFilter === "ALL" ? overview.permits : overview.permits.filter((item) => item.stage === permitFilter)),
    [overview.permits, permitFilter],
  );

  const filteredSponsors = useMemo(
    () => (sponsorFilter === "ALL" ? overview.sponsors : overview.sponsors.filter((item) => item.status === sponsorFilter)),
    [overview.sponsors, sponsorFilter],
  );

  const handoffMarkdown = useMemo(() => (handoff ? buildHandoffMarkdown(handoff) : ""), [handoff]);

  useEffect(() => {
    if (tab !== "estafet" || !canExport || handoff || handoffError) return;
    const controller = new AbortController();
    setHandoffLoading(true);
    fetch(`/api/workspaces/${workspaceId}/handoff`, { cache: "no-store", signal: controller.signal })
      .then(async (res) => {
        const payload = (await res.json().catch(() => ({}))) as { snapshot?: HandoffSnapshot; error?: string };
        if (controller.signal.aborted) return;
        if (!res.ok || !payload.snapshot) {
          setHandoffError(payload.error || "Snapshot Paket Estafet belum dapat dimuat.");
          return;
        }
        setHandoff(payload.snapshot);
      })
      .catch((err: unknown) => {
        if (controller.signal.aborted || (err instanceof Error && err.name === "AbortError")) return;
        setHandoffError("Koneksi gagal saat memuat snapshot estafet.");
      })
      .finally(() => {
        if (!controller.signal.aborted) setHandoffLoading(false);
      });
    return () => {
      controller.abort();
      setHandoffLoading(false);
    };
  }, [tab, canExport, handoff, handoffError, workspaceId]);

  async function reloadData(includeHandoff = false): Promise<{ opsOk: boolean; handoffOk: boolean }> {
    if (includeHandoff && canExport) {
      const [opsRes, handoffRes] = await Promise.all([
        fetch(`/api/workspaces/${workspaceId}/ops`, { cache: "no-store" }),
        fetch(`/api/workspaces/${workspaceId}/handoff`, { cache: "no-store" }),
      ]);
      let opsOk = false;
      if (opsRes.ok) {
        const payload = (await opsRes.json().catch(() => ({}))) as { data?: OpsOverview };
        if (payload.data) {
          setOverview(payload.data);
          opsOk = true;
        }
      }
      let handoffOk = false;
      if (handoffRes.ok) {
        const hPayload = (await handoffRes.json().catch(() => ({}))) as { snapshot?: HandoffSnapshot };
        if (hPayload.snapshot) {
          setHandoff(hPayload.snapshot);
          setHandoffError(null);
          handoffOk = true;
        }
      }
      return { opsOk, handoffOk };
    }

    const res = await fetch(`/api/workspaces/${workspaceId}/ops`, { cache: "no-store" });
    let opsOk = false;
    if (res.ok) {
      const payload = (await res.json().catch(() => ({}))) as { data?: OpsOverview };
      if (payload.data) {
        setOverview(payload.data);
        opsOk = true;
      }
    }
    return { opsOk, handoffOk: true };
  }

  async function saveEntity(
    entity: OpsEntity,
    input: Record<string, string | number | boolean | string[] | null>,
    key: string,
    okText: string,
  ) {
    setNotice(null);
    setBusyKey(key);
    try {
      let res: Response;
      let payload: { error?: string };
      try {
        res = await fetch(`/api/workspaces/${workspaceId}/ops`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ entity, input }),
        });
        payload = (await res.json().catch(() => ({}))) as { error?: string };
      } catch {
        setNotice({ kind: "error", text: "Koneksi gagal saat menyimpan data." });
        return false;
      }

      if (!res.ok) {
        setNotice({ kind: "error", text: payload.error || "Perubahan gagal disimpan." });
        return false;
      }

      setHandoff(null);
      setHandoffError(null);

      try {
        const refreshed = await reloadData(false);
        setNotice({
          kind: "success",
          text: refreshed.opsOk ? okText : `${okText} Muat ulang halaman bila daftar belum terbaru.`,
        });
      } catch {
        setNotice({
          kind: "success",
          text: `${okText} Muat ulang halaman bila daftar belum terbaru.`,
        });
      }
      return true;
    } finally {
      setBusyKey(null);
    }
  }

  function resetFordaForm() {
    setFordaId(null);
    setRegionName("");
    setProvinceCode("");
    setCoordinator("");
    setSchoolPermit("NOT_STARTED");
    setTargetParticipants("100");
    setConfirmedParticipants("0");
    setSubsidyStatus("NONE");
    setFordaDriveUrl("");
    setFordaNote("");
  }

  function startEditForda(item: FordaRegion) {
    setFordaId(item.id);
    setRegionName(item.region_name);
    setProvinceCode(item.province_code ?? "");
    setCoordinator(item.coordinator);
    setSchoolPermit(item.school_permit_status);
    setTargetParticipants(String(item.target_participants));
    setConfirmedParticipants(String(item.confirmed_participants));
    setSubsidyStatus(item.subsidy_status);
    setFordaDriveUrl(item.drive_url ?? "");
    setFordaNote(item.note ?? "");
    setFordaFormOpen(true);
  }

  async function handleFordaSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!isValidGoogleDriveUrl(fordaDriveUrl)) {
      setNotice({ kind: "error", text: "Tautan berkas Forda harus menggunakan domain drive.google.com atau docs.google.com." });
      return;
    }
    const ok = await saveEntity(
      "FORDA",
      {
        action: "SAVE",
        id: fordaId,
        region_name: regionName.trim(),
        province_code: provinceCode || null,
        coordinator: coordinator.trim(),
        school_permit_status: schoolPermit,
        target_participants: targetParticipants.trim() || "0",
        confirmed_participants: confirmedParticipants.trim() || "0",
        subsidy_status: subsidyStatus,
        drive_url: fordaDriveUrl.trim() || null,
        note: fordaNote.trim() || null,
      },
      "forda-submit",
      fordaId ? "Data Forda diperbarui." : "Forda baru ditambahkan.",
    );
    if (ok) {
      resetFordaForm();
      setFordaFormOpen(false);
    }
  }

  function resetPermitForm() {
    setPermitId(null);
    setPermitSubEventId("");
    setUnitName("");
    setPermitTitle("");
    setPermitPic("");
    setPermitStage("DRAFT");
    setPermitTargetDate("");
    setPermitDocUrl("");
    setPermitNote("");
  }

  function startEditPermit(item: PermitItem) {
    setPermitId(item.id);
    setPermitSubEventId(item.sub_event_id ?? "");
    setUnitName(item.unit_name);
    setPermitTitle(item.title);
    setPermitPic(item.pic_name);
    setPermitStage(item.stage);
    setPermitTargetDate(item.target_date ?? "");
    setPermitDocUrl(item.doc_url ?? "");
    setPermitNote(item.note ?? "");
    setPermitFormOpen(true);
  }

  async function handlePermitSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!isValidGoogleDriveUrl(permitDocUrl)) {
      setNotice({ kind: "error", text: "Tautan surat perizinan harus menggunakan domain drive.google.com atau docs.google.com." });
      return;
    }
    const ok = await saveEntity(
      "PERMIT",
      {
        action: "SAVE",
        id: permitId,
        sub_event_id: permitSubEventId || null,
        unit_name: unitName.trim(),
        title: permitTitle.trim(),
        pic_name: permitPic.trim(),
        stage: permitStage,
        target_date: permitTargetDate || null,
        doc_url: permitDocUrl.trim() || null,
        note: permitNote.trim() || null,
      },
      "permit-submit",
      permitId ? "Status perizinan diperbarui." : "Surat perizinan ditambahkan.",
    );
    if (ok) {
      resetPermitForm();
      setPermitFormOpen(false);
    }
  }

  function resetSponsorForm() {
    setSponsorId(null);
    setSponsorName("");
    setTierLabel("");
    setObligation("");
    setSponsorPic("");
    setDueDate("");
    setSponsorStatus("BELUM");
    setProofUrl("");
    setSponsorNote("");
    setSponsorTxId("");
  }

  function startEditSponsor(item: SponsorDeliverable) {
    setSponsorId(item.id);
    setSponsorName(item.sponsor_name);
    setTierLabel(item.tier_label ?? "");
    setObligation(item.obligation);
    setSponsorPic(item.pic_name);
    setDueDate(item.due_date ?? "");
    setSponsorStatus(item.status);
    setProofUrl(item.proof_url ?? "");
    setSponsorNote(item.note ?? "");
    setSponsorTxId(item.transaction_id ?? "");
    setSponsorFormOpen(true);
  }

  async function handleSponsorSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!isValidProofUrl(proofUrl)) {
      setNotice({ kind: "error", text: "Tautan bukti harus menggunakan domain drive.google.com, docs.google.com, atau canva.com." });
      return;
    }
    const ok = await saveEntity(
      "SPONSOR",
      {
        action: "SAVE",
        id: sponsorId,
        sponsor_name: sponsorName.trim(),
        tier_label: tierLabel.trim() || null,
        obligation: obligation.trim(),
        pic_name: sponsorPic.trim(),
        due_date: dueDate || null,
        status: sponsorStatus,
        proof_url: proofUrl.trim() || null,
        note: sponsorNote.trim() || null,
        transaction_id: canExport ? sponsorTxId || null : null,
      },
      "sponsor-submit",
      sponsorId ? "Deliverables sponsor diperbarui." : "Deliverables sponsor ditambahkan.",
    );
    if (ok) {
      resetSponsorForm();
      setSponsorFormOpen(false);
    }
  }

  async function handleRefreshHandoff() {
    setNotice(null);
    setBusyKey("handoff-refresh");
    try {
      const refreshed = await reloadData(true);
      if (refreshed.handoffOk) {
        setNotice({ kind: "success", text: "Snapshot Paket Estafet 2029 berhasil diperbarui." });
      } else {
        setHandoffError("Snapshot Paket Estafet belum dapat dimuat.");
        setNotice({ kind: "error", text: "Gagal menyegarkan snapshot estafet." });
      }
    } catch {
      setHandoffError("Koneksi gagal saat menyegarkan snapshot estafet.");
      setNotice({ kind: "error", text: "Gagal menyegarkan snapshot estafet." });
    } finally {
      setBusyKey(null);
    }
  }

  async function handleCopyMarkdown() {
    if (!handoffMarkdown) return;
    try {
      await navigator.clipboard.writeText(handoffMarkdown);
      setNotice({ kind: "success", text: "Ringkasan Markdown Paket Estafet disalin ke clipboard." });
    } catch {
      setNotice({ kind: "error", text: "Clipboard tidak tersedia di browser ini. Gunakan tombol Unduh .md." });
    }
  }

  const venues = useMemo(() => overview.venues ?? [], [overview.venues]);
  const stakeholders = useMemo(() => overview.stakeholders ?? [], [overview.stakeholders]);
  const assistanceSessions = useMemo(() => overview.assistance_sessions ?? [], [overview.assistance_sessions]);
  const fixedVenuesCount = useMemo(
    () => venues.filter((v) => v.survey_status === "FIKSASI").length,
    [venues],
  );
  const completedAssistCount = useMemo(
    () => assistanceSessions.filter((a) => a.status === "SELESAI" && a.quorum_met).length,
    [assistanceSessions],
  );

  return (
    <div className="ops-shell">
      <div role="tablist" aria-label="Modul koordinasi" className="overview-strip ops-kpi-tabs stagger-children">
        <button
          id="ops-tab-forda"
          type="button"
          role="tab"
          aria-selected={tab === "forda"}
          aria-controls="ops-panel-forda"
          data-tone="event"
          className="overview-stat ops-kpi-btn"
          onClick={() => setTab("forda")}
        >
          <div className="stat-head-row">
            <span className="overview-stat-label">Forda &amp; Regional</span>
            <span className="ops-tab-count">{overview.forda.length}</span>
          </div>
          <strong className="overview-stat-value">{metrics.fordaReady}/{metrics.fordaTotal} siap</strong>
          <span className="overview-stat-hint">
            {metrics.fordaConfirmedParticipants.toLocaleString("id-ID")} / {metrics.fordaTargetParticipants.toLocaleString("id-ID")} peserta
          </span>
        </button>

        <button
          id="ops-tab-perizinan"
          type="button"
          role="tab"
          aria-selected={tab === "perizinan"}
          aria-controls="ops-panel-perizinan"
          data-tone="docs"
          className="overview-stat ops-kpi-btn"
          onClick={() => setTab("perizinan")}
        >
          <div className="stat-head-row">
            <span className="overview-stat-label">Perizinan 39 HMD</span>
            <span className="ops-tab-count">{overview.permits.length}</span>
          </div>
          <strong className="overview-stat-value">{metrics.permitsIssued}/{metrics.permitsTotal} terbit</strong>
          <span className="overview-stat-hint">
            {metrics.permitsInProgress} surat masih berproses
          </span>
        </button>

        <button
          id="ops-tab-ruangan"
          type="button"
          role="tab"
          aria-selected={tab === "ruangan"}
          aria-controls="ops-panel-ruangan"
          data-tone="event"
          className="overview-stat ops-kpi-btn"
          onClick={() => setTab("ruangan")}
        >
          <div className="stat-head-row">
            <span className="overview-stat-label">Ruangan &amp; Lab</span>
            <span className="ops-tab-count">{venues.length}</span>
          </div>
          <strong className="overview-stat-value">{fixedVenuesCount}/{venues.length} fiksasi</strong>
          <span className="overview-stat-hint">Matriks 39 departemen &amp; SOP lab</span>
        </button>

        <button
          id="ops-tab-asistensi"
          type="button"
          role="tab"
          aria-selected={tab === "asistensi"}
          aria-controls="ops-panel-asistensi"
          data-tone="docs"
          className="overview-stat ops-kpi-btn"
          onClick={() => setTab("asistensi")}
        >
          <div className="stat-head-row">
            <span className="overview-stat-label">Asistensi &amp; Stakeholder</span>
            <span className="ops-tab-count">{assistanceSessions.length}</span>
          </div>
          <strong className="overview-stat-value">{completedAssistCount}/{assistanceSessions.length} kuorum</strong>
          <span className="overview-stat-hint">{stakeholders.length} stakeholder terdaftar</span>
        </button>

        <button
          id="ops-tab-sponsor"
          type="button"
          role="tab"
          aria-selected={tab === "sponsor"}
          aria-controls="ops-panel-sponsor"
          data-tone="finance"
          className="overview-stat ops-kpi-btn"
          onClick={() => setTab("sponsor")}
        >
          <div className="stat-head-row">
            <span className="overview-stat-label">Deliverables Sponsor</span>
            <span className="ops-tab-count">{overview.sponsors.length}</span>
          </div>
          <strong className="overview-stat-value">{metrics.sponsorsDone}/{metrics.sponsorsTotal} selesai</strong>
          <span className="overview-stat-hint">Kewajiban lintas divisi</span>
        </button>

        <button
          id="ops-tab-estafet"
          type="button"
          role="tab"
          aria-selected={tab === "estafet"}
          aria-controls="ops-panel-estafet"
          data-tone="ops"
          className="overview-stat ops-kpi-btn"
          onClick={() => setTab("estafet")}
        >
          <div className="stat-head-row">
            <span className="overview-stat-label">Paket Estafet 2029</span>
          </div>
          <strong className="overview-stat-value">{metrics.readinessPercent}% tuntas</strong>
          <span className="overview-stat-hint">
            {canExport ? "Unduh arsip .md & .json →" : "Khusus Kasubdiv/Wakasubdiv ke atas"}
          </span>
        </button>
      </div>

      {notice && (
        <p
          className={`notice ${notice.kind === "error" ? "notice-error" : "notice-success"}`}
          role={notice.kind === "error" ? "alert" : "status"}
        >
          {notice.text}
        </p>
      )}

      {/* TAB 1: FORDA & REGIONAL */}
      {tab === "forda" && (
        <section id="ops-panel-forda" role="tabpanel" aria-labelledby="ops-tab-forda" className="ops-panel">
          <div className="ops-panel-head">
            <div>
              <h2>Forda &amp; Regional Readiness</h2>
              <p className="field-hint">
                Pantau izin sekolah, target vs peserta terkonfirmasi, subsidi dana, dan folder Google Drive setiap daerah (Welcome / TOSN × Forda).
              </p>
            </div>
            {canWrite && (
              <button
                type="button"
                className="primary"
                onClick={() => {
                  if (fordaFormOpen && fordaId) resetFordaForm();
                  setFordaFormOpen((open) => !open);
                }}
              >
                {fordaFormOpen ? "Tutup formulir" : "+ Tambah Forda"}
              </button>
            )}
          </div>

          {canWrite && fordaFormOpen && (
            <form className="ops-form" onSubmit={handleFordaSubmit}>
              <h3>{fordaId ? "Perbarui data Forda" : "Tambah Forda / daerah"}</h3>
              <div className="ops-form-grid">
                <div className="field">
                  <label htmlFor="forda-region">Nama Forda / daerah</label>
                  <input id="forda-region" required maxLength={120} value={regionName} onChange={(e) => setRegionName(e.target.value)} placeholder="Mis. Forda Malang Raya" />
                </div>
                <div className="field">
                  <label htmlFor="forda-province">Wilayah / Korwil Peta Indonesia (opsional)</label>
                  <select
                    id="forda-province"
                    value={provinceCode}
                    onChange={(e) => setProvinceCode(e.target.value)}
                  >
                    <option value="">Otomatis deteksi dari nama daerah</option>
                    {INDONESIA_ZONES.map((zone) => (
                      <option key={zone.code} value={zone.code}>
                        {zone.label} ({zone.code})
                      </option>
                    ))}
                  </select>
                  {!provinceCode && regionName.trim() && (
                    <span className="field-hint">
                      Deteksi peta:{" "}
                      {autoDetectedZone ? autoDetectedZone.label : "Belum terdeteksi — pilih korwil manual bila perlu"}
                    </span>
                  )}
                </div>
                <div className="field">
                  <label htmlFor="forda-coord">Koordinator / PIC daerah</label>
                  <input id="forda-coord" required maxLength={120} value={coordinator} onChange={(e) => setCoordinator(e.target.value)} placeholder="Nama PIC Forda" />
                </div>
                <div className="field">
                  <label htmlFor="forda-permit">Status izin sekolah</label>
                  <select id="forda-permit" value={schoolPermit} onChange={(e) => setSchoolPermit(e.target.value as FordaPermitStatus)}>
                    {fordaPermitOrder.map((st) => (
                      <option key={st} value={st}>{fordaPermitLabels[st]}</option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="forda-subsidy">Status subsidi / bagi hasil</label>
                  <select id="forda-subsidy" value={subsidyStatus} onChange={(e) => setSubsidyStatus(e.target.value as SubsidyStatus)}>
                    {subsidyOrder.map((st) => (
                      <option key={st} value={st}>{subsidyLabels[st]}</option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="forda-target">Target peserta</label>
                  <input id="forda-target" type="number" min={0} max={100000} value={targetParticipants} onChange={(e) => setTargetParticipants(e.target.value)} />
                </div>
                <div className="field">
                  <label htmlFor="forda-confirmed">Peserta terkonfirmasi</label>
                  <input id="forda-confirmed" type="number" min={0} max={100000} value={confirmedParticipants} onChange={(e) => setConfirmedParticipants(e.target.value)} />
                </div>
              </div>
              <div className="field">
                <label htmlFor="forda-drive">Tautan folder Google Drive daerah (opsional)</label>
                <input id="forda-drive" type="url" maxLength={500} value={fordaDriveUrl} onChange={(e) => setFordaDriveUrl(e.target.value)} placeholder="https://drive.google.com/drive/folders/..." />
              </div>
              <div className="field">
                <label htmlFor="forda-note">Catatan lapangan / kendala (opsional)</label>
                <input id="forda-note" maxLength={500} value={fordaNote} onChange={(e) => setFordaNote(e.target.value)} placeholder="Mis. Menunggu surat balasan SMAN 1" />
              </div>
              <div className="ops-form-actions">
                <button type="submit" className="primary" disabled={busyKey !== null}>
                  {busyKey === "forda-submit" ? "Menyimpan..." : fordaId ? "Simpan perubahan" : "Simpan Forda"}
                </button>
                <button type="button" className="secondary" disabled={busyKey !== null} onClick={() => { resetFordaForm(); setFordaFormOpen(false); }}>
                  Batal
                </button>
              </div>
            </form>
          )}

          <IndonesiaFordaMap
            regions={overview.forda}
            selectedRegionId={selectedMapRegionId}
            onSelectRegion={(region) => setSelectedMapRegionId(region?.id ?? null)}
          />

          {selectedMapRegion && (
            <div className="ops-map-filter-bar" role="status">
              <div className="ops-map-filter-copy">
                <strong>
                  Sorotan peta: {selectedMapZone ? selectedMapZone.label : selectedMapRegion.region_name}
                </strong>
                <span>
                  Menampilkan {visibleForda.length} dari {overview.forda.length} daerah · Disorot: {selectedMapRegion.region_name}
                </span>
              </div>
              <button
                type="button"
                className="secondary ops-btn-sm"
                onClick={() => setSelectedMapRegionId(null)}
              >
                Tampilkan semua daerah
              </button>
            </div>
          )}

          {overview.forda.length === 0 ? (
            <div className="ops-empty">
              <strong>Belum ada data Forda / daerah tercatat</strong>
              <p className="field-hint">Mulai catat daftar Forum Daerah untuk memantau izin sekolah, pendaftar tryout, dan status subsidi secara terpusat.</p>
              {canWrite && !fordaFormOpen && (
                <button type="button" className="secondary" onClick={() => setFordaFormOpen(true)}>
                  Tambah Forda pertama
                </button>
              )}
            </div>
          ) : (
            <ul className="ops-list">
              {visibleForda.map((item) => {
                const ratio = item.target_participants > 0
                  ? Math.min(100, Math.round((item.confirmed_participants / item.target_participants) * 100))
                  : 0;
                const resolvedZone = resolveIndonesiaZone(item.province_code, item.region_name);
                const isHighlighted = selectedMapRegionId === item.id;
                return (
                  <li
                    key={item.id}
                    className={isHighlighted ? "ops-card ops-card-highlighted cv-auto" : "ops-card cv-auto"}
                  >
                    <div className="ops-card-head">
                      <div>
                        <div className="ops-title-row">
                          <h3>{item.region_name}</h3>
                          {resolvedZone && (
                            <span className="ops-pill ops-pill-zone">{resolvedZone.shortLabel}</span>
                          )}
                          {isHighlighted && (
                            <span className="ops-pill ops-pill-selected">Dipilih dari peta</span>
                          )}
                        </div>
                        <p className="field-hint">PIC: {item.coordinator}</p>
                      </div>
                      <div className="ops-badges">
                        <span className={`ops-pill ops-pill-${item.school_permit_status.toLowerCase()}`}>
                          Izin: {fordaPermitLabels[item.school_permit_status]}
                        </span>
                        <span className="ops-pill ops-pill-neutral">
                          Subsidi: {subsidyLabels[item.subsidy_status]}
                        </span>
                      </div>
                    </div>

                    <div className="ops-progress-block">
                      <div className="ops-progress-labels">
                        <span>Peserta terkonfirmasi</span>
                        <strong>
                          {item.confirmed_participants.toLocaleString("id-ID")} / {item.target_participants.toLocaleString("id-ID")} ({ratio}%)
                        </strong>
                      </div>
                      <div className="mini-progress">
                        <div className="mini-progress-fill" style={{ width: `${ratio}%` }} data-complete={ratio >= 100 ? "true" : "false"} />
                      </div>
                    </div>

                    {item.note && <p className="ops-note">{item.note}</p>}

                    <div className="ops-card-foot">
                      <div className="ops-links">
                        {item.drive_url && (
                          <a className="workspace-link" href={item.drive_url} target="_blank" rel="noreferrer">
                            Buka berkas Drive ↗
                          </a>
                        )}
                      </div>
                      <div className="ops-actions">
                        {canWrite && item.school_permit_status !== "APPROVED" && (
                          <button
                            type="button"
                            className="secondary ops-btn-sm"
                            disabled={busyKey !== null}
                            onClick={() =>
                              saveEntity(
                                "FORDA",
                                {
                                  action: "SAVE",
                                  id: item.id,
                                  region_name: item.region_name,
                                  province_code: item.province_code ?? null,
                                  coordinator: item.coordinator,
                                  school_permit_status: "APPROVED",
                                  target_participants: item.target_participants,
                                  confirmed_participants: item.confirmed_participants,
                                  subsidy_status: item.subsidy_status,
                                  drive_url: item.drive_url,
                                  note: item.note,
                                },
                                `forda-approve-${item.id}`,
                                `Izin sekolah ${item.region_name} ditandai disetujui.`,
                              )
                            }
                          >
                            ✓ Tandai izin disetujui
                          </button>
                        )}
                        {canWrite && (
                          <button type="button" className="secondary ops-btn-sm" disabled={busyKey !== null} onClick={() => startEditForda(item)}>
                            Ubah
                          </button>
                        )}
                        {canDelete && (
                          <button
                            type="button"
                            className="plain-button team-danger ops-btn-sm"
                            disabled={busyKey !== null}
                            onClick={async () => {
                              const ok = await saveEntity("FORDA", { action: "DELETE", id: item.id }, `forda-del-${item.id}`, `${item.region_name} dihapus.`);
                              if (ok && selectedMapRegionId === item.id) {
                                setSelectedMapRegionId(null);
                              }
                            }}
                          >
                            Hapus
                          </button>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      {/* TAB 2: PERIZINAN 39 HMD & GEDUNG */}
      {tab === "perizinan" && (
        <section id="ops-panel-perizinan" role="tabpanel" aria-labelledby="ops-tab-perizinan" className="ops-panel">
          <div className="ops-panel-head">
            <div>
              <h2>Tracker Perizinan 39 HMD &amp; Gedung</h2>
              <p className="field-hint">
                Lacak alur surat lintas Kestari–Perkap–Departemen dari Draf, Paraf PO, Dirmawa ITS, Dekanat/HMD hingga Izin Terbit.
              </p>
            </div>
            {canWrite && (
              <button
                type="button"
                className="primary"
                onClick={() => {
                  if (permitFormOpen && permitId) resetPermitForm();
                  setPermitFormOpen((open) => !open);
                }}
              >
                {permitFormOpen ? "Tutup formulir" : "+ Tambah surat izin"}
              </button>
            )}
          </div>

          <div className="ops-filters" role="group" aria-label="Filter tahap perizinan">
            <button
              type="button"
              className={permitFilter === "ALL" ? "ops-filter ops-filter-active" : "ops-filter"}
              onClick={() => setPermitFilter("ALL")}
            >
              Semua ({overview.permits.length})
            </button>
            {permitStageOrder.map((st) => (
              <button
                key={st}
                type="button"
                className={permitFilter === st ? "ops-filter ops-filter-active" : "ops-filter"}
                onClick={() => setPermitFilter(st)}
              >
                {permitStageLabels[st]} ({permitCountsByStage[st]})
              </button>
            ))}
          </div>

          {canWrite && permitFormOpen && (
            <form className="ops-form" onSubmit={handlePermitSubmit}>
              <h3>{permitId ? "Perbarui surat perizinan" : "Tambah surat perizinan baru"}</h3>
              <div className="ops-form-grid">
                <div className="field">
                  <label htmlFor="permit-unit">Unit / HMD / Departemen / Gedung</label>
                  <input id="permit-unit" required maxLength={120} value={unitName} onChange={(e) => setUnitName(e.target.value)} placeholder="Mis. Teknik Informatika (HMTC) / Tower 2" />
                </div>
                <div className="field">
                  <label htmlFor="permit-title">Perihal surat</label>
                  <input id="permit-title" required maxLength={160} value={permitTitle} onChange={(e) => setPermitTitle(e.target.value)} placeholder="Mis. Peminjaman ruang & lab Open Campus" />
                </div>
                <div className="field">
                  <label htmlFor="permit-pic">PIC Kestari / Perkap</label>
                  <input id="permit-pic" required maxLength={120} value={permitPic} onChange={(e) => setPermitPic(e.target.value)} placeholder="Nama PIC pengawal surat" />
                </div>
                <div className="field">
                  <label htmlFor="permit-sub-event">Sub-event terkait (opsional)</label>
                  <select id="permit-sub-event" value={permitSubEventId} onChange={(e) => setPermitSubEventId(e.target.value)}>
                    <option value="">Umum / seluruh workspace</option>
                    {overview.sub_events.map((ev) => (
                      <option key={ev.id} value={ev.id}>{ev.name}</option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="permit-stage">Tahap surat saat ini</label>
                  <select id="permit-stage" value={permitStage} onChange={(e) => setPermitStage(e.target.value as PermitStage)}>
                    {permitStageOrder.map((st) => (
                      <option key={st} value={st}>{permitStageLabels[st]}</option>
                    ))}
                  </select>
                </div>
                <div className="field">
                  <label htmlFor="permit-date">Target terbit (opsional)</label>
                  <input id="permit-date" type="date" value={permitTargetDate} onChange={(e) => setPermitTargetDate(e.target.value)} />
                </div>
              </div>
              <div className="field">
                <label htmlFor="permit-doc">Tautan draf/scan Google Drive atau Docs (opsional)</label>
                <input id="permit-doc" type="url" maxLength={500} value={permitDocUrl} onChange={(e) => setPermitDocUrl(e.target.value)} placeholder="https://docs.google.com/document/d/..." />
              </div>
              <div className="field">
                <label htmlFor="permit-note">Catatan disposisi (opsional)</label>
                <input id="permit-note" maxLength={500} value={permitNote} onChange={(e) => setPermitNote(e.target.value)} placeholder="Mis. Menunggu tanda tangan Wakil Dekan" />
              </div>
              <div className="ops-form-actions">
                <button type="submit" className="primary" disabled={busyKey !== null}>
                  {busyKey === "permit-submit" ? "Menyimpan..." : permitId ? "Simpan perubahan" : "Simpan perizinan"}
                </button>
                <button type="button" className="secondary" disabled={busyKey !== null} onClick={() => { resetPermitForm(); setPermitFormOpen(false); }}>
                  Batal
                </button>
              </div>
            </form>
          )}

          {filteredPermits.length === 0 ? (
            <div className="ops-empty">
              <strong>{overview.permits.length === 0 ? "Belum ada surat perizinan tercatat" : "Tidak ada surat pada tahap ini"}</strong>
              <p className="field-hint">Pantau perizinan 39 departemen/HMD, gedung kuliah, dan Dirmawa ITS agar tidak ada surat yang terlewat menjelang Hari-H.</p>
              {canWrite && !permitFormOpen && (
                <button type="button" className="secondary" onClick={() => setPermitFormOpen(true)}>
                  Tambah surat perizinan
                </button>
              )}
            </div>
          ) : (
            <ul className="ops-list">
              {filteredPermits.map((item) => {
                const currentIdx = permitStageOrder.indexOf(item.stage);
                const nextStage = getNextPermitStage(item.stage);
                return (
                  <li key={item.id} className="ops-card">
                    <div className="ops-card-head">
                      <div>
                        <h3>{item.unit_name}</h3>
                        <p className="ops-subtitle">{item.title}</p>
                        <p className="field-hint">
                          PIC: {item.pic_name}
                          {item.sub_event ? ` · ${item.sub_event}` : ""}
                          {item.target_date ? ` · Target ${item.target_date}` : ""}
                        </p>
                      </div>
                      <span className={`ops-pill ops-pill-stage-${item.stage.toLowerCase()}`}>
                        {permitStageLabels[item.stage]}
                      </span>
                    </div>

                    <div className="ops-stepper-wrap">
                      <ol
                        className="ops-stepper"
                        aria-label={`Alur disposisi surat: tahap ${currentIdx + 1} dari ${permitStageOrder.length}, ${permitStageLabels[item.stage]}`}
                      >
                        {permitStageOrder.map((st, idx) => (
                          <li
                            key={st}
                            title={permitStageLabels[st]}
                            className={
                              idx < currentIdx
                                ? "ops-step ops-step-done"
                                : idx === currentIdx
                                  ? "ops-step ops-step-current"
                                  : "ops-step"
                            }
                          >
                            <span className="ops-sr-only">
                              {permitStageLabels[st]}
                              {idx < currentIdx ? " (selesai)" : idx === currentIdx ? " (tahap saat ini)" : ""}
                            </span>
                          </li>
                        ))}
                      </ol>
                      <div className="ops-stepper-caption">
                        <span>
                          Tahap {currentIdx + 1}/{permitStageOrder.length}: <strong>{permitStageLabels[item.stage]}</strong>
                        </span>
                        {nextStage ? (
                          <span>Berikutnya: {permitStageLabels[nextStage]}</span>
                        ) : (
                          <span className="ops-stepper-done">Disposisi tuntas</span>
                        )}
                      </div>
                    </div>

                    {item.note && <p className="ops-note">{item.note}</p>}

                    <div className="ops-card-foot">
                      <div className="ops-links">
                        {item.doc_url && (
                          <a className="workspace-link" href={item.doc_url} target="_blank" rel="noreferrer">
                            Buka berkas surat ↗
                          </a>
                        )}
                      </div>
                      <div className="ops-actions">
                        {canWrite && nextStage && (
                          <button
                            type="button"
                            className="secondary ops-btn-sm"
                            disabled={busyKey !== null}
                            onClick={() =>
                              saveEntity(
                                "PERMIT",
                                {
                                  action: "SAVE",
                                  id: item.id,
                                  sub_event_id: item.sub_event_id,
                                  unit_name: item.unit_name,
                                  title: item.title,
                                  pic_name: item.pic_name,
                                  stage: nextStage,
                                  target_date: item.target_date,
                                  doc_url: item.doc_url,
                                  note: item.note,
                                },
                                `permit-next-${item.id}`,
                                `${item.unit_name} maju ke tahap ${permitStageLabels[nextStage]}.`,
                              )
                            }
                          >
                            Naikkan ke {permitStageLabels[nextStage]} →
                          </button>
                        )}
                        {canWrite && (
                          <button type="button" className="secondary ops-btn-sm" disabled={busyKey !== null} onClick={() => startEditPermit(item)}>
                            Ubah
                          </button>
                        )}
                        {canDelete && (
                          <button
                            type="button"
                            className="plain-button team-danger ops-btn-sm"
                            disabled={busyKey !== null}
                            onClick={() =>
                              saveEntity("PERMIT", { action: "DELETE", id: item.id }, `permit-del-${item.id}`, `Surat ${item.unit_name} dihapus.`)
                            }
                          >
                            Hapus
                          </button>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      {/* TAB 2B: MATRIKS RUANGAN & LAB 39 DEPARTEMEN */}
      {tab === "ruangan" && (
        <VenueAllocationsPanel
          venues={venues}
          canWrite={canWrite}
          canDelete={canDelete}
          busyKey={busyKey}
          saveEntity={saveEntity}
          onError={(msg) => setNotice({ kind: "error", text: msg })}
        />
      )}

      {/* TAB 2C: ASISTENSI HMD/BEM-F & DIREKTORI STAKEHOLDER */}
      {tab === "asistensi" && (
        <AssistanceStakeholdersPanel
          stakeholders={stakeholders}
          sessions={assistanceSessions}
          canWrite={canWrite}
          canDelete={canDelete}
          busyKey={busyKey}
          saveEntity={saveEntity}
          onError={(msg) => setNotice({ kind: "error", text: msg })}
        />
      )}

      {/* TAB 3: DELIVERABLES SPONSOR */}
      {tab === "sponsor" && (
        <section id="ops-panel-sponsor" role="tabpanel" aria-labelledby="ops-tab-sponsor" className="ops-panel">
          <div className="ops-panel-head">
            <div>
              <h2>Deliverables Sponsorship</h2>
              <p className="field-hint">
                Pastikan seluruh janji MoU sponsor (logo backdrop, unggahan Medfo, ad-libs MC, booth) tereksekusi dengan bukti Drive/Canva.
              </p>
            </div>
            {canWrite && (
              <button
                type="button"
                className="primary"
                onClick={() => {
                  if (sponsorFormOpen && sponsorId) resetSponsorForm();
                  setSponsorFormOpen((open) => !open);
                }}
              >
                {sponsorFormOpen ? "Tutup formulir" : "+ Tambah kewajiban"}
              </button>
            )}
          </div>

          <div className="ops-filters" role="group" aria-label="Filter status deliverables">
            <button
              type="button"
              className={sponsorFilter === "ALL" ? "ops-filter ops-filter-active" : "ops-filter"}
              onClick={() => setSponsorFilter("ALL")}
            >
              Semua ({overview.sponsors.length})
            </button>
            {deliverableStatusOrder.map((st) => (
              <button
                key={st}
                type="button"
                className={sponsorFilter === st ? "ops-filter ops-filter-active" : "ops-filter"}
                onClick={() => setSponsorFilter(st)}
              >
                {deliverableStatusLabels[st]} ({sponsorCountsByStatus[st]})
              </button>
            ))}
          </div>

          {canWrite && sponsorFormOpen && (
            <form className="ops-form" onSubmit={handleSponsorSubmit}>
              <h3>{sponsorId ? "Perbarui deliverables sponsor" : "Tambah kewajiban sponsor"}</h3>
              <div className="ops-form-grid">
                <div className="field">
                  <label htmlFor="sp-name">Nama sponsor / mitra</label>
                  <input id="sp-name" required maxLength={120} value={sponsorName} onChange={(e) => setSponsorName(e.target.value)} placeholder="Mis. PT Telkom Indonesia" />
                </div>
                <div className="field">
                  <label htmlFor="sp-tier">Paket / tier (opsional)</label>
                  <input id="sp-tier" maxLength={80} value={tierLabel} onChange={(e) => setTierLabel(e.target.value)} placeholder="Mis. Platinum · Media Partner" />
                </div>
                <div className="field">
                  <label htmlFor="sp-pic">PIC pelaksana (Sponsorship / Medfo / Acara)</label>
                  <input id="sp-pic" required maxLength={120} value={sponsorPic} onChange={(e) => setSponsorPic(e.target.value)} placeholder="Nama PIC" />
                </div>
                <div className="field">
                  <label htmlFor="sp-due">Tenggat (opsional)</label>
                  <input id="sp-due" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
                </div>
                <div className="field">
                  <label htmlFor="sp-status">Status eksekusi</label>
                  <select id="sp-status" value={sponsorStatus} onChange={(e) => setSponsorStatus(e.target.value as DeliverableStatus)}>
                    {deliverableStatusOrder.map((st) => (
                      <option key={st} value={st}>{deliverableStatusLabels[st]}</option>
                    ))}
                  </select>
                </div>
                {canWrite && canExport && (overview.sponsor_incomes?.length ?? 0) > 0 && (
                  <div className="field">
                    <label htmlFor="sp-tx">Tautan pemasukan kas (opsional)</label>
                    <select id="sp-tx" value={sponsorTxId} onChange={(e) => setSponsorTxId(e.target.value)}>
                      <option value="">Tidak ditautkan ke kas</option>
                      {(overview.sponsor_incomes ?? []).map((tx) => (
                        <option key={tx.id} value={tx.id}>
                          {tx.day} · {tx.note} ({formatRupiah(tx.amount)} · {tx.status})
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
              <div className="field">
                <label htmlFor="sp-obligation">Item kewajiban / deliverables</label>
                <input id="sp-obligation" required maxLength={200} value={obligation} onChange={(e) => setObligation(e.target.value)} placeholder="Mis. Logo XL di backdrop utama + 3× ad-libs MC + 2× IG Story" />
              </div>
              <div className="field">
                <label htmlFor="sp-proof">Tautan bukti eksekusi Google Drive / Canva (opsional)</label>
                <input id="sp-proof" type="url" maxLength={500} value={proofUrl} onChange={(e) => setProofUrl(e.target.value)} placeholder="https://drive.google.com/... atau https://www.canva.com/..." />
              </div>
              <div className="field">
                <label htmlFor="sp-note">Catatan MoU (opsional)</label>
                <input id="sp-note" maxLength={500} value={sponsorNote} onChange={(e) => setSponsorNote(e.target.value)} placeholder="Mis. Logo harus versi warna putih di latar gelap" />
              </div>
              <div className="ops-form-actions">
                <button type="submit" className="primary" disabled={busyKey !== null}>
                  {busyKey === "sponsor-submit" ? "Menyimpan..." : sponsorId ? "Simpan perubahan" : "Simpan kewajiban"}
                </button>
                <button type="button" className="secondary" disabled={busyKey !== null} onClick={() => { resetSponsorForm(); setSponsorFormOpen(false); }}>
                  Batal
                </button>
              </div>
            </form>
          )}

          {filteredSponsors.length === 0 ? (
            <div className="ops-empty">
              <strong>{overview.sponsors.length === 0 ? "Belum ada deliverables sponsor tercatat" : "Tidak ada item pada status ini"}</strong>
              <p className="field-hint">Catat setiap kewajiban MoU sponsor agar tim Sponsorship, Medfo, Acara, dan Perkap melihat daftar eksekusi yang sama.</p>
              {canWrite && !sponsorFormOpen && (
                <button type="button" className="secondary" onClick={() => setSponsorFormOpen(true)}>
                  Tambah kewajiban pertama
                </button>
              )}
            </div>
          ) : (
            <ul className="ops-list">
              {filteredSponsors.map((item) => {
                const nextStatus = getNextDeliverableStatus(item.status);
                return (
                  <li key={item.id} className="ops-card">
                    <div className="ops-card-head">
                      <div>
                        <div className="ops-title-row">
                          <h3>{item.sponsor_name}</h3>
                          {item.tier_label && <span className="ops-pill ops-pill-neutral">{item.tier_label}</span>}
                        </div>
                        <p className="ops-subtitle">{item.obligation}</p>
                        <p className="field-hint">
                          PIC: {item.pic_name}
                          {item.due_date ? ` · Tenggat ${item.due_date}` : ""}
                        </p>
                      </div>
                      <span className={`ops-pill ops-pill-deliv-${item.status.toLowerCase()}`}>
                        {deliverableStatusLabels[item.status]}
                      </span>
                    </div>

                    {item.has_linked_transaction && (
                      <p className="ops-tx-chip">
                        {canExport && item.transaction_note
                          ? `Kas terhubung: ${item.transaction_note}${item.transaction_amount ? ` (${formatRupiah(item.transaction_amount)})` : ""}${item.transaction_status ? ` · ${item.transaction_status}` : ""}`
                          : "Terhubung ke catatan pemasukan kas"}
                      </p>
                    )}

                    {item.note && <p className="ops-note">{item.note}</p>}

                    <div className="ops-card-foot">
                      <div className="ops-links">
                        {item.proof_url && (
                          <a className="workspace-link" href={item.proof_url} target="_blank" rel="noreferrer">
                            Lihat bukti ↗
                          </a>
                        )}
                      </div>
                      <div className="ops-actions">
                        {canWrite && nextStatus && (
                          <button
                            type="button"
                            className="secondary ops-btn-sm"
                            disabled={busyKey !== null}
                            onClick={() =>
                              saveEntity(
                                "SPONSOR",
                                {
                                  action: "SAVE",
                                  id: item.id,
                                  sponsor_name: item.sponsor_name,
                                  tier_label: item.tier_label,
                                  obligation: item.obligation,
                                  pic_name: item.pic_name,
                                  due_date: item.due_date,
                                  status: nextStatus,
                                  proof_url: item.proof_url,
                                  note: item.note,
                                  transaction_id: canExport ? item.transaction_id ?? null : null,
                                },
                                `sp-next-${item.id}`,
                                `Status ${item.sponsor_name} diubah ke ${deliverableStatusLabels[nextStatus]}.`,
                              )
                            }
                          >
                            Ubah ke {deliverableStatusLabels[nextStatus]} →
                          </button>
                        )}
                        {canWrite && (
                          <button type="button" className="secondary ops-btn-sm" disabled={busyKey !== null} onClick={() => startEditSponsor(item)}>
                            Ubah
                          </button>
                        )}
                        {canDelete && (
                          <button
                            type="button"
                            className="plain-button team-danger ops-btn-sm"
                            disabled={busyKey !== null}
                            onClick={() =>
                              saveEntity("SPONSOR", { action: "DELETE", id: item.id }, `sp-del-${item.id}`, `Item ${item.sponsor_name} dihapus.`)
                            }
                          >
                            Hapus
                          </button>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      )}

      {/* TAB 4: PAKET ESTAFET ILITS 2029 */}
      {tab === "estafet" && (
        <section id="ops-panel-estafet" role="tabpanel" aria-labelledby="ops-tab-estafet" className="ops-panel">
          <div className="ops-panel-head">
            <div>
              <h2>Paket Estafet ILITS 2029</h2>
              <p className="field-hint">
                Memori institusional sekali klik untuk serah terima PO &amp; Kadiv periode berikutnya. Tidak menduplikasi berkas Drive — seluruh tautan resmi, audit kas, progres sub-event, Forda, perizinan, dan deliverables dirangkum rapi.
              </p>
            </div>
            {canExport && (
              <button
                type="button"
                className="secondary"
                disabled={busyKey !== null || handoffLoading}
                onClick={handleRefreshHandoff}
              >
                {busyKey === "handoff-refresh" || handoffLoading ? "Menyegarkan..." : "Segarkan snapshot"}
              </button>
            )}
          </div>

          {!canExport ? (
            <div className="ops-empty">
              <strong>Ekspor Paket Estafet 2029 tersedia untuk Kasubdiv/Wakasubdiv ke atas.</strong>
              <p className="field-hint">
                Paket Estafet mencakup rekap kas terverifikasi dan seluruh sub-event, sehingga hanya dapat diakses oleh PO, BPH, Kadiv, Wakadiv, Kasubdiv, atau Wakasubdiv.
              </p>
            </div>
          ) : handoffLoading && !handoff ? (
            <div className="ops-handoff" role="status" aria-busy="true" aria-label="Menyusun snapshot Paket Estafet 2029">
              <div className="ops-handoff-grid">
                <div className="ops-handoff-tile">
                  <span className="skeleton-bar skeleton-bar-sm" />
                  <span className="skeleton-bar skeleton-bar-lg" />
                  <span className="skeleton-bar skeleton-bar-sm" />
                </div>
                <div className="ops-handoff-tile">
                  <span className="skeleton-bar skeleton-bar-sm" />
                  <span className="skeleton-bar skeleton-bar-md" />
                  <span className="skeleton-bar skeleton-bar-sm" />
                </div>
                <div className="ops-handoff-tile">
                  <span className="skeleton-bar skeleton-bar-sm" />
                  <span className="skeleton-bar skeleton-bar-lg" />
                  <span className="skeleton-bar skeleton-bar-sm" />
                </div>
              </div>
              <p className="field-hint">Menyusun snapshot Paket Estafet 2029…</p>
            </div>
          ) : !handoff ? (
            <div className="ops-empty">
              <strong>{handoffError ?? "Snapshot belum dimuat"}</strong>
              <button type="button" className="primary" disabled={busyKey !== null || handoffLoading} onClick={handleRefreshHandoff}>
                Muat snapshot sekarang
              </button>
            </div>
          ) : (
            <div className="ops-handoff">
              <div className="ops-handoff-grid">
                <div className="ops-handoff-tile">
                  <span>Saldo kas terverifikasi</span>
                  <strong>{formatRupiah(handoff.finance.balance)}</strong>
                  <small>{handoff.finance.budgets.length} anggaran · {handoff.finance.status_counts.APPROVED ?? 0} transaksi disetujui</small>
                </div>
                <div className="ops-handoff-tile">
                  <span>Sub-event &amp; Event Hub</span>
                  <strong>{handoff.sub_events.length} sub-event</strong>
                  <small>{handoff.docs.length} tautan vault Drive/Sheets/Canva</small>
                </div>
                <div className="ops-handoff-tile">
                  <span>Koordinasi lintas divisi</span>
                  <strong>
                    {handoff.ops.forda.length} Forda · {handoff.ops.permits.length} izin · {handoff.ops.sponsors.length} sponsor
                  </strong>
                  <small>{handoff.feed.total_items} pengumuman · {handoff.feed.total_acks} konfirmasi pos</small>
                </div>
                <div className="ops-handoff-tile">
                  <span>Request lintas divisi</span>
                  <strong>
                    {handoff.requests_summary?.completed_incoming ?? 0}/{handoff.requests_summary?.total_incoming ?? 0} selesai
                  </strong>
                  <small>
                    {handoff.requests_summary?.total_incoming ?? 0} masuk · {handoff.requests_summary?.revised_incoming ?? 0} revisi
                  </small>
                </div>
                <div className="ops-handoff-tile">
                  <span>Rapat &amp; kehadiran</span>
                  <strong>{handoff.meetings_summary?.total_meetings ?? 0} sesi rapat</strong>
                  <small>
                    {(handoff.meetings_summary?.total_attendances ?? 0).toLocaleString("id-ID")} total kehadiran tercatat
                  </small>
                </div>
              </div>

              <div className="ops-handoff-actions">
                <button
                  type="button"
                  className="primary"
                  onClick={() =>
                    downloadBlob(
                      handoffMarkdown,
                      buildHandoffFilename(handoff.workspace.name, "md"),
                      "text/markdown;charset=utf-8",
                    )
                  }
                >
                  Unduh Handbook Estafet (.md)
                </button>
                <button
                  type="button"
                  className="secondary"
                  onClick={() =>
                    downloadBlob(
                      JSON.stringify(handoff, null, 2),
                      buildHandoffFilename(handoff.workspace.name, "json"),
                      "application/json;charset=utf-8",
                    )
                  }
                >
                  Unduh Arsip Data (.json)
                </button>
                <button type="button" className="secondary" onClick={handleCopyMarkdown}>
                  Salin Markdown
                </button>
              </div>

              <details className="ops-preview">
                <summary>Pratinjau Handbook Estafet (Markdown)</summary>
                <pre className="ops-preview-code">{handoffMarkdown}</pre>
              </details>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
