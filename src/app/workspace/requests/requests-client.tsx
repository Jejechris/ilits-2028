"use client";

import { useMemo, useState } from "react";
import { orgUnitShortLabels, positionLabels, type OrgUnitType } from "@/modules/access/policy";
import type { FeedFanoutResult } from "@/modules/feed/types";
import {
  bemSignoffSigners,
  computeSlaState,
  evaluateBemSignoffMatrix,
  isValidIsoDate,
  isValidReferenceUrl,
  letterStageLabels,
  letterStages,
  letterTemplateLabels,
  letterTemplateTypes,
  requestCategories,
  requestCategoryLabels,
  requestEventLabels,
  requestKindLabels,
  requestKinds,
  requestPriorities,
  requestPriorityLabels,
  requestStatuses,
  requestStatusLabels,
  slaStateLabels,
  sopPresetTemplates,
  sopTemplatesByCategory,
  subtractBusinessDays,
  type LetterStage,
  type LetterTemplateType,
  type OrgDirectoryUnit,
  type RequestAction,
  type RequestCategory,
  type RequestKind,
  type RequestPriority,
  type ServiceRequestItem,
  type ServiceRequestsListResponse,
  type SignoffMatrix,
  type SlaState,
  type SopChecklistItem,
  type SopPresetTemplate,
  type SpkDetails,
} from "@/modules/requests/types";

type RequestScope = "mine" | "inbox" | "all";

interface CardDraft {
  note: string;
  deliverableUrl: string;
  revisionNote: string;
  resubmitUrl: string;
  resubmitNote: string;
  comment: string;
  confirmCancel: boolean;
  showCompleteForm: boolean;
  showRevisionForm: boolean;
  showLetterForm: boolean;
  letterNumber: string;
  recipientName: string;
  letterStage: LetterStage;
  letterTemplateType: LetterTemplateType | "";
  signoffMatrix: SignoffMatrix;
  draftDocUrl: string;
  signedDocUrl: string;
  letterNote: string;
}

const EMPTY_SIGNOFF_MATRIX: SignoffMatrix = {
  ketupel_signed: false,
  menlu_signed: false,
  menko_signed: false,
  presbem_signed: false,
};

const EMPTY_DRAFT: CardDraft = {
  note: "",
  deliverableUrl: "",
  revisionNote: "",
  resubmitUrl: "",
  resubmitNote: "",
  comment: "",
  confirmCancel: false,
  showCompleteForm: false,
  showRevisionForm: false,
  showLetterForm: false,
  letterNumber: "",
  recipientName: "",
  letterStage: "DRAFT",
  letterTemplateType: "",
  signoffMatrix: { ...EMPTY_SIGNOFF_MATRIX },
  draftDocUrl: "",
  signedDocUrl: "",
  letterNote: "",
};

const CLIENT_WA_TARGET_PATTERN = /^(?:\+?[0-9 -]{8,20}|[0-9-]{8,30}@g\.us)$/;

function isValidClientWhatsappTarget(raw: string): boolean {
  if (/[\r\n,]/.test(raw)) return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 64) return false;
  if (!CLIENT_WA_TARGET_PATTERN.test(trimmed)) return false;
  return trimmed.replace(/\D/g, "").length >= 8;
}

function buildChecklistForCategory(cat: RequestCategory): SopChecklistItem[] {
  return sopTemplatesByCategory[cat].checklist.map((item) => ({
    key: item.key,
    label: item.label,
    checked: false,
    required: item.required,
    detail: "",
  }));
}

function getTodayJakartaIso(): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Jakarta",
    }).format(new Date());
  } catch {
    return new Date().toISOString().slice(0, 10);
  }
}

function resolveSlaState(req: ServiceRequestItem, todayIso: string): SlaState {
  if (req.sla_state) return req.sla_state;
  return computeSlaState(req.status, req.due_date, todayIso);
}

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

function formatDueDateWithDay(isoDate: string): string {
  try {
    return new Intl.DateTimeFormat("id-ID", {
      weekday: "long",
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    }).format(new Date(`${isoDate}T00:00:00Z`));
  } catch {
    return isoDate;
  }
}

