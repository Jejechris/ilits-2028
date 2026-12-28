import { describe, expect, it } from "vitest";
import {
  isValidIsoDate,
  isValidReferenceUrl,
  requestCategories,
  requestCategoryLabels,
  requestEventLabels,
  requestPriorities,
  requestPriorityLabels,
  requestStatuses,
  requestStatusLabels,
  type RequestEventType,
} from "./types";

describe("requests domain helpers", () => {
  describe("isValidReferenceUrl", () => {
    it("menerima nilai kosong serta tautan HTTPS Google Drive, Google Docs, dan Canva", () => {
      expect(isValidReferenceUrl("")).toBe(true);
      expect(isValidReferenceUrl("   ")).toBe(true);
      expect(isValidReferenceUrl("https://drive.google.com/drive/folders/1AbCdEfGhIjK")).toBe(true);
      expect(isValidReferenceUrl("https://docs.google.com/document/d/1AbCdEfGhIjK/edit")).toBe(true);
      expect(isValidReferenceUrl("https://www.canva.com/design/DAG123456/view")).toBe(true);
      expect(isValidReferenceUrl("https://canva.com/design/DAG123456/edit")).toBe(true);
      expect(isValidReferenceUrl("HTTPS://DRIVE.GOOGLE.COM/file/d/abc/view")).toBe(true);
    });

    it("menolak HTTP non-TLS, domain asing, dan tautan melebihi 500 karakter", () => {
      expect(isValidReferenceUrl("http://drive.google.com/drive/folders/insecure")).toBe(false);
      expect(isValidReferenceUrl("http://www.canva.com/design/DAG123/view")).toBe(false);
      expect(isValidReferenceUrl("https://evil.example.com/brief.pdf")).toBe(false);
      expect(isValidReferenceUrl("https://dropbox.com/s/abc/file.pdf")).toBe(false);
      expect(isValidReferenceUrl("https://drive.google.com.evil.com/file/d/abc")).toBe(false);
      expect(isValidReferenceUrl("https://google.com/drive")).toBe(false);
      expect(isValidReferenceUrl("javascript:alert(1)")).toBe(false);

      const prefix = "https://drive.google.com/file/d/";
      const exact500 = prefix + "a".repeat(500 - prefix.length);
      const over500 = prefix + "a".repeat(501 - prefix.length);
      expect(exact500.length).toBe(500);
      expect(over500.length).toBe(501);
      expect(isValidReferenceUrl(exact500)).toBe(true);
      expect(isValidReferenceUrl(over500)).toBe(false);
    });
  });

  describe("isValidIsoDate", () => {
    it("menerima nilai kosong dan tanggal kalender YYYY-MM-DD yang valid", () => {
      expect(isValidIsoDate("")).toBe(true);
      expect(isValidIsoDate("  ")).toBe(true);
      expect(isValidIsoDate("2026-12-28")).toBe(true);
      expect(isValidIsoDate("2027-01-15")).toBe(true);
      expect(isValidIsoDate("2028-02-29")).toBe(true);
    });

    it("menolak tanggal mustahil dan format tidak standar", () => {
      expect(isValidIsoDate("2026-02-30")).toBe(false);
      expect(isValidIsoDate("2027-02-29")).toBe(false);
      expect(isValidIsoDate("2026-04-31")).toBe(false);
      expect(isValidIsoDate("2026-13-01")).toBe(false);
      expect(isValidIsoDate("2026-00-10")).toBe(false);
      expect(isValidIsoDate("28-12-2026")).toBe(false);
      expect(isValidIsoDate("2026/12/28")).toBe(false);
      expect(isValidIsoDate("2026-1-5")).toBe(false);
      expect(isValidIsoDate("bukan-tanggal")).toBe(false);
    });
  });

  describe("kelengkapan label kategori, status, prioritas, dan event", () => {
    it("memiliki label bahasa Indonesia yang lengkap untuk semua kategori, prioritas, status, dan event", () => {
      expect(requestCategories).toHaveLength(8);
      expect(Object.keys(requestCategoryLabels).sort()).toEqual([...requestCategories].sort());
      for (const category of requestCategories) {
        expect(requestCategoryLabels[category].trim().length).toBeGreaterThan(0);
      }

      expect(requestPriorities).toHaveLength(4);
      expect(Object.keys(requestPriorityLabels).sort()).toEqual([...requestPriorities].sort());
      for (const priority of requestPriorities) {
        expect(requestPriorityLabels[priority].trim().length).toBeGreaterThan(0);
      }

      expect(requestStatuses).toHaveLength(6);
      expect(Object.keys(requestStatusLabels).sort()).toEqual([...requestStatuses].sort());
      for (const status of requestStatuses) {
        expect(requestStatusLabels[status].trim().length).toBeGreaterThan(0);
      }

      const eventTypes: RequestEventType[] = [
        "CREATED",
        "APPROVED",
        "REJECTED",
        "STARTED",
        "COMPLETED",
        "CANCELLED",
        "COMMENT",
      ];
      expect(Object.keys(requestEventLabels).sort()).toEqual([...eventTypes].sort());
      for (const eventType of eventTypes) {
        expect(requestEventLabels[eventType].trim().length).toBeGreaterThan(0);
      }
    });
  });
});
