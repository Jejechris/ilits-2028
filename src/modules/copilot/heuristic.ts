import type { CopilotContext } from "./types";

function formatRupiah(raw: string): string {
  const numeric = Number(raw);
  if (!Number.isFinite(numeric)) return raw;
  return new Intl.NumberFormat("id-ID", {
    style: "currency",
    currency: "IDR",
    maximumFractionDigits: 2,
  }).format(numeric);
}

/**
 * Penjawab heuristik read-only saat GEMINI_API_KEY belum dipasang atau layanan AI lambat.
 */
export function buildHeuristicAnswer(question: string, context: CopilotContext): string {
  const q = question.toLowerCase();
  const lines: string[] = [];

  const asksFinance = /\b(kas|uang|saldo|keuangan|masuk|keluar|pemasukan|pengeluaran|anggaran|budget|iuran|biaya|cash\s*flow|dana|lpj)\b/.test(q);
  const asksStations = /pos|lapangan|siap|stage|venue|cek/.test(q);
  const asksRundown = /rundown|jadwal|agenda|jam|mulai|acara/.test(q);
  const asksPending = /pending|menunggu|approval|tinjau|setuju|progres|tugas|task/.test(q);
  const asksDocs = /dokumen|drive|sheet|spreadsheet|file|berkas|folder/.test(q);
  const asksFeed = /pengumuman|feed|alert|cuaca|plan b|info|update/.test(q);

  const matchedAny = asksFinance || asksStations || asksRundown || asksPending || asksDocs || asksFeed;

  if (asksFinance || (!matchedAny && context.financeSummary)) {
    lines.push("Ringkasan keuangan:");
    if (context.financeSummary) {
      lines.push(
        `- Pemasukan disetujui: ${formatRupiah(context.financeSummary.income)}`,
        `- Pengeluaran & alokasi simpanan: ${formatRupiah(context.financeSummary.outgoing)}`,
        `- Saldo berjalan: ${formatRupiah(context.financeSummary.balance)}`,
      );
    } else {
      lines.push("- Akses ringkasan kas dan arus cash flow dibatasi untuk Kasubdiv/Wakasubdiv ke atas.");
    }
  }

  if (asksPending || asksStations || !matchedAny) {
    lines.push("", "Status Event Hub:");
    if (context.subEvents.length === 0) {
      lines.push("- Belum ada sub-event yang dapat diakses.");
    } else {
      for (const event of context.subEvents) {
        const parts = [`${event.name}: tugas selesai ${event.tasksDone}/${event.tasksTotal}`];
        parts.push(`pos siap ${event.stationsReady}/${event.stationsTotal}`);
        if (event.pendingProgress > 0) {
          parts.push(`${event.pendingProgress} progres menunggu tinjauan`);
        }
        lines.push(`- ${parts.join(", ")}.`);
      }
    }
  }

  if (asksRundown) {
    lines.push("", "Agenda rundown terdekat (WIB):");
    const items = context.subEvents.flatMap((event) =>
      event.nextRundown.map((slot) => `- [${event.name}] ${slot.start.replace("T", " ")} — ${slot.title}${slot.station ? ` (${slot.station})` : ""}`),
    );
    lines.push(...(items.length > 0 ? items.slice(0, 8) : ["- Belum ada agenda rundown yang tercatat."]));
  }

  if (asksDocs) {
    lines.push("", `Dokumen terhubung (${context.docsCount}):`);
    if (context.docTitles.length > 0) {
      lines.push(...context.docTitles.slice(0, 6).map((title) => `- ${title}`));
    } else {
      lines.push("- Belum ada folder Drive atau spreadsheet yang ditautkan.");
    }
  }

  if (asksFeed || !matchedAny) {
    lines.push("", "Pengumuman terbaru:");
    if (context.recentAnnouncements.length > 0) {
      lines.push(
        ...context.recentAnnouncements.slice(0, 3).map(
          (item) => `- [${item.kind}] ${item.title}${item.subEvent ? ` (${item.subEvent})` : ""}`,
        ),
      );
    } else {
      lines.push("- Belum ada pengumuman terbaru.");
    }
  }

  lines.push("", "Catatan: Jawaban ini bersifat read-only dan tidak mengubah data.");
  return lines.join("\n").trim();
}
