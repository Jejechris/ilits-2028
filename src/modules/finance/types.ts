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
  TRANSACTION_SUBMIT: ["category", "detail", "goal", "amount", "day", "note"],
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
  const [integer, fraction] = value.split(".");
  return `Rp ${digits.format(BigInt(integer))}${fraction ? "," + fraction.padEnd(2, "0") : ""}`;
}

const date = new Intl.DateTimeFormat("id-ID", { dateStyle: "medium", timeZone: "Asia/Jakarta" });
export function calendarDay(value: string): string {
  return date.format(new Date(value));
}
