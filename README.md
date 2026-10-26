# SIM Antrean Adminduk — Disdukcapil Kota Tegal

Sistem antrean administrasi kependudukan berbasis WhatsApp Bot + Web Dashboard untuk Disdukcapil Kota Tegal. Didesain untuk dipasang di 4 TPDK (Tempat Perekaman Data Kependudukan) kecamatan, MPP Alaya Sewagati, dan Kantor Disdukcapil Kota Tegal — total 5 lokasi pelayanan.

> **Baru pertama kali / pindah laptop?** Ikuti panduan cepat: [`CARA_SETUP_LAPTOP_BARU.md`](CARA_SETUP_LAPTOP_BARU.md).

## Overview

Warga mengajukan permohonan via WA Bot, petugas TPDK memverifikasi dan memproses via web dashboard. 1 nomor WA bot, 1 backend, 1 DB, 1 dashboard multi-tenant.

## Stack

- **WA Bot**: Baileys (`@whiskeysockets/baileys`)
- **Backend**: Node.js + Express
- **DB**: SQLite (`better-sqlite3`)
- **Web Dashboard**: Vite + React 19 + Tailwind CSS v4 + React Router
- **Charts**: Recharts
- **Icons**: Lucide React

## Quick Start

```bash
# 1. Install semua dependencies
npm run init:all

# 2. Buat berkas .env (WAJIB — tidak ikut dalam repo/zip)
#    backend/.env dan wa-bot/.env — lihat docs/CARA_PAKAI.md §1, BOT_API_KEY harus sama

# 3. Seed database (first time only)
npm run seed

# 4. Run semua service di 1 terminal (backend + bot + web)
#    Banner lengkap muncul: alamat dashboard, akun login, cara QR & reconnect.
#    Ini alur utama Laptop/Windows untuk dev & demo — di VPS pakai systemd (lihat AGENTS.md).
npm start
```

Web dashboard: **http://localhost:3000** — login `superadmin` / `dukcapil123`

> Tanpa langkah 2, bot terhubung ke WhatsApp tetapi setiap pesan gagal (401). Panduan lengkap: **`docs/CARA_PAKAI.md`**.

> **Catatan env**: kalau environment mesin kamu punya `NODE_ENV=production` (umum di Windows), `npm run init:all` sudah otomatis pakai `--production=false` supaya devDependencies (Tailwind, concurrently, lightningcss) ikut terpasang. Kalau `npm start` error "Cannot find module ...", install bersih: `set "NODE_ENV=" && npm run init:all` (Windows).

Atau run individually:

```bash
npm run dev:backend   # Express API on :3001
npm run dev:bot       # WA Bot (scan QR di terminal)
npm run dev:web       # Vite dashboard dev server on :3000
npm run build:web     # Build dashboard statis ke dist/ (disajikan langsung backend di :3001)
```

## First Time Setup — WA Bot

1. Run `npm start` (atau `npm run dev:bot`)
2. QR code muncul di bagian `[bot]` terminal
3. Scan dengan WhatsApp: Settings → Linked Devices → Link a Device
4. Setelah connected (`[Bot] WhatsApp connected!`), bot siap menerima chat

**Reconnect / session rusak** (gampang): Ctrl+C → `npm run wa:reset` → scan QR baru. `wa:reset` menghapus sesi lama lalu start ulang semua service sekali jalan. Koneksi putus sesaat reconnect otomatis — scan ulang hanya perlu jika `STATUS LOGGED OUT`.

## Akun Petugas & Kredensial Login

Dashboard menggunakan formulir login resmi tanpa tombol bantuan demo agar autentik. Kredensial akun bawaan (password semua: `dukcapil123`):

| Role        | Username     | Password      | Akses          | Wilayah Kerja |
|-------------|--------------|---------------|----------------|---------------|
| superadmin  | superadmin   | dukcapil123   | Semua kecamatan| Kantor Pusat Disdukcapil |
| petugas     | petugas_mpp  | dukcapil123   | MPP (Mal Pelayanan Publik) | Gedung MPP Alaya Sewagati (Kemandungan) |
| petugas     | petugas_tt   | dukcapil123   | Tegal Timur    | TPDK Kec. Tegal Timur |
| petugas     | petugas_ts   | dukcapil123   | Tegal Selatan  | TPDK Kec. Tegal Selatan |
| petugas     | petugas_mg   | dukcapil123   | Margadana      | TPDK Kec. Margadana |

