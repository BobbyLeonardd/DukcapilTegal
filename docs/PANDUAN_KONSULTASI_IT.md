# PANDUAN KONSULTASI & PRESENTASI TEKNIS IT
## SIM Antrean Administrasi Kependudukan (Adminduk) — Disdukcapil Kota Tegal

Dokumen ini disusun sebagai pedoman resmi konsultasi teknis, presentasi sistem, dan panduan demonstrasi langsung (*live demo*) di hadapan Tim IT Dinas Kependudukan dan Pencatatan Sipil (Disdukcapil) Kota Tegal.

---

## 1. TERMINOLOGI & BATASAN SISTEM (SCOPE BOUNDARY)

### A. Arti Singkatan
- **SIM (Sistem Informasi Manajemen)**:
  Sistem perangkat lunak terpadu untuk mengelola alur pelayanan, penerbitan nomor antrean, verifikasi berkas digital, penugasan petugas TPDK, serta pelaporan kinerja operasional secara digital.
- **Adminduk (Administrasi Kependudukan)**:
  Rangkaian kegiatan penataan dan penertiban dokumen dan data kependudukan berdasarkan **UU No. 24 Tahun 2013** (perubahan atas UU No. 23 Tahun 2006). Terdiri dari 2 rumpun utama:
  1. **Pendaftaran Penduduk**: KTP-el, Kartu Keluarga (KK), KIA, Surat Pindah (SKPWNI), IKD, dan Biodata Penduduk.
  2. **Pencatatan Sipil**: Akta Kelahiran, Akta Kematian, Akta Perkawinan & Perceraian Non-Muslim, Pengakuan/Pengesahan/Pengangkatan Anak, serta Pembetulan/Pembatalan Akta.

### B. Batasan Sistem Terhadap SIAK Terpusat Kemendagri
- Sistem ini diposisikan murni sebagai **Front-Office Queue Management & Document Pre-Validation System**.
- Sistem ini **bukan** pengganti SIAK Terpusat (Back-Office).
- **Nilai Manfaat**: Menyaring berkas warga di garda depan secara daring sehingga warga yang datang ke kantor TPDK kecamatan sudah membawa dokumen yang terverifikasi lengkap. Petugas loket tinggal mengeksekusi penerbitan fisik di terminal SIAK resmi tanpa risiko berkas ditolak di tempat.

---

## 2. SPESIFIKASI TECH STACK & ARGUMEN PEMILIHAN

| Komponen | Stack / Library | Alasan Pemilihan & Nilai Tambah |
|---|---|---|
| **WhatsApp Bot Engine** | Node.js + `@whiskeysockets/baileys` (Multi-Device) | - Aksesibilitas maksimal: 100% warga memiliki WhatsApp tanpa perlu unduh aplikasi baru.<br>- Nol biaya langganan API berbayar per sesi (sangat efisien biaya operasional).<br>- Mendukung pertukaran dokumen foto (JPG/PNG) dan PDF. |
| **Backend REST API** | Node.js (v18+) + Express.js | - Arsitektur non-blocking I/O event-driven yang responsif menangani traffic percakapan serentak.<br>- Modular, mudah dirawat, dan RESTful standar. |
| **Basis Data (Database)** | SQLite via `better-sqlite3` (Mode WAL + Foreign Keys ON) | - **Zero Resource Overhead**: Hemat memori (<50 MB RAM), tanpa kebutuhan server DB terpisah.<br>- **Performa Tinggi**: Binding C++ langsung di memori lokal, latensi mikrodetik.<br>- **Keandalan Tinggi**: Mode Write-Ahead Logging (WAL) menjamin data aman dari crash/mati listrik (ACID compliant).<br>- Portabel: Seluruh data ada di `data/dukcapil.db`, memudahkan backup harian otomatis. |
| **Web Dashboard** | React 19 + Vite + React Router v7 | - Single Page Application (SPA) modern dan cepat untuk operator loket.<br>- Kecepatan kompilasi dan rendering optimal via Vite. |
| **Antarmuka & Gaya** | Tailwind CSS v4 | - Desain formal kedinasan, bersih, responsif, dan bebas dari animasi berlebihan. |
| **Analitik & Grafik** | Recharts | - Visualisasi data tren antrean 7 hari, distribusi layanan, dan rasio beban per kecamatan. |
| **Autentikasi & Keamanan** | JWT (`jsonwebtoken`) + `bcryptjs` + Timing-Safe Check | - Autentikasi berbasis token tanpa beban session state di DB.<br>- Password dienkripsi hash Bcrypt standar.<br>- Proteksi API Bot dengan `crypto.timingSafeEqual`. |

