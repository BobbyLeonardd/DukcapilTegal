import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { getDb } from '../db/index.js';
import { authMiddleware, getKecamatanFilter, requireKecamatanScope } from '../middleware/auth.js';
import { botApiKeyMiddleware } from '../middleware/botAuth.js';
import { updatePengajuanStatus, addRiwayat, markDiproses, OPEN_STATUSES } from '../services/pengajuanService.js';
import { queueNotification, getNotificationHealth } from '../services/waNotify.js';
import { queuePesanPetugas } from '../services/pesanPetugas.js';

const router = Router();

// page/limit dari query string harus divalidasi: nilai non-angka menghasilkan NaN yang
// membuat SQL error 500, dan limit tanpa batas atas memungkinkan menarik seluruh tabel.
function toPositiveInt(value, fallback) {
  const n = Number.parseInt(value, 10);
  return Number.isInteger(n) && n > 0 ? n : fallback;
}

const TRANSITIONS = {
  verifikasi: ['MENUNGGU_VERIFIKASI'],
  proses: ['VALID'],
  selesai: ['DIPROSES'],
  diambil: ['SELESAI'],
};

function loadScopedPengajuan(db, req) {
  const pengajuan = db.prepare('SELECT * FROM pengajuan WHERE id = ?').get(req.params.id);
  if (!pengajuan) return { error: { status: 404, body: { error: 'Pengajuan tidak ditemukan' } } };
  if (req.user.role !== 'superadmin') {
    // Layanan bertanda khusus_superadmin (mis. HPL) tidak pernah dikelola petugas kecamatan —
    // termasuk lewat URL langsung, bukan hanya disembunyikan dari daftar.
    const khusus = db.prepare('SELECT khusus_superadmin FROM sub_layanan WHERE id = ?').get(pengajuan.sub_layanan_id);
    if (khusus?.khusus_superadmin) {
      return { error: { status: 403, body: { error: 'Akses ditolak (layanan ini dikelola oleh Superadmin)' } } };
    }
    if (pengajuan.lokasi_id) {
      return { error: { status: 403, body: { error: 'Akses ditolak (layanan jemput bola dikelola oleh Superadmin)' } } };
    }
    if (pengajuan.kecamatan_id !== req.user.kecamatan_id) {
      return { error: { status: 403, body: { error: 'Akses ditolak' } } };
    }
  }
  return { pengajuan };
}