> Setiap petugas dan superadmin dapat mengganti **kata sandi** sendiri lewat menu **Pengaturan Akun** di sidebar dashboard (wajib memasukkan kata sandi saat ini; sesi diperbarui otomatis tanpa login ulang). **Username tidak dapat diubah sendiri** — itu identitas akun; pengelolaannya hanya oleh Superadmin (fitur terpisah).

## Status Database (Fresh & Bersih)

Database bawaan dalam kondisi **bersih (0 data permohonan dummy warga)**:
- Tabel antrean dan berkas kosong, siap menerima pengajuan asli dari warga via WhatsApp bot.
- Master data (5 lokasi pelayanan — 4 TPDK + Kantor Disdukcapil, 27 kelurahan, 17 kategori layanan / 32 sub-layanan, dan 5 akun dinas — 1 superadmin + 4 petugas) aktif penuh.
- Batas layanan per lokasi: TPDK kecamatan hanya KTP-el, Kartu Keluarga, Surat Pindah, KIA, dan IKD; MPP dan Kantor Disdukcapil melayani seluruh 17 kategori (termasuk HPL).
- Jika sewaktu-waktu membutuhkan data latihan dummy untuk gladi bersih: jalankan `npm run seed:demo`. Untuk membersihkannya kembali kapan saja: jalankan `npm run seed:demo -- --clean`.

## Architecture

```
WA Bot (Baileys)  →  Backend API (Express)  →  SQLite DB
                         ↑
Web Dashboard (Vite SPA) ←  Backend API (Express)
```

## WA Bot Flow

```
Warga chat → Welcome → Pilih Kecamatan/Lokasi → Pilih Kategori → Pilih Sub-Layanan
→ Input NIK (16 digit) → Konfirmasi Review (YA) → Upload Dokumen → Finalize → Nomor Antrean
→ [Petugas Verifikasi] → [Petugas Mulai Proses] → [Petugas Tandai Selesai]
→ Notifikasi WA Otomatis (ke nomor pemohon: info dokumen siap, lokasi ambil tepat & jam layanan)
→ Form Rating Kepuasan Pelayanan (1-5)
```

Anti salah klik: `KEMBALI` mundur 1 langkah dari mana pun, `MENU` ke awal, `ULANGI` isi NIK lagi.

Commands:
- `HALO` / `BANTUAN` / `MENU` — tampilkan menu
- `KEMBALI` / `BATALKAN` — mundur 1 langkah
- `STATUS MPP-001` — cek status pengajuan (posisi antrean + estimasi tunggu)
- `ULANG MPP-001` — upload ulang dokumen yang ditolak
- `BATAL MPP-001` — batalkan pengajuan (hanya status DIAJUKAN)
- `SYARAT` — lihat persyaratan semua layanan (tanpa perlu mengajukan)
- `INFO` — lokasi kantor, MPP, jadwal jemput bola, dan jam layanan

## Status Flow

```
DIAJUKAN → (upload dokumen) → SELESAI upload → MENUNGGU_VERIFIKASI
  → VALID → [WA notif dokumen valid]
  → DIPROSES
  → SELESAI → [WA notif otomatis ke pemohon: dokumen siap diambil di lokasi terkait + survei rating 1-5]
  → DIAMBIL → (opsional, oleh petugas, hanya dari SELESAI: dokumen sudah diserahkan ke warga; TANPA notifikasi WA)
  → INVALID → [WA notif dokumen ditolak + rincian alasan petugas]
  → CANCELED (oleh warga, hanya dari status DIAJUKAN)
```

> Catatan: `DOKUMEN_DIUPLOAD` hanya muncul sebagai entri riwayat (audit log), bukan status pengajuan. Status pengajuan berpindah langsung dari DIAJUKAN ke MENUNGGU_VERIFIKASI saat warga mengetik SELESAI.

## Fitur Utama & Keunggulan Integrasi

