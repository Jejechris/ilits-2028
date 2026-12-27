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

Pendaftaran email tidak memberi keanggotaan organisasi. Setelah calon admin pertama menyelesaikan login OTP, operator database dapat membuat workspace organisasi sekaligus menetapkan Kadiv dari SQL Editor proyek yang benar. Ganti nama dan email contoh sebelum menjalankan perintah berikut.

```sql
select private.bootstrap_organization('ILITS 2028', 'admin@student.its.ac.id');
```

Lakukan bootstrap sekali per workspace. Setelah itu Kadiv dan Wakadiv mengurus anggota dan sub-event dari aplikasi. Migration menjadi sumber perubahan skema. CI memakai database yang dapat dibuang. Jika rilis aplikasi perlu dipulihkan, kembalikan versi aplikasi dan gunakan migration koreksi untuk perubahan skema yang sudah dipakai.

## Kontrak akses

| Jabatan | Role | Ringkasan kas | Detail dan pengajuan | Persetujuan |
| --- | --- | --- | --- | --- |
| Kadiv / Wakadiv | `ADMIN` | Ya | Ya | Maker-checker |
| Staff Ahli | `MEMBER` | Ya | Ya | — |
| Staff | `MEMBER` | Ya | — | — |

RLS membatasi pembacaan workspace ke anggota dengan email ITS terverifikasi. Pilih nama workspace dari halaman awal untuk membuka keuangan. Staff hanya melihat total masuk, total keluar, dan saldo berjalan. Staff Ahli dapat membaca detail dan mengajukan transaksi. Kadiv dan Wakadiv mengurus kategori, anggaran, transfer limit, target, dan iuran.

Di `Kelola workspace`, admin dapat menambah anggota yang sudah memverifikasi email ITS, mengimpor **Pre-Approved Roster (.csv / tempel dari Google Sheets)** hingga 350 baris agar panitia baru otomatis aktif begitu menyelesaikan login OTP pertama, mengganti jabatan atau penugasan, dan mencabut akses. Staff ditugaskan ke satu sub-event organisasi. Staff Ahli dan admin melihat semua sub-event di workspace, sedangkan Staff lama yang belum ditugaskan melihat daftar kosong. Perubahan keanggotaan diaudit dan aksi yang menghapus admin terakhir yang terverifikasi ditolak.

## Mode Baca Offline PWA (Ketahanan Sinyal Hari-H)

Platform dilengkapi Web App Manifest (`manifest.ts`), ikon PWA 192×192 & 512×512 (`public/icons/`), Service Worker (`public/sw.js`), dan halaman pembaca offline (`public/offline.html`). Saat membuka Event Hub dalam kondisi online, salinan read-only **rundown WIB, pos lapangan, dan tamu VIP** otomatis tersimpan di perangkat agar tetap bisa dibuka ketika sinyal kampus drop di Hari-H. Demi keamanan, data keuangan **tidak pernah** di-cache offline, dan seluruh snapshot perangkat langsung dihapus saat panitia menekan **Keluar**.

Setiap akun ITS terverifikasi dapat membuat satu workspace personal. Hanya pemilik yang dapat membukanya, dan transaksi pribadi langsung dicatat dengan audit `PERSONAL_RECORD`. Iuran dan pengelolaan anggota tersedia di workspace organisasi.

## Event Hub

Buka workspace organisasi dan pilih sub-event. Kadiv dan Wakadiv mengatur target tanggal pelaksanaan (countdown `H-X` WIB), membuat atau mengubah rundown, pos lapangan, tamu VIP/pembicara, serta tugas dengan PIC dan pos opsional. Jadwal ditampilkan dalam WIB lengkap dengan **Simulasi Geser Rundown** (`-15` s.d. `+60` menit) untuk pratinjau penyesuaian jadwal lapangan dan salin pesan alert ke Feed. Admin dapat menandai pos siap atau belum siap. Pemeriksaan pos menyimpan pelaku dan waktu. Seluruh anggota dalam cakupan sub-event (termasuk LO) dapat memperbarui status & lokasi tamu VIP secara langsung di tab **VIP & Tamu**.

