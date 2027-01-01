import { describe, expect, it } from "vitest";
import {
  applyDelayToRundown,
  computeCascadeDelayWarnings,
  getJakartaCountdown,
  minutesToTime,
  shiftTimeString,
  timeToMinutes,
} from "./rundown-utils";

describe("rundown-utils", () => {
  it("mengonversi format jam HH:MM dan HH.MM ke menit dengan validasi rentang", () => {
    expect(timeToMinutes("08:30")).toBe(510);
    expect(timeToMinutes("14.15")).toBe(855);
    expect(timeToMinutes("2027-01-10T09:45")).toBe(585);
    expect(timeToMinutes("25:00")).toBeNull();
    expect(timeToMinutes("bukan jam")).toBeNull();
  });

  it("menggeser waktu rundown secara normalisasi 24 jam tanpa mengubah input asli", () => {
    expect(minutesToTime(1455)).toBe("00:15");
    expect(minutesToTime(-15)).toBe("23:45");
    expect(shiftTimeString("2027-01-10T08:30", 30)).toBe("2027-01-10T09:00");
    expect(shiftTimeString("08:30", -15)).toBe("08:15");
    expect(shiftTimeString("2027-01-10T08:30", 0)).toBe("2027-01-10T08:30");

    const source = [
      { id: "1", start: "2027-01-10T08:00", end: "2027-01-10T08:45", title: "Registrasi" },
      { id: "2", start: "2027-01-10T09:00", end: null, title: "Pembukaan" },
    ];
    const shifted = applyDelayToRundown(source, 15);
    expect(shifted[0]).toMatchObject({ start: "2027-01-10T08:15", end: "2027-01-10T09:00" });
    expect(shifted[1]).toMatchObject({ start: "2027-01-10T09:15", end: null });
    expect(source[0].start).toBe("2027-01-10T08:00");
  });

  it("menghitung countdown H-X berbasis zona waktu Asia/Jakarta", () => {
    const reference = new Date("2027-01-01T05:00:00+07:00");
    expect(getJakartaCountdown("2027-01-10", reference)).toEqual({ daysLeft: 9, label: "H-9" });
    expect(getJakartaCountdown("2027-01-01", reference)).toEqual({ daysLeft: 0, label: "HARI-H" });
    expect(getJakartaCountdown("2026-12-29", reference)).toEqual({ daysLeft: -3, label: "H+3" });
  });

  it("mendeteksi Cascade Delay Warning saat pergeseran waktu memotong batas turnaround rotasi paralel", () => {
    const rotationSlots = [
      {
        id: "r1",
        start: "2027-01-10T09:00",
        end: "2027-01-10T09:30",
        title: "Pos Lab Robotika",
        location: "Tower 2",
        rotation_group: "Kloter A · FTEIC",
        max_turnaround_minutes: 30,
      },
      {
        id: "r2",
        start: "2027-01-10T09:35",
        end: "2027-01-10T10:05",
        title: "Pos Lab Robotika",
        location: "Tower 2",
        rotation_group: "Kloter B · FTIRS",
        max_turnaround_minutes: 30,
      },
    ];

    expect(computeCascadeDelayWarnings(rotationSlots, 0)).toEqual([]);
    expect(computeCascadeDelayWarnings(rotationSlots, -15)).toEqual([]);

    const warn10 = computeCascadeDelayWarnings(rotationSlots, 10);
    expect(warn10).toHaveLength(2);
    expect(warn10[0]).toMatchObject({
      slotId: "r1",
      rotationGroup: "Kloter A · FTEIC",
      affectedNextGroup: "Kloter B · FTIRS",
      severity: "WARN",
    });

    const crit20 = computeCascadeDelayWarnings(rotationSlots, 20);
    expect(crit20[0].severity).toBe("CRITICAL");
    expect(crit20[0].message).toContain("Kloter B · FTIRS");
  });
});
