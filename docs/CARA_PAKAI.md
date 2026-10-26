# Cara Pakai — WA Bot Antrean Adminduk Disdukcapil Kota Tegal

> Panduan lengkap: setup, menjalankan sistem, dan testing end-to-end.
> Konteks proyek: lihat `PROJECT_DOCUMENTATION.md`.

---

## Daftar Isi

1. [Persiapan Awal](#1-persiapan-awal)
2. [Menjalankan Sistem](#2-menjalankan-sistem)
3. [Demo sebagai Warga (WA Bot)](#3-demo-sebagai-warga-wa-bot)
4. [Demo sebagai Petugas / Operator TPDK (Dashboard)](#4-demo-sebagai-petugas--operator-tpdk-dashboard)
5. [Demo sebagai Superadmin / IT Pusat Disdukcapil (Dashboard)](#5-demo-sebagai-superadmin--it-pusat-disdukcapil-dashboard)
6. [Testing End-to-End Lengkap](#6-testing-end-to-end-lengkap)
7. [Testing Ekstra & Edge Case](#7-testing-ekstra--edge-case)
8. [Troubleshooting](#8-troubleshooting)
9. [Referensi Cepat](#9-referensi-cepat)
10. [Menjalankan 24/7 (Server)](#10-menjalankan-247-server)

---

## 1. Persiapan Awal

### Checklist menerima proyek ini (zip dari orang lain)

| # | Langkah | Perintah / cek | Kalau salah |
|---|---|---|---|
| 1 | Node.js 18+ terpasang | `node -v` | Install dari nodejs.org |
| 2 | Ekstrak zip, masuk foldernya | `cd <folder-hasil-ekstrak>` | — |
| 3 | Install semua dependency | `npm run init:all` | Wajib; tanpa ini `npm start` gagal |
| 4 | Buat `backend/.env` & `wa-bot/.env` | lihat bagian **File `.env`** di atas | Kalau lewat → bot 401, tidak bisa balas chat |
| 5 | Isi data dasar | `npm run seed` | Login gagal kalau belum |
| 6 | (Opsional) data contoh | `npm run seed:demo` | DB default sudah bersih (0 pengajuan). Jalankan ini HANYA jika butuh tiket dummy untuk gladi bersih |
| 7 | Jalankan semua | `npm start` | Banner terminal menampilkan info lengkap, port 3000 & 3001 |
| 8 | Buka dashboard | http://localhost:3000 | Login dengan ketik username & password (lihat banner atau tabel di bawah) |
| 9 | Scan QR WhatsApp | terminal `[bot]` → WhatsApp → Linked Devices | Tanpa ini bot tidak bisa menerima chat |

> Nama folder hasil ekstrak bebas — semua perintah dijalankan **dari dalam folder itu**, bukan dari path tertentu.

### Prasyarat

- **Node.js** v18+ (tested v24)
- **WhatsApp** di HP — untuk scan QR bot + 1 nomor lain untuk berperan warga
- Browser modern

### Install + Seed (pertama kali)

```bash
# Jalankan dari dalam folder proyek (hasil ekstrak zip), nama folder bebas

# 1. Install semua dependencies (root + backend + wa-bot + web-dashboard)
npm run init:all

# 2. Seed data dasar (kecamatan, layanan, akun petugas) — sekali saja
npm run seed

# 3. (Opsional) isi data latihan HANYA jika ingin gladi bersih (default DB sudah fresh & bersih 0 tiket)
# npm run seed:demo
# Untuk membersihkan kembali ke 0 tiket: npm run seed:demo -- --clean
```

### File `.env` — WAJIB dibuat sebelum pertama kali jalan

Zip ini **tidak** memuat `.env` (berisi kunci rahasia), jadi harus dibuat sendiri. Tanpa ini,
backend menolak semua permintaan bot dengan **401 dan bot tidak bisa membalas chat warga**.

**Cara tercepat** — buat dua berkas berisi **kunci yang sama**:

```bash
# 1. Bikin satu kunci acak (jalan di Git Bash / WSL / macOS / Linux)
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

```bash
# 2. backend/.env
BACKEND_PORT=3001
JWT_SECRET=<tempel kunci acak dari langkah 1>
BOT_API_KEY=<tempel kunci acak yang sama>
DB_PATH=./data/dukcapil.db
UPLOAD_DIR=./uploads
MAX_FILE_SIZE=5242880
CORS_ORIGINS=http://localhost:3000
# TZ opsional: timestamp DB pakai datetime('now','+7 hours') (WIB eksplisit, cross-platform,
# tetap benar di Windows walau SQLite localtime() gak baca TZ). TZ ini hanya untuk jadwal
# Node (laporan harian), bukan untuk SQLite.
TZ=Asia/Jakarta
```

```bash
# 3. wa-bot/.env  ← BOT_API_KEY harus SAMA PERSIS dengan backend
BACKEND_API_URL=http://localhost:3001/api
BOT_API_KEY=<kunci acak yang sama dengan backend>
BOT_SESSION_DIR=./auth
# Laporan otomatis diatur di dashboard (Pengaturan > Superadmin). SUPERADMIN_WA hanya fallback.
SUPERADMIN_WA=
TZ=Asia/Jakarta
```

> Di Windows PowerShell, bikin kuncinya: `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` (sama saja).
> Berkas `.env.example` di root memuat penjelasan tiap variabel.

| Berkas | Variabel | Catatan |
|---|---|---|
| `backend/.env` | `BACKEND_PORT`, `JWT_SECRET`, `BOT_API_KEY`, `DB_PATH`, `UPLOAD_DIR`, `MAX_FILE_SIZE`, `CORS_ORIGINS`, `NODE_ENV`, `TRUST_PROXY`, `CLIENT_DIST`, `TZ` | Port default **3001**; `NODE_ENV=production` + `JWT_SECRET` kosong/default → backend menolak boot |
| `wa-bot/.env` | `BACKEND_API_URL`, `BOT_API_KEY`, `BOT_SESSION_DIR`, `BOT_CONVERSATION_DIR`, `BOT_CONVERSATION_MAX_DAYS`, `STALE_TICKET_HOURS`, `TZ`, `SUPERADMIN_WA` (fallback) | `BOT_API_KEY` **harus sama** dengan backend; laporan otomatis diatur di dashboard |
| `web-dashboard/.env` | `VITE_API_URL` | Opsional; default sudah otomatis reverse-proxy ke backend (`:3001`) |

> `BOT_API_KEY` kosong atau beda antara backend & wa-bot = semua endpoint bot 401 dan **bot mati total**. Cek dulu sebelum demo.

### Akun Petugas

Halaman login dashboard bersih tanpa tombol pengisian otomatis demo. Seluruh kredensial petugas dan petunjuk penting dicetak otomatis pada terminal banner setiap kali kamu menjalankan `npm start`:

| Role | Username | Password | Akses Wilayah |
|---|---|---|---|
| superadmin | `superadmin` | `dukcapil123` | Semua lokasi pelayanan (5 tempat) |
| petugas | `petugas_mpp` | `dukcapil123` | MPP (Mal Pelayanan Publik) |
| petugas | `petugas_tt` | `dukcapil123` | Kec. Tegal Timur |
| petugas | `petugas_ts` | `dukcapil123` | Kec. Tegal Selatan |
| petugas | `petugas_mg` | `dukcapil123` | Kec. Margadana |

> **Ganti kata sandi**: setiap petugas dan superadmin bisa mengganti **kata sandi** sendiri lewat menu **Pengaturan Akun** di sidebar dashboard. Wajib memasukkan kata sandi saat ini untuk konfirmasi; setelah disimpan sesi diperbarui otomatis (tidak perlu login ulang). **Username tidak dapat diubah sendiri** (identitas akun). Akun demo memakai password `dukcapil123` — disarankan diganti sebelum presentasi.

---

## 2. Menjalankan Sistem

### Urutan lengkap dari nol (komputer baru / zip baru)

```bash
# 1. Install semua dependencies (root + backend + wa-bot + web-dashboard)
npm run init:all

# 2. Buat berkas .env (lihat bagian 1) — WAJIB, kalau belum ada
#    backend/.env dan wa-bot/.env, BOT_API_KEY harus sama

# 3. Seed data dasar (master wilayah, layanan, akun petugas)
npm run seed

# 4. (Opsional) data latihan HANYA jika ingin gladi bersih (default DB sudah fresh & bersih 0 tiket)
# npm run seed:demo

# 5. Jalankan semua service sekaligus
npm start
```

Kalau langkah 1–5 dijalankan berurutan, sistem langsung jalan. Urutan ini penting: `npm start`
butuh `concurrently` yang dipasang oleh `npm run init:all`, dan tanpa `.env` (langkah 2) bot akan
tampak terhubung tetapi setiap pesannya gagal (401).

### Satu terminal, semua service (recommended)

```bash
# Jalankan dari dalam folder proyek (hasil ekstrak zip), nama folder bebas
npm start
```

Sebelum service jalan, terminal menampilkan **banner lengkap** yang memuat:
1. **Services & Endpoints**: alamat web dashboard (`http://localhost:3000`) dan backend API (`http://localhost:3001`).
2. **Kredensial Login Petugas**: tabel username, password, dan wilayah tugas untuk 5 akun dinas (1 superadmin + 4 petugas, termasuk catatan fitur ekspor khusus Superadmin).
3. **Status Database**: konfirmasi status fresh & bersih (0 pengajuan warga) serta perintah seed demo opsional.
4. **Koneksi WhatsApp Bot**: petunjuk scan QR Baileys via Linked Devices di HP.
5. **Panduan Reconnect & Reset**: instruksi penanganan disconnect dan perintah `npm run wa:reset`.
6. **Fitur Integrasi Terbaru**: notifikasi selesai otomatis ke WA pemohon, status **"Sudah Diambil Warga" (DIAMBIL, opsional)** di dashboard, rating warga tampil di Ringkasan/Antrean/Arsip, dan ekspor laporan rapi khusus superadmin.
7. **Perintah Pengujian & Build**: daftar command testing (`test:smoke`, `test:session`, `test:notif`, `test:api`, `test:bot`, `build:web`).

Lalu 3 service jalan bersamaan dengan prefix warna:

| Prefix | Service | Alamat |
|---|---|---|
| `[backend]` (biru) | Express API | http://localhost:3001 |
| `[bot]` (hijau) | WA Bot Baileys | koneksi WhatsApp |
| `[web]` (cyan) | Vite SPA | **http://localhost:3000** (Dev) / http://localhost:3001 (Static) |

> Kalau port 3001 masih diduduki proses lama: `Get-NetTCPConnection -State Listen \| Where-Object { $_.LocalPort -eq 3001 }` → `Stop-Process -Id <PID>`, baru `npm start`.

### Scan QR Bot (pertama kali)

1. Bagian `[bot]` di terminal menampilkan QR code
2. WhatsApp HP → **Settings → Linked Devices → Link a Device**
3. Scan QR → tunggu `[bot] [Bot] WhatsApp connected!`

Session tersimpan di `wa-bot/auth/` — run berikutnya langsung connected **tanpa QR**.

**Penting**: chat bot dari nomor WA lain (WA tidak bisa self-chat).

### Reconnect / QR gagal / bot mati

| Situasi | Solusi |
|---|---|
| Koneksi putus sesaat | **Otomatis reconnect** — log `[Bot] Connection closed (status=...). Reconnecting otomatis...`, tunggu saja |
| Sesi LOGGED OUT (nomor di-unlink dari HP) | Log `[Bot] SESI WHATSAPP LOGGED OUT` → bot berhenti, wajib scan ulang (di bawah) |
| QR muncul tapi tidak pernah connected / bot kacau | Scan ulang (di bawah) |

**Cara scan ulang (gampang):**

```bash
# 1. Stop semua service: Ctrl+C di terminal npm start (tekan 2x kalau perlu)
# 2. Reset + start ulang sekali jalan:
npm run wa:reset
# 3. Scan QR baru dengan HP
```

`npm run wa:reset` menghapus `wa-bot/auth` (cross-platform, lewat `wa-reset.cjs`) lalu menjalankan
`npm start` otomatis — jadi tidak perlu hapus folder manual.

### Cek semua hidup

- `http://localhost:3001/api/health` → `{"status":"ok","service":"dukcapil-backend"}`
- `http://localhost:3000` → halaman login dashboard
- Terminal `[bot]` → `[Bot] WhatsApp connected!` + `Notification poller started`

---

## 3. Demo sebagai Warga (WA Bot)

Skenario presentasi si A: **cetak ulang KTP karena rusak**. Chat bot dari nomor WA lain:

> **Batas layanan per lokasi:** TPDK kecamatan (TT/TS/MG) hanya menampilkan KTP-el, Kartu Keluarga, Surat Pindah, KIA, dan IKD. MPP dan Kantor Disdukcapil menampilkan seluruh 17 kategori — untuk demo semua kategori, pilih `1` (MPP).

### Skenario inti: full pengajuan (5 menit)

| Step | Ketik / Kirim | Bot Balas |
|---|---|---|
| 1 | `HALO` | Welcome + pilih lokasi pelayanan 1-5 + tips KEMBALI/MENU |
| 2 | `1` (MPP) | 17 kategori layanan |
| 3 | `1` (KTP-el) | 4 sub-layanan KTP-el |
| 4 | `3` (Cetak Ulang - Rusak) | Dokumen wajib + **catatan kehadiran** ("harus datang ke TPDK untuk foto ulang") + minta NIK |
| 5 | `3376010101800001` | **Review konfirmasi**: kecamatan + layanan + NIK → ketik `YA` |
| 6 | `YA` | **Nomor antrean MPP-00X** + status DIAJUKAN + minta upload |
| 7 | foto KTP rusak | "Dokumen diterima: KTP-el yang rusak. Dokumen yang belum terkirim: 1" |
| 8 | foto KK | "Semua dokumen wajib terpenuhi. Ketik SELESAI" |
| 9 | `SELESAI` | Ringkasan + status MENUNGGU_VERIFIKASI |

Lanjut ke dashboard (section 4) untuk verifikasi → balas ke WA untuk notif + rating.

> Setelah petugas menandai **Selesai**, warga menerima notifikasi WA "dokumen siap diambil" + diminta balas rating 1-5. Setelah berkas benar-benar diserahkan, petugas menandai **"Tandai Dokumen Sudah Diambil Warga"** di dashboard (status `DIAMBIL`) — murni penanda arsip, **tidak** mengirim WA.

### Navigasi anti salah klik

| Ketik | Fungsi |
|---|---|
| `KEMBALI` / `BATALKAN` | **Mundur 1 langkah** dari posisi mana pun (kategori → kecamatan, sub → kategori, dll) |
| `MENU` / `HALO` | **Kembali ke menu utama** dari mana pun |
| `ULANGI` | Isi NIK lagi (di step konfirmasi NIK) |
| `YA` | Konfirmasi pembuatan pengajuan (di step review NIK) |

Tips demo: sengaja salah pilih kategori → ketik `KEMBALI` → tunjukkan bot balik 1 langkah. Salah total → `MENU`. Salah NIK → `ULANGI` tanpa ngulang pilih layanan.

### Skenario 2: cuma mau tanya syarat (SYARAT)

Warga yang belum mau mengajukan:

```
SYARAT          → daftar 17 kategori
1               → 4 sub-layanan KTP-el
3               → persyaratan Cetak Ulang Rusak + formulir F-1.02 + estimasi 15 menit
```

Tidak ada pengajuan dibuat. `KEMBALI` di langkah mana pun = mundur 1 langkah, `MENU` = menu utama.

### Skenario 3: cari tahu lokasi & jam (INFO)

```
INFO            → alamat Kantor Disdukcapil, MPP Alaya Sewagati,
                  daftar TPDK kecamatan, jam layanan
```

### Skenario 4: cek status + pantau

```
STATUS MPP-001   → Status + posisi antrean (ke-3 dari 8 aktif)
                  + estimasi tunggu (± 45 menit)
```

### Skenario 5: ditolak → upload ulang

Setelah petugas menolak (section 4, skenario tolak):

```
STATUS MPP-001   → INVALID + alasan penolakan petugas
ULANG MPP-001    → pengajuan dibuka ulang + upload ulang dokumen
[upload semua]  → ...
SELESAI         → balik MENUNGGU_VERIFIKASI
```

### Skenario 6: batal pengajuan

Pengajuan masih DIAJUKAN (belum ketik SELESAI):

```
BATAL MPP-001    → "berhasil dibatalkan" — status CANCELED,
                  tidak dihitung spam guard
```

### Skenario 7: rating

Setelah petugas menandai selesai, bot otomatis kirim notif + minta rating. Warga balas `1`–`5` → rating tersimpan, tampil di dashboard.

---

## 4. Demo sebagai Petugas / Operator TPDK (Dashboard)

> Konteks: operator loket MPP membuka dashboard di Gedung MPP Alaya Sewagati.
> Login: `petugas_mpp` / `dukcapil123` di http://localhost:3000

### 4.1 Halaman Overview

Setelah login langsung ke **Ringkasan Operasional**:

- Header menunjukkan unit: `MPP (Mal Pelayanan Publik)` berlabel `TPDK` (akun superadmin menampilkan `Semua Wilayah` — beda role beda label)
- **7 KPI card**: Tiket Masuk Hari Ini, Menunggu Verifikasi (badge "Perlu Tindakan" kalau ada antrean), Berkas Valid, Sedang Diproses, Selesai Hari Ini, **Sudah Diambil**, **Rating Layanan** (rata-rata + jumlah penilaian) — semua angka **hanya MPP**
- Grafik tren 7 hari + top kategori permohonan
- Tabel tiket terkini (baris *Menunggu Verifikasi* highlight kuning + tombol "Periksa")
- Kotak **"Beban Pelayanan per Kecamatan" TIDAK muncul** (khusus superadmin — beda dengan section 5)

### 4.2 Verifikasi berkas warga (skenario inti)

1. Menu **Antrean dan Verifikasi** (sidebar kiri)
2. Tiket dari WA warga tadi muncul di tabel, status *Menunggu Verifikasi* (nomor antrean kuning + badge "Baru"). **Catat nomor tiket** (misal `MPP-031`)
3. Klik baris tiket → halaman detail:
   - **Progress bar 4 langkah** di atas: *1. Diajukan* → *2. Verifikasi* → *3. Pengerjaan* → *4. Selesai & Ambil*
   - **Panel kiri — Dokumen Persyaratan (n/total)**: tab per dokumen wajib ("KTP-el yang rusak", "Kartu Keluarga (KK)") — semua hijau (sudah diupload). Klik foto → zoom (+/-), rotate, buka tab baru
   - **Panel kanan — Data Pemohon**: NIK (tombol **Salin** 1-klik), nama, no WA, layanan dimohon, waktu
4. Cek dokumen → klik **Verifikasi Sah (Valid)** → dialog konfirmasi → **Ya, Verifikasi Valid**
5. Hasil: status jadi VALID → **warga dapat notif WA dalam ±5 detik**: "Dokumen VALID. Status: VALID. Menunggu petugas memproses pengajuan Anda."
6. **Bukti notif**: lihat HP warga (POV 1) — pesan masuk otomatis tanpa warga melakukan apa pun

### 4.3 Tolak berkas + alasan tertulis (untuk demo alur ULANG)

1. Buat pengajuan baru dari WA warga dulu (section 3, skenario inti, ulangi dengan NIK lain misal `3376010202800002`)
2. Dashboard petugas: buka tiket baru → klik **Tolak Berkas**
3. Kotak merah muncul: pilih **template alasan** (klik, misal "Foto dokumen buram...") atau ketik manual — gunakan yang spesifik: "Foto KK buram, mohon kirim ulang yang jelas"
4. **Kirim Penolakan & Notifikasi WhatsApp** → konfirmasi
5. Hasil: status INVALID → warga dapat notif WA **berisi alasan persis yang diketik**
6. Di HP warga: ketik `STATUS [nomor]` → keliatan INVALID + catatan petugas + arahan `ULANG`
7. Di HP warga: ketik `ULANG [nomor]` → upload ulang kedua dokumen → `SELESAI` → tiket balik *Menunggu Verifikasi* di dashboard — **dokumen lama tetap terlihat petugas** (riwayat audit)

### 4.4 Proses → Selesai → Notifikasi Pengambilan & Rating

1. Tiket status VALID → tombol **Mulai Pengerjaan Dokumen (DIPROSES)** → status DIPROSES
2. Tiket DIPROSES → tombol **Tandai Selesai & Kirim Notif Pengambilan WA** → konfirmasi
3. Hasil: status SELESAI → **WA Bot otomatis mengirimkan notifikasi 1-on-1 langsung ke nomor WhatsApp warga yang mengajukan** (`p.no_wa`), berisi:
   - Pemberitahuan bahwa dokumen adminduk telah selesai diproses dan siap diambil.
   - Lokasi fisik pengambilan yang presisi dan dinamis sesuai titik layanan pengajuan:
     - Jika wilayah MPP (Kec. 1): diarahkan ke **Gedung MPP Alaya Sewagati (Jl. Kolonel Sugiono No. 19, Kemandungan)**.
     - Jika Pos Jemput Bola: diarahkan ke **Pos Pelayanan Keliling [Nama Lokasi]**.
     - Jika TPDK Kecamatan: diarahkan ke **Kantor TPDK Kec. [Tegal Timur / Tegal Selatan / Margadana]**.
     - Jika Kantor Disdukcapil (kode `DSC`): diarahkan ke **Kantor Disdukcapil Kota Tegal (Jl. Lele No. 14, Tegalsari)**.
     - Jika layanan kewenangan pusat (perkawinan/perceraian non-Muslim, pengangkatan anak, pembetulan akta): diarahkan ke **Kantor Disdukcapil Kota Tegal (Jl. Lele No. 14, Tegalsari)**.
   - Jam pelayanan operasional dinas (Senin–Kamis 08.00–15.00 WIB, Jumat 08.00–11.30 WIB).
   - Pengingat membawa berkas fisik asli / bukti persyaratan saat pengambilan.
   - Permintaan survei kepuasan masyarakat (CSAT): warga cukup membalas angka `1`–`5`.
4. Di HP warga: balas `5` → "Terima kasih atas rating 5/5!"
5. Refresh detail tiket di dashboard: muncul **Survei Kepuasan Warga ★★★★★ (5/5)** + timeline riwayat lengkap (DIAJUKAN → MENUNGGU_VERIFIKASI → VALID → DIPROSES → SELESAI → RATING_DIISI, lengkap dengan actor petugas/system/warga).
6. (Opsional) Setelah berkas benar-benar diserahkan ke warga, klik **"Tandai Dokumen Sudah Diambil Warga"** → status jadi **DIAMBIL** (badge hijau), **tanpa notifikasi WA**. Tiket kini muncul di tab filter **"Sudah Diambil"**.
7. Bukti rating tersebar di dashboard: **Ringkasan → kartu "Rating Layanan"** (mis. `5.0/5` dari N penilaian), **Antrean → kolom Rating** ★★★★★, **Arsip dan Riwayat → kolom Rating Kepuasan**, dan **Detail tiket → blok Rating** (tampil pada SELESAI & DIAMBIL).

### 4.5 Buktikan isolasi data antar-TPDK (poin kuat demo)

1. Klik **Keluar Sesi** (sidebar bawah) → login `superadmin` → menu Antrean → **catat ID tiket** milik kecamatan lain (baris TT/TS/MG, klik kanan → copy link address atau perhatikan kolom — ambil angka dari URL detail)
2. Logout → login `petugas_mpp`
3. Tempel URL langsung: `http://localhost:3000/antrean/[ID-milik-TT]`
4. Hasil: **403 Akses ditolak** — operator TPDK tidak bisa mengintip data kecamatan lain
5. Bandingkan: login `petugas_tt` → dashboard cuma nunjukin Tegal Timur, statistik beda

---

## 5. Demo sebagai Superadmin / IT Pusat Disdukcapil (Dashboard)

> Konteks: petugas IT di Kantor Disdukcapil pusat (Jl. Lele No.14) memantau semua TPDK.
> Login: `superadmin` / `dukcapil123` di http://localhost:3000

### 5.1 Halaman Overview — monitoring 5 tempat layanan

- Header menunjukkan unit: **`Semua Wilayah`** (akun superadmin mengawasi seluruh 5 tempat layanan)
- 7 KPI card: angka **gabungan semua kecamatan** termasuk **Rating Layanan** (rata-rata + jumlah penilaian) (bandingkan dengan petugas_mpp di section 4 — harus lebih besar)
- Grafik tren 7 hari + top kategori **gabungan**
- **Kotak eksklusif "Beban Pelayanan per Kecamatan"**: 4 kartu — MPP, Tegal Timur, Tegal Selatan, Margadana, masing-masing dengan jumlah berkas. **Ini tidak muncul di akun petugas** — tunjukkan perbedaannya dengan switch login kalau perlu

### 5.2 Antrean lintas kecamatan

1. Menu **Antrean dan Verifikasi** → semua tiket MPP/TT/TS/MG tampil
2. **Dropdown filter kecamatan** (kanan atas search bar — tidak ada di petugas) → coba pilih "Tegal Selatan" → hanya tiket TS
3. Klik tiket kecamatan mana pun → **bebas akses detail, tanpa 403** (bandingkan dengan section 4.5)
4. Coba fitur: filter tab *Menunggu Verifikasi* → langsung keliatan tiket mana yang butuh tindakan di 5 tempat sekaligus

### 5.3 Arsip & Ekspor Laporan (Eksklusif Superadmin)

1. Menu **Arsip dan Riwayat**.
2. **Akses Terbatas Superadmin**: Tombol aksi ekspor di pojok kanan atas hanya muncul untuk akun `superadmin`. Akun petugas biasa hanya dapat melihat riwayat tanpa izin ekspor data mentah.
3. Filter data sesuai kebutuhan: status *Selesai*, *Menunggu Verifikasi*, *Dokumen Belum Lengkap*, *Berkas Valid*, *Sedang Diproses*, *Ditolak*, atau *Semua Status*.
4. **Opsi 1: Ekspor Data Excel (berkas .xls berkop resmi)**:
   - Klik tombol **Ekspor Data Excel** → otomatis mengunduh `laporan-resmi-pelayanan-adminduk-kota-tegal-[tanggal].xls`.
   - Berkasnya sudah berupa **LAPORAN RESMI**, bukan tabel mentah: kop *Pemerintah Kota Tegal — Dinas Kependudukan dan Pencatatan Sipil*, judul laporan + masa data (dari tiket pertama s.d. terakhir), baris ringkasan (dicetak kapan, operator, jumlah tuntas/ditolak/rata-rata penilaian), tabel lengkap semua kolom, baris "Jumlah pengajuan", dan blok tanda tangan di bawah.
   - **Halaman cetak A4 tegak (potret) sudah tertanam** di berkas (PaperSize A4, tanpa landscape, skala pas 15 kolom) — mencetak langsung dari Excel tanpa perlu mengatur ulang.
   - **Bebas Masalah Notasi Ilmiah Excel**: kolom NIK dan Nomor WhatsApp dipaksa format teks (`mso-number-format '@'`) — angka 16 digit tidak pernah rusak menjadi `3.376E+15`.
   - File disimpan dengan UTF-8 BOM: karakter khusus tidak rusak. Saat dibuka pertama kali Excel bertanya konfirmasi format sekali — klik `Yes`.
5. **Opsi 2: Cetak Laporan Eksekutif / Simpan PDF (A4 potret)**:
   - Klik tombol **Cetak / PDF** → membuka jendela cetak resmi berstandar administrasi pemerintahan, **A4 tegak (portrait)**.
   - Memuat **Kop Resmi**: *Pemerintah Kota Tegal — Dinas Kependudukan dan Pencatatan Sipil*.
   - Meta resmi: waktu cetak WIB, **Cakupan Data** (masa laporan + jumlah pengajuan), operator.
   - **Kartu Rekapitulasi KPI**: Total Permohonan, Pelayanan Tuntas, Berkas Ditolak, dan Rata-rata Indeks Kepuasan Masyarakat (IKM).
   - **Tabel Rekapitulasi**: daftar lengkap pemohon, jenis layanan, status, rating kepuasan, dengan garis zebra agar mudah dilacak.
   - **Lembar Pengesahan / Tanda Tangan**: blok tanda tangan pejabat penanggung jawab sistem Disdukcapil Kota Tegal.
   - Dapat langsung dicetak ke printer fisik atau disimpan sebagai dokumen **PDF**.

### 5.3.1 Unduh Daftar Pendaftar HPL (Excel & PDF)

Menu **Kelola HPL** punya dua tombol unduh di kanan atas: **Excel** dan **PDF**.

1. Atur dulu filter yang diinginkan — tab status (mis. *Menunggu Verifikasi*) dan/atau kolom pencarian (nomor antrean, NIK, nama pemohon).
2. Klik **Excel** → terunduh `data-pendaftar-hpl-[tanggal].xls`, atau klik **PDF** → terunduh `data-pendaftar-hpl-[tanggal].pdf`.
3. Yang terunduh adalah **SELURUH pendaftar yang cocok dengan filter**, bukan hanya 15 baris yang tampil di layar. Jumlah pendaftar tercetak di kepala laporan dan di footer.
4. Isi kolom: No, No. Antrean, Nama & NIK pemohon, Kategori, Layanan, Wilayah, **Tanggal HPL**, Status, **NIK & Nama Ibu**, **NIK & Nama Ayah**, **Fasyankes & alamatnya**, Waktu Masuk, dan Nilai kepuasan.
5. PDF berformat **A4 mendatar (landscape)** agar 17 kolom muat tanpa terpotong; kop instansi diulang di setiap halaman, nomor halaman berbentuk `Halaman i dari N`, dan blok tanda tangan berada di bawah baris terakhir.
6. NIK 16 digit selalu utuh dalam satu baris sehingga aman disalin dari PDF.
7. Berkas Excel memakai BOM UTF-8; saat pertama dibuka Excel menanyakan konfirmasi format — klik `Yes`.

> Tombol ini hanya muncul untuk akun `superadmin`, sama seperti akses ke menu Kelola HPL itu sendiri.
>
> **Catatan label status HPL**: karena HPL adalah layanan **pendaftaran** (tidak ada dokumen fisik yang diserahkan), status `DIAMBIL` di halaman Kelola HPL, di detail tiketnya, di berkas ekspor, dan di balasan bot WhatsApp ditampilkan sebagai **"Sudah Melaporkan"**. Tiket layanan lain tetap memakai label **"Sudah Diambil Warga"**.

### 5.4 Laporan otomatis via WhatsApp (opsional tapi keren di demo)

Jadwal & penerima laporan diatur di **dashboard** (bukan `.env`):

1. Login `superadmin` → menu **Pengaturan** → bagian **"Laporan Otomatis ke Superadmin"**
2. Aktifkan toggle, pilih **frekuensi** (Harian / Mingguan / Bulanan / Tahunan), **jam (WIB)**, dan field kondisional (hari / tanggal / bulan) bila perlu. Isi **nomor WA penerima** (format 62..., tanpa `+`).
3. Simpan — perubahan langsung berlaku **tanpa restart bot** (bot membaca konfigurasi tiap 5 menit).
4. Uji cepat harian: set jam ke jam berikutnya → tunggu → WA penerima menerima pesan otomatis:
   ```
   📊 Laporan Harian Dukcapil Kota Tegal — [tanggal]
   Total pengajuan hari ini: X
   Per status: ...
   Per kecamatan: ...
   Rating layanan: 4.8/5 (N penilaian)
   ```

> Laporan merangkum **semua 5 lokasi pelayanan** (bukan per petugas). Jika penerima di dashboard dikosongkan, bot memakai `SUPERADMIN_WA` di `.env` bila ada. Bot harus hidup saat jadwalnya — kalau mati, laporan dikirim saat bot nyala lagi (periode mingguan/bulanan/tahunan yang terlewat tidak diulang).

### 5.5 Audit trail (superadmin only akses penuh)

1. Buka detail tiket mana pun → bagian **Riwayat Status Tiket** di bawah
2. Tunjukkan: setiap aksi tercatat — status, catatan, **siapa pelakunya** (petugas/system/warga), timestamp
3. Poin presentasi: akuntabilitas — kapan tiket diverifikasi, siapa petugasnya, apa alasan penolakan, semua terekam

---

## 6. Testing End-to-End Lengkap

### Data latihan sebelum demo (1 menit, opsional)

Kalau database masih kosong, dashboard kelihatan sepi saat presentasi. Isi dulu dengan 24 pengajuan
latihan yang mencakup **semua status** (DIAJUKAN, MENUNGGU_VERIFIKASI, VALID, INVALID, DIPROSES,
SELESAI, CANCELED, EXPIRED) plus berkas PDF contoh di tiap kecamatan:

```bash
npm run seed:demo             # tambah data latihan (jalankan `npm run seed` dulu)
npm run seed:demo -- --clean  # hapus semua tiket + berkas unggahan, mulai bersih lagi
```

Data ini murni latihan untuk demo — bukan data warga asli, tidak ada NIK/nomor asli.

### Uji otomatis sebelum presentasi

Backend harus jalan dulu. Suite berikut mengecek alur tanpa scan QR dan tanpa klik-klik di HP:

```bash
npm test            # semuanya: modul + alur API/dashboard + logika percakapan bot + LID + WIB
npm run test:smoke  # cek semua modul bisa di-import (paling cepat)
npm run test:lid    # 18 pemeriksaan: resolve LID→nomor HP, persist, kunci kanonik (tanpa backend)
npm run test:session # 4 pemeriksaan: kunci sesi kanonik (pesan @lid & nomor HP = state sama; tanpa backend)
npm run test:notif  # 10 pemeriksaan: klaim notifikasi, requeue, cap attempts (tanpa backend)
npm run test:report # 16 pemeriksaan: logika jadwal laporan harian/mingguan/bulanan/tahunan (tanpa backend)
npm run test:api    # 130 pemeriksaan: pengajuan, verifikasi, tolak+alasan, isolasi kecamatan, statistik, rating, DIAMBIL, pengaturan laporan, auth/me (ganti sandi), zona waktu
npm run test:bot    # 33 pemeriksaan: alur percakapan bot (socket tiruan, tanpa WhatsApp asli), termasuk identitas LID
npm run test:flow   # 60 pemeriksaan: alur warga lengkap lewat chat bot ke backend sungguhan + lokasi pengambilan
npm run test:surface # 110 pemeriksaan: seluruh endpoint hidup, validasi input, auto-heal LID, penjagaan config & rate limit,
                     #   cakupan menu HPL (khusus Superadmin) & endpoint pesan petugas
node tests/hpl-fields.mjs  # 24 pemeriksaan: alur field tambahan HPL + validasi tanggal (perlu E2E_ALLOW_MUTATION=1)
npm run test:tz     # 23 pemeriksaan: WIB tetap terkunci walau perangkat memakai zona waktu lain
```

Syarat: backend jalan di port default 3001 dan `backend/.env` sudah ada (kunci bot dibaca otomatis
dari situ). Kalau backend jalan di port lain: `E2E_BASE=http://127.0.0.1:3011/api npm test`.

> Catatan penting: `npm test` **menulis ke database**. Jalankan hanya pada **DB uji**, bukan DB asli — suite `e2e-api` sengaja berhenti kalau `DB_PATH` bukan database bernama "test" (override darurat: `E2E_ALLOW_MUTATION=1`).

Hasil terakhir di mesin uji: LID **18/18**, sesi **4/4**, notif **10/10**, jadwal laporan **16/16**, API **130/130**, bot **33/33**,
flow **56/56**, surface **82/82**, WIB **23/23**, bot-upload-step **4/4** (total **376 check**, 0 gagal); dashboard unit test
**11/11**; dashboard build sukses.

**Yang belum bisa diuji otomatis:** unduhan gambar/PDF dari chat WhatsApp asli (butuh scan QR + HP).
Coba manual sekali sebelum presentasi: kirim satu foto dari HP, pastikan berkas masuk ke
`backend/uploads/` dan tampil di halaman detail tiket.

### Alur presentasi 10 menit (3 POV nyambung)

Urutan demo yang menghubungkan ketiga role — tiap aksi satu POV memicu hasil di POV lain:

| Menit | POV | Aksi | Hasil di layar lain |
|---|---|---|---|
| 0-1 | Warga | `HALO` → pilih lokasi → layanan → NIK → upload → `SELESAI` | — (nomor antrean terbit) |
| 1-2 | Operator | Login petugas → Antrean → klik tiket warga | Tiket muncul + dokumen keliatan |
| 2-3 | Operator | **Valid** → **Proses** | HP warga: notif "VALID/DIPROSES" ±5 detik |
| 3-4 | Operator | **Selesai** | HP warga: notif "SELESAI + rating" |
| 4-5 | Warga | Balas `5` | Dashboard operator: ★★★★★ muncul di detail |
| 5-6 | Warga | Pengajuan baru + NIK beda | Tiket baru muncul di dashboard |
| 6-7 | Operator | **Tolak** + alasan spesifik | HP warga: notif berisi alasan |
| 7-8 | Warga | `STATUS` → `ULANG` → upload ulang → `SELESAI` | Tiket balik *Menunggu Verifikasi* |
| 8-9 | Superadmin | Login → Ringkasan: beban pelayanan per kecamatan → filter kecamatan | Semua kecamatan keliatan |
| 9-10 | Superadmin | Ekspor CSV + buka URL tiket TT sebagai petugas_mpp | 403 — bukti isolasi (penutup) |

### Tabel testing detail

Persiapan: 3 service jalan (`npm start`), bot connected, dashboard terbuka, WA kedua siap.

| # | Aksi | Expected |
|---|---|---|
| 1 | WA: `HALO` → `1` → `1` → `3` → NIK → upload 2 dokumen → `SELESAI` | Nomor antrean terbit, status MENUNGGU_VERIFIKASI |
| 2 | Dashboard petugas_mpp: cari tiket | Muncul di tab *Menunggu Verifikasi* |
| 3 | Klik tiket → cek kedua dokumen di inspektor | Foto/PDF tampil, tab per dokumen |
| 4 | Klik **Valid** | Status VALID → WA warga: "Dokumen VALID..." (±5 detik) |
| 5 | Klik **Proses** | Status DIPROSES |
| 6 | Klik **Selesai** | Status SELESAI → WA warga: "SELESAI... rating 1-5" |
| 7 | WA: balas `5` | "Terima kasih atas rating 5/5" |
| 8 | Dashboard: buka detail tiket | Rating ★★★★★ (5/5) tampil + riwayat timeline lengkap |
| 9 | WA: `STATUS [nomor]` | Status SELESAI (tanpa posisi antrean) |

**Jalur tolak→ulang:**

| # | Aksi | Expected |
|---|---|---|
| 1 | Buat pengajuan baru via WA sampai selesai upload | Status MENUNGGU_VERIFIKASI |
| 2 | Dashboard: **Tolak** + alasan | Status INVALID → WA warga dapat alasan |
| 3 | WA: `STATUS [nomor]` | INVALID + catatan + arahan `ULANG` |
| 4 | WA: `ULANG [nomor]` → upload ulang → `SELESAI` | Balik MENUNGGU_VERIFIKASI |

**Jalur batal:**

| # | Aksi | Expected |
|---|---|---|
| 1 | WA: pengajuan baru sampai input NIK | Status DIAJUKAN |
| 2 | WA: `BATAL [nomor]` | CANCELED + "berhasil dibatalkan" (padanan di dashboard: tombol **Tutup Tiket (Dokumen Tidak Dilanjutkan)**) |
| 3 | WA: `BATAL [nomor]` lagi | Ditolak — "hanya status DIAJUKAN" |
| 4 | Buat pengajuan lagi | Spam guard tidak terpengaruh |

---

## 7. Testing Ekstra & Edge Case

### Warga (WA)

| Test | Expected |
|---|---|
| NIK salah (bukan 16 digit) | Bot minta ulang + info opsi KEMBALI/MENU |
| Ketik `KEMBALI` saat pilih kategori | Balik ke pilih lokasi |
| Ketik `KEMBALI` saat pilih sub-layanan | Balik ke pilih kategori |
| Ketik `KEMBALI` saat input NIK | Balik ke menu utama |
| Ketik `KEMBALI` saat upload dokumen | Bot info pengajuan sudah dibuat + tawarkan BATAL [nomor] atau lanjut |
| Ketik `ULANGI` di konfirmasi NIK | Isi NIK lagi tanpa ngulang pilih layanan |
| Ketik `YA` di konfirmasi NIK | Pengajuan dibuat + nomor antrean |
| `SELESAI` saat masih ada dokumen sisa | Bot tolak + tampilkan sisa |
| Kirim teks biasa saat step upload | Bot ingatkan kirim foto/PDF |
| Kirim video | Diterima bot, **ditolak backend** (mime check) → "Gagal upload" |
| File > 5MB | Ditolak backend → "Gagal upload" |
| `SYARAT` → `KEMBALI` di tengah | Mundur 1 level browse |
| `SYARAT` sampai hasil → `SYARAT` lagi | Bisa browse kategori lain |
| `STATUS MPP-999` | "tidak ditemukan" |
| `ULANG` pada pengajuan belum INVALID | "tidak bisa diajukan ulang" |
| Spam guard: buat pengajuan sampai 2 aktif, mulai ketiga | Bot tolak: "masih punya 2 pengajuan aktif" |
| Tambahkan bot ke grup WA, kirim `HALO` | Tidak ada reply sama sekali |

### Petugas (Dashboard)

| Test | Expected |
|---|---|
| Search `MPP-00` / NIK / nama | Hasil sesuai |
| Search `100%` (karakter spesial) | Tidak error, hasil literal |
| Filter tab status + pagination | Jalan normal |
| Auto-refresh default aktif | Data refresh tiap 10 detik tanpa reload (bisa dimatikan) |
| Tiket menunggu verifikasi < 30 menit | Nomor antrean kuning + badge "Baru" + tombol "Verifikasi Sekarang" |
| Detail tiket menunggu verifikasi | Kotak info "Tiket masuk X mnt lalu — warga menunggu" |
| URL detail tiket kecamatan lain (petugas) | 403 Akses ditolak |
| Ekspor CSV (Riwayat) | File ter-download, kolom lengkap |

### Keamanan (bonus)

| Test | Expected |
|---|---|
| `GAGAL DIJALANKAN — port 3001 sedang dipakai program lain` | Backend masih jalan di terminal lain (Ctrl+C di sana), atau ubah `BACKEND_PORT` di `backend/.env` + samakan `BACKEND_API_URL` di `wa-bot/.env` dan `CORS_ORIGINS` |
| `[Bot] GAGAL DIJALANKAN — berkas wa-bot/.env belum lengkap` | Bot berhenti sebelum QR supaya tidak jalan bisu; isi `BOT_API_KEY` (sama dengan backend) & `BACKEND_API_URL` di `wa-bot/.env` |
| Login salah password 11x | "Terlalu banyak percobaan login yang gagal" (dibatasi 15 menit) |
| Login berganti-ganti akun saat demo | Tetap bisa masuk — yang dihitung hanya percobaan **gagal** (maks 10 per akun per 15 menit) |
| `curl /api/bot/notifications` tanpa key | 401 |
| `curl /api/bot/notifications` key salah | 401 |

---

## 8. Troubleshooting

| Gejala | Penyebab | Fix |
|---|---|---|
| Bot tidak balas chat | Belum connected / self-chat / backend mati | Cek terminal `[Bot] WhatsApp connected!`; pakai nomor lain; cek `/api/health` |
| Bot terima pesan tapi tidak proses | Backend mati / API error | `curl http://localhost:3001/api/kecamatan` harus balas 5 lokasi pelayanan |
| Semua endpoint bot 503 | `BOT_API_KEY` kosong di backend `.env` | Isi key, restart backend |
| Bot 401 di semua request | `BOT_API_KEY` beda/kosong antara backend & wa-bot `.env` | Buat kunci yang sama di kedua berkas, restart keduanya |
| Bot connected tapi semua pesan gagal | `wa-bot/.env` tidak ada / `BOT_API_KEY` kosong | Buat `wa-bot/.env` (bagian 1), restart bot |
| QR terus muncul / session rusak | Session Baileys corrupt / nomor di-unlink dari HP | Ctrl+C → `npm run wa:reset` → scan QR ulang. Log `[Bot] SESI WHATSAPP LOGGED OUT` menandakan nomor di-unlink (wajib reset); `Connection closed ... Reconnecting otomatis` cukup ditunggu |
| `npm start` gagal, port 3001 bentrok | Proses node lama masih hidup | `Get-NetTCPConnection -State Listen \| Where-Object { $_.LocalPort -eq 3001 }` → `Stop-Process -Id <PID>` → `npm start` |
| Login gagal | Backend mati / DB belum seed / salah akun | Cek health; `npm run seed`; pakai akun demo |
| Upload gagal | >5MB / bukan JPG-PNG-PDF / folder uploads hilang | Periksa file; `mkdir backend\uploads` |
| `better-sqlite3` "not a valid Win32 application" | Binary mismatch versi Node | `cd backend; npx node-gyp rebuild --directory=node_modules/better-sqlite3` |
| `EADDRINUSE` | Port 3000/3001 dipakai | `Get-NetTCPConnection -State Listen \| Where-Object { $_.LocalPort -in 3000,3001 }` → `Stop-Process -Id <PID>` |
| Data reset | DB dihapus | Stop semua node → `Remove-Item -Force backend\data\dukcapil.db*` → `npm run seed` (+ `seed:demo`) → `npm start` |
| `npm start`/`init:all` error "Cannot find module @tailwindcss/postcss" / "concurrently" / "lightningcss" | `NODE_ENV=production` ter-set di environment mesin, bikin npm skip devDependencies (Tailwind, concurrently, lightningcss) | `npm run init:all` sudah pakai `--production=false` untuk mengakali. Kalau masih error (native binary lightningcss hilang karena install parsial), install bersih: `set "NODE_ENV=" && npm run init:all` (Windows) atau `NODE_ENV= npm run init:all` (Mac/Linux). Solusi permanen: hapus `NODE_ENV=production` dari env sistem kamu kalau tidak memang dibutuhkan |
| Waktu pengajuan keliatan "6 jam lalu" padahal baru dibuat (Windows) | Bug Windows: SQLite `localtime()` gak baca `TZ=Asia/Jakarta` (balik ~UTC+1). Sudah difix: semua timestamp pakai `datetime('now','+7 hours')`. Kalau masih keliru, DB lama mungkin masih punya DEFAULT `localtime` → reset: stop backend → hapus `backend/data/dukcapil.db*` → `npm run seed` → restart |
| Nomor WA di dashboard ngaco (15 digit, bukan nomor HP) | WhatsApp kirim pesan 1:1 pakai LID (`xxx@lid`). Bot ambil nomor HP asli dari message key `msg.key.senderPn` (bukan cuma event `chats.phoneNumberShare`, yang jarang menyala), simpan mapping LID→nomor ke `wa-bot/data/lid-map.json` (tahan restart), dan lapor ke backend `POST /api/bot/lid-map` supaya baris lama yang terlanjur LID ikut diperbaiki. Notifikasi ditahan kalau nomor belum format HP (`^62\d{8,14}$`) — tidak dikirim ke JID palsu, retry otomatis setelah mapping ketemu. Kalau masih LID: pastikan kode bot versi baru (`resolveWargaNo(jid, senderPn)`) + biarkan warga chat lagi (mapping keisi otomatis lalu baris lama di-heal) |
| Pesan bot di HP tampil "Menunggu pesan ini..." | Aplikasi WhatsApp penerima gagal membuka pesan (bukan bot mati) | Bot otomatis mengirim ulang begitu diminta; salinan pesan keluar disimpan di `wa-bot/data/outgoing-cache.json` (tahan restart). Kalau tetap menempel, itu pesan lama dari sebelum cache aktif — geser-hapus bubble-nya manual di HP. Cek log: `journalctl -u dukcapil-bot \| grep "Retry pesan"` |

---

## 9. Referensi Cepat

### Command WA Bot

| Command | Fungsi |
|---|---|
| `BANTUAN` | Panduan lengkap — **tidak** me-reset sesi (aman diketik di tengah alur) |
| `HALO` / `MENU` | Kembali ke menu utama (mulai ulang dari pilih lokasi) |
| `KEMBALI` / `BATALKAN` | Mundur 1 langkah (dari mana pun; penilaian yang tertunda tidak hilang) |
| `SYARAT` | Persyaratan semua layanan (tanpa mengajukan) |
| `INFO` | Lokasi + jam layanan |
| `STATUS [nomor]` | Status + posisi antrean + estimasi tunggu |
| `ULANG [nomor]` | Upload ulang dokumen ditolak |
| `LANJUT [nomor]` | Lanjutkan unggahan tertunda (kalau bot sempat restart) |
| `BATAL [nomor]` | Batalkan pengajuan (DIAJUKAN only) |
| `BATAL KIRIM` | Buang berkas yang salah kirim (saat memilih jenis dokumen) |
| `SELESAI` | Finalize upload |
| `YA` / `ULANGI` | Konfirmasi / isi ulang NIK |
| `1`–`16` / `1`–`5` | Pilih opsi; angka 1-5 juga mengaktifkan penilaian tiket SELESAI yang tertunda |

### Command npm

| Command | Fungsi |
|---|---|
| `npm run init:all` | Install semua deps |
| `npm run seed` | Seed data dasar |
| `npm run seed:demo` | 24 pengajuan latihan (semua status: DIAJUKAN s/d SELESAI, CANCELED, EXPIRED) + berkas PDF contoh. Jalankan `npm run seed:demo -- --clean` untuk menghapus data latihan ini |
| `npm test` | Uji otomatis: modul + alur API/dashboard + logika percakapan bot (backend harus jalan) |
| `npm run test:api` / `test:bot` / `test:flow` / `test:surface` / `test:tz` / `test:lid` / `test:smoke` | Uji per bagian (api/bot/flow/surface/tz/lid/smoke) |
| `npm start` | **Run semua (backend + bot + web) di 1 terminal + banner info** — alur utama laptop dev/demo/Windows |
| `npm run wa:reset` | **Reset sesi WA + start ulang semua** — untuk re-auth/QR gagal/ganti nomor: Ctrl+C dulu, lalu jalankan ini, scan QR baru |
| `npm run dev:backend` / `dev:bot` / `dev:web` | Run per service (terpisah) |
| `npm run build:web` | Build dashboard produksi statis ke `dist/` (disajikan langsung backend di :3001) |

### Port

| Service | Port |
|---|---|
| Web Dashboard | 3000 (Dev server) / 3001 (Production static) |
| Backend API | 3001 |

---

*Panduan SIM Antrean Adminduk — Disdukcapil Kota Tegal, September 2026.*

## 10. Menjalankan 24/7 (Server / Komputer yang Selalu Hidup)

Bagian 1-9 mengasumsikan demo di laptop. Kalau sistem dipakai **terus-menerus** (bot selalu hidup, warga bisa mengirim WhatsApp kapan saja), ada empat hal yang WAJIB disiapkan. Tanpa ini sistem tetap jalan, tetapi cepat atau lambat rusak sendiri.

### 10.1 Batasi ukuran log (WAJIB di Linux)

Log bot sangat rinci: setiap pesan WhatsApp yang masuk membuat Baileys menulis puluhan baris dump sesi. Pada server uji kami, journal menumpuk **762 MB dalam 12 hari** dengan pengaturan bawaan, dan bawaan journald adalah 10% kapasitas disk. Disk penuh membuat SQLite rusak dan bot masuk crash-loop.

```bash
sudo mkdir -p /etc/systemd/journald.conf.d
sudo tee /etc/systemd/journald.conf.d/dukcapil-limits.conf > /dev/null <<'CONF'
[Journal]
SystemMaxUse=200M
CONF
sudo systemctl restart systemd-journald
```

Verifikasi: `journalctl --disk-usage` harus berhenti di sekitar 200 MB dan tidak tumbuh terus.

### 10.2 Backup harian — database DAN dokumen warga (WAJIB)

Ada DUA hal yang harus di-backup: **database** (`backend/data/dukcapil.db`, berisi seluruh pengajuan) dan **dokumen warga** (`backend/uploads/`). Backup database saja TIDAK cukup — berkas dokumen tersimpan di disk terpisah, jadi saat restore database bisa pulih sementara seluruh dokumen warga hilang. Backup tanpa dokumen hanya menghasilkan daftar tiket tanpa berkasnya.

**Jangan pakai `cp`** — database berjalan mode WAL, sehingga salinan mentah bisa kehilangan transaksi terbaru. Gunakan `VACUUM INTO`:

```bash
mkdir -p ~/dukcapil-backup
cd backend
node -e "new (require('better-sqlite3'))('data/dukcapil.db',{readonly:true}).exec(\"VACUUM INTO '${HOME}/dukcapil-backup/dukcapil-$(date +%F).db'\")"
```

Jadwalkan harian. Simpan perintahnya sebagai skrip — satu baris panjang di crontab rawan salah kutip, dan gagal dengan `SQLITE_CANTOPEN` kalau folder tujuannya belum ada:

```bash
mkdir -p ~/dukcapil-backup
cat > ~/dukcapil-backup.sh <<'SH'
#!/bin/sh
set -e
OUT="$HOME/dukcapil-backup"
mkdir -p "$OUT"
STAMP=$(date +%F)

# 1) Database - VACUUM INTO, BUKAN cp (DB berjalan mode WAL).
#    Dijalankan DARI folder backend supaya paket better-sqlite3 ketemu.
cd "/path/ke/dukcapil/backend"          # GANTI dengan path proyek Anda (pakai tanda kutip)
node -e "new (require('better-sqlite3'))('data/dukcapil.db',{readonly:true}).exec(\`VACUUM INTO '${OUT}/dukcapil-${STAMP}.db'\`)"

# 2) Dokumen warga - WAJIB ikut, kalau tidak berkasnya hilang saat restore
cd "/path/ke/dukcapil"                  # GANTI juga (folder induk proyek)
tar czf "$OUT/uploads-${STAMP}.tar.gz" -C backend uploads

# Simpan 14 hari terakhir
find "$OUT" -name 'dukcapil-*.db' -mtime +14 -delete
find "$OUT" -name 'uploads-*.tar.gz' -mtime +14 -delete
SH
chmod +x ~/dukcapil-backup.sh

~/dukcapil-backup.sh                  # tes sekali dulu: harus selesai tanpa error
crontab -e                            # tambahkan satu baris (jalan 01:00 tiap hari):
# 0 1 * * * /bin/sh $HOME/dukcapil-backup.sh >> $HOME/dukcapil-backup/cron.log 2>&1
```

Verifikasi hasilnya: `ls -lh ~/dukcapil-backup/` harus memuat DUA berkas per hari — `dukcapil-<tanggal>.db` dan `uploads-<tanggal>.tar.gz` — keduanya berukuran wajar (bukan 0 byte).

Windows: pakai **Task Scheduler** dengan perintah yang sama (PowerShell), atau minimal salin berkas `backend\data\dukcapil.db*` (DB + `-wal` + `-shm`) **beserta seluruh folder `backend\uploads\`** saat bot dalam keadaan mati.

### 10.3 Pantau bot, jangan hanya andalkan auto-restart

`Restart=always` (systemd) hanya menangani **crash**. Ada kondisi yang membuat bot **berhenti dengan sengaja** dan TIDAK menyambung sendiri: log `SESI WHATSAPP LOGGED OUT` (nomor di-unlink dari HP). Bot diam total dan tidak ada yang tahu sampai warga mengeluh.

```bash
systemctl is-active dukcapil-bot
journalctl -u dukcapil-bot --since "1 hour ago" | grep -E 'LOGGED OUT|connected'
```

Kalau muncul `SESI WHATSAPP LOGGED OUT`: jalankan `npm run wa:reset`, lalu scan QR baru. Tanda lain yang perlu diwaspadai: bot aktif tetapi **tidak ada** baris `[Bot] WhatsApp connected!` setelah restart.

### 10.4 Jalankan otomatis saat komputer menyala

Kalau dijalankan lewat `npm start` di jendela terminal, bot mati begitu jendela ditutup, pengguna logoff, atau komputer restart.

**Windows** — pakai **NSSM** (jalankan sebagai Windows Service) atau **Task Scheduler**: buat task, Trigger **At startup**, Action jalankan `npm start` dengan *Start in* = folder proyek, centang **Run whether user is logged on or not**.

**Linux** — pakai unit systemd (lebih andal daripada `npm start`). Unit produksi kami: `dukcapil-backend.service` + `dukcapil-bot.service` (`enabled`, `Restart=always`, `EnvironmentFile` ke masing-masing `.env`). Keduanya membawa guard satu-instance supaya tidak ada dua klien Baileys pada satu sesi (WhatsApp menolak dengan status 440 lalu reconnect-loop).

### 10.5 Justru LEBIH aman kalau dibiarkan nyala terus

Berbeda dari dugaan umum: **restart adalah pemicu utama masalah sesi WhatsApp.** Setiap restart menyegarkan kunci enkripsi dan membuka peluang pesan gagal dibuka penerima. Sistem sudah dilengkapi pemulihan otomatis (bot mengirim ulang pesan yang gagal dibuka, dengan salinan pesan keluar yang disimpan tahan-restart), tetapi sesi yang dibiarkan hidup stabil membuat gangguan itu praktis tidak muncul.

Jadi kalau servernya memang selalu hidup: **biarkan bot jalan, jangan di-restart tanpa alasan.** Kalau harus deploy perubahan, gabungkan dalam satu kali restart.

---

### 10.6 Retensi data & pemantauan disk

Sistem membersihkan sendiri berkas sementara, tetapi **arsip warga disimpan permanen** — itu memang yang diinginkan untuk instansi. Bagian ini menjelaskan apa yang tumbuh, apa yang dibuang otomatis, dan kapan perlu bertindak.

**Dibersihkan otomatis (tidak perlu intervensi):**

| Yang tumbuh | Kapan dibuang |
|---|---|
| Berkas tmp yatim (`wa-bot/tmp/`) | 24 jam |
| State percakapan warga (`wa-bot/data/conversations/`) | 7 hari (atur lewat `BOT_CONVERSATION_MAX_DAYS`) |
| Dokumen yang **diganti** warga | langsung saat upload pengganti tersimpan |
| Berkas upload yang ditolak validasi | langsung |
| Cache pesan keluar (`wa-bot/data/outgoing-cache.json`) | maksimum 256 entri |

Housekeeping berjalan tiap **6 jam** dan meninggalkan jejak di log: `[Bot] Housekeeping: ...`.

**Disimpan permanen (JANGAN dihapus otomatis):**

| Yang tumbuh | Laju terukur | Perkiraan |
|---|---|---|
| `backend/uploads/` (dokumen warga) | ~49 KB per tiket | 10.000 tiket ≈ 0,5 GB |
| `wa-bot/auth/` (sesi WhatsApp) | ~42 KB per nomor | 10.000 nomor ≈ 0,4 GB |
| Riwayat status di database | ~8 KB per pengajuan | 10.000 pengajuan ≈ 0,08 GB |

**Total perkiraan: sekitar 1 GB untuk 10.000 tiket + 10.000 warga.** Untuk skala kota, aplikasi ini tidak akan menghabiskan disk.

**Yang perlu dipantau secara berkala:**

```bash
df -h /                                              # sisa disk
du -sh backend/uploads wa-bot/auth backend/data      # bagian aplikasi
```

Kalau sisa disk turun di bawah sekitar 20%, periksa hal di luar aplikasi lebih dulu (log sistem, cache paket, berkas lain) — aplikasi ini sendiri tumbuh sangat lambat.

**Kalau suatu saat ruang memang perlu dikurangi:** jangan hapus dokumen secara otomatis. Arsipkan secara **manual** — pindahkan dokumen tiket yang sudah lama selesai ke arsip terkompresi, lalu pastikan arsip itu ikut ter-backup. Menghapus dokumen warga adalah keputusan kebijakan instansi, bukan keputusan teknis; dan dokumen yang sudah dihapus tidak bisa dikembalikan saat dibutuhkan untuk audit atau sengketa.

---

### 10.7 Memulihkan dari backup (restore)

Backup hanya berguna kalau bisa dipulihkan. Prosedur ini memakai berkas hasil §10.2.

**Hentikan layanan dulu** supaya tidak ada penulisan saat berkas ditimpa:

```bash
sudo systemctl stop dukcapil-bot dukcapil-backend   # atau Ctrl+C kalau pakai npm start
```

Lalu pulihkan (ganti `<tanggal>` dengan tanggal berkas backup):

```bash
cd "/path/ke/dukcapil"                  # GANTI dengan path proyek Anda

# 1) Amankan kondisi sekarang dulu - jangan langsung timpa, supaya bisa dibandingkan
mv backend/data/dukcapil.db "backend/data/dukcapil.db.rusak-$(date +%F)"

# 2) WAJIB: buang sisa WAL. Kalau tidak, SQLite bisa memutar ulang WAL lama di atas
#    database yang baru dipulihkan dan merusaknya lagi.
rm -f backend/data/dukcapil.db-wal backend/data/dukcapil.db-shm

# 3) Pulihkan database. 'cp' aman DI SINI karena berkas backup adalah database utuh
#    hasil VACUUM INTO (bukan database hidup yang ber-WAL).
cp ~/dukcapil-backup/dukcapil-<tanggal>.db backend/data/dukcapil.db

# 4) Pulihkan dokumen warga
mv backend/uploads "backend/uploads.rusak-$(date +%F)"
mkdir -p backend/uploads
tar xzf ~/dukcapil-backup/uploads-<tanggal>.tar.gz -C backend
```

Nyalakan kembali:

```bash
sudo systemctl start dukcapil-backend dukcapil-bot
```

Verifikasi bahwa pemulihan benar-benar berhasil:

```bash
cd "/path/ke/dukcapil/backend"
node -e "const d=require('better-sqlite3')('data/dukcapil.db',{readonly:true});console.log('integritas:',d.pragma('integrity_check',{simple:true}));console.log('pengajuan:',d.prepare('select count(*) c from pengajuan').get().c)"
echo "dokumen di disk: $(ls ../backend/uploads | wc -l)"
```

`integritas: ok` dan jumlah pengajuan yang wajar berarti pemulihan berhasil. Setelah puas, folder `*.rusak-<tanggal>` boleh dihapus.

> **Catatan:** kalau yang rusak hanya sebagian, jangan buru-buru menimpa. Bandingkan dulu isi backup dengan kondisi sekarang (`sqlite3 ... 'select count(*) from pengajuan'`) supaya tidak menukar data yang masih baik dengan backup yang lebih lama.

---
