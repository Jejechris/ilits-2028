import type { OrgUnitType, Position } from "@/modules/access/policy";

export type RequestCategory =
  | "DESAIN"
  | "PUBLIKASI"
  | "SURAT"
  | "LOGISTIK"
  | "DANUS"
  | "ACARA"
  | "IT"
  | "LAINNYA";

export type RequestKind =
  | "GENERAL"
  | "SPK_PANITIA"
  | "PERSURATAN_BIROKRASI"
  | "BRIEF_DESAIN"
  | "LOGISTIK_VENUE";

export type LetterStage = "DRAFT" | "SUBMITTED_BIROKRASI" | "ACC_TTD";

export const letterTemplateTypes = [
  "PENGAJUAN_DOSEN_KADEP",
  "UNDANGAN_DOSEN_ODL",
  "UNDANGAN_DEKAN_ENDPO",
  "UNDANGAN_BEMF",
  "UNDANGAN_HMD_GABUNGAN",
  "UNDANGAN_GLADI",
  "SPK_PANITIA",
  "LAINNYA",
] as const;

export type LetterTemplateType = (typeof letterTemplateTypes)[number];

export interface SignoffMatrix {
  ketupel_signed?: boolean;
  menlu_signed?: boolean;
  menko_signed?: boolean;
  presbem_signed?: boolean;
}

export const bemSignoffSigners: ReadonlyArray<{ key: keyof SignoffMatrix; label: string; shortLabel: string }> = [
  { key: "ketupel_signed", label: "Ketua Pelaksana (PO ILITS)", shortLabel: "Ketupel" },
  { key: "menlu_signed", label: "Menteri Luar Negeri BEM ITS", shortLabel: "Menlu" },
  { key: "menko_signed", label: "Menteri Koordinator BEM ITS", shortLabel: "Menko" },
  { key: "presbem_signed", label: "Presiden BEM ITS", shortLabel: "PresBEM" },
];

export const letterTemplateLabels: Record<LetterTemplateType, string> = {
  PENGAJUAN_DOSEN_KADEP: "Pengajuan Pemateri Dosen ke Kadep",
  UNDANGAN_DOSEN_ODL: "Undangan Dosen Pemateri ODL",
  UNDANGAN_DEKAN_ENDPO: "Undangan Dekan (End Point / Sambutan)",
  UNDANGAN_BEMF: "Undangan & Koordinasi BEM-F",
  UNDANGAN_HMD_GABUNGAN: "Undangan Asistensi HMD Gabungan",
  UNDANGAN_GLADI: "Undangan Gladi Kotor / Gladi Bersih",
  SPK_PANITIA: "SPK Panitia (Izin Kuliah / LKMM)",
  LAINNYA: "Surat Birokrasi Lainnya",
};

export interface SpkDetails {
  nrp?: string;
  department?: string;
  event_name?: string;
  event_time?: string;
  excuse_reason?: string;
}

export interface SopPresetTemplate {
  key: string;
  label: string;
  unitHint: string;
  category: RequestCategory;
  requestKind: RequestKind;
  leadTimeBusinessDays: number;
  excludeWeekends: boolean;
  defaultPriority: RequestPriority;
  suggestedTitle: string;
  descriptionHint: string;
}

export type RequestPriority = "LOW" | "NORMAL" | "HIGH" | "URGENT";

export type RequestStatus =
  | "PENDING"
  | "APPROVED"
  | "IN_PROGRESS"
  | "REVISION_REQUESTED"
  | "COMPLETED"
  | "REJECTED"
  | "CANCELLED";

export type RequestAction =
  | "APPROVE"
  | "REJECT"
  | "START"
  | "REQUEST_REVISION"
  | "RESUBMIT"
  | "COMPLETE"
  | "CANCEL"
  | "COMMENT"
  | "UPDATE_LETTER";

export type RequestEventType =
  | "CREATED"
  | "APPROVED"
  | "REJECTED"
  | "STARTED"
  | "REVISION_REQUESTED"
  | "RESUBMITTED"
  | "COMPLETED"
  | "CANCELLED"
  | "COMMENT"
  | "NOTIFIED_WA"
  | "LETTER_UPDATED";

export type SlaState = "OVERDUE" | "DUE_SOON" | "ON_TRACK" | "DONE" | "NONE";

