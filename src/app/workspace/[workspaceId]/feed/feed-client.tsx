"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { feedKindLabels, feedKinds, type FeedChannel, type FeedItem, type FeedKind } from "@/modules/feed/types";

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
  canAck,
  whatsappConfigured,
  telegramConfigured,
}: {
  workspaceId: string;
  currentUserId: string;
  initialItems: FeedItem[];
  subEvents: Array<{ id: string; name: string }>;
  canPost: boolean;
  canAck: boolean;
  whatsappConfigured: boolean;
  telegramConfigured: boolean;
}) {
  const router = useRouter();
  const [items, setItems] = useState<FeedItem[]>(initialItems);
  const [kind, setKind] = useState<FeedKind>("ANNOUNCEMENT");
  const [subEventId, setSubEventId] = useState("");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [sendWhatsapp, setSendWhatsapp] = useState(false);
  const [sendTelegram, setSendTelegram] = useState(false);
  const [whatsappTarget, setWhatsappTarget] = useState("");
  const [telegramChatId, setTelegramChatId] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [notice, setNotice] = useState<{ kind: "success" | "error"; text: string } | null>(null);

  // Label pos lapangan agar panitia cukup isi sekali lalu klik konfirmasi 1 ketukan pada setiap alert.
  const [posLabel, setPosLabel] = useState("");
  const [ackingId, setAckingId] = useState<string | null>(null);
  const [ackFeedback, setAckFeedback] = useState<{ kind: "success" | "error"; text: string } | null>(null);

  async function refreshItems() {
    const res = await fetch(`/api/workspaces/${workspaceId}/feed`, { cache: "no-store" });
    if (res.ok) {
      const payload = (await res.json()) as { items?: FeedItem[] };
      if (payload.items) setItems(payload.items);
    }
    router.refresh();
  }

  async function handleAcknowledge(itemId: string) {
    setAckFeedback(null);
    setAckingId(itemId);
    try {
      const res = await fetch(`/api/workspaces/${workspaceId}/feed/${itemId}/ack`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ posLabel: posLabel.trim() || null }),
      });
      const payload = (await res.json()) as { error?: string };
      if (!res.ok) {
        setAckFeedback({ kind: "error", text: payload.error || "Konfirmasi gagal dicatat." });
      } else {
        setAckFeedback({
          kind: "success",
          text: posLabel.trim()
            ? `Konfirmasi tercatat atas nama pos "${posLabel.trim()}".`
            : "Konfirmasi penerimaan pengumuman tercatat.",
        });
        await refreshItems();
      }
    } catch {
      setAckFeedback({ kind: "error", text: "Koneksi gagal saat mencatat konfirmasi pos." });
    } finally {
      setAckingId(null);
    }
  }

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setNotice(null);
    setSubmitting(true);

    const channels: FeedChannel[] = [];
    if (sendWhatsapp) channels.push("WHATSAPP");
    if (sendTelegram) channels.push("TELEGRAM");

    try {
      const response = await fetch(`/api/workspaces/${workspaceId}/feed`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          kind,
          title,
          body,
          subEventId: subEventId || null,
          channels,
          whatsappTarget: whatsappTarget.trim() || undefined,
          telegramChatId: telegramChatId.trim() || undefined,
          requestId: crypto.randomUUID(),
        }),
      });

      const payload = (await response.json()) as {
        error?: string;
        deliveries?: Array<{ channel: string; status: string; detail: string }>;
      };

      if (!response.ok) {
        setNotice({ kind: "error", text: payload.error || "Pengumuman gagal diterbitkan." });
      } else {
        const deliverySummary = (payload.deliveries ?? [])
          .map((item) => `${item.channel}: ${deliveryStatusLabel[item.status] ?? item.status}`)
          .join(", ");
        setTitle("");
        setBody("");
        setSendWhatsapp(false);
        setSendTelegram(false);
        setNotice({
          kind: "success",
          text: deliverySummary
            ? `Pengumuman diterbitkan. Status notifikasi: ${deliverySummary}.`
            : "Pengumuman berhasil diterbitkan di papan feed.",
        });
        await refreshItems();
      }
    } catch {
      setNotice({ kind: "error", text: "Koneksi gagal saat menerbitkan pengumuman." });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="feed-layout">
      {canPost && (
        <section aria-labelledby="feed-compose-heading" className="feed-card">
          <h2 id="feed-compose-heading">Terbitkan pengumuman</h2>
          <p className="field-hint">
            Satu sumber kebenaran pengumuman. Fan-out ke WhatsApp/Telegram bersifat searah (notifikasi saja).
          </p>

          <div className="feed-presets" role="group" aria-label="Preset pesan cepat">
            <button
              type="button"
              className="secondary feed-preset-btn"
              onClick={() => {
                setKind("DELAY_ALERT");
                setTitle("Alert keterlambatan sesi");
                setBody("Perhatian tim lapangan: terdapat pergeseran rundown selama [X] menit. Mohon sesuaikan kesiapan pos dan klik konfirmasi terima.");
              }}
            >
              Preset: Alert keterlambatan
            </button>
            <button
              type="button"
              className="secondary feed-preset-btn"
              onClick={() => {
                setKind("WEATHER_PLAN_B");
                setTitle("Aktivasi Plan B cuaca");
                setBody("Potensi hujan terdeteksi di area outdoor. Seluruh pos lapangan menyiapkan transisi ke lokasi cadangan sesuai SOP dan klik konfirmasi terima.");
              }}
            >
              Preset: Plan B cuaca
            </button>
            <button
              type="button"
              className="secondary feed-preset-btn"
              onClick={() => {
                setKind("POS_CHECKIN");
                setTitle("Laporan check-in pos siap");
                setBody("Pos [Nama Pos] telah siap beroperasi. Perlengkapan, banner, dan PIC lapangan sudah standby.");
              }}
            >
              Preset: Check-in pos
            </button>
          </div>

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
                <select id="feed-sub-event" value={subEventId} onChange={(e) => setSubEventId(e.target.value)}>
                  <option value="">Seluruh workspace</option>
                  {subEvents.map((event) => (
                    <option key={event.id} value={event.id}>{event.name}</option>
                  ))}
                </select>
              </div>
            </div>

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
                  <label htmlFor="wa-target">Nomor / ID grup WhatsApp (kosongkan untuk default env)</label>
                  <input
                    id="wa-target"
                    value={whatsappTarget}
                    onChange={(e) => setWhatsappTarget(e.target.value)}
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
                  <label htmlFor="tg-target">Chat ID Telegram (kosongkan untuk default env)</label>
                  <input
                    id="tg-target"
                    value={telegramChatId}
                    onChange={(e) => setTelegramChatId(e.target.value)}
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
        </section>
      )}

      <section aria-labelledby="feed-list-heading" className="feed-card">
        <div className="feed-list-head">
          <div>
            <h2 id="feed-list-heading">Linimasa pengumuman</h2>
            <p className="field-hint">Gunakan tombol konfirmasi agar koordinator tahu pos lapangan sudah menerima instruksi.</p>
          </div>
          <button type="button" className="secondary" onClick={refreshItems}>
            Muat ulang
          </button>
        </div>

        {canAck && (
          <div className="feed-pos-bar">
            <label htmlFor="feed-pos-label">Pos / divisi kamu untuk konfirmasi cepat (opsional)</label>
            <input
              id="feed-pos-label"
              value={posLabel}
              onChange={(e) => setPosLabel(e.target.value)}
              maxLength={80}
              placeholder="Mis. Pos Gerbang Barat, LO Panggung, atau Perkap"
            />
          </div>
        )}

        {ackFeedback && (
          <p
            className={`notice ${ackFeedback.kind === "error" ? "notice-error" : "notice-success"}`}
            role={ackFeedback.kind === "error" ? "alert" : "status"}
          >
            {ackFeedback.text}
          </p>
        )}

        {items.length === 0 ? (
          <p className="team-muted">Belum ada pengumuman atau pembaruan operasional.</p>
        ) : (
          <ol className="feed-list">
            {items.map((item) => {
              const acks = item.acknowledgements ?? [];
              const myAck = acks.find((ack) => ack.user_id === currentUserId);
              const isEmergency = item.kind === "DELAY_ALERT" || item.kind === "WEATHER_PLAN_B";

              return (
                <li
                  key={item.id}
                  className={isEmergency ? "feed-item feed-item-urgent" : "feed-item"}
                >
                  <div className="feed-item-meta">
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
                        disabled={ackingId === item.id}
                        onClick={() => handleAcknowledge(item.id)}
                      >
                        {ackingId === item.id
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
                    <ul className="feed-deliveries" aria-label="Riwayat notifikasi">
                      {item.deliveries.map((delivery) => (
                        <li key={delivery.id}>
                          <strong>{delivery.channel}</strong>: {deliveryStatusLabel[delivery.status] ?? delivery.status}
                          {delivery.detail ? ` — ${delivery.detail}` : ""}
                        </li>
                      ))}
                    </ul>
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
