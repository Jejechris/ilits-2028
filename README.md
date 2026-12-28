# INI LHO ITS! 2028

Platform operasional panitia ILITS. Fase 3 menambahkan Event Hub dengan rundown, pos lapangan, dan persetujuan progres tugas. Platform juga menyediakan pengelolaan anggota serta pencatatan kas organisasi dan personal.

## Menjalankan lokal

Gunakan Node.js 24. Aplikasi bisa dijalankan di Windows dengan proyek Supabase hosted tanpa Docker atau WSL.

```sh
npm ci
```

Salin `.env.example` menjadi `.env.local`. Masukkan URL proyek hosted dan publishable key tanpa menyalin kredensial database atau service role ke aplikasi.

```sh
npm run dev
```

Buka http://127.0.0.1:3000. Halaman login bisa ditinjau sebelum Supabase dihubungkan.

GitHub Actions menjalankan lint, type-check, unit test, build, beserta migration dan smoke test Playwright. Smoke test memakai Docker di runner GitHub untuk PostgreSQL, Supabase Auth, dan Mailpit sementara. Tes membuat workspace dan akun sintetis, lalu memeriksa penolakan domain, verifikasi OTP, pembatasan antar-workspace, dan pencabutan akses. Email uji ditangkap Mailpit di runner.

## Supabase hosted

Gunakan proyek `ilits-2028` terpisah. Pastikan target `npx supabase link` adalah proyek baru sebelum menerapkan migration dengan `npx supabase db push --remote`. Aktifkan Confirm email, nonaktifkan anonymous sign-in, dan aktifkan Auth Hook **Before User Created** untuk `private.restrict_signup_email` setelah migration diterapkan. Pasang isi `supabase/templates/otp.html` untuk template **Confirm signup** dan **Magic link**, dengan panjang OTP 6 digit dan kedaluwarsa 600 detik. Gunakan SMTP terotorisasi agar email bisa diterima akun ITS. Set Site URL ke alamat aplikasi dan isi URL serta publishable key di lingkungan aplikasi. Uji domain yang ditolak dan pengiriman OTP sebelum membuka akses panitia.

Pendaftaran email tidak memberi keanggotaan organisasi. Setelah calon Project Officer (PO) menyelesaikan login OTP, operator database dapat membuat workspace organisasi sekaligus menetapkan PO dari SQL Editor proyek yang benar. Ganti nama dan email contoh sebelum menjalankan perintah berikut.

```sql
select private.bootstrap_organization('ILITS 2028', 'admin@student.its.ac.id');
```

Lakukan bootstrap sekali per workspace eksekutif. Setelah itu PO, BPH, Kadiv, dan Wakadiv mengurus struktur unit divisi/sub-divisi, anggota sesuai hierarki jabatan, serta sub-event langsung dari aplikasi. Migration menjadi sumber perubahan skema. CI memakai database yang dapat dibuang. Jika rilis aplikasi perlu dipulihkan, kembalikan versi aplikasi dan gunakan migration koreksi untuk perubahan skema yang sudah dipakai.

## Autentikasi 1× OTP, Profil Nama Lengkap & Login Harian

1. **Aktivasi pertama (1× OTP):** Panitia membuka tab **Aktivasi / Atur Password** pada `/login`, memasukkan email `@student.its.ac.id` (atau NRP), lalu memverifikasi kode OTP 6 digit dari email ITS.
2. **Atur Nama Lengkap & Password (`/setup-password`):** Setelah OTP terverifikasi, panitia mengisi **Nama lengkap** (tampil di daftar anggota, audit kas, tugas, dan feed) serta **Password** akun.
3. **Login harian tanpa OTP:** Pada kunjungan berikutnya, panitia cukup masuk melalui tab **Masuk** menggunakan **Username (NRP)** (bagian sebelum `@student.its.ac.id`) atau email ITS penuh beserta password. Reset password dapat dilakukan kapan saja lewat tab **Aktivasi / Atur Password**.

## Hierarki Workspace 3 Tingkat & Cascading Akses

Workspace organisasi mendukung struktur 3 tingkat (`PO Eksekutif → Divisi → Sub-Divisi`) dengan isolasi ketat dan *cascading* akses otomatis:

- **PO Eksekutif (`EXECUTIVE`):** Dikelola oleh `PO` dan `BPH`. Keduanya dapat membuat unit **Divisi**, serta otomatis memiliki akses pengawasan dan pengelolaan (*cascading*) ke seluruh **Divisi** dan **Sub-Divisi** di bawahnya (tetap mematuhi batas wewenang jabatan `BPH`).
- **Divisi (`DIVISION`):** `KADIV` dan `WAKADIV` dapat membuat unit **Sub-Divisi** di bawah divisinya dan otomatis mengelola seluruh **Sub-Divisi** anaknya, tetapi terisolasi total dari divisi lain maupun ruang Eksekutif PO.
- **Sub-Divisi (`SUB_DIVISION`):** `KASUBDIV`, `WAKASUBDIV`, `STAFF_AHLI`, dan `STAFF` hanya melihat dan mengakses unit tempat mereka terdaftar (dengan pemblokiran total modul Keuangan bagi `STAFF_AHLI` dan `STAFF`).

## Optimasi Performa & Latensi

- **Region Co-Location:** `vercel.json` menetapkan region fungsi di Singapura (`sin1`) agar co-located dengan database Supabase (`ap-southeast-1`).
- **Verifikasi Sesi Lokal:** `requireItsSession()` memverifikasi klaim JWT secara lokal (`getClaims()`) sebelum fallback ke GoTrue, sementara seluruh RPC DB tetap memverifikasi `auth.users.email_confirmed_at`.
- **Single-Round-Trip & Parallel RSC:** Pohon workspace, profil, KPI, dan konteks cascading dimuat lewat 1 RPC (`workspace_list_accessible` / `workspace_context`), halaman modul (`docs`, `feed`, `ops`, `events`) menjalankan `requireWorkspace` dan RPC data secara paralel, serta `next.config.ts` mengaktifkan client Router Cache (`experimental.staleTimes`: `dynamic: 20`, `static: 180`).

## Kontrak akses

| Jabatan | Role | Arus kas & Keuangan | Event Hub & Operasional | Kelola anggota (hierarki) |
| --- | --- | --- | --- | --- |
| Project Officer (`PO`) | `ADMIN` | Penuh + Approval maker-checker / VOID / RAB | Penuh (semua sub-event + hapus ops) | Semua jabatan (`PO`–`STAFF`) |
| BPH (`BPH`) | `ADMIN` | Penuh + Approval maker-checker / VOID / RAB | Penuh (semua sub-event + hapus ops) | `KADIV`–`STAFF` |
| Kadiv / Wakadiv (`KADIV` / `WAKADIV`) | `ADMIN` | Penuh + Approval maker-checker / VOID / RAB | Penuh (semua sub-event + hapus ops) | `KASUBDIV`–`STAFF` |
| Kasubdiv / Wakasubdiv (`KASUBDIV` / `WAKASUBDIV`) | `MEMBER` | Baca penuh, arus kas, pengajuan transaksi, LPJ, Estafet | Kelola semua sub-event, pos, rundown, & ops (tanpa hapus) | — |
| Staff Ahli (`STAFF_AHLI`) | `MEMBER` | **Diblokir total** (termasuk ringkasan saldo & kas sponsor) | Baca semua sub-event, ajukan progres, post feed, tulis ops non-kas | — |
| Staff (`STAFF`) | `MEMBER` | **Diblokir total** (termasuk ringkasan saldo & kas sponsor) | Baca & ajukan progres hanya di 1 sub-event penugasan, konfirmasi feed | — |

RLS membatasi pembacaan workspace ke anggota dengan email ITS terverifikasi. Pilih nama workspace dari halaman awal untuk membuka ringkasan. Akses arus kas dan modul Keuangan dibatasi ketat mulai **Wakasubdiv ke atas** (`PO`, `BPH`, `KADIV`, `WAKADIV`, `KASUBDIV`, `WAKASUBDIV`); `STAFF_AHLI` dan `STAFF` ditolak di level database (`42501`), API, AI Copilot, maupun UI. `PO`, `BPH`, `KADIV`, dan `WAKADIV` menyetujui transaksi (maker-checker) serta mengurus kategori, anggaran, transfer limit, target, dan iuran.

