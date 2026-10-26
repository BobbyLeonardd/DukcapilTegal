# Project Documentation — WA Bot Antrean Adminduk Disdukcapil Kota Tegal

> **Status**: Proyek magang Disdukcapil Kota Tegal (September 2026)
> **Dokumen pasangan**: `CARA_PAKAI.md` — panduan setup dan testing

---

## 1. Apa Proyek Ini

Sistem antrean administrasi kependudukan (adminduk) digital berbasis **WhatsApp Bot + Web Dashboard** untuk Disdukcapil Kota Tegal.

**Satu nomor WA bot** melayani seluruh warga Kota Tegal. Warga mengajukan permohonan layanan kependudukan, mengunggah dokumen, mendapat nomor antrean, dan memantau progresnya — semua via WhatsApp, tanpa perlu datang ke kantor untuk mengambil antrean. **Petugas TPDK** di 4 kecamatan dan **petugas MPP** memverifikasi dan memproses pengajuan lewat web dashboard masing-masing; **Superadmin** mengawasi seluruh 5 lokasi pelayanan, termasuk Kantor Disdukcapil.

```
Warga (WhatsApp) ⇄ WA Bot (Baileys) ⇄ Backend API (Express) ⇄ SQLite DB
                                                      ⇡
                                          Web Dashboard (Vite + React)
                                          — dipakai petugas TPDK
```

| Komponen | Teknologi | Port | Fungsi |
|---|---|---|---|
| WA Bot | Baileys (Node.js) | — | Interface warga via WhatsApp |
| Backend API | Express + better-sqlite3 | 3001 | REST API, business logic, DB, file upload |
| Web Dashboard | React 19 + Vite + Tailwind + Recharts | 3000 (Dev) / 3001 (Static) | Interface petugas (verifikasi, proses, monitoring) |

---

## 2. Tujuan & Manfaat

### Untuk Warga
- **Tidak perlu datang ke TPDK untuk mengambil antrean** — cukup chat bot dari rumah
- Tahu **persyaratan lengkap** setiap layanan sebelum mengajukan (command `SYARAT`)
- Tahu **lokasi dan jam layanan** semua titik pelayanan (command `INFO`)
- Dapat **nomor antrean resmi** (`MPP-001` dst) langsung setelah mengajukan
- Bisa **memantau status** kapan saja: posisi antrean ke berapa, estimasi tunggu berapa menit (`STATUS`)
- Dapat **notifikasi WhatsApp otomatis** saat dokumen diverifikasi, ditolak (beserta alasan), atau selesai
- Bisa **memberi rating** layanan 1–5 setelah selesai

### Untuk Petugas TPDK (per kecamatan)
- Lihat semua pengajuan kecamatan sendiri di satu dashboard — **tidak bisa** mengakses kecamatan lain
- Verifikasi dokumen langsung dari layar: **viewer foto (zoom/rotate) + PDF preview**
- **Tolak berkas dengan alasan tertulis** (tersedia 5 template umum) → alasan otomatis terkirim ke WA warga
- Alur kerja: **Valid → Proses → Selesai** → notifikasi otomatis ke warga (dokumen siap diambil), lalu tindak lanjut **Sudah Diambil Warga** (opsional, arsip)
- Statistik harian, tren 7 hari, distribusi layanan

### Untuk Superadmin (IT pusat, Kantor Disdukcapil)
- Monitoring **semua 5 lokasi pelayanan sekaligus** + beban pelayanan per tempat
- Filter dan bandingkan antar tempat layanan
- **Ekspor laporan (Excel .xls resmi) dan cetak rekapitulasi PDF, semuanya A4 potret** — khusus Superadmin
- **Laporan otomatis via WA** (jadwal & penerima diatur Superadmin di dashboard: harian/mingguan/bulanan/tahunan) — total, per status, per kecamatan, rating rata-rata
- Audit trail semua aksi petugas

