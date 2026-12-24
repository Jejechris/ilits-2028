"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Brand } from "@/components/brand";
import { CommandPalette, RailPinButton } from "@/components/command-palette";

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
  { name: "DEMO_Safari Faculty", tasks: "2/4 tugas", progress: 68 },
  { name: "DEMO_Start Point", tasks: "5/6 tugas", progress: 84 },
  { name: "DEMO_One Day Lecture", tasks: "3/5 tugas", progress: 55 },
  { name: "DEMO_Technocraft Playhouse", tasks: "4/4 tugas", progress: 100 },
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

type DemoDoc = {
  id: string;
  title: string;
  kind: string;
  scope: string;
  range: string | null;
  note: string;
  headers?: string[];
  rows?: string[][];
};

const DOCS: DemoDoc[] = [
  {
    id: "d1",
    title: "DEMO_RAB Induk ILITS 2028",
    kind: "Spreadsheet",
    scope: "Semua sub-event",
    range: "Ringkasan!A1:F12",
    note: "Sumber kebenaran anggaran di Google Sheets (read-only).",
    headers: ["Pos / Divisi", "Anggaran", "Realisasi"],
    rows: [
      ["Logistik & Tenda", "Rp6.000.000", "Rp2.550.000"],
      ["Perlengkapan & ID Card", "Rp2.500.000", "Rp0 (Pending)"],
      ["Sponsor Masuk", "Rp15.000.000", "Rp15.000.000"],
    ],
  },
  {
    id: "d2",
    title: "DEMO_Folder Brief Safari Faculty",
    kind: "Folder Drive",
    scope: "DEMO_Safari Faculty",
    range: null,
    note: "Kumpulan rundown PDF, denah pos, dan checklist hari-H.",
  },
  {
    id: "d3",
    title: "DEMO_Timeline Media Partner",
    kind: "Spreadsheet",
    scope: "Semua sub-event",
    range: "Jadwal!A1:E20",
    note: "Jadwal publikasi lintas divisi.",
    headers: ["Konten", "Kanal", "Tayang (WIB)"],
    rows: [
      ["Teaser Safari Faculty", "Instagram Reels", "28 Des 2026"],
      ["Open Reg Volunteer", "Story & X", "02 Jan 2027"],
      ["Info Plan B Cuaca", "Channel WA", "09 Jan 2027"],
    ],
  },
];

const FEED = [
  { id: "f1", kind: "weather_plan_b", badge: "Plan B cuaca", title: "Siaga tenda cadangan", scope: "DEMO_Safari Faculty", time: "24 Des 2026 · 14.20 WIB", body: "BMKG memprediksi hujan ringan pukul 13.00–15.00 WIB. Seluruh pos outdoor menyiapkan pindah ke selasar Gedung A.", delivery: "WhatsApp: Terkirim · Telegram: Terkirim" },
  { id: "f2", kind: "pos_checkin", badge: "Check-in pos", title: "Pos Registrasi siap dibuka", scope: "DEMO_Safari Faculty", time: "24 Des 2026 · 07.45 WIB", body: "Meja registrasi, banner, dan QR absensi sudah siap di pintu utama.", delivery: "WhatsApp: Dilewati · Telegram: Terkirim" },
  { id: "f3", kind: "delay_alert", badge: "Alert keterlambatan", title: "Soundcheck geser 15 menit", scope: "DEMO_Start Point", time: "23 Des 2026 · 19.10 WIB", body: "Vendor audio tiba pukul 19.25 WIB. Rundown malam tetap selesai tepat waktu.", delivery: "WhatsApp: Terkirim · Telegram: Terkirim" },
];

const COPILOT_ANSWERS: Record<string, string> = {
  "Ringkasan saldo & transaksi pending": "Saldo berjalan tercatat Rp12.450.000 (pemasukan Rp15.000.000, pengeluaran disetujui Rp2.550.000). Terdapat 1 transaksi menunggu persetujuan admin lain: DEMO_Cetak ID card panitia gelombang 2 (Rp850.000).",
  "Progres DEMO_Safari Faculty": "Sub-event DEMO_Safari Faculty saat ini berada di 68% (2/4 tugas selesai). Pos Registrasi sudah ditandai Siap. Ada 1 pengumuman aktif: Plan B cuaca — Siaga tenda cadangan.",
  "Ada pengumuman darurat terbaru?": "Ada 1 Plan B cuaca (DEMO_Safari Faculty) dan 1 Alert keterlambatan (DEMO_Start Point). Kedua pengumuman telah tercatat di log fan-out WhatsApp & Telegram.",
};

