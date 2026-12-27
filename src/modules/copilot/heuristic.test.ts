import { describe, expect, it } from "vitest";
import { buildHeuristicAnswer } from "./heuristic";
import type { CopilotContext } from "./types";

const sampleContext: CopilotContext = {
  workspaceName: "ILITS 2028",
  roleLabel: "Kadiv",
  financeSummary: {
    income: "5000000",
    outgoing: "1250000",
    balance: "3750000",
  },
  subEvents: [
    {
      id: "sf-1",
      name: "Safari Faculty",
      tasksTotal: 4,
      tasksDone: 2,
      pendingProgress: 1,
      stationsTotal: 3,
      stationsReady: 2,
      nextRundown: [
        { title: "Registrasi Peserta", start: "2027-01-10T07:00", station: "Gerbang Utama" },
      ],
    },
  ],
  recentAnnouncements: [
    { kind: "WEATHER_PLAN_B", title: "Siaga tenda cadangan", subEvent: "Safari Faculty", createdAt: "2026-12-24T08:00:00Z" },
  ],
  docsCount: 2,
  docTitles: ["Master Rundown SF-01", "Folder SOP Briefing"],
};

describe("buildHeuristicAnswer", () => {
  it("menjawab pertanyaan keuangan dari ringkasan read-only", () => {
    const answer = buildHeuristicAnswer("Berapa saldo kas sekarang?", sampleContext);
    expect(answer).toContain("Ringkasan keuangan:");
    expect(answer).toContain("3.750.000");
    expect(answer).toContain("read-only");
  });

  it("menjawab pertanyaan rundown, pos, dan dokumen", () => {
    const answer = buildHeuristicAnswer("Cek jadwal rundown, pos siap, dan dokumen drive", sampleContext);
    expect(answer).toContain("Registrasi Peserta");
    expect(answer).toContain("pos siap 2/3");
    expect(answer).toContain("Master Rundown SF-01");
  });

  it("memberikan ringkasan menyeluruh untuk pertanyaan umum", () => {
    const answer = buildHeuristicAnswer("Halo, kondisi sekarang gimana?", sampleContext);
    expect(answer).toContain("Safari Faculty");
    expect(answer).toContain("Siaga tenda cadangan");
    expect(answer).toContain("1 progres menunggu tinjauan");
  });

  it("menolak bocoran arus kas saat financeSummary null (Staff Ahli / Staff)", () => {
    const restrictedContext: CopilotContext = {
      ...sampleContext,
      roleLabel: "Staff Ahli",
      financeSummary: null,
    };
    const financeReply = buildHeuristicAnswer("Berapa cash flow dan saldo kas kita?", restrictedContext);
    expect(financeReply).toContain("Kasubdiv/Wakasubdiv ke atas");
    expect(financeReply).not.toContain("3.750.000");

    const generalReply = buildHeuristicAnswer("Ringkasan status operasional sekarang", restrictedContext);
    expect(generalReply).toContain("Safari Faculty");
    expect(generalReply).not.toContain("Ringkasan keuangan:");
    expect(generalReply).not.toContain("Kasubdiv/Wakasubdiv ke atas");
  });
});