// Statistics — before /:id so "stats" is never captured as an id
router.get('/stats/summary', authMiddleware, requireKecamatanScope, (req, res) => {
  const db = getDb();
  const kecFilter = getKecamatanFilter(req);

  let where = '1=1';
  const params = [];
  // Layanan yang punya menu sendiri (mis. HPL) tidak ikut statistik operasional untuk SIAPA PUN,
  // termasuk Superadmin: angka di Ringkasan harus sama dengan isi daftar "Antrean dan Verifikasi"
  // yang juga mengecualikannya. Tiket HPL dipantau di kartu menu "Kelola HPL".
  where += ' AND sub_layanan_id NOT IN (SELECT id FROM sub_layanan WHERE khusus_superadmin = 1)';
  if (kecFilter) {
    where += ' AND kecamatan_id = ?';
    params.push(kecFilter);
  }
  if (req.user.role !== 'superadmin') {
    where += ' AND lokasi_id IS NULL';
  } else if (req.query.lokasi_id) {
    if (req.query.lokasi_id === 'kantor' || req.query.lokasi_id === 'none') {
      where += ' AND lokasi_id IS NULL';
    } else if (req.query.lokasi_id === 'jemput_bola') {
      where += ' AND lokasi_id IS NOT NULL';
    } else {
      where += ' AND lokasi_id = ?';
      params.push(req.query.lokasi_id);
    }
  }

  const statusCounts = db.prepare(
    `SELECT status, COUNT(*) as count FROM pengajuan WHERE ${where} GROUP BY status`
  ).all(...params);

  // Jumlah per status khusus tiket yang MASUK hari ini. Dashboard memakai ini untuk kartu
  // "selesai hari ini"; statusCounts di atas mencakup semua tanggal (antrean berjalan).
  const statusCountsToday = db.prepare(
    `SELECT status, COUNT(*) as count FROM pengajuan
     WHERE ${where} AND date(created_at) = date('now', '+7 hours') GROUP BY status`
  ).all(...params);

  // created_at sudah disimpan dalam waktu lokal, jadi TIDAK boleh dibungkus '+7 hours' lagi
  // (SQLite akan menganggapnya UTC dan menambah offset 7 jam → data malam masuk hari berikutnya).
  const totalToday = db.prepare(
    `SELECT COUNT(*) as total FROM pengajuan WHERE ${where} AND date(created_at) = date('now', '+7 hours')`
  ).get(...params);

  // Antrean yang nomornya terbit hari ini (dasar penomoran harian per kecamatan).
  const queueToday = db.prepare(
    `SELECT COUNT(*) as total FROM pengajuan WHERE ${where} AND tanggal_antrean = date('now', '+7 hours')`
  ).get(...params);

  const last7Days = db.prepare(
    `SELECT date(created_at) as date, COUNT(*) as count
     FROM pengajuan WHERE ${where} AND created_at >= datetime('now', '-7 days', '+7 hours')
     GROUP BY date(created_at) ORDER BY date`
  ).all(...params);

  const byKategori = db.prepare(
    `SELECT k.nama, COUNT(*) as count FROM pengajuan p
     JOIN kategori_layanan k ON p.kategori_id = k.id
     WHERE ${where.replace('kecamatan_id', 'p.kecamatan_id')}
     GROUP BY k.id ORDER BY count DESC`
  ).all(...params);

  // Beban per kecamatan = tiket yang masih BERJALAN (belum tuntas/batal/kadaluarsa).
  // Kalau semua status dihitung, angka ini hanya menumpuk arsip dan tidak menggambarkan beban loket.
  // Counts honor the same kecamatan/lokasi filters as the other aggregates (they were
  // previously ignored here); the petugas response is still gated to [] below.
  const openPlaceholders = OPEN_STATUSES.map(() => '?').join(',');
  const byKecamatan = db.prepare(
    `SELECT kec.nama, COUNT(p.id) as count FROM kecamatan kec
     LEFT JOIN pengajuan p ON p.kecamatan_id = kec.id AND p.status IN (${openPlaceholders})
      AND ${where.replace('kecamatan_id', 'p.kecamatan_id')}
     GROUP BY kec.id, kec.nama ORDER BY count DESC, kec.id ASC`
  ).all(...OPEN_STATUSES, ...params);

  // Rata-rata rating kepuasan dalam cakupan yang sama (kecamatan/lokasi) — hanya dari tiket yang
  // sudah dinilai. Dipakai kartu "Rating Layanan" di dashboard; otomatis ter-scope per kecamatan.
  const ratingAgg = db.prepare(
    `SELECT AVG(rating) as avg, COUNT(rating) as count FROM pengajuan WHERE ${where} AND rating IS NOT NULL`
  ).get(...params);

  // Completed/fetched TODAY, not "created today": a ticket created yesterday but finished today
  // must count on the day it finished. riwayat_status carries the transition timestamp, and the
  // shared kecamatan/lokasi scope is applied by aliasing WHERE to the joined pengajuan.
  const scopedPri = where.replace('kecamatan_id', 'p.kecamatan_id').replace('lokasi_id', 'p.lokasi_id');
  const completedToday = (statusName) => db.prepare(
    `SELECT COUNT(*) AS total FROM riwayat_status rs
     JOIN pengajuan p ON p.id = rs.pengajuan_id
     WHERE rs.status = ? AND date(rs.created_at) = date('now', '+7 hours') AND ${scopedPri}`
  ).get(statusName, ...params).total;

  res.json({
    statusCounts,
    statusCountsToday,
    totalToday: totalToday.total,
    queueToday: queueToday.total,
    selesaiToday: completedToday('SELESAI'),
    diambilToday: completedToday('DIAMBIL'),
    last7Days,
    byKategori,
    byKecamatan: req.user.role === 'superadmin' ? byKecamatan : [],
    ratingAvg: ratingAgg.avg ? Number(ratingAgg.avg).toFixed(1) : null,
    ratingCount: ratingAgg.count,
    // Notification queue health is a global, machine-level figure — only meaningful (and only
    // intended) for superadmin. Petugas keeps the key (response shape unchanged) with {}.
    notifications: req.user.role === 'superadmin' ? getNotificationHealth() : {},
  });
});