export function DemoDashboard() {
  const [tab, setTab] = useState<DemoTab>("ringkasan");
  const [selectedDoc, setSelectedDoc] = useState<DemoDoc>(DOCS[0]);
  const [transactions, setTransactions] = useState(INITIAL_TRANSACTIONS);
  const [txNote, setTxNote] = useState("");
  const [txAmount, setTxAmount] = useState("");
  const [tasks, setTasks] = useState(INITIAL_TASKS);
  const [question, setQuestion] = useState("");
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
      ?? `Mode demo (read-only): saya membaca konteks DEMO_ILITS 2028 — saldo Rp12.450.000, 4 sub-event aktif (rata-rata progres 77%), 3 dokumen terhubung, dan 3 pengumuman terbaru. Untuk data asli, masuk lewat OTP @student.its.ac.id.`;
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

  const avgEventProgress = Math.round(tasks.reduce((sum, t) => sum + t.progress, 0) / tasks.length);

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
                { id: "ringkasan", label: "Ringkasan", hint: "Overview saldo, sub-event & anggota", action: () => navigateTab("ringkasan") },
                { id: "keuangan", label: "Keuangan", hint: "Saldo, ledger & status approval", action: () => navigateTab("keuangan") },
                { id: "event", label: "Event Hub", hint: "DEMO_Safari Faculty, pos & progres", action: () => navigateTab("event") },
                { id: "dokumen", label: "Dokumen & Sheets", hint: "Drive & Sheets Explorer (read-only)", action: () => navigateTab("dokumen") },
                { id: "pengumuman", label: "Pengumuman & Feed", hint: "Kanal satu pintu & fan-out", action: () => navigateTab("pengumuman") },
                { id: "copilot", label: "AI Copilot", hint: "Tanya asisten read-only (demo)", action: () => navigateTab("copilot") },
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
              <strong>Mode Demo aktif.</strong> Data di halaman ini hanya contoh lokal untuk preview tampilan &amp; alur — tidak terhubung atau mengubah database Supabase.
            </p>

            {tab === "ringkasan" && (
              <div key="ringkasan" className="demo-panel-enter">
                <header className="team-header page-heading">
                  <div className="page-heading-bar">
                    <div className="heading-title-row">
                      <h1>ILITS 2028</h1>
                      <span className="role-pill">Kadiv</span>
                    </div>
                    <div className="quick-links-row" role="group" aria-label="Aksi cepat modul">
                      <button type="button" className="secondary" onClick={() => navigateTab("copilot")}>Tanya AI Copilot</button>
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
                    <span className="overview-stat-hint">Lihat Event Hub ↗</span>
                  </button>
                  <button type="button" className="overview-stat" onClick={() => navigateTab("dokumen")} style={{ textAlign: "left", cursor: "pointer" }}>
                    <div className="stat-head-row">
                      <span className="overview-stat-label">Dokumen terhubung</span>
                      <span className="stat-icon-box" aria-hidden="true"><TabIcon name="dokumen" /></span>
                    </div>
                    <strong className="overview-stat-value">{DOCS.length}</strong>
                    <span className="overview-stat-hint">Buka Explorer ↗</span>
                  </button>
                  <button type="button" className="overview-stat" onClick={() => navigateTab("pengumuman")} style={{ textAlign: "left", cursor: "pointer" }}>
                    <div className="stat-head-row">
                      <span className="overview-stat-label">Pengumuman terbaru</span>
                      <span className="stat-icon-box" aria-hidden="true"><TabIcon name="pengumuman" /></span>
                    </div>
                    <strong className="overview-stat-value overview-stat-title">Siaga tenda cadangan</strong>
                    <span className="overview-stat-pill">Plan B cuaca</span>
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
                              <span>{ev.name}</span>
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
                  <div className="finance-balance">
                    <dt>Saldo berjalan</dt>
                    <dd>Rp12.450.000</dd>
                  </div>
                  <div>
                    <dt>Pemasukan disetujui</dt>
                    <dd>Rp15.000.000</dd>
                  </div>
                  <div>
                    <dt>Pengeluaran disetujui</dt>
                    <dd>Rp2.550.000</dd>
                  </div>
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
                          <rect x={gx} y={122 - inH} width="24" height={inH} rx="5" fill="var(--tone-finance)">
                            <title>{`${m.label} Masuk: Rp${m.income} jt`}</title>
                          </rect>
                          <rect x={gx + 28} y={122 - outH} width="24" height={outH} rx="5" fill="var(--accent)">
                            <title>{`${m.label} Keluar: Rp${m.expense} jt`}</title>
                          </rect>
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
                          <div className="ledger-copy">
                            <strong>{tx.note}</strong>
                            <p>{tx.category}</p>
                          </div>
                          <div className="ledger-value">
                            <span className="ledger-amount" data-kind={tx.kind}>
                              {tx.kind === "INCOME" ? "+" : "-"}{tx.amount}
                            </span>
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
                  <h1>DEMO_Safari Faculty</h1>
                  <p className="description">Koordinasi pos lapangan, rundown <span className="event-timezone">WIB</span>, dan progres tugas (klik -10% / +10% untuk simulasi).</p>
                </header>
                <dl className="event-overview">
                  <div><dt>Rata-rata progres</dt><dd>{avgEventProgress}%</dd></div>
                  <div><dt>Pos siap</dt><dd>3 / 4</dd></div>
                  <div><dt>Tugas aktif</dt><dd>{tasks.length}</dd></div>
                </dl>
                <section className="event-section team-section">
                  <h2>Progres tugas</h2>
                  <ul className="team-list event-list">
                    {tasks.map((task) => (
                      <li key={task.id} className="event-task">
                        <div className="event-row-head">
                          <div><h3>{task.title}</h3><p className="team-muted">{task.meta}</p></div>
                          <div style={{ display: "flex", alignItems: "center", gap: ".5rem" }}>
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
                  <h1>Dokumen &amp; Sheets</h1>
                  <p className="description">Read-only Explorer terhubung ke Google Drive &amp; Sheets (tanpa duplikasi storage).</p>
                </header>
                <div className="docs-grid">
                  <section className="docs-list-panel">
                    <h2>Sumber terhubung</h2>
                    <ul className="docs-list">
                      {DOCS.map((doc) => (
                        <li key={doc.id} className={selectedDoc.id === doc.id ? "docs-item docs-item-active" : "docs-item"}>
                          <div className="docs-item-meta">
                            <span className="docs-badge">{doc.kind}</span>
                            <span className="docs-scope">{doc.scope}</span>
                          </div>
                          <strong>{doc.title}</strong>
                          <div className="docs-item-actions">
                            <button type="button" className="secondary" onClick={() => setSelectedDoc(doc)}>Buka preview</button>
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
                      <span className="docs-badge">{selectedDoc.kind}</span>
                    </div>
                    {selectedDoc.rows && selectedDoc.headers ? (
                      <div className="docs-table-wrap">
                        <p className="team-muted">Range: {selectedDoc.range}</p>
                        <table className="docs-table">
                          <thead>
                            <tr>{selectedDoc.headers.map((h) => <th key={h}>{h}</th>)}</tr>
                          </thead>
                          <tbody>
                            {selectedDoc.rows.map((row, rIdx) => (
                              <tr key={rIdx}>{row.map((cell, cIdx) => <td key={cIdx}>{cell}</td>)}</tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    ) : (
                      <ul className="docs-file-list">
                        <li className="docs-file-row"><strong>DEMO_Rundown_Safari_Faculty.pdf</strong> — Diperbarui 24 Des 2026</li>
                        <li className="docs-file-row"><strong>DEMO_Denah_Pos_Registrasi.png</strong> — Diperbarui 22 Des 2026</li>
                      </ul>
                    )}
                  </section>
                </div>
              </div>
            )}

            {tab === "pengumuman" && (
              <div key="pengumuman" className="feed-layout demo-panel-enter">
                <header className="page-heading">
                  <h1>Pengumuman &amp; Feed</h1>
                  <p className="description">Satu sumber kebenaran dengan fan-out searah ke WhatsApp / Telegram.</p>
                </header>
                <section className="feed-card">
                  <ul className="feed-list">
                    {FEED.map((item) => (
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
                  <p className="description">Asisten read-only sesuai cakupan jabatan (fallback heuristik lokal di mode demo).</p>
                </header>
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
    </>
  );
}
