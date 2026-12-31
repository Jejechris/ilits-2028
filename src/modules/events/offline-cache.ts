import type { DivisionAssignments, EventDetail, VipTracker } from "./types";

export const EVENT_SNAPSHOT_STORAGE_KEY = "ilits_event_field_snapshots_v1";
const MAX_CACHED_EVENTS = 20;

export interface EventFieldSnapshot {
  workspaceId: string;
  workspaceName: string;
  eventId: string;
  eventName: string;
  eventDate: string | null;
  savedAt: string;
  rundown: Array<{
    title: string;
    start: string;
    end: string | null;
    station: string | null;
    note: string | null;
    division_assignments?: DivisionAssignments | null;
    rotation_group?: string | null;
  }>;
  stations: Array<{ name: string; location: string | null; ready: boolean }>;
  vips: Array<{ name: string; role: string; lo_name: string | null; location: string | null; status: VipTracker["status"] }>;
}

/** Menyusun snapshot lapangan read-only (hanya rundown, pos, dan VIP — tanpa data kas). */
export function buildEventFieldSnapshot(params: {
  workspaceId: string;
  workspaceName: string;
  eventId: string;
  eventName: string;
  eventDate: string | null;
  detail: EventDetail;
  vips: VipTracker[];
  now?: Date;
}): EventFieldSnapshot {
  return {
    workspaceId: params.workspaceId,
    workspaceName: params.workspaceName,
    eventId: params.eventId,
    eventName: params.eventName,
    eventDate: params.eventDate,
    savedAt: (params.now ?? new Date()).toISOString(),
    rundown: params.detail.rundown.map((slot) => ({
      title: slot.title,
      start: slot.start,
      end: slot.end,
      station: slot.station,
      note: slot.note,
      division_assignments: slot.division_assignments ?? null,
      rotation_group: slot.rotation_group ?? null,
    })),
    stations: params.detail.stations.map((station) => ({
      name: station.name,
      location: station.location,
      ready: station.ready,
    })),
    vips: params.vips.map((vip) => ({
      name: vip.name,
      role: vip.role,
      lo_name: vip.lo_name,
      location: vip.location,
      status: vip.status,
    })),
  };
}

/** Menggabungkan snapshot baru ke daftar tersimpan (dedup per eventId, terbaru di atas, maks 20). */
export function upsertFieldSnapshotList(
  existing: ReadonlyArray<EventFieldSnapshot>,
  next: EventFieldSnapshot,
): EventFieldSnapshot[] {
  const filtered = existing.filter((item) => item.eventId !== next.eventId);
  return [next, ...filtered].slice(0, MAX_CACHED_EVENTS);
}

export function listEventFieldSnapshots(storage: Pick<Storage, "getItem">): EventFieldSnapshot[] {
  try {
    const raw = storage.getItem(EVENT_SNAPSHOT_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (item): item is EventFieldSnapshot =>
        Boolean(item && typeof item === "object" && typeof (item as EventFieldSnapshot).eventId === "string"),
    );
  } catch {
    return [];
  }
}

export function saveEventFieldSnapshot(
  storage: Pick<Storage, "getItem" | "setItem">,
  snapshot: EventFieldSnapshot,
): void {
  try {
    const current = listEventFieldSnapshots(storage);
    const updated = upsertFieldSnapshotList(current, snapshot);
    storage.setItem(EVENT_SNAPSHOT_STORAGE_KEY, JSON.stringify(updated));
  } catch {
    // Abaikan jika quota storage penuh atau mode privat membatasi localStorage.
  }
}

export function clearAllOfflineSnapshots(storage: Pick<Storage, "removeItem">): void {
  try {
    storage.removeItem(EVENT_SNAPSHOT_STORAGE_KEY);
  } catch {
    // Abaikan jika storage tidak tersedia.
  }
}