// Daftar khusus layanan yang dikelola Superadmin (mis. HPL). Dipisah dari daftar antrean biasa
// supaya tiket HPL tidak tercampur dengan antrean TPDK/MPP. Petugas kecamatan selalu ditolak —
// endpoint ini tidak pernah berguna untuk mereka, jadi tidak ada jalur "lihat sebagian".
// Didaftarkan SEBELUM '/:id' supaya "hpl" tidak tertangkap sebagai id.
router.get('/hpl', authMiddleware, (req, res) => {
  if (req.user.role !== 'superadmin') {
    return res.status(403).json({ error: 'Akses ditolak (layanan ini dikelola oleh Superadmin)' });
  }

  const db = getDb();
  const { status, search } = req.query;
  const page = toPositiveInt(req.query.page, 1);
  const limit = Math.min(toPositiveInt(req.query.limit, 20), 1000);
  const offset = (page - 1) * limit;

  let sql = `SELECT p.*, k.nama as kategori_nama, sl.nama as sub_nama, sl.khusus_superadmin,
                    kec.nama as kecamatan_nama, lok.nama as lokasi_nama, lok.tipe as lokasi_tipe,
                    json_extract(p.data_tambahan, '$.tanggal_hpl') AS tanggal_hpl
    FROM pengajuan p
    JOIN kategori_layanan k ON p.kategori_id = k.id
    JOIN sub_layanan sl ON p.sub_layanan_id = sl.id
    JOIN kecamatan kec ON p.kecamatan_id = kec.id
    LEFT JOIN lokasi_layanan lok ON p.lokasi_id = lok.id
    WHERE sl.khusus_superadmin = 1`;
  const params = [];

  if (status && status !== 'all') {
    sql += ` AND p.status = ?`;
    params.push(status);
  }
  if (search) {
    const escaped = String(search).replace(/[\\%_]/g, (c) => '\\' + c);
    sql += ` AND (p.nomor_antrean LIKE ? ESCAPE '\\' OR p.nik_input LIKE ? ESCAPE '\\' OR p.nama_input LIKE ? ESCAPE '\\')`;
    params.push(`%${escaped}%`, `%${escaped}%`, `%${escaped}%`);
  }

  const whereClause = sql.substring(sql.indexOf('WHERE'));
  const total = db.prepare(
    `SELECT COUNT(*) as total FROM pengajuan p
     JOIN sub_layanan sl ON p.sub_layanan_id = sl.id ${whereClause}`
  ).get(...params).total;

  // HPL adalah layanan pendaftaran: yang paling berguna dilihat lebih dulu adalah tanggal
  // perkiraan lahir TERDEKAT, bukan tiket yang paling baru masuk. Tiket tanpa tanggal HPL
  // (data lama, sebelum field ini ada) ditaruh paling belakang.
  sql += ` ORDER BY (json_extract(p.data_tambahan, '$.tanggal_hpl') IS NULL),
                   json_extract(p.data_tambahan, '$.tanggal_hpl') ASC,
                   p.created_at DESC
           LIMIT ? OFFSET ?`;
  params.push(limit, offset);

  res.json({ data: db.prepare(sql).all(...params), total, page, limit });
});

// Ringkasan HPL untuk kartu di atas daftar (per status, dalam cakupan layanan khusus).
router.get('/hpl/stats', authMiddleware, (req, res) => {
  if (req.user.role !== 'superadmin') {
    return res.status(403).json({ error: 'Akses ditolak (layanan ini dikelola oleh Superadmin)' });
  }
  const db = getDb();
  const statusCounts = db.prepare(
    `SELECT p.status, COUNT(*) as count FROM pengajuan p
     JOIN sub_layanan sl ON p.sub_layanan_id = sl.id
     WHERE sl.khusus_superadmin = 1 GROUP BY p.status`
  ).all();
  const total = db.prepare(
    `SELECT COUNT(*) as total FROM pengajuan p
     JOIN sub_layanan sl ON p.sub_layanan_id = sl.id WHERE sl.khusus_superadmin = 1`
  ).get().total;
  res.json({ statusCounts, total });
});

// List pengajuan (with filter)
router.get('/', authMiddleware, requireKecamatanScope, (req, res) => {
  const db = getDb();
  const kecFilter = getKecamatanFilter(req);
  const { status, search, lokasi_id } = req.query;
  const page = toPositiveInt(req.query.page, 1);
  const limit = Math.min(toPositiveInt(req.query.limit, 20), 1000);
  const offset = (page - 1) * limit;

  let sql = `SELECT p.*, k.nama as kategori_nama, sl.nama as sub_nama, sl.khusus_superadmin,
                    kec.nama as kecamatan_nama,
                    lok.nama as lokasi_nama, lok.tipe as lokasi_tipe
    FROM pengajuan p
    JOIN kategori_layanan k ON p.kategori_id = k.id
    JOIN sub_layanan sl ON p.sub_layanan_id = sl.id
    JOIN kecamatan kec ON p.kecamatan_id = kec.id
    LEFT JOIN lokasi_layanan lok ON p.lokasi_id = lok.id
    WHERE 1=1`;
  const params = [];

  if (kecFilter) {
    sql += ` AND p.kecamatan_id = ?`;
    params.push(kecFilter);
  }

  if (req.user.role !== 'superadmin') {
    // Petugas loket kecamatan hanya melihat antrean kantor reguler
    sql += ` AND p.lokasi_id IS NULL`;
    // Layanan khusus Superadmin (mis. HPL) tidak muncul di antrean petugas kecamatan.
    sql += ` AND p.sub_layanan_id NOT IN (SELECT id FROM sub_layanan WHERE khusus_superadmin = 1)`;
  } else if (lokasi_id) {
    if (lokasi_id === 'kantor' || lokasi_id === 'none') {
      sql += ` AND p.lokasi_id IS NULL`;
    } else if (lokasi_id === 'jemput_bola') {
      sql += ` AND p.lokasi_id IS NOT NULL`;
    } else {
      sql += ` AND p.lokasi_id = ?`;
      params.push(lokasi_id);
    }
  }

  // Antrean biasa TIDAK memuat layanan yang punya menu sendiri (mis. HPL) — Superadmin
  // mengelolanya di menu "Kelola HPL", supaya tidak ada tiket yang diurus dua tempat.
  sql += ` AND p.sub_layanan_id NOT IN (SELECT id FROM sub_layanan WHERE khusus_superadmin = 1)`;

  if (status && status !== 'all') {
    sql += ` AND p.status = ?`;
    params.push(status);
  }
  if (search) {
    const escaped = String(search).replace(/[\\%_]/g, (c) => '\\' + c);
    sql += ` AND (p.nomor_antrean LIKE ? ESCAPE '\\' OR p.nik_input LIKE ? ESCAPE '\\' OR p.nama_input LIKE ? ESCAPE '\\')`;
    params.push(`%${escaped}%`, `%${escaped}%`, `%${escaped}%`);
  }

  const whereClause = sql.substring(sql.indexOf('WHERE'));
  const total = db.prepare(
    `SELECT COUNT(*) as total FROM pengajuan p
     JOIN kategori_layanan k ON p.kategori_id = k.id
     JOIN sub_layanan sl ON p.sub_layanan_id = sl.id
     JOIN kecamatan kec ON p.kecamatan_id = kec.id
     LEFT JOIN lokasi_layanan lok ON p.lokasi_id = lok.id ${whereClause}`
  ).get(...params).total;

  sql += ` ORDER BY p.created_at DESC LIMIT ? OFFSET ?`;
  params.push(limit, offset);

  const rows = db.prepare(sql).all(...params);
  res.json({ data: rows, total, page, limit });
});

