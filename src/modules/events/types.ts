export const eventFields = {
  EVENT_DATE_SET: ["event_date"],
  STATION_SAVE: ["id", "name", "location"],
  STATION_CHECK: ["id", "ready"],
  RUNDOWN_SAVE: ["id", "title", "start", "end", "station", "note"],
  TASK_SAVE: ["id", "title", "owner", "station"],
  PROGRESS_PROPOSE: ["task", "progress", "note"],
  PROGRESS_REVIEW: ["id", "approve", "note"],
} as const;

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
  members: Array<{ id: string; label: string }>;
}

export const progressStatus: Record<ProgressStatus, string> = {
  PENDING: "Menunggu tinjauan",
  APPROVED: "Disetujui",
  REJECTED: "Ditolak",
};

export const jakartaDateTime = new Intl.DateTimeFormat("id-ID", {
  dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Jakarta",
});