1. **Notifikasi WhatsApp Otomatis ke Pemohon**:
   - Begitu petugas menekan tombol **Tandai Selesai**, sistem backend otomatis memicu notifikasi 1-on-1 langsung ke nomor WhatsApp warga yang mengajukan (`p.no_wa`) — hanya ke nomor itu, tidak ada broadcast.
   - **Nomor HP asli, bukan LID**: WhatsApp privasi kadang mengirim pesan 1:1 sebagai LID (`xxx@lid`). Bot mengambil nomor HP asli dari message key (`msg.key.senderPn`), menyimpannya persisten (`wa-bot/data/lid-map.json`, tahan restart), dan melapor ke `POST /api/bot/lid-map` supaya baris lama yang terlanjur tersimpan sebagai LID (di tabel warga/pengajuan) otomatis diperbaiki — dashboard menampilkan nomor yang benar.
   - Notifikasi **ditahan** bila nomor warga belum format nomor HP (`^62\d{8,14}$`) — tidak pernah dikirim ke JID palsu; retry otomatis begitu mapping LID→nomor diketahui.
   - Pesan memuat panduan lengkap: berkas fisik siap diambil, lokasi akurat (Gedung MPP Alaya Sewagati untuk wilayah barat, TPDK kecamatan terkait, Pos Jemput Bola, atau Kantor Disdukcapil Jl. Lele), syarat membawa berkas asli, jam pelayanan, dan formulir rating bintang 1-5.

2. **Ekspor Laporan & Arsip (Eksklusif Superadmin)**:
   - Tombol ekspor di halaman **Arsip dan Riwayat** hanya dapat diakses oleh akun `superadmin`.
   - **Ekspor Data Excel (.xls berlapor resmi)**: kop Pemerintah Kota Tegal + Disdukcapil, judul + masa data, ringkasan (tuntas/ditolak/rata-rata nilai), tabel lengkap 15 kolom, baris jumlah, blok tanda tangan — dan **setup halaman A4 potret tertanam** (A4, bukan landscape, skala pas semua kolom) sehingga hasil cetak dari Excel langsung benar. NIK & nomor WA dipaksa format teks sehingga tidak pernah jadi notasi ilmiah (`3.376E+15`).
   - **Cetak Laporan Eksekutif / Simpan PDF**: **A4 potret/vertikal**, Kop Surat Resmi Pemerintah Kota Tegal & Disdukcapil, meta cakupan data + operator, 4 kartu metrik KPI (Total, Tuntas, Ditolak, Indeks Kepuasan), rekapitulasi tabular rapi (garis zebra), serta blok tanda tangan pengesahan resmi.
   - **Ekspor Daftar HPL (menu Kelola HPL, khusus Superadmin)**: tombol **Excel** dan **PDF** mengunduh SELURUH pendaftar HPL yang cocok dengan filter aktif (tab status + pencarian), bukan hanya halaman yang sedang tampil. Isinya 17 kolom termasuk data pendaftar dari `data_tambahan` — NIK & nama ibu/ayah, nama & alamat fasilitas kesehatan, dan tanggal HPL. PDF berformat **A4 landscape**, kop dinas diulang di setiap halaman, NIK 16 digit dijamin utuh satu baris, plus nomor halaman `Halaman i dari N` dan blok tanda tangan di bawah baris terakhir.

3. **Rating Warga & Status "Sudah Diambil"**:
   - Rating kepuasan 1–5 dari warga tampil di dashboard di beberapa titik: kartu **"Rating Layanan"** (rata-rata + jumlah penilaian, otomatis ter-scope per kecamatan) di **Ringkasan**, kolom **Rating** di tabel **Antrean** dan **Arsip**, serta blok rating di **Detail tiket** (status `SELESAI` & `DIAMBIL`).
   - Setelah `SELESAI`, petugas dapat menandai **`DIAMBIL`** ("Sudah Diambil Warga") ketika berkas benar-benar diserahkan — penanda arsip **opsional**, hanya dari `SELESAI`, dan **tanpa notifikasi WA**. Untuk layanan **pendaftaran** seperti HPL, `DIAMBIL` dibaca sebagai **"Sudah Melaporkan"** (tidak ada dokumen fisik), dan label itu dipakai konsisten di dashboard, detail tiket, berkas ekspor, dan balasan bot.

