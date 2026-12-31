import { describe, expect, it } from "vitest";
import { buildLpjCsv, escapeCsvCell, lpjFilename } from "./lpj-export";
import {
  computeRabVariance,
  isGoogleReceiptUrl,
  isValidFinanceDocUrl,
  rupiah,
  sumDecimalStrings,
  type DisbursementListResponse,
  type FinanceDetail,
} from "./types";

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

  it("memvalidasi tautan MoU/SPJ Drive & Canva, menghitung varians RAB Pesimis vs Realisasi, dan mengekspornya ke LPJ CSV", () => {
    expect(isValidFinanceDocUrl("")).toBe(true);
    expect(isValidFinanceDocUrl("https://drive.google.com/drive/folders/1DemoSpjFolder01")).toBe(true);
    expect(isValidFinanceDocUrl("https://docs.google.com/document/d/1DemoMouDoc01/edit")).toBe(true);
    expect(isValidFinanceDocUrl("https://www.canva.com/design/DAG123456/view")).toBe(true);
    expect(isValidFinanceDocUrl("http://drive.google.com/file/d/insecure")).toBe(false);
    expect(isValidFinanceDocUrl("https://evil.example/mou.pdf")).toBe(false);

    expect(computeRabVariance("5000000", "4250000.5")).toBe("749999.5");
    expect(computeRabVariance("2000000", "2500000")).toBe("-500000");
    expect(rupiah("-500000")).toBe("-Rp\u00A0500.000");
    expect(rupiah("-0.5")).toBe("-Rp\u00A00,50");

    const sampleDisbursements: DisbursementListResponse = {
      can_verify: true,
      summary: {
        total_count: 1,
        active_count: 1,
        pending_spj_count: 0,
        settled_count: 1,
        total_planned_rab: "5000000",
        total_requested: "4500000",
        total_realized: "4250000.5",
        variance_rab_vs_realized: "749999.5",
        by_sub_event: [
          {
            sub_event_label: "Safari Faculty",
            item_count: 1,
            planned_rab: "5000000",
            requested: "4500000",
            realized: "4250000.5",
            variance: "749999.5",
          },
        ],
      },
      items: [
        {
          id: "d1",
          workspace_id: "w1",
          budget_id: "b1",
          budget_name: "Logistik Safari",
          sub_event_label: "Safari Faculty",
          item_name: "=SUM(1,2) Sewa Sound System",
          purchase_category: "VENDOR",
          disbursement_method: "DP_PELUNASAN",
          planned_rab_amount: "5000000",
          requested_amount: "4500000",
          realized_amount: "4250000.5",
          variance_amount: "749999.5",
          needed_on_date: "2027-01-10",
          spj_due_date: "2027-01-20",
          mou_drive_url: "https://drive.google.com/file/d/1DemoMou01/view",
          spj_folder_drive_url: "https://drive.google.com/drive/folders/1DemoSpj01",
          documents_verified: true,
          status: "SETTLED",
          submission_code: "PD-202701-ABC123",
          notes: "Tuntas",
          requested_by: "u1",
          requester_name: "DEMO Kasubdiv",
          verified_by: "u2",
          verifier_name: "DEMO BPH",
          created_at: "2027-01-05T03:00:00Z",
          updated_at: "2027-01-18T03:00:00Z",
        },
      ],
    };

    const csv = buildLpjCsv(
      "ILITS 2028 Pusat",
      { income: "5000000", outgoing: "1250000.5", balance: "3749999.5" },
      sampleDetail,
      new Date("2027-01-08T10:00:00+07:00"),
      sampleDisbursements,
    );

    expect(csv).toContain("5. RINGKASAN PENGAJUAN DANA, SPJ & KOMPARASI RAB PESIMIS VS REALISASI");
    expect(csv).toContain("Safari Faculty,1,5000000,4500000,4250000.5,749999.5");
    expect(csv).toContain("PD-202701-ABC123");
    expect(csv).toContain("\"'=SUM(1,2) Sewa Sound System\"");
    expect(csv).toContain("https://drive.google.com/drive/folders/1DemoSpj01");
  });
});