---

## 3. ARSITEKTUR KEAMANAN & PRIVASI DATA (DATA PROTECTION)

1. **Multi-Tenant District Scoping (Isolasi Antar-Kecamatan & MPP)**:
   - Petugas login sesuai wilayahnya: `petugas_mpp` (MPP Alaya Sewagati), `petugas_tt` (Timur), `petugas_ts` (Selatan), `petugas_mg` (Margadana).
   - Hak akses disaring mutlak di middleware backend berdasarkan klaim `kecamatan_id` di token JWT (`req.user`), bukan dari query string yang bisa dimanipulasi di URL.
   - Petugas suatu kecamatan tidak memiliki akses teknis untuk melihat, membuka, maupun mengunduh berkas warga kecamatan lain.
   - Superadmin (Kantor Pusat) memiliki hak akses agregat untuk mengawasi seluruh kecamatan.
2. **Proteksi Berkas Unggahan (`/uploads/:filename`)**:
   - Berkas tidak disajikan untuk umum (no public listing). Akses unduh berkas wajib menyertakan token JWT aktif.
   - Server memvalidasi bahwa petugas peminta berkas bertugas di kecamatan yang sama dengan pengajuan berkas tersebut.
   - Dilengkapi proteksi *Path Traversal* (`filePath.startsWith(uploadRoot + sep)`).
   - Nama berkas dienkripsi acak 16 byte heksadesimal (`crypto.randomBytes(16)`). Tipe MIME dibatasi ketat (JPG, PNG, PDF maks 5 MB).
   - Berkas pengganti pada perbaikan dokumen ditandai `superseded_at` (audit log versi berkas terjaga).
3. **Pengamanan Akses & Anti-Spam**:
   - Pembatasan brute-force: maksimal 10 kali gagal per kombinasi IP + username dalam 15 menit. Login berhasil langsung mereset counter.
   - Anti-spam antrean: 1 nomor WhatsApp dibatasi maksimal 2 permohonan aktif bersamaan.
   - Tiket yang telantar di status `DIAJUKAN` selama 72 jam otomatis ditutup sistem (`EXPIRED`).
4. **Audit Waktu Standar Indonesia Barat (WIB)**:
   - Menggunakan modifier SQL eksplisit `datetime('now', '+7 hours')` dan `date('now', '+7 hours')` untuk mengatasi kelemahan SQLite C-runtime Windows yang kerap mengabaikan variabel lingkungan `TZ=Asia/Jakarta`.
5. **Identitas Nomor WhatsApp Warga (LID / Privasi)**:
   - WhatsApp privasi kadang mengirim pesan 1:1 sebagai identitas **LID** (`xxx@lid`) alih-alih nomor HP. Sistem mengambil nomor HP asli dari metadata pesan (`senderPn`), menyimpannya persisten (tahan restart bot), dan menyinkronkannya ke database sehingga dashboard menampilkan nomor yang benar — bukan LID.
   - Notifikasi keluar selalu **1-on-1 ke pemilik tiket** (tidak ada broadcast) dan **ditahan** bila nomor belum tervalidasi format nomor HP, sehingga tidak pernah terkirim ke alamat palsu.

---

## 4. SKENARIO LIVE DEMO STEP-BY-STEP