### Untuk Instansi
- Kertas kerja verifikasi berkurang, antrean fisik berkurang
- Data pengajuan terstruktur dan terekam (audit log per aksi)
- Ukur kepuasan layanan lewat rating warga
- Baseline realistis kalau nanti mau dikembangkan ke produksi

---

## 3. Konteks: Disdukcapil Kota Tegal

Data faktual (diverifikasi dari sumber publik, September 2026):

| Item | Data |
|---|---|
| Kantor | Jl. Lele No.14, Tegalsari, Tegal Barat, Kota Tegal 52111 |
| Telepon | (0283) 343262 |
| Wilayah | 5 lokasi pelayanan (4 TPDK + Kantor Disdukcapil), 27 kelurahan |
| MPP | Alaya Sewagati — Jl. Kolonel Sugiono No.19, Kemandungan (WA Center 08112970114). Layanan Disdukcapil = terbanyak digunakan (7.078 layanan Semester I 2025) |

**Lokasi pelayanan & kode antrean:**

| Kode | Lokasi / Wilayah | Kelurahan | Catatan Integrasi |
|---|---|---|---|
| MPP | MPP (Mal Pelayanan Publik) | 7 | Terintegrasi di Gedung MPP Alaya Sewagati (Kemandungan) |
| TT | Tegal Timur | 5 | TPDK Kantor Kecamatan Tegal Timur |
| TS | Tegal Selatan | 8 | TPDK Kantor Kecamatan Tegal Selatan |
| MG | Margadana | 7 | TPDK Kantor Kecamatan Margadana |
| DSC | Kantor Disdukcapil | — | Kantor dinas Jl. Lele No. 14, Tegalsari; melayani seluruh kategori |

**Jam layanan (terverifikasi):**
- Disdukcapil: Senin–Kamis 07.30–15.00, Jumat 08.30–15.00 WIB (Ramadan: 08.30–14.30)
- MPP: Senin–Kamis 08.00–16.00, Jumat 08.00–11.00 WIB

**TPDK (Tempat Perekaman Data Kependudukan)** tersedia di 4 kantor kecamatan; MPP Alaya Sewagati dan Kantor Disdukcapil menjadi lokasi pelayanan tambahan — total **5 tempat** dalam sistem ini.

**Batas layanan per lokasi (revisi IT Disdukcapil, 26-10-2026):**
- TPDK kecamatan (TT/TS/MG): hanya KTP-el, Kartu Keluarga, Surat Pindah, KIA, dan IKD.
- MPP dan Kantor Disdukcapil: seluruh 17 kategori, termasuk HPL dan layanan kewenangan pusat.
- Bot hanya menampilkan kategori yang dilayani lokasi terpilih; backend menolak (HTTP 400) pengajuan di luar aturan itu.

---

## 4. Layanan (17 Kategori, 32 Sub-Layanan)

Sesuai Perpres 96/2018 dan Surat Edaran Dirjen Dukcapil No. 470/13287/Dukcapil (2021), semua layanan adminduk **gratis**:

| No | Kategori | Sub-Layanan |
|---|---|---|
| 1 | KTP-el | Baru (Rekam), Cetak Ulang Hilang, Cetak Ulang Rusak, Perubahan Elemen Data |
| 2 | Kartu Keluarga | Baru, Hilang atau Rusak, Perubahan Data |
| 3 | Surat Pindah | Dalam Kota, Keluar Daerah, Datang dari Luar Daerah, Ke Luar Negeri, Datang dari Luar Negeri |
| 4 | KIA | Penerbitan Baru, Hilang atau Rusak |
| 5 | Akta Kelahiran | Pencatatan Kelahiran |
| 6 | Akta Kematian | Pencatatan Kematian |
| 7 | Akta Perkawinan | Pencatatan Perkawinan Non-Muslim |
| 8 | Akta Perceraian | Pencatatan Perceraian Non-Muslim |
| 9 | Pengakuan Anak | Pencatatan Pengakuan Anak |
| 10 | Pengesahan Anak | Pencatatan Pengesahan Anak |
| 11 | Pengangkatan Anak | Pencatatan Pengangkatan Anak |
| 12 | IKD | Aktivasi Identitas Kependudukan Digital |
| 13 | Pembetulan dan Pembatalan Akta | Pembetulan Akta, Pembatalan Akta |
| 14 | Perubahan Nama | Pencatatan Perubahan Nama |
| 15 | Peristiwa Penting Lainnya | Surat Keterangan Lahir Mati, Pembatalan Perkawinan, Pembatalan Perceraian, Perubahan Status Kewarganegaraan |
| 16 | Keterangan Kependudukan | Biodata Penduduk, Surat Keterangan Kependudukan |
| 17 | HPL (Hari Perkiraan Lahir) | Pencatatan HPL — **khusus Superadmin** (menu "Kelola HPL"); syarat: buku nikah + KK, plus data NIK & nama ibu/ayah, nama/alamat fasilitas kesehatan, dan **tanggal HPL**. Sifatnya pendaftaran: tidak ada dokumen fisik yang diserahkan, dan bot mengirim pengingat H-30/H-14/H-7/H-3/H-1/hari H/H+7 |

Setiap sub-layanan punya daftar dokumen wajib (`persyaratan_json`), nomor formulir (F-1.01/F-1.02/F-1.03/F-2.01), dan estimasi waktu proses (10–30 menit) — dipakai untuk hitungan estimasi tunggu antrean.

---

## 5. Fitur Sistem

### 5.1 WA Bot — Warga

**Alur pengajuan** (state machine):

```
Welcome → Pilih Lokasi Pelayanan → Pilih Kategori → Pilih Sub-Layanan
→ Input NIK (16 digit) → Konfirmasi Review (YA/ULANGI) → Upload Dokumen (foto/PDF satu per satu)
→ SELESAI → Nomor Antrean terbit → [petugas memproses]
→ Notifikasi WA → Rating 1-5
```

**Navigasi anti salah klik:**
- `KEMBALI` / `BATALKAN` — mundur 1 langkah dari posisi mana pun (kategori → lokasi, sub → kategori, dsb). Pilihan langkah sebelumnya tetap tersimpan. Di tahap upload, bot mengingatkan bahwa pengajuan sudah dibuat dan menawarkan `BATAL [nomor]` atau lanjut.
- `MENU` / `HALO` — kembali ke welcome dari mana pun
- Step konfirmasi NIK (`YA` lanjut / `ULANGI` isi ulang) — pengajuan tidak langsung dibuat saat NIK diketik; warga melihat review lokasi+layanan+NIK dulu
- Setiap pesan step menampilkan opsi navigasi yang tersedia, termasuk pesan error salah input

**Perintah lengkap:**

| Command | Fungsi |
|---|---|
| `BANTUAN` | Panduan lengkap (tidak me-reset sesi — aman di tengah alur) |
| `HALO` / `MENU` | Menu utama |
| `KEMBALI` / `BATALKAN` | Mundur 1 langkah (dari mana pun) |
| `SYARAT` | **Lihat persyaratan semua layanan tanpa membuat pengajuan** (browse mode) |
| `INFO` | **Lokasi kantor Disdukcapil, MPP, TPDK kecamatan, jam layanan** |
| `STATUS MPP-001` | Cek status + posisi antrean (ke-X dari Y aktif) + estimasi tunggu (± N menit) |
| `ULANG MPP-001` | Upload ulang dokumen setelah ditolak petugas (status harus INVALID) |
| `BATAL MPP-001` | **Batalkan pengajuan sendiri** (hanya status DIAJUKAN, sebelum finalize) |
| `SELESAI` | Finalize upload (semua dokumen wajib harus terpenuhi) |
| `1`–`16` / `1`–`5` | Pilih nomor opsi di setiap langkah |