4. **Laporan Otomatis Terjadwal (Eksklusif Superadmin)**:
   - Dikonfigurasi dari dashboard > **Pengaturan**: on/off, frekuensi **Harian / Mingguan / Bulanan / Tahunan**, jam (WIB), dan nomor WA penerima. Perubahan berlaku **tanpa restart bot**.
   - Merangkum **semua 5 lokasi pelayanan**: total masuk, nomor antrean terbit, per-status, per-tempat, dan rata-rata rating. Anti kirim-dobel lewat penanda periode.
5. **Pesan WhatsApp Tahan Gangguan (Auto Kirim Ulang)**:
   - Bila aplikasi WhatsApp penerima gagal membuka pesan bot (di HP tampak sebagai *"Menunggu pesan ini. Ini mungkin membutuhkan waktu beberapa saat."*), bot otomatis **mengirim ulang** pesan tersebut begitu diminta — warga tidak perlu menunggu atau melapor.
   - Salinan pesan keluar disimpan di disk (`wa-bot/data/outgoing-cache.json`, 256 pesan terakhir) sehingga pemulihan tetap bekerja **setelah bot atau komputer di-restart**. Tidak ada perubahan skema database.


## 17 Layanan

1. KTP-el (Baru, Hilang, Rusak, Perubahan Elemen)
2. Kartu Keluarga (Baru, Hilang atau Rusak, Perubahan Data)
3. Surat Pindah (5 jenis)
4. KIA (Baru, Hilang atau Rusak)
5. Akta Kelahiran
6. Akta Kematian
7. Akta Perkawinan Non-Muslim
8. Akta Perceraian Non-Muslim
9. Pengakuan Anak
10. Pengesahan Anak
11. Pengangkatan Anak
12. IKD (Aktivasi)
13. Pembetulan dan Pembatalan Akta
14. Perubahan Nama
15. Peristiwa Penting Lainnya (Lahir Mati, Pembatalan Perkawinan, Pembatalan Perceraian, Perubahan Status Kewarganegaraan)
16. Keterangan Kependudukan (Biodata Penduduk, Surat Keterangan Kependudukan)
17. HPL / Hari Perkiraan Lahir (Pencatatan HPL) — **khusus Superadmin**, punya menu sendiri "Kelola HPL". Layanan ini murni **pendaftaran** (tidak ada dokumen fisik yang diserahkan); inti datanya adalah **tanggal HPL**, dan bot mengirim pengingat otomatis H-30, H-14, H-7, H-3, H-1, hari H, dan H+7

> **Pengecualian kehadiran (KTP/KIA):** KTP-el Baru & Cetak Ulang KTP Rusak mengharuskan warga datang ke TPDK untuk rekam foto/sidik jari. Cetak Ulang KTP Hilang cukup ambil berkas + bawa Surat Keterangan Hilang dari kepolisian (tidak perlu foto ulang). KIA menyusul aturan yang sama: KIA Baru wajib hadir, KIA Hilang/Rusak cukup ambil. Bot menampilkan catatan ini otomatis saat warga memilih layanan; petugas juga melihatnya di detail tiket.

## API Endpoints

### Auth
| Method | Endpoint | Deskripsi |
|---|---|---|
| POST | `/api/auth/login` | Login petugas |
| PATCH | `/api/auth/me` | Ubah **kata sandi** akun sendiri (auth, wajib verifikasi kata sandi saat ini; token diterbitkan ulang). Username **tidak** dapat diubah sendiri |

