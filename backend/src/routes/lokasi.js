import { timingSafeEqual } from 'crypto';
import { Router } from 'express';
import { getDb } from '../db/index.js';
import { authMiddleware, requireRole } from '../middleware/auth.js';

const router = Router();

const VALID_TIPES = ['jemput_bola', 'pos_keliling', 'pos_khusus'];

// Read routes accept EITHER a dashboard JWT or the bot's x-api-key: the WA bot fetches active
// locations with its key (no session), the dashboard sends a Bearer token. Anything else is
// rejected — this listing used to be world-readable.
function bacaDenganAuth(req, res, next) {
  if (req.headers.authorization) return authMiddleware(req, res, next);
  const kunciBot = process.env.BOT_API_KEY;
  const diberikan = req.headers['x-api-key'] || '';
  if (kunciBot && diberikan.length === kunciBot.length && timingSafeEqual(Buffer.from(diberikan), Buffer.from(kunciBot))) {
    return next();
  }
  return res.status(401).json({ error: 'Token tidak ditemukan' });
}

// List all service locations (dashboard / bot — authenticated)
router.get('/', bacaDenganAuth, (req, res) => {
  const db = getDb();
  const { aktif, kecamatan_id } = req.query;

  let sql = `SELECT l.*, kec.nama as kecamatan_nama
             FROM lokasi_layanan l
             LEFT JOIN kecamatan kec ON l.kecamatan_id = kec.id
             WHERE 1=1`;
  const params = [];

  if (aktif === '1' || aktif === 'true') {
    sql += ' AND l.is_aktif = 1';
  }

  if (kecamatan_id) {
    sql += ' AND l.kecamatan_id = ?';
    params.push(kecamatan_id);
  }

  sql += ' ORDER BY l.is_aktif DESC, l.tanggal_mulai DESC, l.id DESC';

  const rows = db.prepare(sql).all(...params);
  res.json({ data: rows });
});

// Detail single location (same auth as the list — otherwise the data is reachable by id)
router.get('/:id', bacaDenganAuth, (req, res) => {
  const db = getDb();
  const row = db.prepare(
    `SELECT l.*, kec.nama as kecamatan_nama
     FROM lokasi_layanan l
     LEFT JOIN kecamatan kec ON l.kecamatan_id = kec.id
     WHERE l.id = ?`
  ).get(req.params.id);

  if (!row) {
    return res.status(404).json({ error: 'Lokasi layanan tidak ditemukan' });
  }

  res.json({ data: row });
});

// Create new location (superadmin only)
router.post('/', authMiddleware, requireRole('superadmin'), (req, res) => {
  const {
    nama,
    tipe = 'jemput_bola',
    kecamatan_id,
    alamat,
    tanggal_mulai,
    tanggal_selesai,
    jam_layanan,
    keterangan,
    is_aktif = 1,
  } = req.body || {};

  if (!nama || !String(nama).trim()) {
    return res.status(400).json({ error: 'Nama lokasi kegiatan wajib diisi' });
  }

  if (!alamat || !String(alamat).trim()) {
    return res.status(400).json({ error: 'Alamat lokasi wajib diisi' });
  }

  const tipeValid = VALID_TIPES.includes(tipe) ? tipe : 'jemput_bola';

  const db = getDb();
  if (kecamatan_id) {
    const kecId = Number(kecamatan_id);
    if (!Number.isInteger(kecId)) {
      return res.status(400).json({ error: 'Kecamatan tidak valid' });
    }
    const kec = db.prepare('SELECT id FROM kecamatan WHERE id = ?').get(kecId);
    if (!kec) {
      return res.status(400).json({ error: 'Kecamatan tidak valid' });
    }
  }

  const info = db.prepare(
    `INSERT INTO lokasi_layanan (
       nama, tipe, kecamatan_id, alamat,
       tanggal_mulai, tanggal_selesai, jam_layanan,
       keterangan, is_aktif, created_at, updated_at
     ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, datetime('now', '+7 hours'), datetime('now', '+7 hours'))`
  ).run(
    String(nama).trim(),
    tipeValid,
    kecamatan_id ? Number(kecamatan_id) : null,
    String(alamat).trim(),
    tanggal_mulai || null,
    tanggal_selesai || null,
    jam_layanan || null,
    keterangan || null,
    is_aktif ? 1 : 0
  );

  const created = db.prepare(
    `SELECT l.*, kec.nama as kecamatan_nama
     FROM lokasi_layanan l
     LEFT JOIN kecamatan kec ON l.kecamatan_id = kec.id
     WHERE l.id = ?`
  ).get(info.lastInsertRowid);

  res.status(201).json({ success: true, data: created });
});

