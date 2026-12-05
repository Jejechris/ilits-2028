# Antarmuka ILITS 2028

## Arah visual

Gunakan biru tinta untuk panel navigasi operasional, gading untuk ruang baca, dan jingga untuk posisi aktif serta sentuhan identitas. Judul dan angka utama memakai Bricolage Grotesque. Kontrol, teks isi, dan data panjang memakai font sistem. Login memakai foto meja briefing sebagai satu bidang visual, dengan formulir OTP pada panel yang tenang.

## Navigasi dan hierarki

Header aplikasi memuat identitas dan tombol keluar. Navigasi workspace menampilkan nama ruang, jabatan, dan jalur yang tersedia. Navigasi berada di sisi kiri pada desktop dan mengalir menjadi baris di atas konten pada ponsel. Tautan aktif mendapat penanda teks dan warna. Tombol lewati ke konten menjadi fokus pertama pada halaman workspace.

Keuangan menempatkan saldo sebagai angka utama. Transaksi menunggu ditampilkan lebih dahulu dalam halaman yang sedang dibuka, dan nominal sejajar di desktop. Event Hub memakai agenda kronologis, daftar tugas, dan angka progres yang tetap terlihat pada ponsel. Formulir dibuka dari aksi yang terkait dengan daftar. Tampilkan status tertulis seperti Menunggu, Disetujui, Ditolak, dan Siap.

## Formulir, aksesibilitas, dan kondisi tepi

Gunakan label yang selalu terlihat, kontrol minimal setinggi 44 piksel untuk aksi utama, fokus yang jelas, dan pesan kesalahan dekat aksi yang gagal. Pesan kesalahan menerima fokus saat muncul. Pertahankan data yang sudah diketik ketika server menolak formulir. Nominal bisa menggunakan koma atau titik desimal dan disimpan dengan format desimal baku. Uji layout dengan string sintetis panjang pada 320, 390, dan 1.366 piksel.

## Referensi riset

- [Linear: A calmer interface for a product in motion](https://linear.app/now/behind-the-latest-design-refresh) untuk memisahkan visual navigasi dari informasi kerja dan menyamakan posisi kontrol. Implementasi ILITS memakai palet, komposisi, dan bentuk sendiri.
- [USWDS: Side navigation](https://designsystem.digital.gov/components/side-navigation/) untuk penanda lokasi aktif dan susunan navigasi dangkal.
- [GOV.UK: Task list](https://design-system.service.gov.uk/components/task-list/) untuk status yang singkat dan mudah dipindai.
- [GOV.UK: Error summary](https://design-system.service.gov.uk/components/error-summary/) untuk fokus keyboard pada pesan kegagalan formulir.

## Aset

- `public/fonts/bricolage-latin.woff2` bersumber dari Google Fonts dan didistribusikan dengan `public/fonts/OFL-Bricolage-Grotesque.txt`.
- `public/images/meja-briefing-ilits.webp` adalah foto ilustratif dari ImageGen bawaan, dikompresi menjadi WebP untuk login. Ini bukan foto dokumentasi acara.

Prompt foto:

> Portrait 2:3 editorial analogue photograph for an Indonesian university student event operations login page. A real-looking overhead still life on warm uncoated vanilla paper and a deep navy-blue event clipboard, two compact walkie-talkies with antennas pointing diagonally, corners of folded printed run-of-show sheets with tiny unreadable gray marks, one dark navy lanyard with an orange clip, and a simple Indonesian campus hall floor plan printed on translucent tracing paper. Deliberate sparse art direction, one diagonal hard afternoon shadow, diffused secondary daylight, tactile material, 35mm editorial documentary realism, controlled warm ivory, blue-black and oxidized orange palette. Editorial crop across table, no people, no graphic overlays, no legible text, no logos, no watermarks. Made to sit behind an in-page wordmark, darker navy content mainly lower and right, generous unprinted paper in top left.
