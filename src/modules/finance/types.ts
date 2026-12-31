export type EntryKind = "INCOME" | "EXPENSE" | "SETORAN";
export type EntryStatus = "PENDING" | "APPROVED" | "REJECTED" | "VOID";

export const financeFields = {
  CATEGORY_CREATE: ["name", "kind"],
  CATEGORY_RENAME: ["id", "name"],
  CATEGORY_ARCHIVE: ["id"],
  DETAIL_CREATE: ["name", "category"],
  DETAIL_RENAME: ["id", "name"],
  DETAIL_ARCHIVE: ["id"],
  BUDGET_CREATE: ["name", "category", "start", "end", "amount"],
  BUDGET_UPDATE: ["id", "name", "amount"],
  BUDGET_ARCHIVE: ["id"],
  BUDGET_TRANSFER: ["source", "destination", "amount"],
  GOAL_CREATE: ["name", "amount", "target_day"],
  DUES_CREATE: ["name", "category", "amount", "due_day", "members"],
  DUES_PAYMENT: ["dues", "member", "day"],
  TRANSACTION_SUBMIT: ["category", "detail", "goal", "amount", "day", "note", "receipt_url"],
  APPROVE: ["id"],
  SELF_APPROVE: ["id", "reason"],
  REJECT: ["id", "reason"],
  VOID: ["id", "reason"],
} as const;

export type FinanceAction = keyof typeof financeFields;
export interface Named { id: string; name: string }
export interface Summary { income: string; outgoing: string; balance: string }
export interface Category extends Named {
  kind: EntryKind; approved_total: string; archived: boolean; details: Array<Named & { archived: boolean }>;
}
export interface Budget extends Named {
  category: string; start_day: string; end_day: string; amount: string; realized: string; archived: boolean;
}
export interface Goal extends Named { amount: string; collected: string; target_day: string | null; completed: boolean }
export interface Due extends Named {
  amount: string;
  due_day: string | null;
  paid: number;
  participants: number;
  overdue: boolean;
  shares: Array<{ member: string; label: string; status: "PENDING" | "APPROVED" | "BELUM" }>;
}
export interface LedgerEntry {
  id: string;
  day: string;
  created_at: string;
  created_by: string;
  kind: EntryKind;
  status: EntryStatus;
  amount: string;
  note: string;
  receipt_url: string | null;
  category: string;
  category_detail: string | null;
  maker: string;
  self_approved: boolean;
  audit: Array<{ action: FinanceAction | "PERSONAL_RECORD"; at: string; actor: string; reason: string | null; self_approved: boolean }>;
}
export interface FinanceDetail {
  transactions: LedgerEntry[];
  monthly: Array<Summary & { month: string }>;
  status_counts: Partial<Record<EntryStatus, number>>;
  above_average: Array<{ id: string; day: string; note: string; amount: string }>;
  has_next: boolean;
  categories: Category[];
  budgets: Budget[];
  goals: Goal[];
  dues: Due[];
  members: Array<{ id: string; label: string }>;
}

export const kindLabels: Record<EntryKind, string> = {
  INCOME: "Pemasukan",
  EXPENSE: "Pengeluaran",
  SETORAN: "Setoran simpanan",
};

export const statusLabels: Record<EntryStatus, string> = {
  PENDING: "Menunggu",
  APPROVED: "Disetujui",
  REJECTED: "Ditolak",
  VOID: "Dibatalkan",
};

export const actionLabels: Record<FinanceAction | "PERSONAL_RECORD", string> = {
  CATEGORY_CREATE: "Tambah kategori",
  CATEGORY_RENAME: "Simpan nama kategori",
  CATEGORY_ARCHIVE: "Arsipkan kategori",
  DETAIL_CREATE: "Tambah subkategori",
  DETAIL_RENAME: "Simpan nama subkategori",
  DETAIL_ARCHIVE: "Arsipkan subkategori",
  BUDGET_CREATE: "Tambah anggaran",
  BUDGET_UPDATE: "Simpan anggaran",
  BUDGET_ARCHIVE: "Arsipkan anggaran",
  BUDGET_TRANSFER: "Transfer limit",
  GOAL_CREATE: "Tambah target",
  DUES_CREATE: "Buat iuran",
  DUES_PAYMENT: "Ajukan pencatatan pembayaran",
  TRANSACTION_SUBMIT: "Ajukan transaksi",
  APPROVE: "Setujui",
  SELF_APPROVE: "Setujui pengajuan sendiri",
  REJECT: "Tolak transaksi",
  VOID: "Batalkan transaksi",
  PERSONAL_RECORD: "Dicatat oleh pemilik",
};

