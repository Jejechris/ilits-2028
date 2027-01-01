"use client";

import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { SlideOverDrawer } from "@/components/ui/slide-over-drawer";
import { TabStrip, type TabStripOption } from "@/components/ui/tab-strip";
import { isOrgAdminPosition, orgUnitShortLabels, type OrgUnitType, type Position } from "@/modules/access/policy";
import {
  feedKindLabels,
  feedKinds,
  type FeedChannel,
  type FeedItem,
  type FeedKind,
  type GlobalFeedResponse,
} from "@/modules/feed/types";

const POS_LABEL_STORAGE_KEY = "ilits_feed_pos_label";
const INITIAL_VISIBLE_ACKS = 6;

type FilterTab = "UNREAD" | "ALL" | "GLOBAL" | "URGENT";

interface ComposerWorkspaceOption {
  id: string;
  name: string;
  unit_type: OrgUnitType | null;
  position: Position;
  isExecutive: boolean;
}

function isEmergencyKind(kind: FeedKind): boolean {
  return kind === "DELAY_ALERT" || kind === "WEATHER_PLAN_B";
}

function formatTimestamp(iso: string): string {
  try {
    return `${new Intl.DateTimeFormat("id-ID", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: "Asia/Jakarta",
    }).format(new Date(iso))} WIB`;
  } catch {
    return iso;
  }
}

function formatShortTime(iso: string): string {
  try {
    return `${new Intl.DateTimeFormat("id-ID", {
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "Asia/Jakarta",
    }).format(new Date(iso))} WIB`;
  } catch {
    return "";
  }
}

const deliveryStatusLabel: Record<string, string> = {
  SENT: "Terkirim",
  SKIPPED: "Dilewati",
  FAILED: "Gagal",
};

function buildWorkspaceOptions(data: GlobalFeedResponse): ComposerWorkspaceOption[] {
  const execIds = new Set(data.executive_workspaces.map((ws) => ws.id));
  const map = new Map<string, ComposerWorkspaceOption>();

  for (const ws of data.postable_workspaces) {
    map.set(ws.id, {
      id: ws.id,
      name: ws.name,
      unit_type: ws.unit_type,
      position: ws.position,
      isExecutive: execIds.has(ws.id) || ws.unit_type === "EXECUTIVE",
    });
  }

  for (const exec of data.executive_workspaces) {
    if (!map.has(exec.id)) {
      map.set(exec.id, {
        id: exec.id,
        name: exec.name,
        unit_type: "EXECUTIVE",
        position: "PO",
        isExecutive: true,
      });
    }
  }

  return Array.from(map.values());
}

