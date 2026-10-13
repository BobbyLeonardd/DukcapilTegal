-- =============================================
-- Dukcapil Kota Tegal — Database Schema
-- =============================================

PRAGMA foreign_keys = ON;

-- --- Kecamatan ---
CREATE TABLE IF NOT EXISTS kecamatan (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nama TEXT NOT NULL,
  kode_kemendagri TEXT NOT NULL UNIQUE,
  kode_antrean TEXT NOT NULL UNIQUE,
  alamat_kantor TEXT,
  telepon TEXT,
  created_at TEXT DEFAULT (datetime('now', '+7 hours'))
);

-- --- Kelurahan ---
CREATE TABLE IF NOT EXISTS kelurahan (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kecamatan_id INTEGER NOT NULL,
  nama TEXT NOT NULL,
  kode_pos TEXT,
  created_at TEXT DEFAULT (datetime('now', '+7 hours')),
  FOREIGN KEY (kecamatan_id) REFERENCES kecamatan(id)
);

-- --- Petugas (superadmin + petugas per kecamatan) ---
CREATE TABLE IF NOT EXISTS petugas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kecamatan_id INTEGER,
  username TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  nama TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'petugas',
  -- When the password last changed (WIB). Tokens issued before this moment are rejected
  -- (see middleware/auth.js) — changing a password invalidates older sessions.
  password_changed_at TEXT,
  created_at TEXT DEFAULT (datetime('now', '+7 hours')),
  FOREIGN KEY (kecamatan_id) REFERENCES kecamatan(id)
);

-- --- Warga ---
CREATE TABLE IF NOT EXISTS warga (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nik TEXT,
  nama TEXT,
  no_wa TEXT,
  kecamatan_id INTEGER,
  created_at TEXT DEFAULT (datetime('now', '+7 hours')),
  FOREIGN KEY (kecamatan_id) REFERENCES kecamatan(id)
);

-- --- Kategori Layanan ---
CREATE TABLE IF NOT EXISTS kategori_layanan (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nama TEXT NOT NULL,
  deskripsi TEXT,
  icon TEXT,
  urutan INTEGER DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now', '+7 hours'))
);

-- --- Sub Layanan ---
CREATE TABLE IF NOT EXISTS sub_layanan (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  kategori_id INTEGER NOT NULL,
  nama TEXT NOT NULL,
  persyaratan_json TEXT NOT NULL,
  formulir TEXT,
  estimasi_menit INTEGER DEFAULT 15,
  -- 'kecamatan' = bisa dilayani di TPDK kecamatan,
  -- 'kantor_pusat' = hanya di kantor Disdukcapil (mis. perkawinan/perceraian non-Muslim,
  -- layanan berbasis penetapan pengadilan). Dipakai bot untuk mengarahkan warga ke loket yang benar.
  lokasi TEXT NOT NULL DEFAULT 'kecamatan',
  -- Catatan kehadiran warga: layanan tertentu (mis. KTP-el baru/cetak ulang) mengharuskan warga
  -- datang ke TPDK untuk foto/biometrik; layanan lain cukup ambil berkas. Bot menampilkan ini.
  catatan_hadir TEXT,
  -- Field isian tambahan layanan (JSON array of {key,label,tipe,wajib}). Dipakai layanan yang
  -- butuh data terstruktur di luar NIK/nama pemohon, mis. HPL: NIK & nama ibu dan ayah,
  -- serta nama dan alamat fasilitas kesehatan. NULL untuk layanan biasa.
  field_tambahan_json TEXT,
  -- 1 = tiket layanan ini HANYA dikelola Superadmin. Petugas kecamatan tidak melihatnya di
  -- antrean dan tidak dapat memverifikasi/memprosesnya.
  khusus_superadmin INTEGER NOT NULL DEFAULT 0,
  created_at TEXT DEFAULT (datetime('now', '+7 hours')),
  FOREIGN KEY (kategori_id) REFERENCES kategori_layanan(id)
);

