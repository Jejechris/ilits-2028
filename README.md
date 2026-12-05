# INI LHO ITS! 2028

Platform operasional panitia ILITS. Fase 0 menyediakan login email ITS, daftar workspace, dan kontrak akses minimum untuk fase berikutnya.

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

Pendaftaran email tidak memberi keanggotaan. Pada Fase 0, operator proyek menyiapkan workspace dan keanggotaan demo dengan akun sintetis di lingkungan uji. UI pengelolaan anggota dijadwalkan untuk Fase 2. Migration menjadi sumber perubahan skema. CI memakai database yang dapat dibuang. Jika rilis aplikasi perlu dipulihkan, kembalikan versi aplikasi dan gunakan migration koreksi untuk perubahan skema yang sudah dipakai.

## Kontrak akses

| Jabatan | Role | Ringkasan kas | Detail dan pengajuan | Persetujuan |
| --- | --- | --- | --- | --- |
| Kadiv / Wakadiv | `ADMIN` | Ya | Ya | Maker-checker |
| Staff Ahli | `MEMBER` | Ya | Ya | — |
| Staff | `MEMBER` | Ya | — | — |

Fase 0 menguji kontrak izin dan memeriksa keanggotaan pada setiap akses workspace. RLS membatasi pembacaan ke keanggotaan pengguna dengan email ITS terverifikasi. Operasi keuangan dibuat pada Fase 1. Ringkasan Staff hanya memuat total masuk, total keluar, dan saldo berjalan. Penugasan Staff ke satu sub-event dan pengelolaan anggota dibuat di Fase 2.

Untuk Fase 1, persetujuan biasa memerlukan admin lain dengan `approved_by != created_by`. Usulan fallback adalah setelah **24 jam** sejak pengajuan, selama transaksi masih `PENDING` dan belum ada keputusan admin lain. Self-approval harus eksplisit, menyimpan `self_approved: true`, pelaku, waktu, dan alasan di audit log. Threshold ini dicatat sebagai usulan, untuk dikonfirmasi sebelum alur keuangan dibuka.

## Atribusi

Terima kasih kepada kontributor asli [ITSEWU](https://github.com/Jejechris/itsewu), **Samata Fauzan Aliyyu Dahlan** dan **Muhamad Rafie Aditya**. ITSEWU menjadi referensi model workspace dan modul keuangan, dengan izin dari rekan pembuat. [Central Event Mission Control ILITS 2027](https://github.com/Jejechris/centraleventinilhoits27) menjadi referensi untuk modul event.
