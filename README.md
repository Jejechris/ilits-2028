# INI LHO ITS! 2028

Platform operasional panitia ILITS. Fase 2 menyediakan workspace organisasi dan personal, pengelolaan anggota dan penugasan sub-event, serta pencatatan kas dengan jejak audit.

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

Di `Kelola workspace`, admin dapat menambah anggota yang sudah memverifikasi email ITS, mengganti jabatan atau penugasan, dan mencabut akses. Staff ditugaskan ke satu sub-event organisasi. Staff Ahli dan admin melihat semua sub-event di workspace, sedangkan Staff lama yang belum ditugaskan melihat daftar kosong. Perubahan keanggotaan diaudit dan aksi yang menghapus admin terakhir yang terverifikasi ditolak.

Setiap akun ITS terverifikasi dapat membuat satu workspace personal. Hanya pemilik yang dapat membukanya, dan transaksi pribadi langsung dicatat dengan audit `PERSONAL_RECORD`. Iuran dan pengelolaan anggota tersedia di workspace organisasi. Rundown dan progres sub-event masuk Fase 3.

Semua transaksi organisasi dimulai sebagai `PENDING`. Persetujuan biasa memerlukan admin lain dengan `approved_by != created_by`. Fallback tersedia **24 jam** sejak pengajuan selama transaksi masih `PENDING`. Admin pembuat harus memilih persetujuan sendiri dan memasukkan alasan. Audit menyimpan `self_approved: true`, pelaku, waktu, dan alasan. Transaksi `VOID` tetap tercatat di audit dan keluar dari realisasi kas.

Total keluar mencakup pengeluaran dan alokasi ke simpanan, mengikuti cara ITSEWU menghitung saldo tersedia. Laporan hanya menghitung transaksi yang disetujui. Pembayaran iuran diajukan dengan nominal tetap per peserta dan menjadi lunas setelah transaksi disetujui. Mutasi kas dikerjakan lewat RPC SQL dengan sesi pengguna, sehingga aplikasi cukup memakai URL dan publishable key Supabase. Database memeriksa jabatan untuk setiap operasi, menyimpan nominal sebagai desimal, dan menserialisasi perubahan dalam satu workspace agar keputusan serentak dan transfer limit konsisten.

Arsip kategori, subkategori, dan anggaran mempertahankan riwayat. Kategori atau subkategori yang diarsipkan tidak dapat dipilih pada transaksi baru, dan anggaran yang diarsipkan tidak dapat dipakai untuk transfer limit.

CI menjalankan pengujian persetujuan serentak, fallback 24 jam, audit `VOID`, percobaan akses lintas workspace, transfer serentak, simpanan, dan iuran, serta menjalankan pengajuan dari layar keuangan dengan akun sintetis.

## Atribusi

Terima kasih kepada kontributor asli [ITSEWU](https://github.com/Jejechris/itsewu), **Samata Fauzan Aliyyu Dahlan** dan **Muhamad Rafie Aditya**. ITSEWU menjadi referensi model workspace dan modul keuangan, dengan izin dari rekan pembuat. [Central Event Mission Control ILITS 2027](https://github.com/Jejechris/centraleventinilhoits27) menjadi referensi untuk modul event.