// Template daftar untuk dashboard. Isi placeholder diisi di sisi klien (petugas bisa mengedit
// hasilnya) — backend tidak mengirim data warga lewat endpoint ini.
// Didaftarkan SEBELUM '/:id' supaya "template-pesan" tidak tertangkap sebagai id.
router.get('/template-pesan', authMiddleware, (req, res) => {
  res.json({ data: TEMPLATE_PESAN });
});

// Detail pengajuan
router.get('/:id', authMiddleware, (req, res) => {
  const db = getDb();
  const pengajuan = db.prepare(
    `SELECT p.*, k.nama as kategori_nama, sl.nama as sub_nama, sl.persyaratan_json,
      sl.formulir, sl.estimasi_menit, sl.catatan_hadir, sl.field_tambahan_json,
      sl.khusus_superadmin, kec.nama as kecamatan_nama,
      lok.nama as lokasi_nama, lok.tipe as lokasi_tipe
    FROM pengajuan p
    JOIN kategori_layanan k ON p.kategori_id = k.id
    JOIN sub_layanan sl ON p.sub_layanan_id = sl.id
    JOIN kecamatan kec ON p.kecamatan_id = kec.id
    LEFT JOIN lokasi_layanan lok ON p.lokasi_id = lok.id
    WHERE p.id = ?`
  ).get(req.params.id);

  if (!pengajuan) {
    return res.status(404).json({ error: 'Pengajuan tidak ditemukan' });
  }

  if (req.user.role !== 'superadmin') {
    // Detail punya cek scope sendiri (bukan loadScopedPengajuan) — tanpa baris ini petugas
    // kecamatan masih bisa membuka tiket layanan khusus Superadmin lewat URL langsung dan
    // membaca data pribadi di dalamnya (mis. NIK ibu/ayah pada HPL).
    const khusus = db.prepare('SELECT khusus_superadmin FROM sub_layanan WHERE id = ?').get(pengajuan.sub_layanan_id);
    if (khusus?.khusus_superadmin) {
      return res.status(403).json({ error: 'Akses ditolak (layanan ini dikelola oleh Superadmin)' });
    }
    if (pengajuan.lokasi_id) {
      return res.status(403).json({ error: 'Akses ditolak (layanan jemput bola dikelola oleh Superadmin)' });
    }
    if (pengajuan.kecamatan_id !== req.user.kecamatan_id) {
      return res.status(403).json({ error: 'Akses ditolak' });
    }
  }

  // Dokumen terbaru dulu: dashboard memakai temuan pertama per jenis_dokumen, jadi berkas
  // pengganti harus muncul sebelum berkas lama yang sudah digantikan (superseded_at).
  const dokumen = db.prepare(
    'SELECT * FROM dokumen_upload WHERE pengajuan_id = ? ORDER BY uploaded_at DESC, id DESC'
  ).all(req.params.id);

  // Timeline hanya berisi status pengajuan + aksi; baris antrean notifikasi (NOTIF_*) tidak
  // ditampilkan supaya operator tidak membaca urusan internal mesin pengirim pesan.
  const riwayat = db.prepare(
    `SELECT * FROM riwayat_status WHERE pengajuan_id = ? AND substr(status, 1, 6) != 'NOTIF_'
     ORDER BY created_at ASC, id ASC`
  ).all(req.params.id);

  res.json({ ...pengajuan, dokumen, riwayat });
});

