"use client";

import { useDeferredValue, useEffect, useMemo, useState, type FormEvent } from "react";
import { RouteLink } from "@/components/route-link";
import { SlideOverDrawer } from "@/components/ui/slide-over-drawer";
import { TabStrip, type TabStripOption } from "@/components/ui/tab-strip";
import { orgUnitShortLabels, positionLabels, type OrgUnitType } from "@/modules/access/policy";
import { renderQrSvgData } from "@/modules/meetings/qr";
import {
  formatMeetingTimeWib,
  normalizeCheckinCode,
  type MeetingActionItem,
  type MeetingAvailabilityMatrixResponse,
  type MeetingItem,
  type MeetingsListResponse,
} from "@/modules/meetings/types";
import { AvailabilityMatrixPanel } from "./availability-matrix-panel";

interface MeetingsClientProps {
  initialData: MeetingsListResponse;
  initialAvailability: MeetingAvailabilityMatrixResponse;
  initialCheckinCode: string;
  currentUserId: string;
}

type MeetingsMainTab = "schedule" | "minutes" | "bolo";
type MeetingFilter = "all" | "open" | "attended";
type DrawerMode = "attendance" | "minutes";

interface MeetingDraft {
  minutesMd: string;
  actionItems: MeetingActionItem[];
  dirty: boolean;
}

const DEFAULT_PUBLIC_ORIGIN = "https://ilits-2028.vercel.app";

function getCurrentWibDatetimeLocal(): string {
  try {
    const parts = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Jakarta",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).formatToParts(new Date());
    const lookup = (type: string) => parts.find((p) => p.type === type)?.value ?? "00";
    const hour = lookup("hour") === "24" ? "00" : lookup("hour");
    return `${lookup("year")}-${lookup("month")}-${lookup("day")}T${hour}:${lookup("minute")}`;
  } catch {
    return "";
  }
}

function formatCheckinTimeWib(iso: string): string {
  try {
    return (
      new Intl.DateTimeFormat("id-ID", {
        day: "numeric",
        month: "short",
        hour: "2-digit",
        minute: "2-digit",
        timeZone: "Asia/Jakarta",
      }).format(new Date(iso)) + " WIB"
    );
  } catch {
    return iso;
  }
}

function formatDueDateId(isoDate: string): string {
  try {
    return new Intl.DateTimeFormat("id-ID", {
      day: "numeric",
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    }).format(new Date(`${isoDate}T00:00:00Z`));
  } catch {
    return isoDate;
  }
}

function formatUnitTag(unitType: OrgUnitType | null): string {
  if (!unitType) return "Unit";
  return orgUnitShortLabels[unitType];
}

function parseSafeExternalUrl(raw: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!/^https?:\/\//i.test(trimmed)) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === "https:" || parsed.protocol === "http:") {
      return parsed.toString();
    }
    return null;
  } catch {
    return null;
  }
}