**Sifat penting:**
- Hanya aktif di **chat pribadi** — diabaikan total di grup
- **Spam guard**: maksimal 2 pengajuan aktif (belum SELESAI/INVALID/CANCELED) per nomor WA
- Upload: JPG/PNG/PDF, maks 5MB per file, bot otomatis mencocokkan file dengan dokumen wajib berikutnya
- NIK divalidasi format 16 digit; salah format tidak membuat pengajuan

### 5.2 Web Dashboard — Petugas & Superadmin

| Halaman | Isi |
|---|---|
| Ringkasan Operasional | 7 KPI card hari ini (termasuk **Rating Layanan** rata-rata + jumlah penilaian), tren 7 hari, top kategori, beban pelayanan per kecamatan (khusus superadmin), tiket terbaru (nomor antrean kuning + badge "Baru" untuk tiket menunggu <30 menit) |
| Antrean dan Verifikasi | Tabel + **kolom Rating warga** + filter status (termasuk **Sudah Diambil**) + pencarian (nomor/NIK/nama) + filter tempat (khusus superadmin) + **auto-refresh 10 detik (default aktif)** |
| Detail Tiket | Progress 4 langkah, data pemohon (NIK 1-klik salin, no WA), **dokumen persyaratan** (tab per dokumen, zoom/rotate/preview PDF), kotak info lama tiket, tombol aksi petugas (termasuk **Tandai Dokumen Sudah Diambil Warga**), hasil survei rating (tampil pada status SELESAI & DIAMBIL), riwayat status tiket |
| Kelola HPL | **Khusus Superadmin.** Daftar tiket layanan HPL (Hari Perkiraan Lahir) dengan kartu ringkasan per status, filter status, dan pencarian. Kolom utama tabel adalah **Hari Perkiraan Lahir** (tanggal + hitungan H-n), dan daftar diurutkan dari tanggal HPL terdekat. Tiket HPL **tidak muncul** di menu Antrean dan Verifikasi — dikelola terpisah di sini. Tersedia **tombol Excel & PDF** untuk mengunduh seluruh pendaftar sesuai filter aktif (17 kolom termasuk NIK/nama orang tua, fasyankes, dan tanggal HPL; PDF A4 mendatar berkop, nomor halaman, dan blok tanda tangan) |
| Arsip dan Riwayat | Arsip semua pengajuan + **kolom Rating Kepuasan** + **Ekspor Data Excel (.xls berkop resmi, A4 potret) & Cetak Laporan PDF Kop Resmi A4 potret (Khusus Superadmin)** |
| Pengaturan | Ubah **kata sandi** akun sendiri (username terkunci, tidak dapat diubah sendiri); **khusus Superadmin**: konfigurasi **Laporan Otomatis** — on/off, frekuensi (Harian/Mingguan/Bulanan/Tahunan), jam (WIB), hari/tanggal/bulan, dan nomor WA penerima |

**Pemandu perhatian operator** (UX):
- Tiket *Menunggu Verifikasi*: baris highlight kuning, nomor antrean kuning, badge **Baru** (<30 menit), tombol **Verifikasi Sekarang** menonjol — operator langsung tahu apa yang harus dicek dulu
- Detail tiket menunggu verifikasi menampilkan kotak info "Tiket masuk X mnt lalu — warga menunggu hasil verifikasi"
- Auto-refresh aktif default — tiket baru dari WA masuk sendiri tanpa reload

**Konsol aksi per status:**

| Status Pengajuan | Aksi Petugas |
|---|---|
| MENUNGGU_VERIFIKASI | **Verifikasi Sah (Valid)** (→ VALID + notif warga) atau **Tolak Berkas + alasan** (→ INVALID + notif warga berisi alasan) |
| VALID | **Mulai Pengerjaan Dokumen (DIPROSES)** (→ DIPROSES) |
| DIPROSES | **Tandai Selesai & Kirim Notif Pengambilan WA** (→ SELESAI + notif warga + minta rating) |
| SELESAI | **Tandai Dokumen Sudah Diambil Warga** (→ DIAMBIL, opsional, **tanpa** notif WA). Untuk layanan pendaftaran (HPL) tombol dan labelnya berbunyi **"Sudah Melaporkan"** |