export interface SopChecklistItem {
  key: string;
  label: string;
  checked: boolean;
  required?: boolean;
  detail?: string;
}

export interface SopCategoryTemplate {
  minLeadDays: number;
  defaultMaxRevisions: number;
  summary: string;
  checklist: Array<{
    key: string;
    label: string;
    required: boolean;
    placeholder?: string;
  }>;
}

export interface OrgDirectoryUnit {
  id: string;
  name: string;
  unit_type: OrgUnitType | null;
  parent_workspace_id: string | null;
  parent_name: string | null;
  org_root_id: string | null;
  is_member: boolean;
  can_approve: boolean;
}

export interface RequestEventItem {
  id: string;
  event_type: RequestEventType;
  note: string | null;
  actor_name: string;
  created_at: string;
}

export interface ServiceRequestItem {
  id: string;
  org_root_id: string;
  source_workspace_id: string | null;
  source_name: string | null;
  target_workspace_id: string;
  target_name: string;
  target_unit_type: OrgUnitType | null;
  requester_id: string;
  requester_name: string;
  requester_username: string;
  category: RequestCategory;
  request_kind?: RequestKind;
  priority: RequestPriority;
  title: string;
  description: string;
  due_date: string | null;
  target_event_date?: string | null;
  lead_time_business_days?: number | null;
  exclude_weekends?: boolean;
  computed_request_deadline?: string | null;
  letter_number?: string | null;
  recipient_name?: string | null;
  letter_stage?: LetterStage | null;
  letter_template_type?: LetterTemplateType | null;
  signoff_matrix?: SignoffMatrix | null;
  draft_doc_url?: string | null;
  signed_doc_url?: string | null;
  spk_details?: SpkDetails | null;
  brief_url: string | null;
  deliverable_url: string | null;
  sop_checklist?: SopChecklistItem[];
  revision_count?: number;
  max_revisions?: number;
  whatsapp_target?: string | null;
  sla_state?: SlaState;
  status: RequestStatus;
  decided_by: string | null;
  decided_by_name: string | null;
  decided_at: string | null;
  decision_note: string | null;
  created_at: string;
  updated_at: string;
  can_approve: boolean;
  can_work: boolean;
  can_request_revision?: boolean;
  can_resubmit?: boolean;
  can_cancel: boolean;
  can_comment: boolean;
  can_update_letter?: boolean;
  events: RequestEventItem[];
}

export interface ServiceRequestsCounts {
  mine: number;
  mine_active: number;
  inbox: number;
  inbox_pending: number;
  all_org: number;
  sla_alert?: number;
  persuratan_spk?: number;
}

export interface ServiceRequestsListResponse {
  is_executive: boolean;
  units: OrgDirectoryUnit[];
  my_workspaces: Array<{
    id: string;
    name: string;
    unit_type: OrgUnitType | null;
    position: Position;
  }>;
  counts: ServiceRequestsCounts;
  requests: ServiceRequestItem[];
}

export interface RequestNotifyContext {
  id: string;
  title: string;
  category: RequestCategory;
  priority: RequestPriority;
  status: RequestStatus;
  due_date: string | null;
  deliverable_url: string | null;
  whatsapp_target: string | null;
  revision_count: number;
  max_revisions: number;
  source_name: string | null;
  target_name: string;
  requester_name: string;
}

export const requestCategories: RequestCategory[] = [
  "DESAIN",
  "PUBLIKASI",
  "SURAT",
  "LOGISTIK",
  "DANUS",
  "ACARA",
  "IT",
  "LAINNYA",
];

export const requestCategoryLabels: Record<RequestCategory, string> = {
  DESAIN: "Desain & Visual",
  PUBLIKASI: "Publikasi & Medsos",
  SURAT: "Surat & Perizinan",
  LOGISTIK: "Logistik & Perlengkapan",
  DANUS: "Dana Usaha & Sponsor",
  ACARA: "Dukungan Acara",
  IT: "Website & Sistem IT",
  LAINNYA: "Kebutuhan Lainnya",
};

export const requestKinds: RequestKind[] = [
  "GENERAL",
  "SPK_PANITIA",
  "PERSURATAN_BIROKRASI",
  "BRIEF_DESAIN",
  "LOGISTIK_VENUE",
];

