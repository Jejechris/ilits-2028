import { buildHeuristicAnswer } from "./heuristic";
import type { CopilotAnswer, CopilotContext } from "./types";

const REQUEST_TIMEOUT_MS = 5_000;
const CANDIDATE_MODELS = [
  "gemini-2.5-flash-lite",
  "gemini-2.5-flash",
  "gemini-2.0-flash",
];

function serializeContextForPrompt(context: CopilotContext): string {
  return JSON.stringify(
    {
      workspace: context.workspaceName,
      role: context.roleLabel,
      financeSummary: context.financeSummary,
      subEvents: context.subEvents,
      recentAnnouncements: context.recentAnnouncements,
      docsCount: context.docsCount,
      docTitles: context.docTitles,
    },
    null,
    2,
  );
}

/**
 * Tanya AI Copilot (Gemini) secara scoped read-only.
 * Jika API key kosong atau gagal/lambat, otomatis fallback ke penjawab heuristik.
 */
export async function askCopilot(question: string, context: CopilotContext): Promise<CopilotAnswer> {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return {
      answer: buildHeuristicAnswer(question, context),
      source: "heuristic",
      note: "GEMINI_API_KEY belum dikonfigurasi — menggunakan ringkasan heuristik lokal.",
    };
  }

  const prompt = [
    `Kamu adalah asisten operasional read-only untuk platform ${context.workspaceName}.`,
    "Jawab singkat, akurat, dan lugas dalam Bahasa Indonesia berdasarkan data JSON di bawah ini.",
    "Jangan mengarang angka, jangan mengaku dapat mengubah data keuangan atau progres, dan sebutkan jika data tidak tersedia.",
    ...(context.financeSummary
      ? []
      : ["Pengguna ini tidak memiliki akses data keuangan (hanya untuk Kasubdiv/Wakasubdiv ke atas); jika ditanya soal kas atau cash flow, jelaskan pembatasan akses tersebut secara singkat."]),
    "",
    "DATA KONTEKS (READ-ONLY):",
    serializeContextForPrompt(context),
    "",
    `PERTANYAAN PENGGUNA (${context.roleLabel}):`,
    question,
  ].join("\n");

  for (const model of CANDIDATE_MODELS) {
    try {
      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
          body: JSON.stringify({
            contents: [{ role: "user", parts: [{ text: prompt }] }],
          }),
        },
      );
      if (!response.ok) continue;
      const payload = (await response.json()) as {
        candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
      };
      const text = payload.candidates?.[0]?.content?.parts?.[0]?.text?.trim();
      if (text) {
        return {
          answer: text,
          source: "gemini",
          model,
        };
      }
    } catch {
      // Lanjut mencoba model cadangan atau jatuh ke heuristik.
    }
  }

  return {
    answer: buildHeuristicAnswer(question, context),
    source: "heuristic",
    note: "Layanan Gemini sedang tidak tersedia — menggunakan ringkasan heuristik cadangan.",
  };
}