Staff Ahli dapat mengajukan perubahan progres untuk sub-event di workspace yang sama. Staff dapat mengajukan progres untuk sub-event yang ditugaskan. Pilihan progres tersedia pada 0%, 25%, 50%, 75%, 100%, dan angka bulat kustom. Setiap tugas bisa mempunyai satu pengajuan menunggu. Kadiv atau Wakadiv menyetujui atau menolak pengajuan, termasuk pengajuan progres mereka sendiri. Penolakan memerlukan alasan. Nilai terakhir yang disetujui tetap menjadi progres resmi, dan riwayat menyimpan nilai sebelum dan sesudah, pelaku, serta waktu.

Event Hub memakai konfigurasi Supabase yang sama dengan modul lain. CI menguji akses lintas sub-event, keputusan progres serentak, rundown, kesiapan pos, target tanggal acara, dan VIP tracker dengan data sintetis.

## Laporan LPJ & Bukti Nota Keuangan

Setiap pengajuan transaksi mendukung tautan **Bukti Nota Google Drive/Docs** opsional (Google tetap menjadi sumber kebenaran berkas tanpa duplikasi storage). Pada tab **Laporan**, Kadiv, Wakadiv, dan Staff Ahli dapat mengunduh **Rekap LPJ (.csv)** berformat UTF-8 BOM (siap dibuka langsung di Excel/Sheets dengan perlindungan CSV formula injection) atau mencetak/menyimpan tampilan laporan ke PDF. Halaman `/workspace` juga menampilkan **Ringkasan Eksekutif** lintas workspace organisasi yang diikuti.

## Fase 4 — Dokumen & Spreadsheet Explorer

Halaman `/workspace/[workspaceId]/docs` menyimpan tautan folder Google Drive dan Google Sheets tanpa menyalin isi file (Google tetap menjadi sumber kebenaran). Kadiv dan Wakadiv menambah, mengedit, atau mengarsipkan tautan. Semua anggota dapat membuka pratinjau read-only sesuai cakupan sub-event mereka melalui route `/api/workspaces/[workspaceId]/docs/[resourceId]` dengan cache singkat.

- Variabel opsional: `GOOGLE_API_KEY` (jika belum diisi, pratinjau embed langsung dari Google tetap berjalan).

## Fase 5 — Pengumuman & Feed

Halaman `/workspace/[workspaceId]/feed` menjadi satu sumber kebenaran untuk pengumuman operasional (`STATUS_UPDATE`, `DELAY_ALERT`, `WEATHER_PLAN_B`, `POS_CHECKIN`, `ANNOUNCEMENT`). Kadiv, Wakadiv, dan Staff Ahli menerbitkan pengumuman melalui `POST /api/workspaces/[workspaceId]/feed` yang juga memicu fan-out notifikasi searah ke WhatsApp (Fonnte) dan/atau Telegram bila dicentang dan dikonfigurasi. Seluruh anggota dalam cakupan sub-event (termasuk Staff lapangan) dapat menekan **Konfirmasi Terima / Pos Saya Sudah Terima & Jalankan** (`POST /api/workspaces/[workspaceId]/feed/[itemId]/ack`) lengkap dengan label pos/divisi opsional untuk verifikasi instruksi darurat Hari-H. Endpoint `GET /api/workspaces/[workspaceId]/feed/status` menyediakan ringkasan status cepat read-only.

- Variabel opsional: `FONNTE_TOKEN`, `FONNTE_DEFAULT_TARGET`, `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID`.

## Koordinasi Lintas Divisi & Paket Estafet ILITS 2029

Halaman `/workspace/[workspaceId]/ops` menyatukan tiga tracker operasional kunci ILITS beserta memori institusional akhir periode:

- **Forda & Regional Readiness:** pantau izin sekolah, target vs peserta terkonfirmasi, status subsidi/bagi hasil, dan tautan Google Drive masing-masing Forum Daerah (*Welcome / TOSN × Forda*).
- **Tracker Perizinan 39 HMD & Gedung:** alur 5 tahap (`Draf → Paraf PO → Dirmawa ITS → Dekanat/HMD → Izin Terbit`) lintas Kestari–Perkap–Departemen dengan tombol naik-tahap 1 klik dan tautan berkas Google Drive/Docs.
- **Deliverables Sponsorship:** daftar kewajiban MoU sponsor (logo backdrop, unggahan Medfo, ad-libs MC, booth) dengan PIC, tenggat, status (`Belum → Sedang jalan → Selesai`), dan tautan bukti Google Drive/Canva.
- **Paket Estafet ILITS 2029 (`GET /api/workspaces/[workspaceId]/handoff`):** tersedia untuk Kadiv, Wakadiv, dan Staff Ahli untuk mengunduh **Handbook Estafet (.md)** dan **Arsip Data (.json)** yang merangkum ringkasan audit kas, sub-event, tautan vault Drive/Sheets/Canva, Forda, perizinan, sponsor, dan catatan tindak lanjut tanpa menduplikasi file penyimpanan Google Drive.

## Fase 6 — AI Copilot (Read-Only)

Halaman `/workspace/[workspaceId]/copilot` dan route `POST /api/workspaces/[workspaceId]/copilot` memberi asisten tanya-jawab scoped read-only terhadap ringkasan kas, sub-event yang dapat diakses, pengumuman terbaru, dan daftar tautan dokumen. Jika `GEMINI_API_KEY` belum dipasang atau layanan AI lambat, sistem otomatis memakai ringkasan heuristik lokal.

- Variabel opsional: `GEMINI_API_KEY`.

Semua transaksi organisasi dimulai sebagai `PENDING`. Persetujuan biasa memerlukan admin lain dengan `approved_by != created_by`. Fallback tersedia **24 jam** sejak pengajuan selama transaksi masih `PENDING`. Admin pembuat harus memilih persetujuan sendiri dan memasukkan alasan. Audit menyimpan `self_approved: true`, pelaku, waktu, dan alasan. Transaksi `VOID` tetap tercatat di audit dan keluar dari realisasi kas.

Total keluar mencakup pengeluaran dan alokasi ke simpanan, mengikuti cara ITSEWU menghitung saldo tersedia. Laporan hanya menghitung transaksi yang disetujui. Pembayaran iuran diajukan dengan nominal tetap per peserta dan menjadi lunas setelah transaksi disetujui. Mutasi kas dikerjakan lewat RPC SQL dengan sesi pengguna, sehingga aplikasi cukup memakai URL dan publishable key Supabase. Database memeriksa jabatan untuk setiap operasi, menyimpan nominal sebagai desimal, dan menserialisasi perubahan dalam satu workspace agar keputusan serentak dan transfer limit konsisten.

Arsip kategori, subkategori, dan anggaran mempertahankan riwayat. Kategori atau subkategori yang diarsipkan tidak dapat dipilih pada transaksi baru, dan anggaran yang diarsipkan tidak dapat dipakai untuk transfer limit.

CI menjalankan pengujian persetujuan serentak, fallback 24 jam, audit `VOID`, percobaan akses lintas workspace, transfer serentak, simpanan, dan iuran, serta menjalankan pengajuan dari layar keuangan dengan akun sintetis.

## Atribusi

Terima kasih kepada kontributor asli [ITSEWU](https://github.com/Jejechris/itsewu), **Samata Fauzan Aliyyu Dahlan** dan **Muhamad Rafie Aditya**. ITSEWU menjadi referensi model workspace dan modul keuangan, dengan izin dari rekan pembuat. [Central Event Mission Control ILITS 2027](https://github.com/Jejechris/centraleventinilhoits27) menjadi referensi untuk modul event.
