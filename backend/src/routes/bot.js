import { randomBytes, timingSafeEqual } from 'crypto';
import { mkdirSync, unlinkSync, openSync, readSync, closeSync } from 'fs';
import { extname, basename, resolve, sep } from 'path';
import { Router } from 'express';
import multer from 'multer';
import { getDb } from '../db/index.js';
import { kategoriDiizinkan } from '../constants/lokasiLayanan.js';
import {
  generateAntreanNumber,
  addRiwayat,
  expireStalePengajuan,
  warnStalePengajuan,
  remindHPL,
  OPEN_STATUSES,
} from '../services/pengajuanService.js';
import { getPendingNotifications, markNotificationSent, markNotificationAttempt, claimNotifications } from '../services/waNotify.js';
import { getReportSetting, markReportSent } from '../services/reportSetting.js';

const router = Router();

// Multer config. UPLOAD_DIR dibaca LAZY: dotenv.config() baru jalan setelah import modul ini
// dievaluasi (ESM hoist import), jadi const level-modul akan mengabaikan UPLOAD_DIR di .env.
function uploadDir() {
  const dir = process.env.UPLOAD_DIR || './uploads';
  mkdirSync(dir, { recursive: true });
  return dir;
}

const storage = multer.diskStorage({
  destination: (req, file, cb) => cb(null, uploadDir()),
  filename: (req, file, cb) => {
    const ext = extname(file.originalname || '').toLowerCase();
    cb(null, `${randomBytes(16).toString('hex')}${ext}`);
  },
});

const ALLOWED_UPLOADS = {
  'image/jpeg': ['.jpg', '.jpeg'],
  'image/png': ['.png'],
  'application/pdf': ['.pdf'],
};

// MAX_FILE_SIZE dari .env bisa typo (mis. "5MB") → NaN. multer dengan limits.fileSize NaN
// diam-diam mematikan batas ukuran, jadi angka harus divalidasi eksplisit.
function batasUkuranBerkas() {
  const n = Number(process.env.MAX_FILE_SIZE);
  return Number.isFinite(n) && n > 0 ? n : 5242880;
}

// Multer instance is built LAZILY on first upload: MAX_FILE_SIZE is read from the environment
// at construction time, and module-level code here runs BEFORE dotenv.config() in index.js
// (ESM hoisting), so a module-level const would capture an empty value.
let uploadInstance = null;
function getUpload() {
  if (uploadInstance) return uploadInstance;
  uploadInstance = multer({
    storage,
    limits: { fileSize: batasUkuranBerkas() },
    fileFilter: (req, file, cb) => {
      const ext = extname(file.originalname || '').toLowerCase();
      const allowedExts = ALLOWED_UPLOADS[file.mimetype];
      if (!allowedExts || !allowedExts.includes(ext)) {
        return cb(new Error('Tipe berkas tidak didukung. Gunakan JPG, PNG, atau PDF.'));
      }
      cb(null, true);
    },
  });
  return uploadInstance;
}

// Multer melempar error (tipe berkas ditolak / melebihi batas) — diterjemahkan jadi 400 yang
// jelas supaya bot bisa meneruskan pesannya ke warga, bukan gagal dengan 500 generik.
function uploadSingle(req, res, next) {
  getUpload().single('file')(req, res, (err) => {
    if (!err) return next();
    const limitMb = Math.round(batasUkuranBerkas() / 1024 / 1024);
    const message =
      err.code === 'LIMIT_FILE_SIZE'
        ? `Ukuran berkas melebihi batas ${limitMb} MB`
        : err.message || 'Berkas tidak dapat diproses';
    return res.status(400).json({ error: message });
  });
}

// Hapus berkas yang sudah ditulis ke disk tapi ditolak validasi lanjutan (mis. label dokumen
// tidak sesuai persyaratan) supaya tidak menumpuk sebagai berkas yatim.
function discardUpload(file) {
  if (!file?.path) return;
  try {
    unlinkSync(file.path);
  } catch {
    // berkas mungkin sudah tidak ada — tidak perlu menggagalkan request
  }
}

const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);

