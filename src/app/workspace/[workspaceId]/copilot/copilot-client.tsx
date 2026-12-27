"use client";

import { useState } from "react";
import type { CopilotAnswer } from "@/modules/copilot/types";

interface ChatEntry {
  id: string;
  question: string;
  result: CopilotAnswer;
}

const financePrompt = "Ringkasan kas saat ini";

const baseQuickPrompts = [
  "Ada progres yang menunggu tinjauan?",
  "Status kesiapan pos lapangan",
  "Jadwal rundown terdekat",
  "Dokumen apa saja yang terhubung?",
];

export function CopilotClient({
  workspaceId,
  geminiConfigured,
  canReadFinance = false,
}: {
  workspaceId: string;
  geminiConfigured: boolean;
  canReadFinance?: boolean;
}) {
  const quickPrompts = canReadFinance ? [financePrompt, ...baseQuickPrompts] : baseQuickPrompts;
  const [question, setQuestion] = useState("");
  const [entries, setEntries] = useState<ChatEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submitQuestion(text: string) {
    const trimmed = text.trim();
    if (!trimmed) return;
    setError(null);
    setLoading(true);
    try {
      const response = await fetch(`/api/workspaces/${workspaceId}/copilot`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ question: trimmed }),
      });
      const payload = (await response.json().catch(() => ({}))) as CopilotAnswer & { error?: string };
      if (!response.ok) {
        setError(payload.error || "Pertanyaan belum dapat diproses.");
      } else {
        setEntries((prev) => [{ id: crypto.randomUUID(), question: trimmed, result: payload }, ...prev]);
        setQuestion("");
      }
    } catch {
      setError("Koneksi ke AI Copilot terputus.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="copilot-layout">
      {!geminiConfigured && (
        <p className="copilot-status-note" role="status">
          Mode ringkasan lokal aktif (read-only).
        </p>
      )}

      <section aria-labelledby="copilot-ask-heading" className="copilot-card">
        <h2 id="copilot-ask-heading">Tanya status workspace</h2>
        <p className="field-hint">
          {canReadFinance
            ? "Akses terbatas read-only terhadap ringkasan kas, sub-event yang boleh kamu akses, pengumuman terbaru, dan daftar tautan dokumen."
            : "Akses terbatas read-only terhadap sub-event yang boleh kamu akses, pengumuman terbaru, dan daftar tautan dokumen."}
        </p>

        <div className="copilot-chips" role="group" aria-label="Pertanyaan cepat">
          {quickPrompts.map((prompt) => (
            <button
              key={prompt}
              type="button"
              className="secondary"
              disabled={loading}
              onClick={() => submitQuestion(prompt)}
            >
              {prompt}
            </button>
          ))}
        </div>

        <form
          className="copilot-form"
          onSubmit={(event) => {
            event.preventDefault();
            submitQuestion(question);
          }}
        >
          {error && <p className="notice notice-error" role="alert">{error}</p>}
          <div className="field">
            <label htmlFor="copilot-question">Pertanyaan</label>
            <textarea
              id="copilot-question"
              value={question}
              onChange={(event) => setQuestion(event.target.value)}
              rows={3}
              maxLength={500}
              required
              placeholder={
                canReadFinance
                  ? "Contoh: Berapa saldo kas dan pos mana yang belum siap?"
                  : "Contoh: Pos mana yang belum siap atau jadwal rundown terdekat?"
              }
            />
          </div>
          <div>
            <button type="submit" className="primary" disabled={loading || !question.trim()}>
              {loading ? "Menyiapkan jawaban..." : "Kirim pertanyaan"}
            </button>
          </div>
        </form>
      </section>

      <section aria-labelledby="copilot-history-heading" className="copilot-card">
        <h2 id="copilot-history-heading">Jawaban terbaru</h2>
        {loading && (
          <div className="copilot-skeleton" role="status" aria-busy="true" aria-label="Menyiapkan jawaban Copilot">
            <span className="skeleton-bar skeleton-bar-lg" aria-hidden="true" />
            <span className="skeleton-bar skeleton-bar-md" aria-hidden="true" />
            <span className="skeleton-bar skeleton-bar-sm" aria-hidden="true" />
          </div>
        )}
        {!loading && entries.length === 0 ? (
          <p className="team-muted">Belum ada pertanyaan. Pilih pertanyaan cepat atau tulis pertanyaanmu di atas.</p>
        ) : entries.length > 0 ? (
          <ol className="copilot-history">
            {entries.map((entry) => (
              <li key={entry.id} className="copilot-entry">
                <p className="copilot-question">{entry.question}</p>
                <div className="copilot-meta">
                  <span className="copilot-badge">
                    {entry.result.source === "gemini"
                      ? `Gemini (${entry.result.model ?? "auto"})`
                      : "Ringkasan lokal"}
                  </span>
                  {entry.result.note && <span className="field-hint">{entry.result.note}</span>}
                </div>
                <pre className="copilot-answer">{entry.result.answer}</pre>
              </li>
            ))}
          </ol>
        ) : null}
      </section>
    </div>
  );
}
