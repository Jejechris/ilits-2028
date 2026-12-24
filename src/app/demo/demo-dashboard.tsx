"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Brand } from "@/components/brand";
import { CommandPalette, RailPinButton } from "@/components/command-palette";
import { DocViewerModal, type ViewerTarget } from "@/components/doc-viewer-modal";
import { buildGoogleEditUrl, buildGoogleEmbedUrl, parseGoogleResourceUrl } from "@/modules/docs/google-url";
import { applyDelayToRundown, getJakartaCountdown, type RundownRow } from "@/modules/event/rundown-utils";
import { extractTaskDraftsFromRows } from "@/modules/copilot/sheet-tasks";

type DemoTab = "ringkasan" | "keuangan" | "event" | "dokumen" | "pengumuman" | "copilot";

function TabIcon({ name }: { name: DemoTab }) {
  const props = {
    className: "rail-icon",
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.85,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    "aria-hidden": true,
  };

  switch (name) {
    case "ringkasan":
      return <svg {...props}><rect x="3" y="3" width="7" height="7" rx="1.5" /><rect x="14" y="3" width="7" height="7" rx="1.5" /><rect x="3" y="14" width="7" height="7" rx="1.5" /><rect x="14" y="14" width="7" height="7" rx="1.5" /></svg>;
    case "keuangan":
      return <svg {...props}><path d="M3 7a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z" /><path d="M16 12h.01M3 10h18" /></svg>;
    case "event":
      return <svg {...props}><rect x="3" y="5" width="18" height="16" rx="2" /><path d="M16 3v4M8 3v4M3 10h18" /></svg>;
    case "dokumen":
      return <svg {...props}><path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7Z" /></svg>;
    case "pengumuman":
      return <svg {...props}><path d="m3 11 18-5v12L3 13v-2Z" /><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6" /></svg>;
    case "copilot":
      return <svg {...props}><path d="m12 3 1.9 5.8a2 2 0 0 0 1.3 1.3L21 12l-5.8 1.9a2 2 0 0 0-1.3 1.3L12 21l-1.9-5.8a2 2 0 0 0-1.3-1.3L3 12l5.8-1.9a2 2 0 0 0 1.3-1.3L12 3Z" /></svg>;
  }
}

const TABS: { id: DemoTab; label: string }[] = [
  { id: "ringkasan", label: "Ringkasan" },
  { id: "keuangan", label: "Keuangan" },
  { id: "event", label: "Event Hub" },
  { id: "dokumen", label: "Dokumen" },
  { id: "pengumuman", label: "Pengumuman" },
  { id: "copilot", label: "AI Copilot" },
];

const TAB_IDS = new Set<string>(TABS.map((t) => t.id));

const SUB_EVENTS = [
  { name: "DEMO_Safari Faculty", date: "10 Jan 2027", countdown: "H-16", tasks: "2/4 tugas", progress: 68 },
  { name: "DEMO_Start Point", date: "17 Jan 2027", countdown: "H-23", tasks: "5/6 tugas", progress: 84 },
  { name: "DEMO_One Day Lecture", date: "24 Jan 2027", countdown: "H-30", tasks: "3/5 tugas", progress: 55 },
  { name: "DEMO_Technocraft Playhouse", date: "31 Jan 2027", countdown: "H-37", tasks: "4/4 tugas", progress: 100 },
];

const MEMBERS = [
  { email: "nadia.k@student.its.ac.id", role: "Kadiv", note: "Semua sub-event" },
  { email: "raka.p@student.its.ac.id", role: "Wakadiv", note: "Logistik & Perlengkapan" },
  { email: "sinta.m@student.its.ac.id", role: "Staff Ahli", note: "Bendahara & RAB" },
  { email: "dimas.a@student.its.ac.id", role: "Staff", note: "Sub-event: DEMO_Safari Faculty" },
];

const INITIAL_TRANSACTIONS = [
  { day: "2026-12-20", note: "DEMO_Termin sponsor utama", category: "Sponsor", kind: "INCOME", amount: "Rp15.000.000", raw: 15000000, status: "APPROVED", label: "Disetujui" },
  { day: "2026-12-22", note: "DEMO_Sewa tenda cadangan Safari", category: "Logistik", kind: "EXPENSE", amount: "Rp2.550.000", raw: 2550000, status: "APPROVED", label: "Disetujui" },
  { day: "2026-12-24", note: "DEMO_Cetak ID card panitia gelombang 2", category: "Perlengkapan", kind: "EXPENSE", amount: "Rp850.000", raw: 850000, status: "PENDING", label: "Menunggu admin lain" },
  { day: "2026-12-18", note: "DEMO_Koreksi double input konsumsi", category: "Konsumsi", kind: "EXPENSE", amount: "Rp420.000", raw: 420000, status: "VOID", label: "VOID" },
];

const CASHFLOW_MONTHS = [
  { label: "Sep", income: 4.5, expense: 1.8 },
  { label: "Okt", income: 7.2, expense: 3.1 },
  { label: "Nov", income: 9.8, expense: 4.4 },
  { label: "Des", income: 15.0, expense: 2.55 },
];

const INITIAL_TASKS = [
  { id: "t1", title: "DEMO_Siapkan meja registrasi", meta: "PJ: dimas.a · Pos Registrasi", progress: 82 },
  { id: "t2", title: "DEMO_Briefing LO Fakultas", meta: "PJ: raka.p · Pos Utama", progress: 100 },
  { id: "t3", title: "DEMO_Pasang tenda Plan B cuaca", meta: "PJ: nadia.k · Selasar Gedung A", progress: 45 },
];

const VIP_STATUS_OPTIONS = [
  "Belum Tiba",
  "Dalam Perjalanan (OTW)",
  "Transit / Holding Room",
  "Standby Backstage",
  "Sedang di Panggung",
  "Selesai",
] as const;