// Verifikasi (valid/invalid)
router.patch('/:id/verifikasi', authMiddleware, (req, res) => {
  const { valid, catatan } = req.body || {};
  // Wajib boolean eksplisit: body kosong dulu diam-diam menandai INVALID (menolak berkas warga),
  // dan string "false" dianggap true oleh JS.
  if (typeof valid !== 'boolean') {
    return res.status(400).json({ error: 'Field "valid" harus boolean (true/false)' });
  }
  const catatanTeks = typeof catatan === 'string' ? catatan : null;
  const db = getDb();
  const { pengajuan, error } = loadScopedPengajuan(db, req);
  if (error) return res.status(error.status).json(error.body);
  if (!TRANSITIONS.verifikasi.includes(pengajuan.status)) {
    return res.status(409).json({ error: `Status ${pengajuan.status} tidak bisa diverifikasi` });
  }

  const newStatus = valid ? 'VALID' : 'INVALID';

  const msg = valid
    ? `✅ Pengajuan ${pengajuan.nomor_antrean}: dokumen dinyatakan sah (VALID). Menunggu petugas memproses pengajuan Anda.`
    : `❌ Pengajuan ${pengajuan.nomor_antrean}: dokumen ditolak. Alasan: ${catatanTeks || 'Dokumen tidak sesuai'}. Ketik *ULANG* ${pengajuan.nomor_antrean} untuk mengunggah dokumen pengganti.`;

  // Status + riwayat + notifikasi dalam satu transaksi: kalau penulisan notifikasi gagal, status
  // tidak terlanjur berpindah (retry tidak kena guard transisi 409 dengan notifikasi hilang).
  db.transaction(() => {
    updatePengajuanStatus(req.params.id, newStatus, catatanTeks, req.user.id);
    queueNotification(req.params.id, msg);
  })();

  res.json({ status: newStatus });
});

// Proses
router.patch('/:id/proses', authMiddleware, requireKecamatanScope, (req, res) => {
  const db = getDb();
  const { pengajuan, error } = loadScopedPengajuan(db, req);
  if (error) return res.status(error.status).json(error.body);
  if (!TRANSITIONS.proses.includes(pengajuan.status)) {
    return res.status(409).json({ error: `Status ${pengajuan.status} tidak bisa diproses` });
  }

  // estimasi_selesai diisi dari estimasi sub-layanan supaya ada patokan waktu ke warga.
  const catatanTeks = typeof req.body.catatan === 'string' ? req.body.catatan : null;
  const sub = db.prepare('SELECT estimasi_menit FROM sub_layanan WHERE id = ?').get(pengajuan.sub_layanan_id);

  const kec = db.prepare('SELECT nama, kode_antrean FROM kecamatan WHERE id = ?').get(pengajuan.kecamatan_id);
  const subProses = db.prepare('SELECT lokasi FROM sub_layanan WHERE id = ?').get(pengajuan.sub_layanan_id);
  let lokasiProses;
  if (subProses?.lokasi === 'kantor_pusat') {
    lokasiProses = 'Kantor Disdukcapil Kota Tegal';
  } else if (pengajuan.lokasi_id) {
    const lok = db.prepare('SELECT nama FROM lokasi_layanan WHERE id = ?').get(pengajuan.lokasi_id);
    lokasiProses = lok ? `titik layanan ${lok.nama}` : `kecamatan ${kec.nama}`;
  } else if (kec?.kode_antrean === 'DSC') {
    lokasiProses = 'Kantor Disdukcapil Kota Tegal';
  } else if (pengajuan.kecamatan_id === 1) {
    lokasiProses = 'Gedung MPP Alaya Sewagati';
  } else {
    lokasiProses = `kecamatan ${kec.nama}`;
  }

  // Status + riwayat + notifikasi satu transaksi (lihat verifikasi).
  let estimasiSelesai;
  db.transaction(() => {
    estimasiSelesai = markDiproses(req.params.id, catatanTeks, req.user.id, sub?.estimasi_menit);
    queueNotification(
      req.params.id,
      `🔄 Pengajuan ${pengajuan.nomor_antrean}: sedang DIPROSES di ${lokasiProses}.` +
        (estimasiSelesai ? ` Perkiraan selesai: ${estimasiSelesai.slice(11, 16)} WIB.` : '') +
        ' Kami akan menginformasikan kembali apabila dokumen sudah siap diambil.'
    );
  })();

  res.json({ status: 'DIPROSES', estimasi_selesai: estimasiSelesai });
});

