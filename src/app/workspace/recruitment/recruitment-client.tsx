"use client";

import { memo, useDeferredValue, useMemo, useRef, useState, type FormEvent } from "react";
import { orgUnitShortLabels, positionLabels, type OrgUnitType, type Position } from "@/modules/access/policy";
import {
  allocationStatusLabels,
  allocationStatuses,
  berkasStatusLabels,
  berkasStatuses,
  candidateStageLabels,
  candidateStages,
  computeRubricAverage,
  escapeCsvCell,
  evaluationGradeLabel,
  evaluationPeriodLabels,
  evaluationPeriods,
  interviewRecommendationLabels,
  interviewRecommendations,
  onboardingRsvpLabels,
  onboardingRsvpStatuses,
  suggestedAwardTags,
  type AllocationStatus,
  type BerkasStatus,
  type CandidateStage,
  type EvaluationPeriod,
  type InterviewRecommendation,
  type OnboardingRsvp,
  type RecruitmentCandidate,
  type RecruitmentOverviewResponse,
  type StaffEvaluationItem,
} from "@/modules/recruitment/types";
import { isValidReferenceUrl } from "@/modules/requests/types";
import { LgdBankPanel } from "./lgd-bank-panel";

interface RecruitmentClientProps {
  initialData: RecruitmentOverviewResponse;
}

type ActiveTab = "oprec" | "evaluations" | "farewell";

interface CandidateFormState {
  id: string | null;
  targetWorkspaceId: string;
  secondaryWorkspaceId: string;
  fullName: string;
  nrp: string;
  email: string;
  department: string;
  batchYear: string;
  portfolioUrl: string;
  stage: CandidateStage;
  berkasScore: string;
  berkasStatus: BerkasStatus;
  divisionAssetNotes: string;
  lgdCode: string;
  allocationStatus: AllocationStatus;
  onboardingRsvp: OnboardingRsvp;
  onboardingNotes: string;
  interviewAt: string;
  recommendation: InterviewRecommendation | "";
  scoreCommitment: number | null;
  scoreCommunication: number | null;
  scoreSkill: number | null;
  scoreTeamwork: number | null;
  minutesNotes: string;
  strengths: string;
  concerns: string;
  decisionNote: string;
}

interface EvaluationFormState {
  workspaceId: string;
  staffUserId: string;
  period: EvaluationPeriod;
  attendanceScore: number;
  deliveryScore: number;
  initiativeScore: number;
  communicationScore: number;
  appreciationNote: string;
  improvementNote: string;
  farewellNominee: boolean;
  farewellAwardTag: string;
}

const DECISION_STAGES: ReadonlySet<CandidateStage> = new Set(["ACCEPTED", "WAITLIST", "REJECTED"]);

const SCORE_LEVELS: ReadonlyArray<{ value: number; short: string }> = [
  { value: 1, short: "1 · Kurang" },
  { value: 2, short: "2 · Cukup" },
  { value: 3, short: "3 · Baik" },
  { value: 4, short: "4 · Sangat Baik" },
  { value: 5, short: "5 · Istimewa" },
];

function formatUnitShort(unitType: OrgUnitType | null): string {
  if (!unitType) return "Unit";
  return orgUnitShortLabels[unitType];
}

function formatPositionLabel(rawPos: string): string {
  if (rawPos in positionLabels) {
    return positionLabels[rawPos as Position];
  }
  return rawPos;
}

function formatWibDateTime(iso: string | null): string {
  if (!iso) return "Belum dijadwalkan";
  const parsed = new Date(iso);
  if (Number.isNaN(parsed.getTime())) return iso;
  try {
    return `${new Intl.DateTimeFormat("id-ID", {
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "Asia/Jakarta",
    }).format(parsed)} WIB`;
  } catch {
    return iso;
  }
}

function isoToWibDatetimeLocal(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Jakarta",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).formatToParts(date);
    const lookup = (type: string) => parts.find((p) => p.type === type)?.value ?? "00";
    const hour = lookup("hour") === "24" ? "00" : lookup("hour");
    return `${lookup("year")}-${lookup("month")}-${lookup("day")}T${hour}:${lookup("minute")}`;
  } catch {
    return "";
  }
}

function parseSafePortfolioUrl(raw: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed || !isValidReferenceUrl(trimmed) || /[\s<>|"']/.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    return parsed.protocol === "https:" ? parsed.toString() : null;
  } catch {
    return null;
  }
}

function scoreTone(avg: number): "excellent" | "good" | "steady" | "attention" {
  if (avg >= 4.5) return "excellent";
  if (avg >= 3.8) return "good";
  if (avg >= 3.0) return "steady";
  return "attention";
}

function isRecruitmentOverviewResponse(value: unknown): value is RecruitmentOverviewResponse {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  return Array.isArray(record.units) && Array.isArray(record.candidates);
}

