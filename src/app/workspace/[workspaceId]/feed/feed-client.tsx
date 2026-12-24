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

const deliveryStatusLabel: Record<string, string> = {
  SENT: "Terkirim",
  SKIPPED: "Dilewati",
  FAILED: "Gagal",
};

export function FeedClient({
  workspaceId,
  initialItems,
  subEvents,
  canPost,
  whatsappConfigured,
  telegramConfigured,
}: {
  workspaceId: string;
  initialItems: FeedItem[];
  subEvents: Array<{ id: string; name: string }>;
  canPost: boolean;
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

  async function refreshItems() {
    const res = await fetch(`/api/workspaces/${workspaceId}/feed`, { cache: "no-store" });
    if (res.ok) {
      const payload = (await res.json()) as { items?: FeedItem[] };
      if (payload.items) setItems(payload.items);
    }
    router.refresh();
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

          <div className="copilot-chips" role="group" aria-label="Preset pesan cepat" style={{ display: "flex", flexWrap: "wrap", gap: ".45rem", marginBottom: ".25rem" }}>
            <button
              type="button"
              className="secondary"
              style={{ minHeight: "2.35rem", fontSize: ".8125rem", padding: ".3rem .7rem" }}
              onClick={() => {
                setKind("DELAY_ALERT");
                setTitle("Alert keterlambatan sesi");
                setBody("Perhatian tim lapangan: terdapat pergeseran rundown selama [X] menit. Mohon sesuaikan kesiapan pos dan konfirmasi kembali.");
              }}
            >
              Preset: Alert keterlambatan
            </button>
            <button
              type="button"
              className="secondary"
              style={{ minHeight: "2.35rem", fontSize: ".8125rem", padding: ".3rem .7rem" }}
              onClick={() => {
                setKind("WEATHER_PLAN_B");
                setTitle("Aktivasi Plan B cuaca");
                setBody("Potensi hujan terdeteksi di area outdoor. Seluruh pos lapangan menyiapkan transisi ke lokasi cadangan sesuai SOP.");
              }}
            >
              Preset: Plan B cuaca
            </button>
            <button
              type="button"
              className="secondary"
              style={{ minHeight: "2.35rem", fontSize: ".8125rem", padding: ".3rem .7rem" }}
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
          <h2 id="feed-list-heading">Linimasa pengumuman</h2>
          <button type="button" className="secondary" onClick={refreshItems}>
            Muat ulang
          </button>
        </div>

        {items.length === 0 ? (
          <p className="team-muted">Belum ada pengumuman atau pembaruan operasional.</p>
        ) : (
          <ol className="feed-list">
            {items.map((item) => (
              <li key={item.id} className="feed-item">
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
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}