// Selesai
router.patch('/:id/selesai', authMiddleware, requireKecamatanScope, (req, res) => {
  const db = getDb();
  const { pengajuan, error } = loadScopedPengajuan(db, req);
  if (error) return res.status(error.status).json(error.body);
  if (!TRANSITIONS.selesai.includes(pengajuan.status)) {
    return res.status(409).json({ error: `Status ${pengajuan.status} tidak bisa diselesaikan` });
  }

  const catatanTeks = typeof req.body.catatan === 'string' ? req.body.catatan : null;

  // Lokasi pengambilan mengikuti lokasi layanan, bukan asumsi "selalu di kecamatan".
  // Ada 10 sub layanan (perkawinan/perceraian non-Muslim, pengangkatan anak, pembetulan akta,
  // dll.) yang menurut aturan HANYA dilayani di Kantor Disdukcapil — kalau pesan ini salah,
  // warga datang ke tempat yang salah.
  const kec = db.prepare('SELECT nama, kode_antrean FROM kecamatan WHERE id = ?').get(pengajuan.kecamatan_id);
  const sub = db.prepare('SELECT lokasi FROM sub_layanan WHERE id = ?').get(pengajuan.sub_layanan_id);
  let tempatAmbil;
  if (sub?.lokasi === 'kantor_pusat') {
    tempatAmbil = 'Kantor Disdukcapil Kota Tegal (Jl. Lele No. 14, Tegalsari)';
  } else if (pengajuan.lokasi_id) {
    const lok = db.prepare('SELECT nama, alamat FROM lokasi_layanan WHERE id = ?').get(pengajuan.lokasi_id);
    tempatAmbil = lok ? `titik layanan ${lok.nama} (${lok.alamat})` : `kantor kecamatan ${kec.nama}`;
  } else if (kec?.kode_antrean === 'DSC') {
    tempatAmbil = 'Kantor Disdukcapil Kota Tegal (Jl. Lele No. 14, Tegalsari)';
  } else if (pengajuan.kecamatan_id === 1) {
    tempatAmbil = 'Gedung MPP Alaya Sewagati (Jl. Kolonel Sugiono No. 19, Kemandungan)';
  } else {
    tempatAmbil = `kantor kecamatan ${kec.nama}`;
  }
    // Pembeda jenis layanan: Wajib Hadir Rekam vs Dokumen Dicetak & Siap Ambil
  let msg;
  const WAJIB_HADIR_IDS = [1, 3, 13];
  if (WAJIB_HADIR_IDS.includes(pengajuan.sub_layanan_id)) {
    msg = `🎉 Pengajuan ${pengajuan.nomor_antrean}: tiket terverifikasi dan selesai dijadwalkan (Status: SELESAI). Silakan datang ke ${tempatAmbil} untuk sesi pengambilan foto atau biometrik langsung dengan membawa berkas asli.`;
  } else {
    msg = `🎉 Pengajuan ${pengajuan.nomor_antrean}: dokumen telah selesai dicetak (Status: SELESAI). Silakan mengambil dokumen fisik di ${tempatAmbil}. Mohon membawa dan menyerahkan dokumen persyaratan asli saat serah terima.`;
  }
  // prompt_rating dikirim sebagai flag terstruktur (bukan teks) supaya bot tidak perlu
  // mencocokkan isi pesan untuk tahu kapan harus meminta rating.
  // Status + notifikasi satu transaksi: notifikasi "Selesai" tidak boleh hilang saat status
  // sudah TERKUNCI SELESAI (retry akan kena guard 409 dan warga tidak pernah dikabari).
  db.transaction(() => {
    updatePengajuanStatus(req.params.id, 'SELESAI', catatanTeks, req.user.id);
    queueNotification(req.params.id, msg, { prompt_rating: true });
  })();

  res.json({ status: 'SELESAI' });
});

// Tandai dokumen sudah diambil warga — tahap OPSIONAL setelah SELESAI. Tidak mengirim notifikasi
// WA: ini penanda internal petugas (arsip), bukan pesan ke warga. Tiket yang tak perlu diambil
// fisik boleh berhenti di SELESAI saja.
router.patch('/:id/diambil', authMiddleware, requireKecamatanScope, (req, res) => {
  const db = getDb();
  const { pengajuan, error } = loadScopedPengajuan(db, req);
  if (error) return res.status(error.status).json(error.body);
  if (!TRANSITIONS.diambil.includes(pengajuan.status)) {
    return res.status(409).json({ error: `Status ${pengajuan.status} tidak bisa ditandai sudah diambil` });
  }

  const catatanTeks =
    typeof req.body?.catatan === 'string' && req.body.catatan
      ? req.body.catatan
      : 'Dokumen sudah diambil warga';
  updatePengajuanStatus(req.params.id, 'DIAMBIL', catatanTeks, req.user.id);

  res.json({ status: 'DIAMBIL' });
});

