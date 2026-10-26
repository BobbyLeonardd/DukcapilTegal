# Web Dashboard — SIM Antrean Adminduk Disdukcapil Kota Tegal

Aplikasi web dashboard operator berbasis **Vite + React 19** untuk verifikasi dokumen, pemrosesan antrean permohonan adminduk per lokasi pelayanan, dan pemantauan statistik pelayanan Disdukcapil Kota Tegal.

## Menjalankan Dashboard

Dashboard dijalankan otomatis bersama seluruh sistem melalui satu perintah dari root folder:
```bash
npm start
```
Atau secara mandiri dari folder `web-dashboard`:
```bash
npm run dev      # Mode dev di http://localhost:3000
npm run build    # Build static assets ke web-dashboard/dist
```

## Akun Petugas & Password

Formulir login dashboard tidak menyertakan tombol isi-otomatis demo demi keamanan dan formalitas tampilan dinas. Kredensial akun bawaan:

| Role | Username | Password | Wilayah Kerja | Kantor Operasional |
|---|---|---|---|---|
| superadmin | `superadmin` | `dukcapil123` | Semua lokasi pelayanan | Kantor Pusat Disdukcapil Kota Tegal |
| petugas | `petugas_mpp` | `dukcapil123` | MPP (Mal Pelayanan Publik) | Gedung MPP Alaya Sewagati (Kemandungan) |
| petugas | `petugas_tt` | `dukcapil123` | Kec. Tegal Timur | TPDK Kec. Tegal Timur |
| petugas | `petugas_ts` | `dukcapil123` | Kec. Tegal Selatan | TPDK Kec. Tegal Selatan |
| petugas | `petugas_mg` | `dukcapil123` | Kec. Margadana | TPDK Kec. Margadana |

> Password bawaan: `dukcapil123`. Setiap petugas **hanya dapat mengganti kata sandi** di menu **Pengaturan Akun** (wajib verifikasi kata sandi lama); **username tidak dapat diubah sendiri** — identitas akun.

## Fitur Utama

- **Ringkasan Operasional**: 7 KPI card (termasuk **Rating Layanan** rata-rata + jumlah penilaian), grafik tren 7 hari, top kategori, beban per tempat (superadmin), tiket terbaru.
- **Antrean & Verifikasi**: Auto-refresh 10 detik, filter status (termasuk **Sudah Diambil**), **kolom Rating warga**, pencarian nomor/NIK/nama, filter tempat (superadmin).
- **Detail Tiket & Verifikasi Berkas**: Viewer dokumen (zoom/rotate/preview PDF), verifikasi sah, tolak berkas dengan alasan tertulis (otomatis terkirim ke WhatsApp warga), proses, tandai selesai, dan **tandai dokumen sudah diambil warga (DIAMBIL, opsional)**. Tersedia juga **Kirim Pesan ke Pemohon**: mengirim pesan ke warga lewat **nomor resmi bot** (bukan nomor pribadi petugas) dengan 6 template siap sunting, dan jejaknya tercatat di Timeline tiket.
- **Kelola HPL (Khusus Superadmin)**: Daftar tiket layanan **HPL (Hari Perkiraan Lahir)** dengan kartu ringkasan per status, filter status, dan pencarian. Kolom utamanya adalah **Hari Perkiraan Lahir** (tanggal + hitungan H-n), dan daftar diurutkan dari tanggal HPL terdekat karena HPL adalah layanan pendaftaran. Tiket HPL **tidak muncul** di menu Antrean dan Verifikasi — dikelola terpisah di sini. Tersedia tombol **Excel** dan **PDF** yang mengunduh seluruh pendaftar sesuai filter aktif (bukan hanya halaman tampil), lengkap dengan NIK/nama orang tua, fasilitas kesehatan, dan tanggal HPL.
- **Arsip & Riwayat**: Riwayat status lengkap, **kolom Rating Kepuasan** survei warga, serta ekspor laporan ke CSV & cetak laporan PDF (khusus Superadmin).
- **Notifikasi WA Akurat**: nomor warga yang tampil dan tujuan notifikasi otomatis memakai nomor HP asli — identitas LID (privasi WhatsApp) di-resolve dari metadata pesan dan baris lama diperbaiki otomatis, sehingga notifikasi "Selesai" tidak salah kirim. Pesan bot juga otomatis dikirim ulang bila aplikasi WhatsApp penerima gagal membukanya ("Menunggu pesan ini..."), dengan salinan pesan keluar yang tahan-restart.
- **Titik Layanan (Khusus Superadmin)**: Manajemen dinamis lokasi layanan luar kantor / jemput bola (sekolah, kelurahan, car-free day) yang otomatis sinkron dengan WhatsApp bot perintah `INFO`.
- **Pengaturan Akun**: Ubah kata sandi sendiri (username terkunci/tidak dapat diubah) dengan verifikasi kata sandi aktif; **khusus Superadmin**: konfigurasi Laporan Otomatis.
- **Laporan Otomatis (Khusus Superadmin)**: Atur on/off, frekuensi (Harian/Mingguan/Bulanan/Tahunan), jam WIB, dan nomor WA penerima laporan — berlaku tanpa restart bot.