function isLetterOrSpkKind(kind: RequestKind | undefined): boolean {
  return kind === "SPK_PANITIA" || kind === "PERSURATAN_BIROKRASI";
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

function getLatestRevisionNote(req: ServiceRequestItem): string | null {
  for (let i = req.events.length - 1; i >= 0; i -= 1) {
    const ev = req.events[i];
    if (ev.event_type === "REVISION_REQUESTED" && ev.note?.trim()) {
      return ev.note.trim();
    }
  }
  return null;
}

function formatWaFeedbackSuffix(waNotification?: FeedFanoutResult | null): string {
  if (!waNotification) return "";
  if (waNotification.status === "SENT") {
    return " Notifikasi WA Fonnte terkirim.";
  }
  if (waNotification.status === "FAILED") {
    return ` Notifikasi WA Fonnte belum terkirim (${waNotification.detail}).`;
  }
  return "";
}

export function RequestsClient({
  currentUserId,
  initialData,
  initialSourceWorkspaceId,
  initialTitle = "",
  initialDescription = "",
  initialCategory = null,
  fonnteConfigured,
  fonnteDefaultTargetSet,
}: {
  currentUserId: string;
  initialData: ServiceRequestsListResponse;
  initialSourceWorkspaceId: string;
  initialTitle?: string;
  initialDescription?: string;
  initialCategory?: RequestCategory | null;
  fonnteConfigured: boolean;
  fonnteDefaultTargetSet: boolean;
}) {
  const hasMeetingPrefill = Boolean(initialTitle.trim() || initialDescription.trim());
  const startingCategory: RequestCategory = initialCategory ?? "DESAIN";

  const [data, setData] = useState<ServiceRequestsListResponse>(initialData);
  const [loadedScope, setLoadedScope] = useState<RequestScope>("all");
  const [activeTab, setActiveTab] = useState<RequestScope>(() => resolveInitialTab(initialData));
  const [statusFilter, setStatusFilter] = useState<string>("");
  const [targetFilter, setTargetFilter] = useState<string>("");
  const [kindFilter, setKindFilter] = useState<string>("");
  const [slaOnly, setSlaOnly] = useState(false);
  const [loading, setLoading] = useState(false);
  const [globalNotice, setGlobalNotice] = useState<{ kind: "success" | "error"; text: string } | null>(null);

  // Form Buat Request Baru
  const defaultSourceId = pickInitialSourceId(initialData.my_workspaces, initialSourceWorkspaceId);
  const [composerOpen, setComposerOpen] = useState<boolean>(hasMeetingPrefill);
  const [activePresetKey, setActivePresetKey] = useState<string>("");
  const [targetWorkspaceId, setTargetWorkspaceId] = useState<string>(() =>
    pickInitialTargetId(initialData.units, defaultSourceId),
  );
  const [sourceWorkspaceId, setSourceWorkspaceId] = useState<string>(defaultSourceId);
  const [category, setCategory] = useState<RequestCategory>(startingCategory);
  const [requestKind, setRequestKind] = useState<RequestKind>(
    startingCategory === "SURAT" ? "PERSURATAN_BIROKRASI" : startingCategory === "DESAIN" ? "BRIEF_DESAIN" : "GENERAL",
  );
  const [priority, setPriority] = useState<RequestPriority>("NORMAL");
  const [title, setTitle] = useState<string>(initialTitle);
  const [description, setDescription] = useState<string>(initialDescription);
  const [dueDate, setDueDate] = useState("");
  const [targetEventDate, setTargetEventDate] = useState("");
  const [leadTimeBusinessDays, setLeadTimeBusinessDays] = useState<string>("10");
  const [excludeWeekends, setExcludeWeekends] = useState<boolean>(true);
  const [letterNumber, setLetterNumber] = useState("");
  const [recipientName, setRecipientName] = useState("");
  const [letterStage, setLetterStage] = useState<LetterStage>("DRAFT");
  const [letterTemplateType, setLetterTemplateType] = useState<LetterTemplateType | "">("");
  const [signoffMatrix, setSignoffMatrix] = useState<SignoffMatrix>({ ...EMPTY_SIGNOFF_MATRIX });
  const [draftDocUrl, setDraftDocUrl] = useState("");
  const [signedDocUrl, setSignedDocUrl] = useState("");
  const [spkNrp, setSpkNrp] = useState("");
  const [spkDepartment, setSpkDepartment] = useState("");
  const [spkEventName, setSpkEventName] = useState("");
  const [spkEventTime, setSpkEventTime] = useState("");
  const [spkExcuseReason, setSpkExcuseReason] = useState("");
  const [briefUrl, setBriefUrl] = useState("");
  const [sopChecklist, setSopChecklist] = useState<SopChecklistItem[]>(() =>
    buildChecklistForCategory(startingCategory),
  );
  const [maxRevisions, setMaxRevisions] = useState<number>(
    () => sopTemplatesByCategory[startingCategory].defaultMaxRevisions,
  );
  const [whatsappTarget, setWhatsappTarget] = useState("");
  const [notifyWhatsapp, setNotifyWhatsapp] = useState(true);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  // Per-card interactive draft & busy states
  const [drafts, setDrafts] = useState<Record<string, CardDraft>>({});
  const [busyIds, setBusyIds] = useState<Set<string>>(() => new Set());
  const [cardNotice, setCardNotice] = useState<Record<string, { kind: "success" | "error"; text: string }>>({});

  const todayIso = useMemo(() => getTodayJakartaIso(), []);
  const currentSopTemplate = sopTemplatesByCategory[category];
  const sopTemplateByKey = useMemo(
    () => new Map(currentSopTemplate.checklist.map((item) => [item.key, item])),
    [currentSopTemplate],
  );
  const { requiredSopTotal, requiredSopDone } = useMemo(() => {
    let total = 0;
    let done = 0;
    for (const item of sopChecklist) {
      if (item.required) {
        total += 1;
        if (item.checked) done += 1;
      }
    }
    return { requiredSopTotal: total, requiredSopDone: done };
  }, [sopChecklist]);

  const groupedUnits = useMemo(() => groupUnitsByType(data.units), [data.units]);
  const unitsById = useMemo(
    () => new Map(data.units.map((u) => [u.id, u])),
    [data.units],
  );
  const memberUnitIds = useMemo(
    () => new Set(data.units.filter((u) => u.is_member).map((u) => u.id)),
    [data.units],
  );
  const selectedTargetUnit = useMemo(
    () => (targetWorkspaceId ? (unitsById.get(targetWorkspaceId) ?? null) : null),
    [unitsById, targetWorkspaceId],
  );

  const slaAlertCount = data.counts.sla_alert ?? 0;
  const persuratanSpkCount = data.counts.persuratan_spk ?? 0;

  const computedDeadlinePreview = useMemo(() => {
    const cleanTarget = targetEventDate.trim();
    const cleanLead = leadTimeBusinessDays.trim();
    if (!cleanTarget || !/^\d{1,3}$/.test(cleanLead)) return null;
    const days = Number(cleanLead);
    if (days < 0 || days > 120) return null;
    return subtractBusinessDays(cleanTarget, days, excludeWeekends);
  }, [targetEventDate, leadTimeBusinessDays, excludeWeekends]);

  // Jika data saat ini berasal dari SSR `scope=all`, saring di sisi klien agar sesuai tab awal tanpa fetch ganda saat mount.
  const visibleRequests = useMemo(() => {
    return data.requests.filter((req) => {
      if (loadedScope === "all") {
        if (activeTab === "mine" && req.requester_id !== currentUserId) return false;
        if (activeTab === "inbox" && !memberUnitIds.has(req.target_workspace_id)) return false;
      }
      if (statusFilter && req.status !== statusFilter) return false;
      if (targetFilter && req.target_workspace_id !== targetFilter) return false;
      if (kindFilter) {
        const currentKind = req.request_kind ?? "GENERAL";
        if (kindFilter === "PERSURATAN_SPK") {
          if (!isLetterOrSpkKind(currentKind)) return false;
        } else if (currentKind !== kindFilter) {
          return false;
        }
      }
      if (slaOnly) {
        const sla = resolveSlaState(req, todayIso);
        if (sla !== "OVERDUE" && sla !== "DUE_SOON") return false;
      }
      return true;
    });
  }, [data.requests, loadedScope, activeTab, currentUserId, memberUnitIds, statusFilter, targetFilter, kindFilter, slaOnly, todayIso]);

  function getDraft(requestId: string): CardDraft {
    return drafts[requestId] ?? EMPTY_DRAFT;
  }

  function updateDraft(requestId: string, patch: Partial<CardDraft>) {
    setDrafts((prev) => ({
      ...prev,
      [requestId]: { ...(prev[requestId] ?? EMPTY_DRAFT), ...patch },
    }));
  }

  function openLetterDrawer(req: ServiceRequestItem) {
    const existing = getDraft(req.id);
    if (existing.showLetterForm) {
      updateDraft(req.id, { showLetterForm: false });
      return;
    }
    updateDraft(req.id, {
      showLetterForm: true,
      letterNumber: req.letter_number ?? "",
      recipientName: req.recipient_name ?? "",
      letterStage: req.letter_stage ?? "DRAFT",
      letterTemplateType: req.letter_template_type ?? "",
      signoffMatrix: {
        ketupel_signed: req.signoff_matrix?.ketupel_signed === true,
        menlu_signed: req.signoff_matrix?.menlu_signed === true,
        menko_signed: req.signoff_matrix?.menko_signed === true,
        presbem_signed: req.signoff_matrix?.presbem_signed === true,
      },
      draftDocUrl: req.draft_doc_url ?? "",
      signedDocUrl: req.signed_doc_url ?? "",
      letterNote: "",
    });
  }

  function applySopPreset(preset: SopPresetTemplate) {
    setActivePresetKey(preset.key);
    setCategory(preset.category);
    setRequestKind(preset.requestKind);
    setPriority(preset.defaultPriority);
    setLeadTimeBusinessDays(String(preset.leadTimeBusinessDays));
    setExcludeWeekends(preset.excludeWeekends);
    setSopChecklist(buildChecklistForCategory(preset.category));
    setMaxRevisions(sopTemplatesByCategory[preset.category].defaultMaxRevisions);
    if (!title.trim()) {
      setTitle(preset.suggestedTitle);
    }
    if (!description.trim()) {
      setDescription(preset.descriptionHint);
    }
    if (targetEventDate.trim()) {
      const nextDeadline = subtractBusinessDays(
        targetEventDate.trim(),
        preset.leadTimeBusinessDays,
        preset.excludeWeekends,
      );
      if (nextDeadline) setDueDate(nextDeadline);
    }
    setCreateError(null);
  }

  function handleCategoryChange(nextCategory: RequestCategory) {
    setCategory(nextCategory);
    setActivePresetKey("");
    setSopChecklist(buildChecklistForCategory(nextCategory));
    setMaxRevisions(sopTemplatesByCategory[nextCategory].defaultMaxRevisions);
    if (nextCategory === "SURAT" && !isLetterOrSpkKind(requestKind)) {
      setRequestKind("PERSURATAN_BIROKRASI");
    } else if (nextCategory === "DESAIN" && requestKind === "GENERAL") {
      setRequestKind("BRIEF_DESAIN");
    } else if (nextCategory === "LOGISTIK" && requestKind === "GENERAL") {
      setRequestKind("LOGISTIK_VENUE");
    }
    setCreateError(null);
  }

  function toggleChecklistItem(key: string) {
    setSopChecklist((prev) =>
      prev.map((item) => (item.key === key ? { ...item, checked: !item.checked } : item)),
    );
  }

  function updateChecklistDetail(key: string, value: string) {
    setSopChecklist((prev) =>
      prev.map((item) =>
        item.key === key
          ? { ...item, detail: value, checked: value.trim().length > 0 ? true : item.checked }
          : item,
      ),
    );
  }

  async function fetchRequests(
    nextScope: RequestScope,
    nextStatus: string,
    nextTarget: string,
    nextKind: string = kindFilter,
    options?: { silentError?: boolean },
  ): Promise<boolean> {
    setLoading(true);
    try {
      const params = new URLSearchParams({ scope: nextScope });
      if (nextStatus) params.set("status", nextStatus);
      if (nextTarget) params.set("targetWorkspace", nextTarget);
      if (nextKind) params.set("requestKind", nextKind);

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
    void fetchRequests(nextTab, statusFilter, targetFilter, kindFilter);
  }

  function handleStatusFilterChange(nextStatus: string) {
    setStatusFilter(nextStatus);
    void fetchRequests(activeTab, nextStatus, targetFilter, kindFilter);
  }

  function handleTargetFilterChange(nextTarget: string) {
    setTargetFilter(nextTarget);
    void fetchRequests(activeTab, statusFilter, nextTarget, kindFilter);
  }

  function handleKindFilterChange(nextKind: string) {
    setKindFilter(nextKind);
    void fetchRequests(activeTab, statusFilter, targetFilter, nextKind);
  }

  function handleResetFilters() {
    setStatusFilter("");
    setTargetFilter("");
    setKindFilter("");
    setSlaOnly(false);
    void fetchRequests(activeTab, "", "", "");
  }

  async function handleCreateSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setCreateError(null);
    setGlobalNotice(null);

    const cleanTitle = title.trim();
    const cleanDesc = description.trim();
    const cleanDue = dueDate.trim();
    const cleanTargetEvent = targetEventDate.trim();
    const cleanLeadRaw = leadTimeBusinessDays.trim();
    const cleanBrief = briefUrl.trim();
    const cleanDraftDoc = draftDocUrl.trim();
    const cleanSignedDoc = signedDocUrl.trim();
    const cleanWaTarget = whatsappTarget.trim();

    if (!targetWorkspaceId) {
      setCreateError("Pilih Divisi atau Sub-Divisi tujuan terlebih dahulu.");
      return;
    }

    const uncheckedRequired = sopChecklist.filter((item) => item.required && !item.checked);
    if (uncheckedRequired.length > 0) {
      setCreateError(
        `Checklist SOP wajib belum lengkap: centang seluruh ${uncheckedRequired.length} butir bertanda Wajib sebelum mengirim request.`,
      );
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
    if (cleanTargetEvent && !isValidIsoDate(cleanTargetEvent)) {
      setCreateError("Format tanggal target acara harus tanggal yang valid (YYYY-MM-DD).");
      return;
    }
    let parsedLeadDays: number | null = null;
    if (cleanLeadRaw) {
      if (!/^\d{1,3}$/.test(cleanLeadRaw) || Number(cleanLeadRaw) > 120) {
        setCreateError("Lead time hari kerja harus berupa angka bulat antara 0 dan 120.");
        return;
      }
      parsedLeadDays = Number(cleanLeadRaw);
    }
    if (cleanBrief && !isValidReferenceUrl(cleanBrief)) {
      setCreateError(
        "Tautan brief/referensi hanya menerima tautan HTTPS dari Google Drive, Google Docs, atau Canva.",
      );
      return;
    }
    if (cleanDraftDoc && !isValidReferenceUrl(cleanDraftDoc)) {
      setCreateError(
        "Tautan draf surat hanya menerima tautan HTTPS dari Google Drive, Google Docs, atau Canva.",
      );
      return;
    }
    if (cleanSignedDoc && !isValidReferenceUrl(cleanSignedDoc)) {
      setCreateError(
        "Tautan surat ACC/TTD hanya menerima tautan HTTPS dari Google Drive, Google Docs, atau Canva.",
      );
      return;
    }
    if (cleanWaTarget && !isValidClientWhatsappTarget(whatsappTarget)) {
      setCreateError(
        "Target nomor/grup WA tidak valid. Gunakan format nomor (mis. 081234567890 / 62812...) atau ID grup (@g.us).",
      );
      return;
    }

    const spkDetailsPayload: SpkDetails = requestKind === "SPK_PANITIA"
      ? {
          ...(spkNrp.trim() ? { nrp: spkNrp.trim() } : {}),
          ...(spkDepartment.trim() ? { department: spkDepartment.trim() } : {}),
          ...(spkEventName.trim() ? { event_name: spkEventName.trim() } : {}),
          ...(spkEventTime.trim() ? { event_time: spkEventTime.trim() } : {}),
          ...(spkExcuseReason.trim() ? { excuse_reason: spkExcuseReason.trim() } : {}),
        }
      : {};

    const preparedChecklist: SopChecklistItem[] = sopChecklist.map((item) => {
      const trimmedDetail = item.detail?.trim();
      return {
        key: item.key,
        label: item.label,
        checked: item.checked,
        required: Boolean(item.required),
        ...(trimmedDetail ? { detail: trimmedDetail.slice(0, 300) } : {}),
      };
    });

    setCreating(true);
    try {
      const res = await fetch("/api/requests", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetWorkspaceId,
          sourceWorkspaceId: sourceWorkspaceId || null,
          category,
          requestKind,
          priority,
          title: cleanTitle,
          description: cleanDesc,
          dueDate: cleanDue || computedDeadlinePreview || null,
          targetEventDate: cleanTargetEvent || null,
          leadTimeBusinessDays: cleanTargetEvent ? parsedLeadDays : null,
          excludeWeekends,
          letterNumber: isLetterOrSpkKind(requestKind) ? (letterNumber.trim() || null) : null,
          recipientName: isLetterOrSpkKind(requestKind) ? (recipientName.trim() || null) : null,
          letterStage: isLetterOrSpkKind(requestKind) ? letterStage : null,
          letterTemplateType: isLetterOrSpkKind(requestKind)
            ? (letterTemplateType || (requestKind === "SPK_PANITIA" ? "SPK_PANITIA" : null))
            : null,
          signoffMatrix: requestKind === "PERSURATAN_BIROKRASI" ? signoffMatrix : null,
          draftDocUrl: isLetterOrSpkKind(requestKind) ? (cleanDraftDoc || null) : null,
          signedDocUrl: isLetterOrSpkKind(requestKind) ? (cleanSignedDoc || null) : null,
          spkDetails: spkDetailsPayload,
          briefUrl: cleanBrief || null,
          sopChecklist: preparedChecklist,
          maxRevisions,
          whatsappTarget: cleanWaTarget || null,
          notifyWhatsapp,
        }),
      });

      const payload = (await res.json().catch(() => ({}))) as {
        id?: string;
        waNotification?: FeedFanoutResult;
        error?: string;
      };
      if (!res.ok) {
        setCreateError(payload.error || "Request lintas divisi gagal dikirim.");
        return;
      }

      setTitle("");
      setDescription("");
      setDueDate("");
      setTargetEventDate("");
      setLeadTimeBusinessDays("10");
      setExcludeWeekends(true);
      setActivePresetKey("");
      setLetterNumber("");
      setRecipientName("");
      setLetterStage("DRAFT");
      setLetterTemplateType("");
      setSignoffMatrix({ ...EMPTY_SIGNOFF_MATRIX });
      setDraftDocUrl("");
      setSignedDocUrl("");
      setSpkNrp("");
      setSpkDepartment("");
      setSpkEventName("");
      setSpkEventTime("");
      setSpkExcuseReason("");
      setBriefUrl("");
      setCategory("DESAIN");
      setRequestKind("BRIEF_DESAIN");
      setPriority("NORMAL");
      setSopChecklist(buildChecklistForCategory("DESAIN"));
      setMaxRevisions(sopTemplatesByCategory.DESAIN.defaultMaxRevisions);
      setWhatsappTarget("");
      setNotifyWhatsapp(true);
      setComposerOpen(false);
      setStatusFilter("");
      setTargetFilter("");
      setKindFilter("");
      setSlaOnly(false);

      const nextScope: RequestScope = activeTab === "all" && data.is_executive ? "all" : "mine";
      setActiveTab(nextScope);
      const baseSuccess = selectedTargetUnit
        ? `Request berhasil dikirim ke ${selectedTargetUnit.name} dan menunggu approval pimpinan unit tujuan.`
        : "Request lintas divisi berhasil dikirim.";
      setGlobalNotice({
        kind: "success",
        text: `${baseSuccess}${formatWaFeedbackSuffix(payload.waNotification)}`,
      });
      await fetchRequests(nextScope, "", "", "", { silentError: true });
    } catch {
      setCreateError("Koneksi gagal saat mengirim request baru.");
    } finally {
      setCreating(false);
    }
  }

  async function runTransition(
    req: ServiceRequestItem,
    action: RequestAction,
    options?: {
      note?: string;
      deliverableUrl?: string;
      meta?: {
        letterNumber?: string;
        recipientName?: string;
        letterStage?: LetterStage;
        letterTemplateType?: LetterTemplateType | "";
        signoffMatrix?: SignoffMatrix;
        draftDocUrl?: string;
        signedDocUrl?: string;
      };
    },
  ) {
    if (busyIds.has(req.id)) return;
    setCardNotice((prev) => {
      const next = { ...prev };
      delete next[req.id];
      return next;
    });

    const cleanNote = (options?.note ?? "").trim();
    const cleanDeliverable = (options?.deliverableUrl ?? "").trim();
    const meta = options?.meta;

    if (action === "REJECT" && !cleanNote) {
      setCardNotice((prev) => ({
        ...prev,
        [req.id]: { kind: "error", text: "Isi alasan penolakan terlebih dahulu sebelum menolak request." },
      }));
      return;
    }
    if (action === "REQUEST_REVISION" && !cleanNote) {
      setCardNotice((prev) => ({
        ...prev,
        [req.id]: {
          kind: "error",
          text: "Tuliskan detail poin revisi secara spesifik sebelum mengirim permintaan revisi.",
        },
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
    if (meta?.draftDocUrl?.trim() && !isValidReferenceUrl(meta.draftDocUrl.trim())) {
      setCardNotice((prev) => ({
        ...prev,
        [req.id]: {
          kind: "error",
          text: "Tautan draf surat harus menggunakan HTTPS Google Drive, Google Docs, atau Canva.",
        },
      }));
      return;
    }
    if (meta?.signedDocUrl?.trim() && !isValidReferenceUrl(meta.signedDocUrl.trim())) {
      setCardNotice((prev) => ({
        ...prev,
        [req.id]: {
          kind: "error",
          text: "Tautan surat ACC/TTD harus menggunakan HTTPS Google Drive, Google Docs, atau Canva.",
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
          ...(meta ? { meta } : {}),
        }),
      });
      const payload = (await res.json().catch(() => ({}))) as {
        status?: string;
        waNotification?: FeedFanoutResult;
        error?: string;
      };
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
        REQUEST_REVISION: "Permintaan revisi SOP dikirim ke divisi tujuan.",
        RESUBMIT: "Hasil revisi dikirim ulang dan status kembali Sedang Dikerjakan.",
        COMPLETE: "Request ditandai Selesai dan diserahkan ke pemohon.",
        CANCEL: "Request berhasil dibatalkan.",
        COMMENT: "Catatan diskusi berhasil ditambahkan.",
        UPDATE_LETTER: "Metadata berkas surat / SPK berhasil diperbarui.",
      };

      const prevDraft = getDraft(req.id);
      updateDraft(req.id, {
        note: action === "COMMENT" || action === "REQUEST_REVISION" || action === "RESUBMIT" ? prevDraft.note : "",
        deliverableUrl: action === "COMPLETE" ? "" : prevDraft.deliverableUrl,
        revisionNote: action === "REQUEST_REVISION" ? "" : prevDraft.revisionNote,
        resubmitUrl: action === "RESUBMIT" || action === "COMPLETE" ? "" : prevDraft.resubmitUrl,
        resubmitNote: action === "RESUBMIT" || action === "COMPLETE" ? "" : prevDraft.resubmitNote,
        comment: action === "COMMENT" ? "" : prevDraft.comment,
        confirmCancel: false,
        showCompleteForm: false,
        showRevisionForm: action === "REQUEST_REVISION" ? false : prevDraft.showRevisionForm,
        showLetterForm: action === "UPDATE_LETTER" ? false : prevDraft.showLetterForm,
        letterNote: action === "UPDATE_LETTER" ? "" : prevDraft.letterNote,
      });

      setCardNotice((prev) => ({
        ...prev,
        [req.id]: {
          kind: "success",
          text: `${successMessage[action]}${formatWaFeedbackSuffix(payload.waNotification)}`,
        },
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
      await fetchRequests(activeTab, statusFilter, targetFilter, kindFilter, { silentError: true });
    }
  }

  const hasFilters = Boolean(statusFilter || targetFilter || kindFilter || slaOnly);
  const canCreate = data.units.length > 0;

  return (
    <div className="requests-shell">
      {/* Ringkasan Cepat */}
      <section aria-label="Ringkasan antrean request lintas divisi" className="req-summary-grid stagger-children">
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

      {/* Tab Ruang Kerja + Status Fonnte WA + Filter */}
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

        {/* Status Chip Notifikasi WA Fonnte 1-Arah */}
        <div className="req-fonnte-strip" data-configured={fonnteConfigured ? "true" : "false"}>
          <span className="req-fonnte-chip">
            <span className="req-fonnte-dot" aria-hidden="true" />
            <strong>
              {fonnteConfigured
                ? "Notifikasi WA Fonnte: Aktif otomatis"
                : "Notifikasi WA Fonnte: Siap pakai (pasang FONNTE_TOKEN di Vercel)"}
            </strong>
          </span>
          <span className="req-fonnte-note">
            {fonnteConfigured
              ? fonnteDefaultTargetSet
                ? "Target grup default aktif · pesan searah dikirim saat request masuk, disetujui, revisi, atau selesai."
                : "Token aktif · isi nomor/grup WA divisi pada form agar pesan searah terkirim otomatis."
              : "Alur SOP & revisi tetap berjalan penuh di web; notifikasi WA searah langsung aktif setelah token dipasang."}
          </span>
        </div>

        {activeTab === "all" && data.is_executive && (
          <aside className="req-exec-banner" aria-label="Kebijakan wewenang approval eksekutif">
            <span className="req-exec-dot" aria-hidden="true" />
            <p>
              <strong>Mode Pantauan Eksekutif (PO &amp; BPH):</strong> Anda dapat memantau seluruh request antar-divisi,
              memberi catatan diskusi, atau meminta revisi SOP. Wewenang <strong>Setujui / Tolak</strong> tetap mutlak
              milik pimpinan divisi atau sub-divisi tujuan terkait.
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
            <div className="req-filter-item">
              <label htmlFor="req-filter-kind" className="req-filter-label">
                Jenis Request
              </label>
              <select
                id="req-filter-kind"
                value={kindFilter}
                onChange={(e) => handleKindFilterChange(e.target.value)}
              >
                <option value="">Semua Jenis</option>
                <option value="PERSURATAN_SPK">Persuratan &amp; SPK ({persuratanSpkCount})</option>
                {requestKinds.map((kind) => (
                  <option key={kind} value={kind}>
                    {requestKindLabels[kind]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="req-filter-actions">
            <button
              type="button"
              className="secondary req-btn-sm req-letter-quick-btn"
              data-active={kindFilter === "PERSURATAN_SPK" ? "true" : "false"}
              aria-pressed={kindFilter === "PERSURATAN_SPK"}
              onClick={() => handleKindFilterChange(kindFilter === "PERSURATAN_SPK" ? "" : "PERSURATAN_SPK")}
            >
              <span>Persuratan &amp; SPK</span>
              <span className="req-sla-quick-count">{persuratanSpkCount}</span>
            </button>
            {slaAlertCount > 0 && (
              <button
                type="button"
                className="secondary req-btn-sm req-sla-quick-btn"
                data-active={slaOnly ? "true" : "false"}
                aria-pressed={slaOnly}
                onClick={() => setSlaOnly((active) => !active)}
              >
                <span>Peringatan SLA</span>
                <span className="req-sla-quick-count">{slaAlertCount}</span>
              </button>
            )}
            {hasFilters && (
              <button type="button" className="secondary req-btn-sm" onClick={handleResetFilters}>
                Reset Filter
              </button>
            )}
            <button
              type="button"
              className="secondary req-btn-sm"
              disabled={loading}
              onClick={() => void fetchRequests(activeTab, statusFilter, targetFilter, kindFilter)}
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
                Lengkapi brief dan checklist SOP kategori agar divisi tujuan dapat langsung meninjau dan memproses tanpa
                bolak-balik.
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

          {hasMeetingPrefill && (
            <div className="req-prefill-banner" role="status">
              <strong>Tersambung dari Notulensi Rapat:</strong> judul &amp; uraian awal telah diisi otomatis. Pastikan
              unit tujuan, kategori, tenggat, dan checklist SOP wajib sudah sesuai sebelum mengirim.
            </div>
          )}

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

            {/* Preset Matriks SOP Lintas Divisi ILITS — 12 Unit Layanan (H-N Hari Kerja) */}
            <fieldset className="req-preset-box">
              <legend className="req-sop-legend">
                Preset Matriks 12 SOP Divisi ILITS (Otomatis H-N Hari Kerja)
              </legend>
              <p className="field-hint">
                Pilih preset SOP divisi tujuan untuk langsung mengisi jenis request, kategori, dan standar lead time hari kerja.
              </p>
              <div className="req-preset-grid">
                {sopPresetTemplates.map((preset) => (
                  <button
                    key={preset.key}
                    type="button"
                    className="req-preset-chip"
                    data-active={activePresetKey === preset.key ? "true" : "false"}
                    aria-pressed={activePresetKey === preset.key}
                    onClick={() => applySopPreset(preset)}
                  >
                    <strong>{preset.label}</strong>
                    <span>{preset.unitHint}</span>
                  </button>
                ))}
              </div>
            </fieldset>

            <div className="req-form-grid-3">
              <div className="field">
                <label htmlFor="req-category">Kategori</label>
                <select
                  id="req-category"
                  value={category}
                  onChange={(e) => handleCategoryChange(e.target.value as RequestCategory)}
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
                <label htmlFor="req-kind">Jenis Request</label>
                <select
                  id="req-kind"
                  value={requestKind}
                  onChange={(e) => setRequestKind(e.target.value as RequestKind)}
                  required
                >
                  {requestKinds.map((kind) => (
                    <option key={kind} value={kind}>
                      {requestKindLabels[kind]}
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
            </div>

            {/* Kalkulator SLA Hari Kerja Deterministik */}
            <fieldset className="req-sla-calc-box">
              <legend className="req-sop-legend">Kalkulator SLA Hari Kerja (Tenggat Mundur SOP)</legend>
              <div className="req-form-grid-3">
                <div className="field">
                  <label htmlFor="req-target-event-date">Tanggal Target Acara / Tayang</label>
                  <input
                    id="req-target-event-date"
                    type="date"
                    value={targetEventDate}
                    onChange={(e) => {
                      const nextDate = e.target.value;
                      setTargetEventDate(nextDate);
                      if (nextDate && /^\d{1,3}$/.test(leadTimeBusinessDays.trim())) {
                        const calc = subtractBusinessDays(nextDate, Number(leadTimeBusinessDays.trim()), excludeWeekends);
                        if (calc) setDueDate(calc);
                      }
                    }}
                  />
                </div>

                <div className="field">
                  <label htmlFor="req-lead-days">Lead Time SOP (Hari)</label>
                  <input
                    id="req-lead-days"
                    type="number"
                    min={0}
                    max={120}
                    value={leadTimeBusinessDays}
                    onChange={(e) => {
                      const nextVal = e.target.value;
                      setLeadTimeBusinessDays(nextVal);
                      if (targetEventDate.trim() && /^\d{1,3}$/.test(nextVal.trim())) {
                        const calc = subtractBusinessDays(targetEventDate.trim(), Number(nextVal.trim()), excludeWeekends);
                        if (calc) setDueDate(calc);
                      }
                    }}
                  />
                </div>

                <div className="field">
                  <label htmlFor="req-due-date">Tenggat Pengajuan / SLA Final</label>
                  <input
                    id="req-due-date"
                    type="date"
                    value={dueDate}
                    onChange={(e) => setDueDate(e.target.value)}
                  />
                </div>
              </div>

              <div className="req-sla-calc-footer">
                <label className="req-sla-weekend-check">
                  <input
                    type="checkbox"
                    checked={excludeWeekends}
                    onChange={(e) => {
                      const nextExclude = e.target.checked;
                      setExcludeWeekends(nextExclude);
                      if (targetEventDate.trim() && /^\d{1,3}$/.test(leadTimeBusinessDays.trim())) {
                        const calc = subtractBusinessDays(targetEventDate.trim(), Number(leadTimeBusinessDays.trim()), nextExclude);
                        if (calc) setDueDate(calc);
                      }
                    }}
                  />
                  <span>Hitung hari kerja saja (kecualikan Sabtu &amp; Minggu)</span>
                </label>

                {computedDeadlinePreview ? (
                  <div className="req-sla-preview" role="status">
                    <span>
                      Batas mundur SOP ({excludeWeekends ? "hari kerja" : "kalender"}):{" "}
                      <strong>{formatDueDateWithDay(computedDeadlinePreview)}</strong>
                    </span>
                    {dueDate !== computedDeadlinePreview && (
                      <button
                        type="button"
                        className="secondary req-btn-sm"
                        onClick={() => setDueDate(computedDeadlinePreview)}
                      >
                        Terapkan ke Tenggat
                      </button>
                    )}
                  </div>
                ) : (
                  <span className="field-hint">
                    Isi tanggal target acara untuk menghitung batas mundur H-{leadTimeBusinessDays || "0"} secara otomatis.
                  </span>
                )}
              </div>
            </fieldset>

            {/* Metadata Persuratan Birokrasi & SPK Panitia */}
            {isLetterOrSpkKind(requestKind) && (
              <fieldset className="req-letter-box">
                <legend className="req-sop-legend">
                  Metadata {requestKind === "SPK_PANITIA" ? "SPK Panitia (Izin Kuliah / LKMM)" : "Persuratan Birokrasi"}
                </legend>
                <div className="req-form-grid-3">
                  <div className="field">
                    <label htmlFor="req-letter-number">Nomor Surat (opsional)</label>
                    <input
                      id="req-letter-number"
                      type="text"
                      value={letterNumber}
                      onChange={(e) => setLetterNumber(e.target.value)}
                      maxLength={120}
                      placeholder="Mis. 042/A/ILITS-2028/I/2027"
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="req-recipient-name">Penerima / Instansi Tujuan</label>
                    <input
                      id="req-recipient-name"
                      type="text"
                      value={recipientName}
                      onChange={(e) => setRecipientName(e.target.value)}
                      maxLength={160}
                      placeholder="Mis. Kaprodi Teknik Informatika ITS / Dirmawa"
                    />
                  </div>
                  <div className="field">
                    <label htmlFor="req-letter-stage">Tahap Berkas Surat</label>
                    <select
                      id="req-letter-stage"
                      value={letterStage}
                      onChange={(e) => setLetterStage(e.target.value as LetterStage)}
                    >
                      {letterStages.map((stage) => (
                        <option key={stage} value={stage}>
                          {letterStageLabels[stage]}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div className="req-form-grid-2">
                  <div className="field">
                    <label htmlFor="req-letter-template">Jenis Surat Resmi</label>
                    <select
                      id="req-letter-template"
                      value={letterTemplateType}
                      onChange={(e) => setLetterTemplateType(e.target.value as LetterTemplateType | "")}
                    >
                      <option value="">Pilih jenis surat resmi (opsional)...</option>
                      {letterTemplateTypes.map((tpl) => (
                        <option key={tpl} value={tpl}>
                          {letterTemplateLabels[tpl]}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor="req-draft-doc-url">Tautan Draf Surat (Google Drive/Docs/Canva)</label>
                    <input
                      id="req-draft-doc-url"
                      type="url"
                      value={draftDocUrl}
                      onChange={(e) => setDraftDocUrl(e.target.value)}
                      maxLength={500}
                      placeholder="https://docs.google.com/document/d/..."
                    />
                  </div>
                </div>

                <div className="field">
                  <label htmlFor="req-signed-doc-url">Tautan Surat ACC / TTD (opsional)</label>
                  <input
                    id="req-signed-doc-url"
                    type="url"
                    value={signedDocUrl}
                    onChange={(e) => setSignedDocUrl(e.target.value)}
                    maxLength={500}
                    placeholder="https://drive.google.com/file/d/..."
                  />
                </div>

                {requestKind === "PERSURATAN_BIROKRASI" && (() => {
                  const evalMatrix = evaluateBemSignoffMatrix(signoffMatrix);
                  return (
                    <div className="req-signoff-box">
                      <div className="req-signoff-head">
                        <strong>Pelacakan 4 Tanda Tangan Berjenjang BEM ITS</strong>
                        <span
                          className="req-signoff-count"
                          data-complete={evalMatrix.complete ? "true" : "false"}
                        >
                          {evalMatrix.signedCount}/{evalMatrix.totalRequired} TTD
                        </span>
                      </div>
                      <div className="req-signoff-checks">
                        {bemSignoffSigners.map((signer) => (
                          <label key={signer.key} className="req-signoff-pill">
                            <input
                              type="checkbox"
                              checked={Boolean(signoffMatrix[signer.key])}
                              onChange={(e) =>
                                setSignoffMatrix((prev) => ({
                                  ...prev,
                                  [signer.key]: e.target.checked,
                                }))
                              }
                            />
                            <span>{signer.label}</span>
                          </label>
                        ))}
                      </div>
                      {letterStage === "ACC_TTD" && !evalMatrix.complete && (
                        <p className="req-signoff-warn" role="status">
                          Tahap ACC &amp; TTD masih kurang {evalMatrix.pendingSigners.length} tanda tangan:{" "}
                          <strong>{evalMatrix.pendingSigners.join(", ")}</strong>.
                        </p>
                      )}
                    </div>
                  );
                })()}

                {requestKind === "SPK_PANITIA" && (
                  <div className="req-spk-subgrid">
                    <div className="req-form-grid-2">
                      <div className="field">
                        <label htmlFor="req-spk-nrp">NRP Panitia</label>
                        <input
                          id="req-spk-nrp"
                          type="text"
                          value={spkNrp}
                          onChange={(e) => setSpkNrp(e.target.value)}
                          maxLength={40}
                          placeholder="Mis. 5025261001"
                        />
                      </div>
                      <div className="field">
                        <label htmlFor="req-spk-dept">Departemen / Fakultas</label>
                        <input
                          id="req-spk-dept"
                          type="text"
                          value={spkDepartment}
                          onChange={(e) => setSpkDepartment(e.target.value)}
                          maxLength={120}
                          placeholder="Mis. Teknik Informatika — FTEIC"
                        />
                      </div>
                    </div>
                    <div className="req-form-grid-2">
                      <div className="field">
                        <label htmlFor="req-spk-event">Nama Acara / Agenda Tugas</label>
                        <input
                          id="req-spk-event"
                          type="text"
                          value={spkEventName}
                          onChange={(e) => setSpkEventName(e.target.value)}
                          maxLength={160}
                          placeholder="Mis. Gladi Bersih Central Event / Safari Faculty"
                        />
                      </div>
                      <div className="field">
                        <label htmlFor="req-spk-time">Hari &amp; Jam Penugasan</label>
                        <input
                          id="req-spk-time"
                          type="text"
                          value={spkEventTime}
                          onChange={(e) => setSpkEventTime(e.target.value)}
                          maxLength={120}
                          placeholder="Mis. Jumat, 15 Jan 2027 · 07.00–16.00 WIB"
                        />
                      </div>
                    </div>
                    <div className="field">
                      <label htmlFor="req-spk-reason">Alasan Izin Kuliah / LKMM</label>
                      <input
                        id="req-spk-reason"
                        type="text"
                        value={spkExcuseReason}
                        onChange={(e) => setSpkExcuseReason(e.target.value)}
                        maxLength={400}
                        placeholder="Mis. Bertugas sebagai LO Utama Safari Faculty sehingga izin mata kuliah ..."
                      />
                    </div>
                  </div>
                )}
              </fieldset>
            )}

            {/* Kotak Panduan & Checklist SOP Dinamis per Kategori */}
            <fieldset className="req-sop-box">
              <legend className="req-sop-legend">
                Panduan &amp; Checklist SOP · {requestCategoryLabels[category]}
              </legend>

              <div className="req-sop-meta">
                <span className="req-sop-badge" data-tone="lead">
                  Anjuran Minimal H-{currentSopTemplate.minLeadDays}
                </span>
                <span className="req-sop-badge" data-tone="rev">
                  Batas Revisi Default {currentSopTemplate.defaultMaxRevisions}×
                </span>
                <span
                  className="req-sop-badge"
                  data-tone={requiredSopDone === requiredSopTotal ? "done" : "pending"}
                >
                  Wajib: {requiredSopDone}/{requiredSopTotal} terpenuhi
                </span>
              </div>

              <p className="req-sop-summary">{currentSopTemplate.summary}</p>

              <ul className="req-sop-checklist">
                {sopChecklist.map((item) => {
                  const templateItem = sopTemplateByKey.get(item.key);
                  const checkboxId = `req-sop-check-${category}-${item.key}`;
                  const detailId = `req-sop-detail-${category}-${item.key}`;
                  return (
                    <li
                      key={item.key}
                      className="req-sop-item"
                      data-checked={item.checked ? "true" : "false"}
                    >
                      <label htmlFor={checkboxId} className="req-sop-check-label">
                        <input
                          id={checkboxId}
                          type="checkbox"
                          checked={item.checked}
                          onChange={() => toggleChecklistItem(item.key)}
                        />
                        <span className="req-sop-check-text">{item.label}</span>
                        <span
                          className="req-sop-req-tag"
                          data-required={item.required ? "true" : "false"}
                        >
                          {item.required ? "Wajib" : "Opsional"}
                        </span>
                      </label>

                      {templateItem?.placeholder && (
                        <div className="req-sop-detail-wrap">
                          <label htmlFor={detailId} className="sr-only">
                            Detail untuk {item.label}
                          </label>
                          <input
                            id={detailId}
                            type="text"
                            className="req-sop-detail-input"
                            value={item.detail ?? ""}
                            onChange={(e) => updateChecklistDetail(item.key, e.target.value)}
                            maxLength={300}
                            placeholder={templateItem.placeholder}
                          />
                        </div>
                      )}
                    </li>
                  );
                })}
              </ul>
            </fieldset>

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

            {/* Pengaturan Revisi SOP & Notifikasi WA Fonnte */}
            <div className="req-form-grid-2">
              <div className="field">
                <label htmlFor="req-max-revisions">Batas Putaran Revisi SOP</label>
                <select
                  id="req-max-revisions"
                  value={maxRevisions}
                  onChange={(e) => setMaxRevisions(Number(e.target.value))}
                >
                  {[1, 2, 3, 4, 5].map((count) => (
                    <option key={count} value={count}>
                      {count}× putaran{count === currentSopTemplate.defaultMaxRevisions ? " (Standar SOP)" : ""}
                    </option>
                  ))}
                </select>
                <small className="field-hint">
                  Membatasi putaran revisi agar alur produksi lintas divisi tetap terkendali sesuai SOP.
                </small>
              </div>

              <div className="field">
                <label htmlFor="req-wa-target">Target Nomor / Grup WA Divisi (opsional)</label>
                <input
                  id="req-wa-target"
                  type="text"
                  value={whatsappTarget}
                  onChange={(e) => setWhatsappTarget(e.target.value)}
                  maxLength={64}
                  placeholder="081234567890 atau 1203630xxxx@g.us"
                />
                <small className="field-hint">
                  Kosongkan untuk memakai target default grup divisi (jika tersedia). Pesan dikirim searah via Fonnte.
                </small>
              </div>
            </div>

            <label className="req-wa-toggle">
              <input
                type="checkbox"
                checked={notifyWhatsapp}
                onChange={(e) => setNotifyWhatsapp(e.target.checked)}
              />
              <span>
                Kirim notifikasi WA Fonnte otomatis (1-arah) saat request dibuat dan saat status berubah.
              </span>
            </label>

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
                  : slaOnly
                    ? "Tidak ada request dengan peringatan SLA pada tampilan ini"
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
                  : slaOnly
                    ? "Semua request pada tab ini masih dalam batas waktu aman, atau cek tab lain untuk melihat peringatan SLA."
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
              const slaState = resolveSlaState(req, todayIso);
              const revCount = req.revision_count ?? 0;
              const maxRev = req.max_revisions ?? 2;
              const remainingRevisions = Math.max(0, maxRev - revCount);
              const showRevisionPill = revCount > 0 || req.status === "REVISION_REQUESTED";
              const checklistItems = Array.isArray(req.sop_checklist) ? req.sop_checklist : [];
              const checkedChecklistCount = checklistItems.filter((item) => item.checked).length;
              const latestRevisionNote =
                req.status === "REVISION_REQUESTED" ? getLatestRevisionNote(req) : null;

              const safeBriefUrl =
                req.brief_url && isValidReferenceUrl(req.brief_url) ? req.brief_url : null;
              const safeDeliverableUrl =
                req.deliverable_url && isValidReferenceUrl(req.deliverable_url)
                  ? req.deliverable_url
                  : null;
              const safeDraftDocUrl =
                req.draft_doc_url && isValidReferenceUrl(req.draft_doc_url) ? req.draft_doc_url : null;
              const safeSignedDocUrl =
                req.signed_doc_url && isValidReferenceUrl(req.signed_doc_url) ? req.signed_doc_url : null;
              const reqKind = req.request_kind ?? "GENERAL";
              const isLetterCard = isLetterOrSpkKind(reqKind);
              const spk = req.spk_details ?? null;
              const hasSpkValues = Boolean(
                spk && (spk.nrp || spk.department || spk.event_name || spk.event_time || spk.excuse_reason),
              );
              const hasActionControls = Boolean(
                req.can_approve
                || req.can_work
                || req.can_request_revision
                || req.can_resubmit
                || req.can_update_letter
                || req.can_cancel,
              );

              return (
                <li key={req.id} className="req-list-item cv-auto">
                  <article className="req-card" data-status={req.status} data-sla={slaState}>
                    {/* Meta Header */}
                    <div className="req-card-meta">
                      <span className="req-status-pill" data-status={req.status}>
                        {requestStatusLabels[req.status]}
                      </span>

                      {(slaState === "OVERDUE" || slaState === "DUE_SOON") && (
                        <span className="req-sla-pill" data-sla={slaState}>
                          {slaStateLabels[slaState]}
                        </span>
                      )}

                      {showRevisionPill && (
                        <span
                          className="req-revision-pill"
                          data-at-limit={revCount >= maxRev ? "true" : "false"}
                        >
                          Revisi {revCount}/{maxRev}
                        </span>
                      )}

                      <span className="req-priority-pill" data-priority={req.priority}>
                        Prioritas: {requestPriorityLabels[req.priority]}
                      </span>
                      <span className="req-cat-pill">{requestCategoryLabels[req.category]}</span>
                      {reqKind !== "GENERAL" && (
                        <span className="req-kind-pill" data-kind={reqKind}>
                          {requestKindLabels[reqKind]}
                        </span>
                      )}

                      {req.due_date && (
                        <span
                          className="req-due-pill"
                          data-overdue={slaState === "OVERDUE" ? "true" : "false"}
                          data-soon={slaState === "DUE_SOON" ? "true" : "false"}
                        >
                          Tenggat: {formatDueDate(req.due_date)}
                        </span>
                      )}

                      {req.target_event_date && req.lead_time_business_days != null && (
                        <span className="req-business-sla-pill">
                          Acara {formatDueDate(req.target_event_date)} · H-{req.lead_time_business_days}{" "}
                          {req.exclude_weekends !== false ? "HK" : "Kal"}
                          {req.computed_request_deadline
                            ? ` (Batas ${formatDueDate(req.computed_request_deadline)})`
                            : ""}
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

                    {/* Metadata Persuratan Birokrasi / SPK Panitia */}
                    {isLetterCard && (
                      <div className="req-letter-card" aria-label="Status berkas persuratan dan SPK">
                        <div className="req-letter-card-head">
                          <span className="req-sop-card-title">
                            {reqKind === "SPK_PANITIA" ? "Berkas SPK Panitia" : "Berkas Persuratan Birokrasi"}
                          </span>
                          <div className="req-letter-stepper" aria-label="Tahap surat">
                            {letterStages.map((stage) => (
                              <span
                                key={stage}
                                className="req-letter-step"
                                data-active={(req.letter_stage ?? "DRAFT") === stage ? "true" : "false"}
                                data-passed={
                                  letterStages.indexOf(req.letter_stage ?? "DRAFT") > letterStages.indexOf(stage)
                                    ? "true"
                                    : "false"
                                }
                              >
                                {letterStageLabels[stage]}
                              </span>
                            ))}
                          </div>
                        </div>

                        <dl className="req-letter-meta-grid">
                          <div>
                            <dt>Nomor Surat</dt>
                            <dd><code>{req.letter_number ?? "Belum bernomor"}</code></dd>
                          </div>
                          <div>
                            <dt>Penerima / Instansi</dt>
                            <dd>{req.recipient_name ?? "Belum diisi"}</dd>
                          </div>
                          {req.letter_template_type && (
                            <div>
                              <dt>Jenis Surat Resmi</dt>
                              <dd>{letterTemplateLabels[req.letter_template_type]}</dd>
                            </div>
                          )}
                          {hasSpkValues && spk?.nrp && (
                            <div>
                              <dt>NRP Panitia</dt>
                              <dd><code>{spk.nrp}</code></dd>
                            </div>
                          )}
                          {hasSpkValues && spk?.department && (
                            <div>
                              <dt>Departemen</dt>
                              <dd>{spk.department}</dd>
                            </div>
                          )}
                          {hasSpkValues && spk?.event_name && (
                            <div>
                              <dt>Acara / Penugasan</dt>
                              <dd>{spk.event_name}</dd>
                            </div>
                          )}
                          {hasSpkValues && spk?.event_time && (
                            <div>
                              <dt>Jadwal Tugas</dt>
                              <dd>{spk.event_time}</dd>
                            </div>
                          )}
                          {hasSpkValues && spk?.excuse_reason && (
                            <div className="req-letter-meta-full">
                              <dt>Alasan Izin Kuliah / LKMM</dt>
                              <dd>{spk.excuse_reason}</dd>
                            </div>
                          )}
                        </dl>

                        {reqKind === "PERSURATAN_BIROKRASI" && (() => {
                          const bemEval = evaluateBemSignoffMatrix(req.signoff_matrix);
                          const isAccStage = req.letter_stage === "ACC_TTD";
                          return (
                            <div
                              className="req-signoff-card"
                              data-highlight={isAccStage ? (bemEval.complete ? "done" : "warn") : "neutral"}
                              aria-label="Status 4 tanda tangan berjenjang BEM ITS"
                            >
                              <div className="req-signoff-head">
                                <span className="req-sop-card-title">4 Tanda Tangan Berjenjang BEM ITS</span>
                                <span
                                  className="req-signoff-count"
                                  data-complete={bemEval.complete ? "true" : "false"}
                                >
                                  {bemEval.signedCount}/{bemEval.totalRequired} TTD
                                  {bemEval.complete ? " Lengkap ✓" : ""}
                                </span>
                              </div>
                              <div className="req-signoff-chips">
                                {bemSignoffSigners.map((signer) => {
                                  const signed = req.signoff_matrix?.[signer.key] === true;
                                  return (
                                    <span
                                      key={signer.key}
                                      className="req-signoff-chip"
                                      data-signed={signed ? "true" : "false"}
                                    >
                                      {signed ? "✓ " : "○ "}
                                      {signer.shortLabel}
                                    </span>
                                  );
                                })}
                              </div>
                              {isAccStage && !bemEval.complete && (
                                <p className="req-signoff-warn">
                                  Status ACC TTD belum 4/4 — masih menunggu:{" "}
                                  <strong>{bemEval.pendingSigners.join(", ")}</strong>.
                                </p>
                              )}
                            </div>
                          );
                        })()}

                        {(safeDraftDocUrl || safeSignedDocUrl) && (
                          <div className="req-links-row">
                            {safeDraftDocUrl && (
                              <a
                                href={safeDraftDocUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="req-ext-link"
                              >
                                Draf Surat Drive/Docs ↗
                              </a>
                            )}
                            {safeSignedDocUrl && (
                              <a
                                href={safeSignedDocUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="req-ext-link req-ext-link-deliverable"
                              >
                                ✓ Surat ACC / TTD ↗
                              </a>
                            )}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Ringkasan Checklist SOP */}
                    {checklistItems.length > 0 && (
                      <div className="req-sop-card" aria-label="Ringkasan checklist SOP">
                        <div className="req-sop-card-head">
                          <span className="req-sop-card-title">Checklist SOP</span>
                          <span className="req-sop-card-count">
                            {checkedChecklistCount}/{checklistItems.length} butir SOP terpenuhi
                          </span>
                        </div>
                        <ul className="req-sop-card-list">
                          {checklistItems.map((item) => (
                            <li
                              key={item.key}
                              className="req-sop-card-item"
                              data-checked={item.checked ? "true" : "false"}
                            >
                              <span className="req-sop-mark" aria-hidden="true">
                                {item.checked ? "✓" : "○"}
                              </span>
                              <div className="req-sop-card-item-body">
                                <span className="req-sop-card-label">{item.label}</span>
                                {item.detail && (
                                  <span className="req-sop-card-detail">{item.detail}</span>
                                )}
                              </div>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}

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

                        {req.can_resubmit && (
                          <div className="req-action-block">
                            <span className="req-action-label">
                              Tindak Lanjut Revisi SOP (Putaran {revCount}/{maxRev})
                            </span>

                            {latestRevisionNote && (
                              <div className="req-revision-callout">
                                <strong>Poin revisi diminta:</strong> {latestRevisionNote}
                              </div>
                            )}

                            <div className="req-complete-drawer">
                              <div className="field">
                                <label htmlFor={`req-resubmit-url-${req.id}`}>
                                  Tautan Hasil Revisi Terbaru (opsional, Google Drive / Docs / Canva)
                                </label>
                                <input
                                  id={`req-resubmit-url-${req.id}`}
                                  type="url"
                                  value={draft.resubmitUrl}
                                  onChange={(e) =>
                                    updateDraft(req.id, { resubmitUrl: e.target.value })
                                  }
                                  maxLength={500}
                                  disabled={isBusy}
                                  placeholder="https://www.canva.com/design/... atau https://drive.google.com/..."
                                />
                              </div>
                              <div className="field">
                                <label htmlFor={`req-resubmit-note-${req.id}`}>
                                  Catatan Perubahan Revisi (opsional)
                                </label>
                                <input
                                  id={`req-resubmit-note-${req.id}`}
                                  type="text"
                                  value={draft.resubmitNote}
                                  onChange={(e) =>
                                    updateDraft(req.id, { resubmitNote: e.target.value })
                                  }
                                  maxLength={1000}
                                  disabled={isBusy}
                                  placeholder="Mis. Ukuran logo dan warna teks sudah diperbaiki sesuai catatan."
                                />
                              </div>
                              <div className="req-action-buttons">
                                <button
                                  type="button"
                                  className="primary"
                                  disabled={isBusy}
                                  onClick={() =>
                                    void runTransition(req, "RESUBMIT", {
                                      note: draft.resubmitNote,
                                      deliverableUrl: draft.resubmitUrl,
                                    })
                                  }
                                >
                                  {isBusy ? "Mengirim..." : "Kirim Hasil Revisi"}
                                </button>
                                {req.can_work && (
                                  <button
                                    type="button"
                                    className="primary req-btn-approve"
                                    disabled={isBusy}
                                    onClick={() =>
                                      void runTransition(req, "COMPLETE", {
                                        note: draft.resubmitNote,
                                        deliverableUrl: draft.resubmitUrl,
                                      })
                                    }
                                  >
                                    Tandai Selesai
                                  </button>
                                )}
                              </div>
                            </div>
                          </div>
                        )}

                        {req.can_request_revision && (
                          <div className="req-action-block">
                            <div className="req-action-buttons">
                              <button
                                type="button"
                                className="secondary req-btn-revision"
                                disabled={isBusy}
                                aria-expanded={draft.showRevisionForm}
                                onClick={() =>
                                  updateDraft(req.id, { showRevisionForm: !draft.showRevisionForm })
                                }
                              >
                                {draft.showRevisionForm
                                  ? "Tutup Form Revisi"
                                  : `Minta Revisi (Sisa ${remainingRevisions}×)`}
                              </button>
                            </div>

                            {draft.showRevisionForm && (
                              <div className="req-complete-drawer req-revision-drawer">
                                <div className="field">
                                  <label htmlFor={`req-rev-note-${req.id}`}>
                                    Detail Poin Revisi (wajib · Putaran {revCount + 1}/{maxRev})
                                  </label>
                                  <textarea
                                    id={`req-rev-note-${req.id}`}
                                    rows={3}
                                    value={draft.revisionNote}
                                    onChange={(e) =>
                                      updateDraft(req.id, { revisionNote: e.target.value })
                                    }
                                    maxLength={1000}
                                    disabled={isBusy}
                                    placeholder="Tuliskan poin revisi spesifik agar tim tujuan dapat memperbaikinya dalam satu putaran..."
                                  />
                                </div>
                                <div className="req-action-buttons">
                                  <button
                                    type="button"
                                    className="primary req-btn-revision-submit"
                                    disabled={isBusy || !draft.revisionNote.trim()}
                                    onClick={() =>
                                      void runTransition(req, "REQUEST_REVISION", {
                                        note: draft.revisionNote,
                                      })
                                    }
                                  >
                                    {isBusy ? "Mengirim..." : "Kirim Permintaan Revisi"}
                                  </button>
                                  <button
                                    type="button"
                                    className="secondary req-btn-sm"
                                    disabled={isBusy}
                                    onClick={() =>
                                      updateDraft(req.id, { showRevisionForm: false })
                                    }
                                  >
                                    Batal
                                  </button>
                                </div>
                              </div>
                            )}
                          </div>
                        )}

                        {req.can_update_letter && (
                          <div className="req-action-block">
                            <div className="req-action-buttons">
                              <button
                                type="button"
                                className="secondary req-btn-sm"
                                disabled={isBusy}
                                aria-expanded={draft.showLetterForm}
                                onClick={() => openLetterDrawer(req)}
                              >
                                {draft.showLetterForm ? "Tutup Editor Surat/SPK" : "Perbarui Berkas Surat / SPK"}
                              </button>
                            </div>

                            {draft.showLetterForm && (
                              <div className="req-complete-drawer">
                                <div className="req-form-grid-3">
                                  <div className="field">
                                    <label htmlFor={`req-upd-lnum-${req.id}`}>Nomor Surat</label>
                                    <input
                                      id={`req-upd-lnum-${req.id}`}
                                      type="text"
                                      value={draft.letterNumber}
                                      onChange={(e) => updateDraft(req.id, { letterNumber: e.target.value })}
                                      maxLength={120}
                                      disabled={isBusy}
                                      placeholder="042/A/ILITS-2028/I/2027"
                                    />
                                  </div>
                                  <div className="field">
                                    <label htmlFor={`req-upd-lrec-${req.id}`}>Penerima / Instansi</label>
                                    <input
                                      id={`req-upd-lrec-${req.id}`}
                                      type="text"
                                      value={draft.recipientName}
                                      onChange={(e) => updateDraft(req.id, { recipientName: e.target.value })}
                                      maxLength={160}
                                      disabled={isBusy}
                                    />
                                  </div>
                                  <div className="field">
                                    <label htmlFor={`req-upd-lstage-${req.id}`}>Tahap Surat</label>
                                    <select
                                      id={`req-upd-lstage-${req.id}`}
                                      value={draft.letterStage}
                                      onChange={(e) =>
                                        updateDraft(req.id, { letterStage: e.target.value as LetterStage })
                                      }
                                      disabled={isBusy}
                                    >
                                      {letterStages.map((stage) => (
                                        <option key={stage} value={stage}>
                                          {letterStageLabels[stage]}
                                        </option>
                                      ))}
                                    </select>
                                  </div>
                                </div>

                                <div className="req-form-grid-2">
                                  <div className="field">
                                    <label htmlFor={`req-upd-ltpl-${req.id}`}>Jenis Surat Resmi</label>
                                    <select
                                      id={`req-upd-ltpl-${req.id}`}
                                      value={draft.letterTemplateType}
                                      onChange={(e) =>
                                        updateDraft(req.id, {
                                          letterTemplateType: e.target.value as LetterTemplateType | "",
                                        })
                                      }
                                      disabled={isBusy}
                                    >
                                      <option value="">Belum ditentukan</option>
                                      {letterTemplateTypes.map((tpl) => (
                                        <option key={tpl} value={tpl}>
                                          {letterTemplateLabels[tpl]}
                                        </option>
                                      ))}
                                    </select>
                                  </div>
                                  <div className="field">
                                    <label htmlFor={`req-upd-ldraft-${req.id}`}>Tautan Draf Surat</label>
                                    <input
                                      id={`req-upd-ldraft-${req.id}`}
                                      type="url"
                                      value={draft.draftDocUrl}
                                      onChange={(e) => updateDraft(req.id, { draftDocUrl: e.target.value })}
                                      maxLength={500}
                                      disabled={isBusy}
                                      placeholder="https://docs.google.com/document/d/..."
                                    />
                                  </div>
                                </div>

                                <div className="field">
                                  <label htmlFor={`req-upd-lsigned-${req.id}`}>Tautan Surat ACC / TTD</label>
                                  <input
                                    id={`req-upd-lsigned-${req.id}`}
                                    type="url"
                                    value={draft.signedDocUrl}
                                    onChange={(e) => updateDraft(req.id, { signedDocUrl: e.target.value })}
                                    maxLength={500}
                                    disabled={isBusy}
                                    placeholder="https://drive.google.com/file/d/..."
                                  />
                                </div>

                                {reqKind === "PERSURATAN_BIROKRASI" && (() => {
                                  const draftBemEval = evaluateBemSignoffMatrix(draft.signoffMatrix);
                                  return (
                                    <div className="req-signoff-box">
                                      <div className="req-signoff-head">
                                        <strong>Checklist 4 TTD BEM ITS</strong>
                                        <span
                                          className="req-signoff-count"
                                          data-complete={draftBemEval.complete ? "true" : "false"}
                                        >
                                          {draftBemEval.signedCount}/{draftBemEval.totalRequired} TTD
                                        </span>
                                      </div>
                                      <div className="req-signoff-checks">
                                        {bemSignoffSigners.map((signer) => (
                                          <label key={signer.key} className="req-signoff-pill">
                                            <input
                                              type="checkbox"
                                              checked={Boolean(draft.signoffMatrix[signer.key])}
                                              disabled={isBusy}
                                              onChange={(e) =>
                                                updateDraft(req.id, {
                                                  signoffMatrix: {
                                                    ...draft.signoffMatrix,
                                                    [signer.key]: e.target.checked,
                                                  },
                                                })
                                              }
                                            />
                                            <span>{signer.label}</span>
                                          </label>
                                        ))}
                                      </div>
                                      {draft.letterStage === "ACC_TTD" && !draftBemEval.complete && (
                                        <p className="req-signoff-warn">
                                          Tahap ACC TTD belum lengkap 4/4 — masih tertahan di:{" "}
                                          <strong>{draftBemEval.pendingSigners.join(", ")}</strong>.
                                        </p>
                                      )}
                                    </div>
                                  );
                                })()}

                                <div className="field">
                                  <label htmlFor={`req-upd-lnote-${req.id}`}>Catatan Pembaruan (opsional)</label>
                                  <input
                                    id={`req-upd-lnote-${req.id}`}
                                    type="text"
                                    value={draft.letterNote}
                                    onChange={(e) => updateDraft(req.id, { letterNote: e.target.value })}
                                    maxLength={1000}
                                    disabled={isBusy}
                                    placeholder="Mis. Surat sudah masuk Dirmawa / sudah ACC TTD PO."
                                  />
                                </div>

                                <div className="req-action-buttons">
                                  <button
                                    type="button"
                                    className="primary"
                                    disabled={isBusy}
                                    onClick={() =>
                                      void runTransition(req, "UPDATE_LETTER", {
                                        note: draft.letterNote,
                                        meta: {
                                          letterNumber: draft.letterNumber,
                                          recipientName: draft.recipientName,
                                          letterStage: draft.letterStage,
                                          letterTemplateType: draft.letterTemplateType,
                                          ...(reqKind === "PERSURATAN_BIROKRASI"
                                            ? { signoffMatrix: draft.signoffMatrix }
                                            : {}),
                                          draftDocUrl: draft.draftDocUrl,
                                          signedDocUrl: draft.signedDocUrl,
                                        },
                                      })
                                    }
                                  >
                                    {isBusy ? "Menyimpan..." : "Simpan Metadata Surat"}
                                  </button>
                                </div>
                              </div>
                            )}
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