export function AnnouncementsClient({
  initialData,
  currentUserId,
  whatsappConfigured,
  telegramConfigured,
}: {
  initialData: GlobalFeedResponse;
  currentUserId: string;
  whatsappConfigured: boolean;
  telegramConfigured: boolean;
}) {
  const [feedData, setFeedData] = useState<GlobalFeedResponse>(initialData);
  const initialUnreadCount = useMemo(
    () =>
      initialData.items.filter(
        (item) => !(item.acknowledgements ?? []).some((ack) => ack.user_id === currentUserId),
      ).length,
    [initialData.items, currentUserId],
  );
  const [activeTab, setActiveTab] = useState<FilterTab>(initialUnreadCount > 0 ? "UNREAD" : "ALL");
  const [searchQuery, setSearchQuery] = useState("");
  const deferredSearchQuery = useDeferredValue(searchQuery);
  const [reloading, setReloading] = useState(false);
  const [showSkeleton, setShowSkeleton] = useState(false);
  const [reloadError, setReloadError] = useState<string | null>(null);

  const workspaceOptions = useMemo(() => buildWorkspaceOptions(feedData), [feedData]);
  const workspaceById = useMemo(
    () => new Map(workspaceOptions.map((ws) => [ws.id, ws])),
    [workspaceOptions],
  );
  const primaryExecWorkspace = useMemo(
    () => workspaceOptions.find((ws) => ws.isExecutive) ?? null,
    [workspaceOptions],
  );
  const canPost = feedData.can_post_global || workspaceOptions.length > 0;

  // State composer di dalam SlideOverDrawer
  const [composerOpen, setComposerOpen] = useState(false);
  const [selectedWorkspaceId, setSelectedWorkspaceId] = useState<string>(() => {
    const initialOptions = buildWorkspaceOptions(initialData);
    const execOption = initialOptions.find((ws) => ws.isExecutive);
    return (initialData.can_post_global && execOption?.id) || initialOptions[0]?.id || "";
  });
  const [isGlobal, setIsGlobal] = useState<boolean>(() => {
    const initialOptions = buildWorkspaceOptions(initialData);
    return Boolean(initialData.can_post_global && initialOptions.some((ws) => ws.isExecutive));
  });
  const [kind, setKind] = useState<FeedKind>("ANNOUNCEMENT");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [sendWhatsapp, setSendWhatsapp] = useState(false);
  const [sendTelegram, setSendTelegram] = useState(false);
  const [whatsappTarget, setWhatsappTarget] = useState("");
  const [telegramChatId, setTelegramChatId] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [notice, setNotice] = useState<{ kind: "success" | "error"; text: string } | null>(null);
  const requestIdRef = useRef<string | null>(null);

  const [posLabel, setPosLabel] = useState("");
  const [ackingIds, setAckingIds] = useState<Set<string>>(() => new Set());
  const [ackFeedback, setAckFeedback] = useState<{ kind: "success" | "error"; text: string } | null>(null);
  const [expandedAckItems, setExpandedAckItems] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    try {
      const saved = window.sessionStorage.getItem(POS_LABEL_STORAGE_KEY);
      if (saved) setPosLabel(saved);
    } catch {
      // Abaikan jika sessionStorage tidak tersedia.
    }
  }, []);

  const selectedWorkspace = useMemo(
    () => workspaceById.get(selectedWorkspaceId) ?? workspaceOptions[0] ?? null,
    [workspaceById, workspaceOptions, selectedWorkspaceId],
  );
  const canOverrideTarget = selectedWorkspace ? isOrgAdminPosition(selectedWorkspace.position) : false;

  function handlePosLabelChange(value: string) {
    setPosLabel(value);
    try {
      if (value) {
        window.sessionStorage.setItem(POS_LABEL_STORAGE_KEY, value);
      } else {
        window.sessionStorage.removeItem(POS_LABEL_STORAGE_KEY);
      }
    } catch {
      // Abaikan jika sessionStorage tidak tersedia.
    }
  }

  function handleWorkspaceChange(nextWorkspaceId: string) {
    setSelectedWorkspaceId(nextWorkspaceId);
    const nextWorkspace = workspaceById.get(nextWorkspaceId);
    if (feedData.can_post_global) {
      setIsGlobal(Boolean(nextWorkspace?.isExecutive));
    } else {
      setIsGlobal(false);
    }
    if (!nextWorkspace || !isOrgAdminPosition(nextWorkspace.position)) {
      setWhatsappTarget("");
      setTelegramChatId("");
    }
  }

  function handleToggleGlobal(checked: boolean) {
    setIsGlobal(checked);
    if (checked && primaryExecWorkspace && !selectedWorkspace?.isExecutive) {
      setSelectedWorkspaceId(primaryExecWorkspace.id);
    }
  }

  function openComposer(preset?: { kind: FeedKind; title: string; body: string }) {
    if (!selectedWorkspaceId && workspaceOptions.length > 0) {
      const defaultWs = (feedData.can_post_global && primaryExecWorkspace) || workspaceOptions[0];
      setSelectedWorkspaceId(defaultWs.id);
      setIsGlobal(Boolean(feedData.can_post_global && defaultWs.isExecutive));
    }
    if (preset) {
      setKind(preset.kind);
      setTitle(preset.title);
      setBody(preset.body);
    }
    setNotice(null);
    setComposerOpen(true);
  }

  async function refreshFeed(options?: { silent?: boolean; withSkeleton?: boolean }): Promise<boolean> {
    setReloading(true);
    if (options?.withSkeleton) setShowSkeleton(true);
    if (!options?.silent) setReloadError(null);

    try {
      const res = await fetch("/api/announcements", { cache: "no-store" });
      if (!res.ok) {
        const payload = (await res.json().catch(() => ({}))) as { error?: string };
        if (!options?.silent) {
          setReloadError(payload.error || "Pengumuman panitia belum dapat dimuat ulang.");
        }
        return false;
      }
      const payload = (await res.json().catch(() => null)) as GlobalFeedResponse | null;
      if (payload && Array.isArray(payload.items)) {
        setFeedData(payload);
      }
      setReloadError(null);
      return true;
    } catch {
      if (!options?.silent) {
        setReloadError("Koneksi gagal saat memuat ulang pengumuman.");
      }
      return false;
    } finally {
      setReloading(false);
      setShowSkeleton(false);
    }
  }

  async function handleAcknowledge(itemId: string) {
    if (ackingIds.has(itemId)) return;
    setAckFeedback(null);
    setAckingIds((prev) => {
      const next = new Set(prev);
      next.add(itemId);
      return next;
    });

    let ackSucceeded = false;
    try {
      const res = await fetch(`/api/announcements/${itemId}/ack`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ posLabel: posLabel.trim() || null }),
      });
      const payload = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setAckFeedback({ kind: "error", text: payload.error || "Konfirmasi baca gagal dicatat." });
      } else {
        ackSucceeded = true;
        setAckFeedback({
          kind: "success",
          text: posLabel.trim()
            ? `Konfirmasi baca tercatat untuk "${posLabel.trim()}".`
            : "Konfirmasi baca pengumuman berhasil tercatat.",
        });
      }
    } catch {
      setAckFeedback({ kind: "error", text: "Koneksi gagal saat mencatat konfirmasi baca." });
    } finally {
      setAckingIds((prev) => {
        const next = new Set(prev);
        next.delete(itemId);
        return next;
      });
    }

    if (ackSucceeded) {
      const refreshed = await refreshFeed({ silent: true });
      if (!refreshed) {
        setReloadError("Konfirmasi sudah tercatat, namun daftar gagal disegarkan otomatis. Klik Muat ulang.");
      }
    }
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const targetWorkspaceId = selectedWorkspace?.id ?? "";
    if (!targetWorkspaceId) {
      setNotice({ kind: "error", text: "Pilih unit asal pengumuman terlebih dahulu." });
      return;
    }

    setNotice(null);
    setSubmitting(true);

    const channels: FeedChannel[] = [];
    if (sendWhatsapp) channels.push("WHATSAPP");
    if (sendTelegram) channels.push("TELEGRAM");

    requestIdRef.current ??= crypto.randomUUID();
    let publishSucceeded = false;

    try {
      const response = await fetch("/api/announcements", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          workspaceId: targetWorkspaceId,
          kind,
          title,
          body,
          isGlobal: feedData.can_post_global ? isGlobal : false,
          channels,
          whatsappTarget: canOverrideTarget && whatsappTarget.trim() ? whatsappTarget.trim() : undefined,
          telegramChatId: canOverrideTarget && telegramChatId.trim() ? telegramChatId.trim() : undefined,
          requestId: requestIdRef.current,
        }),
      });

      const payload = (await response.json().catch(() => ({}))) as {
        error?: string;
        deliveries?: Array<{ channel: string; status: string; detail: string }>;
      };

      if (!response.ok) {
        setNotice({ kind: "error", text: payload.error || "Pengumuman gagal diterbitkan." });
      } else {
        publishSucceeded = true;
        requestIdRef.current = null;
        const deliverySummary = (payload.deliveries ?? [])
          .map((item) => `${item.channel}: ${deliveryStatusLabel[item.status] ?? item.status}`)
          .join(", ");
        const publishedAsGlobal = feedData.can_post_global && isGlobal;
        setKind("ANNOUNCEMENT");
        setTitle("");
        setBody("");
        setSendWhatsapp(false);
        setSendTelegram(false);
        setWhatsappTarget("");
        setTelegramChatId("");
        setComposerOpen(false);
        setActiveTab("ALL");
        setNotice({
          kind: "success",
          text: deliverySummary
            ? `${publishedAsGlobal ? "Pengumuman Pusat" : "Pengumuman unit"} diterbitkan. Status notifikasi: ${deliverySummary}.`
            : `${publishedAsGlobal ? "Pengumuman Pusat berhasil disiarkan ke seluruh panitia." : "Pengumuman unit berhasil diterbitkan."}`,
        });
      }
    } catch {
      setNotice({ kind: "error", text: "Koneksi gagal saat menerbitkan pengumuman." });
    } finally {
      setSubmitting(false);
    }

    if (publishSucceeded) {
      await refreshFeed({ silent: true });
    }
  }

  function toggleExpandedAcks(itemId: string) {
    setExpandedAckItems((prev) => {
      const next = new Set(prev);
      if (next.has(itemId)) next.delete(itemId);
      else next.add(itemId);
      return next;
    });
  }

  const items = feedData.items;
  const counts = useMemo(() => {
    let global = 0;
    let urgent = 0;
    let unread = 0;
    for (const item of items) {
      if (item.is_global) global += 1;
      if (isEmergencyKind(item.kind)) urgent += 1;
      if (!(item.acknowledgements ?? []).some((ack) => ack.user_id === currentUserId)) {
        unread += 1;
      }
    }
    return { all: items.length, global, urgent, unread };
  }, [items, currentUserId]);

  const filterTabs: TabStripOption<FilterTab>[] = useMemo(
    () => [
      { id: "UNREAD", label: "Belum Dibaca", badge: counts.unread, urgent: counts.unread > 0 },
      { id: "ALL", label: "Semua", badge: counts.all },
      { id: "GLOBAL", label: "Pusat", badge: counts.global },
      ...(counts.urgent > 0
        ? [{ id: "URGENT" as const, label: "Darurat", badge: counts.urgent, urgent: true }]
        : []),
    ],
    [counts],
  );

  const normalizedQuery = deferredSearchQuery.trim().toLowerCase();
  const visibleItems = useMemo(() => {
    return items.filter((item) => {
      if (activeTab === "UNREAD") {
        const read = (item.acknowledgements ?? []).some((ack) => ack.user_id === currentUserId);
        if (read) return false;
      }
      if (activeTab === "GLOBAL" && !item.is_global) return false;
      if (activeTab === "URGENT" && !isEmergencyKind(item.kind)) return false;

      if (!normalizedQuery) return true;
      const haystack = [
        item.title,
        item.body,
        item.author,
        item.workspace_name ?? "",
        item.sub_event ?? "",
        feedKindLabels[item.kind],
      ]
        .join(" ")
        .toLowerCase();
      return haystack.includes(normalizedQuery);
    });
  }, [items, activeTab, currentUserId, normalizedQuery]);

  return (
    <div className="ann-layout">
      {/* Toolbar 1-baris tenang: Filter Belum Dibaca / Semua + Primary CTA */}
      <section className="ann-toolbar" aria-label="Filter dan pencarian pengumuman">
        <div className="ann-toolbar-top">
          <TabStrip
            ariaLabel="Filter status baca pengumuman"
            tabs={filterTabs}
            activeId={activeTab}
            onChange={setActiveTab}
          />

          <div className="ann-toolbar-actions">
            <button
              type="button"
              className="secondary ann-refresh-btn"
              disabled={reloading}
              onClick={() => refreshFeed({ withSkeleton: true })}
            >
              {reloading ? "Memuat..." : "Muat ulang"}
            </button>
            {canPost && (
              <button
                type="button"
                className="primary ann-compose-btn"
                onClick={() => openComposer()}
              >
                + Buat Pengumuman
              </button>
            )}
          </div>
        </div>

        <div className="ann-toolbar-bottom">
          <div className="ann-search-wrap">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <circle cx="11" cy="11" r="7" />
              <path d="m20 20-3.5-3.5" />
            </svg>
            <label htmlFor="ann-search-input" className="sr-only">Cari pengumuman</label>
            <input
              id="ann-search-input"
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Cari judul, isi, penulis, atau nama unit..."
            />
            {searchQuery && (
              <button
                type="button"
                className="ann-search-clear"
                aria-label="Bersihkan pencarian"
                onClick={() => setSearchQuery("")}
              >
                ×
              </button>
            )}
          </div>

          <div className="ann-pos-inline">
            <label htmlFor="ann-pos-label">Pos / Unit Anda</label>
            <input
              id="ann-pos-label"
              value={posLabel}
              onChange={(e) => handlePosLabelChange(e.target.value)}
              maxLength={80}
              placeholder="Opsional, mis. Pos Gerbang Barat"
            />
          </div>
        </div>
      </section>

      {notice && !composerOpen && (
        <p
          className={`notice ${notice.kind === "error" ? "notice-error" : "notice-success"}`}
          role={notice.kind === "error" ? "alert" : "status"}
        >
          {notice.text}
        </p>
      )}

      {reloadError && <p className="notice notice-error" role="alert">{reloadError}</p>}

      {ackFeedback && (
        <p
          className={`notice ${ackFeedback.kind === "error" ? "notice-error" : "notice-success"}`}
          role={ackFeedback.kind === "error" ? "alert" : "status"}
        >
          {ackFeedback.text}
        </p>
      )}

      {/* Daftar Pengumuman */}
      <section aria-labelledby="ann-stream-heading" className="ann-stream" aria-busy={showSkeleton}>
        <h2 id="ann-stream-heading" className="sr-only">Daftar pengumuman panitia</h2>

        {showSkeleton ? (
          <div className="ann-skeleton-list" aria-label="Memuat daftar pengumuman">
            {[0, 1, 2].map((idx) => (
              <div key={idx} className="ann-skeleton-card">
                <div className="ann-skeleton-pills">
                  <span className="skeleton-bar ann-skel-pill-lg" />
                  <span className="skeleton-bar ann-skel-pill-sm" />
                </div>
                <span className="skeleton-bar skeleton-bar-lg" />
                <span className="skeleton-bar ann-skel-body" />
              </div>
            ))}
          </div>
        ) : visibleItems.length === 0 ? (
          <div className="ann-empty-card">
            <h3>
              {activeTab === "UNREAD" && items.length > 0
                ? "Semua pengumuman sudah kamu konfirmasi ✓"
                : items.length === 0
                  ? "Belum ada pengumuman panitia"
                  : "Tidak ada pengumuman yang cocok"}
            </h3>
            <p>
              {activeTab === "UNREAD" && items.length > 0
                ? "Tidak ada arahan yang tertinggal. Buka tab Semua untuk melihat arsip pengumuman."
                : "Pengumuman resmi PO/BPH maupun unit panitia akan tampil di papan ini."}
            </p>
            <div className="ann-empty-actions">
              {activeTab !== "ALL" || searchQuery ? (
                <button
                  type="button"
                  className="secondary"
                  onClick={() => {
                    setActiveTab("ALL");
                    setSearchQuery("");
                  }}
                >
                  Lihat Semua Pengumuman
                </button>
              ) : null}
              {canPost && items.length === 0 && (
                <button type="button" className="primary" onClick={() => openComposer()}>
                  + Buat Pengumuman
                </button>
              )}
            </div>
          </div>
        ) : (
          <ol className="ann-list">
            {visibleItems.map((item: FeedItem) => {
              const acks = item.acknowledgements ?? [];
              const myAck = acks.find((ack) => ack.user_id === currentUserId);
              const isEmergency = isEmergencyKind(item.kind);
              const isGlobalItem = Boolean(item.is_global);
              const isAcking = ackingIds.has(item.id);
              const acksExpanded = expandedAckItems.has(item.id);
              const shownAcks = acksExpanded ? acks : acks.slice(0, INITIAL_VISIBLE_ACKS);
              const hiddenAckCount = acks.length - shownAcks.length;

              const cardClass = [
                "ann-card",
                "cv-auto",
                isGlobalItem ? "ann-card-global" : "ann-card-unit",
                isEmergency ? "ann-card-urgent" : "",
              ]
                .filter(Boolean)
                .join(" ");

              return (
                <li key={item.id} className={cardClass}>
                  <div className="ann-card-meta">
                    {isGlobalItem ? (
                      <span className="ann-scope-global">Pusat · Semua Panitia</span>
                    ) : (
                      <span className="ann-scope-unit" data-unit={item.unit_type ?? "ORGANISASI"}>
                        {item.workspace_name || "Unit Panitia"}
                      </span>
                    )}
                    <span className={`ann-kind-badge ann-kind-${item.kind.toLowerCase()}`}>
                      {feedKindLabels[item.kind]}
                    </span>
                    {item.sub_event && <span className="ann-subevent-chip">{item.sub_event}</span>}
                    <time className="ann-timestamp" dateTime={item.created_at}>
                      {formatTimestamp(item.created_at)}
                    </time>
                  </div>

                  <div className="ann-card-body-wrap">
                    <h3 className="ann-card-title">{item.title}</h3>
                    <p className="ann-card-body">{item.body}</p>
                    <p className="ann-card-author">
                      Oleh <strong>{item.author}</strong>
                      {isGlobalItem && item.workspace_name ? ` · ${item.workspace_name}` : ""}
                    </p>
                  </div>

                  <div className="ann-ack-bar">
                    <div className="ann-ack-summary">
                      <span className={acks.length > 0 ? "ann-ack-count ann-ack-count-active" : "ann-ack-count"}>
                        {acks.length > 0
                          ? `${acks.length} panitia sudah konfirmasi`
                          : isEmergency
                            ? "Menunggu konfirmasi pos lapangan"
                            : "Belum ada konfirmasi baca"}
                      </span>
                      {myAck && (
                        <span className="ann-my-ack-note">
                          Terkonfirmasi {myAck.pos_label ? `(${myAck.pos_label}) ` : ""}pukul{" "}
                          {formatShortTime(myAck.acknowledged_at)}
                        </span>
                      )}
                    </div>

                    <button
                      type="button"
                      className={
                        myAck
                          ? "secondary ann-ack-btn ann-ack-done"
                          : isEmergency
                            ? "primary ann-ack-btn ann-ack-urgent"
                            : "primary ann-ack-btn"
                      }
                      disabled={isAcking}
                      onClick={() => handleAcknowledge(item.id)}
                    >
                      {isAcking
                        ? "Mencatat..."
                        : myAck
                          ? "✓ Sudah dikonfirmasi"
                          : isEmergency
                            ? "Konfirmasi Pos Terima"
                            : "Konfirmasi dibaca"}
                    </button>
                  </div>

                  {acks.length > 0 && (
                    <div className="ann-ack-list-wrap">
                      <ul className="ann-ack-list" aria-label="Panitia yang sudah mengonfirmasi">
                        {shownAcks.map((ack) => (
                          <li
                            key={ack.user_id}
                            className={ack.user_id === currentUserId ? "ann-ack-chip ann-ack-chip-self" : "ann-ack-chip"}
                          >
                            <strong>{ack.actor}</strong>
                            {ack.pos_label && <span> · {ack.pos_label}</span>}
                            <small> ({formatShortTime(ack.acknowledged_at)})</small>
                          </li>
                        ))}
                      </ul>
                      {(hiddenAckCount > 0 || acksExpanded) && acks.length > INITIAL_VISIBLE_ACKS && (
                        <button
                          type="button"
                          className="inline-link-button ann-ack-toggle"
                          onClick={() => toggleExpandedAcks(item.id)}
                        >
                          {acksExpanded ? "Ringkas daftar" : `Lihat ${hiddenAckCount} lainnya`}
                        </button>
                      )}
                    </div>
                  )}

                  {item.deliveries.length > 0 && (
                    <details className="ann-deliveries-details">
                      <summary>Log kirim notifikasi ({item.deliveries.length})</summary>
                      <ul className="ann-deliveries" aria-label="Riwayat notifikasi searah">
                        {item.deliveries.map((delivery) => (
                          <li key={delivery.id}>
                            <strong>{delivery.channel}</strong>: {deliveryStatusLabel[delivery.status] ?? delivery.status}
                            {delivery.detail ? ` — ${delivery.detail}` : ""}
                          </li>
                        ))}
                      </ul>
                    </details>
                  )}
                </li>
              );
            })}
          </ol>
        )}
      </section>

      {/* SlideOverDrawer Composer Pengumuman Baru */}
      <SlideOverDrawer
        open={canPost && composerOpen}
        onClose={() => setComposerOpen(false)}
        kicker="Kanal Resmi · Fan-out Searah"
        title="Buat Pengumuman Baru"
        subtitle="Siarkan arahan pusat atau pembaruan unit dengan opsi notifikasi WA/Telegram searah."
      >
        <div className="ann-presets" role="group" aria-label="Preset pesan cepat">
          <button
            type="button"
            className="secondary ann-preset-btn"
            onClick={() =>
              openComposer({
                kind: "DELAY_ALERT",
                title: "Alert keterlambatan sesi",
                body: "Perhatian tim lapangan: terdapat pergeseran rundown selama [X] menit. Mohon sesuaikan kesiapan pos dan klik konfirmasi dibaca.",
              })
            }
          >
            Preset: Delay Sesi
          </button>
          <button
            type="button"
            className="secondary ann-preset-btn"
            onClick={() =>
              openComposer({
                kind: "WEATHER_PLAN_B",
                title: "Aktivasi Plan B cuaca",
                body: "Potensi hujan terdeteksi di area outdoor. Seluruh pos lapangan menyiapkan transisi ke lokasi cadangan sesuai SOP.",
              })
            }
          >
            Preset: Plan B Cuaca
          </button>
          <button
            type="button"
            className="secondary ann-preset-btn"
            onClick={() =>
              openComposer({
                kind: "ANNOUNCEMENT",
                title: "Briefing panitia menyeluruh",
                body: "Seluruh panitia wajib berkumpul tepat waktu sesuai jadwal briefing. Mohon konfirmasi telah membaca pengumuman ini.",
              })
            }
          >
            Preset: Briefing
          </button>
        </div>

        <form onSubmit={handleSubmit} className="ann-form">
          {notice && (
            <p
              className={`notice ${notice.kind === "error" ? "notice-error" : "notice-success"}`}
              role={notice.kind === "error" ? "alert" : "status"}
            >
              {notice.text}
            </p>
          )}

          <div className="ann-form-row">
            <div className="field">
              <label htmlFor="ann-workspace">Unit asal pengumuman</label>
              <select
                id="ann-workspace"
                value={selectedWorkspace?.id ?? ""}
                onChange={(e) => handleWorkspaceChange(e.target.value)}
                required
              >
                {workspaceOptions.map((ws) => {
                  const unitTag = ws.unit_type ? orgUnitShortLabels[ws.unit_type] : "Organisasi";
                  return (
                    <option key={ws.id} value={ws.id}>
                      {unitTag} — {ws.name}
                    </option>
                  );
                })}
              </select>
            </div>

            <div className="field">
              <label htmlFor="ann-kind">Jenis pengumuman</label>
              <select
                id="ann-kind"
                value={kind}
                onChange={(e) => setKind(e.target.value as FeedKind)}
              >
                {feedKinds.map((option) => (
                  <option key={option} value={option}>
                    {feedKindLabels[option]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {feedData.can_post_global && (
            <div className={isGlobal ? "ann-global-option ann-global-option-active" : "ann-global-option"}>
              <label className="ann-check">
                <input
                  type="checkbox"
                  checked={isGlobal}
                  onChange={(e) => handleToggleGlobal(e.target.checked)}
                />
                <span>Siarkan ke seluruh panitia (Pengumuman Pusat)</span>
              </label>
              <p className="field-hint">
                {isGlobal
                  ? "Tampil dengan lencana Pusat · Semua Panitia untuk seluruh divisi dan Staff."
                  : "Nonaktif — hanya tampil untuk anggota pada unit asal yang dipilih."}
              </p>
            </div>
          )}

          <div className="field">
            <div className="ann-label-row">
              <label htmlFor="ann-title">Judul</label>
              <span className="ann-char-count">{title.length}/120</span>
            </div>
            <input
              id="ann-title"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              required
              maxLength={120}
              placeholder="Mis. Jadwal gladi bersih & briefing seluruh panitia"
            />
          </div>

          <div className="field">
            <div className="ann-label-row">
              <label htmlFor="ann-body">Isi pengumuman</label>
              <span className="ann-char-count">{body.length}/2000</span>
            </div>
            <textarea
              id="ann-body"
              value={body}
              onChange={(e) => setBody(e.target.value)}
              required
              rows={4}
              maxLength={2000}
              placeholder="Tulis arahan ringkas, jelas, dan langsung bisa ditindaklanjuti panitia..."
            />
          </div>

          <fieldset className="ann-fanout">
            <legend>Notifikasi searah (opsional)</legend>
            <label className="ann-check">
              <input
                type="checkbox"
                checked={sendWhatsapp}
                onChange={(e) => setSendWhatsapp(e.target.checked)}
              />
              <span>
                WhatsApp (Fonnte)
                {!whatsappConfigured && <small className="field-hint"> — belum dikonfigurasi</small>}
              </span>
            </label>
            {sendWhatsapp && canOverrideTarget && (
              <div className="field">
                <label htmlFor="ann-wa-target">Target WA kustom (opsional)</label>
                <input
                  id="ann-wa-target"
                  value={whatsappTarget}
                  onChange={(e) => setWhatsappTarget(e.target.value)}
                  maxLength={64}
                  placeholder="0812... atau 120363...@g.us"
                />
              </div>
            )}

            <label className="ann-check">
              <input
                type="checkbox"
                checked={sendTelegram}
                onChange={(e) => setSendTelegram(e.target.checked)}
              />
              <span>
                Telegram Bot API
                {!telegramConfigured && <small className="field-hint"> — belum dikonfigurasi</small>}
              </span>
            </label>
            {sendTelegram && canOverrideTarget && (
              <div className="field">
                <label htmlFor="ann-tg-target">Chat ID Telegram kustom (opsional)</label>
                <input
                  id="ann-tg-target"
                  value={telegramChatId}
                  onChange={(e) => setTelegramChatId(e.target.value)}
                  maxLength={24}
                  placeholder="-100..."
                />
              </div>
            )}
          </fieldset>

          <div className="ann-form-actions">
            <button type="submit" className="primary" disabled={submitting}>
              {submitting
                ? "Menerbitkan..."
                : feedData.can_post_global && isGlobal
                  ? "Siarkan Pengumuman Pusat"
                  : "Terbitkan Pengumuman"}
            </button>
            <button
              type="button"
              className="secondary"
              disabled={submitting}
              onClick={() => setComposerOpen(false)}
            >
              Batal
            </button>
          </div>
        </form>
      </SlideOverDrawer>
    </div>
  );
}