> `DIAMBIL` = penanda arsip bahwa berkas sudah diserahkan ke warga. Opsional — tiket yang tidak perlu pengambilan fisik boleh berhenti di `SELESAI`. Rating tetap diminta ke warga saat `SELESAI`.

**Kredensial Login Petugas (Default Password: `dukcapil123`):**

| Role | Username | Password | Wilayah Kerja | Kantor Operasional |
|---|---|---|---|---|
| superadmin | `superadmin` | `dukcapil123` | Semua lokasi pelayanan | Kantor Pusat Disdukcapil Kota Tegal |
| petugas | `petugas_mpp` | `dukcapil123` | MPP (Mal Pelayanan Publik) | Gedung MPP Alaya Sewagati (Kemandungan) |
| petugas | `petugas_tt` | `dukcapil123` | Tegal Timur | TPDK Kec. Tegal Timur |
| petugas | `petugas_ts` | `dukcapil123` | Tegal Selatan | TPDK Kec. Tegal Selatan |
| petugas | `petugas_mg` | `dukcapil123` | Margadana | TPDK Kec. Margadana |

> Formulir login dashboard bersih tanpa tombol bantuan demo. Setiap akun dapat memperbarui **kata sandi** mandiri di menu Pengaturan Akun (username tidak dapat diubah sendiri).
> Database bawaan berstatus fresh & bersih (0 tiket warga dummy), siap diuji langsung via interaksi bot WhatsApp.

**Isolasi data:** JWT petugas terikat `kecamatan_id` — semua query otomatis ter-filter. Akses lintas kecamatan → 403.

**Pesan Petugas ke Warga (satu arah, lewat nomor bot):**

Di halaman Detail tiket, petugas dapat mengirim pesan langsung ke warga. Pesan **dikirim dari nomor resmi bot Disdukcapil**, bukan dari nomor pribadi petugas, dan jejaknya tercatat di Timeline pengajuan.

- Tersedia 6 template siap pakai (dokumen buram, dokumen belum lengkap, berkas ditolak, siap diambil, perlu hadir rekam, sedang diproses). Petugas memilih template lalu menyuntingnya — nama warga dan nomor antrean terisi otomatis.
- Panjang pesan 5–500 karakter, dibatasi maksimal 20 pesan per jam per petugas.
- Pesan yang hanya berisi perintah bot tanpa kalimat (mis. `MENU` atau `ULANG MPP-001`) ditolak, supaya warga tidak menerima perintah telanjang tanpa penjelasan.
- **Bersifat satu arah**: balasan warga tidak masuk ke dashboard — bot melayani balasan tersebut sebagai pesan biasa. Karena itu template mengarahkan warga mengetik perintah bot (mis. `ULANG MPP-001`) supaya warga langsung diarahkan ke langkah yang benar.
- Jika nomor WhatsApp pemohon belum terverifikasi sistem (masih tersamar sebagai LID), pengiriman ditolak dengan pesan yang jelas — pesan tidak dibiarkan menggantung tanpa kabar.

### 5.3 Notifikasi WA (dua arah)

Backend menyimpan notifikasi ke tabel `riwayat_status` (`NOTIF_QUEUED`) → bot polling tiap 5 detik → kirim ke WA warga → tandai `NOTIF_SENT`. Pemicu:

| Event | Pesan ke Warga |
|---|---|
| Verifikasi VALID | "Pengajuan [nomor]: Dokumen VALID. Status: VALID. Menunggu petugas memproses pengajuan Anda." |
| Verifikasi INVALID | "Pengajuan [nomor]: Dokumen DITOLAK. Alasan: [alasan petugas]. Ketik ULANG [nomor] untuk mengunggah dokumen pengganti." |
| Selesai | "Pengajuan [nomor]: SELESAI. Dokumen siap diambil di **[lokasi layanan]**. Bawa dokumen asli saat pengambilan." — lokasi mengikuti resolusi dinamis: **Gedung MPP Alaya Sewagati (Jl. Kolonel Sugiono No. 19, Kemandungan)** untuk wilayah MPP (Kec. 1), **Pos Pelayanan Keliling [Nama Lokasi]** untuk Jemput Bola, **Kantor TPDK Kecamatan** untuk TPDK, dan **Kantor Disdukcapil Kota Tegal (Jl. Lele No. 14, Tegalsari)** untuk sub-layanan kewenangan pusat. Pesan juga memuat jam layanan dinas dan memicu survei kepuasan 1–5 secara otomatis. |

**Nomor tujuan (penting):** notifikasi selalu 1-on-1 ke `no_wa` milik pengajuan itu (join per tiket) — tidak ada broadcast ke warga lain. WhatsApp privasi kadang mengirim pesan 1:1 sebagai **LID** (`xxx@lid`); bot mengambil nomor HP asli dari `msg.key.senderPn`, menyimpannya persisten di `wa-bot/data/lid-map.json` (tahan restart), dan melapor ke `POST /api/bot/lid-map` agar baris lama (tabel warga/pengajuan) yang terlanjur tersimpan sebagai LID otomatis diperbaiki — dashboard menampilkan nomor yang benar. Bila nomor belum berformat HP (`^62\d{8,14}$`), pengiriman **ditahan** (baris tetap `NOTIF_QUEUED`, `attempts` tidak naik) dan dicoba lagi setelah mapping diketahui; tidak pernah dikirim ke JID palsu.

Rating yang dikirim balik warga tersimpan di DB dan tampil di dashboard: **kartu "Rating Layanan"** (rata-rata + jumlah penilaian, ter-scope per kecamatan) di Ringkasan, **kolom Rating** di tabel Antrean dan Arsip, serta **blok "Rating Kepuasan Warga"** di Detail tiket (status SELESAI & DIAMBIL).

**Pemulihan pesan gagal buka (auto kirim ulang):** bila aplikasi WhatsApp penerima gagal mendekripsi pesan bot (di HP muncul *"Menunggu pesan ini. Ini mungkin membutuhkan waktu beberapa saat."*), bot **mengirim ulang** pesan tersebut secara otomatis. Salinan 256 pesan keluar terakhir disimpan di disk (`wa-bot/data/outgoing-cache.json`) sehingga pemulihan tetap bekerja setelah bot atau VM di-restart. Tidak ada perubahan skema database — pesan yang sudah menempel sebelum fitur ini aktif tidak dapat diperbaiki, karena WhatsApp tidak menyediakan API untuk menghapus bubble di perangkat penerima.

### 5.4 Laporan Otomatis (terjadwal)

Dikonfigurasi **Superadmin** di dashboard > **Pengaturan**: on/off, frekuensi (**Harian / Mingguan / Bulanan / Tahunan**), jam (WIB), field kondisional (hari / tanggal / bulan), dan **nomor WA penerima**. Disimpan di tabel `pengaturan_laporan` (baris tunggal). Bot membaca konfigurasi **tiap 5 menit** (`GET /bot/report/config`) sehingga perubahan berlaku **tanpa restart**, lalu menandai periode terkirim (`POST /bot/report/sent`, `last_sent_period`) agar tidak dobel.

Isi laporan: total pengajuan hari ini, nomor antrean terbit, per-status, per-tempat (**semua 5 lokasi pelayanan**), dan rata-rata rating. Logika periode/due ada di `wa-bot/src/services/reportSchedule.js` (diuji `npm run test:report`). Bot harus hidup saat jadwalnya; bila mati, laporan dikirim saat nyala lagi (periode mingguan/bulanan/tahunan yang terlewat tidak diulang).