export const requestKindLabels: Record<RequestKind, string> = {
  GENERAL: "Request Umum",
  SPK_PANITIA: "SPK Panitia (Izin Kuliah/LKMM)",
  PERSURATAN_BIROKRASI: "Persuratan Birokrasi",
  BRIEF_DESAIN: "Brief Desain & Media",
  LOGISTIK_VENUE: "Logistik & Venue",
};

export const letterStages: LetterStage[] = ["DRAFT", "SUBMITTED_BIROKRASI", "ACC_TTD"];

export const letterStageLabels: Record<LetterStage, string> = {
  DRAFT: "Draft Surat",
  SUBMITTED_BIROKRASI: "Masuk Birokrasi",
  ACC_TTD: "ACC & Tertandatangani",
};

/** Matriks preset SOP Request Lintas Divisi ILITS — lengkap 12 unit layanan (H-N hari kerja otomatis). */
export const sopPresetTemplates: readonly SopPresetTemplate[] = [
  {
    key: "sekbend-surat",
    label: "Sekretaris · Persuratan Birokrasi (H-10 HK)",
    unitHint: "Sekretaris (Sekbend)",
    category: "SURAT",
    requestKind: "PERSURATAN_BIROKRASI",
    leadTimeBusinessDays: 10,
    excludeWeekends: true,
    defaultPriority: "HIGH",
    suggestedTitle: "Pengajuan Surat Resmi Birokrasi / Perizinan (4 TTD BEM ITS)",
    descriptionHint: "Lengkapi instansi/pejabat tujuan, jenis surat resmi, tanggal acara, serta tautan draf Google Docs.",
  },
  {
    key: "sekbend-spk",
    label: "Sekretaris · SPK Panitia Izin Kuliah/LKMM (H-7 HK)",
    unitHint: "Sekretaris (Sekbend)",
    category: "SURAT",
    requestKind: "SPK_PANITIA",
    leadTimeBusinessDays: 7,
    excludeWeekends: true,
    defaultPriority: "NORMAL",
    suggestedTitle: "Permohonan SPK Panitia Izin Kuliah / LKMM",
    descriptionHint: "Lengkapi NRP, departemen, nama kegiatan, jam operasional, dan alasan izin kuliah/LKMM.",
  },
  {
    key: "opr-lte-large",
    label: "OPR–LTE · Perlengkapan & AV Teknis (H-14 HK)",
    unitHint: "OPR–LTE (Logistik & Perlengkapan)",
    category: "LOGISTIK",
    requestKind: "LOGISTIK_VENUE",
    leadTimeBusinessDays: 14,
    excludeWeekends: true,
    defaultPriority: "HIGH",
    suggestedTitle: "Pengadaan & Peminjaman Perlengkapan Besar / AV Sub-Event",
    descriptionHint: "Cantumkan daftar barang, spesifikasi mic/proyektor/kabel, jumlah unit, titik loading, dan jam bongkar.",
  },
  {
    key: "opr-sfs-venue",
    label: "OPR–SFS · Main Venue & Ruang 04.00 WIB (H-30 HK)",
    unitHint: "OPR–SFS (Space & Facility Support)",
    category: "LOGISTIK",
    requestKind: "LOGISTIK_VENUE",
    leadTimeBusinessDays: 30,
    excludeWeekends: true,
    defaultPriority: "HIGH",
    suggestedTitle: "Booking & Perizinan Main Venue / Ruangan Utama",
    descriptionHint: "Sertakan kapasitas peserta, ruang cadangan, prioritas pembukaan 04.00 WIB, dan jadwal survei lokasi.",
  },
  {
    key: "opr-medical-standby",
    label: "OPR–Medical · Tim P3K & Pos Medis (H-10 HK)",
    unitHint: "OPR–Medical",
    category: "ACARA",
    requestKind: "LOGISTIK_VENUE",
    leadTimeBusinessDays: 10,
    excludeWeekends: true,
    defaultPriority: "HIGH",
    suggestedTitle: "Permintaan Siaga Tim Medis & Obat P3K Sub-Event",
    descriptionHint: "Cantumkan titik pos medis, estimasi jumlah peserta, rute mobilitas (Jalur Gaza), dan kebutuhan ambulans/tandu.",
  },
  {
    key: "opr-consumption-order",
    label: "OPR–Consumption · Konsumsi Panitia/VIP/HMD (H-10 HK)",
    unitHint: "OPR–Consumption",
    category: "LOGISTIK",
    requestKind: "LOGISTIK_VENUE",
    leadTimeBusinessDays: 10,
    excludeWeekends: true,
    defaultPriority: "HIGH",
    suggestedTitle: "Pengadaan Konsumsi Panitia, Narasumber, & Delegasi HMD",
    descriptionHint: "Rincikan porsi VIP/Dosen, delegasi HMD sesuai kuota, panitia lapangan, alergi khusus, serta jam distribusi.",
  },
  {
    key: "mamod-content",
    label: "Material & Method · Materi & Modul Acara (H-20 HK)",
    unitHint: "Material & Method (MAMOD)",
    category: "ACARA",
    requestKind: "GENERAL",
    leadTimeBusinessDays: 20,
    excludeWeekends: true,
    defaultPriority: "NORMAL",
    suggestedTitle: "Penyusunan Materi, TOR, atau Bank Soal Pre/Post-Test",
    descriptionHint: "Cantumkan profil pemateri/peserta, durasi sesi, capaian materi, dan tenggat asistensi.",
  },
  {
    key: "damen-data-qr",
    label: "Data Management · Database & QR Presensi (H-10 HK)",
    unitHint: "Data Management (DAMEN)",
    category: "IT",
    requestKind: "GENERAL",
    leadTimeBusinessDays: 10,
    excludeWeekends: true,
    defaultPriority: "HIGH",
    suggestedTitle: "Integrasi Data Peserta, Kloter Rotasi, & QR Presensi",
    descriptionHint: "Jelaskan skema kolom pendaftaran, pembagian kloter departemen, kebutuhan QR presensi, dan target ekspor.",
  },
  {
    key: "webdev-feature",
    label: "IT Dev (Web Dev) · Halaman & Fitur Web (H-22 HK)",
    unitHint: "IT Dev (Web Dev)",
    category: "IT",
    requestKind: "GENERAL",
    leadTimeBusinessDays: 22,
    excludeWeekends: true,
    defaultPriority: "HIGH",
    suggestedTitle: "Pengembangan Halaman / Fitur Website ILITS",
    descriptionHint: "Uraikan alur pengguna, data yang perlu tampil, aset pendukung, dan target tanggal live.",
  },
  {
    key: "er-stakeholder-pr",
    label: "External Relation · Koordinasi HMD/Dekan/Forda (H-14 HK)",
    unitHint: "External Relation (ER / PR / Forda)",
    category: "ACARA",
    requestKind: "GENERAL",
    leadTimeBusinessDays: 14,
    excludeWeekends: true,
    defaultPriority: "HIGH",
    suggestedTitle: "Koordinasi Eksternal Dekanat, HMD/BEM-F, atau Korwil Forda",
    descriptionHint: "Sebutkan lembaga/pejabat tujuan, jadwal asistensi/kunjungan, LO pendamping, dan surat rujukan.",
  },
  {
    key: "bnm-ms-cd",
    label: "Branding & Marketing · Desain & Publikasi (H-10 HK)",
    unitHint: "Branding & Marketing (BNM — CD / MS)",
    category: "DESAIN",
    requestKind: "BRIEF_DESAIN",
    leadTimeBusinessDays: 10,
    excludeWeekends: true,
    defaultPriority: "NORMAL",
    suggestedTitle: "Brief Desain, Bumper Layar, & Publikasi Medsos",
    descriptionHint: "Sertakan rasio kanvas, copywriting final, daftar logo wajib, dan kanal/tanggal publikasi.",
  },
  {
    key: "decor-install",
    label: "Decoration · Dekorasi & Instalasi (H-30 HK)",
    unitHint: "Decoration (DECOR)",
    category: "DESAIN",
    requestKind: "BRIEF_DESAIN",
    leadTimeBusinessDays: 30,
    excludeWeekends: true,
    defaultPriority: "NORMAL",
    suggestedTitle: "Konsep & Produksi Dekorasi Area Sub-Event",
    descriptionHint: "Jelaskan tema visual, dimensi titik instalasi, kebutuhan bahan, serta jadwal pemasangan H-1.",
  },
  {
    key: "finance-fundraising",
    label: "Finance–Fundraising · Sponsor & Danus (H-14 HK)",
    unitHint: "Finance–Fundraising (Danus / Sponsor)",
    category: "DANUS",
    requestKind: "GENERAL",
    leadTimeBusinessDays: 14,
    excludeWeekends: true,
    defaultPriority: "NORMAL",
    suggestedTitle: "Dukungan Pendanaan, Paket Benefit Sponsor, atau Aktivasi Danus",
    descriptionHint: "Sertakan rincian kebutuhan anggaran/benefit sponsor, proyeksi eksposur, serta jadwal serah terima bukti.",
  },
];

