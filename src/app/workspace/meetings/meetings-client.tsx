"use client";

import { useDeferredValue, useEffect, useMemo, useState, type FormEvent } from "react";
import { RouteLink } from "@/components/route-link";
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

type MeetingFilter = "all" | "open" | "attended";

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
  const [selectedMeetingId, setSelectedMeetingId] = useState<string>(
    initialData.meetings[0]?.id ?? "",
  );
  const [filter, setFilter] = useState<MeetingFilter>("all");
  const [searchQuery, setSearchQuery] = useState("");
  const deferredSearchQuery = useDeferredValue(searchQuery);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [refreshError, setRefreshError] = useState<string | null>(null);

  // Check-in form state
  const [checkinCode, setCheckinCode] = useState<string>(initialCheckinCode);
  const [checkinNote, setCheckinNote] = useState<string>("");
  const [checkinPending, setCheckinPending] = useState(false);
  const [checkinStatus, setCheckinStatus] = useState<{
    kind: "success" | "error";
    text: string;
  } | null>(null);

  // Create meeting form state
  const [showCreateForm, setShowCreateForm] = useState(false);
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

  // Projector modal & copy state
  const [projectorMeetingId, setProjectorMeetingId] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [togglingCheckinId, setTogglingCheckinId] = useState<string | null>(null);

  // Per-meeting minutes & action items draft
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
      if (event.key === "Escape") {
        setProjectorMeetingId(null);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [projectorMeetingId]);

  const counts = useMemo(() => {
    let open = 0;
    let attended = 0;
    for (const meeting of data.meetings) {
      if (meeting.checkin_open) open++;
      if (meeting.checked_in_by_me) attended++;
    }
    return {
      total: data.meetings.length,
      open,
      attended,
    };
  }, [data.meetings]);

  const meetingsById = useMemo(
    () => new Map(data.meetings.map((m) => [m.id, m])),
    [data.meetings],
  );

  const filteredMeetings = useMemo(() => {
    const q = deferredSearchQuery.trim().toLowerCase();
    return data.meetings.filter((meeting) => {
      if (filter === "open" && !meeting.checkin_open) return false;
      if (filter === "attended" && !meeting.checked_in_by_me) return false;
      if (!q) return true;
      return (
        meeting.title.toLowerCase().includes(q) ||
        meeting.workspace_name.toLowerCase().includes(q) ||
        (meeting.location ?? "").toLowerCase().includes(q) ||
        (meeting.agenda ?? "").toLowerCase().includes(q)
      );
    });
  }, [data.meetings, filter, deferredSearchQuery]);

  const selectedMeeting = useMemo(() => {
    return (
      (selectedMeetingId ? meetingsById.get(selectedMeetingId) : undefined) ??
      filteredMeetings[0] ??
      data.meetings[0] ??
      null
    );
  }, [meetingsById, data.meetings, filteredMeetings, selectedMeetingId]);

  const projectorMeeting = useMemo(() => {
    if (!projectorMeetingId) return null;
    const found = meetingsById.get(projectorMeetingId);
    if (!found || !found.can_manage || !found.checkin_code) return null;
    return found;
  }, [meetingsById, projectorMeetingId]);

  const activeDraft: MeetingDraft | null = useMemo(() => {
    if (!selectedMeeting) return null;
    const existing = draftsById[selectedMeeting.id];
    if (existing) return existing;
    return {
      minutesMd: selectedMeeting.minutes_md ?? "",
      actionItems: Array.isArray(selectedMeeting.action_items)
        ? selectedMeeting.action_items
        : [],
      dirty: false,
    };
  }, [draftsById, selectedMeeting]);

  const selectedCheckinUrl = useMemo(() => {
    if (!selectedMeeting?.checkin_code) return null;
    return `${origin}/workspace/meetings?checkin=${selectedMeeting.checkin_code}`;
  }, [origin, selectedMeeting]);

  const selectedQrData = useMemo(() => {
    if (!selectedCheckinUrl) return null;
    return renderQrSvgData(selectedCheckinUrl);
  }, [selectedCheckinUrl]);

  const projectorCheckinUrl = useMemo(() => {
    if (!projectorMeeting?.checkin_code) return null;
    return `${origin}/workspace/meetings?checkin=${projectorMeeting.checkin_code}`;
  }, [origin, projectorMeeting]);

  const projectorQrData = useMemo(() => {
    if (!projectorCheckinUrl) return null;
    return renderQrSvgData(projectorCheckinUrl);
  }, [projectorCheckinUrl]);

  async function refreshMeetings(preferredMeetingId?: string) {
    setIsRefreshing(true);
    setRefreshError(null);
    try {
      const response = await fetch("/api/meetings", {
        method: "GET",
        cache: "no-store",
      });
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
      if (preferredMeetingId && payload.meetings.some((m) => m.id === preferredMeetingId)) {
        setSelectedMeetingId(preferredMeetingId);
      } else if (
        selectedMeetingId &&
        !payload.meetings.some((m) => m.id === selectedMeetingId)
      ) {
        setSelectedMeetingId(payload.meetings[0]?.id ?? "");
      } else if (!selectedMeetingId && payload.meetings[0]) {
        setSelectedMeetingId(payload.meetings[0].id);
      }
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
      setFilter("all");
      await refreshMeetings(payload.meeting_id);
    } catch {
      setCheckinStatus({
        kind: "error",
        text: "Gagal menghubungi server saat mencatat kehadiran.",
      });
    } finally {
      setCheckinPending(false);
    }
  }

  function handleOpenCreateForm() {
    setCreateError(null);
    setCreateSuccess(null);
    if (!showCreateForm) {
      if (!createStartsAt) {
        setCreateStartsAt(getCurrentWibDatetimeLocal());
      }
      if (!createWorkspaceId && data.manageable_workspaces[0]) {
        setCreateWorkspaceId(data.manageable_workspaces[0].id);
      }
    }
    setShowCreateForm((prev) => !prev);
  }

  async function handleCreateSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const title = createTitle.trim();
    if (!createWorkspaceId) {
      setCreateError("Pilih unit atau workspace penyelenggara rapat.");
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
      setShowCreateForm(false);
      setFilter("all");
      await refreshMeetings(payload.id);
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
      const payload = (await response.json().catch(() => null)) as {
        id?: string;
        error?: string;
      } | null;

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
          ? "Sesi presensi dibuka kembali untuk peserta rapat."
          : "Sesi presensi ditutup. Kode dan QR tidak lagi menerima check-in baru.",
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
      return {
        ...prev,
        [meeting.id]: updater(base),
      };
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
      const payload = (await response.json().catch(() => null)) as {
        id?: string;
        error?: string;
      } | null;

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
  const selectedExternalLocation = parseSafeExternalUrl(selectedMeeting?.location ?? null);
  const selectedDetailNotice =
    detailNotice && selectedMeeting && detailNotice.meetingId === selectedMeeting.id
      ? detailNotice
      : null;

  return (
    <div className="meetings-layout">
      {/* Baris atas asimetris: Check-in Cepat (semua panitia) + Ringkasan & Aksi Pengelola */}
      <section className="meetings-command-grid" aria-label="Presensi cepat dan kontrol sesi rapat">
        <article className="meetings-checkin-card">
          <div className="meetings-checkin-head">
            <div>
              <span className="meetings-kicker">Terbuka untuk Semua Panitia</span>
              <h2>Check-In Presensi Cepat</h2>
            </div>
            <span className="meetings-code-pill" aria-hidden="true">
              6-DIGIT / QR
            </span>
          </div>

          {initialCheckinCode && checkinCode === initialCheckinCode && !checkinStatus && (
            <p className="notice notice-info meetings-deeplink-banner" role="status">
              Kode <strong>{initialCheckinCode}</strong> terisi otomatis dari tautan QR. Klik{" "}
              <strong>Catat Kehadiran</strong> untuk konfirmasi presensi Anda.
            </p>
          )}

          <form className="meetings-checkin-form" onSubmit={handleCheckinSubmit} noValidate>
            <div className="meetings-checkin-fields">
              <div className="field">
                <div className="meetings-label-row">
                  <label htmlFor="meeting-checkin-code">Kode Presensi (6 Karakter)</label>
                  <span className="meetings-char-count">{checkinCode.length}/6</span>
                </div>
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
                  className="meetings-code-input"
                  aria-describedby="meeting-checkin-hint"
                />
                <span id="meeting-checkin-hint" className="field-hint">
                  Masukkan 6 karakter huruf/angka dari layar proyektor atau pindai QR Code rapat.
                </span>
              </div>

              <div className="field">
                <div className="meetings-label-row">
                  <label htmlFor="meeting-checkin-note">Catatan Singkat (Opsional)</label>
                  <span className="meetings-char-count">{checkinNote.length}/200</span>
                </div>
                <input
                  id="meeting-checkin-note"
                  name="note"
                  type="text"
                  maxLength={200}
                  placeholder="Mis. Hadir luring di SCC / Daring via Meet"
                  value={checkinNote}
                  onChange={(e) => setCheckinNote(e.target.value)}
                />
              </div>
            </div>

            <div className="meetings-checkin-actions">
              <button
                type="submit"
                className="primary meetings-checkin-submit"
                disabled={checkinPending || checkinCode.length !== 6}
              >
                {checkinPending ? "Mencatat Kehadiran..." : "Catat Kehadiran"}
              </button>
            </div>

            {checkinStatus && (
              <p
                role={checkinStatus.kind === "error" ? "alert" : "status"}
                className={`notice ${
                  checkinStatus.kind === "error" ? "notice-error" : "notice-success"
                }`}
              >
                {checkinStatus.text}
              </p>
            )}
          </form>
        </article>

        <aside className="meetings-summary-card" aria-label="Ringkasan operasional rapat">
          <div className="meetings-metrics-grid stagger-children">
            <div className="meetings-metric-box">
              <span className="meetings-metric-label">Total Rapat</span>
              <strong className="meetings-metric-value">{counts.total}</strong>
            </div>
            <div className="meetings-metric-box meetings-metric-open">
              <span className="meetings-metric-label">Presensi Dibuka</span>
              <strong className="meetings-metric-value">{counts.open}</strong>
            </div>
            <div className="meetings-metric-box meetings-metric-attended">
              <span className="meetings-metric-label">Kehadiran Saya</span>
              <strong className="meetings-metric-value">{counts.attended}</strong>
            </div>
          </div>

          <div className="meetings-summary-actions">
            {canCreateMeetings && (
              <button
                type="button"
                className="primary meetings-create-trigger"
                onClick={handleOpenCreateForm}
                aria-expanded={showCreateForm}
              >
                {showCreateForm ? "Tutup Form Sesi Rapat" : "+ Buat Sesi Rapat Baru"}
              </button>
            )}
            <button
              type="button"
              className="secondary meetings-refresh-btn"
              onClick={() => refreshMeetings(selectedMeeting?.id)}
              disabled={isRefreshing}
            >
              {isRefreshing ? "Memuat Ulang..." : "Muat Ulang Data"}
            </button>
          </div>

          {!canCreateMeetings && (
            <p className="meetings-role-note">
              Sesi rapat baru dibuat oleh Staff Ahli ke atas di unit terkait. Anda dapat langsung
              melakukan presensi, meninjau notulensi, serta mengonversi tindak lanjut menjadi
              Request Lintas Divisi.
            </p>
          )}
        </aside>
      </section>

      {createSuccess && (
        <p role="status" className="notice notice-success">
          {createSuccess}
        </p>
      )}
      {refreshError && (
        <p role="alert" className="notice notice-error">
          {refreshError}
        </p>
      )}

      {/* Form Pembuatan Sesi Rapat Baru (Staff Ahli ke atas) */}
      {canCreateMeetings && showCreateForm && (
        <section className="meetings-create-card" aria-label="Buat sesi rapat baru">
          <div className="meetings-create-head">
            <div>
              <span className="meetings-kicker">Penyelenggara Rapat</span>
              <h2>Buat Sesi Rapat Baru</h2>
            </div>
            <button
              type="button"
              className="secondary"
              onClick={() => setShowCreateForm(false)}
            >
              Batal
            </button>
          </div>

          <form className="meetings-create-form" onSubmit={handleCreateSubmit} noValidate>
            <div className="meetings-form-grid">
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
                <span className="field-hint">
                  Pilih unit Eksekutif (mis. ILITS 2028) untuk rapat pleno lintas seluruh panitia,
                  atau Divisi/Sub-Divisi tertentu.
                </span>
              </div>

              <div className="field">
                <label htmlFor="meeting-create-starts">Waktu Mulai (WIB)</label>
                <input
                  id="meeting-create-starts"
                  type="datetime-local"
                  value={createStartsAt}
                  onChange={(e) => setCreateStartsAt(e.target.value)}
                />
                <span className="field-hint">
                  Zona waktu otomatis mengikuti WIB (Asia/Jakarta). Kosongkan untuk waktu saat ini.
                </span>
              </div>
            </div>

            <div className="meetings-form-grid">
              <div className="field">
                <div className="meetings-label-row">
                  <label htmlFor="meeting-create-title">Judul Rapat</label>
                  <span className="meetings-char-count">{createTitle.trim().length}/140</span>
                </div>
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

              <div className="field">
                <div className="meetings-label-row">
                  <label htmlFor="meeting-create-location">Lokasi / Tautan Meet (Opsional)</label>
                  <span className="meetings-char-count">{createLocation.trim().length}/160</span>
                </div>
                <input
                  id="meeting-create-location"
                  type="text"
                  maxLength={160}
                  placeholder="Mis. Ruang Teater A ITS atau https://meet.google.com/..."
                  value={createLocation}
                  onChange={(e) => setCreateLocation(e.target.value)}
                />
              </div>
            </div>

            <div className="field">
              <div className="meetings-label-row">
                <label htmlFor="meeting-create-agenda">Agenda Rapat (Opsional)</label>
                <span className="meetings-char-count">{createAgenda.trim().length}/1000</span>
              </div>
              <textarea
                id="meeting-create-agenda"
                rows={3}
                maxLength={1000}
                placeholder="1. Evaluasi progres tiap divisi&#10;2. Penyelarasan jadwal publikasi & logistik&#10;3. Penetapan PIC tindak lanjut"
                value={createAgenda}
                onChange={(e) => setCreateAgenda(e.target.value)}
              />
            </div>

            {createError && (
              <p role="alert" className="notice notice-error">
                {createError}
              </p>
            )}

            <div className="meetings-form-actions">
              <button type="submit" className="primary" disabled={createPending}>
                {createPending ? "Membuat Sesi & QR..." : "Buat Sesi & Generate QR Code"}
              </button>
              <button
                type="button"
                className="secondary"
                onClick={() => setShowCreateForm(false)}
                disabled={createPending}
              >
                Tutup
              </button>
            </div>
          </form>
        </section>
      )}

      {/* Toolbar Filter & Pencarian */}
      <section className="meetings-toolbar" aria-label="Filter dan pencarian rapat">
        <div className="meetings-filter-tabs" role="tablist" aria-label="Filter status rapat">
          <button
            type="button"
            role="tab"
            aria-selected={filter === "all"}
            className={`meetings-tab ${filter === "all" ? "meetings-tab-active" : ""}`}
            onClick={() => setFilter("all")}
          >
            <span>Semua Rapat</span>
            <span className="meetings-tab-count">{counts.total}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={filter === "open"}
            className={`meetings-tab ${filter === "open" ? "meetings-tab-active" : ""}`}
            onClick={() => setFilter("open")}
          >
            <span>Presensi Dibuka</span>
            <span className="meetings-tab-count">{counts.open}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={filter === "attended"}
            className={`meetings-tab ${filter === "attended" ? "meetings-tab-active" : ""}`}
            onClick={() => setFilter("attended")}
          >
            <span>Saya Hadir</span>
            <span className="meetings-tab-count">{counts.attended}</span>
          </button>
        </div>

        <div className="meetings-search-wrap">
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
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
          {searchQuery && (
            <button
              type="button"
              className="meetings-search-clear"
              aria-label="Hapus pencarian"
              onClick={() => setSearchQuery("")}
            >
              ×
            </button>
          )}
        </div>
      </section>

      {/* Konten Utama: Loading Skeleton / Empty State / Master-Detail Rapat */}
      {isRefreshing ? (
        <section className="meetings-skeleton-grid" aria-label="Memuat daftar rapat" aria-busy="true">
          <div className="meetings-skeleton-list">
            {[0, 1, 2].map((idx) => (
              <div key={idx} className="meetings-skeleton-card">
                <div className="meetings-skeleton-pills">
                  <span className="meetings-shimmer meetings-skel-pill-lg" />
                  <span className="meetings-shimmer meetings-skel-pill-sm" />
                </div>
                <span className="meetings-shimmer meetings-skel-title" />
                <span className="meetings-shimmer meetings-skel-meta" />
              </div>
            ))}
          </div>
          <div className="meetings-skeleton-detail">
            <span className="meetings-shimmer meetings-skel-pill-lg" />
            <span className="meetings-shimmer meetings-skel-title" />
            <span className="meetings-shimmer meetings-skel-block" />
            <span className="meetings-shimmer meetings-skel-block" />
          </div>
        </section>
      ) : filteredMeetings.length === 0 ? (
        <section className="meetings-empty-card" aria-label="Belum ada sesi rapat">
          <div className="meetings-empty-icon" aria-hidden="true">
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={1.8}
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <rect x="3" y="4" width="18" height="18" rx="2" />
              <path d="M16 2v4M8 2v4M3 10h18" />
              <path d="M8 14h.01M12 14h.01M16 14h.01M8 18h.01M12 18h.01" />
            </svg>
          </div>
          <h3>
            {data.meetings.length === 0
              ? "Belum ada sesi rapat tercatat"
              : "Tidak ada rapat yang cocok dengan filter"}
          </h3>
          <p>
            {data.meetings.length === 0
              ? canCreateMeetings
                ? "Buat sesi rapat pertama untuk menghasilkan QR Code presensi otomatis serta ruang notulensi terhubung."
                : "Masukkan kode 6 karakter dari penyelenggara rapat pada kartu Check-In di atas untuk mencatat kehadiran Anda."
              : "Ubah filter status atau hapus kata kunci pencarian untuk melihat seluruh sesi rapat Anda."}
          </p>
          <div className="meetings-empty-actions">
            {(filter !== "all" || searchQuery) && (
              <button
                type="button"
                className="secondary"
                onClick={() => {
                  setFilter("all");
                  setSearchQuery("");
                }}
              >
                Tampilkan Semua Rapat
              </button>
            )}
            {canCreateMeetings && data.meetings.length === 0 && (
              <button type="button" className="primary" onClick={handleOpenCreateForm}>
                + Buat Sesi Rapat Baru
              </button>
            )}
          </div>
        </section>
      ) : (
        <section className="meetings-master-detail" aria-label="Daftar rapat dan panel detail">
          {/* Kolom Kiri: Daftar Rapat */}
          <div className="meetings-list-col">
            <p className="meetings-list-caption">
              Menampilkan <strong>{filteredMeetings.length}</strong> sesi rapat
            </p>
            <ul className="meetings-list">
              {filteredMeetings.map((meeting) => {
                const isSelected = selectedMeeting?.id === meeting.id;
                const doneActions = (meeting.action_items ?? []).filter((a) => a.done).length;
                const totalActions = (meeting.action_items ?? []).length;

                return (
                  <li key={meeting.id} className="meetings-list-item cv-auto">
                    <button
                      type="button"
                      className={`meetings-item-card ${
                        isSelected ? "meetings-item-card-active" : ""
                      } ${meeting.checkin_open ? "meetings-item-open" : ""}`}
                      onClick={() => {
                        setSelectedMeetingId(meeting.id);
                        setDetailNotice(null);
                      }}
                      aria-current={isSelected ? "true" : undefined}
                    >
                      <div className="meetings-item-badges">
                        <span
                          className={`meetings-status-pill ${
                            meeting.checkin_open ? "meetings-status-open" : "meetings-status-closed"
                          }`}
                        >
                          {meeting.checkin_open ? "Presensi Dibuka" : "Presensi Ditutup"}
                        </span>
                        {meeting.checked_in_by_me && (
                          <span className="meetings-attended-pill">✓ Anda Hadir</span>
                        )}
                      </div>

                      <h3 className="meetings-item-title">{meeting.title}</h3>

                      <div className="meetings-item-meta">
                        <span className="meetings-unit-chip" data-unit={meeting.unit_type ?? ""}>
                          {meeting.workspace_name}
                        </span>
                        <span className="meetings-time-text">
                          {formatMeetingTimeWib(meeting.starts_at)}
                        </span>
                      </div>

                      <div className="meetings-item-foot">
                        <span className="meetings-count-chip">
                          {meeting.attendance_count} panitia hadir
                        </span>
                        {totalActions > 0 && (
                          <span className="meetings-action-summary">
                            {doneActions}/{totalActions} tindak lanjut
                          </span>
                        )}
                      </div>
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>

          {/* Kolom Kanan: Panel Detail Rapat Interaktif */}
          {selectedMeeting && activeDraft && (
            <article
              className="meetings-detail-panel"
              aria-label={`Detail rapat ${selectedMeeting.title}`}
            >
              <header className="meetings-detail-head">
                <div className="meetings-detail-badges">
                  <span className="meetings-unit-chip" data-unit={selectedMeeting.unit_type ?? ""}>
                    {selectedMeeting.workspace_name} · {formatUnitTag(selectedMeeting.unit_type)}
                  </span>
                  <span
                    className={`meetings-status-pill ${
                      selectedMeeting.checkin_open
                        ? "meetings-status-open"
                        : "meetings-status-closed"
                    }`}
                  >
                    {selectedMeeting.checkin_open ? "Presensi Dibuka" : "Presensi Ditutup"}
                  </span>
                  {selectedMeeting.checked_in_by_me && (
                    <span className="meetings-attended-pill">✓ Anda Hadir</span>
                  )}
                </div>

                <h2 className="meetings-detail-title">{selectedMeeting.title}</h2>

                <dl className="meetings-detail-meta">
                  <div>
                    <dt>Jadwal Mulai</dt>
                    <dd>{formatMeetingTimeWib(selectedMeeting.starts_at)}</dd>
                  </div>
                  <div>
                    <dt>Penyelenggara</dt>
                    <dd>{selectedMeeting.created_by_name}</dd>
                  </div>
                  <div>
                    <dt>Kehadiran Terverifikasi</dt>
                    <dd>{selectedMeeting.attendance_count} panitia hadir</dd>
                  </div>
                  {selectedMeeting.location && (
                    <div>
                      <dt>Lokasi / Tautan</dt>
                      <dd>
                        {selectedExternalLocation ? (
                          <a
                            href={selectedExternalLocation}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="meetings-external-link"
                          >
                            {selectedMeeting.location} ↗
                          </a>
                        ) : (
                          selectedMeeting.location
                        )}
                      </dd>
                    </div>
                  )}
                </dl>

                {selectedMeeting.agenda && (
                  <div className="meetings-agenda-box">
                    <span className="meetings-agenda-label">Agenda Rapat</span>
                    <p>{selectedMeeting.agenda}</p>
                  </div>
                )}
              </header>

              {selectedDetailNotice && (
                <p
                  role={selectedDetailNotice.kind === "error" ? "alert" : "status"}
                  className={`notice ${
                    selectedDetailNotice.kind === "error" ? "notice-error" : "notice-success"
                  }`}
                >
                  {selectedDetailNotice.text}
                </p>
              )}

              {/* Panel Kontrol Presensi & QR (khusus pengelola yang memiliki checkin_code) */}
              {selectedMeeting.can_manage && selectedMeeting.checkin_code && selectedCheckinUrl && (
                <section
                  className="meetings-organizer-strip"
                  aria-label="Kontrol QR Code dan kode presensi rapat"
                >
                  <div className="meetings-organizer-qr-preview">
                    {selectedQrData && (
                      <button
                        type="button"
                        className="meetings-qr-thumb-btn"
                        onClick={() => setProjectorMeetingId(selectedMeeting.id)}
                        title="Buka Layar Proyektor QR Code"
                        aria-label="Perbesar QR Code pada layar proyektor"
                      >
                        <svg
                          viewBox={`0 0 ${selectedQrData.size} ${selectedQrData.size}`}
                          shapeRendering="crispEdges"
                          className="meetings-qr-thumb-svg"
                          aria-hidden="true"
                        >
                          <rect
                            width={selectedQrData.size}
                            height={selectedQrData.size}
                            fill="#ffffff"
                          />
                          <path d={selectedQrData.path} fill="#000000" />
                        </svg>
                      </button>
                    )}
                    <div className="meetings-organizer-code-info">
                      <span className="meetings-organizer-label">Kode Presensi Rapat</span>
                      <code className="meetings-inline-code">{selectedMeeting.checkin_code}</code>
                      <span className="meetings-organizer-url">{selectedCheckinUrl}</span>
                    </div>
                  </div>

                  <div className="meetings-organizer-actions">
                    <button
                      type="button"
                      className="primary"
                      onClick={() => setProjectorMeetingId(selectedMeeting.id)}
                    >
                      Proyeksikan QR Code
                    </button>
                    <button
                      type="button"
                      className="secondary"
                      onClick={() =>
                        handleCopyLink(selectedCheckinUrl, `inline-${selectedMeeting.id}`)
                      }
                    >
                      {copiedKey === `inline-${selectedMeeting.id}`
                        ? "✓ Tautan Disalin"
                        : "Salin Tautan Presensi"}
                    </button>
                    <button
                      type="button"
                      className={`secondary ${
                        selectedMeeting.checkin_open
                          ? "meetings-toggle-close"
                          : "meetings-toggle-open"
                      }`}
                      disabled={togglingCheckinId === selectedMeeting.id}
                      onClick={() => handleToggleCheckinOpen(selectedMeeting)}
                    >
                      {togglingCheckinId === selectedMeeting.id
                        ? "Memperbarui..."
                        : selectedMeeting.checkin_open
                          ? "Tutup Presensi"
                          : "Buka Presensi"}
                    </button>
                  </div>
                </section>
              )}

              {/* Bagian Notulensi & Tindak Lanjut */}
              <section className="meetings-section" aria-label="Notulensi dan tindak lanjut rapat">
                <div className="meetings-section-head">
                  <div>
                    <h3>Notulensi &amp; Tindak Lanjut</h3>
                    <p className="meetings-section-sub">
                      {selectedMeeting.can_manage
                        ? "Catat keputusan rapat, atur PIC tindak lanjut, lalu konversikan langsung ke Request Lintas Divisi."
                        : "Ringkasan keputusan rapat dan daftar tindak lanjut yang dapat langsung dijadikan Request Lintas Divisi."}
                    </p>
                  </div>
                  {selectedMeeting.can_manage && activeDraft.dirty && (
                    <span className="meetings-dirty-pill">Perubahan belum disimpan</span>
                  )}
                </div>

                {selectedMeeting.can_manage ? (
                  <div className="meetings-minutes-editor">
                    <div className="field">
                      <div className="meetings-label-row">
                        <label htmlFor={`minutes-${selectedMeeting.id}`}>Isi Notulensi Rapat</label>
                        <span className="meetings-char-count">
                          {activeDraft.minutesMd.length}/8000
                        </span>
                      </div>
                      <textarea
                        id={`minutes-${selectedMeeting.id}`}
                        rows={7}
                        maxLength={8000}
                        placeholder="Tuliskan poin pembahasan, keputusan final, risiko lapangan, dan catatan penting rapat..."
                        value={activeDraft.minutesMd}
                        onChange={(e) =>
                          updateDraft(selectedMeeting, (current) => ({
                            ...current,
                            minutesMd: e.target.value,
                            dirty: true,
                          }))
                        }
                      />
                    </div>

                    <div className="meetings-actions-box">
                      <div className="meetings-actions-head">
                        <h4>Daftar Tindak Lanjut ({activeDraft.actionItems.length}/40)</h4>
                      </div>

                      {activeDraft.actionItems.length > 0 ? (
                        <ul className="meetings-action-list">
                          {activeDraft.actionItems.map((item) => (
                            <li
                              key={item.id}
                              className={`meetings-action-item ${
                                item.done ? "meetings-action-done" : ""
                              }`}
                            >
                              <label className="meetings-action-check">
                                <input
                                  type="checkbox"
                                  checked={item.done}
                                  onChange={() =>
                                    handleToggleActionDone(selectedMeeting, item.id)
                                  }
                                />
                                <span className="meetings-action-text">{item.text}</span>
                              </label>

                              <div className="meetings-action-meta">
                                {item.owner && (
                                  <span className="meetings-action-chip">
                                    PIC: <strong>{item.owner}</strong>
                                  </span>
                                )}
                                {item.due_date && (
                                  <span className="meetings-action-chip meetings-action-due">
                                    Tenggat: {formatDueDateId(item.due_date)}
                                  </span>
                                )}
                              </div>

                              <div className="meetings-action-controls">
                                <RouteLink
                                  href={buildActionRequestHref(selectedMeeting, item)}
                                  className="meetings-convert-link"
                                >
                                  Jadikan Request Divisi ↗
                                </RouteLink>
                                <button
                                  type="button"
                                  className="meetings-action-delete"
                                  onClick={() =>
                                    handleDeleteActionItem(selectedMeeting, item.id)
                                  }
                                  aria-label={`Hapus tindak lanjut ${item.text}`}
                                >
                                  Hapus
                                </button>
                              </div>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="meetings-muted-empty">
                          Belum ada item tindak lanjut. Tambahkan aksi konkret beserta PIC di bawah.
                        </p>
                      )}

                      <div className="meetings-add-action">
                        <div className="meetings-add-action-fields">
                          <div className="field">
                            <label htmlFor="new-action-text">Teks Tindak Lanjut</label>
                            <input
                              id="new-action-text"
                              type="text"
                              maxLength={300}
                              placeholder="Mis. Buat poster publikasi jadwal Forda Jawa Timur"
                              value={newActionText}
                              onChange={(e) => setNewActionText(e.target.value)}
                              onKeyDown={(e) => {
                                if (e.key === "Enter") {
                                  e.preventDefault();
                                  handleAddActionItem(selectedMeeting);
                                }
                              }}
                            />
                          </div>
                          <div className="field">
                            <label htmlFor="new-action-owner">PIC</label>
                            <input
                              id="new-action-owner"
                              type="text"
                              maxLength={100}
                              placeholder="Mis. Kadiv PDD / Naufal"
                              value={newActionOwner}
                              onChange={(e) => setNewActionOwner(e.target.value)}
                            />
                          </div>
                          <div className="field">
                            <label htmlFor="new-action-due">Tenggat (Opsional)</label>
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
                          onClick={() => handleAddActionItem(selectedMeeting)}
                          disabled={!newActionText.trim() || activeDraft.actionItems.length >= 40}
                        >
                          + Tambah Tindak Lanjut
                        </button>
                      </div>
                    </div>

                    <div className="meetings-save-bar">
                      <button
                        type="button"
                        className="primary"
                        disabled={savingMinutesId === selectedMeeting.id}
                        onClick={() => handleSaveMinutes(selectedMeeting)}
                      >
                        {savingMinutesId === selectedMeeting.id
                          ? "Menyimpan Notulensi..."
                          : "Simpan Notulensi & Tindak Lanjut"}
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="meetings-minutes-readonly">
                    <div className="meetings-minutes-paper">
                      {selectedMeeting.minutes_md.trim() ? (
                        <p className="meetings-minutes-prose">{selectedMeeting.minutes_md}</p>
                      ) : (
                        <p className="meetings-muted-empty">
                          Notulensi untuk rapat ini belum dituliskan oleh pengelola rapat.
                        </p>
                      )}
                    </div>

                    <div className="meetings-actions-box">
                      <h4>Daftar Tindak Lanjut ({selectedMeeting.action_items.length})</h4>
                      {selectedMeeting.action_items.length > 0 ? (
                        <ul className="meetings-action-list">
                          {selectedMeeting.action_items.map((item) => (
                            <li
                              key={item.id}
                              className={`meetings-action-item ${
                                item.done ? "meetings-action-done" : ""
                              }`}
                            >
                              <div className="meetings-action-readonly-row">
                                <span
                                  className={`meetings-action-state ${
                                    item.done ? "meetings-action-state-done" : ""
                                  }`}
                                >
                                  {item.done ? "✓ Selesai" : "○ Terbuka"}
                                </span>
                                <span className="meetings-action-text">{item.text}</span>
                              </div>
                              <div className="meetings-action-meta">
                                {item.owner && (
                                  <span className="meetings-action-chip">
                                    PIC: <strong>{item.owner}</strong>
                                  </span>
                                )}
                                {item.due_date && (
                                  <span className="meetings-action-chip meetings-action-due">
                                    Tenggat: {formatDueDateId(item.due_date)}
                                  </span>
                                )}
                              </div>
                              <div className="meetings-action-controls">
                                <RouteLink
                                  href={buildActionRequestHref(selectedMeeting, item)}
                                  className="meetings-convert-link"
                                >
                                  Jadikan Request Divisi ↗
                                </RouteLink>
                              </div>
                            </li>
                          ))}
                        </ul>
                      ) : (
                        <p className="meetings-muted-empty">
                          Belum ada butir tindak lanjut yang dicatat untuk rapat ini.
                        </p>
                      )}
                    </div>
                  </div>
                )}
              </section>

              {/* Bagian Daftar Kehadiran Terverifikasi */}
              <section
                className="meetings-section"
                aria-label="Daftar kehadiran panitia terverifikasi"
              >
                <div className="meetings-section-head">
                  <div>
                    <h3>Daftar Kehadiran Terverifikasi</h3>
                    <p className="meetings-section-sub">
                      {selectedMeeting.attendance_count} panitia telah mencatat kehadiran dengan
                      akun ITS terverifikasi.
                    </p>
                  </div>
                </div>

                {selectedMeeting.attendees.length === 0 ? (
                  <p className="meetings-muted-empty">
                    Belum ada panitia yang melakukan check-in pada sesi rapat ini.
                  </p>
                ) : (
                  <ul className="meetings-attendee-list">
                    {selectedMeeting.attendees.map((attendee) => {
                      const isSelf = attendee.user_id === currentUserId;
                      return (
                        <li
                          key={attendee.user_id}
                          className={`meetings-attendee-row cv-auto ${
                            isSelf ? "meetings-attendee-self" : ""
                          }`}
                        >
                          <div className="meetings-attendee-main">
                            <div className="meetings-attendee-name-line">
                              <strong>{attendee.name}</strong>
                              <code className="meetings-attendee-nrp">@{attendee.username}</code>
                              {isSelf && <span className="meetings-self-badge">Anda</span>}
                            </div>
                            <div className="meetings-attendee-sub">
                              <span className="meetings-attendee-unit">
                                {attendee.unit_name ?? "Panitia ILITS 2028"}
                              </span>
                              {attendee.note && (
                                <span className="meetings-attendee-note">· {attendee.note}</span>
                              )}
                            </div>
                          </div>
                          <time
                            className="meetings-attendee-time"
                            dateTime={attendee.checked_in_at}
                          >
                            {formatCheckinTimeWib(attendee.checked_in_at)}
                          </time>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </section>
            </article>
          )}
        </section>
      )}

      {/* Modal Layar Proyektor QR Code */}
      {projectorMeeting && projectorCheckinUrl && projectorQrData && (
        <div
          className="meetings-projector-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setProjectorMeetingId(null);
            }
          }}
        >
          <div
            className="meetings-projector-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="qr-projector-title"
          >
            <div className="meetings-projector-top">
              <div className="meetings-projector-badges">
                <span className="meetings-eyebrow">Layar Proyektor Presensi</span>
                <span
                  className={`meetings-status-pill ${
                    projectorMeeting.checkin_open
                      ? "meetings-status-open"
                      : "meetings-status-closed"
                  }`}
                >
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
                {projectorMeeting.workspace_name} ·{" "}
                {formatMeetingTimeWib(projectorMeeting.starts_at)} ·{" "}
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
                  <rect
                    width={projectorQrData.size}
                    height={projectorQrData.size}
                    fill="#ffffff"
                  />
                  <path d={projectorQrData.path} fill="#000000" />
                </svg>
              </div>

              <div className="meetings-projector-code-panel">
                <span className="meetings-projector-code-label">
                  Pindai QR atau masukkan kode 6 karakter:
                </span>
                <code className="meetings-giant-code">{projectorMeeting.checkin_code}</code>
                <p className="meetings-projector-url">{projectorCheckinUrl}</p>

                <div className="meetings-projector-actions">
                  <button
                    type="button"
                    className="primary"
                    onClick={() =>
                      handleCopyLink(projectorCheckinUrl, `modal-${projectorMeeting.id}`)
                    }
                  >
                    {copiedKey === `modal-${projectorMeeting.id}`
                      ? "✓ Tautan Presensi Disalin"
                      : "Salin Tautan Presensi"}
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
                    onClick={() => refreshMeetings(projectorMeeting.id)}
                  >
                    {isRefreshing ? "Menyegarkan..." : "Segarkan Kehadiran"}
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Matriks Kesibukan Bolo (Penjadwalan Rapat/Asistensi Tanpa Bentrok Kuliah) */}
      <AvailabilityMatrixPanel initialMatrix={initialAvailability} />
    </div>
  );
}