---

## 6. Alur Status Pengajuan

```
DIAJUKAN ──(warga SELESAI upload)──▶ MENUNGGU_VERIFIKASI
                                        │
                    ┌───────────────────┼──────────────────┐
                    ▼                   ▼                  ▼
                  VALID              INVALID          [warga BATAL*]
                    │                   │
                    ▼                   └─(warga ULANG)─▶ DIAJUKAN
                 DIPROSES                                    │
                    │                        (upload ulang + SELESAI)
                    ▼                                         ▼
                 SELESAI ──▶ notif WA + rating          MENUNGGU_VERIFIKASI
                    │
                    └─(petugas tandai, opsional)─▶ DIAMBIL ──▶ (tanpa notif)
```

\* `BATAL` hanya bisa dari status DIAJUKAN → `CANCELED` (tidak dihitung spam guard, tidak masuk posisi antrean).

> Catatan: `DOKUMEN_DIUPLOAD` hanya entri riwayat/audit log saat finalize — bukan status pengajuan.
> `DIAMBIL` opsional (hanya dari `SELESAI`); tiket yang berhenti di `SELESAI` tetap sah.

**Nomor antrean**: `[KODE_KEC]-[URUT]` (contoh `MPP-001`), reset harian per lokasi, 3 digit zero-padded. Lookup internal memakai pengajuan terbaru (nomor bisa berulang antar hari).

---

## 7. Keamanan