export const requestPriorities: RequestPriority[] = ["LOW", "NORMAL", "HIGH", "URGENT"];

export const requestPriorityLabels: Record<RequestPriority, string> = {
  LOW: "Santai",
  NORMAL: "Normal",
  HIGH: "Tinggi",
  URGENT: "Mendesak",
};

export const requestStatuses: RequestStatus[] = [
  "PENDING",
  "APPROVED",
  "IN_PROGRESS",
  "REVISION_REQUESTED",
  "COMPLETED",
  "REJECTED",
  "CANCELLED",
];

export const requestStatusLabels: Record<RequestStatus, string> = {
  PENDING: "Menunggu Approval",
  APPROVED: "Disetujui Divisi",
  IN_PROGRESS: "Sedang Dikerjakan",
  REVISION_REQUESTED: "Perlu Revisi",
  COMPLETED: "Selesai",
  REJECTED: "Ditolak",
  CANCELLED: "Dibatalkan",
};

export const requestEventLabels: Record<RequestEventType, string> = {
  CREATED: "Request dibuat",
  APPROVED: "Disetujui divisi tujuan",
  REJECTED: "Ditolak divisi tujuan",
  STARTED: "Mulai dikerjakan",
  REVISION_REQUESTED: "Diminta revisi (SOP)",
  RESUBMITTED: "Hasil revisi dikirim ulang",
  COMPLETED: "Selesai & diserahkan",
  CANCELLED: "Dibatalkan pemohon",
  COMMENT: "Catatan diskusi",
  NOTIFIED_WA: "Notifikasi WA Fonnte",
  LETTER_UPDATED: "Berkas surat/SPK diperbarui",
};