// Batalkan tiket oleh petugas — dipakai untuk warga yang berhenti di tengah upload
// (tanpa ini tiket DIAJUKAN hanya bisa mengendap dan mengunci warga dari pengajuan baru).
router.patch('/:id/batalkan', authMiddleware, requireKecamatanScope, (req, res) => {
  const db = getDb();
  const { pengajuan, error } = loadScopedPengajuan(db, req);
  if (error) return res.status(error.status).json(error.body);
  if (pengajuan.status !== 'DIAJUKAN') {
    return res.status(409).json({ error: `Status ${pengajuan.status} tidak bisa dibatalkan petugas` });
  }

  const catatan = typeof req.body?.catatan === 'string' && req.body.catatan
    ? req.body.catatan
    : 'warga tidak melanjutkan pengiriman dokumen';
  db.transaction(() => {
    updatePengajuanStatus(req.params.id, 'CANCELED', catatan, req.user.id);
    queueNotification(
      req.params.id,
      `🚫 Pengajuan ${pengajuan.nomor_antrean}: dibatalkan (${catatan}). Ketik *BANTUAN* untuk membuat pengajuan baru.`
    );
  })();

  res.json({ status: 'CANCELED' });
});

// Kirim pesan bebas dari petugas ke warga — DIKIRIM LEWAT NOMOR BOT, bukan nomor pribadi
// petugas. Pesannya masuk antrean notifikasi yang sudah ada (retry, cap percobaan, anti dobel
// kirim) dan sekaligus meninggalkan jejak audit yang tampil di Timeline pengajuan.
//
// Satu arah: warga yang membalas akan dilayani state machine bot seperti pesan biasa (bukan
// diteruskan ke petugas). Karena itu template mengarahkan warga mengetik perintah bot.
const pesanLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Batas 20 pesan per jam tercapai. Coba lagi nanti.' },
});

// Perintah bot yang berdiri SENDIRI. Pesan keluar TIDAK diproses state machine bot, jadi ini
// bukan soal bot mengacak sesi warga: masalahnya pesan seperti ini sampai ke warga sebagai
// perintah telanjang dari nomor bot — membingungkan, dan tidak menjelaskan apa pun.
// Perintah di TENGAH kalimat tetap boleh (justru dianjurkan, mis. "ketik ULANG MPP-001").
const PERINTAH_BOT = ['MENU', 'HALO', 'HI', 'BANTUAN', 'KEMBALI', 'BATALKAN', 'SYARAT', 'INFO', 'SELESAI'];
const PERINTAH_BERARGUMEN = /^(ULANG|STATUS|ANTREAN|ANTRIAN|LANJUT|BATAL)\s+\S+$/i;

function validasiPesanPetugas(teks) {
  const pesan = String(teks || '').trim();
  if (pesan.length < 5) return { error: 'Pesan terlalu pendek (minimal 5 karakter)' };
  if (pesan.length > 500) return { error: 'Pesan terlalu panjang (maksimal 500 karakter)' };
  const upper = pesan.toUpperCase();
  if (PERINTAH_BOT.includes(upper)) {
    return { error: `Pesan hanya berisi perintah bot (${upper}) dan tidak menjelaskan apa pun ke warga. Tulis kalimat lengkapnya.` };
  }
  if (PERINTAH_BERARGUMEN.test(pesan)) {
    return { error: 'Pesan hanya berisi perintah bot. Tulis kalimat lengkapnya, mis. "Ketik ULANG MPP-001 untuk mengunggah ulang".' };
  }
  return { pesan };
}

// Daftar template siap pakai (disimpan di kode — sengaja TIDAK di DB supaya skema akademik
// tidak berubah). Petugas memilih template lalu mengeditnya sebelum kirim.
const TEMPLATE_PESAN = [
  {
    id: 'dokumen_blur',
    label: 'Dokumen buram / tidak terbaca',
    teks: 'Yth. Bapak/Ibu {nama}, dokumen yang Anda kirim kurang terbaca (buram). Mohon kirim ulang dengan foto yang lebih jelas. Ketik ULANG {nomor} untuk mengunggah ulang.',
  },
  {
    id: 'dokumen_kurang',
    label: 'Dokumen belum lengkap',
    teks: 'Yth. Bapak/Ibu {nama}, pengajuan {nomor} belum lengkap karena masih ada dokumen yang belum diterima. Ketik LANJUT {nomor} untuk melanjutkan pengunggahan.',
  },
  {
    id: 'berkas_ditolak',
    label: 'Berkas ditolak, perlu perbaikan',
    teks: 'Yth. Bapak/Ibu {nama}, berkas pengajuan {nomor} belum dapat kami proses karena belum sesuai. Mohon periksa kembali dan kirim ulang. Ketik ULANG {nomor} untuk mengunggah dokumen pengganti.',
  },
  {
    id: 'siap_diambil',
    label: 'Dokumen siap diambil',
    teks: 'Yth. Bapak/Ibu {nama}, dokumen pengajuan {nomor} sudah selesai dan siap diambil. Mohon membawa dokumen persyaratan asli saat pengambilan. Ketik STATUS {nomor} untuk melihat status terkini.',
  },
  {
    id: 'wajib_hadir',
    label: 'Perlu hadir untuk perekaman',
    teks: 'Yth. Bapak/Ibu {nama}, pengajuan {nomor} memerlukan kehadiran Anda di loket untuk sesi perekaman biometrik. Mohon membawa dokumen persyaratan asli. Ketik STATUS {nomor} untuk melihat status terkini.',
  },
  {
    id: 'menunggu',
    label: 'Sedang dalam proses',
    teks: 'Yth. Bapak/Ibu {nama}, pengajuan {nomor} sedang kami proses. Kami akan mengabari kembali apabila dokumen sudah siap. Ketik STATUS {nomor} untuk melihat status terkini.',
  },
];

