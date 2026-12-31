export const eventFields = {
  EVENT_DATE_SET: ["event_date"],
  STATION_SAVE: ["id", "name", "location"],
  STATION_CHECK: ["id", "ready"],
  RUNDOWN_SAVE: ["id", "title", "start", "end", "station", "note", "rotation_group"],
  TASK_SAVE: ["id", "title", "owner", "station"],
  PROGRESS_PROPOSE: ["task", "progress", "note"],
  PROGRESS_REVIEW: ["id", "approve", "note"],
} as const;

export const jukjukDivisions = [
  "MC",
  "SCREEN",
  "LTE",
  "SFS",
  "PR",
  "DAMEN",
  "MS",
  "MEDIC",
  "CONSUM",
] as const;

export type JukjukDivision = (typeof jukjukDivisions)[number];

export const jukjukDivisionLabels: Record<JukjukDivision, string> = {
  MC: "MC / Stage",
  SCREEN: "Screen / Operator",
  LTE: "LTE (Perlengkapan)",
  SFS: "SFS (Venue & Fasilitas)",
  PR: "PR / LO Tamu",
  DAMEN: "Damen / Keamanan",
  MS: "MS / Dokumentasi",
  MEDIC: "Medis / P3K",
  CONSUM: "Konsumsi",
};

export type DivisionAssignments = Partial<Record<JukjukDivision, string>>;

export type QcFeasibilityStatus = "LAYAK" | "RUSAK_RINGAN" | "TIDAK_LAYAK";

export const qcFeasibilityStatuses: readonly QcFeasibilityStatus[] = [
  "LAYAK",
  "RUSAK_RINGAN",
  "TIDAK_LAYAK",
];

export const qcFeasibilityLabels: Record<QcFeasibilityStatus, string> = {
  LAYAK: "Layak Pakai",
  RUSAK_RINGAN: "Rusak Ringan / Catatan",
  TIDAK_LAYAK: "Tidak Layak",
};

export type EventCommand = keyof typeof eventFields;
export type EventScope = { workspace: string; event: string };

export type VipStatus = "NOT_ARRIVED" | "OTW" | "HOLDING_ROOM" | "BACKSTAGE" | "ON_STAGE" | "DONE";

export interface VipTracker {
  id: string;
  name: string;
  role: string;
  lo_name: string | null;
  location: string | null;
  status: VipStatus;
  updated_by: string | null;
  updated_at: string;
}

export const vipStatuses: readonly VipStatus[] = [
  "NOT_ARRIVED",
  "OTW",
  "HOLDING_ROOM",
  "BACKSTAGE",
  "ON_STAGE",
  "DONE",
];

export const vipStatusLabels: Record<VipStatus, string> = {
  NOT_ARRIVED: "Belum tiba",
  OTW: "Dalam perjalanan",
  HOLDING_ROOM: "Holding room",
  BACKSTAGE: "Backstage",
  ON_STAGE: "Di panggung",
  DONE: "Selesai",
};

export interface Station {
  id: string;
  name: string;
  location: string | null;
  ready: boolean;
  checked_at: string | null;
  checked_by: string | null;
}

export interface RundownItem {
  id: string;
  title: string;
  start: string;
  end: string | null;
  station: string | null;
  station_id: string | null;
  note: string | null;
  division_assignments?: DivisionAssignments | null;
  rotation_group?: string | null;
}

export interface SubEventKpiItem {
  id: string;
  indicator_name: string;
  weight_pct: number;
  target_value: number;
  actual_value: number;
  unit_label: string;
  achievement_pct: number;
  raw_achievement_pct?: number;
  notes: string | null;
  updated_by: string | null;
  updated_at: string;
}

export interface LogisticsQcLogItem {
  id: string;
  department_or_vendor: string;
  item_name: string;
  specification: string | null;
  quantity: number;
  condition_before: string | null;
  condition_after: string | null;
  feasibility_status: QcFeasibilityStatus;
  before_photo_url: string | null;
  after_photo_url: string | null;
  pic_profile_id: string | null;
  pic_name: string | null;
  checked_at: string;
  updated_at: string;
}

export type ProgressStatus = "PENDING" | "APPROVED" | "REJECTED";

export interface ProgressUpdate {
  id: string;
  progress: number;
  previous_progress: number;
  status: ProgressStatus;
  note: string | null;
  proposed_at: string;
  proposed_by: string;
  reviewed_at: string | null;
  reviewed_by: string | null;
  review_note: string | null;
}

export interface EventTask {
  id: string;
  title: string;
  owner: string;
  owner_id: string;
  progress: number;
  station: string | null;
  station_id: string | null;
  history: ProgressUpdate[];
}

export interface EventDetail {
  stations: Station[];
  rundown: RundownItem[];
  tasks: EventTask[];
  kpis?: SubEventKpiItem[];
  qc_logs?: LogisticsQcLogItem[];
  members: Array<{ id: string; label: string }>;
}

export interface WeightedKpiSummary {
  totalIndicators: number;
  totalWeightPct: number;
  weightedAchievementPct: number;
  onTargetCount: number;
}

/** Menghitung ringkasan ketercapaian KPI berbobot secara deterministik (selaras dengan SQL Migrasi 30). */
export function computeWeightedKpiSummary(
  items: ReadonlyArray<{ weight_pct: number; target_value: number; actual_value: number }>,
): WeightedKpiSummary {
  if (items.length === 0) {
    return {
      totalIndicators: 0,
      totalWeightPct: 0,
      weightedAchievementPct: 0,
      onTargetCount: 0,
    };
  }

  let totalWeight = 0;
  let weightedSum = 0;
  let simpleSum = 0;
  let onTargetCount = 0;

  for (const item of items) {
    const target = Number.isFinite(item.target_value) && item.target_value > 0 ? item.target_value : 1;
    const actual = Number.isFinite(item.actual_value) && item.actual_value >= 0 ? item.actual_value : 0;
    const weight = Number.isFinite(item.weight_pct) && item.weight_pct >= 0 ? item.weight_pct : 0;
    const cappedPct = Math.min(100, (actual / target) * 100);

    if (actual >= target) onTargetCount += 1;
    totalWeight += weight;
    weightedSum += cappedPct * weight;
    simpleSum += cappedPct;
  }

  const weightedAchievementPct = totalWeight > 0
    ? Math.round((weightedSum / totalWeight) * 100) / 100
    : Math.round((simpleSum / items.length) * 100) / 100;

  return {
    totalIndicators: items.length,
    totalWeightPct: Math.round(totalWeight * 100) / 100,
    weightedAchievementPct,
    onTargetCount,
  };
}

export const progressStatus: Record<ProgressStatus, string> = {
  PENDING: "Menunggu tinjauan",
  APPROVED: "Disetujui",
  REJECTED: "Ditolak",
};

export const jakartaDateTime = new Intl.DateTimeFormat("id-ID", {
  dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta",
});