export const slaStateLabels: Record<SlaState, string> = {
  OVERDUE: "Lewat SLA",
  DUE_SOON: "Mendekati Tenggat (H-2)",
  ON_TRACK: "Sesuai SLA",
  DONE: "Tuntas",
  NONE: "Tanpa Tenggat",
};

/** Template SOP & checklist wajib per kategori request (siap disesuaikan dengan SOP resmi ILITS 2028). */
export const sopTemplatesByCategory: Record<RequestCategory, SopCategoryTemplate> = {
  DESAIN: {
    minLeadDays: 7,
    defaultMaxRevisions: 2,
    summary: "Aturan SOP Kreatif: ajukan minimal H-7 sebelum tayang, lengkapi rasio/ukuran, teks final, dan logo wajib. Maksimal 2× putaran revisi.",
    checklist: [
      { key: "size_ratio", label: "Ukuran / rasio kanvas sudah jelas (mis. 4:5 Feed, 9:16 Story, A3 Cetak)", required: true, placeholder: "Mis. 1080x1350 (4:5) & 1080x1920 (9:16)" },
      { key: "copy_final", label: "Teks / copywriting wajib sudah final dan bebas typo", required: true },
      { key: "logos_ready", label: "Daftar logo wajib (ITS, ILITS 2028, sponsor/HMD) sudah ditentukan", required: true },
      { key: "lead_h7", label: "Pengajuan mematuhi batas H-7 SOP atau menyertakan alasan mendesak", required: false },
    ],
  },
  PUBLIKASI: {
    minLeadDays: 5,
    defaultMaxRevisions: 2,
    summary: "Aturan SOP Publikasi: ajukan minimal H-5 sebelum jadwal unggah beserta caption final, kanal target, dan waktu tayang.",
    checklist: [
      { key: "channel_target", label: "Kanal publikasi jelas (IG Feed/Reels, TikTok, LinkedIn, OA)", required: true, placeholder: "Mis. IG Feed + Story @inilhoits" },
      { key: "caption_final", label: "Draf caption, tagar resmi, dan akun mention sudah lengkap", required: true },
      { key: "schedule_slot", label: "Tanggal & jam tayang WIB sudah disepakati", required: true },
    ],
  },
  SURAT: {
    minLeadDays: 5,
    defaultMaxRevisions: 2,
    summary: "Aturan SOP Kestari: ajukan minimal H-5 dengan nama instansi tujuan, nomor surat rujukan/kode kegiatan, dan tanggal pemakaian.",
    checklist: [
      { key: "institution", label: "Nama instansi / pejabat tujuan & jabatan penerima lengkap", required: true, placeholder: "Mis. Kepala SMA Negeri 5 Surabaya" },
      { key: "ref_number", label: "Nomor surat rujukan / kode agenda & perihal surat jelas", required: true },
      { key: "usage_date", label: "Tanggal pemakaian / tenggat tanda tangan PO & Dirmawa tercantum", required: true },
    ],
  },
  LOGISTIK: {
    minLeadDays: 5,
    defaultMaxRevisions: 2,
    summary: "Aturan SOP Perlengkapan: cantumkan daftar barang/jumlah pasti, lokasi pengantaran, dan jam loading/bongkar.",
    checklist: [
      { key: "item_qty", label: "Daftar barang, spesifikasi teknis, dan jumlah unit sudah pasti", required: true },
      { key: "venue_time", label: "Lokasi gedung/pos & jam loading/pengembalian jelas", required: true },
    ],
  },
  DANUS: {
    minLeadDays: 7,
    defaultMaxRevisions: 2,
    summary: "Aturan SOP Danus & Sponsor: sertakan rincian paket/benefit, nilai target, serta bukti pendukung Drive/Canva.",
    checklist: [
      { key: "benefit_spec", label: "Rincian kewajiban / benefit sponsor atau produk danus lengkap", required: true },
      { key: "approval_pic", label: "PIC divisi pemohon dan target waktu realisasi sudah jelas", required: true },
    ],
  },
  ACARA: {
    minLeadDays: 5,
    defaultMaxRevisions: 2,
    summary: "Aturan SOP Acara: lampirkan keterkaitan rundown, durasi slot, serta kebutuhan teknis panggung/MC/LO.",
    checklist: [
      { key: "rundown_slot", label: "Slot rundown & estimasi durasi segmen sudah tercantum", required: true },
      { key: "tech_needs", label: "Kebutuhan kru/MC/LO atau perlengkapan teknis jelas", required: true },
    ],
  },
  IT: {
    minLeadDays: 5,
    defaultMaxRevisions: 2,
    summary: "Aturan SOP IT Dev: jelaskan alur fitur/halaman, data yang tampil, serta batas waktu rilis.",
    checklist: [
      { key: "feature_scope", label: "Alur pengguna & cakupan perubahan halaman/data tertulis jelas", required: true },
      { key: "asset_copy", label: "Teks, tautan, atau aset visual pendukung sudah tersedia", required: true },
    ],
  },
  LAINNYA: {
    minLeadDays: 3,
    defaultMaxRevisions: 2,
    summary: "Sertakan spesifikasi kebutuhan, tenggat waktu realistis, dan referensi pendukung agar mudah ditinjau divisi tujuan.",
    checklist: [
      { key: "clear_scope", label: "Tujuan, output yang diharapkan, dan PIC koordinasi sudah jelas", required: true },
    ],
  },
};

