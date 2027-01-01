import type { CommandTrack, OrgCommandTrack } from "../access/org-blueprint";
import type { OrgUnitType } from "../access/policy";
import type { FordaPermitStatus, SubsidyStatus } from "../ops/types";

export type WorkloadLevel = "RINGAN" | "SEDANG" | "PADAT" | "OVERLOAD";
export type OrgMilestoneStatus = "BELUM" | "PROSES" | "SUDAH";

export interface OrgMilestoneItem {
  id: string;
  org_root_id: string;
  phase_number: 1 | 2 | 3 | 4 | 5;
  milestone_title: string;
  start_gate_label: string | null;
  end_gate_label: string | null;
  target_workspace_id: string | null;
  target_workspace_name: string;
  command_track: CommandTrack;
  task_summary: string;
  output_doc_url: string | null;
  status: OrgMilestoneStatus;
  updated_by: string | null;
  updated_at: string;
  can_edit: boolean;
  can_delete: boolean;
}

export interface ManageableUnitOption {
  id: string;
  name: string;
  unit_type: OrgUnitType | null;
  command_track: CommandTrack;
}

export interface UnitWorkloadItem {
  id: string;
  name: string;
  unit_type: OrgUnitType | null;
  command_track?: CommandTrack;
  member_count?: number;
  headcount_quota_total?: number;
  parent_name: string | null;
  pending_requests: number;
  in_progress_requests: number;
  revision_requests: number;
  overdue_requests: number;
  pending_permits: number;
  pending_sponsors: number;
  load_score: number;
  load_level: WorkloadLevel;
}

export type TimelineMilestoneKind = "EVENT" | "PERMIT" | "SPONSOR" | "REQUEST";

export interface TimelineMilestoneItem {
  id: string;
  kind: TimelineMilestoneKind;
  target_date: string;
  title: string;
  unit_name: string;
  workspace_id: string;
  status: string;
  overdue: boolean;
  href: string;
}

export interface NationalFordaItem {
  id: string;
  workspace_id: string;
  workspace_name: string;
  region_name: string;
  province_code: string | null;
  coordinator: string;
  school_permit_status: FordaPermitStatus;
  target_participants: number;
  confirmed_participants: number;
  subsidy_status: SubsidyStatus;
  drive_url: string | null;
  note: string | null;
  updated_at: string;
}

export interface CommandTimelineResponse {
  generated_at: string;
  today: string;
  is_executive: boolean;
  units_workload: UnitWorkloadItem[];
  timeline_items: TimelineMilestoneItem[];
  forda_regions: NationalFordaItem[];
  org_milestones?: OrgMilestoneItem[];
  manageable_units?: ManageableUnitOption[];
}

export interface TimelineCollisionBucket {
  weekStart: string;
  weekLabel: string;
  count: number;
  units: string[];
  overdueCount: number;
  items: TimelineMilestoneItem[];
}

export interface HeadcountTrackRow {
  track: OrgCommandTrack | CommandTrack;
  unit_count: number;
  filled: number;
  quota: number;
  fill_rate: number;
}

export interface HeadcountUnitRow {
  workspace_id: string;
  name: string;
  unit_type: OrgUnitType | null;
  command_track: CommandTrack;
  filled: number;
  quota: number;
  fill_rate: number;
}

export interface HeadcountReportSummary {
  total_filled: number;
  distinct_members: number;
  total_quota: number;
  fill_rate: number;
  by_track: HeadcountTrackRow[];
  by_unit: HeadcountUnitRow[];
}

