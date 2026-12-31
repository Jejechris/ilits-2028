import { describe, expect, it } from "vitest";
import {
  buildEventFieldSnapshot,
  clearAllOfflineSnapshots,
  EVENT_SNAPSHOT_STORAGE_KEY,
  listEventFieldSnapshots,
  saveEventFieldSnapshot,
} from "./offline-cache";

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    getItem: (k: string) => map.get(k) ?? null,
    setItem: (k: string, v: string) => { map.set(k, v); },
    removeItem: (k: string) => { map.delete(k); },
  };
}

describe("offline-cache (Event Hub Field Snapshot)", () => {
  it("menyimpan, menimpa berdasarkan eventId, dan membersihkan snapshot saat logout", () => {
    const storage = createMemoryStorage();
    const snap1 = buildEventFieldSnapshot({
      workspaceId: "ws-1",
      workspaceName: "DEMO ILITS",
      eventId: "ev-1",
      eventName: "DEMO Safari",
      eventDate: "2027-01-10",
      detail: {
        stations: [{ id: "st-1", name: "DEMO Pintu A", location: "Graha ITS", ready: true, checked_at: null, checked_by: null }],
        rundown: [{
          id: "rd-1",
          title: "DEMO Pembukaan",
          start: "2027-01-10T08:00",
          end: "2027-01-10T08:30",
          station_id: "st-1",
          station: "DEMO Pintu A",
          note: null,
          division_assignments: { MC: "Buka acara", LTE: "Cek mic utama" },
          rotation_group: "Kloter A · FTEIC",
        }],
        tasks: [],
        members: [],
      },
      vips: [{ id: "v-1", name: "DEMO Rektor", role: "Rektor ITS", lo_name: "Dimas", location: "VIP Room", status: "HOLDING_ROOM", updated_by: null, updated_at: "2027-01-10T07:50:00Z" }],
      now: new Date("2027-01-10T01:00:00Z"),
    });

    saveEventFieldSnapshot(storage, snap1);
    expect(listEventFieldSnapshots(storage)).toHaveLength(1);
    expect(listEventFieldSnapshots(storage)[0].rundown[0].title).toBe("DEMO Pembukaan");
    expect(listEventFieldSnapshots(storage)[0].rundown[0].division_assignments?.MC).toBe("Buka acara");
    expect(listEventFieldSnapshots(storage)[0].rundown[0].rotation_group).toBe("Kloter A · FTEIC");

    // Update untuk eventId yang sama tidak menduplikasi entri
    saveEventFieldSnapshot(storage, { ...snap1, eventName: "DEMO Safari Rev 2" });
    expect(listEventFieldSnapshots(storage)).toHaveLength(1);
    expect(listEventFieldSnapshots(storage)[0].eventName).toBe("DEMO Safari Rev 2");

    // Logout membersihkan seluruh snapshot offline
    clearAllOfflineSnapshots(storage);
    expect(storage.getItem(EVENT_SNAPSHOT_STORAGE_KEY)).toBeNull();
    expect(listEventFieldSnapshots(storage)).toEqual([]);
  });
});