const REFERENCE_URL_PATTERN = /^https:\/\/(drive\.google\.com|docs\.google\.com|www\.canva\.com|canva\.com)\//i;

/** Memvalidasi tautan brief/hasil kerja agar tetap menunjuk sumber kebenaran Google/Canva. */
export function isValidReferenceUrl(url: string): boolean {
  const trimmed = url.trim();
  if (!trimmed) return true;
  if (trimmed.length > 500) return false;
  return REFERENCE_URL_PATTERN.test(trimmed);
}

/** Memvalidasi format tanggal ISO sederhana YYYY-MM-DD. */
export function isValidIsoDate(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return true;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return false;
  const parsed = new Date(`${trimmed}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(trimmed);
}

/**
 * Menghitung tenggat mundur secara deterministik (identik dengan SQL
 * `requests_ops.subtract_business_days`) dalam satuan hari kerja (Senin–Jumat)
 * atau hari kalender jika `excludeWeekends = false`.
 */
export function subtractBusinessDays(
  targetDateIso: string,
  businessDays: number,
  excludeWeekends = true,
): string | null {
  const trimmed = targetDateIso.trim();
  if (!trimmed || !isValidIsoDate(trimmed)) return null;
  if (!Number.isInteger(businessDays) || businessDays < 0 || businessDays > 3650) return null;

  const cursor = new Date(`${trimmed}T00:00:00Z`);
  if (businessDays === 0) return trimmed;

  if (!excludeWeekends) {
    cursor.setUTCDate(cursor.getUTCDate() - businessDays);
    return cursor.toISOString().slice(0, 10);
  }

  let remaining = businessDays;
  while (remaining > 0) {
    cursor.setUTCDate(cursor.getUTCDate() - 1);
    const dayOfWeek = cursor.getUTCDay();
    if (dayOfWeek !== 0 && dayOfWeek !== 6) {
      remaining -= 1;
    }
  }

  return cursor.toISOString().slice(0, 10);
}

/** Mengevaluasi kelengkapan 4 tanda tangan berjenjang BEM ITS (Ketupel, Menlu, Menko, PresBEM). */
export function evaluateBemSignoffMatrix(matrix: SignoffMatrix | null | undefined): {
  signedCount: number;
  totalRequired: number;
  complete: boolean;
  pendingSigners: string[];
  signedSigners: string[];
} {
  const safe = matrix ?? {};
  const pendingSigners: string[] = [];
  const signedSigners: string[] = [];

  for (const signer of bemSignoffSigners) {
    if (safe[signer.key] === true) {
      signedSigners.push(signer.shortLabel);
    } else {
      pendingSigners.push(signer.shortLabel);
    }
  }

  return {
    signedCount: signedSigners.length,
    totalRequired: bemSignoffSigners.length,
    complete: signedSigners.length === bemSignoffSigners.length,
    pendingSigners,
    signedSigners,
  };
}

/** Menghitung status SLA request secara deterministik berbasis tanggal WIB (YYYY-MM-DD). */
export function computeSlaState(
  status: RequestStatus,
  dueDate: string | null,
  todayIso: string,
): SlaState {
  if (status === "COMPLETED" || status === "REJECTED" || status === "CANCELLED") return "DONE";
  if (!dueDate || !isValidIsoDate(dueDate)) return "NONE";
  const dueMs = Date.parse(`${dueDate}T00:00:00Z`);
  const todayMs = Date.parse(`${todayIso}T00:00:00Z`);
  const diffDays = Math.floor((dueMs - todayMs) / 86_400_000);
  if (diffDays < 0) return "OVERDUE";
  if (diffDays <= 2) return "DUE_SOON";
  return "ON_TRACK";
}

/** Format pesan notifikasi WA Fonnte searah (tanpa menu bot dua arah) saat status request berubah. */
export function formatRequestWaNotification(input: {
  eventLabel: string;
  ctx: RequestNotifyContext;
  actorName: string;
  note?: string | null;
  appUrl: string;
}): string {
  const flow = input.ctx.source_name
    ? `${input.ctx.source_name} -> ${input.ctx.target_name}`
    : input.ctx.target_name;
  const lines = [
    `[REQUEST ILITS 2028 · ${input.eventLabel.toUpperCase()}]`,
    `Judul: ${input.ctx.title}`,
    `Alur: ${flow} (${requestCategoryLabels[input.ctx.category]})`,
    `Status: ${requestStatusLabels[input.ctx.status]} · Prioritas: ${requestPriorityLabels[input.ctx.priority]}`,
  ];
  if (input.ctx.due_date) {
    lines.push(`Tenggat: ${input.ctx.due_date}`);
  }
  if (input.ctx.status === "REVISION_REQUESTED") {
    lines.push(`Putaran revisi: ${input.ctx.revision_count}/${input.ctx.max_revisions}`);
  }
  if (input.note?.trim()) {
    lines.push(`Catatan (${input.actorName}): ${input.note.trim()}`);
  }
  if (input.ctx.deliverable_url) {
    lines.push(`Hasil kerja: ${input.ctx.deliverable_url}`);
  }
  lines.push(`Tindak lanjuti di web: ${input.appUrl}`);
  return lines.join("\n");
}
