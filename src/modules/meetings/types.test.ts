import { describe, expect, it } from "vitest";
import {
  availabilityDays,
  availabilityHours,
  computeBestMeetingSlots,
  formatHourRange,
  normalizeCheckinCode,
} from "./types";

describe("meetings & Kesibukan Bolo domain helpers (Migrasi 33)", () => {
  it("menormalisasi kode presensi 6 karakter dan rentang jam WIB", () => {
    expect(normalizeCheckinCode("ab-12 c999")).toBe("AB12C9");
    expect(formatHourRange(7)).toBe("07:00–08:00 WIB");
    expect(formatHourRange(19)).toBe("19:00–20:00 WIB");
    expect(availabilityDays).toHaveLength(7);
    expect(availabilityHours[0]).toBe(7);
    expect(availabilityHours[availabilityHours.length - 1]).toBe(22);
  });

  it("mendeteksi slot kosong terbaik (prioritas FREE_TIME terbanyak lalu bentrok paling sedikit)", () => {
    const heatmap = [
      // Rabu 19:00: 5 free, 1 non-akademik -> urutan #2
      { day_of_week: 3, hour_slot: 19, free_count: 5, akademik_count: 0, non_akademik_count: 1, total_filled: 6 },
      // Jumat 20:00: 5 free, 0 bentrok -> urutan #1
      { day_of_week: 5, hour_slot: 20, free_count: 5, akademik_count: 0, non_akademik_count: 0, total_filled: 5 },
      // Senin 10:00: 2 free, 4 akademik -> urutan #4
      { day_of_week: 1, hour_slot: 10, free_count: 2, akademik_count: 4, non_akademik_count: 0, total_filled: 6 },
      // Kamis 19:00: 5 free, 1 akademik (harus di bawah 1 non-akademik) -> urutan #3
      { day_of_week: 4, hour_slot: 19, free_count: 5, akademik_count: 1, non_akademik_count: 0, total_filled: 6 },
      // Selasa 08:00: 0 free -> diabaikan
      { day_of_week: 2, hour_slot: 8, free_count: 0, akademik_count: 5, non_akademik_count: 1, total_filled: 6 },
    ];

    const top = computeBestMeetingSlots(heatmap, 6, 3);
    expect(top).toHaveLength(3);
    expect(top[0]).toMatchObject({
      day_of_week: 5,
      day_label: "Jumat",
      time_range: "20:00–21:00 WIB",
      free_count: 5,
      conflict_count: 0,
      free_ratio_pct: 83,
    });
    expect(top[1]).toMatchObject({
      day_of_week: 3,
      day_label: "Rabu",
      free_count: 5,
      conflict_count: 1,
    });
    expect(top[2]).toMatchObject({
      day_of_week: 4,
      day_label: "Kamis",
      free_count: 5,
      akademik_count: 1,
    });
  });

  it("mengembalikan array kosong jika belum ada slot FREE_TIME", () => {
    expect(
      computeBestMeetingSlots(
        [{ day_of_week: 1, hour_slot: 9, free_count: 0, akademik_count: 3, non_akademik_count: 0, total_filled: 3 }],
        3,
      ),
    ).toEqual([]);
  });
});
