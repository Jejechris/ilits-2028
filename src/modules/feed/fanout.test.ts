import { afterEach, describe, expect, it, vi } from "vitest";
import {
  dispatchFeedFanout,
  formatFeedNotification,
  isValidTelegramChatId,
  isValidWhatsappTarget,
  sanitizeWhatsappTarget,
  sendTelegramNotification,
} from "./fanout";

const originalEnv = { ...process.env };

afterEach(() => {
  process.env = { ...originalEnv };
  vi.unstubAllGlobals();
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

  it("memvalidasi target WhatsApp secara ketat", () => {
    expect(isValidWhatsappTarget("081234567890")).toBe(true);
    expect(isValidWhatsappTarget("+62 812-3456-7890")).toBe(true);
    expect(isValidWhatsappTarget("120363012345@g.us")).toBe(true);
    expect(isValidWhatsappTarget("120363012345-1612345678@g.us")).toBe(true);

    expect(isValidWhatsappTarget("")).toBe(false);
    expect(isValidWhatsappTarget("12345")).toBe(false);
    expect(isValidWhatsappTarget("--------")).toBe(false);
    expect(isValidWhatsappTarget("081234567890,089876543210")).toBe(false);
    expect(isValidWhatsappTarget("081234567890\n089876543210")).toBe(false);
    expect(isValidWhatsappTarget("081234567890\r\n")).toBe(false);
    expect(isValidWhatsappTarget("https://evil.example/wa")).toBe(false);
    expect(isValidWhatsappTarget(`${"1".repeat(60)}@g.us`)).toBe(false);
  });

  it("memvalidasi chat ID Telegram secara ketat", () => {
    expect(isValidTelegramChatId("-1001234567890")).toBe(true);
    expect(isValidTelegramChatId("123456789")).toBe(true);
    expect(isValidTelegramChatId("12345")).toBe(true);

    expect(isValidTelegramChatId("")).toBe(false);
    expect(isValidTelegramChatId("1234")).toBe(false);
    expect(isValidTelegramChatId("@channel_name")).toBe(false);
    expect(isValidTelegramChatId("-1001234567890\n")).toBe(false);
    expect(isValidTelegramChatId("123456789012345678901")).toBe(false);
  });

  it("menyembunyikan error mentah Telegram API agar token bot tidak bocor", async () => {
    process.env.TELEGRAM_BOT_TOKEN = "123456:SECRET_BOT_TOKEN";
    process.env.TELEGRAM_CHAT_ID = "-1001234567890";
    vi.stubGlobal(
      "fetch",
      vi.fn().mockRejectedValue(
        new Error("fetch failed https://api.telegram.org/bot123456:SECRET_BOT_TOKEN/sendMessage"),
      ),
    );

    const result = await sendTelegramNotification("Tes notifikasi");
    expect(result.status).toBe("FAILED");
    expect(result.detail).toBe("Gagal menghubungi Telegram API.");
    expect(result.detail).not.toContain("SECRET_BOT_TOKEN");
  });
});
