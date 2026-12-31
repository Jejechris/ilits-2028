import type { OrgUnitType, Position } from "../access/policy";

export interface MeetingActionItem {
  id: string;
  text: string;
  owner: string;
  done: boolean;
  due_date?: string | null;
  converted_request_id?: string | null;
}

export interface MeetingAttendee {
  user_id: string;
  name: string;
  username: string;
  unit_name: string | null;
  note: string | null;
  checked_in_at: string;
}

export interface MeetingItem {
  id: string;
  org_root_id: string;
  workspace_id: string;
  workspace_name: string;
  unit_type: OrgUnitType | null;
  title: string;
  agenda: string | null;
  location: string | null;
  starts_at: string;
  checkin_open: boolean;
  checkin_code: string | null;
  can_manage: boolean;
  minutes_md: string;
  action_items: MeetingActionItem[];
  created_by_name: string;
  created_at: string;
  updated_at: string;
  attendance_count: number;
  checked_in_by_me: boolean;
  attendees: MeetingAttendee[];
}

export interface MeetingsListResponse {
  manageable_workspaces: Array<{
    id: string;
    name: string;
    unit_type: OrgUnitType | null;
    position: Position;
  }>;
  meetings: MeetingItem[];
}

/** Memformat stempel waktu rapat dalam zona Asia/Jakarta (WIB). */
export function formatMeetingTimeWib(iso: string): string {
  try {
    return (
      new Intl.DateTimeFormat("id-ID", {
        weekday: "short",
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        timeZone: "Asia/Jakarta",
      }).format(new Date(iso)) + " WIB"
    );
  } catch {
    return iso;
  }
}

/** Menormalisasi kode presensi 6 karakter menjadi huruf besar alfanumerik. */
export function normalizeCheckinCode(raw: string): string {
  return raw.toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
}

// ============================================================================
// Matriks Kesibukan Bolo (`meetings_ops.member_availability`, Migrasi 33)
// ============================================================================

export type AvailabilityStatus = "AKADEMIK" | "NON_AKADEMIK" | "FREE_TIME";

export const availabilityStatuses: readonly AvailabilityStatus[] = [
  "FREE_TIME",
  "AKADEMIK",
  "NON_AKADEMIK",
];

export const availabilityStatusLabels: Record<AvailabilityStatus, string> = {
  FREE_TIME: "Free Time (Bisa Rapat)",
  AKADEMIK: "Akademik (Kuliah / Lab)",
  NON_AKADEMIK: "Non-Akademik (Organisasi / Lainnya)",
};

export const availabilityDays: ReadonlyArray<{ day: number; label: string; short: string }> = [
  { day: 1, label: "Senin", short: "Sen" },
  { day: 2, label: "Selasa", short: "Sel" },
  { day: 3, label: "Rabu", short: "Rab" },
  { day: 4, label: "Kamis", short: "Kam" },
  { day: 5, label: "Jumat", short: "Jum" },
  { day: 6, label: "Sabtu", short: "Sab" },
  { day: 7, label: "Minggu", short: "Min" },
];

export const availabilityHours: readonly number[] = [
  7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22,
];

export interface AvailabilitySlot {
  day_of_week: number;
  hour_slot: number;
  status: AvailabilityStatus;
}

export interface AvailabilityHeatmapCell {
  day_of_week: number;
  hour_slot: number;
  free_count: number;
  akademik_count: number;
  non_akademik_count: number;
  total_filled: number;
}

export interface AvailabilityWorkspaceOption {
  id: string;
  name: string;
  unit_type: OrgUnitType | null;
  position: Position;
  can_view_heatmap: boolean;
}

export interface AvailabilityRespondent {
  profile_id: string;
  name: string;
  free_slots: number;
  busy_slots: number;
}

export interface MeetingAvailabilityMatrixResponse {
  active_workspace_id: string | null;
  can_view_heatmap: boolean;
  workspaces: AvailabilityWorkspaceOption[];
  my_slots: AvailabilitySlot[];
  respondent_count: number;
  respondents: AvailabilityRespondent[];
  heatmap: AvailabilityHeatmapCell[];
}

export interface BestMeetingSlotRecommendation extends AvailabilityHeatmapCell {
  day_label: string;
  time_range: string;
  conflict_count: number;
  free_ratio_pct: number;
}

export function formatHourRange(hour: number): string {
  const start = String(hour).padStart(2, "0");
  const end = String(hour + 1).padStart(2, "0");
  return `${start}:00–${end}:00 WIB`;
}

/**
 * Mengurutkan rekomendasi slot rapat terbaik lintas anggota dari heatmap Kesibukan Bolo:
 * memprioritaskan jumlah anggota `FREE_TIME` terbanyak, lalu bentrok (`AKADEMIK` + `NON_AKADEMIK`) paling sedikit,
 * kemudian urutan hari & jam terawal.
 */
export function computeBestMeetingSlots(
  heatmap: ReadonlyArray<AvailabilityHeatmapCell>,
  respondentCount: number,
  limit = 5,
): BestMeetingSlotRecommendation[] {
  const denominator = Math.max(1, respondentCount);
  const dayMap = new Map(availabilityDays.map((d) => [d.day, d.label]));

  return heatmap
    .filter((cell) => cell.free_count > 0)
    .map((cell) => {
      const conflictCount = cell.akademik_count + cell.non_akademik_count;
      return {
        ...cell,
        day_label: dayMap.get(cell.day_of_week) ?? `Hari ${cell.day_of_week}`,
        time_range: formatHourRange(cell.hour_slot),
        conflict_count: conflictCount,
        free_ratio_pct: Math.min(100, Math.round((cell.free_count / denominator) * 100)),
      };
    })
    .sort((a, b) => {
      if (b.free_count !== a.free_count) return b.free_count - a.free_count;
      if (a.conflict_count !== b.conflict_count) return a.conflict_count - b.conflict_count;
      if (a.akademik_count !== b.akademik_count) return a.akademik_count - b.akademik_count;
      if (a.day_of_week !== b.day_of_week) return a.day_of_week - b.day_of_week;
      return a.hour_slot - b.hour_slot;
    })
    .slice(0, Math.max(1, limit));
}