// Update location (superadmin only)
router.patch('/:id', authMiddleware, requireRole('superadmin'), (req, res) => {
  const db = getDb();
  const existing = db.prepare('SELECT * FROM lokasi_layanan WHERE id = ?').get(req.params.id);
  if (!existing) {
    return res.status(404).json({ error: 'Lokasi layanan tidak ditemukan' });
  }

  const {
    nama,
    tipe,
    kecamatan_id,
    alamat,
    tanggal_mulai,
    tanggal_selesai,
    jam_layanan,
    keterangan,
    is_aktif,
  } = req.body || {};

  const updates = [];
  const params = [];

  if (nama !== undefined) {
    if (!String(nama).trim()) {
      return res.status(400).json({ error: 'Nama lokasi kegiatan tidak boleh kosong' });
    }
    updates.push('nama = ?');
    params.push(String(nama).trim());
  }

  if (tipe !== undefined) {
    const tipeValid = VALID_TIPES.includes(tipe) ? tipe : existing.tipe;
    updates.push('tipe = ?');
    params.push(tipeValid);
  }

  if (kecamatan_id !== undefined) {
    if (kecamatan_id) {
      const kecId = Number(kecamatan_id);
      if (!Number.isInteger(kecId)) {
        return res.status(400).json({ error: 'Kecamatan tidak valid' });
      }
      const kec = db.prepare('SELECT id FROM kecamatan WHERE id = ?').get(kecId);
      if (!kec) return res.status(400).json({ error: 'Kecamatan tidak valid' });
      updates.push('kecamatan_id = ?');
      params.push(kecId);
    } else {
      updates.push('kecamatan_id = ?');
      params.push(null);
    }
  }

  if (alamat !== undefined) {
    if (!String(alamat).trim()) {
      return res.status(400).json({ error: 'Alamat lokasi tidak boleh kosong' });
    }
    updates.push('alamat = ?');
    params.push(String(alamat).trim());
  }

  if (tanggal_mulai !== undefined) {
    updates.push('tanggal_mulai = ?');
    params.push(tanggal_mulai || null);
  }

  if (tanggal_selesai !== undefined) {
    updates.push('tanggal_selesai = ?');
    params.push(tanggal_selesai || null);
  }

  if (jam_layanan !== undefined) {
    updates.push('jam_layanan = ?');
    params.push(jam_layanan || null);
  }

  if (keterangan !== undefined) {
    updates.push('keterangan = ?');
    params.push(keterangan || null);
  }

  if (is_aktif !== undefined) {
    updates.push('is_aktif = ?');
    params.push(is_aktif ? 1 : 0);
  }

  if (!updates.length) {
    return res.status(400).json({ error: 'Tidak ada data yang diperbarui' });
  }

  updates.push("updated_at = datetime('now', '+7 hours')");
  params.push(req.params.id);

  db.prepare(`UPDATE lokasi_layanan SET ${updates.join(', ')} WHERE id = ?`).run(...params);

  const updated = db.prepare(
    `SELECT l.*, kec.nama as kecamatan_nama
     FROM lokasi_layanan l
     LEFT JOIN kecamatan kec ON l.kecamatan_id = kec.id
     WHERE l.id = ?`
  ).get(req.params.id);

  res.json({ success: true, data: updated });
});

// Delete location (superadmin only)
router.delete('/:id', authMiddleware, requireRole('superadmin'), (req, res) => {
  const db = getDb();
  const existing = db.prepare('SELECT id FROM lokasi_layanan WHERE id = ?').get(req.params.id);
  if (!existing) {
    return res.status(404).json({ error: 'Lokasi layanan tidak ditemukan' });
  }

  // pengajuan.lokasi_id has a foreign key — a raw DELETE would surface as a generic 500.
  const dipakai = db.prepare('SELECT COUNT(*) AS n FROM pengajuan WHERE lokasi_id = ?').get(req.params.id).n;
  if (dipakai) {
    return res.status(409).json({ error: 'Lokasi masih digunakan oleh pengajuan dan tidak dapat dihapus' });
  }

  db.prepare('DELETE FROM lokasi_layanan WHERE id = ?').run(req.params.id);
  res.json({ success: true, message: 'Lokasi layanan berhasil dihapus' });
});

export default router;