function createActionItemId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `act-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function buildActionRequestHref(meeting: MeetingItem, item: MeetingActionItem): string {
  const title = item.text.slice(0, 120);
  const desc = `Tindak lanjut rapat: ${meeting.title} — ${item.text}`;
  return `/workspace/requests?from=${meeting.workspace_id}&title=${encodeURIComponent(title)}&desc=${encodeURIComponent(desc)}`;
}

async function copyTextToClipboard(text: string): Promise<boolean> {
  try {
    if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    // Fallback textarea below
  }
  try {
    const area = document.createElement("textarea");
    area.value = text;
    area.setAttribute("readonly", "");
    area.style.position = "fixed";
    area.style.opacity = "0";
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand("copy");
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

export function MeetingsClient({
  initialData,
  initialAvailability,
  initialCheckinCode,
  currentUserId,
}: MeetingsClientProps) {
  const [data, setData] = useState<MeetingsListResponse>(initialData);
  const [origin, setOrigin] = useState<string>(DEFAULT_PUBLIC_ORIGIN);
  const [mainTab, setMainTab] = useState<MeetingsMainTab>("schedule");
  const [filter, setFilter] = useState<MeetingFilter>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const deferredSearchQuery = useDeferredValue(searchQuery);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(null);

  // Drawer Detail Rapat (Daftar Hadir atau Notulensi)
  const [drawerMeetingId, setDrawerMeetingId] = useState<string | null>(null);
  const [drawerMode, setDrawerMode] = useState<DrawerMode>("attendance");

  // Bar Check-in cepat 6 digit
  const [checkinCode, setCheckinCode] = useState<string>(initialCheckinCode);
  const [checkinNote, setCheckinNote] = useState<string>("");
  const [checkinPending, setCheckinPending] = useState(false);
  const [checkinStatus, setCheckinStatus] = useState<{
    kind: "success" | "error";
    text: string;
  } | null>(null);

  // SlideOverDrawer Buat Rapat Baru
  const [createOpen, setCreateOpen] = useState(false);
  const [createWorkspaceId, setCreateWorkspaceId] = useState<string>(
    initialData.manageable_workspaces[0]?.id ?? "",
  );
  const [createTitle, setCreateTitle] = useState("");
  const [createLocation, setCreateLocation] = useState("");
  const [createStartsAt, setCreateStartsAt] = useState("");
  const [createAgenda, setCreateAgenda] = useState("");
  const [createPending, setCreatePending] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);
  const [createSuccess, setCreateSuccess] = useState<string | null>(null);

  // Modal Proyektor QR
  const [projectorMeetingId, setProjectorMeetingId] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [togglingCheckinId, setTogglingCheckinId] = useState<string | null>(null);

  // Draft notulensi & tindak lanjut per rapat
  const [draftsById, setDraftsById] = useState<Record<string, MeetingDraft>>({});
  const [newActionText, setNewActionText] = useState("");
  const [newActionOwner, setNewActionOwner] = useState("");
  const [newActionDueDate, setNewActionDueDate] = useState("");
  const [savingMinutesId, setSavingMinutesId] = useState<string | null>(null);
  const [detailNotice, setDetailNotice] = useState<{
    meetingId: string;
    kind: "success" | "error";
    text: string;
  } | null>(null);

  useEffect(() => {
    if (typeof window !== "undefined" && window.location.origin) {
      setOrigin(window.location.origin);
    }
  }, []);

  useEffect(() => {
    if (!projectorMeetingId) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setProjectorMeetingId(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [projectorMeetingId]);

  const counts = useMemo(() => {
    let open = 0;
    let attended = 0;
    let withMinutes = 0;
    for (const meeting of data.meetings) {
      if (meeting.checkin_open) open++;
      if (meeting.checked_in_by_me) attended++;
      if (meeting.minutes_md.trim() || (meeting.action_items ?? []).length > 0) withMinutes++;
    }
    return { total: data.meetings.length, open, attended, withMinutes };
  }, [data.meetings]);

  const meetingsById = useMemo(
    () => new Map(data.meetings.map((m) => [m.id, m])),
    [data.meetings],
  );

  const filteredMeetings = useMemo(() => {
    const q = deferredSearchQuery.trim().toLowerCase();
    return data.meetings.filter((meeting) => {
      if (mainTab === "schedule") {
        if (filter === "open" && !meeting.checkin_open) return false;
        if (filter === "attended" && !meeting.checked_in_by_me) return false;
      }
      if (!q) return true;
      return (
        meeting.title.toLowerCase().includes(q) ||
        meeting.workspace_name.toLowerCase().includes(q) ||
        (meeting.location ?? "").toLowerCase().includes(q) ||
        (meeting.agenda ?? "").toLowerCase().includes(q) ||
        meeting.minutes_md.toLowerCase().includes(q)
      );
    });
  }, [data.meetings, mainTab, filter, deferredSearchQuery]);

  const drawerMeeting = useMemo(
    () => (drawerMeetingId ? meetingsById.get(drawerMeetingId) ?? null : null),
    [meetingsById, drawerMeetingId],
  );

  const projectorMeeting = useMemo(() => {
    if (!projectorMeetingId) return null;
    const found = meetingsById.get(projectorMeetingId);
    if (!found || !found.can_manage || !found.checkin_code) return null;
    return found;
  }, [meetingsById, projectorMeetingId]);

  const activeDraft: MeetingDraft | null = useMemo(() => {
    if (!drawerMeeting) return null;
    const existing = draftsById[drawerMeeting.id];
    if (existing) return existing;
    return {
      minutesMd: drawerMeeting.minutes_md ?? "",
      actionItems: Array.isArray(drawerMeeting.action_items) ? drawerMeeting.action_items : [],
      dirty: false,
    };
  }, [draftsById, drawerMeeting]);

  const drawerCheckinUrl = useMemo(() => {
    if (!drawerMeeting?.checkin_code) return null;
    return `${origin}/workspace/meetings?checkin=${drawerMeeting.checkin_code}`;
  }, [origin, drawerMeeting]);

  const drawerQrData = useMemo(() => {
    if (!drawerCheckinUrl) return null;
    return renderQrSvgData(drawerCheckinUrl);
  }, [drawerCheckinUrl]);

  const projectorCheckinUrl = useMemo(() => {
    if (!projectorMeeting?.checkin_code) return null;
    return `${origin}/workspace/meetings?checkin=${projectorMeeting.checkin_code}`;
  }, [origin, projectorMeeting]);

  const projectorQrData = useMemo(() => {
    if (!projectorCheckinUrl) return null;
    return renderQrSvgData(projectorCheckinUrl);
  }, [projectorCheckinUrl]);

  const mainTabs: TabStripOption<MeetingsMainTab>[] = useMemo(
    () => [
      { id: "schedule", label: "Jadwal & Presensi QR", badge: counts.open > 0 ? counts.open : counts.total, urgent: counts.open > 0 },
      { id: "minutes", label: "Notulensi & Tindak Lanjut", badge: counts.withMinutes },
      { id: "bolo", label: "Kesibukan Bolo", badge: initialAvailability.respondent_count > 0 ? initialAvailability.respondent_count : undefined },
    ],
    [counts, initialAvailability.respondent_count],
  );

  async function refreshMeetings() {
    setIsRefreshing(true);
    setRefreshError(null);
    try {
      const response = await fetch("/api/meetings", { method: "GET", cache: "no-store" });
      const payload = (await response.json().catch(() => null)) as
        | (MeetingsListResponse & { error?: string })
        | null;
      if (!response.ok || !payload || !Array.isArray(payload.meetings)) {
        setRefreshError(payload?.error || "Daftar rapat belum dapat diperbarui.");
        return;
      }
      setData({
        manageable_workspaces: payload.manageable_workspaces ?? [],
        meetings: payload.meetings,
      });
      if (!createWorkspaceId && payload.manageable_workspaces?.[0]) {
        setCreateWorkspaceId(payload.manageable_workspaces[0].id);
      }
    } catch {
      setRefreshError("Koneksi terputus saat memuat ulang daftar rapat.");
    } finally {
      setIsRefreshing(false);
    }
  }

  async function handleCheckinSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const normalized = normalizeCheckinCode(checkinCode);
    if (normalized.length !== 6) {
      setCheckinStatus({
        kind: "error",
        text: "Masukkan kode presensi rapat tepat 6 karakter alfanumerik.",
      });
      return;
    }

    setCheckinPending(true);
    setCheckinStatus(null);
    try {
      const response = await fetch("/api/meetings/checkin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          code: normalized,
          note: checkinNote.trim() || undefined,
        }),
      });
      const payload = (await response.json().catch(() => null)) as {
        meeting_id?: string;
        title?: string;
        checked_in_at?: string;
        error?: string;
      } | null;

      if (!response.ok || !payload?.meeting_id) {
        setCheckinStatus({
          kind: "error",
          text: payload?.error || "Presensi gagal dicatat. Periksa kembali kode rapat.",
        });
        return;
      }

      const whenLabel = payload.checked_in_at
        ? formatCheckinTimeWib(payload.checked_in_at)
        : "baru saja";
      setCheckinStatus({
        kind: "success",
        text: `Kehadiran tercatat pada "${payload.title ?? "Rapat"}" (${whenLabel}).`,
      });
      setCheckinCode("");
      setCheckinNote("");
      await refreshMeetings();
    } catch {
      setCheckinStatus({
        kind: "error",
        text: "Gagal menghubungi server saat mencatat kehadiran.",
      });
    } finally {
      setCheckinPending(false);
    }
  }

  function openCreateDrawer() {
    setCreateError(null);
    setCreateSuccess(null);
    if (!createStartsAt) setCreateStartsAt(getCurrentWibDatetimeLocal());
    if (!createWorkspaceId && data.manageable_workspaces[0]) {
      setCreateWorkspaceId(data.manageable_workspaces[0].id);
    }
    setCreateOpen(true);
  }

  async function handleCreateSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const title = createTitle.trim();
    if (!createWorkspaceId) {
      setCreateError("Pilih unit penyelenggara rapat.");
      return;
    }
    if (title.length < 3 || title.length > 140) {
      setCreateError("Judul rapat harus antara 3 dan 140 karakter.");
      return;
    }

    setCreatePending(true);
    setCreateError(null);
    setCreateSuccess(null);

    try {
      const response = await fetch("/api/meetings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          workspaceId: createWorkspaceId,
          title,
          location: createLocation.trim() || undefined,
          startsAt: createStartsAt.trim() || undefined,
          agenda: createAgenda.trim() || undefined,
        }),
      });
      const payload = (await response.json().catch(() => null)) as {
        id?: string;
        checkin_code?: string;
        error?: string;
      } | null;

      if (!response.ok || !payload?.id || !payload?.checkin_code) {
        setCreateError(payload?.error || "Sesi rapat baru belum dapat dibuat.");
        return;
      }

      setCreateSuccess(
        `Sesi rapat "${title}" dibuat dengan kode presensi ${payload.checkin_code}. Layar QR siap diproyeksikan.`,
      );
      setCreateTitle("");
      setCreateLocation("");
      setCreateAgenda("");
      setCreateStartsAt(getCurrentWibDatetimeLocal());
      setCreateOpen(false);
      setMainTab("schedule");
      await refreshMeetings();
      setProjectorMeetingId(payload.id);
    } catch {
      setCreateError("Gagal menghubungi server saat membuat sesi rapat.");
    } finally {
      setCreatePending(false);
    }
  }

  async function handleCopyLink(url: string, key: string) {
    const ok = await copyTextToClipboard(url);
    if (ok) {
      setCopiedKey(key);
      window.setTimeout(() => {
        setCopiedKey((current) => (current === key ? null : current));
      }, 2400);
    }
  }

  async function handleToggleCheckinOpen(meeting: MeetingItem) {
    setTogglingCheckinId(meeting.id);
    setDetailNotice(null);
    const nextOpen = !meeting.checkin_open;
    try {
      const response = await fetch(`/api/meetings/${meeting.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ checkinOpen: nextOpen }),
      });
      const payload = (await response.json().catch(() => null)) as { id?: string; error?: string } | null;

      if (!response.ok || !payload?.id) {
        setDetailNotice({
          meetingId: meeting.id,
          kind: "error",
          text: payload?.error || "Status presensi gagal diperbarui.",
        });
        return;
      }

      setData((prev) => ({
        ...prev,
        meetings: prev.meetings.map((item) =>
          item.id === meeting.id ? { ...item, checkin_open: nextOpen } : item,
        ),
      }));
      setDetailNotice({
        meetingId: meeting.id,
        kind: "success",
        text: nextOpen
          ? "Sesi presensi dibuka kembali."
          : "Sesi presensi ditutup. Kode tidak lagi menerima check-in baru.",
      });
    } catch {
      setDetailNotice({
        meetingId: meeting.id,
        kind: "error",
        text: "Gagal menghubungi server saat mengubah status presensi.",
      });
    } finally {
      setTogglingCheckinId(null);
    }
  }

  function updateDraft(meeting: MeetingItem, updater: (current: MeetingDraft) => MeetingDraft) {
    setDraftsById((prev) => {
      const base: MeetingDraft = prev[meeting.id] ?? {
        minutesMd: meeting.minutes_md ?? "",
        actionItems: Array.isArray(meeting.action_items) ? meeting.action_items : [],
        dirty: false,
      };
      return { ...prev, [meeting.id]: updater(base) };
    });
  }

  function handleAddActionItem(meeting: MeetingItem) {
    const text = newActionText.trim();
    if (!text) return;
    if ((activeDraft?.actionItems.length ?? 0) >= 40) {
      setDetailNotice({
        meetingId: meeting.id,
        kind: "error",
        text: "Maksimal 40 item tindak lanjut per rapat.",
      });
      return;
    }

    const nextItem: MeetingActionItem = {
      id: createActionItemId(),
      text: text.slice(0, 300),
      owner: newActionOwner.trim().slice(0, 100),
      done: false,
      ...(newActionDueDate.trim() ? { due_date: newActionDueDate.trim() } : {}),
    };

    updateDraft(meeting, (current) => ({
      ...current,
      actionItems: [...current.actionItems, nextItem],
      dirty: true,
    }));
    setNewActionText("");
    setNewActionOwner("");
    setNewActionDueDate("");
    setDetailNotice(null);
  }

  function handleToggleActionDone(meeting: MeetingItem, itemId: string) {
    updateDraft(meeting, (current) => ({
      ...current,
      actionItems: current.actionItems.map((item) =>
        item.id === itemId ? { ...item, done: !item.done } : item,
      ),
      dirty: true,
    }));
  }

  function handleDeleteActionItem(meeting: MeetingItem, itemId: string) {
    updateDraft(meeting, (current) => ({
      ...current,
      actionItems: current.actionItems.filter((item) => item.id !== itemId),
      dirty: true,
    }));
  }

  async function handleSaveMinutes(meeting: MeetingItem) {
    const draft = draftsById[meeting.id] ?? {
      minutesMd: meeting.minutes_md ?? "",
      actionItems: Array.isArray(meeting.action_items) ? meeting.action_items : [],
      dirty: false,
    };

    if (draft.minutesMd.length > 8000) {
      setDetailNotice({
        meetingId: meeting.id,
        kind: "error",
        text: "Notulensi rapat maksimal 8000 karakter.",
      });
      return;
    }

    setSavingMinutesId(meeting.id);
    setDetailNotice(null);
    try {
      const response = await fetch(`/api/meetings/${meeting.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          minutesMd: draft.minutesMd,
          actionItems: draft.actionItems,
        }),
      });
      const payload = (await response.json().catch(() => null)) as { id?: string; error?: string } | null;

      if (!response.ok || !payload?.id) {
        setDetailNotice({
          meetingId: meeting.id,
          kind: "error",
          text: payload?.error || "Notulensi dan tindak lanjut gagal disimpan.",
        });
        return;
      }

      setData((prev) => ({
        ...prev,
        meetings: prev.meetings.map((item) =>
          item.id === meeting.id
            ? {
                ...item,
                minutes_md: draft.minutesMd,
                action_items: draft.actionItems,
                updated_at: new Date().toISOString(),
              }
            : item,
        ),
      }));
      setDraftsById((prev) => ({
        ...prev,
        [meeting.id]: {
          minutesMd: draft.minutesMd,
          actionItems: draft.actionItems,
          dirty: false,
        },
      }));
      setDetailNotice({
        meetingId: meeting.id,
        kind: "success",
        text: "Notulensi dan daftar tindak lanjut berhasil disimpan.",
      });
    } catch {
      setDetailNotice({
        meetingId: meeting.id,
        kind: "error",
        text: "Gagal menghubungi server saat menyimpan notulensi.",
      });
    } finally {
      setSavingMinutesId(null);
    }
  }

  const canCreateMeetings = data.manageable_workspaces.length > 0;
  const drawerExternalLocation = parseSafeExternalUrl(drawerMeeting?.location ?? null);
  const activeDetailNotice =
    detailNotice && drawerMeeting && detailNotice.meetingId === drawerMeeting.id
      ? detailNotice
      : null;

  return (
    <div className="meetings-layout">
      {/* Bar Check-In Cepat 1-Baris Paling Atas */}
      <section className="meetings-quick-checkin-bar" aria-label="Check-in cepat kode presensi 6 digit">
        <form className="meetings-quick-checkin-form" onSubmit={handleCheckinSubmit} noValidate>
          <div className="meetings-quick-checkin-copy">
            <span className="meetings-kicker">Check-In Cepat</span>
            <label htmlFor="meeting-checkin-code" className="meetings-quick-checkin-title">
              Masukkan Kode 6 Digit
            </label>
          </div>

          <div className="meetings-quick-checkin-inputs">
            <input
              id="meeting-checkin-code"
              name="code"
              type="text"
              inputMode="text"
              autoCapitalize="characters"
              autoComplete="off"
              spellCheck={false}
              maxLength={6}
              placeholder="AB34CD"
              value={checkinCode}
              onChange={(e) => {
                setCheckinCode(normalizeCheckinCode(e.target.value));
                if (checkinStatus?.kind === "error") setCheckinStatus(null);
              }}
              className="meetings-code-input meetings-code-input-compact"
              aria-label="Kode presensi rapat 6 digit"
            />
            <input
              id="meeting-checkin-note"
              name="note"
              type="text"
              maxLength={200}
              placeholder="Catatan hadir (opsional, mis. SCC / Meet)"
              value={checkinNote}
              onChange={(e) => setCheckinNote(e.target.value)}
              className="meetings-quick-note-input"
              aria-label="Catatan kehadiran singkat"
            />
            <button
              type="submit"
              className="primary meetings-quick-submit"
              disabled={checkinPending || checkinCode.length !== 6}
            >
              {checkinPending ? "Mencatat..." : "Check-in"}
            </button>
          </div>
        </form>

        {initialCheckinCode && checkinCode === initialCheckinCode && !checkinStatus && (
          <p className="notice notice-info" role="status">
            Kode <strong>{initialCheckinCode}</strong> terisi otomatis dari tautan QR. Klik <strong>Check-in</strong> untuk mencatat kehadiran.
          </p>
        )}

        {checkinStatus && (
          <p
            role={checkinStatus.kind === "error" ? "alert" : "status"}
            className={`notice ${checkinStatus.kind === "error" ? "notice-error" : "notice-success"}`}
          >
            {checkinStatus.text}
          </p>
        )}
      </section>

      {/* Bar 3 Tab Terstruktur + Primary CTA Buat Rapat */}
      <section className="meetings-nav-bar" aria-label="Navigasi modul rapat">
        <TabStrip
          ariaLabel="Tab modul rapat QR, notulensi, dan kesibukan bolo"
          tabs={mainTabs}
          activeId={mainTab}
          onChange={setMainTab}
        />

        <div className="meetings-nav-actions">
          {mainTab !== "bolo" && (
            <button
              type="button"
              className="secondary"
              onClick={() => void refreshMeetings()}
              disabled={isRefreshing}
            >
              {isRefreshing ? "Memuat..." : "Muat Ulang"}
            </button>
          )}
          {canCreateMeetings && (
            <button type="button" className="primary" onClick={openCreateDrawer}>
              + Buat Rapat Baru
            </button>
          )}
        </div>
      </section>

      {createSuccess && <p role="status" className="notice notice-success">{createSuccess}</p>}
      {refreshError && <p role="alert" className="notice notice-error">{refreshError}</p>}

      {/* ====================================================================
          TAB 1: JADWAL & PRESENSI QR (DEFAULT)
         ==================================================================== */}
      {mainTab === "schedule" && (
        <div className="meetings-tab-pane">
          <div className="meetings-sub-toolbar">
            <div className="meetings-filter-pills" role="group" aria-label="Filter status presensi rapat">
              {(
                [
                  { id: "all", label: `Semua (${counts.total})` },
                  { id: "open", label: `Presensi Dibuka (${counts.open})` },
                  { id: "attended", label: `Saya Hadir (${counts.attended})` },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  className={filter === opt.id ? "meetings-pill-btn meetings-pill-active" : "meetings-pill-btn"}
                  aria-pressed={filter === opt.id}
                  onClick={() => setFilter(opt.id)}
                >
                  {opt.label}
                </button>
              ))}
            </div>

            <div className="meetings-search-wrap">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <circle cx="11" cy="11" r="8" />
                <path d="m21 21-4.3-4.3" />
              </svg>
              <input
                type="search"
                aria-label="Cari judul rapat, unit, atau lokasi"
                placeholder="Cari judul rapat, unit, atau lokasi..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>
          </div>

          {filteredMeetings.length === 0 ? (
            <section className="meetings-empty-card" aria-label="Belum ada sesi rapat">
              <h3>
                {data.meetings.length === 0
                  ? "Belum ada sesi rapat tercatat"
                  : "Tidak ada rapat yang cocok dengan filter"}
              </h3>
              <p>
                {data.meetings.length === 0
                  ? canCreateMeetings
                    ? "Klik Buat Rapat Baru untuk menghasilkan QR Code presensi otomatis."
                    : "Masukkan kode 6 digit pada bar Check-In di atas saat rapat dimulai."
                  : "Ubah filter status atau hapus pencarian untuk melihat rapat lain."}
              </p>
              {canCreateMeetings && data.meetings.length === 0 && (
                <button type="button" className="primary" onClick={openCreateDrawer}>
                  + Buat Rapat Baru
                </button>
              )}
            </section>
          ) : (
            <ul className="meetings-cards-grid">
              {filteredMeetings.map((meeting) => {
                const doneActions = (meeting.action_items ?? []).filter((a) => a.done).length;
                const totalActions = (meeting.action_items ?? []).length;
                return (
                  <li key={meeting.id} className="meetings-schedule-card cv-auto" data-open={meeting.checkin_open ? "true" : "false"}>
                    <div className="meetings-item-badges">
                      <span className={`meetings-status-pill ${meeting.checkin_open ? "meetings-status-open" : "meetings-status-closed"}`}>
                        {meeting.checkin_open ? "Presensi Dibuka" : "Presensi Ditutup"}
                      </span>
                      {meeting.checked_in_by_me && <span className="meetings-attended-pill">✓ Hadir</span>}
                      <span className="meetings-unit-chip" data-unit={meeting.unit_type ?? ""}>
                        {meeting.workspace_name}
                      </span>
                    </div>

                    <h3 className="meetings-item-title">{meeting.title}</h3>

                    <div className="meetings-schedule-meta">
                      <span>{formatMeetingTimeWib(meeting.starts_at)}</span>
                      {meeting.location && <span>· {meeting.location}</span>}
                    </div>

                    <div className="meetings-item-foot">
                      <span className="meetings-count-chip">{meeting.attendance_count} panitia hadir</span>
                      {totalActions > 0 && (
                        <span className="meetings-action-summary">{doneActions}/{totalActions} tindak lanjut</span>
                      )}
                    </div>

                    <div className="meetings-card-actions">
                      <button
                        type="button"
                        className="secondary"
                        onClick={() => {
                          setDetailNotice(null);
                          setDrawerMode("attendance");
                          setDrawerMeetingId(meeting.id);
                        }}
                      >
                        Detail &amp; Daftar Hadir
                      </button>
                      {meeting.can_manage && meeting.checkin_code && (
                        <button
                          type="button"
                          className="primary"
                          onClick={() => setProjectorMeetingId(meeting.id)}
                        >
                          Mode Proyektor QR
                        </button>
                      )}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      {/* ====================================================================
          TAB 2: NOTULENSI & TINDAK LANJUT
         ==================================================================== */}
      {mainTab === "minutes" && (
        <div className="meetings-tab-pane">
          {filteredMeetings.length === 0 ? (
            <section className="meetings-empty-card" aria-label="Belum ada notulensi">
              <h3>Belum ada notulensi rapat</h3>
              <p>Notulensi dan daftar tindak lanjut yang terhubung ke Request Lintas Divisi akan muncul di sini.</p>
            </section>
          ) : (
            <ul className="meetings-cards-grid">
              {filteredMeetings.map((meeting) => {
                const items = meeting.action_items ?? [];
                const doneCount = items.filter((a) => a.done).length;
                const excerpt = meeting.minutes_md.trim()
                  ? meeting.minutes_md.trim().slice(0, 160) + (meeting.minutes_md.trim().length > 160 ? "…" : "")
                  : "Notulensi rapat belum dituliskan.";

                return (
                  <li key={meeting.id} className="meetings-schedule-card cv-auto">
                    <div className="meetings-item-badges">
                      <span className="meetings-unit-chip" data-unit={meeting.unit_type ?? ""}>
                        {meeting.workspace_name}
                      </span>
                      <span className="meetings-time-text">{formatMeetingTimeWib(meeting.starts_at)}</span>
                    </div>
                    <h3 className="meetings-item-title">{meeting.title}</h3>
                    <p className="meetings-minutes-excerpt">{excerpt}</p>
                    <div className="meetings-item-foot">
                      <span className="meetings-count-chip">
                        {items.length > 0 ? `${doneCount}/${items.length} tindak lanjut selesai` : "0 tindak lanjut"}
                      </span>
                    </div>
                    <div className="meetings-card-actions">
                      <button
                        type="button"
                        className="primary"
                        onClick={() => {
                          setDetailNotice(null);
                          setDrawerMode("minutes");
                          setDrawerMeetingId(meeting.id);
                        }}
                      >
                        {meeting.can_manage ? "Baca / Edit Notulensi →" : "Baca Notulensi →"}
                      </button>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}

      {/* ====================================================================
          TAB 3: KESIBUKAN BOLO (HEATMAP SLOT JAM PALING KOSONG)
         ==================================================================== */}
      {mainTab === "bolo" && (
        <div className="meetings-tab-pane">
          <AvailabilityMatrixPanel initialMatrix={initialAvailability} />
        </div>
      )}

      {/* ====================================================================
          SLIDE-OVER DRAWER 1: BUAT RAPAT BARU
         ==================================================================== */}
      <SlideOverDrawer
        open={canCreateMeetings && createOpen}
        onClose={() => setCreateOpen(false)}
        kicker="Penyelenggara Rapat"
        title="Buat Sesi Rapat Baru"
        subtitle="Kode presensi 6 digit & QR Code proyektor akan dibuat otomatis setelah sesi disimpan."
      >
        <form className="meetings-create-form" onSubmit={handleCreateSubmit} noValidate>
          <div className="field">
            <label htmlFor="meeting-create-workspace">Workspace Penyelenggara</label>
            <select
              id="meeting-create-workspace"
              value={createWorkspaceId}
              onChange={(e) => setCreateWorkspaceId(e.target.value)}
              required
            >
              {data.manageable_workspaces.map((ws) => (
                <option key={ws.id} value={ws.id}>
                  {ws.name} ({formatUnitTag(ws.unit_type)} · {positionLabels[ws.position]})
                </option>
              ))}
            </select>
          </div>

          <div className="field">
            <label htmlFor="meeting-create-title">Judul Rapat</label>
            <input
              id="meeting-create-title"
              type="text"
              maxLength={140}
              required
              placeholder="Mis. Rapat Pleno 2 — Kesiapan Open Campus & Forda"
              value={createTitle}
              onChange={(e) => setCreateTitle(e.target.value)}
            />
          </div>

          <div className="meetings-form-grid">
            <div className="field">
              <label htmlFor="meeting-create-starts">Waktu Mulai (WIB)</label>
              <input
                id="meeting-create-starts"
                type="datetime-local"
                value={createStartsAt}
                onChange={(e) => setCreateStartsAt(e.target.value)}
              />
            </div>

            <div className="field">
              <label htmlFor="meeting-create-location">Lokasi / Tautan Meet (Opsional)</label>
              <input
                id="meeting-create-location"
                type="text"
                maxLength={160}
                placeholder="Ruang Teater A / https://meet.google.com/..."
                value={createLocation}
                onChange={(e) => setCreateLocation(e.target.value)}
              />
            </div>
          </div>

          <div className="field">
            <label htmlFor="meeting-create-agenda">Agenda Rapat (Opsional)</label>
            <textarea
              id="meeting-create-agenda"
              rows={3}
              maxLength={1000}
              placeholder="1. Evaluasi progres divisi&#10;2. Sinkronisasi jadwal & logistik"
              value={createAgenda}
              onChange={(e) => setCreateAgenda(e.target.value)}
            />
          </div>

          {createError && <p role="alert" className="notice notice-error">{createError}</p>}

          <div className="meetings-form-actions">
            <button type="submit" className="primary" disabled={createPending}>
              {createPending ? "Membuat Sesi & QR..." : "Buat Sesi & Generate QR"}
            </button>
            <button type="button" className="secondary" onClick={() => setCreateOpen(false)} disabled={createPending}>
              Batal
            </button>
          </div>
        </form>
      </SlideOverDrawer>

      {/* ====================================================================
          SLIDE-OVER DRAWER 2: DETAIL RAPAT (DAFTAR HADIR / NOTULENSI)
         ==================================================================== */}
      <SlideOverDrawer
        open={Boolean(drawerMeeting && activeDraft)}
        onClose={() => setDrawerMeetingId(null)}
        kicker={drawerMeeting ? `${drawerMeeting.workspace_name} · ${formatUnitTag(drawerMeeting.unit_type)}` : undefined}
        title={drawerMeeting?.title ?? "Detail Rapat"}
        subtitle={drawerMeeting ? formatMeetingTimeWib(drawerMeeting.starts_at) : undefined}
        size="lg"
      >
        {drawerMeeting && activeDraft && (
          <div className="meetings-drawer-body">
            <TabStrip
              ariaLabel="Mode tampilan detail rapat"
              tabs={[
                { id: "attendance", label: "Presensi & Daftar Hadir", badge: drawerMeeting.attendance_count },
                { id: "minutes", label: "Notulensi & Tindak Lanjut", badge: activeDraft.actionItems.length },
              ]}
              activeId={drawerMode}
              onChange={setDrawerMode}
            />

            {activeDetailNotice && (
              <p
                role={activeDetailNotice.kind === "error" ? "alert" : "status"}
                className={`notice ${activeDetailNotice.kind === "error" ? "notice-error" : "notice-success"}`}
              >
                {activeDetailNotice.text}
              </p>
            )}

            {drawerMode === "attendance" ? (
              <div className="meetings-drawer-section">
                <dl className="meetings-detail-meta">
                  <div><dt>Penyelenggara</dt><dd>{drawerMeeting.created_by_name}</dd></div>
                  <div><dt>Status Presensi</dt><dd>{drawerMeeting.checkin_open ? "Dibuka" : "Ditutup"}</dd></div>
                  {drawerMeeting.location && (
                    <div>
                      <dt>Lokasi / Tautan</dt>
                      <dd>
                        {drawerExternalLocation ? (
                          <a href={drawerExternalLocation} target="_blank" rel="noopener noreferrer" className="meetings-external-link">
                            {drawerMeeting.location} ↗
                          </a>
                        ) : (
                          drawerMeeting.location
                        )}
                      </dd>
                    </div>
                  )}
                </dl>

                {drawerMeeting.agenda && (
                  <div className="meetings-agenda-box">
                    <span className="meetings-agenda-label">Agenda</span>
                    <p>{drawerMeeting.agenda}</p>
                  </div>
                )}

                {drawerMeeting.can_manage && drawerMeeting.checkin_code && drawerCheckinUrl && (
                  <div className="meetings-organizer-strip">
                    <div className="meetings-organizer-qr-preview">
                      {drawerQrData && (
                        <button
                          type="button"
                          className="meetings-qr-thumb-btn"
                          onClick={() => setProjectorMeetingId(drawerMeeting.id)}
                          aria-label="Perbesar QR Code pada layar proyektor"
                        >
                          <svg viewBox={`0 0 ${drawerQrData.size} ${drawerQrData.size}`} shapeRendering="crispEdges" className="meetings-qr-thumb-svg" aria-hidden="true">
                            <rect width={drawerQrData.size} height={drawerQrData.size} fill="#ffffff" />
                            <path d={drawerQrData.path} fill="#000000" />
                          </svg>
                        </button>
                      )}
                      <div className="meetings-organizer-code-info">
                        <span className="meetings-organizer-label">Kode Presensi</span>
                        <code className="meetings-inline-code">{drawerMeeting.checkin_code}</code>
                      </div>
                    </div>

                    <div className="meetings-organizer-actions">
                      <button type="button" className="primary" onClick={() => setProjectorMeetingId(drawerMeeting.id)}>
                        Mode Proyektor QR
                      </button>
                      <button type="button" className="secondary" onClick={() => handleCopyLink(drawerCheckinUrl, `drawer-${drawerMeeting.id}`)}>
                        {copiedKey === `drawer-${drawerMeeting.id}` ? "✓ Tautan Disalin" : "Salin Tautan"}
                      </button>
                      <button
                        type="button"
                        className="secondary"
                        disabled={togglingCheckinId === drawerMeeting.id}
                        onClick={() => handleToggleCheckinOpen(drawerMeeting)}
                      >
                        {togglingCheckinId === drawerMeeting.id
                          ? "Memperbarui..."
                          : drawerMeeting.checkin_open
                            ? "Tutup Presensi"
                            : "Buka Presensi"}
                      </button>
                    </div>
                  </div>
                )}

                <div className="meetings-section">
                  <h3>Daftar Kehadiran Terverifikasi ({drawerMeeting.attendance_count})</h3>
                  {drawerMeeting.attendees.length === 0 ? (
                    <p className="meetings-muted-empty">Belum ada panitia yang melakukan check-in.</p>
                  ) : (
                    <ul className="meetings-attendee-list">
                      {drawerMeeting.attendees.map((attendee) => {
                        const isSelf = attendee.user_id === currentUserId;
                        return (
                          <li key={attendee.user_id} className={`meetings-attendee-row ${isSelf ? "meetings-attendee-self" : ""}`}>
                            <div className="meetings-attendee-main">
                              <div className="meetings-attendee-name-line">
                                <strong>{attendee.name}</strong>
                                <code className="meetings-attendee-nrp">@{attendee.username}</code>
                                {isSelf && <span className="meetings-self-badge">Anda</span>}
                              </div>
                              <div className="meetings-attendee-sub">
                                <span className="meetings-attendee-unit">{attendee.unit_name ?? "Panitia ILITS 2028"}</span>
                                {attendee.note && <span>· {attendee.note}</span>}
                              </div>
                            </div>
                            <time className="meetings-attendee-time" dateTime={attendee.checked_in_at}>
                              {formatCheckinTimeWib(attendee.checked_in_at)}
                            </time>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </div>
              </div>
            ) : (
              <div className="meetings-drawer-section">
                {drawerMeeting.can_manage ? (
                  <div className="meetings-minutes-editor">
                    <div className="field">
                      <div className="meetings-label-row">
                        <label htmlFor={`minutes-${drawerMeeting.id}`}>Isi Notulensi Rapat</label>
                        <span className="meetings-char-count">{activeDraft.minutesMd.length}/8000</span>
                      </div>
                      <textarea
                        id={`minutes-${drawerMeeting.id}`}
                        rows={7}
                        maxLength={8000}
                        placeholder="Tuliskan poin pembahasan, keputusan final, dan catatan penting rapat..."
                        value={activeDraft.minutesMd}
                        onChange={(e) =>
                          updateDraft(drawerMeeting, (current) => ({
                            ...current,
                            minutesMd: e.target.value,
                            dirty: true,
                          }))
                        }
                      />
                    </div>

                    <div className="meetings-actions-box">
                      <h4>Tindak Lanjut ({activeDraft.actionItems.length}/40)</h4>
                      {activeDraft.actionItems.length > 0 ? (
                        <ul className="meetings-action-list">
                          {activeDraft.actionItems.map((item) => (
                            <li key={item.id} className={`meetings-action-item ${item.done ? "meetings-action-done" : ""}`}>
                              <label className="meetings-action-check">
                                <input
                                  type="checkbox"
                                  checked={item.done}
                                  onChange={() => handleToggleActionDone(drawerMeeting, item.id)}
                                />
                                <span className="meetings-action-text">{item.text}</span>
                              </label>
                              <div className="meetings-action-meta">
                                {item.owner && <span className="meetings-action-chip">PIC: <strong>{item.owner}</strong></span>}
                                {item.due_date && <span className="meetings-action-chip meetings-action-due">Tenggat: {formatDueDateId(item.due_date)}</span>}
                              </div>
                              <div className="meetings-action-controls">
                                <RouteLink href={buildActionRequestHref(drawerMeeting, item)} className="meetings-convert-link">
                                  Jadikan Request Divisi ↗
                                </RouteLink>
                                <button type="button" className="meetings-action-delete" onClick={() => handleDeleteActionItem(drawerMeeting, item.id)}>
                                  Hapus
                                </button>
                              </div>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="meetings-muted-empty">Belum ada tindak lanjut tercatat.</p>
                      )}

                      <div className="meetings-add-action">
                        <div className="meetings-add-action-fields">
                          <div className="field">
                            <label htmlFor="new-action-text">Teks Tindak Lanjut</label>
                            <input
                              id="new-action-text"
                              type="text"
                              maxLength={300}
                              placeholder="Mis. Buat poster publikasi jadwal Forda"
                              value={newActionText}
                              onChange={(e) => setNewActionText(e.target.value)}
                            />
                          </div>
                          <div className="field">
                            <label htmlFor="new-action-owner">PIC</label>
                            <input
                              id="new-action-owner"
                              type="text"
                              maxLength={100}
                              placeholder="Kadiv / PIC"
                              value={newActionOwner}
                              onChange={(e) => setNewActionOwner(e.target.value)}
                            />
                          </div>
                          <div className="field">
                            <label htmlFor="new-action-due">Tenggat</label>
                            <input
                              id="new-action-due"
                              type="date"
                              value={newActionDueDate}
                              onChange={(e) => setNewActionDueDate(e.target.value)}
                            />
                          </div>
                        </div>
                        <button
                          type="button"
                          className="secondary meetings-add-action-btn"
                          onClick={() => handleAddActionItem(drawerMeeting)}
                          disabled={!newActionText.trim() || activeDraft.actionItems.length >= 40}
                        >
                          + Tambah Tindak Lanjut
                        </button>
                      </div>
                    </div>

                    <button
                      type="button"
                      className="primary"
                      disabled={savingMinutesId === drawerMeeting.id}
                      onClick={() => handleSaveMinutes(drawerMeeting)}
                    >
                      {savingMinutesId === drawerMeeting.id ? "Menyimpan..." : "Simpan Notulensi & Tindak Lanjut"}
                    </button>
                  </div>
                ) : (
                  <div className="meetings-minutes-readonly">
                    <div className="meetings-minutes-paper">
                      {drawerMeeting.minutes_md.trim() ? (
                        <p className="meetings-minutes-prose">{drawerMeeting.minutes_md}</p>
                      ) : (
                        <p className="meetings-muted-empty">Notulensi belum dituliskan oleh pengelola rapat.</p>
                      )}
                    </div>
                    <div className="meetings-actions-box">
                      <h4>Daftar Tindak Lanjut ({drawerMeeting.action_items.length})</h4>
                      {drawerMeeting.action_items.length > 0 ? (
                        <ul className="meetings-action-list">
                          {drawerMeeting.action_items.map((item) => (
                            <li key={item.id} className={`meetings-action-item ${item.done ? "meetings-action-done" : ""}`}>
                              <div className="meetings-action-readonly-row">
                                <span className={`meetings-action-state ${item.done ? "meetings-action-state-done" : ""}`}>
                                  {item.done ? "✓ Selesai" : "○ Terbuka"}
                                </span>
                                <span className="meetings-action-text">{item.text}</span>
                              </div>
                              <div className="meetings-action-controls">
                                <RouteLink href={buildActionRequestHref(drawerMeeting, item)} className="meetings-convert-link">
                                  Jadikan Request Divisi ↗
                                </RouteLink>
                              </div>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="meetings-muted-empty">Belum ada butir tindak lanjut.</p>
                      )}
                    </div>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </SlideOverDrawer>

      {/* Modal Layar Proyektor QR Code */}
      {projectorMeeting && projectorCheckinUrl && projectorQrData && (
        <div
          className="meetings-projector-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setProjectorMeetingId(null);
          }}
        >
          <div className="meetings-projector-modal" role="dialog" aria-modal="true" aria-labelledby="qr-projector-title">
            <div className="meetings-projector-top">
              <div className="meetings-projector-badges">
                <span className="meetings-eyebrow">Layar Proyektor Presensi</span>
                <span className={`meetings-status-pill ${projectorMeeting.checkin_open ? "meetings-status-open" : "meetings-status-closed"}`}>
                  {projectorMeeting.checkin_open ? "Presensi Dibuka" : "Presensi Ditutup"}
                </span>
              </div>
              <button
                type="button"
                className="meetings-projector-close"
                onClick={() => setProjectorMeetingId(null)}
                aria-label="Tutup layar proyektor QR Code"
              >
                Tutup ✕
              </button>
            </div>

            <div className="meetings-projector-header">
              <h2 id="qr-projector-title">{projectorMeeting.title}</h2>
              <p>
                {projectorMeeting.workspace_name} · {formatMeetingTimeWib(projectorMeeting.starts_at)} ·{" "}
                <strong>{projectorMeeting.attendance_count} panitia hadir</strong>
              </p>
            </div>

            <div className="meetings-projector-stage">
              <div className="meetings-qr-frame">
                <svg
                  viewBox={`0 0 ${projectorQrData.size} ${projectorQrData.size}`}
                  role="img"
                  aria-label={`QR Code presensi rapat ${projectorMeeting.title} dengan kode ${projectorMeeting.checkin_code}`}
                  shapeRendering="crispEdges"
                  className="meetings-qr-svg"
                >
                  <rect width={projectorQrData.size} height={projectorQrData.size} fill="#ffffff" />
                  <path d={projectorQrData.path} fill="#000000" />
                </svg>
              </div>

              <div className="meetings-projector-code-panel">
                <span className="meetings-projector-code-label">Pindai QR atau masukkan kode 6 karakter:</span>
                <code className="meetings-giant-code">{projectorMeeting.checkin_code}</code>
                <p className="meetings-projector-url">{projectorCheckinUrl}</p>

                <div className="meetings-projector-actions">
                  <button
                    type="button"
                    className="primary"
                    onClick={() => handleCopyLink(projectorCheckinUrl, `modal-${projectorMeeting.id}`)}
                  >
                    {copiedKey === `modal-${projectorMeeting.id}` ? "✓ Tautan Disalin" : "Salin Tautan Presensi"}
                  </button>
                  <button
                    type="button"
                    className="secondary"
                    disabled={togglingCheckinId === projectorMeeting.id}
                    onClick={() => handleToggleCheckinOpen(projectorMeeting)}
                  >
                    {togglingCheckinId === projectorMeeting.id
                      ? "Memperbarui..."
                      : projectorMeeting.checkin_open
                        ? "Tutup Presensi"
                        : "Buka Presensi"}
                  </button>
                  <button
                    type="button"
                    className="secondary"
                    disabled={isRefreshing}
                    onClick={() => void refreshMeetings()}
                  >
                    {isRefreshing ? "Menyegarkan..." : "Segarkan Kehadiran"}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