### Pengajuan (auth required)
| Method | Endpoint | Deskripsi |
|---|---|---|
| GET | `/api/pengajuan` | List (filter by kecamatan) |
| GET | `/api/pengajuan/:id` | Detail + dokumen + riwayat |
| PATCH | `/api/pengajuan/:id/verifikasi` | Valid/invalid |
| PATCH | `/api/pengajuan/:id/proses` | Set DIPROSES |
| PATCH | `/api/pengajuan/:id/selesai` | Set SELESAI + trigger notif |
| PATCH | `/api/pengajuan/:id/diambil` | Set DIAMBIL (opsional, dari SELESAI; tanpa notif) |
| PATCH | `/api/pengajuan/:id/batalkan` | Batalkan tiket (petugas) |
| PATCH | `/api/pengajuan/:id/rating` | Simpan rating warga (header `x-api-key`, `no_wa` harus cocok) |
| GET | `/api/pengajuan/stats/summary` | Statistik (harian + total, per kecamatan) |
| GET | `/api/pengajuan/hpl` | **Daftar tiket HPL** (filter status + pencarian) — **khusus Superadmin** |
| GET | `/api/pengajuan/hpl/stats` | Ringkasan tiket HPL per status — **khusus Superadmin** |
| GET | `/api/pengajuan/template-pesan` | Template pesan siap pakai untuk petugas |
| POST | `/api/pengajuan/:id/pesan` | **Kirim pesan ke warga lewat nomor bot** (5–500 karakter, maks 20/jam/petugas) |

### Bot (x-api-key required)
| Method | Endpoint | Deskripsi |
|---|---|---|
| POST | `/api/bot/pengajuan` | Create pengajuan |
| POST | `/api/bot/pengajuan/:id/dokumen` | Upload dokumen |
| POST | `/api/bot/pengajuan/:id/selesai-upload` | Finalize upload |
| GET | `/api/bot/pengajuan/:nomor/status` | Cek status |
| POST | `/api/bot/pengajuan/:nomor/reopen` | Buka ulang pengajuan INVALID |
| POST | `/api/bot/pengajuan/:nomor/cancel` | Batalkan pengajuan (DIAJUKAN only) |
| GET | `/api/bot/pengajuan/active?no_wa=` | Hitung pengajuan aktif (spam guard) |
| GET | `/api/bot/notifications` | Pending WA notifications |
| POST | `/api/bot/notifications/sent` | Mark sent |
| GET | `/api/bot/pengajuan/mine?no_wa=` | Daftar pengajuan milik satu nomor WA |
| GET | `/api/bot/pengajuan/:nomor/resume` | Lanjutkan pengajuan yang belum selesai |
| POST | `/api/bot/maintenance/expire` | Tutup tiket kedaluwarsa (default 72 jam) |
| POST | `/api/bot/lid-map` | Petakan LID→nomor HP asli & perbaiki baris warga/pengajuan lama (auto-heal) |
| GET | `/api/bot/report/daily` | Ringkasan harian (laporan superadmin) |
| GET | `/api/bot/report/config` | Konfigurasi laporan terjadwal (dibaca bot tiap tick) |
| POST | `/api/bot/report/sent` | Tandai periode laporan terkirim (anti dobel) |

### Pengaturan (auth, superadmin only)
| Method | Endpoint | Deskripsi |
|---|---|---|
| GET | `/api/pengaturan/laporan` | Ambil konfigurasi laporan otomatis (on/off, frekuensi, jam, penerima) |
| PUT | `/api/pengaturan/laporan` | Simpan konfigurasi laporan otomatis |

### Titik Layanan & Jemput Bola
| Method | Endpoint | Deskripsi |
|---|---|---|
| GET | `/api/lokasi` | List titik layanan jemput bola/pos keliling (opsional `?aktif=1`) |
| GET | `/api/lokasi/:id` | Detail titik layanan |
| POST | `/api/lokasi` | Tambah titik layanan baru (auth, superadmin only) |
| PATCH | `/api/lokasi/:id` | Ubah informasi / status aktif titik layanan (auth, superadmin only) |
| DELETE | `/api/lokasi/:id` | Hapus titik layanan (auth, superadmin only) |

### Public
| Method | Endpoint | Deskripsi |
|---|---|---|
| GET | `/api/kecamatan` | List kecamatan |
| GET | `/api/kelurahan` | List kelurahan |
| GET | `/api/layanan` | List kategori + sub layanan (dengan lokasi: TPDK kecamatan / kantor pusat) |
| GET | `/api/layanan/sub/:id` | Detail satu sub-layanan |

## Project Structure