Skenario pembuktian integrasi real-time antara WhatsApp Bot dan Web Dashboard di hadapan Tim IT:

```
[ Warga di HP ]                                           [ Petugas di Laptop ]
      |                                                             |
1. Chat HALO                                                        |
2. Pilih MPP (Mal Pelayanan Publik)                                 |
3. Isi NIK & Nama, ketik YA                                         |
   (Terbit nomor: MPP-001)                                          |
4. Kirim foto dokumen                                               |
5. Ketik SELESAI -------------------------------------------------> | 6. Login petugas_mpp di Dashboard
                                                                    | 7. Tiket MPP-001 muncul otomatis (Kuning)
                                                                    | 8. Klik periksa dokumen (Zoom/Rotate)
                                                                    | 9. Klik Berkas Sah / VALID
10. Menerima notif WA otomatis <----------------------------------+
                                                                    | 11. Klik Proses Berkas
12. Menerima notif estimasi proses <------------------------------+
                                                                    | 13. Klik Selesaikan Layanan
14. Menerima notif siap diambil <---------------------------------+
15. Bot meminta rating 1-5                                          |
16. Balas angka 5 di WA ------------------------------------------> | 17. Rating 5 bintang masuk ke arsip (Ringkasan/Antrean/Detail)
                                                                    | 18. (Opsional) Tandai Dokumen Sudah Diambil -> status DIAMBIL
```

### Demonstrasi Pembuktian Isolasi Data (Poin Plus):
1. Buka tab baru dalam mode *Incognito/Private*.
2. Login sebagai petugas kecamatan lain: `petugas_tt` (Tegal Timur).
3. Tunjukkan bahwa tiket `MPP-001` milik Mal Pelayanan Publik **sama sekali tidak terlihat** oleh Tegal Timur.
4. Buka tab ketiga, login sebagai `superadmin` — tunjukkan bahwa tiket `MPP-001` terlihat di ringkasan pusat.

---

## 5. PANDUAN MENJAWAB PERTANYAAN KRITIS TIM IT (FAQ)

### Q1: "Apakah sistem ini aman dari kebocoran data KTP warga?"
> **Jawaban**:
> *"Sangat aman, Pak/Bu. Pertama, folder uploads tidak dibuka untuk publik. Setiap akses gambar/PDF wajib melalui endpoint terproteksi token JWT dan diperiksa kecamatannya di database. Kedua, nama file asli dienkripsi menjadi 16-byte random hex sehingga tidak bisa ditebak url-nya. Ketiga, jalur komunikasi bot ke backend menggunakan shared secret key yang divalidasi dengan perbandingan timing-safe untuk mencegah kebocoran side-channel attack."*

### Q2: "Kenapa memilih SQLite dibanding PostgreSQL / MySQL?"
> **Jawaban**:
> *"Untuk kebutuhan operasional TPDK Kota Tegal, SQLite dengan driver `better-sqlite3` mode WAL memiliki latensi baca-tulis mikrodetik di memori lokal, tanpa beban koneksi jaringan, dan hanya memakan RAM kurang dari 50 MB. Mode WAL menjamin transaksi ACID aman dari korupsi data jika server mati listrik mendadak. Seluruh skema database sudah dirancang relasional 3NF lengkap dengan foreign keys dan indeks, sehingga apabila ke depan dinas ingin memigrasikan database ke PostgreSQL terpusat di Diskominfo, struktur skema dapat langsung di-porting tanpa mengubah logika bisnis."*

### Q3: "Bagaimana jika bot WhatsApp mati atau sesi terputus?"
> **Jawaban**:
> *"Bot dilengkapi auto-reconnect bawaan Baileys. Log bot membedakan dua kondisi: `Connection closed (status=...). Reconnecting otomatis...` (putus sesaat, bot menyambung sendiri) dan `SESI WHATSAPP LOGGED OUT` (nomor di-unlink dari HP — bot berhenti dan wajib reset). Jika sesi terputus permanen dari HP, kami sudah menyiapkan skrip reset otomatis: `npm run wa:reset`. Sesi percakapan warga tidak hilang karena disimpan persisten di disk dalam format JSON (bukan hanya di RAM). Warga yang sedang di tengah pengajuan cukup mengetik `LANJUT [nomor]` untuk meneruskan unggah dokumen tanpa mengulang dari awal."*

