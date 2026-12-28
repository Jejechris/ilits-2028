import type { OrgUnitType, Position } from "@/modules/access/policy";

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
