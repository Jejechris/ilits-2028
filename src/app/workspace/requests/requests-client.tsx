"use client";

import { useMemo, useState } from "react";
import { SlideOverDrawer } from "@/components/ui/slide-over-drawer";
import { StepWizard, type WizardStepMeta } from "@/components/ui/step-wizard";
import { TabStrip, type TabStripOption } from "@/components/ui/tab-strip";
import { orgUnitShortLabels, positionLabels, type OrgUnitType } from "@/modules/access/policy";
import type { FeedFanoutResult } from "@/modules/feed/types";
import {
  isLetterKind,
  matchesRequestInboxTab,
  validateRequestWizardStep,
  type RequestInboxTab,
} from "@/modules/navigation/ux-flow";
import {
  bemSignoffSigners,
  computeSlaState,
  evaluateBemSignoffMatrix,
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

const WIZARD_STEPS: ReadonlyArray<WizardStepMeta> = [
  { id: "divisi", title: "Divisi & Jenis", subtitle: "Pilih preset SOP 12 divisi & jenis request" },
  { id: "detail", title: "Detail & Jadwal", subtitle: "Isi brief, kalkulator SLA H-N, & berkas surat/SPK" },
  { id: "sop", title: "Syarat SOP & Kirim", subtitle: "Centang syarat wajib SOP lalu kirim" },
];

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

function resolveInitialInboxTab(data: ServiceRequestsListResponse): RequestInboxTab {
  if (data.counts.inbox_pending > 0) return "action_needed";
  if (data.counts.mine_active > 0) return "mine";
  if (data.counts.inbox > 0) return "action_needed";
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
  const [activeTab, setActiveTab] = useState<RequestInboxTab>(() => resolveInitialInboxTab(initialData));
  const [statusFilter, setStatusFilter] = useState<string>("");
  const [targetFilter, setTargetFilter] = useState<string>("");
  const [slaOnly, setSlaOnly] = useState(false);
  const [loading, setLoading] = useState(false);
  const [globalNotice, setGlobalNotice] = useState<{ kind: "success" | "error"; text: string } | null>(null);

  // SlideOverDrawer Detail Request (tampilan Inbox -> Detail)
  const [selectedRequestId, setSelectedRequestId] = useState<string | null>(null);

  // Wizard 3-Langkah "Buat Request Baru" di dalam SlideOverDrawer
  const defaultSourceId = pickInitialSourceId(initialData.my_workspaces, initialSourceWorkspaceId);
  const [wizardOpen, setWizardOpen] = useState<boolean>(hasMeetingPrefill);
  const [wizardStep, setWizardStep] = useState<number>(0);
  const [activePresetKey, setActivePresetKey] = useState<string>("");
  const [targetWorkspaceId, setTargetWorkspaceId] = useState<string>(() =>
    pickInitialTargetId(initialData.units, defaultSourceId),
  );
  const [sourceWorkspaceId, setSourceWorkspaceId] = useState<string>(defaultSourceId);
  const [category, setCategory] = useState<RequestCategory>(startingCategory);
  const [requestKind, setRequestKind] = useState<RequestKind>(
    startingCategory === "SURAT"
      ? "PERSURATAN_BIROKRASI"
      : startingCategory === "DESAIN"
        ? "BRIEF_DESAIN"
        : "GENERAL",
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

  // Per-request interactive draft & busy states (untuk drawer detail)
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

  const computedDeadlinePreview = useMemo(() => {
    const cleanTarget = targetEventDate.trim();
    const cleanLead = leadTimeBusinessDays.trim();
    if (!cleanTarget || !/^\d{1,3}$/.test(cleanLead)) return null;
    const days = Number(cleanLead);
    if (days < 0 || days > 120) return null;
    return subtractBusinessDays(cleanTarget, days, excludeWeekends);
  }, [targetEventDate, leadTimeBusinessDays, excludeWeekends]);

  const inboxCounts = useMemo(() => {
    let actionNeeded = 0;
    let mine = 0;
    let letters = 0;
    let history = 0;
    let slaAlert = 0;
    for (const req of data.requests) {
      if (matchesRequestInboxTab(req, "action_needed", currentUserId, memberUnitIds)) actionNeeded += 1;
      if (matchesRequestInboxTab(req, "mine", currentUserId, memberUnitIds)) mine += 1;
      if (matchesRequestInboxTab(req, "letters", currentUserId, memberUnitIds)) letters += 1;
      if (matchesRequestInboxTab(req, "history", currentUserId, memberUnitIds)) history += 1;
      const sla = resolveSlaState(req, todayIso);
      if (sla === "OVERDUE" || sla === "DUE_SOON") slaAlert += 1;
    }
    return { actionNeeded, mine, letters, history, slaAlert };
  }, [data.requests, currentUserId, memberUnitIds, todayIso]);

  const visibleRequests = useMemo(() => {
    return data.requests.filter((req) => {
      if (!matchesRequestInboxTab(req, activeTab, currentUserId, memberUnitIds)) return false;
      if (statusFilter && req.status !== statusFilter) return false;
      if (targetFilter && req.target_workspace_id !== targetFilter) return false;
      if (slaOnly) {
        const sla = resolveSlaState(req, todayIso);
        if (sla !== "OVERDUE" && sla !== "DUE_SOON") return false;
      }
      return true;
    });
  }, [data.requests, activeTab, currentUserId, memberUnitIds, statusFilter, targetFilter, slaOnly, todayIso]);

  const selectedRequest = useMemo(
    () => (selectedRequestId ? data.requests.find((r) => r.id === selectedRequestId) ?? null : null),
    [data.requests, selectedRequestId],
  );

  const inboxTabs: TabStripOption<RequestInboxTab>[] = useMemo(
    () => [
      {
        id: "action_needed",
        label: "Butuh Aksiku",
        badge: inboxCounts.actionNeeded,
        urgent: data.counts.inbox_pending > 0,
      },
      {
        id: "mine",
        label: "Saya Ajukan",
        badge: inboxCounts.mine,
      },
      {
        id: "letters",
        label: "Persuratan & SPK",
        badge: inboxCounts.letters,
      },
      {
        id: "history",
        label: "Riwayat",
        badge: inboxCounts.history,
      },
      ...(data.is_executive
        ? [{ id: "all" as const, label: "Semua Divisi", badge: data.counts.all_org }]
        : []),
    ],
    [inboxCounts, data.counts.inbox_pending, data.counts.all_org, data.is_executive],
  );

  function getDraft(requestId: string): CardDraft {
    return drafts[requestId] ?? EMPTY_DRAFT;
  }

  function updateDraft(requestId: string, patch: Partial<CardDraft>) {
    setDrafts((prev) => ({
      ...prev,
      [requestId]: { ...(prev[requestId] ?? EMPTY_DRAFT), ...patch },
    }));
  }

  function openLetterEditor(req: ServiceRequestItem) {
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
    if (nextCategory === "SURAT" && !isLetterKind(requestKind)) {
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

  function handleWizardNext() {
    const err = validateRequestWizardStep(wizardStep, {
      targetWorkspaceId,
      title,
      description,
      dueDate,
      targetEventDate,
      leadTimeBusinessDays,
      briefUrl,
      draftDocUrl,
      signedDocUrl,
      sopChecklist,
    });
    if (err) {
      setCreateError(err);
      return;
    }
    setCreateError(null);
    setWizardStep((prev) => Math.min(prev + 1, WIZARD_STEPS.length - 1));
  }

  async function refreshAllRequests(options?: { silentError?: boolean }): Promise<boolean> {
    setLoading(true);
    try {
      const res = await fetch("/api/requests?scope=all", { cache: "no-store" });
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

  async function handleCreateSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setCreateError(null);
    setGlobalNotice(null);

    for (let step = 0; step < WIZARD_STEPS.length; step += 1) {
      const err = validateRequestWizardStep(step, {
        targetWorkspaceId,
        title,
        description,
        dueDate,
        targetEventDate,
        leadTimeBusinessDays,
        briefUrl,
        draftDocUrl,
        signedDocUrl,
        sopChecklist,
      });
      if (err) {
        setWizardStep(step);
        setCreateError(err);
        return;
      }
    }

    const cleanWaTarget = whatsappTarget.trim();
    if (cleanWaTarget && !isValidClientWhatsappTarget(whatsappTarget)) {
      setCreateError(
        "Target nomor/grup WA tidak valid. Gunakan format nomor (mis. 081234567890) atau ID grup (@g.us).",
      );
      return;
    }

    const cleanTargetEvent = targetEventDate.trim();
    const cleanLeadRaw = leadTimeBusinessDays.trim();
    const parsedLeadDays = cleanLeadRaw ? Number(cleanLeadRaw) : null;

    const spkDetailsPayload: SpkDetails =
      requestKind === "SPK_PANITIA"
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
          title: title.trim(),
          description: description.trim(),
          dueDate: dueDate.trim() || computedDeadlinePreview || null,
          targetEventDate: cleanTargetEvent || null,
          leadTimeBusinessDays: cleanTargetEvent ? parsedLeadDays : null,
          excludeWeekends,
          letterNumber: isLetterKind(requestKind) ? letterNumber.trim() || null : null,
          recipientName: isLetterKind(requestKind) ? recipientName.trim() || null : null,
          letterStage: isLetterKind(requestKind) ? letterStage : null,
          letterTemplateType: isLetterKind(requestKind)
            ? letterTemplateType || (requestKind === "SPK_PANITIA" ? "SPK_PANITIA" : null)
            : null,
          signoffMatrix: requestKind === "PERSURATAN_BIROKRASI" ? signoffMatrix : null,
          draftDocUrl: isLetterKind(requestKind) ? draftDocUrl.trim() || null : null,
          signedDocUrl: isLetterKind(requestKind) ? signedDocUrl.trim() || null : null,
          spkDetails: spkDetailsPayload,
          briefUrl: briefUrl.trim() || null,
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

      // Reset form setelah berhasil terkirim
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
      setWizardStep(0);
      setWizardOpen(false);
      setStatusFilter("");
      setTargetFilter("");
      setSlaOnly(false);

      setActiveTab(isLetterKind(requestKind) ? "letters" : "mine");
      const baseSuccess = selectedTargetUnit
        ? `Request berhasil dikirim ke ${selectedTargetUnit.name} dan menunggu approval pimpinan unit tujuan.`
        : "Request lintas divisi berhasil dikirim.";
      setGlobalNotice({
        kind: "success",
        text: `${baseSuccess}${formatWaFeedbackSuffix(payload.waNotification)}`,
      });
      await refreshAllRequests({ silentError: true });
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
      await refreshAllRequests({ silentError: true });
    }
  }

  const hasFilters = Boolean(statusFilter || targetFilter || slaOnly);
  const canCreate = data.units.length > 0;
  const allRequiredSopChecked = requiredSopDone === requiredSopTotal;

  return (
    <div className="requests-shell">
      {/* Bar Aksi Utama + 4 Tab Inbox */}
      <section className="req-workspace-bar" aria-label="Navigasi inbox dan filter request">
        <div className="req-inbox-header-row">
          <TabStrip
            ariaLabel="Tab kotak masuk request lintas divisi"
            tabs={inboxTabs}
            activeId={activeTab}
            onChange={(nextTab) => {
              setActiveTab(nextTab);
              setGlobalNotice(null);
            }}
          />

          <div className="req-primary-cta-wrap">
            <button
              type="button"
              className="primary req-create-btn"
              disabled={!canCreate}
              onClick={() => {
                setCreateError(null);
                setWizardStep(0);
                setWizardOpen(true);
              }}
            >
              + Buat Request Baru
            </button>
          </div>
        </div>

        <div className="req-filter-bar">
          <div className="req-filter-fields">
            <div className="req-filter-item">
              <label htmlFor="req-filter-status" className="req-filter-label">
                Status
              </label>
              <select
                id="req-filter-status"
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value)}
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
                onChange={(e) => setTargetFilter(e.target.value)}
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
            {inboxCounts.slaAlert > 0 && (
              <button
                type="button"
                className="secondary req-btn-sm req-sla-quick-btn"
                data-active={slaOnly ? "true" : "false"}
                aria-pressed={slaOnly}
                onClick={() => setSlaOnly((active) => !active)}
              >
                <span>Peringatan SLA</span>
                <span className="req-sla-quick-count">{inboxCounts.slaAlert}</span>
              </button>
            )}
            {hasFilters && (
              <button
                type="button"
                className="secondary req-btn-sm"
                onClick={() => {
                  setStatusFilter("");
                  setTargetFilter("");
                  setSlaOnly(false);
                }}
              >
                Reset Filter
              </button>
            )}
            <button
              type="button"
              className="secondary req-btn-sm"
              disabled={loading}
              onClick={() => void refreshAllRequests()}
            >
              {loading ? "Memuat..." : "Muat Ulang"}
            </button>
          </div>
        </div>
      </section>

      {activeTab === "all" && data.is_executive && (
        <aside className="req-exec-banner" aria-label="Kebijakan wewenang approval eksekutif">
          <span className="req-exec-dot" aria-hidden="true" />
          <p>
            <strong>Mode Pantauan Eksekutif (PO &amp; BPH):</strong> Anda dapat memantau seluruh request antar-divisi,
            memberi catatan diskusi, atau meminta revisi SOP. Wewenang <strong>Setujui / Tolak</strong> tetap mutlak
            milik pimpinan unit tujuan.
          </p>
        </aside>
      )}

      {globalNotice && (
        <p
          className={`notice ${globalNotice.kind === "error" ? "notice-error" : "notice-success"}`}
          role={globalNotice.kind === "error" ? "alert" : "status"}
        >
          {globalNotice.text}
        </p>
      )}

      {/* Daftar Baris Bergaya Inbox Ringkas */}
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
                    : activeTab === "action_needed"
                      ? "Antrean aksi unit Anda bersih"
                      : activeTab === "letters"
                        ? "Belum ada berkas Persuratan & SPK"
                        : activeTab === "history"
                          ? "Belum ada riwayat request selesai"
                          : "Belum ada request aktif yang Anda ajukan"}
              </h2>
              <p className="field-hint">
                {!canCreate
                  ? "Minta PO, BPH, Kadiv, atau Wakadiv menambahkan akun ITS Anda ke workspace organisasi."
                  : hasFilters
                    ? "Reset filter untuk melihat seluruh antrean di tab ini."
                    : "Klik tombol Buat Request Baru untuk mengajukan kebutuhan lintas divisi dengan panduan 3 langkah."}
              </p>
            </div>
            <div className="req-empty-actions">
              {hasFilters ? (
                <button
                  type="button"
                  className="secondary"
                  onClick={() => {
                    setStatusFilter("");
                    setTargetFilter("");
                    setSlaOnly(false);
                  }}
                >
                  Reset Filter
                </button>
              ) : (
                canCreate && (
                  <button
                    type="button"
                    className="primary"
                    onClick={() => {
                      setCreateError(null);
                      setWizardStep(0);
                      setWizardOpen(true);
                    }}
                  >
                    + Buat Request Baru
                  </button>
                )
              )}
            </div>
          </div>
        ) : (
          <ol className="req-inbox-list">
            {visibleRequests.map((req) => {
              const slaState = resolveSlaState(req, todayIso);
              const reqKind = req.request_kind ?? "GENERAL";
              const revCount = req.revision_count ?? 0;
              const maxRev = req.max_revisions ?? 2;
              const bemEval =
                reqKind === "PERSURATAN_BIROKRASI"
                  ? evaluateBemSignoffMatrix(req.signoff_matrix)
                  : null;

              return (
                <li key={req.id} className="req-inbox-item cv-auto">
                  <button
                    type="button"
                    className="req-inbox-row"
                    data-status={req.status}
                    data-sla={slaState}
                    onClick={() => setSelectedRequestId(req.id)}
                  >
                    <div className="req-inbox-main">
                      <div className="req-inbox-badges">
                        <span className="req-status-pill" data-status={req.status}>
                          {requestStatusLabels[req.status]}
                        </span>
                        {(slaState === "OVERDUE" || slaState === "DUE_SOON") && (
                          <span className="req-sla-pill" data-sla={slaState}>
                            {slaStateLabels[slaState]}
                          </span>
                        )}
                        <span className="req-cat-pill">{requestCategoryLabels[req.category]}</span>
                        {reqKind !== "GENERAL" && (
                          <span className="req-kind-pill" data-kind={reqKind}>
                            {requestKindLabels[reqKind]}
                          </span>
                        )}
                        {bemEval && (
                          <span
                            className="req-signoff-count"
                            data-complete={bemEval.complete ? "true" : "false"}
                          >
                            {bemEval.signedCount}/{bemEval.totalRequired} TTD BEM ITS
                          </span>
                        )}
                        {(revCount > 0 || req.status === "REVISION_REQUESTED") && (
                          <span className="req-revision-pill" data-at-limit={revCount >= maxRev ? "true" : "false"}>
                            Revisi {revCount}/{maxRev}
                          </span>
                        )}
                      </div>

                      <strong className="req-inbox-title">{req.title}</strong>

                      <div className="req-inbox-meta">
                        <span>
                          {req.source_name ?? "Panitia"} → <strong>{req.target_name}</strong>
                        </span>
                        {req.due_date && (
                          <span>· Tenggat {formatDueDate(req.due_date)}</span>
                        )}
                        {req.target_event_date && req.lead_time_business_days != null && (
                          <span>· H-{req.lead_time_business_days} {req.exclude_weekends !== false ? "HK" : "Kal"}</span>
                        )}
                      </div>
                    </div>

                    <span className="req-inbox-chevron" aria-hidden="true">
                      {req.can_approve ? "Tinjau →" : "Detail →"}
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        )}
      </section>

      {/* ====================================================================
          SLIDE-OVER DRAWER 1: WIZARD 3-LANGKAH BUAT REQUEST BARU
         ==================================================================== */}
      <SlideOverDrawer
        open={wizardOpen && canCreate}
        onClose={() => setWizardOpen(false)}
        kicker="Wizard SOP · 3 Langkah"
        title="Buat Request Lintas Divisi"
        subtitle="Isi singkat per langkah dengan preset 12 SOP Divisi & kalkulator SLA hari kerja otomatis."
        size="lg"
      >
        {hasMeetingPrefill && (
          <div className="req-prefill-banner" role="status">
            <strong>Tersambung dari Notulensi Rapat:</strong> judul &amp; uraian awal telah diisi otomatis.
          </div>
        )}

        <form onSubmit={handleCreateSubmit} className="req-form" noValidate>
          <StepWizard
            steps={WIZARD_STEPS}
            currentStep={wizardStep}
            onStepChange={(step) => {
              setCreateError(null);
              setWizardStep(step);
            }}
            onNext={handleWizardNext}
            onCancel={() => setWizardOpen(false)}
            submitLabel="Kirim Request"
            submittingLabel="Mengirim Request..."
            isSubmitting={creating}
            canSubmit={allRequiredSopChecked}
            error={createError}
          >
            {/* LANGKAH 1 — Pilih Divisi Tujuan & Jenis (12 Preset SOP) */}
            {wizardStep === 0 && (
              <div className="req-wizard-pane">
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
                  </div>

                  <div className="field">
                    <label htmlFor="req-source-unit">Unit Asal (opsional)</label>
                    <select
                      id="req-source-unit"
                      value={sourceWorkspaceId}
                      onChange={(e) => setSourceWorkspaceId(e.target.value)}
                    >
                      <option value="">Otomatis dari unit utama saya</option>
                      {data.my_workspaces.map((ws) => (
                        <option key={ws.id} value={ws.id}>
                          {ws.name} ({unitTypeLabel(ws.unit_type)} · {positionLabels[ws.position]})
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <fieldset className="req-preset-box">
                  <legend className="req-sop-legend">
                    12 Preset SOP Divisi ILITS (Otomatis H-N Hari Kerja)
                  </legend>
                  <p className="field-hint">
                    Ketuk kartu layanan divisi agar jenis request, kategori, dan standar lead time langsung terisi.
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
                    <label htmlFor="req-category">Kategori SOP</label>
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
              </div>
            )}

            {/* LANGKAH 2 — Isi Detail, Kalkulator SLA Hari Kerja & Metadata Surat/SPK */}
            {wizardStep === 1 && (
              <div className="req-wizard-pane">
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
                    placeholder="Tuliskan ukuran, format berkas, pesan utama, PIC kontak, atau kebutuhan lapangan..."
                  />
                </div>

                <div className="field">
                  <label htmlFor="req-brief-url">Tautan Brief / Referensi Drive / Canva (opsional)</label>
                  <input
                    id="req-brief-url"
                    type="url"
                    value={briefUrl}
                    onChange={(e) => setBriefUrl(e.target.value)}
                    maxLength={500}
                    placeholder="https://drive.google.com/... atau https://www.canva.com/..."
                  />
                </div>

                <fieldset className="req-sla-calc-box">
                  <legend className="req-sop-legend">Kalkulator Tenggat Mundur H-N Hari Kerja</legend>
                  <div className="req-form-grid-3">
                    <div className="field">
                      <label htmlFor="req-target-event-date">Tanggal Agenda Event</label>
                      <input
                        id="req-target-event-date"
                        type="date"
                        value={targetEventDate}
                        onChange={(e) => {
                          const nextDate = e.target.value;
                          setTargetEventDate(nextDate);
                          if (nextDate && /^\d{1,3}$/.test(leadTimeBusinessDays.trim())) {
                            const calc = subtractBusinessDays(
                              nextDate,
                              Number(leadTimeBusinessDays.trim()),
                              excludeWeekends,
                            );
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
                            const calc = subtractBusinessDays(
                              targetEventDate.trim(),
                              Number(nextVal.trim()),
                              excludeWeekends,
                            );
                            if (calc) setDueDate(calc);
                          }
                        }}
                      />
                    </div>

                    <div className="field">
                      <label htmlFor="req-due-date">Tenggat SLA Final</label>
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
                            const calc = subtractBusinessDays(
                              targetEventDate.trim(),
                              Number(leadTimeBusinessDays.trim()),
                              nextExclude,
                            );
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
                      </div>
                    ) : (
                      <span className="field-hint">
                        Isi tanggal agenda event untuk menghitung batas mundur H-{leadTimeBusinessDays || "0"} otomatis.
                      </span>
                    )}
                  </div>
                </fieldset>

                {isLetterKind(requestKind) && (
                  <fieldset className="req-letter-box">
                    <legend className="req-sop-legend">
                      Metadata {requestKind === "SPK_PANITIA" ? "SPK Panitia (Izin Kuliah / LKMM)" : "Persuratan Birokrasi"}
                    </legend>
                    <div className="req-form-grid-2">
                      <div className="field">
                        <label htmlFor="req-letter-number">Nomor Surat (opsional)</label>
                        <input
                          id="req-letter-number"
                          type="text"
                          value={letterNumber}
                          onChange={(e) => setLetterNumber(e.target.value)}
                          maxLength={120}
                          placeholder="042/A/ILITS-2028/I/2027"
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
                          placeholder="Kaprodi / Dekan / Dirmawa ITS"
                        />
                      </div>
                    </div>

                    <div className="req-form-grid-2">
                      <div className="field">
                        <label htmlFor="req-letter-stage">Tahap Berkas</label>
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
                      <div className="field">
                        <label htmlFor="req-letter-template">Jenis Surat Resmi</label>
                        <select
                          id="req-letter-template"
                          value={letterTemplateType}
                          onChange={(e) => setLetterTemplateType(e.target.value as LetterTemplateType | "")}
                        >
                          <option value="">Pilih jenis surat (opsional)...</option>
                          {letterTemplateTypes.map((tpl) => (
                            <option key={tpl} value={tpl}>
                              {letterTemplateLabels[tpl]}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>

                    <div className="req-form-grid-2">
                      <div className="field">
                        <label htmlFor="req-draft-doc-url">Tautan Draf Surat (Drive/Docs)</label>
                        <input
                          id="req-draft-doc-url"
                          type="url"
                          value={draftDocUrl}
                          onChange={(e) => setDraftDocUrl(e.target.value)}
                          maxLength={500}
                          placeholder="https://docs.google.com/document/d/..."
                        />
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
                    </div>

                    {requestKind === "PERSURATAN_BIROKRASI" && (() => {
                      const evalMatrix = evaluateBemSignoffMatrix(signoffMatrix);
                      return (
                        <div className="req-signoff-box">
                          <div className="req-signoff-head">
                            <strong>Pelacakan 4 TTD Berjenjang BEM ITS</strong>
                            <span className="req-signoff-count" data-complete={evalMatrix.complete ? "true" : "false"}>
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
                              placeholder="5025261001"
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
                              placeholder="Teknik Informatika — FTEIC"
                            />
                          </div>
                        </div>
                        <div className="req-form-grid-2">
                          <div className="field">
                            <label htmlFor="req-spk-event">Nama Acara / Tugas</label>
                            <input
                              id="req-spk-event"
                              type="text"
                              value={spkEventName}
                              onChange={(e) => setSpkEventName(e.target.value)}
                              maxLength={160}
                              placeholder="Gladi Bersih Safari Faculty"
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
                              placeholder="Jumat, 15 Jan 2027 · 07.00–16.00 WIB"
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
                            placeholder="Bertugas sebagai LO Utama Safari Faculty"
                          />
                        </div>
                      </div>
                    )}
                  </fieldset>
                )}
              </div>
            )}

            {/* LANGKAH 3 — Ringkasan + Checklist Syarat Wajib SOP & Kirim */}
            {wizardStep === 2 && (
              <div className="req-wizard-pane">
                <div className="req-wizard-summary-box" aria-label="Ringkasan pengajuan">
                  <div>
                    <span className="req-wizard-sum-label">Tujuan</span>
                    <strong>{selectedTargetUnit?.name ?? "Unit tujuan"}</strong>
                  </div>
                  <div>
                    <span className="req-wizard-sum-label">Jenis &amp; Prioritas</span>
                    <strong>{requestKindLabels[requestKind]} · {requestPriorityLabels[priority]}</strong>
                  </div>
                  <div>
                    <span className="req-wizard-sum-label">Tenggat SLA</span>
                    <strong>
                      {dueDate || computedDeadlinePreview
                        ? formatDueDate(dueDate || computedDeadlinePreview || "")
                        : `Anjuran H-${currentSopTemplate.minLeadDays}`}
                    </strong>
                  </div>
                  <div className="req-wizard-sum-full">
                    <span className="req-wizard-sum-label">Judul</span>
                    <strong>{title}</strong>
                  </div>
                </div>

                <fieldset className="req-sop-box">
                  <legend className="req-sop-legend">
                    Checklist Syarat Wajib SOP · {requestCategoryLabels[category]}
                  </legend>

                  <div className="req-sop-meta">
                    <span className="req-sop-badge" data-tone="lead">
                      Anjuran Min. H-{currentSopTemplate.minLeadDays}
                    </span>
                    <span
                      className="req-sop-badge"
                      data-tone={allRequiredSopChecked ? "done" : "pending"}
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
                  </div>

                  <div className="field">
                    <label htmlFor="req-wa-target">Target WA Divisi (opsional)</label>
                    <input
                      id="req-wa-target"
                      type="text"
                      value={whatsappTarget}
                      onChange={(e) => setWhatsappTarget(e.target.value)}
                      maxLength={64}
                      placeholder="0812... atau ...@g.us"
                    />
                  </div>
                </div>

                <label className="req-wa-toggle">
                  <input
                    type="checkbox"
                    checked={notifyWhatsapp}
                    onChange={(e) => setNotifyWhatsapp(e.target.checked)}
                  />
                  <span>
                    Kirim notifikasi WA Fonnte (1-arah) saat request dikirim &amp; berubah status
                    {!fonnteConfigured
                      ? " (siap otomatis saat token aktif)"
                      : fonnteDefaultTargetSet
                        ? " (grup default aktif)"
                        : ""}
                    .
                  </span>
                </label>

                {!allRequiredSopChecked && (
                  <p className="field-hint">
                    Centang seluruh syarat bertanda <strong>Wajib</strong> di atas untuk mengaktifkan tombol Kirim Request.
                  </p>
                )}
              </div>
            )}
          </StepWizard>
        </form>
      </SlideOverDrawer>

      {/* ====================================================================
          SLIDE-OVER DRAWER 2: DETAIL REQUEST, 4 TTD BEM ITS, REVISI & APPROVAL
         ==================================================================== */}
      <SlideOverDrawer
        open={Boolean(selectedRequest)}
        onClose={() => setSelectedRequestId(null)}
        kicker={selectedRequest ? `${requestCategoryLabels[selectedRequest.category]} · ${requestStatusLabels[selectedRequest.status]}` : undefined}
        title={selectedRequest?.title ?? "Detail Request"}
        subtitle={
          selectedRequest
            ? `${selectedRequest.source_name ?? "Panitia"} → ${selectedRequest.target_name}`
            : undefined
        }
        size="lg"
      >
        {selectedRequest && (() => {
          const req = selectedRequest;
          const draft = getDraft(req.id);
          const isBusy = busyIds.has(req.id);
          const feedback = cardNotice[req.id];
          const slaState = resolveSlaState(req, todayIso);
          const revCount = req.revision_count ?? 0;
          const maxRev = req.max_revisions ?? 2;
          const remainingRevisions = Math.max(0, maxRev - revCount);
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
          const isLetterCard = isLetterKind(reqKind);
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
            <div className="req-drawer-detail">
              <div className="req-card-meta">
                <span className="req-status-pill" data-status={req.status}>
                  {requestStatusLabels[req.status]}
                </span>
                {(slaState === "OVERDUE" || slaState === "DUE_SOON") && (
                  <span className="req-sla-pill" data-sla={slaState}>
                    {slaStateLabels[slaState]}
                  </span>
                )}
                <span className="req-priority-pill" data-priority={req.priority}>
                  Prioritas: {requestPriorityLabels[req.priority]}
                </span>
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
                  </span>
                )}
              </div>

              <div className="req-card-body">
                <p className="req-card-desc">{req.description}</p>
              </div>

              <div className="req-provenance">
                <span>
                  Pemohon: <strong>{req.requester_name}</strong>{" "}
                  <code className="req-username">@{req.requester_username}</code>
                </span>
                <span>Diajukan {formatTimestamp(req.created_at)}</span>
              </div>

              {(safeBriefUrl || safeDeliverableUrl) && (
                <div className="req-links-row">
                  {safeBriefUrl && (
                    <a href={safeBriefUrl} target="_blank" rel="noopener noreferrer" className="req-ext-link">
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

              {/* Metadata Persuratan / SPK + 4 TTD BEM ITS */}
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
                      <div><dt>NRP Panitia</dt><dd><code>{spk.nrp}</code></dd></div>
                    )}
                    {hasSpkValues && spk?.department && (
                      <div><dt>Departemen</dt><dd>{spk.department}</dd></div>
                    )}
                    {hasSpkValues && spk?.event_name && (
                      <div><dt>Acara / Tugas</dt><dd>{spk.event_name}</dd></div>
                    )}
                    {hasSpkValues && spk?.event_time && (
                      <div><dt>Jadwal Tugas</dt><dd>{spk.event_time}</dd></div>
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
                      >
                        <div className="req-signoff-head">
                          <span className="req-sop-card-title">4 TTD Berjenjang BEM ITS</span>
                          <span className="req-signoff-count" data-complete={bemEval.complete ? "true" : "false"}>
                            {bemEval.signedCount}/{bemEval.totalRequired} TTD{bemEval.complete ? " ✓" : ""}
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
                        <a href={safeDraftDocUrl} target="_blank" rel="noopener noreferrer" className="req-ext-link">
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

              {checklistItems.length > 0 && (
                <div className="req-sop-card" aria-label="Ringkasan checklist SOP">
                  <div className="req-sop-card-head">
                    <span className="req-sop-card-title">Checklist SOP</span>
                    <span className="req-sop-card-count">
                      {checkedChecklistCount}/{checklistItems.length} terpenuhi
                    </span>
                  </div>
                  <ul className="req-sop-card-list">
                    {checklistItems.map((item) => (
                      <li key={item.key} className="req-sop-card-item" data-checked={item.checked ? "true" : "false"}>
                        <span className="req-sop-mark" aria-hidden="true">{item.checked ? "✓" : "○"}</span>
                        <div className="req-sop-card-item-body">
                          <span className="req-sop-card-label">{item.label}</span>
                          {item.detail && <span className="req-sop-card-detail">{item.detail}</span>}
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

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

              {feedback && (
                <p
                  className={`notice ${feedback.kind === "error" ? "notice-error" : "notice-success"}`}
                  role={feedback.kind === "error" ? "alert" : "status"}
                >
                  {feedback.text}
                </p>
              )}

              {/* Panel Aksi Terkunci RBAC */}
              {hasActionControls && (
                <div className="req-actions-panel">
                  {req.can_approve && (
                    <div className="req-action-block">
                      <label htmlFor={`req-approve-note-${req.id}`} className="req-action-label">
                        Keputusan Pimpinan Divisi Tujuan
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
                          onClick={() => updateDraft(req.id, { showCompleteForm: !draft.showCompleteForm })}
                        >
                          {draft.showCompleteForm ? "Tutup Form Selesai" : "Tandai Selesai"}
                        </button>
                      </div>

                      {draft.showCompleteForm && (
                        <div className="req-complete-drawer">
                          <div className="field">
                            <label htmlFor={`req-deliv-${req.id}`}>Tautan Hasil Kerja (opsional)</label>
                            <input
                              id={`req-deliv-${req.id}`}
                              type="url"
                              value={draft.deliverableUrl}
                              onChange={(e) => updateDraft(req.id, { deliverableUrl: e.target.value })}
                              maxLength={500}
                              disabled={isBusy}
                              placeholder="https://www.canva.com/... atau https://drive.google.com/..."
                            />
                          </div>
                          <div className="field">
                            <label htmlFor={`req-done-note-${req.id}`}>Catatan Penyerahan (opsional)</label>
                            <input
                              id={`req-done-note-${req.id}`}
                              type="text"
                              value={draft.note}
                              onChange={(e) => updateDraft(req.id, { note: e.target.value })}
                              maxLength={1000}
                              disabled={isBusy}
                            />
                          </div>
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
                      )}
                    </div>
                  )}

                  {req.can_work && req.status === "IN_PROGRESS" && (
                    <div className="req-action-block">
                      <span className="req-action-label">Penyerahan Hasil Kerja</span>
                      <div className="req-complete-drawer">
                        <div className="field">
                          <label htmlFor={`req-deliv-prog-${req.id}`}>Tautan Hasil Kerja (opsional)</label>
                          <input
                            id={`req-deliv-prog-${req.id}`}
                            type="url"
                            value={draft.deliverableUrl}
                            onChange={(e) => updateDraft(req.id, { deliverableUrl: e.target.value })}
                            maxLength={500}
                            disabled={isBusy}
                            placeholder="https://www.canva.com/... atau https://drive.google.com/..."
                          />
                        </div>
                        <div className="field">
                          <label htmlFor={`req-done-prog-note-${req.id}`}>Catatan Penyerahan (opsional)</label>
                          <input
                            id={`req-done-prog-note-${req.id}`}
                            type="text"
                            value={draft.note}
                            onChange={(e) => updateDraft(req.id, { note: e.target.value })}
                            maxLength={1000}
                            disabled={isBusy}
                          />
                        </div>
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
                          <label htmlFor={`req-resubmit-url-${req.id}`}>Tautan Hasil Revisi (opsional)</label>
                          <input
                            id={`req-resubmit-url-${req.id}`}
                            type="url"
                            value={draft.resubmitUrl}
                            onChange={(e) => updateDraft(req.id, { resubmitUrl: e.target.value })}
                            maxLength={500}
                            disabled={isBusy}
                          />
                        </div>
                        <div className="field">
                          <label htmlFor={`req-resubmit-note-${req.id}`}>Catatan Perubahan Revisi</label>
                          <input
                            id={`req-resubmit-note-${req.id}`}
                            type="text"
                            value={draft.resubmitNote}
                            onChange={(e) => updateDraft(req.id, { resubmitNote: e.target.value })}
                            maxLength={1000}
                            disabled={isBusy}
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
                      <button
                        type="button"
                        className="secondary req-btn-revision"
                        disabled={isBusy}
                        onClick={() => updateDraft(req.id, { showRevisionForm: !draft.showRevisionForm })}
                      >
                        {draft.showRevisionForm
                          ? "Tutup Form Revisi"
                          : `Minta Revisi (Sisa ${remainingRevisions}×)`}
                      </button>

                      {draft.showRevisionForm && (
                        <div className="req-complete-drawer req-revision-drawer">
                          <div className="field">
                            <label htmlFor={`req-rev-note-${req.id}`}>
                              Detail Poin Revisi (Putaran {revCount + 1}/{maxRev})
                            </label>
                            <textarea
                              id={`req-rev-note-${req.id}`}
                              rows={3}
                              value={draft.revisionNote}
                              onChange={(e) => updateDraft(req.id, { revisionNote: e.target.value })}
                              maxLength={1000}
                              disabled={isBusy}
                            />
                          </div>
                          <button
                            type="button"
                            className="primary req-btn-revision-submit"
                            disabled={isBusy || !draft.revisionNote.trim()}
                            onClick={() =>
                              void runTransition(req, "REQUEST_REVISION", { note: draft.revisionNote })
                            }
                          >
                            {isBusy ? "Mengirim..." : "Kirim Permintaan Revisi"}
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {req.can_update_letter && (
                    <div className="req-action-block">
                      <button
                        type="button"
                        className="secondary req-btn-sm"
                        disabled={isBusy}
                        onClick={() => openLetterEditor(req)}
                      >
                        {draft.showLetterForm ? "Tutup Editor Surat / SPK" : "Perbarui Berkas Surat & 4 TTD"}
                      </button>

                      {draft.showLetterForm && (
                        <div className="req-complete-drawer">
                          <div className="req-form-grid-2">
                            <div className="field">
                              <label htmlFor={`req-upd-lnum-${req.id}`}>Nomor Surat</label>
                              <input
                                id={`req-upd-lnum-${req.id}`}
                                type="text"
                                value={draft.letterNumber}
                                onChange={(e) => updateDraft(req.id, { letterNumber: e.target.value })}
                                maxLength={120}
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
                          </div>

                          <div className="req-form-grid-2">
                            <div className="field">
                              <label htmlFor={`req-upd-ldraft-${req.id}`}>Tautan Draf Surat</label>
                              <input
                                id={`req-upd-ldraft-${req.id}`}
                                type="url"
                                value={draft.draftDocUrl}
                                onChange={(e) => updateDraft(req.id, { draftDocUrl: e.target.value })}
                                maxLength={500}
                                disabled={isBusy}
                              />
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
                              />
                            </div>
                          </div>

                          {reqKind === "PERSURATAN_BIROKRASI" && (
                            <div className="req-signoff-box">
                              <div className="req-signoff-head">
                                <strong>Checklist 4 TTD BEM ITS</strong>
                                <span
                                  className="req-signoff-count"
                                  data-complete={evaluateBemSignoffMatrix(draft.signoffMatrix).complete ? "true" : "false"}
                                >
                                  {evaluateBemSignoffMatrix(draft.signoffMatrix).signedCount}/4 TTD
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
                            </div>
                          )}

                          <div className="field">
                            <label htmlFor={`req-upd-lnote-${req.id}`}>Catatan Pembaruan</label>
                            <input
                              id={`req-upd-lnote-${req.id}`}
                              type="text"
                              value={draft.letterNote}
                              onChange={(e) => updateDraft(req.id, { letterNote: e.target.value })}
                              maxLength={1000}
                              disabled={isBusy}
                            />
                          </div>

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
                          Batalkan Request
                        </button>
                      ) : (
                        <div className="req-cancel-confirm" role="group" aria-label="Konfirmasi pembatalan request">
                          <span>Yakin batalkan?</span>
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
              <div className="req-audit-drawer-section">
                <h3>Jejak Audit &amp; Diskusi ({req.events.length})</h3>
                {req.events.length > 0 ? (
                  <ol className="req-timeline">
                    {req.events.map((ev) => (
                      <li key={ev.id} className="req-timeline-item" data-event={ev.event_type}>
                        <div className="req-timeline-head">
                          <strong>{requestEventLabels[ev.event_type]}</strong>
                          <span>{ev.actor_name} · {formatTimestamp(ev.created_at)}</span>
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
                    <button type="submit" className="secondary req-btn-sm" disabled={isBusy || !draft.comment.trim()}>
                      Kirim
                    </button>
                  </form>
                )}
              </div>
            </div>
          );
        })()}
      </SlideOverDrawer>
    </div>
  );
}