```
dukcapil-adminduk/
├── package.json          # Monorepo scripts
├── backend/
│   ├── src/
│   │   ├── index.js
│   │   ├── db/ (schema.sql, index.js, seed.js, seed-demo.js)
│   │   ├── routes/ (auth, pengajuan, bot, public, lokasi)
│   │   ├── middleware/ (auth, botAuth)
│   │   └── services/ (pengajuanService, waNotify)
│   ├── uploads/
│   └── data/ (dukcapil.db)
├── wa-bot/
│   ├── src/
│   │   ├── index.js
│   │   ├── handlers/ (message, session)
│   │   ├── services/ (api)
│   │   └── constants/ (layanan)
│   └── auth/
├── web-dashboard/
│   ├── index.html
│   ├── vite.config.js
│   └── src/
│       ├── pages/ (LoginPage, DashboardPage, AntreanPage, DetailPage, RiwayatPage, PengaturanPage, LokasiPage)
│       ├── components/ (sidebar, topbar, dashboard-layout, confirm-dialog, toast)
│       └── lib/ (api, auth-context, utils)
└── docs/
```

## Wilayah Layanan Kota Tegal

| Code | Wilayah Kerja / Kecamatan | Kelurahan | Catatan Integrasi |
|------|---------------------------|-----------|-------------------|
| MPP | MPP (Mal Pelayanan Publik) | 7 | Terintegrasi di Gedung MPP Alaya Sewagati (Kemandungan) |
| TT  | Tegal Timur                | 5 | TPDK Kantor Kecamatan Tegal Timur |
| TS  | Tegal Selatan              | 8 | TPDK Kantor Kecamatan Tegal Selatan |
| MG  | Margadana                  | 7 | TPDK Kantor Kecamatan Margadana |

Total: 27 kelurahan

## Dokumentasi

- **`docs/CARA_PAKAI.md`** — setup, menjalankan, demo per role (warga/petugas/superadmin), testing end-to-end, edge case, troubleshooting
- **`docs/PROJECT_DOCUMENTATION.md`** — latar belakang, tujuan, konteks Disdukcapil, daftar layanan, fitur, alur status, keamanan
- **`docs/PANDUAN_KONSULTASI_IT.md`** — panduan presentasi & hasil konsultasi IT Disdukcapil Kota Tegal (revisi MPP & Titik Layanan)
- **`AGENTS.md` / `CLAUDE.md`** — catatan teknis untuk kontributor/agent (setup, konvensi, testing)

## Testing

```bash
npm test            # modul + alur API/dashboard + logika percakapan bot + LID + jadwal laporan + WIB
npm run test:api    # 130 pemeriksaan (alur, isolasi kecamatan, statistik, rating, DIAMBIL, pengaturan laporan, auth/me, WIB)
npm run test:bot    # 33 pemeriksaan (percakapan bot, socket tiruan, termasuk identitas LID)
npm run test:flow   # 60 pemeriksaan (alur warga lengkap lewat chat bot ke backend sungguhan)
npm run test:surface # 110 pemeriksaan (seluruh endpoint, validasi input, menu HPL, pesan petugas, rate limit)
node tests/hpl-fields.mjs  # 24 pemeriksaan (alur field tambahan HPL + validasi tanggal; perlu E2E_ALLOW_MUTATION=1)
npm run test:flow   # 60 pemeriksaan (alur warga dari chat bot sampai selesai, backend sungguhan)
npm run test:surface # 110 pemeriksaan (semua endpoint + CRUD lokasi + auto-heal LID + rate limit login
                     #   + cakupan menu HPL khusus Superadmin + endpoint pesan petugas)
npm run test:tz     # 23 pemeriksaan (WIB tetap benar walau laptop/VPS memakai zona waktu lain)
npm run test:lid    # 18 pemeriksaan (resolve LID→nomor HP, persist, kunci kanonik)
npm run test:session # 4 pemeriksaan (kunci sesi kanonik: @lid & nomor HP berbagi state)
npm run test:notif  # 10 pemeriksaan (klaim notifikasi, requeue, cap attempts)
npm run test:report # 16 pemeriksaan (logika jadwal laporan: harian/mingguan/bulanan/tahunan)
npm run test:smoke  # cek semua modul bisa di-import
```

Backend harus jalan dulu; kunci bot & port dibaca otomatis dari `backend/.env`.

## License

Project magang — SIM Antrean Adminduk Dukcapil Kota Tegal.
