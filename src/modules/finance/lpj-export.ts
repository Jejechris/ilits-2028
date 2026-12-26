import { kindLabels, statusLabels, type FinanceDetail, type Summary } from "./types";

/**
 * Sanitasi nilai sel CSV agar aman dibuka di Excel / Google Sheets
 * (mencegah CSV formula injection untuk sel yang diawali =, +, -, @, tab, atau CR).
 */
export function escapeCsvCell(raw: string | number | null | undefined): string {
  const text = raw == null ? "" : String(raw);
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  if (/[",\r\n]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

function csvRow(cells: Array<string | number | null | undefined>): string {
  return cells.map(escapeCsvCell).join(",");
}

function jakartaDateStamp(now: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jakarta",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(now);
}

export function lpjFilename(workspaceName: string, now: Date = new Date()): string {
  const slug = workspaceName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40) || "workspace";
  return `rekap-lpj-${slug}-${jakartaDateStamp(now)}.csv`;
}

/**
 * Menyusun dokumen CSV siap-LPJ dengan UTF-8 BOM agar Excel langsung membaca karakter Indonesia.
 * Mencakup Ringkasan Kas, Realisasi Anggaran (RAB), Arus Kas Bulanan, dan Daftar Transaksi.
 */
export function buildLpjCsv(
  workspaceName: string,
  summary: Summary,
  detail: FinanceDetail,
  now: Date = new Date(),
): string {
  const lines: string[] = [
    csvRow(["REKAP LAPORAN PERTANGGUNGJAWABAN (LPJ) KAS — INI LHO ITS! 2028"]),
    csvRow(["Workspace", workspaceName]),
    csvRow(["Tanggal Ekspor (WIB)", jakartaDateStamp(now)]),
    "",
    csvRow(["1. RINGKASAN KAS TERVERIFIKASI"]),
    csvRow(["Indikator", "Nominal (IDR)"]),
    csvRow(["Total Pemasukan", summary.income]),
    csvRow(["Total Keluar & Simpanan", summary.outgoing]),
    csvRow(["Saldo Berjalan", summary.balance]),
    "",
    csvRow(["2. REALISASI ANGGARAN (RAB)"]),
    csvRow(["Nama Anggaran", "Kategori", "Periode Mulai", "Periode Selesai", "Pagu (IDR)", "Realisasi (IDR)", "Status"]),
    ...detail.budgets.map((budget) =>
      csvRow([
        budget.name,
        budget.category,
        budget.start_day,
        budget.end_day,
        budget.amount,
        budget.realized,
        budget.archived ? "Diarsipkan" : "Aktif",
      ]),
    ),
    "",
    csvRow(["3. ARUS KAS BULANAN"]),
    csvRow(["Bulan", "Pemasukan (IDR)", "Keluar (IDR)", "Selisih Bersih (IDR)"]),
    ...detail.monthly.map((row) => csvRow([row.month, row.income, row.outgoing, row.balance])),
    "",
    csvRow(["4. DAFTAR TRANSAKSI (HALAMAN TERMUAT)"]),
    csvRow(["Tanggal", "Jenis", "Kategori", "Subkategori", "Keterangan", "Nominal (IDR)", "Status", "Pembuat", "Bukti Nota Drive"]),
    ...detail.transactions.map((entry) =>
      csvRow([
        entry.day,
        kindLabels[entry.kind],
        entry.category,
        entry.category_detail ?? "",
        entry.note,
        entry.amount,
        statusLabels[entry.status],
        entry.maker,
        entry.receipt_url ?? "",
      ]),
    ),
  ];

  // Tambahkan UTF-8 BOM agar Microsoft Excel langsung mengenali encoding UTF-8.
  return `\uFEFF${lines.join("\r\n")}\r\n`;
}