### Q4: "Bagaimana perlakuan untuk layanan yang hanya ada di kantor dinas pusat?"
> **Jawaban**:
> *"Dari 32 sub-layanan, ada 10 layanan yang memerlukan penetapan khusus (seperti perkawinan non-muslim, adopsi anak, perubahan nama) yang kami tandai `lokasi = 'kantor_pusat'`. Sejak revisi 26 Oktober 2026, bot menerapkan matriks lokasi: TPDK kecamatan hanya menampilkan KTP-el, Kartu Keluarga, Surat Pindah, KIA, dan IKD, sedangkan MPP dan Kantor Disdukcapil menampilkan seluruh 17 kategori. Jadi layanan kewenangan pusat tidak lagi muncul sebagai pilihan di TPDK kecamatan; warga mengantre di MPP atau Kantor Disdukcapil (Jl. Lele No. 14, Tegalsari), dan notifikasi pengambilan dokumen otomatis menyebut lokasi yang benar."*

### Q5: "Bagaimana jika ada jadwal perekaman jemput bola (Dukcapil Goes to School / keliling di sekolah-sekolah)?"
> **Jawaban**:
> *"Sistem kami sudah mengakomodasi ini secara dinamis melalui menu khusus 'Titik Layanan & Jemput Bola' di dashboard Superadmin. Superadmin dapat mendaftarkan lokasi baru (misalnya SMAN 1 Tegal, aula sekolah, atau posko keliling), menentukan jadwal pelaksanaan, jam operasional, dan keterangannya. Begitu statusnya diaktifkan di dashboard web, bot WhatsApp secara real-time otomatis menampilkan jadwal jemput bola tersebut saat warga mengetik perintah `INFO`, sehingga masyarakat dan pelajar langsung terinformasi tanpa perlu mengubah kode sumber aplikasi."*

### Q6: "Mengapa lokasi layanan dinamakan MPP (Mal Pelayanan Publik)?"
> **Jawaban**:
> *"Loket pelayanan adminduk dipusatkan dan terintegrasi langsung di Gedung Mal Pelayanan Publik (MPP) Alaya Sewagati (Jl. Kolonel Sugiono No. 19, Kemandungan). Di WhatsApp Bot dan Web Dashboard diberi label 'MPP (Mal Pelayanan Publik)' dengan kode antrean 'MPP' agar warga tidak keliru mendatangi kantor kecamatan fisik. Akun petugas loketnya: `petugas_mpp`."*

### Q7: "Layanan apa saja yang dikelola khusus Superadmin, dan kenapa?"
> **Jawaban**:
> *"Saat ini layanan HPL (Hari Perkiraan Lahir) dikelola khusus Superadmin, karena sifat layanannya lintas wilayah dan datanya menyentuh identitas orang tua (NIK ibu dan ayah) serta fasilitas kesehatan penerbit. Tiket HPL tidak tercampur ke antrean TPDK kecamatan, melainkan punya menu sendiri 'Kelola HPL' di dashboard. Petugas kecamatan tidak dapat melihat maupun membukanya, termasuk lewat alamat langsung — sudah kami uji dan batasi di sisi server, bukan hanya disembunyikan dari tampilan. Bot WhatsApp melayani pengajuan HPL di MPP dan Kantor Disdukcapil (TPDK kecamatan hanya menampilkan lima layanan dasar), lengkap dengan pengisian NIK dan nama kedua orang tua, nama dan alamat fasilitas kesehatan, serta tanggal Hari Perkiraan Lahir. Karena sifatnya pendaftaran, bot juga mengirim pengingat otomatis menjelang tanggal tersebut (H-30, H-14, H-7, H-3, H-1, hari H, dan H+7) — pengingat tetap berjalan walaupun tiketnya sudah ditutup, sebab tiket HPL memang ditutup jauh sebelum perkiraan lahir tiba."*

