import { describe, expect, it } from "vitest";
import { buildLpjCsv, escapeCsvCell, lpjFilename } from "./lpj-export";
import { isGoogleReceiptUrl, sumDecimalStrings, type FinanceDetail } from "./types";

const sampleDetail: FinanceDetail = {
  status_counts: { APPROVED: 1 },
  above_average: [],
  monthly: [{ month: "2027-01", income: "5000000", outgoing: "1250000.5", balance: "3749999.5" }],
  has_next: false,
  categories: [],
  budgets: [
    {
      id: "b1",
      name: "Logistik Safari",
      category: "Logistik",
      start_day: "2027-01-01",
      end_day: "2027-01-31",
      amount: "3000000",
      realized: "1250000.5",
      archived: false,
    },
  ],
  goals: [],
  dues: [],
  members: [],
  transactions: [
    {
      id: "t1",
      day: "2027-01-05",
      created_at: "2027-01-05T03:00:00Z",
      created_by: "u1",
      kind: "EXPENSE",
      status: "APPROVED",
      amount: "1250000.5",
      note: "=SUM(A1:A2) Tenda, spanduk & \"kertas\"",
      receipt_url: "https://drive.google.com/file/d/1AbCdEfGhIjKlMnOp/view",
      category: "Logistik",
      category_detail: "Tenda",
      maker: "senna",
      self_approved: false,
      audit: [],
    },
  ],
};

describe("finance Tier 1 helpers", () => {
  it("memvalidasi tautan bukti nota Google Drive dan Docs", () => {
    expect(isGoogleReceiptUrl("https://drive.google.com/file/d/abc123/view")).toBe(true);
    expect(isGoogleReceiptUrl("https://docs.google.com/document/d/abc123/edit")).toBe(true);
    expect(isGoogleReceiptUrl("https://evil.example/nota.pdf")).toBe(false);
    expect(isGoogleReceiptUrl("javascript:alert(1)")).toBe(false);
  });

  it("menjumlahkan angka desimal uang secara presisi tanpa galat floating-point", () => {
    expect(sumDecimalStrings(["100000.1", "200000.2"])).toBe("300000.3");
    expect(sumDecimalStrings(["500000", "-125000.5", "0.5"])).toBe("375000");
    expect(sumDecimalStrings([])).toBe("0");
  });

  it("menetralisir formula injection pada sel CSV dan menghasilkan berkas LPJ dengan BOM", () => {
    expect(escapeCsvCell("=CMD()")).toBe("'=CMD()");
    expect(escapeCsvCell("Biasa, ada koma")).toBe('"Biasa, ada koma"');

    const csv = buildLpjCsv(
      "ILITS 2028 Pusat",
      { income: "5000000", outgoing: "1250000.5", balance: "3749999.5" },
      sampleDetail,
      new Date("2027-01-08T10:00:00+07:00"),
    );

    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("ILITS 2028 Pusat");
    expect(csv).toContain("Logistik Safari,Logistik,2027-01-01,2027-01-31,3000000,1250000.5,Aktif");
    expect(csv).toContain("\"'=SUM(A1:A2) Tenda, spanduk & \"\"kertas\"\"\"");
    expect(csv).toContain("https://drive.google.com/file/d/1AbCdEfGhIjKlMnOp/view");
    expect(lpjFilename("ILITS 2028 Pusat!", new Date("2027-01-08T10:00:00+07:00"))).toBe(
      "rekap-lpj-ilits-2028-pusat-2027-01-08.csv",
    );
  });
});