const INITIAL_VIPS = [
  { id: "v1", name: "Rektor & Jajaran Pimpinan ITS", role: "VVIP Opening", lo: "Sarah (LO VVIP)", location: "Holding Room Rektorat", status: "Transit / Holding Room", updatedAt: "07:40 WIB" },
  { id: "v2", name: "Presiden BEM ITS", role: "Sambutan Mahasiswa", lo: "Fian (Central Event)", location: "Sayap Kanan Panggung", status: "Standby Backstage", updatedAt: "07:55 WIB" },
  { id: "v3", name: "Keynote Speaker (Alumni)", role: "Talkshow Sesi 1", lo: "Dimas (LO Pembicara)", location: "Menuju Kampus Sukolilo", status: "Dalam Perjalanan (OTW)", updatedAt: "07:32 WIB" },
  { id: "v4", name: "Guest Star Performance", role: "Closing Ceremony", lo: "Anisa (LO Artist)", location: "Hotel Transit", status: "Belum Tiba", updatedAt: "—" },
];

type DemoDocKind = "SPREADSHEET" | "DRIVE_FOLDER" | "CANVA";

type DemoDoc = {
  id: string;
  title: string;
  kind: DemoDocKind;
  kindLabel: string;
  scope: string;
  range: string | null;
  note: string;
  url: string;
  headers?: string[];
  rows?: string[][];
  files?: { name: string; type: string; size: string; updated: string }[];
  canvaMeta?: { category: string; dims: string; owner: string };
};

const DOCS: DemoDoc[] = [
  {
    id: "d1",
    title: "DEMO_Rundown Safari Faculty",
    kind: "SPREADSHEET",
    kindLabel: "Google Sheets",
    scope: "DEMO_Safari Faculty",
    range: "Rundown!A1:D6",
    note: "Sheets Viewer read-only: data sinkron dari Google Sheets tanpa duplikasi file.",
    url: "https://docs.google.com/spreadsheets/",
    headers: ["Waktu (WIB)", "Sesi", "Lokasi / Pos", "PIC"],
    rows: [
      ["06.30–07.30", "Briefing & Cek Pos", "Pos Utama", "Raka"],
      ["07.30–08.30", "Registrasi & Scan QR", "Pintu Utama", "Dimas"],
      ["08.30–09.15", "Opening Ceremony", "Stage Akbar", "Nadia"],
      ["09.15–12.00", "Safari 6 Kluster Fakultas", "Gedung A–F", "LO Kluster"],
      ["12.00–13.00", "ISHOMA & Siaga Plan B", "Selasar Gedung A", "Logistik"],
    ],
  },
  {
    id: "d2",
    title: "DEMO_RAB Induk ILITS 2028",
    kind: "SPREADSHEET",
    kindLabel: "Google Sheets",
    scope: "Semua sub-event",
    range: "Ringkasan!A1:C5",
    note: "Sumber kebenaran anggaran di Google Sheets (read-only).",
    url: "https://docs.google.com/spreadsheets/",
    headers: ["Pos / Divisi", "Anggaran", "Realisasi"],
    rows: [
      ["Logistik & Tenda", "Rp6.000.000", "Rp2.550.000"],
      ["Perlengkapan & ID Card", "Rp2.500.000", "Rp0 (Pending)"],
      ["Sponsor Masuk", "Rp15.000.000", "Rp15.000.000"],
    ],
  },
  {
    id: "d3",
    title: "DEMO_Folder Brief Safari Faculty",
    kind: "DRIVE_FOLDER",
    kindLabel: "Folder Drive",
    scope: "DEMO_Safari Faculty",
    range: null,
    note: "Drive Viewer read-only: kumpulan SOP PDF, denah pos, dan briefing LO.",
    url: "https://drive.google.com/",
    files: [
      { name: "DEMO_Rundown_Safari_Faculty.pdf", type: "PDF", size: "1.4 MB", updated: "24 Des 2026" },
      { name: "DEMO_Denah_Pos_Registrasi.png", type: "Gambar", size: "2.8 MB", updated: "22 Des 2026" },
      { name: "DEMO_SOP_Plan_B_Cuaca.docx", type: "Dokumen", size: "420 KB", updated: "21 Des 2026" },
      { name: "DEMO_Daftar_39_HMD_Aktif.xlsx", type: "Sheet", size: "680 KB", updated: "20 Des 2026" },
    ],
  },
  {
    id: "d4",
    title: "DEMO_Backdrop Stage Akbar SP",
    kind: "CANVA",
    kindLabel: "Desain Canva",
    scope: "DEMO_Start Point",
    range: null,
    note: "Canva Design Vault: pratinjau langsung aset visual tanpa download/upload ulang.",
    url: "https://www.canva.com/",
    canvaMeta: { category: "Banner & Backdrop", dims: "600 × 300 cm (Print Ready)", owner: "Tim Media & Publikasi" },
  },
  {
    id: "d5",
    title: "DEMO_Signage Screening Barcode",
    kind: "CANVA",
    kindLabel: "Desain Canva",
    scope: "DEMO_Safari Faculty",
    range: null,
    note: "Penanda jalur barcode scanner, drop zone shuttle, dan pos medis.",
    url: "https://www.canva.com/",
    canvaMeta: { category: "Signage & Peta Rute", dims: "A1 Portrait (300 DPI)", owner: "Tim Dekorasi" },
  },
];

const INITIAL_FEED = [
  { id: "f1", kind: "weather_plan_b", badge: "Plan B cuaca", title: "Siaga tenda cadangan", scope: "DEMO_Safari Faculty", time: "24 Des 2026 · 14.20 WIB", body: "BMKG memprediksi hujan ringan pukul 13.00–15.00 WIB. Seluruh pos outdoor menyiapkan pindah ke selasar Gedung A.", delivery: "WhatsApp: Terkirim · Telegram: Terkirim" },
  { id: "f2", kind: "pos_checkin", badge: "Check-in pos", title: "Pos Registrasi siap dibuka", scope: "DEMO_Safari Faculty", time: "24 Des 2026 · 07.45 WIB", body: "Meja registrasi, banner, dan QR absensi sudah siap di pintu utama.", delivery: "WhatsApp: Dilewati · Telegram: Terkirim" },
  { id: "f3", kind: "delay_alert", badge: "Alert keterlambatan", title: "Soundcheck geser 15 menit", scope: "DEMO_Start Point", time: "23 Des 2026 · 19.10 WIB", body: "Vendor audio tiba pukul 19.25 WIB. Rundown malam tetap selesai tepat waktu.", delivery: "WhatsApp: Terkirim · Telegram: Terkirim" },
];