-- --- Pengajuan (antrean) ---
CREATE TABLE IF NOT EXISTS pengajuan (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  warga_id INTEGER,
  kategori_id INTEGER NOT NULL,
  sub_layanan_id INTEGER NOT NULL,
  nik_input TEXT NOT NULL,
  nama_input TEXT,
  no_wa TEXT NOT NULL,
  kecamatan_id INTEGER NOT NULL,
  nomor_antrean TEXT NOT NULL,
  tanggal_antrean TEXT NOT NULL DEFAULT (date('now', '+7 hours')),
  -- Status: DIAJUKAN, MENUNGGU_VERIFIKASI, VALID, INVALID, DIPROSES, SELESAI, DIAMBIL, CANCELED, EXPIRED
  -- (EXPIRED = tiket DIAJUKAN yang telantar dan ditutup otomatis, tidak dihitung antrean aktif)
  -- (DIAMBIL = opsional setelah SELESAI; warga sudah mengambil dokumen. Tidak ada notifikasi WA)
  status TEXT NOT NULL DEFAULT 'DIAJUKAN',
  catatan_petugas TEXT,
  petugas_id INTEGER,
  estimasi_selesai TEXT,
  rating INTEGER,
  rating_komentar TEXT,
  -- When the rating was given (WIB) — used by the daily report so a later status change
  -- (DIAMBIL) cannot shift the rating to another day. Backfilled from updated_at for legacy rows.
  rated_at TEXT,
  lokasi_id INTEGER,
  -- Jawaban field tambahan layanan (JSON object {key: value}). NULL untuk layanan biasa.
  data_tambahan TEXT,
  created_at TEXT DEFAULT (datetime('now', '+7 hours')),
  updated_at TEXT DEFAULT (datetime('now', '+7 hours')),
  finalized_at TEXT,
  FOREIGN KEY (warga_id) REFERENCES warga(id),
  FOREIGN KEY (kategori_id) REFERENCES kategori_layanan(id),
  FOREIGN KEY (sub_layanan_id) REFERENCES sub_layanan(id),
  FOREIGN KEY (kecamatan_id) REFERENCES kecamatan(id),
  FOREIGN KEY (lokasi_id) REFERENCES lokasi_layanan(id),
  FOREIGN KEY (petugas_id) REFERENCES petugas(id)
);

-- --- Dokumen Upload ---
CREATE TABLE IF NOT EXISTS dokumen_upload (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  pengajuan_id INTEGER NOT NULL,
  jenis_dokumen TEXT NOT NULL,
  file_path TEXT NOT NULL,
  file_size INTEGER,
  mime_type TEXT,
  -- Terisi saat berkas ini digantikan upload yang lebih baru untuk jenis_dokumen yang sama.
  -- Baris lama tetap disimpan untuk jejak audit, tapi tidak dipakai sebagai berkas aktif.
  superseded_at TEXT,
  uploaded_at TEXT DEFAULT (datetime('now', '+7 hours')),
  FOREIGN KEY (pengajuan_id) REFERENCES pengajuan(id) ON DELETE CASCADE
);

-- --- Riwayat Status (audit log + antrean notifikasi) ---
CREATE TABLE IF NOT EXISTS riwayat_status (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  pengajuan_id INTEGER NOT NULL,
  status TEXT NOT NULL,
  catatan TEXT,
  actor_type TEXT NOT NULL,
  actor_id INTEGER,
  -- Metadata terstruktur (JSON) untuk baris notifikasi, mis. {"prompt_rating":true}.
  -- Dipakai supaya bot tidak menebak jenis notifikasi dari teks pesan.
  meta TEXT,
  attempts INTEGER NOT NULL DEFAULT 0,
  last_error TEXT,
  -- Terisi saat baris notifikasi diklaim bot (status NOTIF_SENDING). Dipakai untuk mengembalikan
  -- baris ke antrean bila bot mati setelah klaim tetapi sebelum melapor (lihat waNotify.js).
  claimed_at TEXT,
  created_at TEXT DEFAULT (datetime('now', '+7 hours')),
  FOREIGN KEY (pengajuan_id) REFERENCES pengajuan(id) ON DELETE CASCADE
);

