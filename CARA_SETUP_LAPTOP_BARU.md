# Cara Menjalankan di Laptop Baru (Setup Cepat ±5 Menit)

Panduan singkat untuk menjalankan proyek ini di laptop/komputer **lain** — cukup dari source code (zip). Untuk penjelasan lengkap lihat `docs/CARA_PAKAI.md`.

> Zip source **tidak** memuat `node_modules`, `.env`, database, sesi WhatsApp, dan folder upload. Semuanya dibuat/di-install ulang lewat langkah di bawah. Jadi kalau ada yang "hilang", memang belum dibuat — bukan bug.

---

## 1. Prasyarat

- **Node.js 18 atau lebih baru** (cek: `node -v`). Disarankan Node 20 LTS.
- **npm** (ikut Node).
- Koneksi internet (untuk `npm install`).
- **WhatsApp di HP** (untuk scan QR bot).
- Windows/macOS/Linux sama saja. Di Windows, jalankan terminal **PowerShell**.

---

## 2. Ekstrak & Install

```bash
# 1. Ekstrak zip, lalu masuk ke foldernya (nama folder bebas)
cd dukcapil-fixed

# 2. Install SEMUA dependency (root + backend + wa-bot + web-dashboard)
npm run init:all
```

> Kalau `npm run init:all` gagal di `better-sqlite3` (native module), install build tools:
> - Windows: "Desktop development with C++" (Visual Studio Build Tools) + Python 3.
> - Linux: `sudo apt install build-essential python3`.
> Lalu ulangi `npm run init:all`.

---

## 3. Buat berkas `.env` (WAJIB)

Buat 2 berkas berdasarkan root `.env.example` (gabungan semua kunci). **`BOT_API_KEY` harus sama persis** di kedua berkas.

```bash
# backend/.env  (salin kunci relevan dari .env.example lalu isi)
BACKEND_PORT=3001
DB_PATH=./data/dukcapil.db
UPLOAD_DIR=./uploads
MAX_FILE_SIZE=5242880
CORS_ORIGINS=http://localhost:3000
JWT_SECRET=<hasil generate di bawah>
BOT_API_KEY=<hasil generate di bawah>
TZ=Asia/Jakarta

# wa-bot/.env  (salin kunci relevan dari .env.example lalu isi)
BACKEND_API_URL=http://localhost:3001/api
BOT_API_KEY=<SAMA PERSIS dengan backend>
BOT_SESSION_DIR=./auth
TZ=Asia/Jakarta
```

Generate kunci acak:
```bash
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```
Jalankan dua kali (satu untuk `JWT_SECRET`, satu untuk `BOT_API_KEY`). Contoh tersedia di `.env.example`. Windows: buka Notepad, simpan sebagai `.env` (bukan `.env.txt`).

> Laporan otomatis **tidak** diatur dari `.env` — dipilih Superadmin di dashboard > Pengaturan.

---

## 4. Seed data dasar (WAJIB)

```bash
npm run seed
```
Mengisi 5 lokasi pelayanan (4 TPDK + Kantor Disdukcapil), 27 kelurahan, 17 kategori layanan (32 sub-layanan), dan 5 akun petugas. Tanpa ini, menu bot & login kosong.

> Opsional data latihan: `npm run seed:demo` (bersihkan: `npm run seed:demo -- --clean`).

---

## 5. Jalankan semua service

```bash
npm start
```
Tunggu banner, lalu 3 service jalan bersamaan:
- `[backend]` → http://localhost:3001
- `[bot]` → scan QR WhatsApp
- `[web]` → **http://localhost:3000** (dashboard)

**Scan QR bot (pertama kali):** WhatsApp di HP → **Setelan → Perangkat Tertaut → Tautkan Perangkat** → scan QR di bagian `[bot]`. Sukses jika muncul `[Bot] WhatsApp connected!`. Sesi tersimpan, run berikutnya tidak perlu scan lagi.

---

## 6. Masuk dashboard

Buka **http://localhost:3000**. Akun default (password semua: `dukcapil123`):

| Role | Username | Wilayah |
|---|---|---|
| Superadmin | `superadmin` | Semua kecamatan |
| Petugas | `petugas_mpp` | MPP (Mal Pelayanan Publik) |
| Petugas | `petugas_tt` | Tegal Timur |
| Petugas | `petugas_ts` | Tegal Selatan |
| Petugas | `petugas_mg` | Margadana |