export interface OrgPerformanceReport {
  generated_at: string;
  today: string;
  org_name: string;
  is_executive: boolean;
  can_see_finance: boolean;
  headcount?: HeadcountReportSummary;
  requests: {
    total: number;
    completed: number;
    pending: number;
    in_progress: number;
    revision_requested: number;
    rejected: number;
    completion_rate: number;
    on_time_rate: number;
    revision_rate: number;
    avg_turnaround_hours: number;
    by_division: Array<{
      unit_id: string;
      unit_name: string;
      total: number;
      completed: number;
      active: number;
      overdue: number;
    }>;
    by_category: Array<{
      category: string;
      total: number;
      completed: number;
    }>;
  };
  meetings: {
    total_meetings: number;
    total_checkins: number;
    avg_attendees: number;
    action_items_total: number;
    action_items_done: number;
  };
  forda: {
    total_regions: number;
    permitted_regions: number;
    permit_rate: number;
    target_participants: number;
    confirmed_participants: number;
    participant_rate: number;
    subsidy_disbursed: number;
  };
  events: {
    total_sub_events: number;
    stations_total: number;
    stations_ready: number;
    station_ready_rate: number;
    tasks_total: number;
    tasks_done: number;
    avg_task_progress: number;
  };
  kpi_scorecard?: {
    total_indicators: number;
    on_target_count: number;
    weighted_achievement_pct: number;
    by_sub_event: Array<{
      workspace_id: string;
      workspace_name: string;
      sub_event_id: string;
      sub_event_name: string;
      indicator_count: number;
      total_weight_pct: number;
      weighted_achievement_pct: number;
    }>;
  };
  qc_summary?: {
    total_items: number;
    layak_count: number;
    rusak_ringan_count: number;
    tidak_layak_count: number;
  };
  permits: {
    total: number;
    issued: number;
    issued_rate: number;
  };
  sponsors: {
    total: number;
    completed: number;
    completion_rate: number;
  };
  finance: {
    total_income: string;
    total_outgoing: string;
    total_balance: string;
    pending_approvals: number;
    budgets_total_amount: string;
    budgets_total_realized: string;
    budget_utilization_rate: number;
  } | null;
}

export const workloadLevelLabels: Record<WorkloadLevel, string> = {
  RINGAN: "Ringan",
  SEDANG: "Terjaga",
  PADAT: "Padat",
  OVERLOAD: "Overload · Perlu Bantuan",
};

export const milestoneKindLabels: Record<TimelineMilestoneKind, string> = {
  EVENT: "Sub-Event",
  PERMIT: "Perizinan HMD",
  SPONSOR: "Sponsor",
  REQUEST: "Request Divisi",
};

export const orgMilestonePhaseLabels: Record<1 | 2 | 3 | 4 | 5, string> = {
  1: "Fase 1 · Forming Kabinet",
  2: "Fase 2 · Recruitment",
  3: "Fase 3 · Planning & Konsep",
  4: "Fase 4 · Pelaksanaan Hari-H",
  5: "Fase 5 · Pasca Pelaksanaan & LPJ",
};

export const orgMilestoneStatusOrder: readonly OrgMilestoneStatus[] = ["BELUM", "PROSES", "SUDAH"];

export const orgMilestoneStatusLabels: Record<OrgMilestoneStatus, string> = {
  BELUM: "Belum Mulai",
  PROSES: "Sedang Jalan",
  SUDAH: "Sudah Tuntas",
};

/** Mengelompokkan item timeline per pekan (Senin-Minggu) untuk mendeteksi minggu padat / bentrok lintas divisi. */
export function detectTimelineCollisions(items: TimelineMilestoneItem[]): TimelineCollisionBucket[] {
  const byWeek = new Map<string, TimelineMilestoneItem[]>();

  for (const item of items) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(item.target_date)) continue;
    const d = new Date(`${item.target_date}T00:00:00Z`);
    if (Number.isNaN(d.getTime())) continue;
    const day = d.getUTCDay();
    const diffToMonday = day === 0 ? -6 : 1 - day;
    d.setUTCDate(d.getUTCDate() + diffToMonday);
    const weekStart = d.toISOString().slice(0, 10);
    const list = byWeek.get(weekStart) ?? [];
    list.push(item);
    byWeek.set(weekStart, list);
  }

  const buckets: TimelineCollisionBucket[] = [];
  for (const [weekStart, list] of byWeek.entries()) {
    const units = Array.from(new Set(list.map((i) => i.unit_name)));
    // Tandai bentrok bila >= 3 tenggat dalam 1 pekan atau >= 2 divisi bertabrakan dengan >= 2 item
    if (list.length >= 3 || (units.length >= 2 && list.length >= 2)) {
      const startObj = new Date(`${weekStart}T00:00:00Z`);
      const endObj = new Date(startObj.getTime() + 6 * 86_400_000);
      const fmt = new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", timeZone: "UTC" });
      buckets.push({
        weekStart,
        weekLabel: `${fmt.format(startObj)} – ${fmt.format(endObj)} ${endObj.getUTCFullYear()}`,
        count: list.length,
        units,
        overdueCount: list.filter((i) => i.overdue).length,
        items: list,
      });
    }
  }

  return buckets.sort((a, b) => a.weekStart.localeCompare(b.weekStart));
}
