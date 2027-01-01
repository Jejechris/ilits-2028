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
          screen_cue_type: "QR_PREPOST_TEST",
          screen_cue_notes: "Tampilkan QR Wooclap 5 menit sebelum penutupan",
          max_turnaround_minutes: 30,
        }],
        tasks: [],
        field_zones: [
          {
            id: "z-1",
            zone_code: "WILAYAH-1",
            zone_name: "Klaster SI & IF — Tower 2",
            plan_variant: "PLAN_A",
            is_active_plan: true,
            departments: ["Teknik Informatika", "Sistem Informasi"],
            pic_profile_id: null,
            pic_label: "Korwil 1 (HT Ch. 3)",
            contingency_notes: "Plan B pindah ruang kelas TW3",
            updated_by: null,
            updated_at: "2027-01-10T01:00:00Z",
          },
        ],
        mobilization_waves: [
          {
            id: "w-1",
            wave_order: 1,
            corridor_side: "KANAN",
            faculty_code: "FTEIC",
            department_count: 6,
            origin_point: "Tower 2 ITS",
            destination_point: "Graha ITS / Final Show",
            transport_mode: "KERKIL",
            vehicle_units: 3,
            scheduled_start: "14:30 WIB",
            scheduled_end: "14:50 WIB",
            status: "DALAM_PERJALANAN",
            field_notes: "Jalur Gaza sisi kanan bersih",
            updated_by: null,
            updated_at: "2027-01-10T01:00:00Z",
          },
        ],
        contingency_playbooks: [
          {
            id: "p-1",
            category: "NARASUMBER",
            trigger_scenario: "Dosen ODL terlambat > 10 menit tanpa kabar",
            severity: "CRITICAL",
            owner_division: "PR + HMD",
            mitigation_steps: "1. Aktifkan pembicara backup HMD.\n2. MC buka Pre-Test Wooclap.",
            escalation_contact_role: "Korlap ODL (HT Ch. 1)",
            updated_by: null,
            updated_at: "2027-01-10T01:00:00Z",
          },
        ],
        members: [],
      },
      vips: [{ id: "v-1", name: "DEMO Rektor", role: "Rektor ITS", lo_name: "Dimas", location: "VIP Room", status: "HOLDING_ROOM", updated_by: null, updated_at: "2027-01-10T07:50:00Z" }],
      now: new Date("2027-01-10T01:00:00Z"),
    });

    saveEventFieldSnapshot(storage, snap1);
    const loaded = listEventFieldSnapshots(storage);
    expect(loaded).toHaveLength(1);
    expect(loaded[0].rundown[0].title).toBe("DEMO Pembukaan");
    expect(loaded[0].rundown[0].division_assignments?.MC).toBe("Buka acara");
    expect(loaded[0].rundown[0].rotation_group).toBe("Kloter A · FTEIC");
    expect(loaded[0].rundown[0].screen_cue_type).toBe("QR_PREPOST_TEST");
    expect(loaded[0].rundown[0].screen_cue_notes).toContain("Wooclap");
    expect(loaded[0].rundown[0].max_turnaround_minutes).toBe(30);
    expect(loaded[0].field_zones?.[0]).toMatchObject({
      zone_code: "WILAYAH-1",
      plan_variant: "PLAN_A",
      is_active_plan: true,
    });
    expect(loaded[0].mobilization_waves?.[0]).toMatchObject({
      wave_order: 1,
      corridor_side: "KANAN",
      transport_mode: "KERKIL",
      vehicle_units: 3,
      status: "DALAM_PERJALANAN",
    });
    expect(loaded[0].contingency_playbooks?.[0]).toMatchObject({
      category: "NARASUMBER",
      severity: "CRITICAL",
      owner_division: "PR + HMD",
    });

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
