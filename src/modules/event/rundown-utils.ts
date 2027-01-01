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
  rotation_group?: string | null;
  max_turnaround_minutes?: number | null;
}

export interface CascadeDelayWarning {
  slotId: string;
  title: string;
  rotationGroup: string;
  maxTurnaroundMinutes: number;
  delayMinutes: number;
  overflowMinutes: number;
  affectedNextSlotId: string | null;
  affectedNextTitle: string | null;
  affectedNextGroup: string | null;
  severity: "WARN" | "CRITICAL";
  message: string;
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

/**
 * Menghitung peringatan Cascade Delay untuk slot rotasi paralel (mis. Safari Faculty):
 * ketika keterlambatan (delayMinutes > 0) memotong batas turnaround antar-pos/kloter,
 * sistem memberi peringatan spesifik slot/kloter berikutnya yang terdampak.
 */
export function computeCascadeDelayWarnings(
  items: ReadonlyArray<RundownRow>,
  delayMinutes: number,
): CascadeDelayWarning[] {
  if (!Number.isFinite(delayMinutes) || delayMinutes <= 0) return [];

  const rotationSlots = items
    .map((item) => ({
      item,
      startMin: timeToMinutes(item.start),
      endMin: item.end ? timeToMinutes(item.end) : null,
      group: item.rotation_group?.trim() ?? "",
    }))
    .filter((entry) => entry.group.length > 0 && entry.startMin !== null)
    .sort((a, b) => (a.startMin ?? 0) - (b.startMin ?? 0));

  const warnings: CascadeDelayWarning[] = [];

  for (let i = 0; i < rotationSlots.length; i += 1) {
    const current = rotationSlots[i];
    const maxTurnaround = current.item.max_turnaround_minutes;
    if (typeof maxTurnaround !== "number" || !Number.isFinite(maxTurnaround) || maxTurnaround <= 0) {
      continue;
    }

    // Cari slot rotasi berikutnya (prioritas kelompok rotasi berbeda di pos yang sama atau slot kronologis selanjutnya)
    const nextEntry =
      rotationSlots.slice(i + 1).find(
        (candidate) =>
          candidate.group !== current.group &&
          (!current.item.location || !candidate.item.location || candidate.item.location === current.item.location),
      ) ??
      rotationSlots[i + 1] ??
      null;

    const plannedDuration =
      current.endMin !== null && current.startMin !== null && current.endMin > current.startMin
        ? current.endMin - current.startMin
        : maxTurnaround;
    const effectiveTurnaround = plannedDuration + delayMinutes;
    const overflowMinutes = Math.max(0, effectiveTurnaround - maxTurnaround);
    const gapToNext =
      nextEntry && current.endMin !== null && nextEntry.startMin !== null
        ? Math.max(0, nextEntry.startMin - current.endMin)
        : 0;
    const cutsIntoNextMinutes = Math.max(0, delayMinutes - gapToNext);

    if (overflowMinutes <= 0 && cutsIntoNextMinutes <= 0) {
      continue;
    }

    const severity: "WARN" | "CRITICAL" =
      cutsIntoNextMinutes >= 15 || overflowMinutes >= 15 || delayMinutes >= maxTurnaround
        ? "CRITICAL"
        : "WARN";

    const nextHint = nextEntry
      ? `berimbas +${Math.max(cutsIntoNextMinutes, delayMinutes)} mnt ke ${nextEntry.group} (${nextEntry.item.title})`
      : `melebihi batas turnaround ${maxTurnaround} mnt sebesar +${Math.max(overflowMinutes, delayMinutes)} mnt`;

    warnings.push({
      slotId: current.item.id,
      title: current.item.title,
      rotationGroup: current.group,
      maxTurnaroundMinutes: maxTurnaround,
      delayMinutes,
      overflowMinutes: Math.max(overflowMinutes, cutsIntoNextMinutes),
      affectedNextSlotId: nextEntry?.item.id ?? null,
      affectedNextTitle: nextEntry?.item.title ?? null,
      affectedNextGroup: nextEntry?.group ?? null,
      severity,
      message: `${current.group} (${current.item.title}) mundur +${delayMinutes} mnt (batas ${maxTurnaround} mnt) — ${nextHint}.`,
    });
  }

  return warnings;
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