const digits = new Intl.NumberFormat("id-ID");
export function rupiah(value: string): string {
  const trimmed = value.trim();
  const negative = trimmed.startsWith("-");
  const unsigned = negative ? trimmed.slice(1) : trimmed;
  const [integer, fraction] = unsigned.split(".");
  const whole = integer ? BigInt(integer) : BigInt(0);
  const formatted = `Rp\u00A0${digits.format(whole)}${fraction ? "," + fraction.padEnd(2, "0") : ""}`;
  return negative && (whole > BigInt(0) || Boolean(fraction && /[1-9]/.test(fraction))) ? `-${formatted}` : formatted;
}

const date = new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeZone: "Asia/Jakarta" });
export function calendarDay(value: string): string {
  return date.format(new Date(value));
}

export type PurchaseCategory =
  | "PKP_OFFLINE_UNDER_10M"
  | "PKP_OFFLINE_OVER_10M"
  | "NON_PKP"
  | "VENDOR"
  | "INTERNAL_OPERATIONAL";

export type DisbursementMethod = "PENGAJUAN_DANA" | "REIMBURSE" | "DP_PELUNASAN";

export type DisbursementStatus =
  | "DRAFT"
  | "SUBMITTED"
  | "VERIFIED"
  | "DISBURSED"
  | "SPJ_SUBMITTED"
  | "SETTLED"
  | "REJECTED";

export interface FundDisbursementItem {
  id: string;
  workspace_id: string;
  budget_id: string | null;
  budget_name: string | null;
  sub_event_label: string;
  item_name: string;
  purchase_category: PurchaseCategory;
  disbursement_method: DisbursementMethod;
  planned_rab_amount: string;
  requested_amount: string;
  realized_amount: string;
  variance_amount: string;
  needed_on_date: string | null;
  spj_due_date: string | null;
  mou_drive_url: string | null;
  spj_folder_drive_url: string | null;
  documents_verified: boolean;
  status: DisbursementStatus;
  submission_code: string;
  notes: string | null;
  requested_by: string;
  requester_name: string;
  verified_by: string | null;
  verifier_name: string | null;
  created_at: string;
  updated_at: string;
}

export interface DisbursementSubEventSummary {
  sub_event_label: string;
  item_count: number;
  planned_rab: string;
  requested: string;
  realized: string;
  variance: string;
}

export interface DisbursementSummary {
  total_count: number;
  active_count: number;
  pending_spj_count: number;
  settled_count: number;
  total_planned_rab: string;
  total_requested: string;
  total_realized: string;
  variance_rab_vs_realized: string;
  by_sub_event: DisbursementSubEventSummary[];
}

export interface DisbursementListResponse {
  can_verify: boolean;
  summary: DisbursementSummary;
  items: FundDisbursementItem[];
}

export const purchaseCategories: readonly PurchaseCategory[] = [
  "PKP_OFFLINE_UNDER_10M",
  "PKP_OFFLINE_OVER_10M",
  "NON_PKP",
  "VENDOR",
  "INTERNAL_OPERATIONAL",
];

export const purchaseCategoryLabels: Record<PurchaseCategory, string> = {
  PKP_OFFLINE_UNDER_10M: "PKP Offline (< Rp10 Jt)",
  PKP_OFFLINE_OVER_10M: "PKP Offline (≥ Rp10 Jt)",
  NON_PKP: "Non-PKP / UMKM",
  VENDOR: "Vendor / Kontrak MoU",
  INTERNAL_OPERATIONAL: "Operasional Internal",
};

export const disbursementMethods: readonly DisbursementMethod[] = [
  "PENGAJUAN_DANA",
  "REIMBURSE",
  "DP_PELUNASAN",
];

