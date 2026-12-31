"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { feedKindLabels, feedKinds, type FeedChannel, type FeedItem, type FeedKind } from "@/modules/feed/types";

const POS_LABEL_STORAGE_KEY = "ilits_feed_pos_label";

function isEmergencyKind(kind: FeedKind): boolean {
  return kind === "DELAY_ALERT" || kind === "WEATHER_PLAN_B";
}

function formatTimestamp(iso: string): string {
  try {
    return new Intl.DateTimeFormat("id-ID", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone: "Asia/Jakarta",
    }).format(new Date(iso)) + " WIB";
  } catch {
    return iso;
  }
}

function formatShortTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat("id-ID", {
      hour: "2-digit",
      minute: "2-digit",
      timeZone: "Asia/Jakarta",
    }).format(new Date(iso)) + " WIB";
  } catch {
    return "";
  }
}

const deliveryStatusLabel: Record<string, string> = {
  SENT: "Terkirim",
  SKIPPED: "Dilewati",
  FAILED: "Gagal",
};

export function FeedClient({
  workspaceId,
  currentUserId,
  initialItems,
  subEvents,
  canPost,
  canPostGlobal = false,
  canAck,
  whatsappConfigured,
  telegramConfigured,
}: {
  workspaceId: string;
  currentUserId: string;
  initialItems: FeedItem[];
  subEvents: Array<{ id: string; name: string }>;
  canPost: boolean;
  canPostGlobal?: boolean;
  canAck: boolean;
  whatsappConfigured: boolean;
  telegramConfigured: boolean;
}) {
  const [items, setItems] = useState<FeedItem[]>(initialItems);
  const [composerOpen, setComposerOpen] = useState(false);
  const [filterMode, setFilterMode] = useState<"ALL" | "URGENT">("ALL");
  const [kind, setKind] = useState<FeedKind>("ANNOUNCEMENT");
  const [subEventId, setSubEventId] = useState("");
  const [isGlobal, setIsGlobal] = useState(false);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [sendWhatsapp, setSendWhatsapp] = useState(false);
  const [sendTelegram, setSendTelegram] = useState(false);
  const [whatsappTarget, setWhatsappTarget] = useState("");
  const [telegramChatId, setTelegramChatId] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [reloading, setReloading] = useState(false);
  const [reloadError, setReloadError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ kind: "success" | "error"; text: string } | null>(null);
  const requestIdRef = useRef<string | null>(null);

  // Label pos lapangan agar panitia cukup isi sekali lalu klik konfirmasi 1 ketukan pada setiap alert.
  const [posLabel, setPosLabel] = useState("");
  const [ackingIds, setAckingIds] = useState<Set<string>>(() => new Set());
  const [ackFeedback, setAckFeedback] = useState<{ kind: "success" | "error"; text: string } | null>(null);

  useEffect(() => {
    try {
      const saved = window.sessionStorage.getItem(POS_LABEL_STORAGE_KEY);
      if (saved) setPosLabel(saved);
    } catch {
      // Abaikan jika sessionStorage tidak tersedia.
    }
  }, []);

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

  function openPreset(presetKind: FeedKind, presetTitle: string, presetBody: string) {
    setKind(presetKind);
    setTitle(presetTitle);
    setBody(presetBody);
    setNotice(null);
    setComposerOpen(true);
  }

  async function refreshItems(options?: { silent?: boolean }): Promise<boolean> {
    setReloading(true);
    if (!options?.silent) setReloadError(null);
    try {
      const res = await fetch(`/api/workspaces/${workspaceId}/feed`, { cache: "no-store" });
      if (!res.ok) {
        const payload = (await res.json().catch(() => ({}))) as { error?: string };
        if (!options?.silent) {
          setReloadError(payload.error || "Linimasa belum dapat dimuat ulang.");
        }
        return false;
      }
      const payload = (await res.json().catch(() => ({}))) as { items?: FeedItem[] };
      if (payload.items) setItems(payload.items);
      setReloadError(null);
      return true;
    } catch {
      if (!options?.silent) {
        setReloadError("Koneksi gagal saat memuat ulang linimasa.");
      }
      return false;
    } finally {
      setReloading(false);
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
      const res = await fetch(`/api/workspaces/${workspaceId}/feed/${itemId}/ack`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ posLabel: posLabel.trim() || null }),
      });
      const payload = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setAckFeedback({ kind: "error", text: payload.error || "Konfirmasi gagal dicatat." });
      } else {
        ackSucceeded = true;
        setAckFeedback({
          kind: "success",
          text: posLabel.trim()
            ? `Konfirmasi tercatat atas nama pos "${posLabel.trim()}".`
            : "Konfirmasi penerimaan pengumuman tercatat.",
        });
      }
    } catch {
      setAckFeedback({ kind: "error", text: "Koneksi gagal saat mencatat konfirmasi pos." });
    } finally {
      setAckingIds((prev) => {
        const next = new Set(prev);
        next.delete(itemId);
        return next;
      });
    }

    if (ackSucceeded) {
      try {
        const refreshed = await refreshItems({ silent: true });
        if (!refreshed) {
          setReloadError("Konfirmasi sudah tercatat, namun linimasa gagal disegarkan otomatis. Klik Muat ulang.");
        }
      } catch {
        setReloadError("Konfirmasi sudah tercatat, namun linimasa gagal disegarkan otomatis. Klik Muat ulang.");
      }
    }
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setNotice(null);
    setSubmitting(true);

    const channels: FeedChannel[] = [];
    if (sendWhatsapp) channels.push("WHATSAPP");
    if (sendTelegram) channels.push("TELEGRAM");

    requestIdRef.current ??= crypto.randomUUID();
    let publishSucceeded = false;

    try {
      const response = await fetch(`/api/workspaces/${workspaceId}/feed`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind,
          title,
          body,
          subEventId: isGlobal ? null : (subEventId || null),
          isGlobal: canPostGlobal ? isGlobal : false,
          channels,
          whatsappTarget: whatsappTarget.trim() || undefined,
          telegramChatId: telegramChatId.trim() || undefined,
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
        setKind("ANNOUNCEMENT");
        setSubEventId("");
        setIsGlobal(false);
        setTitle("");
        setBody("");
        setSendWhatsapp(false);
        setSendTelegram(false);
        setWhatsappTarget("");
        setTelegramChatId("");
        setComposerOpen(false);
        setNotice({
          kind: "success",
          text: deliverySummary
            ? `Pengumuman diterbitkan. Status notifikasi: ${deliverySummary}.`
            : "Pengumuman berhasil diterbitkan di papan feed.",
        });
      }
    } catch {
      setNotice({ kind: "error", text: "Koneksi gagal saat menerbitkan pengumuman." });
    } finally {
      setSubmitting(false);
    }

    if (publishSucceeded) {
      try {
        const refreshed = await refreshItems({ silent: true });
        if (!refreshed) {
          setReloadError("Pengumuman sudah diterbitkan, namun linimasa gagal disegarkan otomatis. Klik Muat ulang.");
        }
      } catch {
        setReloadError("Pengumuman sudah diterbitkan, namun linimasa gagal disegarkan otomatis. Klik Muat ulang.");
      }
    }
  }

  const urgentCount = useMemo(
    () => items.filter((item) => isEmergencyKind(item.kind)).length,
    [items],
  );
  const visibleItems = useMemo(
    () => (filterMode === "URGENT" ? items.filter((item) => isEmergencyKind(item.kind)) : items),
    [filterMode, items],
  );

  const presetButtons = (
    <div className="feed-presets" role="group" aria-label="Preset pesan cepat">
      <button
        type="button"
        className="secondary feed-preset-btn"
        onClick={() =>
          openPreset(
            "DELAY_ALERT",
            "Alert keterlambatan sesi",
            "Perhatian tim lapangan: terdapat pergeseran rundown selama [X] menit. Mohon sesuaikan kesiapan pos dan klik konfirmasi terima.",
          )
        }
      >
        Preset: Alert keterlambatan
      </button>
      <button
        type="button"
        className="secondary feed-preset-btn"
        onClick={() =>
          openPreset(
            "WEATHER_PLAN_B",
            "Aktivasi Plan B cuaca",
            "Potensi hujan terdeteksi di area outdoor. Seluruh pos lapangan menyiapkan transisi ke lokasi cadangan sesuai SOP dan klik konfirmasi terima.",
          )
        }
      >
        Preset: Plan B cuaca
      </button>
      <button
        type="button"
        className="secondary feed-preset-btn"
        onClick={() =>
          openPreset(
            "POS_CHECKIN",
            "Laporan check-in pos siap",
            "Pos [Nama Pos] telah siap beroperasi. Perlengkapan, banner, dan PIC lapangan sudah standby.",
          )
        }
      >
        Preset: Check-in pos
      </button>
    </div>
  );

  return (
    <div className="feed-layout">
      {canPost && (
        <section
          aria-labelledby="feed-compose-heading"
          className={composerOpen ? "feed-card" : "feed-compose-strip"}
        >
          {!composerOpen ? (
            <>
              <h2 id="feed-compose-heading" className="sr-only">Terbitkan pengumuman</h2>
              <div className="feed-compose-triggers">
                <button
                  type="button"
                  className="primary"
                  aria-expanded={false}
                  onClick={() => setComposerOpen(true)}
                >
                  + Terbitkan pengumuman
                </button>
                {presetButtons}
              </div>
              {notice && (
                <p
                  className={`notice ${notice.kind === "error" ? "notice-error" : "notice-success"}`}
                  role={notice.kind === "error" ? "alert" : "status"}
                >
                  {notice.text}
                </p>
              )}
            </>
          ) : (
            <>
              <div className="feed-list-head">
                <div>
                  <h2 id="feed-compose-heading">Terbitkan pengumuman</h2>
                  <p className="field-hint">
                    Satu sumber kebenaran pengumuman. Fan-out ke WhatsApp/Telegram bersifat searah (notifikasi saja).
                  </p>
                </div>
                <button
                  type="button"
                  className="secondary"
                  aria-expanded={true}
                  onClick={() => setComposerOpen(false)}
                >
                  Tutup
                </button>
              </div>

              {presetButtons}

              <form onSubmit={handleSubmit} className="feed-form">
                {notice && (
                  <p className={`notice ${notice.kind === "error" ? "notice-error" : "notice-success"}`} role={notice.kind === "error" ? "alert" : "status"}>
                    {notice.text}
                  </p>
                )}

                <div className="feed-row-2">
                  <div className="field">
                    <label htmlFor="feed-kind">Jenis</label>
                    <select id="feed-kind" value={kind} onChange={(e) => setKind(e.target.value as FeedKind)}>
                      {feedKinds.map((option) => (
                        <option key={option} value={option}>{feedKindLabels[option]}</option>
                      ))}
                    </select>
                  </div>
                  <div className="field">
                    <label htmlFor="feed-sub-event">Sub-event (opsional)</label>
                    <select
                      id="feed-sub-event"
                      value={isGlobal ? "" : subEventId}
                      disabled={isGlobal}
                      onChange={(e) => setSubEventId(e.target.value)}
                    >
                      <option value="">
                        {isGlobal ? "Berlaku untuk seluruh panitia (Pusat)" : "Seluruh workspace"}
                      </option>
                      {!isGlobal && subEvents.map((event) => (
                        <option key={event.id} value={event.id}>{event.name}</option>
                      ))}
                    </select>
                  </div>
                </div>

                {canPostGlobal && (
                  <div className={isGlobal ? "feed-global-toggle feed-global-toggle-active" : "feed-global-toggle"}>
                    <label className="feed-check">
                      <input
                        type="checkbox"
                        checked={isGlobal}
                        onChange={(e) => {
                          const checked = e.target.checked;
                          setIsGlobal(checked);
                          if (checked) setSubEventId("");
                        }}
                      />
                      <span>Siarkan ke seluruh panitia (Pengumuman Pusat)</span>
                    </label>
                    <p className="field-hint">
                      {isGlobal
                        ? "Pengumuman pusat tampil untuk seluruh divisi, sub-divisi, dan Staff di papan Pengumuman Panitia."
                        : "Centang bila pengumuman ini perlu dibaca seluruh panitia ILITS 2028 lintas divisi."}
                    </p>
                  </div>
                )}

                <div className="field">
                  <label htmlFor="feed-title">Judul</label>
                  <input
                    id="feed-title"
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
                    required
                    maxLength={120}
                    placeholder="Mis. Plan B cuaca untuk gerbang barat"
                  />
                </div>

                <div className="field">
                  <label htmlFor="feed-body">Isi pengumuman</label>
                  <textarea
                    id="feed-body"
                    value={body}
                    onChange={(e) => setBody(e.target.value)}
                    required
                    rows={4}
                    maxLength={2000}
                    placeholder="Tulis informasi singkat dan jelas untuk panitia..."
                  />
                </div>

                <fieldset className="feed-fanout">
                  <legend>Kirim notifikasi searah (opsional)</legend>
                  <label className="feed-check">
                    <input
                      type="checkbox"
                      checked={sendWhatsapp}
                      onChange={(e) => setSendWhatsapp(e.target.checked)}
                    />
                    <span>
                      WhatsApp (Fonnte)
                      {!whatsappConfigured && <small className="field-hint"> — belum dikonfigurasi, akan tercatat Dilewati</small>}
                    </span>
                  </label>
                  {sendWhatsapp && (
                    <div className="field">
                      <label htmlFor="wa-target">Nomor / ID grup WhatsApp (kosongkan untuk default; override khusus PO/BPH/Kadiv/Wakadiv)</label>
                      <input
                        id="wa-target"
                        value={whatsappTarget}
                        onChange={(e) => setWhatsappTarget(e.target.value)}
                        maxLength={64}
                        placeholder="0812... atau 120363...@g.us"
                      />
                    </div>
                  )}

                  <label className="feed-check">
                    <input
                      type="checkbox"
                      checked={sendTelegram}
                      onChange={(e) => setSendTelegram(e.target.checked)}
                    />
                    <span>
                      Telegram Bot API
                      {!telegramConfigured && <small className="field-hint"> — belum dikonfigurasi, akan tercatat Dilewati</small>}
                    </span>
                  </label>
                  {sendTelegram && (
                    <div className="field">
                      <label htmlFor="tg-target">Chat ID Telegram (kosongkan untuk default; override khusus PO/BPH/Kadiv/Wakadiv)</label>
                      <input
                        id="tg-target"
                        value={telegramChatId}
                        onChange={(e) => setTelegramChatId(e.target.value)}
                        maxLength={24}
                        placeholder="-100..."
                      />
                    </div>
                  )}
                </fieldset>

                <div>
                  <button type="submit" className="primary" disabled={submitting}>
                    {submitting ? "Menerbitkan..." : "Terbitkan pengumuman"}
                  </button>
                </div>
              </form>
            </>
          )}
        </section>
      )}

      <section aria-labelledby="feed-list-heading" className="feed-card">
        <div className="feed-list-head">
          <div>
            <h2 id="feed-list-heading">Linimasa pengumuman</h2>
            <p className="field-hint">Gunakan tombol konfirmasi agar koordinator tahu pos lapangan sudah menerima instruksi.</p>
          </div>
          <div className="feed-list-controls">
            <div className="feed-filter-group" role="group" aria-label="Filter linimasa">
              <button
                type="button"
                className={filterMode === "ALL" ? "primary" : "secondary"}
                aria-pressed={filterMode === "ALL"}
                onClick={() => setFilterMode("ALL")}
              >
                Semua ({items.length})
              </button>
              <button
                type="button"
                className={filterMode === "URGENT" ? "primary" : "secondary"}
                aria-pressed={filterMode === "URGENT"}
                onClick={() => setFilterMode("URGENT")}
              >
                Darurat ({urgentCount})
              </button>
            </div>
            <button
              type="button"
              className="secondary"
              disabled={reloading}
              onClick={() => refreshItems()}
            >
              {reloading ? "Memuat..." : "Muat ulang"}
            </button>
          </div>
        </div>

        {canAck && items.length > 0 && (
          <div className="feed-pos-bar">
            <label htmlFor="feed-pos-label">Pos / divisi kamu untuk konfirmasi cepat (opsional)</label>
            <input
              id="feed-pos-label"
              value={posLabel}
              onChange={(e) => handlePosLabelChange(e.target.value)}
              maxLength={80}
              placeholder="Mis. Pos Gerbang Barat, LO Panggung, atau Perkap"
            />
          </div>
        )}

        {reloadError && (
          <p className="notice notice-error" role="alert">
            {reloadError}
          </p>
        )}

        {ackFeedback && (
          <p
            className={`notice ${ackFeedback.kind === "error" ? "notice-error" : "notice-success"}`}
            role={ackFeedback.kind === "error" ? "alert" : "status"}
          >
            {ackFeedback.text}
          </p>
        )}

        {visibleItems.length === 0 ? (
          <p className="team-muted">
            {items.length === 0
              ? "Belum ada pengumuman atau pembaruan operasional."
              : "Tidak ada alert darurat saat ini."}
          </p>
        ) : (
          <ol className="feed-list">
            {visibleItems.map((item) => {
              const acks = item.acknowledgements ?? [];
              const myAck = acks.find((ack) => ack.user_id === currentUserId);
              const isEmergency = isEmergencyKind(item.kind);
              const isGlobalItem = Boolean(item.is_global);
              const isAcking = ackingIds.has(item.id);
              const itemClass = [
                "feed-item",
                "cv-auto",
                isGlobalItem ? "feed-item-global" : "",
                isEmergency ? "feed-item-urgent" : "",
              ]
                .filter(Boolean)
                .join(" ");

              return (
                <li
                  key={item.id}
                  className={itemClass}
                >
                  <div className="feed-item-meta">
                    {isGlobalItem && (
                      <span className="feed-global-badge">Pusat · Semua Panitia</span>
                    )}
                    <span className={`feed-badge feed-badge-${item.kind.toLowerCase()}`}>
                      {feedKindLabels[item.kind]}
                    </span>
                    {item.sub_event && <span className="field-hint">{item.sub_event}</span>}
                    <span className="field-hint">{formatTimestamp(item.created_at)}</span>
                  </div>
                  <h3>{item.title}</h3>
                  <p className="feed-item-body">{item.body}</p>
                  <p className="field-hint">Oleh {item.author}</p>

                  {canAck && (
                    <div className="feed-ack-bar">
                      <span className={acks.length > 0 ? "feed-ack-count feed-ack-count-active" : "feed-ack-count"}>
                        {acks.length > 0
                          ? `${acks.length} panitia sudah konfirmasi`
                          : isEmergency
                            ? "Menunggu konfirmasi pos lapangan"
                            : "Belum ada konfirmasi baca"}
                      </span>

                      <button
                        type="button"
                        className={
                          myAck
                            ? "secondary feed-ack-btn feed-ack-done"
                            : isEmergency
                              ? "primary feed-ack-btn"
                              : "secondary feed-ack-btn"
                        }
                        disabled={isAcking}
                        onClick={() => handleAcknowledge(item.id)}
                      >
                        {isAcking
                          ? "Mencatat..."
                          : myAck
                            ? "✓ Sudah dikonfirmasi"
                            : isEmergency
                              ? "Pos saya sudah terima & jalankan"
                              : "Konfirmasi terima"}
                      </button>
                    </div>
                  )}

                  {acks.length > 0 && (
                    <ul className="feed-ack-list" aria-label="Daftar konfirmasi pos">
                      {acks.map((ack) => (
                        <li key={ack.user_id} className="feed-ack-chip">
                          <strong>{ack.actor}</strong>
                          {ack.pos_label && <span> · {ack.pos_label}</span>}
                          <small> ({formatShortTime(ack.acknowledged_at)})</small>
                        </li>
                      ))}
                    </ul>
                  )}

                  {item.deliveries.length > 0 && (
                    <details className="feed-deliveries-details">
                      <summary>Log kirim ({item.deliveries.length})</summary>
                      <ul className="feed-deliveries" aria-label="Riwayat notifikasi">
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
    </div>
  );
}
