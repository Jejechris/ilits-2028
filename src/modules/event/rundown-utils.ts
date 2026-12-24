/**
 * Helper waktu & simulasi rundown WIB (setara mekanisme sheetsService.js di Central Event).
 */

export interface RundownRow {
  id: string;
  start: string; // HH:MM atau YYYY-MM-DDTHH:MM
  end?: string | null;
  title: string;
  location?: string | null;
  pic?: string | null;
}

export function timeToMinutes(timeStr: string): number | null {
  const match = timeStr.match(/(\d{1,2})[:.](\d{2})/);
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (!Number.isFinite(h) || !Number.isFinite(m) || h < 0 || h > 23 || m < 0 || m > 59) return null;
  return h * 60 + m;
}

export function minutesToTime(totalMinutes: number): string {
  const normalized = ((totalMinutes % 1440) + 1440) % 1440;
  const h = Math.floor(normalized / 60);
  const m = normalized % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

export function shiftTimeString(raw: string, delayMinutes: number): string {
  if (!delayMinutes) return raw;
  const mins = timeToMinutes(raw);
  if (mins === null) return raw;
  const shifted = minutesToTime(mins + delayMinutes);
  return raw.includes("T") ? raw.replace(/\d{2}:\d{2}$/, shifted) : shifted;
}

export function applyDelayToRundown(items: RundownRow[], delayMinutes: number): RundownRow[] {
  if (!delayMinutes) return items;
  return items.map((item) => ({
    ...item,
    start: shiftTimeString(item.start, delayMinutes),
    end: item.end ? shiftTimeString(item.end, delayMinutes) : item.end,
  }));
}

export function getJakartaCountdown(targetIsoDate: string, now: Date = new Date()): {
  daysLeft: number;
  label: string;
} {
  const jakartaNow = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
  const todayMs = Date.parse(`${jakartaNow}T00:00:00Z`);
  const targetMs = Date.parse(`${targetIsoDate.slice(0, 10)}T00:00:00Z`);
  const daysLeft = Math.round((targetMs - todayMs) / 86_400_000);
  if (!Number.isFinite(daysLeft)) return { daysLeft: 0, label: "—" };
  if (daysLeft === 0) return { daysLeft: 0, label: "HARI-H" };
  if (daysLeft > 0) return { daysLeft, label: `H-${daysLeft}` };
  return { daysLeft, label: `H+${Math.abs(daysLeft)}` };
}
