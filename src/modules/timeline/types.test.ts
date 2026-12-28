import { describe, expect, it } from "vitest";
import {
  detectTimelineCollisions,
  milestoneKindLabels,
  workloadLevelLabels,
  type TimelineMilestoneItem,
  type TimelineMilestoneKind,
  type WorkloadLevel,
} from "./types";

function makeItem(overrides: Partial<TimelineMilestoneItem> & { id: string; target_date: string }): TimelineMilestoneItem {
  return {
    kind: "REQUEST",
    title: "Tenggat contoh",
    unit_name: "Divisi Acara",
    workspace_id: "00000000-0000-4000-8000-000000000001",
    status: "IN_PROGRESS",
    overdue: false,
    href: "/workspace/requests",
    ...overrides,
  };
}

describe("timeline domain helpers", () => {
  describe("detectTimelineCollisions", () => {
    it("mendeteksi pekan bentrok lintas divisi (>= 2 divisi dalam 1 pekan Senin–Minggu) serta menghitung overdue", () => {
      // 2027-01-11 adalah Senin, 2027-01-17 adalah Minggu (pekan yang sama)
      const items: TimelineMilestoneItem[] = [
        makeItem({
          id: "m1",
          kind: "EVENT",
          target_date: "2027-01-11",
          title: "Open Campus Hari 1",
          unit_name: "Divisi Acara",
          overdue: false,
        }),
        makeItem({
          id: "m2",
          kind: "PERMIT",
          target_date: "2027-01-17",
          title: "Izin Ruang HMTC",
          unit_name: "Divisi Kestari",
          overdue: true,
        }),
      ];

      const buckets = detectTimelineCollisions(items);
      expect(buckets).toHaveLength(1);
      expect(buckets[0]).toMatchObject({
        weekStart: "2027-01-11",
        count: 2,
        overdueCount: 1,
      });
      expect(buckets[0].units).toEqual(["Divisi Acara", "Divisi Kestari"]);
      expect(buckets[0].items.map((i) => i.id)).toEqual(["m1", "m2"]);
      expect(buckets[0].weekLabel).toContain("2027");
    });

    it("mendeteksi pekan padat (>= 3 tenggat dalam 1 pekan) meskipun berasal dari 1 divisi yang sama", () => {
      const items: TimelineMilestoneItem[] = [
        makeItem({ id: "a1", target_date: "2027-01-18", unit_name: "Divisi Kreatif" }),
        makeItem({ id: "a2", target_date: "2027-01-19", unit_name: "Divisi Kreatif", overdue: true }),
        makeItem({ id: "a3", target_date: "2027-01-22", unit_name: "Divisi Kreatif" }),
      ];

      const buckets = detectTimelineCollisions(items);
      expect(buckets).toHaveLength(1);
      expect(buckets[0]).toMatchObject({
        weekStart: "2027-01-18",
        count: 3,
        units: ["Divisi Kreatif"],
        overdueCount: 1,
      });
    });

    it("tidak menandai pekan lengang (1 tenggat atau 2 tenggat dari 1 divisi saja) dan mengabaikan tanggal tidak valid", () => {
      const items: TimelineMilestoneItem[] = [
        // Pekan 1: hanya 1 item -> lengang
        makeItem({ id: "q1", target_date: "2027-02-01", unit_name: "Divisi Acara" }),
        // Pekan 2: 2 item tapi divisi tunggal -> lengang
        makeItem({ id: "q2", target_date: "2027-02-09", unit_name: "Divisi Sponsor" }),
        makeItem({ id: "q3", target_date: "2027-02-11", unit_name: "Divisi Sponsor" }),
        // Tanggal tidak valid -> diabaikan tanpa error
        makeItem({ id: "bad1", target_date: "bukan-tanggal", unit_name: "Divisi A" }),
        makeItem({ id: "bad2", target_date: "2027-99-99", unit_name: "Divisi B" }),
      ];

      const buckets = detectTimelineCollisions(items);
      expect(buckets).toEqual([]);
    });

    it("mengurutkan pekan bentrok secara kronologis berdasarkan weekStart", () => {
      const items: TimelineMilestoneItem[] = [
        makeItem({ id: "later-1", target_date: "2027-03-10", unit_name: "Divisi Kreatif" }),
        makeItem({ id: "later-2", target_date: "2027-03-12", unit_name: "Divisi Humas" }),
        makeItem({ id: "earlier-1", target_date: "2027-01-05", unit_name: "Divisi Acara" }),
        makeItem({ id: "earlier-2", target_date: "2027-01-08", unit_name: "Divisi Perkap" }),
      ];

      const buckets = detectTimelineCollisions(items);
      expect(buckets.map((b) => b.weekStart)).toEqual(["2027-01-04", "2027-03-08"]);
    });
  });

  describe("kelengkapan label beban kerja dan kategori timeline", () => {
    it("menyediakan label bahasa Indonesia yang terisi untuk semua level beban dan jenis milestone", () => {
      const levels: WorkloadLevel[] = ["RINGAN", "SEDANG", "PADAT", "OVERLOAD"];
      expect(Object.keys(workloadLevelLabels).sort()).toEqual([...levels].sort());
      for (const level of levels) {
        expect(workloadLevelLabels[level].trim().length).toBeGreaterThan(0);
      }

      const kinds: TimelineMilestoneKind[] = ["EVENT", "PERMIT", "SPONSOR", "REQUEST"];
      expect(Object.keys(milestoneKindLabels).sort()).toEqual([...kinds].sort());
      for (const kind of kinds) {
        expect(milestoneKindLabels[kind].trim().length).toBeGreaterThan(0);
      }
    });
  });
});