-- --- Indexes ---
CREATE INDEX IF NOT EXISTS idx_pengajuan_kecamatan ON pengajuan(kecamatan_id);
CREATE INDEX IF NOT EXISTS idx_pengajuan_status ON pengajuan(status);
CREATE INDEX IF NOT EXISTS idx_pengajuan_nomor ON pengajuan(nomor_antrean);
CREATE UNIQUE INDEX IF NOT EXISTS idx_pengajuan_nomor_harian
  ON pengajuan(kecamatan_id, tanggal_antrean, nomor_antrean);
CREATE INDEX IF NOT EXISTS idx_dokumen_pengajuan ON dokumen_upload(pengajuan_id);
CREATE INDEX IF NOT EXISTS idx_riwayat_pengajuan ON riwayat_status(pengajuan_id);
CREATE INDEX IF NOT EXISTS idx_warga_nik ON warga(nik);
CREATE INDEX IF NOT EXISTS idx_warga_wa ON warga(no_wa);

-- Satu nama kelurahan hanya boleh muncul sekali per kecamatan. Tanpa batasan ini,
-- `INSERT OR IGNORE` saat seeding tidak pernah meng-ignore apa pun dan daftar kelurahan
-- berlipat ganda setiap kali `npm run seed` dijalankan ulang.
CREATE UNIQUE INDEX IF NOT EXISTS idx_kelurahan_unik ON kelurahan(kecamatan_id, nama);

-- --- Lokasi Layanan (Titik Jemput Bola / Perekaman Keliling / Pos Tambahan) ---
CREATE TABLE IF NOT EXISTS lokasi_layanan (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  nama TEXT NOT NULL,
  tipe TEXT NOT NULL DEFAULT 'jemput_bola',
  kecamatan_id INTEGER,
  alamat TEXT NOT NULL,
  tanggal_mulai TEXT,
  tanggal_selesai TEXT,
  jam_layanan TEXT,
  keterangan TEXT,
  is_aktif INTEGER NOT NULL DEFAULT 1,
  created_at TEXT DEFAULT (datetime('now', '+7 hours')),
  updated_at TEXT DEFAULT (datetime('now', '+7 hours')),
  FOREIGN KEY (kecamatan_id) REFERENCES kecamatan(id)
);
CREATE INDEX IF NOT EXISTS idx_lokasi_aktif ON lokasi_layanan(is_aktif);
CREATE INDEX IF NOT EXISTS idx_lokasi_kecamatan ON lokasi_layanan(kecamatan_id);

-- --- Pengaturan Laporan Otomatis (baris tunggal, id=1) ---
-- Dikonfigurasi Superadmin lewat dashboard. Bot membaca ini tiap tick (tanpa restart).
-- frequency: daily | weekly | monthly | yearly. weekday 0=Minggu..6=Sabtu (Mingguan);
-- day_of_month 1-31 (Bulanan/Tahunan); month 1-12 (Tahunan). last_sent_period = penanda
-- periode terakhir yang sudah dikirim supaya tidak dobel (mis. 2026-10-01 / 2026-W40 / 2026-10 / 2026).
CREATE TABLE IF NOT EXISTS pengaturan_laporan (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  enabled INTEGER NOT NULL DEFAULT 0,
  frequency TEXT NOT NULL DEFAULT 'daily',
  hour INTEGER NOT NULL DEFAULT 17,
  weekday INTEGER,
  day_of_month INTEGER,
  month INTEGER,
  recipient TEXT,
  last_sent_period TEXT,
  updated_at TEXT DEFAULT (datetime('now', '+7 hours'))
);