### Q8: "Kalau petugas ingin mengabari warga, apakah pakai nomor pribadinya?"
> **Jawaban**:
> *"Tidak. Petugas mengirim pesan dari dashboard dan pesan itu keluar dari nomor resmi bot Disdukcapil, sehingga nomor pribadi petugas tidak pernah dipakai untuk urusan dinas. Kami juga menyediakan enam template pesan siap pakai yang tinggal disunting, dan setiap pesan tercatat di riwayat tiket sebagai bukti tindak lanjut. Perlu dicatat sifatnya satu arah: balasan warga tidak masuk ke dashboard, melainkan dilayani bot sebagai pesan biasa — karena itu template kami arahkan agar warga langsung mengetik perintah yang tepat, misalnya ULANG untuk mengunggah ulang berkas."*

### Q9: "Bagaimana memastikan notifikasi WA tidak salah kirim atau bocor ke nomor lain?"
> **Jawaban**:
> *"Notifikasi di-join per tiket, jadi hanya dikirim ke `no_wa` milik pengajuan tersebut — tidak ada broadcast ke nomor lain. Kalau WhatsApp mengirim identitas LID (privasi), bot memetakan ke nomor HP asli dari metadata pesan dan sekaligus memperbaiki data lama yang terlanjur tersimpan sebagai LID. Selama nomor belum tervalidasi berformat nomor HP, pengiriman ditahan — jadi tidak mungkin terkirim ke alamat palsu."*

### Q10: "Apakah laporan ke pimpinan bisa dijadwalkan dan diatur sendiri?"
> **Jawaban**:
> *"Bisa. Superadmin mengatur di dashboard > Pengaturan: mengaktifkan/mematikan laporan, memilih frekuensi **harian, mingguan, bulanan, atau tahunan**, jam kirim (WIB), dan nomor WhatsApp penerima. Perubahan langsung berlaku tanpa restart bot karena bot membaca konfigurasi tiap lima menit. Isinya merangkum seluruh 5 lokasi pelayanan (total masuk, per status, per tempat, rata-rata rating), dan ada penanda periode agar tidak terkirim dua kali."*

---

### Q11: "Kalau pesan bot di HP warga tampil 'Menunggu pesan ini...', apakah botnya mati?"
> **Jawaban**:
> *"Bukan botnya yang mati — itu aplikasi WhatsApp penerima yang gagal membuka pesan. Sistem kami otomatis mengirim ulang pesan tersebut, dan salinan pesan keluar disimpan tahan-restart, sehingga gangguan sesaat tidak membuat pesan hilang permanen. Pesan yang sempat menempel sebelum pemulihan aktif cukup digeser-hapus di HP penerima."*

---

## 6. CHECKLIST PERSIAPAN H-1 JAM SEBELUM KONSULTASI

- [ ] Laptop terisi baterai penuh dan charger siap.
- [ ] Hotspot ponsel aktif dan laptop terhubung internet stabil (koneksi WhatsApp Web Baileys membutuhkan akses internet).
- [ ] Buka terminal di folder proyek, jalankan `npm start`.
- [ ] Pastikan terminal menampilkan: `[Bot] WhatsApp connected!` sebelum kamu masuk ke ruang rapat.
- [ ] Siapkan 2 browser/tab: satu tab untuk `http://localhost:3000` (Dashboard Petugas), satu tab ponsel untuk WhatsApp Warga.
- [ ] Kredensial akun bawaan:
  - Superadmin: `superadmin` / `dukcapil123`
  - Petugas TPDK/MPP: `petugas_mpp`, `petugas_tt`, `petugas_ts`, `petugas_mg` (password semua: `dukcapil123`)
