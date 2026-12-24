import { afterEach, describe, expect, it } from "vitest";
import {
  dispatchFeedFanout,
  formatFeedNotification,
  sanitizeWhatsappTarget,
} from "./fanout";

const originalEnv = { ...process.env };

afterEach(() => {
  process.env = { ...originalEnv };
});

describe("feed fan-out helpers", () => {
  it("memformat pesan pengumuman searah dengan konteks sub-event", () => {
    const text = formatFeedNotification({
      workspaceName: "ILITS 2028",
      subEventName: "Safari Faculty",
      kind: "DELAY_ALERT",
      title: "Registrasi mundur 15 menit",
      body: "Mohon pos gerbang utama menahan antrean kluster A.",
      author: "kadiv",
      appUrl: "https://ilits.example.id/workspace/abc/feed",
    });

    expect(text).toContain("[ALERT KETERLAMBATAN] ILITS 2028 · Safari Faculty");
    expect(text).toContain("Registrasi mundur 15 menit");
    expect(text).toContain("Detail lengkap: https://ilits.example.id/workspace/abc/feed");
  });

  it("membersihkan nomor WhatsApp namun menjaga ID grup", () => {
    expect(sanitizeWhatsappTarget("+62 812-3456-7890")).toBe("6281234567890");
    expect(sanitizeWhatsappTarget("120363012345@g.us")).toBe("120363012345@g.us");
  });

  it("mengembalikan status SKIPPED bila token WhatsApp atau Telegram belum diatur", async () => {
    delete process.env.FONNTE_TOKEN;
    delete process.env.TELEGRAM_BOT_TOKEN;

    const results = await dispatchFeedFanout({
      channels: ["WHATSAPP", "TELEGRAM"],
      message: "Tes pengumuman",
    });

    expect(results).toHaveLength(2);
    expect(results.every((item) => item.status === "SKIPPED")).toBe(true);
  });
});