Di `Kelola workspace`, admin (`PO`, `BPH`, `KADIV`, `WAKADIV`) dapat menambah anggota sesuai batas hierarkinya, mengimpor **Pre-Approved Roster (.csv / tempel dari Google Sheets)** hingga 350 baris (termasuk kolom opsional nama lengkap `full_name`) agar panitia baru otomatis aktif begitu menyelesaikan aktivasi OTP pertama, mengganti jabatan atau penugasan, dan mencabut akses. `STAFF` wajib ditugaskan ke satu sub-event organisasi. Jabatan di atas `STAFF` (`PO` sampai `STAFF_AHLI`) melihat semua sub-event di workspace, sedangkan `STAFF` lama yang belum ditugaskan melihat daftar kosong. Perubahan keanggotaan diaudit dan aksi yang menghapus admin terakhir yang terverifikasi pada workspace Eksekutif ditolak.

## Mode Baca Offline PWA (Ketahanan Sinyal Hari-H)

Platform dilengkapi Web App Manifest (`manifest.ts`), ikon PWA 192×192 & 512×512 (`public/icons/`), Service Worker (`public/sw.js`), dan halaman pembaca offline (`public/offline.html`). Saat membuka Event Hub dalam kondisi online, salinan read-only **rundown WIB, pos lapangan, dan tamu VIP** otomatis tersimpan di perangkat agar tetap bisa dibuka ketika sinyal kampus drop di Hari-H. Demi keamanan, data keuangan **tidak pernah** di-cache offline, dan seluruh snapshot perangkat langsung dihapus saat panitia menekan **Keluar**.

Setiap akun ITS terverifikasi dapat membuat satu workspace personal. Hanya pemilik yang dapat membukanya, dan transaksi pribadi langsung dicatat dengan audit `PERSONAL_RECORD`. Iuran dan pengelolaan anggota tersedia di workspace organisasi.

## Event Hub

Buka workspace organisasi dan pilih sub-event. PO, BPH, Kadiv, Wakadiv, Kasubdiv, dan Wakasubdiv mengatur target tanggal pelaksanaan (countdown `H-X` WIB), membuat atau mengubah rundown, pos lapangan, tamu VIP/pembicara, serta tugas dengan PIC dan pos opsional, serta menandai kesiapan pos dan menyetujui/menolak progres tugas. Jadwal ditampilkan dalam WIB lengkap dengan **Simulasi Geser Rundown** (`-15` s.d. `+60` menit) untuk pratinjau penyesuaian jadwal lapangan dan salin pesan alert ke Feed. Pemeriksaan pos menyimpan pelaku dan waktu. Seluruh anggota dalam cakupan sub-event (termasuk LO) dapat memperbarui status & lokasi tamu VIP secara langsung di tab **VIP & Tamu**.

Staff Ahli dapat mengajukan perubahan progres untuk sub-event di workspace yang sama. Staff dapat mengajukan progres untuk sub-event yang ditugaskan. Pilihan progres tersedia pada 0%, 25%, 50%, 75%, 100%, dan angka bulat kustom. Setiap tugas bisa mempunyai satu pengajuan menunggu. PO, BPH, Kadiv, Wakadiv, Kasubdiv, atau Wakasubdiv menyetujui atau menolak pengajuan, termasuk pengajuan progres mereka sendiri. Penolakan memerlukan alasan. Nilai terakhir yang disetujui tetap menjadi progres resmi, dan riwayat menyimpan nilai sebelum dan sesudah, pelaku, serta waktu.

Event Hub memakai konfigurasi Supabase yang sama dengan modul lain. CI menguji akses lintas sub-event, keputusan progres serentak, rundown, kesiapan pos, target tanggal acara, dan VIP tracker dengan data sintetis.

## Laporan LPJ & Bukti Nota Keuangan