const COPILOT_ANSWERS: Record<string, string> = {
  "Ringkasan saldo & transaksi pending": "Saldo berjalan tercatat Rp12.450.000 (pemasukan Rp15.000.000, pengeluaran disetujui Rp2.550.000). Terdapat 1 transaksi menunggu persetujuan admin lain: DEMO_Cetak ID card panitia gelombang 2 (Rp850.000).",
  "Progres DEMO_Safari Faculty": "Sub-event DEMO_Safari Faculty (H-16 menuju 10 Jan 2027) berada di 68%. Pos Registrasi siap. 1 pengumuman aktif: Plan B cuaca — Siaga tenda cadangan.",
  "Status VIP & Pembicara": "Rektor ITS di Holding Room, Presiden BEM Standby Backstage, Keynote Speaker sedang OTW ke Sukolilo, dan Guest Star Belum Tiba.",
};

const BASE_RUNDOWN: RundownRow[] = [
  { id: "r1", start: "06:30", end: "07:30", title: "Briefing & Cek Pos", location: "Pos Utama", pic: "Raka" },
  { id: "r2", start: "07:30", end: "08:30", title: "Registrasi & Scan QR", location: "Pintu Utama", pic: "Dimas" },
  { id: "r3", start: "08:30", end: "09:15", title: "Opening Ceremony", location: "Stage Akbar", pic: "Nadia" },
  { id: "r4", start: "09:15", end: "12:00", title: "Safari 6 Kluster Fakultas", location: "Gedung A–F", pic: "LO Kluster" },
];

const SHEET_TASK_DRAFTS = extractTaskDraftsFromRows(
  "DEMO_Rundown Safari Faculty",
  BASE_RUNDOWN.map((r) => [`${r.start}–${r.end ?? ""}`, r.title, r.location ?? "", r.pic ?? ""]),
  4,
);