| Mekanisme | Detail |
|---|---|
| Auth dashboard | JWT 24 jam, `Authorization: Bearer` |
| Password | bcrypt (10 rounds) |
| Rate limit login | 10 percobaan **gagal** / 15 menit / (IP + akun). Password benar selalu dilayani dan menghapus hitungan gagal. |
| Rate limit rating | 10 request / menit / IP |
| Bot ↔ Backend | Shared secret `BOT_API_KEY` header `x-api-key`, **fail-closed** (key kosong = 503) |
| Role filter | Petugas terkunci ke satu lokasi; superadmin bebas |
| Upload | Whitelist mime (JPG/PNG/PDF), maks 5MB, nama file acak |
| Search SQL | Escape `%_\` + parameterized query |
| Production guard | `JWT_SECRET` default/kosong: di `NODE_ENV=production` backend abort; di non-produksi memakai secret acak per-boot (sesi login hangus saat restart) — set `JWT_SECRET` di `.env` untuk sesi tahan restart |

**Catatan keterbatasan (batas lingkup kerja magang — bukan bagian yang belum jadi):**
- Endpoint rating memverifikasi `no_wa` harus sama dengan pemilik tiket; sudah dibatasi rate limit
- Berkas dokumen disajikan lewat endpoint `/uploads/:filename` yang **wajib token JWT aktif** dan diverifikasi lokasi pemilik berkas + bukan tiket jemput-bola; nama file acak 16 byte. Token untuk `<img>` dikirim via query string (tercatat di history/log akses) — cukup untuk demo internal
- Resolusi nomor warga bergantung pada `senderPn`; pesan LID yang belum punya `senderPn` ditahan (bukan dikirim ke JID palsu) sampai mapping diketahui (lihat §5.3)
- Sesi percakapan bot disimpan sebagai berkas JSON; restart bot tidak memutus pengajuan yang sudah masuk ke database
- NIK divalidasi format (16 digit) saja, tidak dicek ke database kependudukan asli — Dukcapil tidak membuka akses itu untuk aplikasi pihak ketiga
- Nomor antrean berulang antar hari (memang begitu aturan antreannya; pencarian memakai tiket terbaru)

---

## 8. Struktur Folder

```
dukcapil-adminduk/
├── README.md                 # gambaran proyek + panduan cepat
├── CARA_SETUP_LAPTOP_BARU.md  # setup di laptop baru (5 menit)
├── package.json              # Monorepo scripts
├── AGENTS.md / CLAUDE.md      # catatan kerja untuk agent & kontributor
├── docs/
│   ├── PROJECT_DOCUMENTATION.md   # ← dokumen ini
│   └── CARA_PAKAI.md              # setup, demo, testing
├── tests/                    # uji otomatis (npm test)
│   ├── module-smoke.mjs           # cek semua modul bisa di-import
│   ├── lid-map.mjs                # resolve LID→nomor HP, persist, kunci kanonik (18 pemeriksaan)
│   ├── session-key.mjs            # kunci sesi kanonik: @lid & nomor HP berbagi state (4 pemeriksaan)
│   ├── notif-claim.mjs            # siklus klaim notifikasi, requeue, cap attempts (10 pemeriksaan)
│   ├── report-schedule.mjs        # logika jadwal laporan (harian/mingguan/bulanan/tahunan) (16 pemeriksaan)
│   ├── e2e-api.mjs                # alur pengajuan & dashboard lewat API (130 pemeriksaan)
│   ├── e2e-bot.mjs                # alur percakapan bot, pakai socket tiruan, termasuk identitas LID (33 pemeriksaan)
│   ├── bot-upload-step.mjs        # regresi step upload dokumen (4 pemeriksaan)
│   ├── e2e-flow.mjs               # alur warga dari nol lewat bot ke backend sungguhan (60 pemeriksaan)
│   ├── api-surface.mjs            # seluruh endpoint + validasi input, permintaan cacat, auto-heal LID, penjagaan konfigurasi & rate limit login, cakupan menu HPL khusus Superadmin & endpoint pesan petugas (110 pemeriksaan)
│   └── timezone.mjs               # pengunci WIB walau host memakai zona lain (23 pemeriksaan)
├── backend/
│   ├── src/
│   │   ├── index.js               # Express entry + fail-fast config guard
│   │   ├── db/                    # schema.sql, index.js, seed.js, seed-demo.js
│   │   ├── routes/                # auth, pengajuan, bot (x-api-key), lokasi, public
│   │   ├── middleware/            # auth (JWT), botAuth (API key)
│   │   └── services/              # pengajuanService, waNotify, pesanPetugas
│   ├── uploads/                   # dokumen warga (jangan di-commit)
│   └── data/dukcapil.db           # SQLite (jangan di-commit)
├── wa-bot/
│   ├── src/
│   │   ├── index.js               # Baileys init, QR, poller notif, laporan harian
│   │   ├── handlers/              # message (state machine), session
│   │   ├── services/              # api.js (HTTP client ke backend), lid-map.js (resolve LID→nomor HP, persist)
│   │   └── constants/layanan.js   # kategori, lokasi, INFO_TPDK
│   └── auth/                      # session Baileys (jangan di-commit)
└── web-dashboard/
    ├── index.html                 # HTML entry point (Plus Jakarta Sans, JetBrains Mono)
    ├── vite.config.js             # Vite config & API reverse-proxy (:3001)
    └── src/
        ├── pages/                 # LoginPage, DashboardPage, AntreanPage, DetailPage, RiwayatPage, LokasiPage, PengaturanPage
        ├── components/            # layout, sidebar, topbar, confirm-dialog, toast
        └── lib/                   # api, auth-context, utils
```

**Jangan pernah commit**: `.env`, `backend/data/*.db`, `backend/uploads/`, `wa-bot/auth/`.

---

## 9. Referensi

- UU 23/2006 jo UU 24/2013, Perpres 96/2018, Permendagri 108 & 109/2019 — dasar hukum adminduk
- Surat Edaran Dirjen Dukcapil No. 470/13287/Dukcapil (2021) — jenis layanan & persyaratan
- mpp.tegalkota.go.id — layanan & kontak MPP Alaya Sewagati
- Pernyataan Kepala Disdukcapil Kota Tegal (Maret 2026) — jam layanan
- Peresmian MPP Alaya Sewagati (Februari 2024) — jam operasional MPP