Setiap pengajuan transaksi mendukung tautan **Bukti Nota Google Drive/Docs** opsional (Google tetap menjadi sumber kebenaran berkas tanpa duplikasi storage). Pada tab **Laporan**, PO, BPH, Kadiv, Wakadiv, Kasubdiv, dan Wakasubdiv dapat mengunduh **Rekap LPJ (.csv)** berformat UTF-8 BOM (siap dibuka langsung di Excel/Sheets dengan perlindungan CSV formula injection) atau mencetak/menyimpan tampilan laporan ke PDF. Halaman `/workspace` juga menampilkan **Ringkasan Eksekutif** lintas workspace organisasi yang diikuti (saldo kas hanya tampil bagi Wakasubdiv ke atas).

## Fase 4 — Dokumen & Spreadsheet Explorer

Halaman `/workspace/[workspaceId]/docs` menyimpan tautan folder Google Drive dan Google Sheets tanpa menyalin isi file (Google tetap menjadi sumber kebenaran). Kadiv dan Wakadiv menambah, mengedit, atau mengarsipkan tautan. Semua anggota dapat membuka pratinjau read-only sesuai cakupan sub-event mereka melalui route `/api/workspaces/[workspaceId]/docs/[resourceId]` dengan cache singkat.

- Variabel opsional: `GOOGLE_API_KEY` (jika belum diisi, pratinjau embed langsung dari Google tetap berjalan).

## Fase 5 — Pengumuman & Feed

Halaman `/workspace/[workspaceId]/feed` menjadi satu sumber kebenaran untuk pengumuman operasional (`STATUS_UPDATE`, `DELAY_ALERT`, `WEATHER_PLAN_B`, `POS_CHECKIN`, `ANNOUNCEMENT`). Kadiv, Wakadiv, dan Staff Ahli menerbitkan pengumuman melalui `POST /api/workspaces/[workspaceId]/feed` yang juga memicu fan-out notifikasi searah ke WhatsApp (Fonnte) dan/atau Telegram bila dicentang dan dikonfigurasi. Seluruh anggota dalam cakupan sub-event (termasuk Staff lapangan) dapat menekan **Konfirmasi Terima / Pos Saya Sudah Terima & Jalankan** (`POST /api/workspaces/[workspaceId]/feed/[itemId]/ack`) lengkap dengan label pos/divisi opsional untuk verifikasi instruksi darurat Hari-H. Endpoint `GET /api/workspaces/[workspaceId]/feed/status` menyediakan ringkasan status cepat read-only.