export const disbursementMethodLabels: Record<DisbursementMethod, string> = {
  PENGAJUAN_DANA: "Pengajuan Dana Awal",
  REIMBURSE: "Reimburse Nota",
  DP_PELUNASAN: "DP & Pelunasan",
};

export const disbursementStatuses: readonly DisbursementStatus[] = [
  "DRAFT",
  "SUBMITTED",
  "VERIFIED",
  "DISBURSED",
  "SPJ_SUBMITTED",
  "SETTLED",
  "REJECTED",
];

export const disbursementStatusLabels: Record<DisbursementStatus, string> = {
  DRAFT: "Draf",
  SUBMITTED: "Diajukan ke Sekbend",
  VERIFIED: "Terverifikasi",
  DISBURSED: "Dana Turun",
  SPJ_SUBMITTED: "SPJ Diunggah",
  SETTLED: "SPJ Tuntas",
  REJECTED: "Ditolak",
};

// Validasi tautan bukti nota agar penyimpanan file tetap berada di Google Drive/Docs.
const GOOGLE_RECEIPT_HOSTS = new Set(["drive.google.com", "docs.google.com"]);
const FINANCE_DOC_HOSTS = new Set(["drive.google.com", "docs.google.com", "www.canva.com", "canva.com"]);
const UNSAFE_URL_CHAR_RE = /[\s|<>"']/;

export function isGoogleReceiptUrl(raw: string): boolean {
  if (/[\r\n]/.test(raw)) return false;
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 500 || UNSAFE_URL_CHAR_RE.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    return (
      parsed.protocol === "https:" &&
      !parsed.username &&
      !parsed.password &&
      !parsed.port &&
      GOOGLE_RECEIPT_HOSTS.has(parsed.hostname) &&
      trimmed.toLowerCase().startsWith(`https://${parsed.hostname}/`)
    );
  } catch {
    return false;
  }
}

/** Validasi tautan berkas keuangan (MoU / Folder SPJ) ke domain Google Drive, Docs, atau Canva. */
export function isValidFinanceDocUrl(raw: string): boolean {
  if (/[\r\n]/.test(raw)) return false;
  const trimmed = raw.trim();
  if (!trimmed) return true;
  if (trimmed.length > 500 || UNSAFE_URL_CHAR_RE.test(trimmed)) return false;
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase();
    return (
      parsed.protocol === "https:" &&
      !parsed.username &&
      !parsed.password &&
      !parsed.port &&
      FINANCE_DOC_HOSTS.has(host) &&
      trimmed.toLowerCase().startsWith(`https://${host}/`)
    );
  } catch {
    return false;
  }
}

/** Menghitung selisih RAB Pesimis dikurangi Realisasi secara presisi berbasis BigInt (sen). */
export function computeRabVariance(plannedRab: string, realized: string): string {
  const negRealized = realized.trim().startsWith("-")
    ? realized.trim().slice(1)
    : `-${realized.trim()}`;
  return sumDecimalStrings([plannedRab, negRealized]);
}

// Penjumlahan nominal desimal hingga 2 angka di belakang koma secara presisi menggunakan BigInt (sen).
export function sumDecimalStrings(values: string[]): string {
  let totalCents = BigInt(0);
  for (const raw of values) {
    const cleaned = raw.trim();
    const match = cleaned.match(/^(-?)(\d+)(?:\.(\d{1,2}))?$/);
    if (!match) continue;
    const sign = match[1] === "-" ? BigInt(-1) : BigInt(1);
    const whole = BigInt(match[2]);
    const frac = BigInt((match[3] ?? "").padEnd(2, "0"));
    totalCents += sign * (whole * BigInt(100) + frac);
  }
  const negative = totalCents < BigInt(0);
  const abs = negative ? -totalCents : totalCents;
  const whole = abs / BigInt(100);
  const frac = abs % BigInt(100);
  const fracStr = frac === BigInt(0) ? "" : `.${frac.toString().padStart(2, "0").replace(/0+$/, "")}`;
  return `${negative ? "-" : ""}${whole.toString()}${fracStr}`;
}