// The client-supplied mimetype is only a claim — verify magic bytes so a renamed executable or
// arbitrary binary can't ride along as "image/jpeg". JPEG: FF D8 FF, PNG: 8-byte signature,
// PDF: %PDF at offset 0.
function isiBerkasValid(filePath) {
  let fd;
  try {
    fd = openSync(filePath, 'r');
    const buf = Buffer.alloc(8);
    const n = readSync(fd, buf, 0, 8, 0);
    if (n >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return true;
    if (n >= 8 && buf.subarray(0, 8).equals(PNG_MAGIC)) return true;
    if (n >= 4 && buf.toString('latin1', 0, 4) === '%PDF') return true;
    return false;
  } catch {
    return false;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

// Delete a superseded upload from disk. The path is rebuilt from the stored filename inside
// uploadDir() (basename strips any traversal), ENOENT is ignored.
function hapusBerkasUnggahan(namaFile) {
  const akar = resolve(uploadDir());
  const full = resolve(akar, basename(String(namaFile || '')));
  if (full === akar || !full.startsWith(akar + sep)) return;
  try {
    unlinkSync(full);
  } catch {
    // already gone — never fail the request for a cleanup miss
  }
}

// Cap of ACTIVE (non-superseded) documents per pengajuan. The widest service requires 6
// documents; 12 leaves headroom while bounding per-ticket disk usage.
const MAX_DOKUMEN_AKTIF = 12;

// Field isian tambahan per layanan (sub_layanan.field_tambahan_json). Divalidasi di SERVER, bukan
// hanya di bot: versi bot yang tertinggal harus tetap ditolak, dan data ini langsung tampil di
// dashboard petugas tanpa pemeriksaan lain.
// Tanggal diketik warga sebagai DD-MM-YYYY (format Buku KIA) lalu disimpan ISO YYYY-MM-DD supaya
// bisa dibandingkan di SQL. `new Date('2026-02-31')` di JS diam-diam bergulir ke 3 Maret, jadi
// hasil parse selalu dibandingkan balik ke string aslinya.
const RE_TANGGAL_ISO = /^\d{4}-\d{2}-\d{2}$/;
function tanggalIsoValid(teks) {
  if (!RE_TANGGAL_ISO.test(teks)) return false;
  const d = new Date(`${teks}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === teks;
}

// Batas wajar tanggal HPL relatif hari ini (WIB): kehamilan didaftarkan paling cepat ~10 bulan
// sebelum lahir, dan warga masih boleh mendaftar sampai ~1 bulan setelah perkiraan lahir lewat.
function validasiTanggalHpl(teks) {
  if (!tanggalIsoValid(teks)) return { nilai: null, error: 'harus tanggal yang valid (format YYYY-MM-DD)' };
  const hariIni = new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const selisih = Math.round(
    (Date.parse(`${teks}T00:00:00Z`) - Date.parse(`${hariIni}T00:00:00Z`)) / 86400000
  );
  if (selisih > 300) return { nilai: null, error: 'terlalu jauh ke depan (maksimal 300 hari)' };
  if (selisih < -30) return { nilai: null, error: 'sudah lewat lebih dari 30 hari' };
  return { nilai: teks, error: null };
}

function validasiDataTambahan(fieldTambahanJson, data) {
  let fields = [];
  try {
    const v = JSON.parse(fieldTambahanJson || 'null');
    if (Array.isArray(v)) fields = v.filter((f) => f && typeof f.key === 'string' && typeof f.label === 'string');
  } catch {
    fields = [];
  }
  if (!fields.length) return { fields, nilai: null, error: null };

  const sumber = data && typeof data === 'object' && !Array.isArray(data) ? data : {};
  const nilai = {};
  for (const f of fields) {
    const teks = typeof sumber[f.key] === 'string' ? sumber[f.key].trim().replace(/\s+/g, ' ') : '';
    if (!teks) return { fields, nilai: null, error: `Field "${f.label}" wajib diisi` };
    if (f.tipe === 'nik' && !/^\d{16}$/.test(teks)) {
      return { fields, nilai: null, error: `${f.label} harus 16 digit angka` };
    }
    if (f.tipe === 'nama' && (teks.length < 3 || teks.length > 60 || !/^[A-Za-z.,'\s-]+$/.test(teks))) {
      return { fields, nilai: null, error: `${f.label} harus 3-60 karakter huruf` };
    }
    if (f.tipe === 'teks' && (teks.length < 3 || teks.length > 120)) {
      return { fields, nilai: null, error: `${f.label} harus 3-120 karakter` };
    }
    if (f.tipe === 'tanggal') {
      const cek = validasiTanggalHpl(teks);
      if (cek.error) return { fields, nilai: null, error: `${f.label} ${cek.error}` };
      nilai[f.key] = cek.nilai;
      continue;
    }
    nilai[f.key] = teks;
  }
  return { fields, nilai, error: null };
}

function sameWa(left, right) {
  const a = String(left || '').replace(/\D/g, '');
  const b = String(right || '').replace(/\D/g, '');
  if (!a || !b || a.length !== b.length) return false;
  return timingSafeEqual(Buffer.from(a), Buffer.from(b));
}

function loadOwnedPengajuan(db, nomor, noWa) {
  const lookup = String(noWa || '').replace(/\D/g, '');
  // Nomor antrean berulang tiap hari per kecamatan. Batasi ke tiket MILIK nomor ini supaya
  // tiket hari lain dengan nomor sama tidak membajak (dan pemilik asli tidak terkunci 403).
  const pengajuan = db.prepare(
    'SELECT * FROM pengajuan WHERE nomor_antrean = ? AND no_wa = ? ORDER BY id DESC LIMIT 1'
  ).get(nomor, lookup);
  if (!pengajuan) {
    const ada = db.prepare('SELECT id FROM pengajuan WHERE nomor_antrean = ?').get(nomor);
    return {
      error: {
        status: ada ? 403 : 404,
        body: { error: ada ? 'Nomor WhatsApp tidak sesuai dengan pemohon' : 'Pengajuan tidak ditemukan' },
      },
    };
  }
  if (!sameWa(pengajuan.no_wa, noWa)) {
    return { error: { status: 403, body: { error: 'Nomor WhatsApp tidak sesuai dengan pemohon' } } };
  }
  return { pengajuan };
}

// Create pengajuan from WA bot
router.post('/pengajuan', (req, res) => {
  const { kategori_id, sub_layanan_id, nik_input, nama_input, no_wa, kecamatan_id, lokasi_id, data_tambahan } = req.body;

  if (!kategori_id || !sub_layanan_id || !nik_input || !no_wa || !kecamatan_id) {
    return res.status(400).json({ error: 'Field wajib: kategori_id, sub_layanan_id, nik_input, no_wa, kecamatan_id' });
  }
  if (nik_input.length !== 16 || !/^\d{16}$/.test(nik_input)) {
    return res.status(400).json({ error: 'NIK harus 16 digit angka' });
  }

  // no_wa disimpan ternormalisasi (hanya angka). Tanpa ini, '62812...' dan '62 812...' membuat
  // satu warga punya beberapa baris, dan kepemilikan tiket tidak konsisten.
  const noWaNorm = String(no_wa).replace(/\D/g, '');
  if (!noWaNorm) {
    return res.status(400).json({ error: 'no_wa tidak valid' });
  }

  const db = getDb();
  const kategori = db.prepare('SELECT id FROM kategori_layanan WHERE id = ?').get(kategori_id);
  const sub = db.prepare('SELECT id, kategori_id, field_tambahan_json FROM sub_layanan WHERE id = ?').get(sub_layanan_id);
  const kecamatan = db.prepare('SELECT id, kode_antrean FROM kecamatan WHERE id = ?').get(kecamatan_id);
  if (!kategori || !sub || Number(sub.kategori_id) !== Number(kategori_id) || !kecamatan) {
    return res.status(400).json({ error: 'Layanan atau kecamatan tidak valid' });
  }
  // Batas kategori per lokasi ditegakkan di server, bukan hanya di menu bot: pemanggil API
  // langsung (BOT_API_KEY) tidak boleh membuat tiket layanan yang tidak dilayani lokasi itu.
  if (!kategoriDiizinkan(kecamatan.kode_antrean, kategori_id)) {
    return res.status(400).json({ error: 'Kategori layanan ini tidak dilayani di lokasi pelayanan yang dipilih' });
  }

  const cekData = validasiDataTambahan(sub.field_tambahan_json, data_tambahan);
  if (cekData.error) {
    return res.status(400).json({ error: cekData.error });
  }

  let lokasi = null;
  if (lokasi_id) {
    lokasi = db.prepare('SELECT id, nama, kecamatan_id FROM lokasi_layanan WHERE id = ? AND is_aktif = 1').get(lokasi_id);
    if (!lokasi) {
      return res.status(400).json({ error: 'Lokasi layanan tidak valid atau sudah tidak aktif' });
    }
    if (lokasi.kecamatan_id && Number(lokasi.kecamatan_id) !== Number(kecamatan_id)) {
      return res.status(400).json({ error: 'Lokasi layanan tidak berada di kecamatan yang dipilih' });
    }
  }

  // Batas pengajuan aktif ditegakkan di SERVER, bukan hanya di bot: sesi bot bisa hilang, dan
  // pemegang BOT_API_KEY mana pun harus tetap tunduk pada batas ini (cegah spam tiket).
  const openPlaceholders = OPEN_STATUSES.map(() => '?').join(',');
  const aktif = db.prepare(
    `SELECT COUNT(*) AS n FROM pengajuan WHERE no_wa = ? AND status IN (${openPlaceholders})`
  ).get(noWaNorm, ...OPEN_STATUSES).n;
  if (aktif >= 2) {
    return res.status(409).json({
      error: 'Nomor ini masih memiliki 2 pengajuan aktif. Selesaikan atau batalkan salah satunya sebelum membuat pengajuan baru.',
    });
  }

  // Find or create warga
  let warga = db.prepare('SELECT id FROM warga WHERE no_wa = ?').get(noWaNorm);
  if (!warga) {
    const info = db.prepare(
      'INSERT INTO warga (nik, nama, no_wa, kecamatan_id) VALUES (?, ?, ?, ?)'
    ).run(nik_input, nama_input || null, noWaNorm, kecamatan_id);
    warga = { id: info.lastInsertRowid };
  } else {
    // Preserve first-seen identity: a reused household phone must not overwrite the existing
    // NIK/name. The per-ticket nik_input/nama_input already carry the current applicant.
    db.prepare(
      'UPDATE warga SET nama = COALESCE(nama, ?) WHERE id = ?'
    ).run(nama_input || null, warga.id);
  }

  // Allocation (generate number) + INSERT run as ONE transaction: idx_pengajuan_nomor_harian is
  // UNIQUE, and a plain generate-then-insert would surface a race (or stale MAX seq) as a raw
  // 500. One retry re-runs the whole allocation (fresh MAX read) on SQLITE_CONSTRAINT. The
  // single-process assumption in pengajuanService still holds — the retry is a safety net, not
  // multi-process coordination.
  const alokasikan = db.transaction(() => {
    const nomorBaru = generateAntreanNumber(kecamatan_id, lokasi?.id || null);
    const hasil = db.prepare(
      `INSERT INTO pengajuan (warga_id, kategori_id, sub_layanan_id, nik_input, nama_input, no_wa, kecamatan_id, lokasi_id, nomor_antrean, tanggal_antrean, status, data_tambahan)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, date('now', '+7 hours'), 'DIAJUKAN', ?)`
    ).run(warga.id, kategori_id, sub_layanan_id, nik_input, nama_input || null, noWaNorm, kecamatan_id, lokasi?.id || null, nomorBaru, cekData.nilai ? JSON.stringify(cekData.nilai) : null);
    // Riwayat audit ikut SATU transaksi: kalau INSERT commit tapi riwayat dicatat setelahnya dan
    // proses mati di sela, audit DIAJUKAN hilang (retry bot juga bermasalah).
    const catatanRiwayat = lokasi
      ? `Pengajuan dibuat melalui WhatsApp Bot (Jemput Bola: ${lokasi.nama})`
      : 'Pengajuan dibuat melalui WhatsApp Bot';
    addRiwayat(hasil.lastInsertRowid, 'DIAJUKAN', catatanRiwayat, 'system', null);
    return { nomor: nomorBaru, info: hasil };
  });
  let alokasi;
  try {
    alokasi = alokasikan();
  } catch (err) {
    const bentrok = typeof err?.code === 'string' && err.code.startsWith('SQLITE_CONSTRAINT');
    if (!bentrok) throw err;
    alokasi = alokasikan();
  }
  const { nomor, info } = alokasi;

  res.json({ id: info.lastInsertRowid, nomor_antrean: nomor });
});

// Upload dokumen
router.post('/pengajuan/:id/dokumen', uploadSingle, (req, res) => {
  const { id } = req.params;
  const { jenis_dokumen: jenisDokumen, no_wa: noWa } = req.body;

  if (!req.file) return res.status(400).json({ error: 'Berkas tidak ditemukan' });
  if (!jenisDokumen) {
    discardUpload(req.file);
    return res.status(400).json({ error: 'Jenis dokumen wajib diisi' });
  }
  // Magic-byte check: the multipart mimetype comes from the client and proves nothing.
  if (!isiBerkasValid(req.file.path)) {
    discardUpload(req.file);
    return res.status(400).json({ error: 'Isi berkas tidak sesuai dengan jenisnya. Gunakan berkas JPG, PNG, atau PDF yang asli.' });
  }

  const db = getDb();
  const pengajuan = db.prepare('SELECT * FROM pengajuan WHERE id = ?').get(id);
  if (!pengajuan) {
    discardUpload(req.file);
    return res.status(404).json({ error: 'Pengajuan tidak ditemukan' });
  }
  if (!sameWa(pengajuan.no_wa, noWa)) {
    discardUpload(req.file);
    return res.status(403).json({ error: 'Nomor WhatsApp tidak sesuai dengan pemohon' });
  }
  if (!['DIAJUKAN', 'INVALID'].includes(pengajuan.status)) {
    discardUpload(req.file);
    return res.status(409).json({ error: 'Dokumen hanya bisa diunggah saat pengajuan masih diajukan atau ditolak' });
  }

  // Label dokumen harus salah satu persyaratan layanan ini — mencegah berkas tersimpan dengan
  // label yang tidak pernah diminta (dan dashboard tidak bisa menampilkannya).
  const sub = db.prepare('SELECT persyaratan_json FROM sub_layanan WHERE id = ?').get(pengajuan.sub_layanan_id);
  const persyaratan = JSON.parse(sub?.persyaratan_json || '[]');
  if (!persyaratan.includes(jenisDokumen)) {
    discardUpload(req.file);
    return res.status(400).json({ error: `Dokumen "${jenisDokumen}" bukan bagian dari persyaratan layanan ini` });
  }

  // Per-ticket quota on ACTIVE documents. Replacing an existing label does not add a row, so
  // it never trips the cap — only a brand-new label is checked.
  const aktif = db.prepare(
    'SELECT COUNT(*) AS n FROM dokumen_upload WHERE pengajuan_id = ? AND superseded_at IS NULL'
  ).get(id).n;
  const sejenisAktif = db.prepare(
    'SELECT COUNT(*) AS n FROM dokumen_upload WHERE pengajuan_id = ? AND jenis_dokumen = ? AND superseded_at IS NULL'
  ).get(id, jenisDokumen).n;
  if (!sejenisAktif && aktif >= MAX_DOKUMEN_AKTIF) {
    discardUpload(req.file);
    return res.status(409).json({ error: `Batas ${MAX_DOKUMEN_AKTIF} dokumen aktif per pengajuan tercapai. Ganti salah satu dokumen sejenis.` });
  }

  // Upload baru untuk jenis yang sama menggantikan berkas sebelumnya: baris lama tetap
  // disimpan sebagai jejak audit (superseded_at), tapi berkas lamanya dihapus dari disk supaya
  // dokumen yang diganti tidak menumpuk sebagai sampah.
  const lama = db.prepare(
    'SELECT file_path FROM dokumen_upload WHERE pengajuan_id = ? AND jenis_dokumen = ? AND superseded_at IS NULL'
  ).all(id, jenisDokumen);
  const insert = db.transaction(() => {
    db.prepare(
      `UPDATE dokumen_upload SET superseded_at = datetime('now', '+7 hours')
       WHERE pengajuan_id = ? AND jenis_dokumen = ? AND superseded_at IS NULL`
    ).run(id, jenisDokumen);
    return db.prepare(
      'INSERT INTO dokumen_upload (pengajuan_id, jenis_dokumen, file_path, file_size, mime_type) VALUES (?, ?, ?, ?, ?)'
    ).run(id, jenisDokumen, req.file.filename, req.file.size, req.file.mimetype);
  });
  const info = insert();
  // Only after the transaction commits: a rollback must leave the old file in place.
  for (const baris of lama) hapusBerkasUnggahan(baris.file_path);

  res.json({
    id: info.lastInsertRowid,
    filename: req.file.filename,
    size: req.file.size,
    mimetype: req.file.mimetype,
    jenis_dokumen: jenisDokumen,
  });
});

// Daftar dokumen aktif + daftar persyaratan yang belum lengkap untuk satu pengajuan.
function kelengkapanDokumen(db, pengajuan) {
  const sub = db.prepare('SELECT persyaratan_json FROM sub_layanan WHERE id = ?').get(pengajuan.sub_layanan_id);
  const persyaratan = JSON.parse(sub?.persyaratan_json || '[]');
  const rows = db.prepare(
    `SELECT jenis_dokumen, file_path, mime_type, uploaded_at FROM dokumen_upload
     WHERE pengajuan_id = ? AND superseded_at IS NULL ORDER BY uploaded_at ASC, id ASC`
  ).all(pengajuan.id);
  const terkirim = rows.map((d) => d.jenis_dokumen);
  const kurang = persyaratan.filter((p) => !terkirim.includes(p));
  return { persyaratan, terkirim, kurang, dokumen: rows };
}

// Finalize upload → status MENUNGGU_VERIFIKASI
router.post('/pengajuan/:id/selesai-upload', (req, res) => {
  const db = getDb();
  const pengajuan = db.prepare('SELECT * FROM pengajuan WHERE id = ?').get(req.params.id);
  if (!pengajuan) return res.status(404).json({ error: 'Pengajuan tidak ditemukan' });
  if (!sameWa(pengajuan.no_wa, req.body.no_wa)) {
    return res.status(403).json({ error: 'Nomor WhatsApp tidak sesuai dengan pemohon' });
  }
  if (pengajuan.status !== 'DIAJUKAN') {
    return res.status(409).json({ error: 'Pengajuan tidak dalam status DIAJUKAN' });
  }

  // Kelengkapan dokumen ditegakkan di server, bukan cuma di sisi bot: sesi bot bisa hilang
  // saat restart, dan tanpa cek ini pengajuan bisa masuk verifikasi tanpa dokumen wajib.
  const { kurang, terkirim } = kelengkapanDokumen(db, pengajuan);
  if (kurang.length) {
    return res.status(400).json({
      error: `Masih ada ${kurang.length} dokumen yang belum diterima`,
      dokumen_kurang: kurang,
      dokumen_terkirim: terkirim,
    });
  }

  // Data tambahan juga ditegakkan di server: tiket HPL tanpa NIK ibu/ayah atau fasyankes tidak
  // boleh masuk antrean verifikasi (petugas tidak punya cara meminta ulang data ini).
  const subLayanan = db.prepare('SELECT field_tambahan_json FROM sub_layanan WHERE id = ?').get(pengajuan.sub_layanan_id);
  if (subLayanan?.field_tambahan_json) {
    let isi = null;
    try { isi = pengajuan.data_tambahan ? JSON.parse(pengajuan.data_tambahan) : null; } catch { isi = null; }
    const cekData = validasiDataTambahan(subLayanan.field_tambahan_json, isi);
    if (cekData.error) {
      return res.status(400).json({ error: `Data tambahan belum lengkap: ${cekData.error}` });
    }
  }

  // Status + both audit rows in one transaction: a partial write would leave the ticket
  // finalized without its riwayat (or vice versa) if the process died mid-way.
  db.transaction(() => {
    db.prepare("UPDATE pengajuan SET status = 'MENUNGGU_VERIFIKASI', finalized_at = datetime('now', '+7 hours'), updated_at = datetime('now', '+7 hours') WHERE id = ?")
      .run(req.params.id);
    addRiwayat(req.params.id, 'DOKUMEN_DIUPLOAD', 'Warga menyelesaikan unggah dokumen', 'warga', null);
    addRiwayat(req.params.id, 'MENUNGGU_VERIFIKASI', 'Menunggu verifikasi petugas', 'system', null);
  })();

  res.json({ status: 'MENUNGGU_VERIFIKASI' });
});

// Get pengajuan status by nomor antrean (for bot polling)
router.get('/pengajuan/:nomor/status', (req, res) => {
  const db = getDb();
  const { pengajuan, error } = loadOwnedPengajuan(db, req.params.nomor, req.query.no_wa);
  if (error) return res.status(error.status).json(error.body);

  // Posisi & estimasi hanya dihitung untuk antrean pada HARI yang sama (tanggal_antrean).
  // Tanpa batas ini, tiket telantar dari hari-hari sebelumnya terus membengkakkan estimasi.
  // EXPIRED tidak masuk OPEN_STATUSES, jadi tiket yang ditutup otomatis tidak ikut dihitung.
  const openPlaceholders = OPEN_STATUSES.map(() => '?').join(',');
  const ahead = db.prepare(
    `SELECT COUNT(*) as count FROM pengajuan
     WHERE kecamatan_id = ? AND tanggal_antrean = ? AND id < ? AND lokasi_id IS ? AND status IN (${openPlaceholders})`
  ).get(pengajuan.kecamatan_id, pengajuan.tanggal_antrean, pengajuan.id, pengajuan.lokasi_id, ...OPEN_STATUSES).count;

  const unfinished = db.prepare(
    `SELECT COUNT(*) as count FROM pengajuan
     WHERE kecamatan_id = ? AND tanggal_antrean = ? AND lokasi_id IS ? AND status IN (${openPlaceholders})`
  ).get(pengajuan.kecamatan_id, pengajuan.tanggal_antrean, pengajuan.lokasi_id, ...OPEN_STATUSES).count;

  const estimasiMenit = db.prepare(
    `SELECT SUM(sl.estimasi_menit) as total FROM pengajuan p
     JOIN sub_layanan sl ON p.sub_layanan_id = sl.id
     WHERE p.kecamatan_id = ? AND p.tanggal_antrean = ? AND p.id < ? AND p.lokasi_id IS ? AND p.status IN (${openPlaceholders})`
  ).get(pengajuan.kecamatan_id, pengajuan.tanggal_antrean, pengajuan.id, pengajuan.lokasi_id, ...OPEN_STATUSES).total;

  const detail = db.prepare(
    `SELECT k.nama as kategori_nama, sl.nama as sub_nama, sl.lokasi, sl.khusus_superadmin,
            kec.nama as kecamatan_nama
     FROM sub_layanan sl
     JOIN kategori_layanan k ON sl.kategori_id = k.id
     JOIN kecamatan kec ON kec.id = ?
     WHERE sl.id = ?`
  ).get(pengajuan.kecamatan_id, pengajuan.sub_layanan_id);

  let lokasiInfo = null;
  if (pengajuan.lokasi_id) {
    lokasiInfo = db.prepare('SELECT id, nama, tipe, alamat FROM lokasi_layanan WHERE id = ?').get(pengajuan.lokasi_id);
  }

  res.json({
    id: pengajuan.id,
    nomor_antrean: pengajuan.nomor_antrean,
    status: pengajuan.status,
    catatan_petugas: pengajuan.catatan_petugas,
    nama_input: pengajuan.nama_input,
    tanggal_antrean: pengajuan.tanggal_antrean,
    estimasi_selesai: pengajuan.estimasi_selesai,
    posisi_antrean: ahead + 1,
    total_antrean_aktif: unfinished,
    estimasi_tunggu_menit: estimasiMenit || 0,
    kecamatan_id: pengajuan.kecamatan_id,
    kecamatan_nama: detail?.kecamatan_nama || null,
    lokasi_id: pengajuan.lokasi_id || null,
    lokasi_nama: lokasiInfo?.nama || null,
    lokasi_tipe: lokasiInfo?.tipe || null,
    kategori_id: pengajuan.kategori_id,
    kategori_nama: detail?.kategori_nama || null,
    sub_layanan_id: pengajuan.sub_layanan_id,
    sub_layanan_nama: detail?.sub_nama || null,
    // HPL dan layanan khusus Superadmin lain bersifat PENDAFTARAN: bot memakai flag ini untuk
    // memilih kata "sudah melaporkan" alih-alih "dokumen sudah diserahkan". Field respons saja,
    // tidak menambah kolom/tabel.
    khusus_superadmin: !!detail?.khusus_superadmin,
    lokasi: detail?.lokasi || 'kecamatan',
  });
});

// Reopen INVALID pengajuan for re-upload (warga fixes rejected documents)
router.post('/pengajuan/:nomor/reopen', (req, res) => {
  const db = getDb();
  const { pengajuan, error } = loadOwnedPengajuan(db, req.params.nomor, req.body.no_wa);
  if (error) return res.status(error.status).json(error.body);
  if (pengajuan.status !== 'INVALID') {
    return res.status(400).json({ error: 'Pengajuan tidak dalam status INVALID' });
  }

  // Keep rejected documents visible to petugas; only reset status
  // Catatan penolakan petugas TIDAK dihapus (sebelumnya di-NULL): warga maupun petugas perlu
  // tahu alasan penolakan sebelumnya saat dokumen diperbaiki. Akan tertimpa saat verifikasi berikutnya.
  db.transaction(() => {
    db.prepare("UPDATE pengajuan SET status = 'DIAJUKAN', updated_at = datetime('now', '+7 hours') WHERE id = ?")
      .run(pengajuan.id);
    addRiwayat(
      pengajuan.id,
      'DIAJUKAN',
      `Warga mengajukan ulang dokumen. Alasan penolakan sebelumnya: ${pengajuan.catatan_petugas || '-'}`,
      'warga',
      null
    );
  })();

  // dokumen_kurang dihitung dari dokumen yang benar-benar tersimpan, supaya bot hanya meminta
  // berkas yang belum ada — bukan mengulang minta semua dokumen dari awal.
  const lengkap = kelengkapanDokumen(db, pengajuan);

  res.json({
    id: pengajuan.id,
    nomor_antrean: pengajuan.nomor_antrean,
    status: 'DIAJUKAN',
    catatan_penolakan: pengajuan.catatan_petugas,
    persyaratan: lengkap.persyaratan,
    dokumen_terkirim: lengkap.terkirim,
    dokumen_kurang: lengkap.kurang,
    kecamatan_id: pengajuan.kecamatan_id,
    kategori_id: pengajuan.kategori_id,
    sub_layanan_id: pengajuan.sub_layanan_id,
    ...namaRujukan(db, pengajuan),
  });
});

// Nama kecamatan/kategori/sub-layanan untuk satu pengajuan — dipakai endpoint bot yang
// mengembalikan data pemulihan sesi supaya bot tidak perlu query tambahan.
function namaRujukan(db, pengajuan) {
  const kec = db.prepare('SELECT nama FROM kecamatan WHERE id = ?').get(pengajuan.kecamatan_id);
  const kat = db.prepare('SELECT nama FROM kategori_layanan WHERE id = ?').get(pengajuan.kategori_id);
  const sub = db.prepare('SELECT nama FROM sub_layanan WHERE id = ?').get(pengajuan.sub_layanan_id);
  return {
    kecamatan_nama: kec?.nama || null,
    kategori_nama: kat?.nama || null,
    sub_layanan_nama: sub?.nama || null,
  };
}

// Semua pengajuan milik satu nomor WA (dipakai bot untuk perintah ANTREAN / LANJUT).
router.get('/pengajuan/mine', (req, res) => {
  const { no_wa: noWa, limit } = req.query;
  if (!noWa) return res.status(400).json({ error: 'no_wa wajib diisi' });
  // Stored no_wa is digits-only (create/loadOwnedPengajuan normalize) — normalize the incoming
  // value the same way, or '62 812...' would silently match nothing.
  const noWaNorm = String(noWa).replace(/\D/g, '');

  const db = getDb();
  const batas = Math.min(Number.parseInt(limit, 10) > 0 ? Number.parseInt(limit, 10) : 10, 50);
  const rows = db.prepare(
    `SELECT p.id, p.nomor_antrean, p.status, p.catatan_petugas, p.tanggal_antrean, p.created_at,
            p.estimasi_selesai, p.rating, p.lokasi_id, p.sub_layanan_id, p.nik_input,
            k.nama as kategori_nama, sl.nama as sub_nama, sl.khusus_superadmin,
            kec.nama as kecamatan_nama, lok.nama as lokasi_nama, lok.tipe as lokasi_tipe
     FROM pengajuan p
     JOIN kategori_layanan k ON p.kategori_id = k.id
     JOIN sub_layanan sl ON p.sub_layanan_id = sl.id
     JOIN kecamatan kec ON p.kecamatan_id = kec.id
     LEFT JOIN lokasi_layanan lok ON p.lokasi_id = lok.id
     WHERE p.no_wa = ?
     ORDER BY p.created_at DESC LIMIT ?`
  ).all(noWaNorm, batas);

  res.json({ data: rows, count: rows.length, max: 2 });
});

// Pemulihan sesi bot: satu endpoint berisi semua yang dibutuhkan untuk melanjutkan unggah
// dokumen setelah sesi hilang (bot restart) — dipakai perintah LANJUT <nomor>.
router.get('/pengajuan/:nomor/resume', (req, res) => {
  const db = getDb();
  const { pengajuan, error } = loadOwnedPengajuan(db, req.params.nomor, req.query.no_wa);
  if (error) return res.status(error.status).json(error.body);
  if (!['DIAJUKAN', 'INVALID'].includes(pengajuan.status)) {
    return res.status(409).json({ error: `Pengajuan ${pengajuan.nomor_antrean} berstatus ${pengajuan.status}, tidak perlu dilanjutkan` });
  }

  const lengkap = kelengkapanDokumen(db, pengajuan);
  res.json({
    id: pengajuan.id,
    nomor_antrean: pengajuan.nomor_antrean,
    status: pengajuan.status,
    catatan_petugas: pengajuan.catatan_petugas,
    persyaratan: lengkap.persyaratan,
    dokumen_terkirim: lengkap.terkirim,
    dokumen_kurang: lengkap.kurang,
    kecamatan_id: pengajuan.kecamatan_id,
    kategori_id: pengajuan.kategori_id,
    sub_layanan_id: pengajuan.sub_layanan_id,
    ...namaRujukan(db, pengajuan),
  });
});

// Housekeeping: tutup tiket DIAJUKAN yang telantar supaya tidak mengunci warga dari pengajuan baru.
router.post('/maintenance/expire', (req, res) => {
  const jam = Number.parseInt(req.body?.max_age_hours, 10);
  const batas = Number.isInteger(jam) && jam > 0 ? jam : 72;
  const sebelum = Number.parseInt(req.body?.warn_before_hours, 10);
  // Peringatkan dulu, baru tutup: warga masih sempat melanjutkan sebelum tiketnya hangus.
  const diperingatkan = warnStalePengajuan(batas, Number.isInteger(sebelum) && sebelum > 0 ? sebelum : 12);
  const closed = expireStalePengajuan(batas);
  res.json({
    closed: closed.length,
    nomor: closed.map((r) => r.nomor_antrean),
    warned: diperingatkan.length,
    nomor_diperingatkan: diperingatkan.map((r) => r.nomor_antrean),
  });
});

// Pengingat HPL SENGAJA tidak mengikuti status tiket: layanan HPL adalah pendaftaran, jadi
// tiketnya biasanya sudah DIAMBIL jauh sebelum tanggal perkiraan lahir tiba. Yang membatalkan
// pengingat hanya status yang benar-benar menghentikan layanan (INVALID / CANCELED).
router.post('/maintenance/remind-hpl', (req, res) => {
  const dikirim = remindHPL();
  res.json({ reminded: dikirim.length, detail: dikirim });
});

// Cancel pengajuan by warga (only DIAJUKAN status, before finalize)
router.post('/pengajuan/:nomor/cancel', (req, res) => {
  const db = getDb();
  const { pengajuan, error } = loadOwnedPengajuan(db, req.params.nomor, req.body.no_wa);
  if (error) return res.status(error.status).json(error.body);
  if (pengajuan.status !== 'DIAJUKAN') {
    return res.status(400).json({ error: 'Hanya pengajuan berstatus DIAJUKAN yang bisa dibatalkan' });
  }

  db.transaction(() => {
    db.prepare("UPDATE pengajuan SET status = 'CANCELED', updated_at = datetime('now', '+7 hours') WHERE id = ?")
      .run(pengajuan.id);
    addRiwayat(pengajuan.id, 'CANCELED', 'Warga membatalkan pengajuan', 'warga', null);
  })();

  res.json({ success: true, nomor_antrean: pengajuan.nomor_antrean });
});

// Get pending notifications (for bot to send)
router.get('/notifications', (req, res) => {
  const notifications = getPendingNotifications();
  res.json({ data: notifications });
});

// Klaim notifikasi sebelum dikirim (tandai NOTIF_SENDING + naikkan attempts) supaya tidak
// terkirim ganda bila laporan "sent" gagal. Bot hanya mengirim id yang benar-benar diklaim.
router.post('/notifications/claim', (req, res) => {
  const { ids } = req.body || {};
  if (ids !== undefined && !Array.isArray(ids)) {
    return res.status(400).json({ error: 'ids harus berupa array' });
  }
  const claimed = claimNotifications(ids || []);
  res.json({ claimed });
});

// Mark notifications as sent / failed
router.post('/notifications/sent', (req, res) => {
  const { ids, failed } = req.body || {};
  if (ids !== undefined && !Array.isArray(ids)) {
    return res.status(400).json({ error: 'ids harus berupa array' });
  }
  if (failed !== undefined && !Array.isArray(failed)) {
    return res.status(400).json({ error: 'failed harus berupa array' });
  }
  // Clamp + filter tipe: payload liar (array >999 / elemen non-angka) melanggar batas bind
  // SQLite dan membuat SQL melempar 500. Batas 500 < SQLite SQLITE_MAX_VARIABLE_NUMBER.
  const idSent = (Array.isArray(ids) ? ids : []).filter(Number.isInteger).slice(0, 500);
  const failedClamped = (Array.isArray(failed) ? failed : [])
    .filter((f) => f && Number.isInteger(f.id) && typeof f.error === 'string')
    .slice(0, 500);
  const updated = markNotificationSent(idSent);
  // Percobaan yang gagal dicatat: setelah batas percobaan habis, baris ditandai NOTIF_FAILED
  // supaya bot berhenti menghubungi nomor yang tidak valid setiap 5 detik.
  const { retried, failed: exhausted } = markNotificationAttempt(failedClamped);
  res.json({ success: true, updated, retried, exhausted });
});

// Check active (unfinished) pengajuan count for a WA number — spam guard
router.get('/pengajuan/active', (req, res) => {
  const db = getDb();
  const { no_wa: noWaRaw } = req.query;
  if (!noWaRaw) return res.status(400).json({ error: 'no_wa wajib diisi' });
  // Same digits-only normalization as create/loadOwnedPengajuan — otherwise a formatted number
  // would bypass the spam guard (counted as 0 active).
  const no_wa = String(noWaRaw).replace(/\D/g, '');
  const openPlaceholders = OPEN_STATUSES.map(() => '?').join(',');
  const count = db.prepare(
    `SELECT COUNT(*) as count FROM pengajuan WHERE no_wa = ? AND status IN (${openPlaceholders})`
  ).get(no_wa, ...OPEN_STATUSES).count;
  res.json({ active: count, max: 2 });
});

// Konfigurasi laporan otomatis (dibaca bot tiap tick; tanpa restart).
router.get('/report/config', (req, res) => {
  res.json({ data: getReportSetting() });
});

// Bot menandai periode laporan yang sudah dikirim (anti dobel).
router.post('/report/sent', (req, res) => {
  const { period } = req.body || {};
  if (!period) return res.status(400).json({ error: 'period wajib diisi' });
  markReportSent(period);
  res.json({ success: true });
});

// Daily report summary (for bot broadcast to superadmin)
// created_at/updated_at sudah waktu lokal → TIDAK boleh dibungkus date(...,'+7 hours') lagi
// (SQLite menganggapnya UTC lalu menambah 7 jam, sehingga data malam masuk ke hari berikutnya).
router.get('/report/daily', (req, res) => {
  const db = getDb();
  const total = db.prepare(
    `SELECT COUNT(*) as count FROM pengajuan WHERE date(created_at) = date('now', '+7 hours')`
  ).get().count;
  const byStatus = db.prepare(
    `SELECT status, COUNT(*) as count FROM pengajuan WHERE date(created_at) = date('now', '+7 hours') GROUP BY status`
  ).all();
  // rated_at (not updated_at): a later status change (DIAMBIL) must not move yesterday's
  // rating into today's report. Legacy rows were backfilled from updated_at at migration.
  const avgRating = db.prepare(
    `SELECT AVG(rating) as avg, COUNT(rating) as count FROM pengajuan
     WHERE rating IS NOT NULL AND date(rated_at) = date('now', '+7 hours')`
  ).get();
  const byKecamatan = db.prepare(
    `SELECT kec.nama, COUNT(*) as count FROM pengajuan p JOIN kecamatan kec ON p.kecamatan_id = kec.id
     WHERE date(p.created_at) = date('now', '+7 hours') GROUP BY kec.nama ORDER BY count DESC`
  ).all();
  const hariIni = db.prepare(
    `SELECT COUNT(*) as count FROM pengajuan WHERE tanggal_antrean = date('now', '+7 hours')`
  ).get().count;

  res.json({
    tanggal: new Date().toLocaleDateString('id-ID', { dateStyle: 'long' }),
    total,
    nomorAntreanTerbit: hariIni,
    byStatus,
    byKecamatan,
    ratingAvg: avgRating.avg ? Number(avgRating.avg).toFixed(1) : null,
    ratingCount: avgRating.count,
  });
});

// Warga yang mengirim dari identitas LID (@lid) awalnya tersimpan dengan no_wa = LID karena
// nomor HP belum diketahui. Begitu bot mempelajari nomor HP asli (msg.key.senderPn /
// chats.phoneNumberShare), baris lama diperbaiki supaya dashboard menampilkan nomor yang benar
// dan notifikasi "Selesai" tidak dikirim ke JID palsu. Idempotent; dipanggil bot saat mapping baru.
router.post('/lid-map', (req, res) => {
  const digitsOnly = (v) => String(v || '').replace(/\D/g, '');
  const lid = digitsOnly(req.body?.lid);
  const pn = digitsOnly(req.body?.pn);
  // A LID is digits-only AND must not look like a phone number: a phone-shaped "lid" is a
  // crafted report that could rewrite another warga's no_wa. LIDs are 8-20 digits and never
  // match the 62… PN format.
  const lidValid = /^\d{8,20}$/.test(lid) && !/^62\d{8,14}$/.test(lid);
  if (!lidValid || !/^62\d{8,14}$/.test(pn) || lid === pn) {
    return res.status(400).json({ error: 'lid dan pn tidak valid' });
  }

  const db = getDb();
  // UNIQUE warga(no_wa) means a plain UPDATE throws if a warga row already exists for the
  // target PN. Merge instead: repoint that person's pengajuan rows, drop the LID row, then
  // finish the no_wa repair.
  const heal = db.transaction((l, p) => {
    const penerima = db.prepare('SELECT id FROM warga WHERE no_wa = ?').get(p);
    let wargaChanges = 0;
    if (penerima) {
      wargaChanges = db.prepare(
        'UPDATE pengajuan SET warga_id = ? WHERE warga_id IN (SELECT id FROM warga WHERE no_wa = ?)'
      ).run(penerima.id, l).changes;
      wargaChanges += db.prepare('DELETE FROM warga WHERE no_wa = ?').run(l).changes;
    } else {
      wargaChanges = db.prepare('UPDATE warga SET no_wa = ? WHERE no_wa = ?').run(p, l).changes;
    }
    const pengajuan = db.prepare('UPDATE pengajuan SET no_wa = ? WHERE no_wa = ?').run(p, l);
    return wargaChanges + pengajuan.changes;
  });

  res.json({ success: true, updated: heal(lid, pn) });
});

export default router;