> **Ganti kata sandi** (disarankan sebelum dipakai): menu **Pengaturan Akun**. Username **tidak dapat** diubah sendiri. Butuh notifikasi WhatsApp dari bot? Uji dari nomor WA lain (bot tidak bisa chat dirinya sendiri).

---

## 7. Cek cepat bahwa semuanya hidup

- http://localhost:3001/api/health → `{"status":"ok","service":"dukcapil-backend"}`
- http://localhost:3000 → halaman login dashboard
- Terminal `[bot]` → `[Bot] WhatsApp connected!` + `Notification poller started`

---

## 8. Menguji otomatis (opsional)

```bash
npm run test:smoke   # cepat: cek semua modul bisa di-import
npm run test:session # kunci sesi kanonik (tanpa backend)
npm run test:notif   # siklus klaim notifikasi (tanpa backend)
npm run test:report  # logika jadwal laporan (tanpa backend)
```

> **Penting:** `npm test` (lengkap dengan `e2e-*`) **menulis ke database** dan butuh backend hidup. Jalankan hanya terhadap **DB uji**, bukan DB asli. `e2e-api` sengaja berhenti kalau `DB_PATH` bukan database bernama "test" (paksa dengan `E2E_ALLOW_MUTATION=1`). Lihat `docs/CARA_PAKAI.md` §6.

---

## 9. Troubleshooting

| Gejala | Penyebab & Solusi |
|---|---|
| Port 3001/3000 dipakai proses lain | Tutup instance lama (Ctrl+C). Cek: `Get-NetTCPConnection -LocalPort 3001 -State Listen`. Atau ubah `BACKEND_PORT` di `backend/.env` + samakan `BACKEND_API_URL`/`CORS_ORIGINS`. |
| Bot diam / semua request 401 | `BOT_API_KEY` beda antara `backend/.env` dan `wa-bot/.env`. Samakan, lalu `npm start` ulang. |
| Log `SESI WHATSAPP LOGGED OUT` | Nomor di-unlink dari HP. Jalankan `npm run wa:reset` lalu scan QR baru. |
| `better-sqlite3` gagal install | Install build tools (lihat langkah 2), ulangi `npm run init:all`. |
| Menu bot kosong / login gagal | Belum `npm run seed`. |

---

## 10. Menjalankan 24/7 (kalau dipakai terus, bukan demo)

Bagian 1-9 untuk demo di laptop. Kalau sistem ini dipakai **terus-menerus**, ada empat hal yang wajib disiapkan. Versi lengkap (perintah Linux + Windows) ada di `docs/CARA_PAKAI.md` bagian 10.

1. **Jalankan otomatis saat Windows menyala.** `npm start` di jendela terminal akan mati kalau jendela ditutup atau komputer restart. Pakai **NSSM** atau **Task Scheduler** (Trigger *At startup*, centang *Run whether user is logged on or not*).
2. **Backup harian: database DAN dokumen warga.** Pakai `VACUUM INTO` untuk database — JANGAN `cp`, karena database berjalan mode WAL dan salinan mentah kehilangan transaksi terbaru. **Ikut sertakan folder `backend/uploads/`** (dokumen warga): kalau hanya database yang di-backup, dokumennya hilang saat restore. Jadwalkan keduanya lewat Task Scheduler.
3. **Pantau bot, bukan hanya auto-restart.** Kalau log menampilkan `SESI WHATSAPP LOGGED OUT` (nomor di-unlink dari HP), bot berhenti dan TIDAK menyambung sendiri. Cek berkala, lalu `npm run wa:reset` + scan QR baru.
4. **Batasi ukuran log** (kalau memakai Linux). Log bot sangat rinci; tanpa batas bisa memenuhi disk.

Catatan: justru **lebih aman** kalau dibiarkan nyala terus — restart adalah pemicu utama pesan WhatsApp gagal dibuka. Kalau harus restart, gabungkan dalam satu kali.

---

## Referensi
- `README.md` — gambaran proyek, fitur, endpoint.
- `docs/CARA_PAKAI.md` — panduan lengkap (setup, demo, testing).
- `docs/PROJECT_DOCUMENTATION.md` — dokumentasi teknis & alur status.