- Variabel opsional: `FONNTE_TOKEN`, `FONNTE_DEFAULT_TARGET`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`.

## Pengumuman Pusat Global (`/workspace/announcements`)

Halaman `/workspace/announcements` menyatukan pengumuman pusat organisasi dan pengumuman unit yang dapat diakses panitia dalam satu papan terpadu:

- **Hak Terbit Eksekutif:** Hanya `PO` dan `BPH` pada workspace `EXECUTIVE` yang dapat menerbitkan pengumuman pusat (`is_global = true`). Percobaan penerbitan global oleh jabatan non-eksekutif ditolak di level database (`42501`).
- **Jangkauan Seluruh Panitia & Konfirmasi Cepat:** Pengumuman pusat otomatis tampil bagi seluruh panitia pada organisasi yang sama—termasuk `STAFF` di `SUB_DIVISION` yang terisolasi dari workspace `EXECUTIVE`—baik di `/workspace/announcements` maupun `/workspace/[workspaceId]/feed`, lengkap dengan tombol konfirmasi terima satu klik (`feed_acknowledge_global`).

## Request Lintas Divisi, SOP Checklist & Notifikasi WA Fonnte (`/workspace/requests`)

Halaman `/workspace/requests` menyediakan kerangka kerja permintaan lintas unit siap-SOP (desain, publikasi, surat/perizinan, logistik, dana usaha, dukungan acara, website/IT, dan kebutuhan lainnya) beserta tautan brief dan hasil kerja Google Drive/Docs/Canva:

- **Pengajuan Terbuka & Template Checklist SOP per Kategori:** Seluruh anggota organisasi (`PO` s.d. `STAFF`) dapat mengirim request ke Divisi atau Sub-Divisi mana pun di organisasi yang sama melalui `POST /api/requests` (`service_request_create`), dilengkapi checklist SOP otomatis sesuai kategori (aturan lead-time H-7/H-5, ukuran/rasio, teks final, nomor surat, dll.) serta indikator SLA (`Sesuai SLA`, `Mendekati Tenggat H-2`, `Lewat SLA`).
- **Isolasi Approval Eksklusif Divisi Tujuan:** Keputusan `Setujui` (`APPROVE`) dan `Tolak` (`REJECT` dengan alasan wajib) melalui `PATCH /api/requests/[requestId]` (`service_request_transition`) dibatasi ketat di level database (`42501`) hanya untuk pimpinan langsung divisi/sub-divisi tujuan terkait (`KADIV`, `WAKADIV`, `KASUBDIV`, `WAKASUBDIV`, atau `KADIV`/`WAKADIV` divisi induk untuk Sub-Divisi). `PO` dan `BPH` memiliki tab **Pantauan Semua Divisi** secara read-only + komentar diskusi tanpa dapat menyetujui request atas nama divisi lain.
- **Alur Eksekusi, Batas Revisi Maksimal 2× & Notifikasi WA Fonnte Searah:** Anggota unit tujuan (`STAFF_AHLI` ke atas) memproses request dari `APPROVED` → `IN_PROGRESS` → `COMPLETED` (+ tautan hasil kerja). Pemohon atau PO/BPH dapat meminta revisi (`REQUEST_REVISION` → `RESUBMIT`) hingga batas SOP (`max_revisions`, default `2×`) yang ditegakkan di database, sementara perubahan status dapat memicu notifikasi searah WhatsApp via Fonnte (bila `FONNTE_TOKEN` dikonfigurasi) dan dicatat di jejak audit `NOTIFIED_WA`.

## Rapat QR & Notulensi Terhubung (`/workspace/meetings`)

Halaman `/workspace/meetings` dan API `/api/meetings` mengelola rapat kepanitiaan secara tertib tanpa daftar hadir manual:

- **Presensi Kode 6-Digit & QR Rapat:** Jabatan `STAFF_AHLI` ke atas membuat sesi rapat (`meeting_create`) yang menghasilkan kode presensi unik 6 karakter + QR cepat. Seluruh panitia organisasi dapat melakukan check-in mandiri (`meeting_checkin`) dengan catatan singkat selama sesi dibuka; setelah ditutup (`checkin_open = false`), presensi susulan otomatis ditolak.
- **Notulensi Markdown & Tindak Lanjut Terhubung:** Pengelola rapat memperbarui notulensi dan daftar *action items* (`meeting_update`, ditolak `42501` bagi `STAFF` biasa), lengkap dengan penanggung jawab, tenggat, dan tautan konversi langsung ke Request Lintas Divisi.

## Command Timeline, Radar Beban Kerja & Peta Interaktif Forda (`/workspace/timeline`)

Halaman `/workspace/timeline` dan API `GET /api/timeline` (`org_command_timeline`) menyatukan pengawasan jadwal, beban kerja, dan sebaran regional dalam tiga tab:

- **Radar Beban Kerja & Deteksi Bentrok (Collision Detector):** Mengelompokkan tenggat Senin–Minggu (`detectTimelineCollisions`) untuk menyorot pekan bentrok (≥ 3 tenggat atau ≥ 2 divisi bertabrakan), disertai radar skor beban kerja tiap Divisi/Sub-Divisi (`Ringan`, `Terjaga`, `Padat`, `Overload · Perlu Bantuan`).
- **Linimasa Terpadu Lintas Divisi:** Menggabungkan jadwal Sub-Event, Perizinan 39 HMD, Deliverables Sponsor, dan Request Divisi aktif dalam urutan kronologis dengan filter jenis, filter lewat tenggat, dan tautan langsung ke modul terkait.
- **Peta Interaktif Kesiapan Forda Indonesia:** Visualisasi peta Nusantara berbasis kode wilayah provinsi (`ops_core.forda_regions.province_code`) yang menampilkan sebaran korwil Forda, status izin sekolah, realisasi peserta terkonfirmasi vs target, dan status subsidi secara real-time (juga tersedia di tab Forda pada `/workspace/[workspaceId]/ops`).

## Laporan Kinerja Data Riil (`/workspace/reports`)

Halaman `/workspace/reports` dan API `GET /api/reports` (`org_performance_report`) menyajikan scorecard kinerja otomatis berbasis transaksi dan eksekusi nyata:

- **Scorecard Operasional & Grafik SVG:** Menampilkan ketepatan SLA on-time, rasio penyelesaian, rata-rata waktu penyelesaian (jam), rasio revisi, grafik batang SVG per Divisi & per Kategori, kesiapan pos & tugas Event Hub, tata kelola rapat QR, serta progres Forda, 39 HMD, dan Deliverables Sponsor.
- **Isolasi Keuangan & Ekspor LPJ / Estafet 2029:** Blok **Kesehatan Kas & Realisasi Anggaran** hanya dirender bila `can_see_finance === true` (`KASUBDIV`/`WAKASUBDIV` ke atas); `STAFF_AHLI` dan `STAFF` menerima `finance: null` dan tampilan khusus operasional. Tersedia tombol **Unduh CSV Kinerja** (UTF-8 BOM anti-formula-injection siap Excel/Sheets) dan **Unduh JSON Snapshot** bebas PII untuk arsip Estafet 2029.

## Notulensi Oprec & Penilaian Staff (`/workspace/recruitment`)

Halaman `/workspace/recruitment` (Migrasi 27, skema privat `recruitment_ops` melalui RPC `recruitment_overview`, `recruitment_candidate_save`, dan `staff_evaluation_save`) menyatukan notulensi wawancara Open Recruitment (Oprec) Staff dengan penilaian kinerja staff berkala sebagai fondasi nominasi **Best Staff & Farewell Party**:

- **Isolasi Total dari Staff Biasa:** Tautan navigasi pada Hub Workspace, sidebar lintas divisi, maupun Command Palette (`Ctrl+K`) disembunyikan sepenuhnya bagi `STAFF` biasa. Navigasi langsung ke `/workspace/recruitment` otomatis diarahkan kembali ke `/workspace`, dan seluruh RPC menolak `STAFF` di level database (`42501`).
- **Notulensi Wawancara Oprec & Batas Keputusan Akhir:** Jabatan `STAFF_AHLI` ke atas dapat mencatat notulensi wawancara kandidat Oprec (identitas, NRP, departemen, tautan portofolio Google Drive/Docs/Canva tervalidasi, rubrik skor 1–5 untuk komitmen, komunikasi, keahlian, dan kerja tim, serta rekomendasi pewawancara) sesuai cakupan unitnya. Penetapan keputusan akhir (`ACCEPTED`, `WAITLIST`, `REJECTED`) dibatasi ketat hanya untuk `KASUBDIV`/`WAKASUBDIV` ke atas, sementara penghapusan kandidat khusus `PO`/`BPH`/`KADIV`/`WAKADIV` (`42501`).
- **Penilaian Kinerja Berkala & Shortlist Farewell Party (Privat Pimpinan Unit):** Penilaian kinerja staff per periode (`PRA_EVENT`, `MENUJU_HARI_H`, `HARI_H`, `EVALUASI_AKHIR`)—dilengkapi indikator data riil jumlah presensi rapat QR dan tugas selesai, catatan apresiasi/perbaikan, serta nominasi label penghargaan Farewell Party—**hanya** dapat dibaca dan diinput oleh `KASUBDIV`, `WAKASUBDIV`, `KADIV`, `WAKADIV`, `PO`, dan `BPH` pada cakupan unit terkait. `STAFF_AHLI` dan `STAFF` diblokir total (`can_evaluate_staff: false`, daftar evaluasi & shortlist selalu kosong, mutasi ditolak `42501`), serta penilai tidak dapat menilai dirinya sendiri.

## Navigasi Fixed Sidebar Desktop

Rel navigasi samping (`aside.workspace-rail`) pada tampilan desktop terkunci tetap di tepi kiri viewport saat halaman workspace detail digulir, mendukung *hover-expand* tanpa pergeseran vertikal tautan, serta menyediakan tombol sematkan (*pin*) dan pencarian cepat **Command Palette** (`Ctrl+K`).

## Koordinasi Lintas Divisi & Paket Estafet ILITS 2029

Halaman `/workspace/[workspaceId]/ops` menyatukan tiga tracker operasional kunci ILITS beserta memori institusional akhir periode:

- **Forda & Regional Readiness:** pantau izin sekolah, target vs peserta terkonfirmasi, status subsidi/bagi hasil, dan tautan Google Drive masing-masing Forum Daerah (*Welcome / TOSN × Forda*).
- **Tracker Perizinan 39 HMD & Gedung:** alur 5 tahap (`Draf → Paraf PO → Dirmawa ITS → Dekanat/HMD → Izin Terbit`) lintas Kestari–Perkap–Departemen dengan tombol naik-tahap 1 klik dan tautan berkas Google Drive/Docs.
- **Deliverables Sponsorship:** daftar kewajiban MoU sponsor (logo backdrop, unggahan Medfo, ad-libs MC, booth) dengan PIC, tenggat, status (`Belum → Sedang jalan → Selesai`), dan tautan bukti Google Drive/Canva.
- **Paket Estafet ILITS 2029 (`GET /api/workspaces/[workspaceId]/handoff`):** tersedia untuk PO, BPH, Kadiv, Wakadiv, Kasubdiv, dan Wakasubdiv untuk mengunduh **Handbook Estafet (.md)** dan **Arsip Data (.json)** yang merangkum ringkasan audit kas, sub-event, tautan vault Drive/Sheets/Canva, Forda, perizinan, sponsor, dan catatan tindak lanjut tanpa menduplikasi file penyimpanan Google Drive.

## Fase 6 — AI Copilot (Read-Only)

Halaman `/workspace/[workspaceId]/copilot` dan route `POST /api/workspaces/[workspaceId]/copilot` memberi asisten tanya-jawab scoped read-only terhadap ringkasan kas, sub-event yang dapat diakses, pengumuman terbaru, dan daftar tautan dokumen. Jika `GEMINI_API_KEY` belum dipasang atau layanan AI lambat, sistem otomatis memakai ringkasan heuristik lokal.

- Variabel opsional: `GEMINI_API_KEY`.

Semua transaksi organisasi dimulai sebagai `PENDING`. Persetujuan biasa memerlukan admin lain dengan `approved_by != created_by`. Fallback tersedia **24 jam** sejak pengajuan selama transaksi masih `PENDING`. Admin pembuat harus memilih persetujuan sendiri dan memasukkan alasan. Audit menyimpan `self_approved: true`, pelaku, waktu, dan alasan. Transaksi `VOID` tetap tercatat di audit dan keluar dari realisasi kas.

Total keluar mencakup pengeluaran dan alokasi ke simpanan, mengikuti cara ITSEWU menghitung saldo tersedia. Laporan hanya menghitung transaksi yang disetujui. Pembayaran iuran diajukan dengan nominal tetap per peserta dan menjadi lunas setelah transaksi disetujui. Mutasi kas dikerjakan lewat RPC SQL dengan sesi pengguna, sehingga aplikasi cukup memakai URL dan publishable key Supabase. Database memeriksa jabatan untuk setiap operasi, menyimpan nominal sebagai desimal, dan menserialisasi perubahan dalam satu workspace agar keputusan serentak dan transfer limit konsisten.

Arsip kategori, subkategori, dan anggaran mempertahankan riwayat. Kategori atau subkategori yang diarsipkan tidak dapat dipilih pada transaksi baru, dan anggaran yang diarsipkan tidak dapat dipakai untuk transfer limit.

CI menjalankan pengujian persetujuan serentak, fallback 24 jam, audit `VOID`, percobaan akses lintas workspace, transfer serentak, simpanan, dan iuran, serta menjalankan pengajuan dari layar keuangan dengan akun sintetis.

## Atribusi

Terima kasih kepada kontributor asli [ITSEWU](https://github.com/Jejechris/itsewu), **Samata Fauzan Aliyyu Dahlan** dan **Muhamad Rafie Aditya**. ITSEWU menjadi referensi model workspace dan modul keuangan, dengan izin dari rekan pembuat. [Central Event Mission Control ILITS 2027](https://github.com/Jejechris/centraleventinilhoits27) menjadi referensi untuk modul event.