// Kirim pesan petugas → warga (lewat nomor bot).
router.post('/:id/pesan', authMiddleware, pesanLimiter, (req, res) => {
  const db = getDb();
  const { pengajuan, error } = loadScopedPengajuan(db, req);
  if (error) return res.status(error.status).json(error.body);

  const cek = validasiPesanPetugas(req.body?.pesan);
  if (cek.error) return res.status(400).json({ error: cek.error });

  // Nomor warga belum ter-resolve (masih LID) → antrean menahannya dan bot TIDAK akan
  // mengirim ke JID palsu. Tanpa pesan galat ini, petugas mengira sudah mengabari warga
  // padahal pesannya menggantung diam-diam.
  if (!/^62\d{8,14}$/.test(String(pengajuan.no_wa || '').replace(/\D/g, ''))) {
    return res.status(409).json({
      error: 'Nomor WhatsApp pemohon belum terverifikasi sistem, pesan belum dapat dikirim. Coba lagi setelah warga mengirim pesan terbaru ke bot.',
    });
  }

  queuePesanPetugas(req.params.id, cek.pesan, req.user.id);

  res.json({ status: 'TERKIRIM_ANTREAN', pesan: cek.pesan });
});

// Rating (public via bot, rate-limited). Order matters: authenticate FIRST so unauthenticated
// callers cannot consume the limiter budget (the bot's single IP would otherwise be a global
// ceiling for everyone).
const ratingLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Terlalu banyak request. Coba lagi nanti.' },
});

router.patch('/:id/rating', botApiKeyMiddleware, ratingLimiter, (req, res) => {
  const { rating, komentar, no_wa: noWa } = req.body;
  const nilai = Number(rating);
  if (!Number.isInteger(nilai) || nilai < 1 || nilai > 5) {
    return res.status(400).json({ error: 'Rating harus bilangan bulat 1-5' });
  }

  const db = getDb();
  const pengajuan = db.prepare('SELECT id, status, no_wa, rating FROM pengajuan WHERE id = ?').get(req.params.id);
  if (!pengajuan) return res.status(404).json({ error: 'Pengajuan tidak ditemukan' });
  // Rating stays possible after pickup: the DetailPage rating card renders for both SELESAI
  // and DIAMBIL, and warga who collect the file later must still be able to rate.
  if (!['SELESAI', 'DIAMBIL'].includes(pengajuan.status)) {
    return res.status(409).json({ error: 'Rating hanya untuk pengajuan selesai' });
  }
  if (pengajuan.rating) {
    return res.status(409).json({ error: 'Pengajuan ini sudah diberi rating' });
  }
  const stored = String(pengajuan.no_wa || '').replace(/\D/g, '');
  const caller = String(noWa || '').replace(/\D/g, '');
  if (!stored || stored !== caller) {
    return res.status(403).json({ error: 'Nomor WhatsApp tidak sesuai dengan pemohon' });
  }

  // rated_at records the moment the rating was given so the daily report can attribute it to
  // the correct day (updated_at shifts on later status changes like DIAMBIL).
  const info = db.prepare(
    "UPDATE pengajuan SET rating = ?, rating_komentar = ?, rated_at = datetime('now', '+7 hours'), updated_at = datetime('now', '+7 hours') WHERE id = ? AND rating IS NULL"
  ).run(nilai, komentar || null, req.params.id);
  // changes === 0 means a concurrent write already rated this row — without this check the
  // no-op still returned success and appended a duplicate audit entry.
  if (!info.changes) {
    return res.status(409).json({ error: 'Pengajuan ini sudah diberi rating' });
  }

  addRiwayat(req.params.id, 'RATING_DIISI', `Rating: ${nilai}/5${komentar ? ' - ' + komentar : ''}`, 'warga', null);

  res.json({ rating: nilai });
});

export default router;