function triggerCsvDownload(filename: string, csvContent: string) {
  const blob = new Blob([`\uFEFF${csvContent}`], { type: "text/csv;charset=utf-8;" });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function createEmptyCandidateForm(defaultWorkspaceId: string): CandidateFormState {
  return {
    id: null,
    targetWorkspaceId: defaultWorkspaceId,
    secondaryWorkspaceId: "",
    fullName: "",
    nrp: "",
    email: "",
    department: "",
    batchYear: "",
    portfolioUrl: "",
    stage: "SCREENING",
    berkasScore: "",
    berkasStatus: "PENDING",
    divisionAssetNotes: "",
    lgdCode: "",
    allocationStatus: "PENDING",
    onboardingRsvp: "BELUM_KONFIRMASI",
    onboardingNotes: "",
    interviewAt: "",
    recommendation: "",
    scoreCommitment: null,
    scoreCommunication: null,
    scoreSkill: null,
    scoreTeamwork: null,
    minutesNotes: "",
    strengths: "",
    concerns: "",
    decisionNote: "",
  };
}

function candidateToFormState(candidate: RecruitmentCandidate): CandidateFormState {
  return {
    id: candidate.id,
    targetWorkspaceId: candidate.target_workspace_id,
    secondaryWorkspaceId: candidate.secondary_workspace_id ?? "",
    fullName: candidate.full_name,
    nrp: candidate.nrp ?? "",
    email: candidate.email ?? "",
    department: candidate.department ?? "",
    batchYear: candidate.batch_year ?? "",
    portfolioUrl: candidate.portfolio_url ?? "",
    stage: candidate.stage,
    berkasScore:
      candidate.berkas_score !== null && candidate.berkas_score !== undefined
        ? String(candidate.berkas_score)
        : "",
    berkasStatus: candidate.berkas_status ?? "PENDING",
    divisionAssetNotes: candidate.division_asset_notes ?? "",
    lgdCode: candidate.lgd_code ?? "",
    allocationStatus: candidate.allocation_status ?? "PENDING",
    onboardingRsvp: candidate.onboarding_rsvp ?? "BELUM_KONFIRMASI",
    onboardingNotes: candidate.onboarding_notes ?? "",
    interviewAt: isoToWibDatetimeLocal(candidate.interview_at),
    recommendation: candidate.recommendation ?? "",
    scoreCommitment: candidate.score_commitment,
    scoreCommunication: candidate.score_communication,
    scoreSkill: candidate.score_skill,
    scoreTeamwork: candidate.score_teamwork,
    minutesNotes: candidate.minutes_notes ?? "",
    strengths: candidate.strengths ?? "",
    concerns: candidate.concerns ?? "",
    decisionNote: candidate.decision_note ?? "",
  };
}

function createDefaultEvaluationForm(
  defaultWorkspaceId: string,
  defaultStaffId: string,
): EvaluationFormState {
  return {
    workspaceId: defaultWorkspaceId,
    staffUserId: defaultStaffId,
    period: "PRA_EVENT",
    attendanceScore: 4,
    deliveryScore: 4,
    initiativeScore: 4,
    communicationScore: 4,
    appreciationNote: "",
    improvementNote: "",
    farewellNominee: false,
    farewellAwardTag: "",
  };
}

const ScorePicker = memo(function ScorePicker({
  idPrefix,
  label,
  hint,
  value,
  onChange,
  optional = false,
}: {
  idPrefix: string;
  label: string;
  hint: string;
  value: number | null;
  onChange: (next: number | null) => void;
  optional?: boolean;
}) {
  return (
    <fieldset className="recruitment-rubric-item">
      <div className="recruitment-rubric-head">
        <legend className="recruitment-rubric-label">{label}</legend>
        <span className="recruitment-rubric-selected">
          {value !== null ? `${value} / 5` : "Belum diisi"}
        </span>
      </div>
      <p className="recruitment-rubric-hint">{hint}</p>
      <div className="recruitment-score-row" role="group" aria-label={label}>
        {SCORE_LEVELS.map((level) => {
          const active = value === level.value;
          return (
            <button
              key={`${idPrefix}-${level.value}`}
              type="button"
              className={`recruitment-score-btn ${active ? "recruitment-score-btn-active" : ""}`}
              aria-pressed={active}
              title={level.short}
              onClick={() => {
                if (optional && active) {
                  onChange(null);
                } else {
                  onChange(level.value);
                }
              }}
            >
              {level.value}
            </button>
          );
        })}
        {optional && value !== null && (
          <button
            type="button"
            className="recruitment-score-clear"
            onClick={() => onChange(null)}
            title="Kosongkan skor ini"
          >
            Reset
          </button>
        )}
      </div>
    </fieldset>
  );
});

function LoadingSkeletonGrid({ count = 3 }: { count?: number }) {
  return (
    <div className="recruitment-skeleton-stack" aria-live="polite" aria-busy="true">
      <span className="sr-only">Memuat ulang data rekrutmen dan penilaian staff…</span>
      {Array.from({ length: count }).map((_, idx) => (
        <div key={`skeleton-${idx}`} className="recruitment-skeleton-card">
          <div className="recruitment-skeleton-row">
            <span className="skeleton-bar recruitment-sk-pill" />
            <span className="skeleton-bar recruitment-sk-pill-sm" />
          </div>
          <span className="skeleton-bar skeleton-bar-lg" />
          <span className="skeleton-bar skeleton-bar-sm" />
          <div className="recruitment-skeleton-row">
            <span className="skeleton-bar recruitment-sk-meta" />
            <span className="skeleton-bar recruitment-sk-meta" />
          </div>
        </div>
      ))}
    </div>
  );
}

export function RecruitmentClient({ initialData }: RecruitmentClientProps) {
  const [data, setData] = useState<RecruitmentOverviewResponse>(initialData);
  const [activeTab, setActiveTab] = useState<ActiveTab>("oprec");
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [globalNotice, setGlobalNotice] = useState<{
    kind: "success" | "error" | "info";
    text: string;
  } | null>(null);

  // --- Tab 1: Oprec state ---
  const [oprecUnitFilter, setOprecUnitFilter] = useState<string>("ALL");
  const [oprecStageFilter, setOprecStageFilter] = useState<CandidateStage | "ALL">("ALL");
  const [oprecBerkasFilter, setOprecBerkasFilter] = useState<BerkasStatus | "ALL">("ALL");
  const [oprecAllocationFilter, setOprecAllocationFilter] = useState<AllocationStatus | "ALL">(
    "ALL",
  );
  const [oprecSearch, setOprecSearch] = useState("");
  const deferredOprecSearch = useDeferredValue(oprecSearch);
  const [showCandidateForm, setShowCandidateForm] = useState(false);
  const [candidateForm, setCandidateForm] = useState<CandidateFormState>(() =>
    createEmptyCandidateForm(initialData.units[0]?.id ?? ""),
  );
  const [candidateSaving, setCandidateSaving] = useState(false);
  const [candidateFormError, setCandidateFormError] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const candidateFormRef = useRef<HTMLDivElement | null>(null);

  // --- Tab 2: Evaluasi Staff state ---
  const evaluableUnits = useMemo(
    () => data.units.filter((u) => u.can_evaluate),
    [data.units],
  );
  const [evalUnitFilter, setEvalUnitFilter] = useState<string>("ALL");
  const [evalPeriodFilter, setEvalPeriodFilter] = useState<EvaluationPeriod | "ALL">("ALL");
  const [evalSearch, setEvalSearch] = useState("");
  const deferredEvalSearch = useDeferredValue(evalSearch);
  const [showEvalForm, setShowEvalForm] = useState(false);
  const [evalForm, setEvalForm] = useState<EvaluationFormState>(() => {
    const firstUnit = initialData.units.find((u) => u.can_evaluate)?.id ?? "";
    const firstStaff =
      initialData.evaluable_staff.find((s) => s.workspace_id === firstUnit)?.user_id ?? "";
    return createDefaultEvaluationForm(firstUnit, firstStaff);
  });
  const [evalSaving, setEvalSaving] = useState(false);
  const [evalFormError, setEvalFormError] = useState<string | null>(null);
  const evalFormRef = useRef<HTMLDivElement | null>(null);

  // --- Tab 3: Farewell Shortlist state ---
  const [farewellUnitFilter, setFarewellUnitFilter] = useState<string>("ALL");
  const [farewellOnlyNominees, setFarewellOnlyNominees] = useState(false);

  const safeActiveTab: ActiveTab = data.can_evaluate_staff ? activeTab : "oprec";

  async function refreshOverview(silent = false) {
    setIsRefreshing(true);
    if (!silent) {
      setGlobalNotice(null);
    }
    try {
      const response = await fetch("/api/recruitment", {
        method: "GET",
        cache: "no-store",
      });
      const payload: unknown = await response.json().catch(() => null);

      if (!response.ok || !isRecruitmentOverviewResponse(payload)) {
        const errorMessage =
          typeof payload === "object" &&
          payload !== null &&
          "error" in payload &&
          typeof (payload as { error?: unknown }).error === "string"
            ? (payload as { error: string }).error
            : "Gagal memuat ulang data Oprec dan penilaian staff.";
        setGlobalNotice({
          kind: "error",
          text: errorMessage,
        });
        return;
      }

      setData(payload);
    } catch {
      setGlobalNotice({
        kind: "error",
        text: "Koneksi terganggu saat memuat ulang data. Coba lagi beberapa saat.",
      });
    } finally {
      setIsRefreshing(false);
    }
  }

  // --- Computed values: Tab 1 (Oprec) ---
  const unitScopedCandidates = useMemo(() => {
    if (oprecUnitFilter === "ALL") return data.candidates;
    return data.candidates.filter((c) => c.target_workspace_id === oprecUnitFilter);
  }, [data.candidates, oprecUnitFilter]);

  const oprecStats = useMemo(() => {
    let interview = 0;
    let accepted = 0;
    let waitlist = 0;
    let screening = 0;
    let rejected = 0;
    let lolosBerkas = 0;
    let diperebutkan = 0;
    let fiksasi = 0;
    for (const c of unitScopedCandidates) {
      if (c.stage === "SCREENING") screening++;
      else if (c.stage === "INTERVIEW") interview++;
      else if (c.stage === "ACCEPTED") accepted++;
      else if (c.stage === "WAITLIST") waitlist++;
      else if (c.stage === "REJECTED") rejected++;
      if (c.berkas_status === "LOLOS_BERKAS") lolosBerkas++;
      if (c.allocation_status === "DIPEREBUTKAN") diperebutkan++;
      else if (c.allocation_status === "FIKSASI") fiksasi++;
    }
    return {
      total: unitScopedCandidates.length,
      screening,
      interview,
      accepted,
      waitlist,
      rejected,
      lolosBerkas,
      diperebutkan,
      fiksasi,
    };
  }, [unitScopedCandidates]);

  const activeLgdCodes = useMemo(
    () => (data.lgd_codes ?? []).filter((item) => item.is_active),
    [data.lgd_codes],
  );

  const unitsById = useMemo(
    () => new Map(data.units.map((u) => [u.id, u])),
    [data.units],
  );

  const filteredCandidates = useMemo(() => {
    const query = deferredOprecSearch.trim().toLowerCase();
    return unitScopedCandidates.filter((candidate) => {
      if (oprecStageFilter !== "ALL" && candidate.stage !== oprecStageFilter) return false;
      if (
        oprecBerkasFilter !== "ALL" &&
        (candidate.berkas_status ?? "PENDING") !== oprecBerkasFilter
      ) {
        return false;
      }
      if (
        oprecAllocationFilter !== "ALL" &&
        (candidate.allocation_status ?? "PENDING") !== oprecAllocationFilter
      ) {
        return false;
      }
      if (!query) return true;
      return (
        candidate.full_name.toLowerCase().includes(query) ||
        (candidate.nrp ?? "").toLowerCase().includes(query) ||
        (candidate.department ?? "").toLowerCase().includes(query) ||
        (candidate.email ?? "").toLowerCase().includes(query) ||
        candidate.target_name.toLowerCase().includes(query) ||
        (candidate.lgd_code ?? "").toLowerCase().includes(query) ||
        (candidate.division_asset_notes ?? "").toLowerCase().includes(query) ||
        (candidate.onboarding_notes ?? "").toLowerCase().includes(query) ||
        candidate.minutes_notes.toLowerCase().includes(query)
      );
    });
  }, [
    unitScopedCandidates,
    oprecStageFilter,
    oprecBerkasFilter,
    oprecAllocationFilter,
    deferredOprecSearch,
  ]);

  const acceptedForCsv = useMemo(
    () => unitScopedCandidates.filter((c) => c.stage === "ACCEPTED"),
    [unitScopedCandidates],
  );

  const selectedTargetUnit = useMemo(
    () => (candidateForm.targetWorkspaceId ? (unitsById.get(candidateForm.targetWorkspaceId) ?? null) : null),
    [unitsById, candidateForm.targetWorkspaceId],
  );
  const canDecideSelectedUnit = selectedTargetUnit?.can_decide ?? false;

  const candidatePreviewAvg = useMemo(
    () =>
      computeRubricAverage([
        candidateForm.scoreCommitment,
        candidateForm.scoreCommunication,
        candidateForm.scoreSkill,
        candidateForm.scoreTeamwork,
      ]),
    [
      candidateForm.scoreCommitment,
      candidateForm.scoreCommunication,
      candidateForm.scoreSkill,
      candidateForm.scoreTeamwork,
    ],
  );

  const portfolioPreviewValid = useMemo(() => {
    const trimmed = candidateForm.portfolioUrl.trim();
    if (!trimmed) return true;
    return isValidReferenceUrl(trimmed) && !/[\s<>|"']/.test(trimmed);
  }, [candidateForm.portfolioUrl]);

  // --- Computed values: Tab 2 (Evaluations) ---
  const staffByWorkspace = useMemo(() => {
    const map = new Map<string, RecruitmentOverviewResponse["evaluable_staff"]>();
    for (const staff of data.evaluable_staff) {
      const list = map.get(staff.workspace_id);
      if (list) list.push(staff);
      else map.set(staff.workspace_id, [staff]);
    }
    return map;
  }, [data.evaluable_staff]);

  const evaluationsByCompositeKey = useMemo(
    () =>
      new Map(
        data.evaluations.map((ev) => [
          `${ev.workspace_id}:${ev.staff_user_id}:${ev.period}`,
          ev,
        ]),
      ),
    [data.evaluations],
  );

  const staffOptionsForSelectedUnit = useMemo(() => {
    if (!evalForm.workspaceId) return [];
    return staffByWorkspace.get(evalForm.workspaceId) ?? [];
  }, [staffByWorkspace, evalForm.workspaceId]);

  const selectedStaffTelemetry = useMemo(
    () =>
      staffOptionsForSelectedUnit.find((s) => s.user_id === evalForm.staffUserId) ?? null,
    [staffOptionsForSelectedUnit, evalForm.staffUserId],
  );

  const existingEvaluationMatch = useMemo(
    () =>
      evaluationsByCompositeKey.get(
        `${evalForm.workspaceId}:${evalForm.staffUserId}:${evalForm.period}`,
      ) ?? null,
    [evaluationsByCompositeKey, evalForm.workspaceId, evalForm.staffUserId, evalForm.period],
  );

  const evalPreviewAvg = useMemo(
    () =>
      computeRubricAverage([
        evalForm.attendanceScore,
        evalForm.deliveryScore,
        evalForm.initiativeScore,
        evalForm.communicationScore,
      ]) ?? 0,
    [
      evalForm.attendanceScore,
      evalForm.deliveryScore,
      evalForm.initiativeScore,
      evalForm.communicationScore,
    ],
  );

  const filteredEvaluations = useMemo(() => {
    const query = deferredEvalSearch.trim().toLowerCase();
    return data.evaluations.filter((ev) => {
      if (evalUnitFilter !== "ALL" && ev.workspace_id !== evalUnitFilter) return false;
      if (evalPeriodFilter !== "ALL" && ev.period !== evalPeriodFilter) return false;
      if (!query) return true;
      return (
        ev.staff_name.toLowerCase().includes(query) ||
        ev.staff_username.toLowerCase().includes(query) ||
        ev.workspace_name.toLowerCase().includes(query) ||
        (ev.farewell_award_tag ?? "").toLowerCase().includes(query)
      );
    });
  }, [data.evaluations, evalUnitFilter, evalPeriodFilter, deferredEvalSearch]);

  // --- Computed values: Tab 3 (Farewell Shortlist) ---
  const farewellUnitNames = useMemo(() => {
    const names = new Set<string>();
    for (const item of data.farewell_shortlist) {
      if (item.workspace_name) names.add(item.workspace_name);
    }
    return Array.from(names).sort((a, b) => a.localeCompare(b, "id"));
  }, [data.farewell_shortlist]);

  const filteredShortlist = useMemo(() => {
    return data.farewell_shortlist.filter((item) => {
      if (farewellUnitFilter !== "ALL" && item.workspace_name !== farewellUnitFilter) return false;
      if (farewellOnlyNominees && item.nominee_votes <= 0) return false;
      return true;
    });
  }, [data.farewell_shortlist, farewellUnitFilter, farewellOnlyNominees]);

  const farewellSummary = useMemo(() => {
    let nominatedCount = 0;
    let highestAvg = 0;
    for (const item of data.farewell_shortlist) {
      if (item.nominee_votes > 0) nominatedCount++;
      if (item.avg_total > highestAvg) highestAvg = item.avg_total;
    }
    return {
      totalEvaluated: data.farewell_shortlist.length,
      nominatedCount,
      highestAvg,
    };
  }, [data.farewell_shortlist]);

  // --- Handlers: Tab 1 (Oprec) ---
  function openCreateCandidateForm() {
    const preferredUnit =
      oprecUnitFilter !== "ALL" ? oprecUnitFilter : (data.units[0]?.id ?? "");
    setCandidateForm(createEmptyCandidateForm(preferredUnit));
    setCandidateFormError(null);
    setShowCandidateForm(true);
    window.requestAnimationFrame(() => {
      candidateFormRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    });
  }

  function openEditCandidateForm(candidate: RecruitmentCandidate) {
    setCandidateForm(candidateToFormState(candidate));
    setCandidateFormError(null);
    setConfirmDeleteId(null);
    setShowCandidateForm(true);
    window.requestAnimationFrame(() => {
      candidateFormRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    });
  }

  function handleTargetUnitChange(nextUnitId: string) {
    const unit = unitsById.get(nextUnitId);
    setCandidateForm((prev) => {
      const nextStage =
        !unit?.can_decide && DECISION_STAGES.has(prev.stage) ? "INTERVIEW" : prev.stage;
      const nextAllocation =
        !unit?.can_decide && prev.allocationStatus === "FIKSASI"
          ? "DIPEREBUTKAN"
          : prev.allocationStatus;
      const nextSecondary = prev.secondaryWorkspaceId === nextUnitId ? "" : prev.secondaryWorkspaceId;
      return {
        ...prev,
        targetWorkspaceId: nextUnitId,
        secondaryWorkspaceId: nextSecondary,
        stage: nextStage,
        allocationStatus: nextAllocation,
      };
    });
  }

  async function handleCandidateSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setCandidateFormError(null);
    setGlobalNotice(null);

    if (!candidateForm.targetWorkspaceId) {
      setCandidateFormError("Pilih Divisi atau Sub-Divisi tujuan utama terlebih dahulu.");
      return;
    }
    const trimmedName = candidateForm.fullName.trim();
    if (trimmedName.length < 2 || trimmedName.length > 120) {
      setCandidateFormError("Nama lengkap pendaftar harus antara 2 dan 120 karakter.");
      return;
    }
    if (!portfolioPreviewValid) {
      setCandidateFormError(
        "Tautan CV/portofolio harus menggunakan domain drive.google.com, docs.google.com, atau canva.com.",
      );
      return;
    }
    if (DECISION_STAGES.has(candidateForm.stage) && !canDecideSelectedUnit) {
      setCandidateFormError(
        "Hanya Kasubdiv/Wakasubdiv ke atas yang dapat menetapkan tahap Diterima, Waitlist, atau Belum Lolos.",
      );
      return;
    }
    if (candidateForm.allocationStatus === "FIKSASI" && !canDecideSelectedUnit) {
      setCandidateFormError(
        "Hanya Kasubdiv/Wakasubdiv ke atas yang dapat menetapkan status Fiksasi alokasi sidang perebutan.",
      );
      return;
    }
    let parsedBerkasScore: number | null = null;
    if (candidateForm.berkasScore.trim() !== "") {
      const val = Number(candidateForm.berkasScore.trim());
      if (!Number.isFinite(val) || val < 0 || val > 99.99) {
        setCandidateFormError("Skor seleksi berkas harus berupa angka antara 0 dan 99.99.");
        return;
      }
      parsedBerkasScore = Math.round(val * 100) / 100;
    }

    setCandidateSaving(true);
    try {
      const response = await fetch("/api/recruitment", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "SAVE",
          id: candidateForm.id,
          targetWorkspaceId: candidateForm.targetWorkspaceId,
          secondaryWorkspaceId: candidateForm.secondaryWorkspaceId || null,
          fullName: trimmedName,
          nrp: candidateForm.nrp.trim() || null,
          email: candidateForm.email.trim() || null,
          department: candidateForm.department.trim() || null,
          batchYear: candidateForm.batchYear.trim() || null,
          portfolioUrl: candidateForm.portfolioUrl.trim() || null,
          stage: candidateForm.stage,
          berkasScore: parsedBerkasScore,
          berkasStatus: candidateForm.berkasStatus,
          divisionAssetNotes: candidateForm.divisionAssetNotes.trim() || null,
          lgdCode: candidateForm.lgdCode.trim().toUpperCase() || null,
          allocationStatus: candidateForm.allocationStatus,
          onboardingRsvp: candidateForm.onboardingRsvp,
          onboardingNotes: candidateForm.onboardingNotes.trim() || null,
          interviewAt: candidateForm.interviewAt.trim() || null,
          recommendation: candidateForm.recommendation || null,
          scoreCommitment: candidateForm.scoreCommitment,
          scoreCommunication: candidateForm.scoreCommunication,
          scoreSkill: candidateForm.scoreSkill,
          scoreTeamwork: candidateForm.scoreTeamwork,
          minutesNotes: candidateForm.minutesNotes,
          strengths: candidateForm.strengths.trim() || null,
          concerns: candidateForm.concerns.trim() || null,
          decisionNote: candidateForm.decisionNote.trim() || null,
        }),
      });
      const payload = (await response.json().catch(() => null)) as
        | { id?: string; error?: string }
        | null;

      if (!response.ok || !payload?.id) {
        setCandidateFormError(payload?.error || "Data kandidat Oprec gagal disimpan.");
        return;
      }

      const wasEditing = Boolean(candidateForm.id);
      setShowCandidateForm(false);
      setCandidateForm(createEmptyCandidateForm(candidateForm.targetWorkspaceId));
      setGlobalNotice({
        kind: "success",
        text: wasEditing
          ? `Perubahan notulensi untuk ${trimmedName} berhasil disimpan.`
          : `Kandidat ${trimmedName} berhasil ditambahkan ke daftar Oprec.`,
      });
      await refreshOverview(true);
    } catch {
      setCandidateFormError("Koneksi terganggu saat menyimpan data kandidat. Coba lagi.");
    } finally {
      setCandidateSaving(false);
    }
  }

  async function handleDeleteCandidate(candidate: RecruitmentCandidate) {
    setDeletingId(candidate.id);
    setGlobalNotice(null);
    try {
      const response = await fetch("/api/recruitment", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "DELETE", id: candidate.id }),
      });
      const payload = (await response.json().catch(() => null)) as
        | { id?: string; error?: string }
        | null;
      if (!response.ok || !payload?.id) {
        setGlobalNotice({
          kind: "error",
          text: payload?.error || "Data kandidat gagal dihapus.",
        });
        return;
      }
      setConfirmDeleteId(null);
      if (candidateForm.id === candidate.id) {
        setShowCandidateForm(false);
        setCandidateForm(createEmptyCandidateForm(data.units[0]?.id ?? ""));
      }
      setGlobalNotice({
        kind: "success",
        text: `Kandidat ${candidate.full_name} berhasil dihapus.`,
      });
      await refreshOverview(true);
    } catch {
      setGlobalNotice({
        kind: "error",
        text: "Koneksi terganggu saat menghapus kandidat.",
      });
    } finally {
      setDeletingId(null);
    }
  }

  function handleExportAcceptedCsv() {
    if (acceptedForCsv.length === 0) {
      setGlobalNotice({
        kind: "info",
        text: "Belum ada kandidat berstatus Diterima pada cakupan filter unit saat ini.",
      });
      return;
    }

    const lines = [
      ["email", "position", "sub_event", "full_name"].map(escapeCsvCell).join(","),
      ...acceptedForCsv.map((candidate) =>
        [
          candidate.email?.trim() || candidate.nrp?.trim() || "",
          "STAFF",
          "",
          candidate.full_name,
        ]
          .map(escapeCsvCell)
          .join(","),
      ),
    ];

    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(
      new Date(),
    );
    triggerCsvDownload(`roster-oprec-diterima-${today}.csv`, lines.join("\r\n"));
    setGlobalNotice({
      kind: "success",
      text: `Berhasil mengunduh CSV ${acceptedForCsv.length} kandidat Diterima (siap diimpor di Upload CSV Roster workspace).`,
    });
  }

  // --- Handlers: Tab 2 (Evaluations) ---
  function openCreateEvalForm() {
    const preferredUnit =
      evalUnitFilter !== "ALL"
        ? evalUnitFilter
        : (evaluableUnits[0]?.id ?? "");
    const firstStaff =
      data.evaluable_staff.find((s) => s.workspace_id === preferredUnit)?.user_id ?? "";
    setEvalForm(createDefaultEvaluationForm(preferredUnit, firstStaff));
    setEvalFormError(null);
    setShowEvalForm(true);
    window.requestAnimationFrame(() => {
      evalFormRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    });
  }

  function loadEvaluationIntoForm(item: StaffEvaluationItem) {
    setEvalForm({
      workspaceId: item.workspace_id,
      staffUserId: item.staff_user_id,
      period: item.period,
      attendanceScore: item.attendance_score,
      deliveryScore: item.delivery_score,
      initiativeScore: item.initiative_score,
      communicationScore: item.communication_score,
      appreciationNote: item.appreciation_note ?? "",
      improvementNote: item.improvement_note ?? "",
      farewellNominee: item.farewell_nominee,
      farewellAwardTag: item.farewell_award_tag ?? "",
    });
    setEvalFormError(null);
    setShowEvalForm(true);
    window.requestAnimationFrame(() => {
      evalFormRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    });
  }

  function handleEvalUnitChange(nextWorkspaceId: string) {
    const matchingStaff = staffByWorkspace.get(nextWorkspaceId) ?? [];
    setEvalForm((prev) => ({
      ...prev,
      workspaceId: nextWorkspaceId,
      staffUserId: matchingStaff[0]?.user_id ?? "",
    }));
  }

  async function handleEvaluationSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setEvalFormError(null);
    setGlobalNotice(null);

    if (!evalForm.workspaceId || !evalForm.staffUserId) {
      setEvalFormError("Pilih unit dan nama staff yang akan dinilai.");
      return;
    }

    setEvalSaving(true);
    try {
      const response = await fetch("/api/recruitment/evaluations", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          workspaceId: evalForm.workspaceId,
          staffUserId: evalForm.staffUserId,
          period: evalForm.period,
          attendanceScore: evalForm.attendanceScore,
          deliveryScore: evalForm.deliveryScore,
          initiativeScore: evalForm.initiativeScore,
          communicationScore: evalForm.communicationScore,
          appreciationNote: evalForm.appreciationNote.trim() || null,
          improvementNote: evalForm.improvementNote.trim() || null,
          farewellNominee: evalForm.farewellNominee,
          farewellAwardTag: evalForm.farewellNominee
            ? evalForm.farewellAwardTag.trim() || null
            : null,
        }),
      });
      const payload = (await response.json().catch(() => null)) as
        | { id?: string; error?: string }
        | null;

      if (!response.ok || !payload?.id) {
        setEvalFormError(payload?.error || "Penilaian kinerja staff gagal disimpan.");
        return;
      }

      const staffLabel = selectedStaffTelemetry?.name ?? "staff terpilih";
      setShowEvalForm(false);
      setGlobalNotice({
        kind: "success",
        text: `Penilaian ${staffLabel} (${evaluationPeriodLabels[evalForm.period]}) berhasil disimpan dan shortlist Farewell diperbarui.`,
      });
      await refreshOverview(true);
    } catch {
      setEvalFormError("Koneksi terganggu saat menyimpan penilaian staff. Coba lagi.");
    } finally {
      setEvalSaving(false);
    }
  }

  // --- Handlers: Tab 3 (Farewell CSV) ---
  function handleExportFarewellCsv() {
    if (filteredShortlist.length === 0) {
      setGlobalNotice({
        kind: "info",
        text: "Belum ada data shortlist evaluasi untuk diunduh.",
      });
      return;
    }

    const lines = [
      [
        "Peringkat",
        "Nama Staff",
        "Username / NRP",
        "Unit",
        "Rata-rata Skor",
        "Predikat",
        "Jumlah Evaluasi",
        "Suara Nominasi Farewell",
        "Kategori Award",
        "Kehadiran Rapat QR",
      ]
        .map(escapeCsvCell)
        .join(","),
      ...filteredShortlist.map((item, idx) =>
        [
          idx + 1,
          item.staff_name,
          `@${item.staff_username}`,
          item.workspace_name,
          item.avg_total.toFixed(2),
          evaluationGradeLabel(item.avg_total),
          item.eval_count,
          item.nominee_votes,
          item.award_tags.join("; "),
          item.meeting_checkins_count,
        ]
          .map(escapeCsvCell)
          .join(","),
      ),
    ];

    const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta" }).format(
      new Date(),
    );
    triggerCsvDownload(`evaluasi-best-staff-farewell-${today}.csv`, lines.join("\r\n"));
    setGlobalNotice({
      kind: "success",
      text: `Berhasil mengunduh CSV Evaluasi & Shortlist Farewell (${filteredShortlist.length} staff).`,
    });
  }

  return (
    <div className="recruitment-layout">
      {/* Bilah Tab Ruang Kerja + Tombol Muat Ulang */}
      <div className="recruitment-tabs-bar">
        <div className="recruitment-tablist" role="tablist" aria-label="Ruang kerja Oprec dan Penilaian Staff">
          <button
            id="tab-oprec"
            type="button"
            role="tab"
            aria-selected={safeActiveTab === "oprec"}
            aria-controls="panel-oprec"
            className={`recruitment-tab ${safeActiveTab === "oprec" ? "recruitment-tab-active" : ""}`}
            onClick={() => setActiveTab("oprec")}
          >
            <span>Notulensi Oprec Staff</span>
            <span className="recruitment-tab-count">{data.candidates.length}</span>
          </button>

          {data.can_evaluate_staff && (
            <>
              <button
                id="tab-evaluations"
                type="button"
                role="tab"
                aria-selected={safeActiveTab === "evaluations"}
                aria-controls="panel-evaluations"
                className={`recruitment-tab ${safeActiveTab === "evaluations" ? "recruitment-tab-active" : ""}`}
                onClick={() => setActiveTab("evaluations")}
              >
                <span>Penilaian Staff (Kasubdiv &amp; Wakasubdiv)</span>
                <span className="recruitment-tab-count">{data.evaluations.length}</span>
              </button>

              <button
                id="tab-farewell"
                type="button"
                role="tab"
                aria-selected={safeActiveTab === "farewell"}
                aria-controls="panel-farewell"
                className={`recruitment-tab recruitment-tab-farewell ${safeActiveTab === "farewell" ? "recruitment-tab-active" : ""}`}
                onClick={() => setActiveTab("farewell")}
              >
                <span>Shortlist Best Staff &amp; Farewell</span>
                <span className="recruitment-tab-count">{data.farewell_shortlist.length}</span>
              </button>
            </>
          )}
        </div>

        <button
          type="button"
          className="secondary recruitment-refresh-btn"
          disabled={isRefreshing}
          onClick={() => void refreshOverview(false)}
        >
          {isRefreshing ? "Menyegarkan…" : "Muat Ulang Data"}
        </button>
      </div>

      {globalNotice && (
        <p
          role={globalNotice.kind === "error" ? "alert" : "status"}
          className={`notice notice-${globalNotice.kind} recruitment-global-notice`}
        >
          {globalNotice.text}
        </p>
      )}

      {/* ================================================================= */}
      {/* TAB 1: NOTULENSI OPREC STAFF                                      */}
      {/* ================================================================= */}
      {safeActiveTab === "oprec" && (
        <section
          id="panel-oprec"
          role="tabpanel"
          aria-labelledby="tab-oprec"
          className="recruitment-panel"
        >
          {/* Strip KPI Oprec */}
          <div className="recruitment-kpi-strip stagger-children">
            <article className="recruitment-kpi-card recruitment-kpi-total">
              <span className="recruitment-kpi-label">Total Pendaftar</span>
              <strong className="recruitment-kpi-value">{oprecStats.total}</strong>
              <span className="recruitment-kpi-hint">
                {oprecUnitFilter === "ALL" ? "Seluruh unit dalam cakupan" : "Pada unit terpilih"}
              </span>
            </article>
            <article className="recruitment-kpi-card recruitment-kpi-interview">
              <span className="recruitment-kpi-label">Tahap Wawancara</span>
              <strong className="recruitment-kpi-value">{oprecStats.interview}</strong>
              <span className="recruitment-kpi-hint">
                Lolos berkas: {oprecStats.lolosBerkas} · Screening: {oprecStats.screening}
              </span>
            </article>
            <article className="recruitment-kpi-card recruitment-kpi-accepted">
              <span className="recruitment-kpi-label">Diterima</span>
              <strong className="recruitment-kpi-value">{oprecStats.accepted}</strong>
              <span className="recruitment-kpi-hint">
                Fiksasi alokasi: {oprecStats.fiksasi} · Siap CSV Roster
              </span>
            </article>
            <article className="recruitment-kpi-card recruitment-kpi-waitlist">
              <span className="recruitment-kpi-label">Sidang Perebutan</span>
              <strong className="recruitment-kpi-value">{oprecStats.diperebutkan}</strong>
              <span className="recruitment-kpi-hint">
                Waitlist: {oprecStats.waitlist} · Belum lolos: {oprecStats.rejected}
              </span>
            </article>
          </div>

          {/* Bank Kode Soal LGD (Rubrik Skala 1-4) */}
          <LgdBankPanel
            units={data.units}
            codes={data.lgd_codes ?? []}
            activeUnitFilter={oprecUnitFilter}
            onChanged={async (notice) => {
              setGlobalNotice(notice);
              if (notice.kind === "success") {
                await refreshOverview(true);
              }
            }}
          />

          {/* Toolbar Filter, Pencarian & Aksi */}
          <div className="recruitment-toolbar">
            <div className="recruitment-toolbar-top">
              <div className="recruitment-filter-controls">
                <div className="recruitment-inline-field">
                  <label htmlFor="oprec-unit-filter" className="sr-only">
                    Filter unit tujuan Oprec
                  </label>
                  <select
                    id="oprec-unit-filter"
                    value={oprecUnitFilter}
                    onChange={(e) => setOprecUnitFilter(e.target.value)}
                  >
                    <option value="ALL">Semua Unit ({data.units.length})</option>
                    {data.units.map((unit) => (
                      <option key={unit.id} value={unit.id}>
                        {unit.name} · {formatUnitShort(unit.unit_type)}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="recruitment-inline-field">
                  <label htmlFor="oprec-berkas-filter" className="sr-only">
                    Filter status seleksi berkas
                  </label>
                  <select
                    id="oprec-berkas-filter"
                    value={oprecBerkasFilter}
                    onChange={(e) =>
                      setOprecBerkasFilter(e.target.value as BerkasStatus | "ALL")
                    }
                  >
                    <option value="ALL">Semua Berkas</option>
                    {berkasStatuses.map((status) => (
                      <option key={status} value={status}>
                        {berkasStatusLabels[status]}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="recruitment-inline-field">
                  <label htmlFor="oprec-allocation-filter" className="sr-only">
                    Filter status sidang perebutan
                  </label>
                  <select
                    id="oprec-allocation-filter"
                    value={oprecAllocationFilter}
                    onChange={(e) =>
                      setOprecAllocationFilter(e.target.value as AllocationStatus | "ALL")
                    }
                  >
                    <option value="ALL">Semua Pleno Alokasi</option>
                    {allocationStatuses.map((status) => (
                      <option key={status} value={status}>
                        {allocationStatusLabels[status]}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="recruitment-search-wrap">
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={2}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <circle cx="11" cy="11" r="8" />
                    <path d="m21 21-4.3-4.3" />
                  </svg>
                  <label htmlFor="oprec-search" className="sr-only">
                    Cari nama, NRP, atau departemen kandidat
                  </label>
                  <input
                    id="oprec-search"
                    type="search"
                    placeholder="Cari nama, NRP, departemen, atau isi notulensi…"
                    value={oprecSearch}
                    onChange={(e) => setOprecSearch(e.target.value)}
                  />
                  {oprecSearch && (
                    <button
                      type="button"
                      className="recruitment-search-clear"
                      aria-label="Hapus pencarian"
                      onClick={() => setOprecSearch("")}
                    >
                      ×
                    </button>
                  )}
                </div>
              </div>

              <div className="recruitment-toolbar-actions">
                <button
                  type="button"
                  className="secondary"
                  disabled={acceptedForCsv.length === 0}
                  onClick={handleExportAcceptedCsv}
                  title="Format email,position,sub_event,full_name kompatibel Upload CSV Roster"
                >
                  Unduh CSV Diterima ({acceptedForCsv.length})
                </button>
                <button
                  type="button"
                  className="primary recruitment-primary-navy"
                  disabled={data.units.length === 0}
                  onClick={openCreateCandidateForm}
                >
                  + Tambah Kandidat &amp; Notulensi
                </button>
              </div>
            </div>

            <div className="recruitment-stage-pills" role="group" aria-label="Filter tahap seleksi">
              <button
                type="button"
                className={`recruitment-pill-btn ${oprecStageFilter === "ALL" ? "recruitment-pill-active" : ""}`}
                onClick={() => setOprecStageFilter("ALL")}
              >
                <span>Semua Tahap</span>
                <span className="recruitment-pill-count">{oprecStats.total}</span>
              </button>
              {candidateStages.map((stage) => {
                const count =
                  stage === "SCREENING"
                    ? oprecStats.screening
                    : stage === "INTERVIEW"
                      ? oprecStats.interview
                      : stage === "ACCEPTED"
                        ? oprecStats.accepted
                        : stage === "WAITLIST"
                          ? oprecStats.waitlist
                          : oprecStats.rejected;
                return (
                  <button
                    key={stage}
                    type="button"
                    className={`recruitment-pill-btn ${oprecStageFilter === stage ? "recruitment-pill-active" : ""}`}
                    data-stage={stage}
                    onClick={() => setOprecStageFilter(stage)}
                  >
                    <span>{candidateStageLabels[stage]}</span>
                    <span className="recruitment-pill-count">{count}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Form Tambah / Edit Kandidat & Notulensi */}
          {showCandidateForm && (
            <div ref={candidateFormRef} className="recruitment-form-card">
              <div className="recruitment-form-head">
                <div>
                  <span className="recruitment-kicker">
                    {candidateForm.id ? "Perbarui Notulensi" : "Kandidat Baru"}
                  </span>
                  <h2>
                    {candidateForm.id
                      ? `Edit Notulensi: ${candidateForm.fullName || "Kandidat"}`
                      : "Tambah Kandidat & Notulensi Oprec"}
                  </h2>
                </div>
                <button
                  type="button"
                  className="secondary"
                  onClick={() => {
                    setShowCandidateForm(false);
                    setCandidateFormError(null);
                  }}
                >
                  Tutup Form
                </button>
              </div>

              {candidateFormError && (
                <p role="alert" className="notice notice-error">
                  {candidateFormError}
                </p>
              )}

              <form className="recruitment-form" onSubmit={handleCandidateSubmit} noValidate>
                <div className="recruitment-form-section">
                  <h3 className="recruitment-form-section-title">1. Identitas &amp; Pilihan Unit</h3>
                  <div className="recruitment-form-grid">
                    <div className="field">
                      <label htmlFor="cand-name">Nama Lengkap *</label>
                      <input
                        id="cand-name"
                        type="text"
                        required
                        maxLength={120}
                        placeholder="Mis. Nadia Kusuma Putri"
                        value={candidateForm.fullName}
                        onChange={(e) =>
                          setCandidateForm((prev) => ({ ...prev, fullName: e.target.value }))
                        }
                      />
                    </div>

                    <div className="field">
                      <label htmlFor="cand-nrp">NRP ITS</label>
                      <input
                        id="cand-nrp"
                        type="text"
                        maxLength={32}
                        placeholder="Mis. 5025261001"
                        value={candidateForm.nrp}
                        onChange={(e) =>
                          setCandidateForm((prev) => ({ ...prev, nrp: e.target.value }))
                        }
                      />
                    </div>

                    <div className="field">
                      <label htmlFor="cand-email">Email ITS</label>
                      <input
                        id="cand-email"
                        type="email"
                        maxLength={160}
                        placeholder="5025261001@student.its.ac.id"
                        value={candidateForm.email}
                        onChange={(e) =>
                          setCandidateForm((prev) => ({ ...prev, email: e.target.value }))
                        }
                      />
                      <span className="field-hint">
                        Digunakan otomatis saat mengekspor CSV Diterima untuk Upload Roster.
                      </span>
                    </div>

                    <div className="field">
                      <label htmlFor="cand-dept">Departemen</label>
                      <input
                        id="cand-dept"
                        type="text"
                        maxLength={120}
                        placeholder="Mis. Teknik Informatika / Desain Komunikasi Visual"
                        value={candidateForm.department}
                        onChange={(e) =>
                          setCandidateForm((prev) => ({ ...prev, department: e.target.value }))
                        }
                      />
                    </div>

                    <div className="field">
                      <label htmlFor="cand-batch">Angkatan</label>
                      <input
                        id="cand-batch"
                        type="text"
                        maxLength={16}
                        placeholder="Mis. 2026"
                        value={candidateForm.batchYear}
                        onChange={(e) =>
                          setCandidateForm((prev) => ({ ...prev, batchYear: e.target.value }))
                        }
                      />
                    </div>

                    <div className="field">
                      <label htmlFor="cand-interview-at">Jadwal Wawancara (WIB)</label>
                      <input
                        id="cand-interview-at"
                        type="datetime-local"
                        value={candidateForm.interviewAt}
                        onChange={(e) =>
                          setCandidateForm((prev) => ({ ...prev, interviewAt: e.target.value }))
                        }
                      />
                    </div>

                    <div className="field">
                      <label htmlFor="cand-unit-1">Pilihan Divisi / Sub-Divisi 1 *</label>
                      <select
                        id="cand-unit-1"
                        required
                        value={candidateForm.targetWorkspaceId}
                        onChange={(e) => handleTargetUnitChange(e.target.value)}
                      >
                        <option value="">Pilih unit tujuan…</option>
                        {data.units.map((unit) => (
                          <option key={unit.id} value={unit.id}>
                            {unit.name} ({formatUnitShort(unit.unit_type)})
                            {unit.can_decide ? "" : " · Pewawancara"}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="field">
                      <label htmlFor="cand-unit-2">Pilihan Divisi / Sub-Divisi 2 (Opsional)</label>
                      <select
                        id="cand-unit-2"
                        value={candidateForm.secondaryWorkspaceId}
                        onChange={(e) =>
                          setCandidateForm((prev) => ({
                            ...prev,
                            secondaryWorkspaceId: e.target.value,
                          }))
                        }
                      >
                        <option value="">Tidak ada pilihan kedua</option>
                        {data.units
                          .filter((u) => u.id !== candidateForm.targetWorkspaceId)
                          .map((unit) => (
                            <option key={unit.id} value={unit.id}>
                              {unit.name} ({formatUnitShort(unit.unit_type)})
                            </option>
                          ))}
                      </select>
                    </div>
                  </div>

                  <div className="field">
                    <label htmlFor="cand-portfolio">
                      Tautan CV / Portofolio (Google Drive, Docs, atau Canva)
                    </label>
                    <input
                      id="cand-portfolio"
                      type="url"
                      maxLength={500}
                      aria-invalid={!portfolioPreviewValid}
                      placeholder="https://drive.google.com/file/d/... atau https://www.canva.com/..."
                      value={candidateForm.portfolioUrl}
                      onChange={(e) =>
                        setCandidateForm((prev) => ({ ...prev, portfolioUrl: e.target.value }))
                      }
                    />
                    {!portfolioPreviewValid ? (
                      <span className="field-hint error">
                        Hanya tautan https://drive.google.com, docs.google.com, atau canva.com yang diizinkan.
                      </span>
                    ) : (
                      <span className="field-hint">
                        Opsional — tempelkan tautan Drive/Docs/Canva agar pewawancara lain bisa langsung meninjau.
                      </span>
                    )}
                  </div>
                </div>

                <div className="recruitment-form-section">
                  <h3 className="recruitment-form-section-title">
                    1B. Seleksi Berkas, Aset Divisi &amp; Kode Soal LGD
                  </h3>
                  <div className="recruitment-form-grid">
                    <div className="field">
                      <label htmlFor="cand-berkas-status">Status Seleksi Berkas</label>
                      <select
                        id="cand-berkas-status"
                        value={candidateForm.berkasStatus}
                        onChange={(e) =>
                          setCandidateForm((prev) => ({
                            ...prev,
                            berkasStatus: e.target.value as BerkasStatus,
                          }))
                        }
                      >
                        {berkasStatuses.map((status) => (
                          <option key={status} value={status}>
                            {berkasStatusLabels[status]}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="field">
                      <label htmlFor="cand-berkas-score">Skor Screening Berkas (0–99.99)</label>
                      <input
                        id="cand-berkas-score"
                        type="number"
                        min={0}
                        max={99.99}
                        step="0.01"
                        placeholder="Mis. 87.50"
                        value={candidateForm.berkasScore}
                        onChange={(e) =>
                          setCandidateForm((prev) => ({
                            ...prev,
                            berkasScore: e.target.value,
                          }))
                        }
                      />
                    </div>

                    <div className="field">
                      <label htmlFor="cand-lgd-code">Kode Soal LGD</label>
                      <input
                        id="cand-lgd-code"
                        type="text"
                        list="lgd-code-suggestions"
                        maxLength={32}
                        placeholder="Pilih atau ketik kode, mis. LGD-D1-A"
                        value={candidateForm.lgdCode}
                        onChange={(e) =>
                          setCandidateForm((prev) => ({
                            ...prev,
                            lgdCode: e.target.value.toUpperCase(),
                          }))
                        }
                      />
                      <datalist id="lgd-code-suggestions">
                        {activeLgdCodes.map((code) => (
                          <option
                            key={code.id}
                            value={code.question_code}
                            label={`${code.day_label} · ${code.workspace_name}`}
                          />
                        ))}
                      </datalist>
                      <span className="field-hint">
                        {activeLgdCodes.length > 0
                          ? `${activeLgdCodes.length} kode soal LGD aktif tersedia pada bank soal.`
                          : "Anda dapat mengetik kode manual atau menyusunnya dulu di Bank Kode Soal LGD."}
                      </span>
                    </div>

                    <div className="field">
                      <div className="recruitment-label-row">
                        <label htmlFor="cand-asset-notes">
                          Catatan Ketersediaan Alat / Aset Divisi (Opsional)
                        </label>
                        <span className="recruitment-char-count">
                          {candidateForm.divisionAssetNotes.length} / 500
                        </span>
                      </div>
                      <input
                        id="cand-asset-notes"
                        type="text"
                        maxLength={500}
                        placeholder="Mis. Punya kamera/laptop editing atau kendaraan operasional (opsional)"
                        value={candidateForm.divisionAssetNotes}
                        onChange={(e) =>
                          setCandidateForm((prev) => ({
                            ...prev,
                            divisionAssetNotes: e.target.value,
                          }))
                        }
                      />
                    </div>
                  </div>
                </div>

                <div className="recruitment-form-section">
                  <div className="recruitment-rubric-banner">
                    <div>
                      <h3 className="recruitment-form-section-title">
                        2. Rubrik Penilaian Wawancara (Skala 1–5)
                      </h3>
                      <p className="field-hint">
                        Klik angka 1–5 untuk menilai tiap aspek (klik ulang untuk mengosongkan).
                      </p>
                    </div>
                    <div className="recruitment-avg-preview" aria-live="polite">
                      <span className="recruitment-avg-label">Rata-rata Rubrik</span>
                      <strong className="recruitment-avg-number">
                        {candidatePreviewAvg !== null ? `${candidatePreviewAvg.toFixed(2)} / 5` : "—"}
                      </strong>
                    </div>
                  </div>

                  <div className="recruitment-rubric-grid">
                    <ScorePicker
                      idPrefix="cand-commit"
                      label="Komitmen"
                      hint="Kesediaan waktu, tanggung jawab, dan kesiapan hingga Hari-H."
                      value={candidateForm.scoreCommitment}
                      optional
                      onChange={(next) =>
                        setCandidateForm((prev) => ({ ...prev, scoreCommitment: next }))
                      }
                    />
                    <ScorePicker
                      idPrefix="cand-comm"
                      label="Komunikasi"
                      hint="Kejelasan penyampaian gagasan, responsif, dan sikap wawancara."
                      value={candidateForm.scoreCommunication}
                      optional
                      onChange={(next) =>
                        setCandidateForm((prev) => ({ ...prev, scoreCommunication: next }))
                      }
                    />
                    <ScorePicker
                      idPrefix="cand-skill"
                      label="Keahlian Bidang"
                      hint="Kecocokan kompetensi teknis atau pengalaman dengan unit tujuan."
                      value={candidateForm.scoreSkill}
                      optional
                      onChange={(next) =>
                        setCandidateForm((prev) => ({ ...prev, scoreSkill: next }))
                      }
                    />
                    <ScorePicker
                      idPrefix="cand-team"
                      label="Kerja Tim"
                      hint="Kemampuan kolaborasi, keterbukaan masukan, dan manajemen konflik."
                      value={candidateForm.scoreTeamwork}
                      optional
                      onChange={(next) =>
                        setCandidateForm((prev) => ({ ...prev, scoreTeamwork: next }))
                      }
                    />
                  </div>
                </div>

                <div className="recruitment-form-section">
                  <h3 className="recruitment-form-section-title">
                    3. Notulensi Wawancara &amp; Keputusan Seleksi
                  </h3>

                  <div className="recruitment-form-grid">
                    <div className="field">
                      <label htmlFor="cand-rec">Rekomendasi Pewawancara</label>
                      <select
                        id="cand-rec"
                        value={candidateForm.recommendation}
                        onChange={(e) =>
                          setCandidateForm((prev) => ({
                            ...prev,
                            recommendation: e.target.value as InterviewRecommendation | "",
                          }))
                        }
                      >
                        <option value="">Belum ditentukan</option>
                        {interviewRecommendations.map((rec) => (
                          <option key={rec} value={rec}>
                            {interviewRecommendationLabels[rec]}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="field">
                      <label htmlFor="cand-stage">Tahap Seleksi</label>
                      <select
                        id="cand-stage"
                        value={candidateForm.stage}
                        onChange={(e) =>
                          setCandidateForm((prev) => ({
                            ...prev,
                            stage: e.target.value as CandidateStage,
                          }))
                        }
                      >
                        {candidateStages.map((stage) => {
                          const isDecision = DECISION_STAGES.has(stage);
                          const disabled = isDecision && !canDecideSelectedUnit;
                          return (
                            <option key={stage} value={stage} disabled={disabled}>
                              {candidateStageLabels[stage]}
                              {disabled ? " (Khusus Kasubdiv/Wakasubdiv+)" : ""}
                            </option>
                          );
                        })}
                      </select>
                      {!canDecideSelectedUnit && (
                        <span className="field-hint">
                          Opsi Diterima / Waitlist / Belum Lolos hanya aktif untuk pimpinan unit (Kasubdiv/Wakasubdiv ke atas).
                        </span>
                      )}
                    </div>

                    <div className="field">
                      <label htmlFor="cand-allocation">Status Sidang Perebutan Alokasi</label>
                      <select
                        id="cand-allocation"
                        value={candidateForm.allocationStatus}
                        onChange={(e) =>
                          setCandidateForm((prev) => ({
                            ...prev,
                            allocationStatus: e.target.value as AllocationStatus,
                          }))
                        }
                      >
                        {allocationStatuses.map((status) => {
                          const disabled = status === "FIKSASI" && !canDecideSelectedUnit;
                          return (
                            <option key={status} value={status} disabled={disabled}>
                              {allocationStatusLabels[status]}
                              {disabled ? " (Khusus Kasubdiv/Wakasubdiv+)" : ""}
                            </option>
                          );
                        })}
                      </select>
                      {!canDecideSelectedUnit && (
                        <span className="field-hint">
                          Staff Ahli dapat menandai kandidat Diperebutkan; status Fiksasi hanya ditetapkan Kasubdiv/Wakasubdiv ke atas.
                        </span>
                      )}
                    </div>

                    <div className="field">
                      <label htmlFor="cand-onboarding-rsvp">RSVP Onboarding / First Gathering</label>
                      <select
                        id="cand-onboarding-rsvp"
                        value={candidateForm.onboardingRsvp}
                        onChange={(e) =>
                          setCandidateForm((prev) => ({
                            ...prev,
                            onboardingRsvp: e.target.value as OnboardingRsvp,
                          }))
                        }
                      >
                        {onboardingRsvpStatuses.map((rsvp) => (
                          <option key={rsvp} value={rsvp}>
                            {onboardingRsvpLabels[rsvp]}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="field">
                    <div className="recruitment-label-row">
                      <label htmlFor="cand-onboarding-notes">Catatan Onboarding (Opsional)</label>
                      <span className="recruitment-char-count">
                        {candidateForm.onboardingNotes.length} / 500
                      </span>
                    </div>
                    <input
                      id="cand-onboarding-notes"
                      type="text"
                      maxLength={500}
                      placeholder="Mis. Konfirmasi hadir First Gathering / izin menyusul setelah praktikum"
                      value={candidateForm.onboardingNotes}
                      onChange={(e) =>
                        setCandidateForm((prev) => ({
                          ...prev,
                          onboardingNotes: e.target.value,
                        }))
                      }
                    />
                  </div>

                  <div className="field">
                    <div className="recruitment-label-row">
                      <label htmlFor="cand-minutes">Notulensi Wawancara Lengkap</label>
                      <span className="recruitment-char-count">
                        {candidateForm.minutesNotes.length} / 6000
                      </span>
                    </div>
                    <textarea
                      id="cand-minutes"
                      rows={6}
                      maxLength={6000}
                      placeholder="Catat jawaban utama pendaftar, motivasi ikut ILITS 2028, studi kasus, ketersediaan jadwal, serta observasi pewawancara…"
                      value={candidateForm.minutesNotes}
                      onChange={(e) =>
                        setCandidateForm((prev) => ({ ...prev, minutesNotes: e.target.value }))
                      }
                    />
                  </div>

                  <div className="recruitment-form-grid">
                    <div className="field">
                      <div className="recruitment-label-row">
                        <label htmlFor="cand-strengths">Kelebihan Utama</label>
                        <span className="recruitment-char-count">
                          {candidateForm.strengths.length} / 1000
                        </span>
                      </div>
                      <textarea
                        id="cand-strengths"
                        rows={3}
                        maxLength={1000}
                        placeholder="Poin kuat kandidat (mis. portofolio rapi, pengalaman organisasi relevan)"
                        value={candidateForm.strengths}
                        onChange={(e) =>
                          setCandidateForm((prev) => ({ ...prev, strengths: e.target.value }))
                        }
                      />
                    </div>

                    <div className="field">
                      <div className="recruitment-label-row">
                        <label htmlFor="cand-concerns">Catatan Risiko / Pertimbangan</label>
                        <span className="recruitment-char-count">
                          {candidateForm.concerns.length} / 1000
                        </span>
                      </div>
                      <textarea
                        id="cand-concerns"
                        rows={3}
                        maxLength={1000}
                        placeholder="Hal yang perlu diantisipasi (mis. jadwal kuliah padat, kepanitiaan lain)"
                        value={candidateForm.concerns}
                        onChange={(e) =>
                          setCandidateForm((prev) => ({ ...prev, concerns: e.target.value }))
                        }
                      />
                    </div>
                  </div>

                  {(canDecideSelectedUnit || candidateForm.decisionNote.trim().length > 0) && (
                    <div className="field">
                      <div className="recruitment-label-row">
                        <label htmlFor="cand-decision-note">Catatan Keputusan Pimpinan</label>
                        <span className="recruitment-char-count">
                          {candidateForm.decisionNote.length} / 500
                        </span>
                      </div>
                      <input
                        id="cand-decision-note"
                        type="text"
                        maxLength={500}
                        placeholder="Mis. Diterima di Subdiv Desain, cocok diplot untuk konten Reels"
                        value={candidateForm.decisionNote}
                        onChange={(e) =>
                          setCandidateForm((prev) => ({
                            ...prev,
                            decisionNote: e.target.value,
                          }))
                        }
                      />
                    </div>
                  )}
                </div>

                <div className="recruitment-form-actions">
                  <button type="submit" className="primary" disabled={candidateSaving}>
                    {candidateSaving
                      ? "Menyimpan…"
                      : candidateForm.id
                        ? "Simpan Perubahan Notulensi"
                        : "Simpan Kandidat & Notulensi"}
                  </button>
                  <button
                    type="button"
                    className="secondary"
                    disabled={candidateSaving}
                    onClick={() => {
                      setShowCandidateForm(false);
                      setCandidateFormError(null);
                    }}
                  >
                    Batal
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* Daftar Kartu Kandidat */}
          {isRefreshing ? (
            <LoadingSkeletonGrid count={3} />
          ) : filteredCandidates.length === 0 ? (
            <div className="recruitment-empty-card">
              <div className="recruitment-empty-icon" aria-hidden="true">
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={1.7}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
                  <circle cx="9" cy="7" r="4" />
                  <path d="M19 8v6" />
                  <path d="M22 11h-6" />
                </svg>
              </div>
              <h3>
                {data.candidates.length === 0
                  ? "Belum ada catatan kandidat Oprec"
                  : "Tidak ada kandidat yang cocok dengan filter"}
              </h3>
              <p>
                {data.candidates.length === 0
                  ? "Mulai catat identitas pendaftar, jadwal wawancara, rubrik 1–5, dan notulensi agar rapat pleno penerimaan berjalan objektif."
                  : "Ubah filter unit, tahap seleksi, atau kata kunci pencarian untuk melihat kandidat lainnya."}
              </p>
              <div className="recruitment-empty-actions">
                {data.candidates.length === 0 ? (
                  <button
                    type="button"
                    className="primary recruitment-primary-navy"
                    disabled={data.units.length === 0}
                    onClick={openCreateCandidateForm}
                  >
                    + Tambah Kandidat &amp; Notulensi Pertama
                  </button>
                ) : (
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => {
                      setOprecUnitFilter("ALL");
                      setOprecStageFilter("ALL");
                      setOprecBerkasFilter("ALL");
                      setOprecAllocationFilter("ALL");
                      setOprecSearch("");
                    }}
                  >
                    Reset Semua Filter
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="recruitment-card-grid">
              {filteredCandidates.map((candidate) => {
                const safePortfolio = parseSafePortfolioUrl(candidate.portfolio_url);
                const avg =
                  candidate.avg_score ??
                  computeRubricAverage([
                    candidate.score_commitment,
                    candidate.score_communication,
                    candidate.score_skill,
                    candidate.score_teamwork,
                  ]);
                const minutesSnippet = candidate.minutes_notes.trim();
                const isConfirmingDelete = confirmDeleteId === candidate.id;

                return (
                  <article
                    key={candidate.id}
                    className="recruitment-candidate-card cv-auto"
                    data-stage={candidate.stage}
                  >
                    <header className="recruitment-card-head">
                      <div className="recruitment-card-identity">
                        <div className="recruitment-badge-row">
                          <span className="recruitment-stage-badge" data-stage={candidate.stage}>
                            {candidateStageLabels[candidate.stage]}
                          </span>
                          <span
                            className="recruitment-unit-chip"
                            data-unit={candidate.target_unit_type ?? undefined}
                          >
                            {candidate.target_name}
                          </span>
                          {candidate.secondary_name && (
                            <span className="recruitment-unit-chip recruitment-unit-secondary">
                              Pilihan 2: {candidate.secondary_name}
                            </span>
                          )}
                          {candidate.recommendation && (
                            <span
                              className="recruitment-rec-badge"
                              data-rec={candidate.recommendation}
                            >
                              {interviewRecommendationLabels[candidate.recommendation]}
                            </span>
                          )}
                          {(candidate.berkas_status && candidate.berkas_status !== "PENDING") ||
                          candidate.berkas_score != null ? (
                            <span
                              className="recruitment-berkas-badge"
                              data-berkas={candidate.berkas_status ?? "PENDING"}
                            >
                              {berkasStatusLabels[candidate.berkas_status ?? "PENDING"]}
                              {candidate.berkas_score != null
                                ? ` · ${candidate.berkas_score.toFixed(1)}`
                                : ""}
                            </span>
                          ) : null}
                          {candidate.lgd_code && (
                            <span className="recruitment-lgd-code-chip">
                              LGD: {candidate.lgd_code}
                            </span>
                          )}
                          {candidate.allocation_status &&
                            candidate.allocation_status !== "PENDING" && (
                              <span
                                className="recruitment-alloc-badge"
                                data-alloc={candidate.allocation_status}
                              >
                                {allocationStatusLabels[candidate.allocation_status]}
                              </span>
                            )}
                          {candidate.onboarding_rsvp &&
                            candidate.onboarding_rsvp !== "BELUM_KONFIRMASI" && (
                              <span
                                className="recruitment-rsvp-badge"
                                data-rsvp={candidate.onboarding_rsvp}
                              >
                                {onboardingRsvpLabels[candidate.onboarding_rsvp]}
                              </span>
                            )}
                        </div>
                        <h3 className="recruitment-card-name">{candidate.full_name}</h3>
                        <p className="recruitment-card-submeta">
                          {[
                            candidate.nrp ? `NRP ${candidate.nrp}` : null,
                            candidate.department,
                            candidate.batch_year ? `Angkatan ${candidate.batch_year}` : null,
                            candidate.email,
                          ]
                            .filter(Boolean)
                            .join(" · ") || "Identitas tambahan belum dilengkapi"}
                        </p>
                      </div>

                      <div className="recruitment-score-stamp" data-has-score={avg !== null}>
                        <span className="recruitment-score-stamp-label">Skor Rubrik</span>
                        <strong className="recruitment-score-stamp-value">
                          {avg !== null ? `${avg.toFixed(2)} / 5` : "Belum"}
                        </strong>
                      </div>
                    </header>

                    {/* Rincian 4 Rubrik + Jadwal */}
                    <div className="recruitment-candidate-telemetry">
                      <div className="recruitment-mini-scores" aria-label="Rincian 4 kriteria rubrik">
                        <span className="recruitment-mini-chip">
                          Komitmen <strong>{candidate.score_commitment ?? "–"}</strong>
                        </span>
                        <span className="recruitment-mini-chip">
                          Komunikasi <strong>{candidate.score_communication ?? "–"}</strong>
                        </span>
                        <span className="recruitment-mini-chip">
                          Keahlian <strong>{candidate.score_skill ?? "–"}</strong>
                        </span>
                        <span className="recruitment-mini-chip">
                          Kerja Tim <strong>{candidate.score_teamwork ?? "–"}</strong>
                        </span>
                      </div>

                      <div className="recruitment-candidate-meta-right">
                        <span className="recruitment-time-chip">
                          Wawancara: {formatWibDateTime(candidate.interview_at)}
                        </span>
                        {safePortfolio && (
                          <a
                            href={safePortfolio}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="recruitment-portfolio-link"
                          >
                            Buka CV / Portofolio ↗
                          </a>
                        )}
                      </div>
                    </div>

                    {/* Ringkasan & Detail Notulensi Penuh */}
                    {minutesSnippet ? (
                      <p className="recruitment-minutes-preview">
                        {minutesSnippet.length > 220
                          ? `${minutesSnippet.slice(0, 220).trimEnd()}…`
                          : minutesSnippet}
                      </p>
                    ) : (
                      <p className="recruitment-minutes-empty">
                        Belum ada notulensi tertulis untuk kandidat ini.
                      </p>
                    )}

                    {(minutesSnippet ||
                      candidate.strengths ||
                      candidate.concerns ||
                      candidate.decision_note ||
                      candidate.division_asset_notes ||
                      candidate.onboarding_notes) && (
                      <details className="recruitment-minutes-details">
                        <summary>Lihat notulensi penuh &amp; catatan pewawancara</summary>
                        <div className="recruitment-minutes-body">
                          {minutesSnippet && (
                            <div className="recruitment-note-block">
                              <h4>Notulensi Wawancara</h4>
                              <p className="recruitment-preserve-lines">{minutesSnippet}</p>
                            </div>
                          )}
                          <div className="recruitment-note-columns">
                            {candidate.strengths && (
                              <div className="recruitment-note-block recruitment-note-positive">
                                <h4>Kelebihan</h4>
                                <p className="recruitment-preserve-lines">{candidate.strengths}</p>
                              </div>
                            )}
                            {candidate.concerns && (
                              <div className="recruitment-note-block recruitment-note-caution">
                                <h4>Catatan Risiko</h4>
                                <p className="recruitment-preserve-lines">{candidate.concerns}</p>
                              </div>
                            )}
                          </div>
                          {candidate.division_asset_notes && (
                            <div className="recruitment-note-block">
                              <h4>Ketersediaan Alat / Aset Divisi</h4>
                              <p className="recruitment-preserve-lines">
                                {candidate.division_asset_notes}
                              </p>
                            </div>
                          )}
                          {candidate.decision_note && (
                            <div className="recruitment-note-block recruitment-note-decision">
                              <h4>Catatan Keputusan</h4>
                              <p>{candidate.decision_note}</p>
                            </div>
                          )}
                          {candidate.onboarding_notes && (
                            <div className="recruitment-note-block">
                              <h4>Catatan Onboarding / First Gathering</h4>
                              <p className="recruitment-preserve-lines">
                                {candidate.onboarding_notes}
                              </p>
                            </div>
                          )}
                        </div>
                      </details>
                    )}

                    <footer className="recruitment-card-footer">
                      <div className="recruitment-attribution">
                        <span>Pewawancara: {candidate.interviewer_name}</span>
                        {candidate.decided_by_name && (
                          <span>
                            Diputuskan oleh {candidate.decided_by_name}
                            {candidate.decided_at
                              ? ` (${formatWibDateTime(candidate.decided_at)})`
                              : ""}
                          </span>
                        )}
                      </div>

                      <div className="recruitment-card-actions">
                        {candidate.can_edit && (
                          <button
                            type="button"
                            className="secondary recruitment-btn-sm"
                            onClick={() => openEditCandidateForm(candidate)}
                          >
                            Edit Notulensi
                          </button>
                        )}
                        {candidate.can_delete && !isConfirmingDelete && (
                          <button
                            type="button"
                            className="secondary recruitment-btn-sm recruitment-btn-danger"
                            onClick={() => setConfirmDeleteId(candidate.id)}
                          >
                            Hapus
                          </button>
                        )}
                        {candidate.can_delete && isConfirmingDelete && (
                          <div className="recruitment-confirm-delete">
                            <span className="recruitment-confirm-label">Yakin hapus?</span>
                            <button
                              type="button"
                              className="primary recruitment-btn-sm recruitment-btn-danger-solid"
                              disabled={deletingId === candidate.id}
                              onClick={() => void handleDeleteCandidate(candidate)}
                            >
                              {deletingId === candidate.id ? "Menghapus…" : "Konfirmasi"}
                            </button>
                            <button
                              type="button"
                              className="secondary recruitment-btn-sm"
                              disabled={deletingId === candidate.id}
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
        </section>
      )}

      {/* ================================================================= */}
      {/* TAB 2: PENILAIAN STAFF (KHUSUS KASUBDIV / WAKASUBDIV KE ATAS)     */}
      {/* ================================================================= */}
      {safeActiveTab === "evaluations" && data.can_evaluate_staff && (
        <section
          id="panel-evaluations"
          role="tabpanel"
          aria-labelledby="tab-evaluations"
          className="recruitment-panel"
        >
          {/* Banner Penegasan Privasi */}
          <div className="recruitment-privacy-banner" role="note">
            <div className="recruitment-privacy-icon" aria-hidden="true">
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth={2}
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <rect width="18" height="11" x="3" y="11" rx="2" ry="2" />
                <path d="M7 11V7a5 5 0 0 1 10 0v4" />
              </svg>
            </div>
            <div className="recruitment-privacy-copy">
              <strong>Ruang Rahasia Internal Pimpinan</strong>
              <p>
                Penilaian kinerja staff bersifat rahasia internal pimpinan (
                <code>Kasubdiv/Wakasubdiv</code> ke atas) — tidak terlihat oleh Staff biasa maupun
                Staff Ahli.
              </p>
            </div>
          </div>

          {/* Toolbar Filter & CTA */}
          <div className="recruitment-toolbar">
            <div className="recruitment-toolbar-top">
              <div className="recruitment-filter-controls">
                <div className="recruitment-inline-field">
                  <label htmlFor="eval-unit-filter" className="sr-only">
                    Filter unit evaluasi
                  </label>
                  <select
                    id="eval-unit-filter"
                    value={evalUnitFilter}
                    onChange={(e) => setEvalUnitFilter(e.target.value)}
                  >
                    <option value="ALL">Semua Unit ({evaluableUnits.length})</option>
                    {evaluableUnits.map((unit) => (
                      <option key={unit.id} value={unit.id}>
                        {unit.name} · {formatUnitShort(unit.unit_type)}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="recruitment-inline-field">
                  <label htmlFor="eval-period-filter" className="sr-only">
                    Filter periode penilaian
                  </label>
                  <select
                    id="eval-period-filter"
                    value={evalPeriodFilter}
                    onChange={(e) =>
                      setEvalPeriodFilter(e.target.value as EvaluationPeriod | "ALL")
                    }
                  >
                    <option value="ALL">Semua Periode</option>
                    {evaluationPeriods.map((period) => (
                      <option key={period} value={period}>
                        {evaluationPeriodLabels[period]}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="recruitment-search-wrap">
                  <svg
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth={2}
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    aria-hidden="true"
                  >
                    <circle cx="11" cy="11" r="8" />
                    <path d="m21 21-4.3-4.3" />
                  </svg>
                  <label htmlFor="eval-search" className="sr-only">
                    Cari nama atau NRP staff dinilai
                  </label>
                  <input
                    id="eval-search"
                    type="search"
                    placeholder="Cari nama staff, @NRP, atau award…"
                    value={evalSearch}
                    onChange={(e) => setEvalSearch(e.target.value)}
                  />
                  {evalSearch && (
                    <button
                      type="button"
                      className="recruitment-search-clear"
                      aria-label="Hapus pencarian"
                      onClick={() => setEvalSearch("")}
                    >
                      ×
                    </button>
                  )}
                </div>
              </div>

              <div className="recruitment-toolbar-actions">
                <button
                  type="button"
                  className="primary recruitment-primary-navy"
                  disabled={evaluableUnits.length === 0}
                  onClick={openCreateEvalForm}
                >
                  + Input / Perbarui Penilaian Staff
                </button>
              </div>
            </div>
          </div>

          {/* Form Input / Perbarui Penilaian Staff */}
          {showEvalForm && (
            <div ref={evalFormRef} className="recruitment-form-card recruitment-eval-form-card">
              <div className="recruitment-form-head">
                <div>
                  <span className="recruitment-kicker">Evaluasi Kinerja Berkala</span>
                  <h2>Input / Perbarui Penilaian Staff</h2>
                </div>
                <button
                  type="button"
                  className="secondary"
                  onClick={() => {
                    setShowEvalForm(false);
                    setEvalFormError(null);
                  }}
                >
                  Tutup Form
                </button>
              </div>

              {evalFormError && (
                <p role="alert" className="notice notice-error">
                  {evalFormError}
                </p>
              )}

              <form className="recruitment-form" onSubmit={handleEvaluationSubmit} noValidate>
                <div className="recruitment-form-section">
                  <h3 className="recruitment-form-section-title">1. Pilih Unit, Staff &amp; Periode</h3>
                  <div className="recruitment-form-grid recruitment-form-grid-3">
                    <div className="field">
                      <label htmlFor="eval-unit">Unit Organisasi *</label>
                      <select
                        id="eval-unit"
                        required
                        value={evalForm.workspaceId}
                        onChange={(e) => handleEvalUnitChange(e.target.value)}
                      >
                        <option value="">Pilih unit…</option>
                        {evaluableUnits.map((unit) => (
                          <option key={unit.id} value={unit.id}>
                            {unit.name} ({formatUnitShort(unit.unit_type)})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="field">
                      <label htmlFor="eval-staff">Nama Staff / Staff Ahli *</label>
                      <select
                        id="eval-staff"
                        required
                        disabled={staffOptionsForSelectedUnit.length === 0}
                        value={evalForm.staffUserId}
                        onChange={(e) =>
                          setEvalForm((prev) => ({ ...prev, staffUserId: e.target.value }))
                        }
                      >
                        {staffOptionsForSelectedUnit.length === 0 ? (
                          <option value="">Belum ada Staff/Staff Ahli di unit ini</option>
                        ) : (
                          <>
                            <option value="">Pilih staff…</option>
                            {staffOptionsForSelectedUnit.map((staff) => (
                              <option key={staff.user_id} value={staff.user_id}>
                                {staff.name} (@{staff.username}) · {formatPositionLabel(staff.position)}
                              </option>
                            ))}
                          </>
                        )}
                      </select>
                    </div>

                    <div className="field">
                      <label htmlFor="eval-period">Periode Penilaian *</label>
                      <select
                        id="eval-period"
                        required
                        value={evalForm.period}
                        onChange={(e) =>
                          setEvalForm((prev) => ({
                            ...prev,
                            period: e.target.value as EvaluationPeriod,
                          }))
                        }
                      >
                        {evaluationPeriods.map((period) => (
                          <option key={period} value={period}>
                            {evaluationPeriodLabels[period]}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {/* Referensi Data Objektif Staff */}
                  {selectedStaffTelemetry ? (
                    <div className="recruitment-telemetry-box">
                      <div className="recruitment-telemetry-info">
                        <span className="recruitment-telemetry-eyebrow">
                          Referensi Data Riil Sistem
                        </span>
                        <strong>
                          {selectedStaffTelemetry.name}{" "}
                          <span className="recruitment-mono">
                            @{selectedStaffTelemetry.username}
                          </span>
                        </strong>
                        <span className="recruitment-telemetry-sub">
                          {formatPositionLabel(selectedStaffTelemetry.position)} ·{" "}
                          {selectedStaffTelemetry.workspace_name}
                        </span>
                      </div>
                      <div className="recruitment-telemetry-metrics">
                        <div className="recruitment-telemetry-stat">
                          <span>Kehadiran Rapat QR</span>
                          <strong>{selectedStaffTelemetry.meeting_checkins_count}×</strong>
                        </div>
                        <div className="recruitment-telemetry-stat">
                          <span>Tugas Event Hub Tuntas</span>
                          <strong>{selectedStaffTelemetry.completed_tasks_count}</strong>
                        </div>
                      </div>
                    </div>
                  ) : (
                    <p className="notice notice-info">
                      Pilih unit yang sudah memiliki anggota Staff atau Staff Ahli terdaftar pada
                      roster workspace untuk melihat referensi kehadiran rapat QR dan tugas tuntas.
                    </p>
                  )}

                  {existingEvaluationMatch && (
                    <p className="notice notice-info">
                      Penilaian untuk periode{" "}
                      <strong>{evaluationPeriodLabels[evalForm.period]}</strong> sudah tercatat
                      sebelumnya (rata-rata {existingEvaluationMatch.avg_score.toFixed(2)}).
                      Menyimpan formulir ini akan memperbarui nilai tersebut.
                    </p>
                  )}
                </div>

                <div className="recruitment-form-section">
                  <div className="recruitment-rubric-banner">
                    <div>
                      <h3 className="recruitment-form-section-title">
                        2. Penilaian 4 Dimensi Kinerja (Wajib 1–5)
                      </h3>
                      <p className="field-hint">
                        Gunakan data kehadiran QR &amp; ketuntasan tugas di atas sebagai acuan objektif.
                      </p>
                    </div>
                    <div
                      className="recruitment-avg-preview"
                      data-tone={scoreTone(evalPreviewAvg)}
                      aria-live="polite"
                    >
                      <span className="recruitment-avg-label">Rata-rata &amp; Predikat</span>
                      <strong className="recruitment-avg-number">
                        {evalPreviewAvg.toFixed(2)} / 5
                      </strong>
                      <span className="recruitment-avg-grade">
                        {evaluationGradeLabel(evalPreviewAvg)}
                      </span>
                    </div>
                  </div>

                  <div className="recruitment-rubric-grid">
                    <ScorePicker
                      idPrefix="eval-att"
                      label="Kehadiran & Ketepatan"
                      hint="Disiplin hadir rapat, ketepatan waktu kumpul progres, dan respon."
                      value={evalForm.attendanceScore}
                      onChange={(next) => {
                        if (next !== null) {
                          setEvalForm((prev) => ({ ...prev, attendanceScore: next }));
                        }
                      }}
                    />
                    <ScorePicker
                      idPrefix="eval-del"
                      label="Kualitas & Ketuntasan Tugas"
                      hint="Ketelitian hasil kerja, kepatuhan SOP, dan penyelesaian tenggat."
                      value={evalForm.deliveryScore}
                      onChange={(next) => {
                        if (next !== null) {
                          setEvalForm((prev) => ({ ...prev, deliveryScore: next }));
                        }
                      }}
                    />
                    <ScorePicker
                      idPrefix="eval-ini"
                      label="Inisiatif & Kolaborasi"
                      hint="Proaktif membantu tim, solusi saat kendala, dan kerja lintas unit."
                      value={evalForm.initiativeScore}
                      onChange={(next) => {
                        if (next !== null) {
                          setEvalForm((prev) => ({ ...prev, initiativeScore: next }));
                        }
                      }}
                    />
                    <ScorePicker
                      idPrefix="eval-com"
                      label="Komunikasi & Sikap"
                      hint="Etika koordinasi, keterbukaan terhadap evaluasi, dan sikap kerja."
                      value={evalForm.communicationScore}
                      onChange={(next) => {
                        if (next !== null) {
                          setEvalForm((prev) => ({ ...prev, communicationScore: next }));
                        }
                      }}
                    />
                  </div>
                </div>

                <div className="recruitment-form-section">
                  <h3 className="recruitment-form-section-title">
                    3. Catatan Kualitatif &amp; Nominasi Farewell Party
                  </h3>

                  <div className="recruitment-form-grid">
                    <div className="field">
                      <div className="recruitment-label-row">
                        <label htmlFor="eval-appreciation">Catatan Apresiasi</label>
                        <span className="recruitment-char-count">
                          {evalForm.appreciationNote.length} / 1000
                        </span>
                      </div>
                      <textarea
                        id="eval-appreciation"
                        rows={3}
                        maxLength={1000}
                        placeholder="Kontribusi menonjol yang layak diapresiasi saat evaluasi maupun Farewell Party…"
                        value={evalForm.appreciationNote}
                        onChange={(e) =>
                          setEvalForm((prev) => ({
                            ...prev,
                            appreciationNote: e.target.value,
                          }))
                        }
                      />
                    </div>

                    <div className="field">
                      <div className="recruitment-label-row">
                        <label htmlFor="eval-improvement">Catatan Perbaikan</label>
                        <span className="recruitment-char-count">
                          {evalForm.improvementNote.length} / 1000
                        </span>
                      </div>
                      <textarea
                        id="eval-improvement"
                        rows={3}
                        maxLength={1000}
                        placeholder="Area pendampingan agar kinerja periode berikutnya semakin mantap…"
                        value={evalForm.improvementNote}
                        onChange={(e) =>
                          setEvalForm((prev) => ({
                            ...prev,
                            improvementNote: e.target.value,
                          }))
                        }
                      />
                    </div>
                  </div>

                  {/* Kotak Khusus Nominasi Farewell Party / Best Staff */}
                  <div className="recruitment-farewell-box" data-active={evalForm.farewellNominee}>
                    <label className="recruitment-checkbox-row" htmlFor="eval-farewell-nominee">
                      <input
                        id="eval-farewell-nominee"
                        type="checkbox"
                        checked={evalForm.farewellNominee}
                        onChange={(e) =>
                          setEvalForm((prev) => ({
                            ...prev,
                            farewellNominee: e.target.checked,
                          }))
                        }
                      />
                      <span>
                        <strong>Nominasikan untuk Best Staff / Farewell Party ILITS 2028</strong>
                        <small>
                          Tandai staff yang konsisten berkontribusi luar biasa untuk masuk nominasi
                          penghargaan Farewell Party.
                        </small>
                      </span>
                    </label>

                    {evalForm.farewellNominee && (
                      <div className="recruitment-award-picker">
                        <div className="field">
                          <div className="recruitment-label-row">
                            <label htmlFor="eval-award-tag">Kategori / Label Nominasi Award</label>
                            <span className="recruitment-char-count">
                              {evalForm.farewellAwardTag.length} / 80
                            </span>
                          </div>
                          <input
                            id="eval-award-tag"
                            type="text"
                            maxLength={80}
                            placeholder="Pilih dari saran di bawah atau tulis kategori khusus…"
                            value={evalForm.farewellAwardTag}
                            onChange={(e) =>
                              setEvalForm((prev) => ({
                                ...prev,
                                farewellAwardTag: e.target.value,
                              }))
                            }
                          />
                        </div>

                        <div className="recruitment-award-chips" role="group" aria-label="Saran kategori award">
                          {suggestedAwardTags.map((tag) => {
                            const selected = evalForm.farewellAwardTag.trim() === tag;
                            return (
                              <button
                                key={tag}
                                type="button"
                                className={`recruitment-award-chip ${selected ? "recruitment-award-chip-active" : ""}`}
                                onClick={() =>
                                  setEvalForm((prev) => ({ ...prev, farewellAwardTag: tag }))
                                }
                              >
                                {tag}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}
                  </div>
                </div>

                <div className="recruitment-form-actions">
                  <button
                    type="submit"
                    className="primary"
                    disabled={evalSaving || !evalForm.staffUserId}
                  >
                    {evalSaving ? "Menyimpan Penilaian…" : "Simpan Penilaian Staff"}
                  </button>
                  <button
                    type="button"
                    className="secondary"
                    disabled={evalSaving}
                    onClick={() => {
                      setShowEvalForm(false);
                      setEvalFormError(null);
                    }}
                  >
                    Batal
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* Daftar Kartu Penilaian Staff Tersimpan */}
          {isRefreshing ? (
            <LoadingSkeletonGrid count={3} />
          ) : filteredEvaluations.length === 0 ? (
            <div className="recruitment-empty-card">
              <div className="recruitment-empty-icon" aria-hidden="true">
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={1.7}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M9 11l3 3L22 4" />
                  <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />
                </svg>
              </div>
              <h3>
                {data.evaluations.length === 0
                  ? "Belum ada penilaian kinerja staff tersimpan"
                  : "Tidak ada penilaian yang cocok dengan filter"}
              </h3>
              <p>
                {data.evaluations.length === 0
                  ? "Catat evaluasi berkala per periode secara objektif berbasis kehadiran rapat QR dan ketuntasan tugas untuk mendukung keputusan Best Staff & Farewell Party."
                  : "Ubah filter unit, periode, atau kata kunci pencarian untuk melihat evaluasi lainnya."}
              </p>
              <div className="recruitment-empty-actions">
                {data.evaluations.length === 0 ? (
                  <button
                    type="button"
                    className="primary recruitment-primary-navy"
                    disabled={evaluableUnits.length === 0}
                    onClick={openCreateEvalForm}
                  >
                    + Input Penilaian Staff Pertama
                  </button>
                ) : (
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => {
                      setEvalUnitFilter("ALL");
                      setEvalPeriodFilter("ALL");
                      setEvalSearch("");
                    }}
                  >
                    Reset Filter Penilaian
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="recruitment-card-grid">
              {filteredEvaluations.map((ev) => {
                const tone = scoreTone(ev.avg_score);
                return (
                  <article
                    key={ev.id}
                    className="recruitment-eval-card cv-auto"
                    data-nominee={ev.farewell_nominee}
                  >
                    <header className="recruitment-card-head">
                      <div className="recruitment-card-identity">
                        <div className="recruitment-badge-row">
                          <span className="recruitment-period-badge">
                            {evaluationPeriodLabels[ev.period]}
                          </span>
                          <span className="recruitment-unit-chip">{ev.workspace_name}</span>
                          <span className="recruitment-pos-chip">
                            {formatPositionLabel(ev.staff_position)}
                          </span>
                          {ev.farewell_nominee && (
                            <span className="recruitment-farewell-badge">
                              ★ Nominasi Farewell
                              {ev.farewell_award_tag ? ` · ${ev.farewell_award_tag}` : ""}
                            </span>
                          )}
                        </div>
                        <h3 className="recruitment-card-name">
                          {ev.staff_name}{" "}
                          <span className="recruitment-mono-muted">@{ev.staff_username}</span>
                        </h3>
                      </div>

                      <div className="recruitment-score-stamp" data-tone={tone} data-has-score="true">
                        <span className="recruitment-score-stamp-label">
                          {evaluationGradeLabel(ev.avg_score)}
                        </span>
                        <strong className="recruitment-score-stamp-value">
                          {ev.avg_score.toFixed(2)} / 5
                        </strong>
                      </div>
                    </header>

                    <div className="recruitment-candidate-telemetry">
                      <div className="recruitment-mini-scores">
                        <span className="recruitment-mini-chip">
                          Kehadiran <strong>{ev.attendance_score}</strong>
                        </span>
                        <span className="recruitment-mini-chip">
                          Ketuntasan <strong>{ev.delivery_score}</strong>
                        </span>
                        <span className="recruitment-mini-chip">
                          Inisiatif <strong>{ev.initiative_score}</strong>
                        </span>
                        <span className="recruitment-mini-chip">
                          Komunikasi <strong>{ev.communication_score}</strong>
                        </span>
                      </div>
                      <span className="recruitment-qr-pill">
                        Rapat QR: <strong>{ev.meeting_checkins_count}×</strong>
                      </span>
                    </div>

                    {(ev.appreciation_note || ev.improvement_note) && (
                      <div className="recruitment-note-columns">
                        {ev.appreciation_note && (
                          <div className="recruitment-note-block recruitment-note-positive">
                            <h4>Apresiasi</h4>
                            <p className="recruitment-preserve-lines">{ev.appreciation_note}</p>
                          </div>
                        )}
                        {ev.improvement_note && (
                          <div className="recruitment-note-block recruitment-note-caution">
                            <h4>Perbaikan</h4>
                            <p className="recruitment-preserve-lines">{ev.improvement_note}</p>
                          </div>
                        )}
                      </div>
                    )}

                    <footer className="recruitment-card-footer">
                      <div className="recruitment-attribution">
                        <span>Penilai: {ev.evaluator_name}</span>
                        <span>Diperbarui {formatWibDateTime(ev.updated_at)}</span>
                      </div>
                      <button
                        type="button"
                        className="secondary recruitment-btn-sm"
                        onClick={() => loadEvaluationIntoForm(ev)}
                      >
                        Perbarui nilai
                      </button>
                    </footer>
                  </article>
                );
              })}
            </div>
          )}
        </section>
      )}

      {/* ================================================================= */}
      {/* TAB 3: SHORTLIST BEST STAFF & FAREWELL PARTY                      */}
      {/* ================================================================= */}
      {safeActiveTab === "farewell" && data.can_evaluate_staff && (
        <section
          id="panel-farewell"
          role="tabpanel"
          aria-labelledby="tab-farewell"
          className="recruitment-panel"
        >
          {/* Strip KPI Shortlist */}
          <div className="recruitment-kpi-strip recruitment-kpi-strip-3 stagger-children">
            <article className="recruitment-kpi-card recruitment-kpi-total">
              <span className="recruitment-kpi-label">Staff Terevaluasi</span>
              <strong className="recruitment-kpi-value">{farewellSummary.totalEvaluated}</strong>
              <span className="recruitment-kpi-hint">Agregat lintas periode aktif</span>
            </article>
            <article className="recruitment-kpi-card recruitment-kpi-gold">
              <span className="recruitment-kpi-label">Kandidat Nominasi Farewell</span>
              <strong className="recruitment-kpi-value">{farewellSummary.nominatedCount}</strong>
              <span className="recruitment-kpi-hint">Mendapat ≥ 1 suara nominasi</span>
            </article>
            <article className="recruitment-kpi-card recruitment-kpi-accepted">
              <span className="recruitment-kpi-label">Skor Tertinggi</span>
              <strong className="recruitment-kpi-value">
                {farewellSummary.highestAvg > 0
                  ? `${farewellSummary.highestAvg.toFixed(2)} / 5`
                  : "—"}
              </strong>
              <span className="recruitment-kpi-hint">Rata-rata 4 dimensi kinerja</span>
            </article>
          </div>

          {/* Toolbar Shortlist & Ekspor CSV */}
          <div className="recruitment-toolbar">
            <div className="recruitment-toolbar-top">
              <div className="recruitment-filter-controls">
                <div className="recruitment-inline-field">
                  <label htmlFor="farewell-unit-filter" className="sr-only">
                    Filter unit shortlist
                  </label>
                  <select
                    id="farewell-unit-filter"
                    value={farewellUnitFilter}
                    onChange={(e) => setFarewellUnitFilter(e.target.value)}
                  >
                    <option value="ALL">Semua Unit ({farewellUnitNames.length})</option>
                    {farewellUnitNames.map((name) => (
                      <option key={name} value={name}>
                        {name}
                      </option>
                    ))}
                  </select>
                </div>

                <label className="recruitment-toggle-chip" htmlFor="farewell-only-nominees">
                  <input
                    id="farewell-only-nominees"
                    type="checkbox"
                    checked={farewellOnlyNominees}
                    onChange={(e) => setFarewellOnlyNominees(e.target.checked)}
                  />
                  <span>Hanya yang dinominasikan Farewell</span>
                </label>
              </div>

              <div className="recruitment-toolbar-actions">
                <button
                  type="button"
                  className="primary recruitment-primary-navy"
                  disabled={filteredShortlist.length === 0}
                  onClick={handleExportFarewellCsv}
                >
                  Unduh CSV Evaluasi &amp; Farewell ({filteredShortlist.length})
                </button>
              </div>
            </div>
          </div>

          {/* Daftar Peringkat Shortlist Responsif (0px horizontal overflow di semua viewport) */}
          {isRefreshing ? (
            <LoadingSkeletonGrid count={3} />
          ) : filteredShortlist.length === 0 ? (
            <div className="recruitment-empty-card">
              <div className="recruitment-empty-icon recruitment-empty-icon-gold" aria-hidden="true">
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth={1.7}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                >
                  <path d="M6 9H4.5a2.5 2.5 0 0 1 0-5H6" />
                  <path d="M18 9h1.5a2.5 2.5 0 0 0 0-5H18" />
                  <path d="M4 22h16" />
                  <path d="M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22" />
                  <path d="M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22" />
                  <path d="M18 2H6v7a6 6 0 0 0 12 0V2Z" />
                </svg>
              </div>
              <h3>
                {data.farewell_shortlist.length === 0
                  ? "Shortlist Best Staff & Farewell masih kosong"
                  : "Tidak ada staff yang cocok dengan filter shortlist"}
              </h3>
              <p>
                {data.farewell_shortlist.length === 0
                  ? "Shortlist disusun otomatis dari rata-rata penilaian kinerja dan suara nominasi Farewell yang diinput pimpinan unit pada tab Penilaian Staff."
                  : "Nonaktifkan filter nominasi atau pilih semua unit untuk menampilkan seluruh peringkat."}
              </p>
              <div className="recruitment-empty-actions">
                {data.farewell_shortlist.length === 0 ? (
                  <button
                    type="button"
                    className="primary recruitment-primary-navy"
                    onClick={() => {
                      setActiveTab("evaluations");
                      openCreateEvalForm();
                    }}
                  >
                    Mulai Input Penilaian Staff
                  </button>
                ) : (
                  <button
                    type="button"
                    className="secondary"
                    onClick={() => {
                      setFarewellUnitFilter("ALL");
                      setFarewellOnlyNominees(false);
                    }}
                  >
                    Tampilkan Semua Shortlist
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="recruitment-shortlist-shell">
              <div className="recruitment-shortlist-header" aria-hidden="true">
                <span>Peringkat</span>
                <span>Staff &amp; Unit</span>
                <span>Skor Lintas Periode</span>
                <span>Nominasi &amp; Award</span>
                <span>Rapat QR</span>
              </div>

              <ol className="recruitment-shortlist-list">
                {filteredShortlist.map((item, idx) => {
                  const rank = idx + 1;
                  const tone = scoreTone(item.avg_total);
                  const rankMedal =
                    rank === 1 ? "gold" : rank === 2 ? "silver" : rank === 3 ? "bronze" : "plain";

                  return (
                    <li
                      key={item.staff_user_id}
                      className="recruitment-shortlist-row cv-auto"
                      data-rank-medal={rankMedal}
                    >
                      <div className="recruitment-rank-cell">
                        <span className="recruitment-rank-badge" data-medal={rankMedal}>
                          #{rank}
                        </span>
                      </div>

                      <div className="recruitment-staff-cell">
                        <strong className="recruitment-shortlist-name">{item.staff_name}</strong>
                        <div className="recruitment-shortlist-meta">
                          <span className="recruitment-mono-muted">@{item.staff_username}</span>
                          <span aria-hidden="true">·</span>
                          <span className="recruitment-unit-chip">{item.workspace_name}</span>
                        </div>
                      </div>

                      <div className="recruitment-metric-cell">
                        <span className="recruitment-cell-label">Skor Lintas Periode</span>
                        <div className="recruitment-score-inline" data-tone={tone}>
                          <strong>{item.avg_total.toFixed(2)} / 5</strong>
                          <span>{evaluationGradeLabel(item.avg_total)}</span>
                        </div>
                        <span className="recruitment-eval-count-meta">
                          Dari {item.eval_count} periode penilaian
                        </span>
                      </div>

                      <div className="recruitment-award-cell">
                        <span className="recruitment-cell-label">Nominasi &amp; Award</span>
                        <div className="recruitment-nominee-stack">
                          <span
                            className="recruitment-votes-pill"
                            data-nominated={item.nominee_votes > 0}
                          >
                            {item.nominee_votes > 0
                              ? `★ ${item.nominee_votes} suara nominasi`
                              : "Belum dinominasikan"}
                          </span>
                          {item.award_tags.length > 0 && (
                            <div className="recruitment-tag-list">
                              {item.award_tags.map((tag) => (
                                <span key={tag} className="recruitment-award-pill">
                                  {tag}
                                </span>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>

                      <div className="recruitment-qr-cell">
                        <span className="recruitment-cell-label">Kehadiran Rapat QR</span>
                        <strong className="recruitment-qr-count">
                          {item.meeting_checkins_count}×
                        </strong>
                        <span className="recruitment-eval-count-meta">check-in tercatat</span>
                      </div>
                    </li>
                  );
                })}
              </ol>
            </div>
          )}
        </section>
      )}
    </div>
  );
}