export function DemoDashboard() {
  const [tab, setTab] = useState<DemoTab>("ringkasan");
  const [selectedDoc, setSelectedDoc] = useState<DemoDoc>(DOCS[0]);
  const [docFilter, setDocFilter] = useState<"ALL" | DemoDocKind>("ALL");
  const [docViewMode, setDocViewMode] = useState<"native" | "embed">("native");
  const [modalTarget, setModalTarget] = useState<ViewerTarget | null>(null);
  const [customUrl, setCustomUrl] = useState("");
  const [customUrlError, setCustomUrlError] = useState<string | null>(null);
  const [rundownDelay, setRundownDelay] = useState(0);
  const [transactions, setTransactions] = useState(INITIAL_TRANSACTIONS);
  const [txNote, setTxNote] = useState("");
  const [txAmount, setTxAmount] = useState("");
  const [tasks, setTasks] = useState(INITIAL_TASKS);
  const [vips, setVips] = useState(INITIAL_VIPS);
  const [feedItems, setFeedItems] = useState(INITIAL_FEED);
  const [feedTitle, setFeedTitle] = useState("");
  const [feedBody, setFeedBody] = useState("");
  const [feedKind, setFeedKind] = useState<{ kind: string; badge: string }>({ kind: "announcement", badge: "Pengumuman" });
  const [question, setQuestion] = useState("");
  const [showDrafts, setShowDrafts] = useState(false);
  const [addedDraftIds, setAddedDraftIds] = useState<string[]>([]);
  const [history, setHistory] = useState<{ q: string; a: string; mode: string }[]>([
    {
      q: "Ringkasan saldo & transaksi pending",
      a: COPILOT_ANSWERS["Ringkasan saldo & transaksi pending"],
      mode: "Heuristik Demo",
    },
  ]);

  useEffect(() => {
    const syncFromHash = () => {
      const hash = window.location.hash.replace(/^#/, "");
      if (TAB_IDS.has(hash)) setTab(hash as DemoTab);
    };
    syncFromHash();
    window.addEventListener("hashchange", syncFromHash);
    return () => window.removeEventListener("hashchange", syncFromHash);
  }, []);

  function navigateTab(next: DemoTab) {
    setTab(next);
    if (typeof window !== "undefined") window.history.replaceState(null, "", `#${next}`);
  }

  function askCopilot(prompt: string) {
    const clean = prompt.trim();
    if (!clean) return;
    const answer = COPILOT_ANSWERS[clean]
      ?? `Mode demo (read-only): saldo Rp12.450.000, 4 sub-event (terdekat H-16: DEMO_Safari Faculty), ${DOCS.length} sumber Google/Canva, ${vips.length} tamu VIP, dan ${feedItems.length} pengumuman.`;
    setHistory((prev) => [{ q: clean, a: answer, mode: "Heuristik Demo" }, ...prev]);
    setQuestion("");
  }

  function addDemoTransaction(e: React.FormEvent) {
    e.preventDefault();
    const note = txNote.trim();
    const raw = Number(txAmount.replace(/[^\d]/g, ""));
    if (!note || !Number.isFinite(raw) || raw <= 0) return;
    const formatted = new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 }).format(raw);
    setTransactions((prev) => [{
      day: "2026-12-25",
      note,
      category: "Simulasi Demo",
      kind: "EXPENSE",
      amount: formatted,
      raw,
      status: "PENDING",
      label: "Menunggu admin lain",
    }, ...prev]);
    setTxNote("");
    setTxAmount("");
  }

  function bumpTask(id: string, delta: number) {
    setTasks((prev) => prev.map((t) => t.id === id ? { ...t, progress: Math.max(0, Math.min(100, t.progress + delta)) } : t));
  }

  function updateVipStatus(id: string, status: string) {
    const now = new Date();
    const time = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")} WIB`;
    setVips((prev) => prev.map((v) => v.id === id ? { ...v, status, updatedAt: time } : v));
  }

  function submitDemoFeed(e: React.FormEvent) {
    e.preventDefault();
    const t = feedTitle.trim();
    const b = feedBody.trim();
    if (!t || !b) return;
    setFeedItems((prev) => [{
      id: `f-${Date.now()}`,
      kind: feedKind.kind,
      badge: feedKind.badge,
      title: t,
      scope: "DEMO_Safari Faculty",
      time: "Baru saja · WIB",
      body: b,
      delivery: "WhatsApp: Simulasi Terkirim · Telegram: Simulasi Terkirim",
    }, ...prev]);
    setFeedTitle("");
    setFeedBody("");
  }

  function addDraftToTasks(draft: typeof SHEET_TASK_DRAFTS[number]) {
    if (addedDraftIds.includes(draft.id)) return;
    setTasks((prev) => [{ id: draft.id, title: draft.title, meta: draft.meta, progress: 0 }, ...prev]);
    setAddedDraftIds((prev) => [...prev, draft.id]);
  }

  function openCustomUrlModal(e: React.FormEvent) {
    e.preventDefault();
    setCustomUrlError(null);
    const parsed = parseGoogleResourceUrl(customUrl);
    if (!parsed) {
      setCustomUrlError("Tempel link resmi Google Sheets, Folder Google Drive, atau Desain Canva.");
      return;
    }
    setModalTarget({
      title:
        parsed.kind === "SPREADSHEET"
          ? "Google Sheets Live"
          : parsed.kind === "DRIVE_FOLDER"
            ? "Folder Google Drive Live"
            : "Desain Canva Live",
      kind: parsed.kind,
      externalUrl: parsed.normalizedUrl,
      previewUrl: buildGoogleEmbedUrl(parsed.kind, parsed.externalId),
      editUrl: buildGoogleEditUrl(parsed.kind, parsed.externalId),
    });
  }

  const avgEventProgress = Math.round(tasks.reduce((sum, t) => sum + t.progress, 0) / tasks.length);
  const safariCountdown = getJakartaCountdown("2027-01-10");
  const shiftedRundown = applyDelayToRundown(BASE_RUNDOWN, rundownDelay);
  const filteredDocs = docFilter === "ALL" ? DOCS : DOCS.filter((d) => d.kind === docFilter);

  return (
    <>
      <header className="app-top">
        <div className="app-top-inner">
          <div className="app-top-left">
            <Link className="brand-link" href="/login">
              <Brand />
            </Link>
            <span className="header-sep" aria-hidden="true">/</span>
            <span className="header-context">{TABS.find((t) => t.id === tab)?.label ?? "Ringkasan"}</span>
          </div>
          <div className="app-top-right">
            <CommandPalette
              items={[
                { id: "ringkasan", label: "Ringkasan", hint: "Overview saldo, H-16 countdown & anggota", action: () => navigateTab("ringkasan") },
                { id: "keuangan", label: "Keuangan", hint: "Saldo, grafik arus kas & simulasi", action: () => navigateTab("keuangan") },
                { id: "event", label: "Event Hub", hint: "Pos, VIP & Speaker Tracker, progres", action: () => navigateTab("event") },
                { id: "dokumen", label: "Dokumen, Sheets & Canva", hint: "Sheets Viewer, Drive Viewer & Canva Vault", action: () => navigateTab("dokumen") },
                { id: "pengumuman", label: "Pengumuman & Feed", hint: "Preset broadcast cepat & fan-out", action: () => navigateTab("pengumuman") },
                { id: "copilot", label: "AI Copilot", hint: "Analisa Sheet → Draft Tugas & tanya data", action: () => navigateTab("copilot") },
              ]}
            />
            <span className="header-status-chip">
              <span className="header-avatar" aria-hidden="true">NK</span>
              <span>Kadiv · Mode Demo</span>
            </span>
            <Link className="plain-button header-logout" href="/login">Kembali ke login</Link>
          </div>
        </div>
      </header>

      <div className="workspace-shell">
        <aside className="workspace-rail">
          <div className="rail-context">
            <strong>ILITS 2028 (Demo)</strong>
            <span>Kadiv · Mode Preview</span>
          </div>
          <nav className="rail-nav" aria-label="Navigasi mode demo">
            {TABS.map((item) => (
              <a
                key={item.id}
                href={`#${item.id}`}
                title={item.label}
                aria-current={tab === item.id ? "page" : undefined}
                onClick={(e) => {
                  e.preventDefault();
                  navigateTab(item.id);
                }}
              >
                <TabIcon name={item.id} />
                <span className="rail-label">{item.label}</span>
              </a>
            ))}
            <RailPinButton />
          </nav>
        </aside>

        <div className="workspace-content">
          <main id="konten" className="team page-surface" tabIndex={-1}>
            <p role="status" className="notice notice-info" style={{ marginBottom: "1.25rem" }}>
              <strong>Mode Demo aktif (Paket A + B).</strong> Coba <strong>Sheets/Drive/Canva Viewer</strong> di tab Dokumen, <strong>VIP Tracker</strong> di Event Hub, dan <strong>Analisa Sheet → Draft Tugas</strong> di AI Copilot.
            </p>

            {tab === "ringkasan" && (
              <div key="ringkasan" className="demo-panel-enter">
                <header className="team-header page-heading">
                  <div className="page-heading-bar">
                    <div className="heading-title-row">
                      <h1>ILITS 2028</h1>
                      <span className="role-pill">Kadiv</span>
                      <span className="overview-stat-pill" style={{ background: "var(--tone-event-bg)", color: "var(--tone-event)" }}>H-16 Safari Faculty</span>
                    </div>
                    <div className="quick-links-row" role="group" aria-label="Aksi cepat modul">
                      <button type="button" className="secondary" onClick={() => navigateTab("dokumen")}>Buka Sheets / Drive</button>
                      <button type="button" className="primary" onClick={() => navigateTab("pengumuman")}>Pengumuman</button>
                    </div>
                  </div>
                </header>

                <section aria-label="Ringkasan operasional" className="overview-strip">
                  <button type="button" className="overview-stat" onClick={() => navigateTab("keuangan")} style={{ textAlign: "left", cursor: "pointer" }}>
                    <div className="stat-head-row">
                      <span className="overview-stat-label">Saldo berjalan</span>
                      <span className="stat-icon-box" aria-hidden="true"><TabIcon name="keuangan" /></span>
                    </div>
                    <strong className="overview-stat-value">Rp12.450.000</strong>
                    <span className="overview-stat-hint">Buka keuangan ↗</span>
                  </button>
                  <button type="button" className="overview-stat" onClick={() => navigateTab("event")} style={{ textAlign: "left", cursor: "pointer" }}>
                    <div className="stat-head-row">
                      <span className="overview-stat-label">Sub-event aktif</span>
                      <span className="stat-icon-box" aria-hidden="true"><TabIcon name="event" /></span>
                    </div>
                    <strong className="overview-stat-value">{SUB_EVENTS.length}</strong>
                    <span className="overview-stat-hint">VIP &amp; Progres ↗</span>
                  </button>
                  <button type="button" className="overview-stat" onClick={() => navigateTab("dokumen")} style={{ textAlign: "left", cursor: "pointer" }}>
                    <div className="stat-head-row">
                      <span className="overview-stat-label">Sheets, Drive &amp; Canva</span>
                      <span className="stat-icon-box" aria-hidden="true"><TabIcon name="dokumen" /></span>
                    </div>
                    <strong className="overview-stat-value">{DOCS.length}</strong>
                    <span className="overview-stat-hint">Buka Viewer ↗</span>
                  </button>
                  <button type="button" className="overview-stat" onClick={() => navigateTab("pengumuman")} style={{ textAlign: "left", cursor: "pointer" }}>
                    <div className="stat-head-row">
                      <span className="overview-stat-label">Pengumuman terbaru</span>
                      <span className="stat-icon-box" aria-hidden="true"><TabIcon name="pengumuman" /></span>
                    </div>
                    <strong className="overview-stat-value overview-stat-title">{feedItems[0]?.title}</strong>
                    <span className="overview-stat-pill">{feedItems[0]?.badge}</span>
                  </button>
                </section>

                <div className="workspace-columns">
                  <section className="team-section workspace-card">
                    <div className="section-card-head">
                      <h2>Sub-event</h2>
                      <span className="section-count">{SUB_EVENTS.length}</span>
                    </div>
                    <ul className="team-list">
                      {SUB_EVENTS.map((ev) => (
                        <li key={ev.name} className="sub-event-row">
                          <a
                            href="#event"
                            className="workspace-link sub-event-link"
                            style={{ flexDirection: "column", alignItems: "stretch" }}
                            onClick={(e) => {
                              e.preventDefault();
                              navigateTab("event");
                            }}
                          >
                            <div style={{ display: "flex", flexWrap: "wrap", gap: ".25rem .75rem", justifyContent: "space-between", alignItems: "center" }}>
                              <span>{ev.name} <span className="role-pill role-pill-subtle" style={{ marginInlineStart: ".35rem", fontSize: ".72rem" }}>{ev.countdown}</span></span>
                              <span className="sub-event-meta">{ev.tasks} · {ev.progress}% ↗</span>
                            </div>
                            <div className="mini-progress" aria-hidden="true">
                              <div className="mini-progress-fill" data-complete={ev.progress === 100} style={{ width: `${ev.progress}%` }} />
                            </div>
                          </a>
                        </li>
                      ))}
                    </ul>
                  </section>

                  <section className="team-section workspace-card">
                    <div className="section-card-head">
                      <h2>Anggota</h2>
                      <span className="section-count">{MEMBERS.length}</span>
                    </div>
                    <ul className="team-list">
                      {MEMBERS.map((m) => (
                        <li key={m.email} className="team-member">
                          <div className="team-row">
                            <div>
                              <strong>{m.email}</strong>
                              <p className="team-muted" style={{ fontSize: ".85rem" }}>{m.note}</p>
                            </div>
                            <span className="role-pill role-pill-subtle">{m.role}</span>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </section>
                </div>
              </div>
            )}

            {tab === "keuangan" && (
              <div key="keuangan" className="finance finance-stack demo-panel-enter">
                <header className="page-heading">
                  <h1>Keuangan</h1>
                  <p className="description">Pencatatan, approval maker-checker, dan audit trail (simulasi interaktif lokal).</p>
                </header>
                <dl className="finance-summary">
                  <div className="finance-balance"><dt>Saldo berjalan</dt><dd>Rp12.450.000</dd></div>
                  <div><dt>Pemasukan disetujui</dt><dd>Rp15.000.000</dd></div>
                  <div><dt>Pengeluaran disetujui</dt><dd>Rp2.550.000</dd></div>
                </dl>

                <section className="workspace-card" aria-label="Grafik arus kas bulanan">
                  <div className="section-card-head">
                    <h2>Arus kas bulanan (juta Rp)</h2>
                    <div style={{ display: "flex", gap: ".75rem", fontSize: ".8rem", fontWeight: 620 }}>
                      <span style={{ color: "var(--tone-finance)" }}>● Masuk</span>
                      <span style={{ color: "var(--accent)" }}>● Keluar</span>
                    </div>
                  </div>
                  <svg viewBox="0 0 420 150" style={{ width: "100%", height: "auto", maxHeight: "10.5rem", marginTop: ".75rem" }} role="img" aria-label="Grafik batang pemasukan dan pengeluaran September sampai Desember 2026">
                    <line x1="20" y1="122" x2="400" y2="122" stroke="var(--line)" strokeWidth="1" />
                    <line x1="20" y1="74" x2="400" y2="74" stroke="var(--line)" strokeDasharray="3 4" strokeWidth="1" />
                    <line x1="20" y1="26" x2="400" y2="26" stroke="var(--line)" strokeDasharray="3 4" strokeWidth="1" />
                    {CASHFLOW_MONTHS.map((m, i) => {
                      const gx = 55 + i * 92;
                      const maxVal = 16;
                      const inH = Math.round((m.income / maxVal) * 96);
                      const outH = Math.round((m.expense / maxVal) * 96);
                      return (
                        <g key={m.label}>
                          <rect x={gx} y={122 - inH} width="24" height={inH} rx="5" fill="var(--tone-finance)"><title>{`${m.label} Masuk: Rp${m.income} jt`}</title></rect>
                          <rect x={gx + 28} y={122 - outH} width="24" height={outH} rx="5" fill="var(--accent)"><title>{`${m.label} Keluar: Rp${m.expense} jt`}</title></rect>
                          <text x={gx + 26} y="140" textAnchor="middle" fill="var(--muted)" fontSize="11" fontWeight="600">{m.label}</text>
                        </g>
                      );
                    })}
                  </svg>
                </section>

                <section className="workspace-card" aria-label="Simulasi pengajuan transaksi">
                  <h2 style={{ fontSize: "1.1rem" }}>Simulasi tambah transaksi demo</h2>
                  <form onSubmit={addDemoTransaction} className="team-form">
                    <div className="team-fields">
                      <div className="team-field">
                        <label htmlFor="demo-tx-note">Keterangan</label>
                        <input id="demo-tx-note" value={txNote} onChange={(e) => setTxNote(e.target.value)} placeholder="Contoh: DEMO_Cetak banner tambahan" maxLength={120} required />
                      </div>
                      <div className="team-field">
                        <label htmlFor="demo-tx-amount">Nominal (Rp)</label>
                        <input id="demo-tx-amount" inputMode="numeric" value={txAmount} onChange={(e) => setTxAmount(e.target.value)} placeholder="250000" required />
                      </div>
                    </div>
                    <button type="submit" className="primary">Tambah ke daftar pending</button>
                  </form>
                </section>

                <section className="finance-stack">
                  <h2>Transaksi terbaru ({transactions.length})</h2>
                  <ul className="finance-list">
                    {transactions.map((tx, idx) => (
                      <li key={`${tx.note}-${idx}`} className="cash-entry">
                        <div className="ledger-line">
                          <div className="ledger-date"><time>{tx.day}</time></div>
                          <div className="ledger-copy"><strong>{tx.note}</strong><p>{tx.category}</p></div>
                          <div className="ledger-value">
                            <span className="ledger-amount" data-kind={tx.kind}>{tx.kind === "INCOME" ? "+" : "-"}{tx.amount}</span>
                            <span className="finance-status" data-status={tx.status}>{tx.label}</span>
                          </div>
                        </div>
                      </li>
                    ))}
                  </ul>
                </section>
              </div>
            )}

            {tab === "event" && (
              <div key="event" className="event-shell demo-panel-enter">
                <header className="event-header page-heading">
                  <div className="heading-title-row">
                    <h1>DEMO_Safari Faculty</h1>
                    <span className="overview-stat-pill" style={{ background: "var(--tone-event-bg)", color: "var(--tone-event)" }}>H-16 · 10 Jan 2027</span>
                  </div>
                  <p className="description">Koordinasi pos, rundown <span className="event-timezone">WIB</span>, VIP &amp; Speaker Tracker, dan progres tugas.</p>
                </header>
                <dl className="event-overview">
                  <div><dt>Rata-rata progres</dt><dd>{avgEventProgress}%</dd></div>
                  <div><dt>Pos siap</dt><dd>3 / 4</dd></div>
                  <div><dt>Tugas aktif</dt><dd>{tasks.length}</dd></div>
                </dl>

                <section className="event-section team-section workspace-card">
                  <div className="section-card-head">
                    <h2>Simulasi Rundown WIB ({safariCountdown.label})</h2>
                    <div style={{ display: "flex", gap: ".35rem", flexWrap: "wrap" }} role="group" aria-label="Simulasi geser waktu rundown">
                      {[0, 15, 30, 60].map((mins) => (
                        <button
                          key={mins}
                          type="button"
                          className={rundownDelay === mins ? "primary" : "secondary"}
                          style={{ minHeight: "2.25rem", padding: ".2rem .6rem", fontSize: ".8rem" }}
                          onClick={() => setRundownDelay(mins)}
                        >
                          {mins === 0 ? "Normal" : `+${mins}m`}
                        </button>
                      ))}
                    </div>
                  </div>
                  <ul className="team-list">
                    {shiftedRundown.map((item) => (
                      <li key={item.id} className="event-plan-row">
                        <div className="event-agenda-time">
                          <time>{item.start}–{item.end} WIB</time>
                          <span>{rundownDelay > 0 ? `Geser +${rundownDelay} menit` : "Sesuai jadwal"}</span>
                        </div>
                        <div>
                          <strong>{item.title}</strong>
                          <p className="team-muted" style={{ fontSize: ".85rem" }}>{item.location} · PIC: {item.pic}</p>
                        </div>
                      </li>
                    ))}
                  </ul>
                </section>

                <section className="event-section team-section workspace-card">
                  <div className="section-card-head">
                    <h2>VIP &amp; Speaker Live Tracker</h2>
                    <span className="section-count">{vips.length}</span>
                  </div>
                  <ul className="team-list">
                    {vips.map((vip) => (
                      <li key={vip.id} className="team-row" style={{ alignItems: "center" }}>
                        <div>
                          <strong>{vip.name}</strong>
                          <p className="team-muted" style={{ fontSize: ".85rem" }}>{vip.role} · LO: {vip.lo} · {vip.location} ({vip.updatedAt})</p>
                        </div>
                        <select
                          aria-label={`Status ${vip.name}`}
                          value={vip.status}
                          onChange={(e) => updateVipStatus(vip.id, e.target.value)}
                          style={{ width: "auto", minWidth: "13rem", minHeight: "2.5rem", fontSize: ".875rem" }}
                        >
                          {VIP_STATUS_OPTIONS.map((opt) => <option key={opt} value={opt}>{opt}</option>)}
                        </select>
                      </li>
                    ))}
                  </ul>
                </section>

                <section className="event-section team-section">
                  <h2>Progres tugas (klik -10% / +10%)</h2>
                  <ul className="team-list event-list">
                    {tasks.map((task) => (
                      <li key={task.id} className="event-task">
                        <div className="event-row-head">
                          <div><h3>{task.title}</h3><p className="team-muted">{task.meta}</p></div>
                          <div style={{ display: "flex", alignItems: "center", gap: ".45rem", flexWrap: "wrap" }}>
                            <span className="event-percent">{task.progress}%</span>
                            <button type="button" className="secondary" style={{ minHeight: "2.25rem", padding: ".2rem .55rem", fontSize: ".8rem" }} onClick={() => bumpTask(task.id, -10)}>-10%</button>
                            <button type="button" className="secondary" style={{ minHeight: "2.25rem", padding: ".2rem .55rem", fontSize: ".8rem" }} onClick={() => bumpTask(task.id, 10)}>+10%</button>
                          </div>
                        </div>
                        <progress max={100} value={task.progress} aria-label={`Progres ${task.title}`} />
                      </li>
                    ))}
                  </ul>
                </section>
              </div>
            )}

            {tab === "dokumen" && (
              <div key="dokumen" className="docs-layout demo-panel-enter">
                <header className="page-heading">
                  <h1>Sheets, Drive &amp; Canva Viewer</h1>
                  <p className="description">Read-only Explorer + Canva Design Vault (contoh data dummy untuk uji coba viewer).</p>
                </header>

                <section className="workspace-card" aria-label="Buka link Google Sheets, Drive, atau Canva live">
                  <h2 style={{ fontSize: "1.05rem" }}>Coba Buka Popup Google Sheets / Drive / Canva Asli</h2>
                  <p className="team-muted" style={{ fontSize: ".85rem" }}>
                    Sama seperti di Central Event: tempel link Google Sheets (otomatis buka mode <strong>Full Editor</strong> &amp; <strong>Pratinjau Grid</strong>), Folder Google Drive, atau Desain Canva — langsung terbuka dalam modal in-app.
                  </p>
                  <form onSubmit={openCustomUrlModal} className="team-form" style={{ marginTop: ".5rem" }}>
                    <div className="team-field" style={{ width: "100%", maxWidth: "46rem" }}>
                      <label htmlFor="demo-live-doc-url">URL Google Sheets / Folder Drive / Canva</label>
                      <input
                        id="demo-live-doc-url"
                        type="url"
                        value={customUrl}
                        onChange={(e) => setCustomUrl(e.target.value)}
                        placeholder="https://docs.google.com/spreadsheets/d/... atau https://drive.google.com/drive/folders/..."
                        required
                      />
                    </div>
                    {customUrlError && <p role="alert" className="error">{customUrlError}</p>}
                    <button type="submit" className="primary">Buka Popup Live Viewer</button>
                  </form>
                </section>

                <div className="docs-toolbar" role="group" aria-label="Filter sumber">
                  {([
                    ["ALL", `Semua (${DOCS.length})`],
                    ["SPREADSHEET", "Google Sheets"],
                    ["DRIVE_FOLDER", "Folder Drive"],
                    ["CANVA", "Desain Canva"],
                  ] as const).map(([key, label]) => (
                    <button key={key} type="button" className={docFilter === key ? "primary" : "secondary"} onClick={() => setDocFilter(key)}>
                      {label}
                    </button>
                  ))}
                </div>

                <div className="docs-grid">
                  <section className="docs-list-panel">
                    <h2>Sumber terhubung</h2>
                    <ul className="docs-list">
                      {filteredDocs.map((doc) => (
                        <li key={doc.id} className={selectedDoc.id === doc.id ? "docs-item docs-item-active" : "docs-item"}>
                          <div className="docs-item-meta">
                            <span className="docs-badge">{doc.kindLabel}</span>
                            <span className="docs-scope">{doc.scope}</span>
                          </div>
                          <strong>{doc.title}</strong>
                          <div className="docs-item-actions">
                            <button type="button" className={selectedDoc.id === doc.id ? "primary" : "secondary"} onClick={() => { setSelectedDoc(doc); setDocViewMode("native"); }}>
                              Buka viewer
                            </button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  </section>

                  <section className="docs-preview-panel">
                    <div className="docs-preview-head">
                      <div>
                        <h2>{selectedDoc.title}</h2>
                        <p className="team-muted">{selectedDoc.note}</p>
                      </div>
                      <div style={{ display: "flex", gap: ".4rem", flexWrap: "wrap" }}>
                        <button type="button" className={docViewMode === "native" ? "primary" : "secondary"} style={{ minHeight: "2.35rem", fontSize: ".8rem" }} onClick={() => setDocViewMode("native")}>Viewer Tabel</button>
                        <button type="button" className={docViewMode === "embed" ? "primary" : "secondary"} style={{ minHeight: "2.35rem", fontSize: ".8rem" }} onClick={() => setDocViewMode("embed")}>Mode Embed</button>
                      </div>
                    </div>

                    {docViewMode === "embed" ? (
                      <div className="docs-file-row" style={{ padding: "1.5rem", background: "var(--paper)", textAlign: "center" }}>
                        <p><strong>Pratinjau Embed ({selectedDoc.kindLabel})</strong></p>
                        <p className="team-muted" style={{ marginTop: ".35rem" }}>Di workspace asli dengan link Google Sheets / Drive / Canva resmi, iframe read-only akan dirender langsung di sini.</p>
                        <a className="secondary" href={selectedDoc.url} target="_blank" rel="noopener noreferrer" style={{ marginTop: ".75rem" }}>Buka tautan sumber ↗</a>
                      </div>
                    ) : selectedDoc.rows && selectedDoc.headers ? (
                      <div className="docs-table-wrap">
                        <p className="team-muted">Range: {selectedDoc.range}</p>
                        <table className="docs-table">
                          <thead><tr>{selectedDoc.headers.map((h) => <th key={h}>{h}</th>)}</tr></thead>
                          <tbody>{selectedDoc.rows.map((row, rIdx) => <tr key={rIdx}>{row.map((cell, cIdx) => <td key={cIdx}>{cell}</td>)}</tr>)}</tbody>
                        </table>
                      </div>
                    ) : selectedDoc.files ? (
                      <ul className="docs-file-list">
                        {selectedDoc.files.map((f) => (
                          <li key={f.name} className="docs-file-row" style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: ".5rem" }}>
                            <div><strong>{f.name}</strong><p className="team-muted" style={{ fontSize: ".8rem" }}>{f.type} · {f.size}</p></div>
                            <span className="docs-scope">{f.updated}</span>
                          </li>
                        ))}
                      </ul>
                    ) : selectedDoc.canvaMeta ? (
                      <div className="docs-file-row" style={{ padding: "1.25rem", background: "linear-gradient(135deg, var(--accent-soft), var(--info-surface))" }}>
                        <span className="docs-badge" style={{ marginBottom: ".5rem", display: "inline-block" }}>{selectedDoc.canvaMeta.category}</span>
                        <h3>{selectedDoc.title}</h3>
                        <p className="team-muted" style={{ marginTop: ".35rem" }}>Ukuran: {selectedDoc.canvaMeta.dims} · Pemilik: {selectedDoc.canvaMeta.owner}</p>
                        <p style={{ marginTop: ".65rem", fontSize: ".875rem" }}>Klik <strong>Mode Embed</strong> untuk simulasi tampilan frame Canva `view?embed` di dalam aplikasi.</p>
                      </div>
                    ) : null}
                  </section>
                </div>
              </div>
            )}

            {tab === "pengumuman" && (
              <div key="pengumuman" className="feed-layout demo-panel-enter">
                <header className="page-heading">
                  <h1>Pengumuman &amp; Feed</h1>
                  <p className="description">Satu sumber kebenaran dengan preset broadcast cepat &amp; fan-out searah WA/Telegram.</p>
                </header>

                <section className="feed-card">
                  <div className="copilot-chips" role="group" aria-label="Preset broadcast cepat">
                    <button type="button" className="secondary" onClick={() => { setFeedKind({ kind: "delay_alert", badge: "Alert keterlambatan" }); setFeedTitle("Alert keterlambatan sesi"); setFeedBody("Perhatian tim lapangan: terdapat pergeseran rundown 15 menit. Mohon sesuaikan kesiapan pos."); }}>Preset: Alert keterlambatan</button>
                    <button type="button" className="secondary" onClick={() => { setFeedKind({ kind: "weather_plan_b", badge: "Plan B cuaca" }); setFeedTitle("Aktivasi Plan B cuaca"); setFeedBody("Potensi hujan ringan terdeteksi. Seluruh pos outdoor bersiap transisi ke selasar Gedung A."); }}>Preset: Plan B cuaca</button>
                    <button type="button" className="secondary" onClick={() => { setFeedKind({ kind: "pos_checkin", badge: "Check-in pos" }); setFeedTitle("Check-in Pos Utama siap"); setFeedBody("Pos Utama, audio, dan meja registrasi telah siap 100% beroperasi."); }}>Preset: Check-in pos</button>
                  </div>
                  <form className="feed-form" onSubmit={submitDemoFeed}>
                    <div className="field">
                      <label htmlFor="demo-feed-title">Judul pengumuman</label>
                      <input id="demo-feed-title" value={feedTitle} onChange={(e) => setFeedTitle(e.target.value)} placeholder="Pilih preset atau ketik judul…" required />
                    </div>
                    <div className="field">
                      <label htmlFor="demo-feed-body">Isi pesan</label>
                      <textarea id="demo-feed-body" rows={2} value={feedBody} onChange={(e) => setFeedBody(e.target.value)} placeholder="Isi pengumuman untuk tim lapangan…" required />
                    </div>
                    <button type="submit" className="primary" style={{ justifySelf: "start" }}>Terbitkan pengumuman demo</button>
                  </form>
                </section>

                <section className="feed-card">
                  <ul className="feed-list">
                    {feedItems.map((item) => (
                      <li key={item.id} className="feed-item">
                        <div className="feed-item-meta">
                          <span className={`feed-badge feed-badge-${item.kind}`}>{item.badge}</span>
                          <span className="team-muted">{item.scope} · {item.time}</span>
                        </div>
                        <h3>{item.title}</h3>
                        <p className="feed-item-body">{item.body}</p>
                        <ul className="feed-deliveries"><li>{item.delivery}</li></ul>
                      </li>
                    ))}
                  </ul>
                </section>
              </div>
            )}

            {tab === "copilot" && (
              <div key="copilot" className="copilot-layout demo-panel-enter">
                <header className="page-heading">
                  <h1>AI Copilot</h1>
                  <p className="description">Asisten read-only + <strong>Analisa Sheet → Draft Tugas</strong> (Paket B).</p>
                </header>

                <section className="copilot-card">
                  <div className="section-card-head">
                    <h2>Analisa Sheet → Draft Tugas</h2>
                    <button type="button" className="primary" onClick={() => setShowDrafts(true)}>Analisa DEMO_Rundown Safari</button>
                  </div>
                  {showDrafts && (
                    <ul className="team-list">
                      {SHEET_TASK_DRAFTS.map((draft) => {
                        const added = addedDraftIds.includes(draft.id);
                        return (
                          <li key={draft.id} className="team-row" style={{ alignItems: "center" }}>
                            <div>
                              <strong>{draft.title}</strong>
                              <p className="team-muted" style={{ fontSize: ".85rem" }}>{draft.meta} ({draft.source})</p>
                            </div>
                            <button type="button" className={added ? "secondary" : "primary"} disabled={added} onClick={() => addDraftToTasks(draft)}>
                              {added ? "Ditambahkan ✓" : "+ Tambahkan ke Event Hub"}
                            </button>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                </section>

                <section className="copilot-card">
                  <div className="copilot-chips">
                    {Object.keys(COPILOT_ANSWERS).map((chip) => (
                      <button key={chip} type="button" className="secondary" onClick={() => askCopilot(chip)}>{chip}</button>
                    ))}
                  </div>
                  <form className="copilot-form" onSubmit={(e) => { e.preventDefault(); askCopilot(question); }}>
                    <label htmlFor="demo-copilot-q">Tanya sesuatu tentang data demo</label>
                    <textarea id="demo-copilot-q" rows={2} value={question} onChange={(e) => setQuestion(e.target.value)} placeholder="Contoh: Berapa saldo saat ini?" />
                    <button type="submit" className="primary" style={{ justifySelf: "start" }}>Kirim pertanyaan</button>
                  </form>
                  <ul className="copilot-history">
                    {history.map((entry, idx) => (
                      <li key={idx} className="copilot-entry">
                        <div className="copilot-meta">
                          <span className="copilot-question">{entry.q}</span>
                          <span className="copilot-badge">{entry.mode}</span>
                        </div>
                        <p className="copilot-answer">{entry.a}</p>
                      </li>
                    ))}
                  </ul>
                </section>
              </div>
            )}
          </main>
        </div>
      </div>

      <DocViewerModal target={modalTarget} onClose={() => setModalTarget(null)} />
    </>
  );
}
