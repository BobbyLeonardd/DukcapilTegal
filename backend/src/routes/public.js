import { Router } from 'express';
import rateLimit from 'express-rate-limit';
import { getDb } from '../db/index.js';

const router = Router();

// Ini satu-satunya puncak endpoint TANPA auth (dibaca bot + halaman publik). Tanpa batas,
// endpoint ini mudah dibanjori. Batas longgar per-IP supaya pemakaian sah tidak tersentak.
const limiterPublik = rateLimit({
  windowMs: 60 * 1000,
  limit: 120,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Terlalu banyak request. Coba lagi nanti.' },
});

router.use(limiterPublik);

// List kecamatan
router.get('/kecamatan', (req, res) => {
  const db = getDb();
  const rows = db.prepare('SELECT id, nama, kode_kemendagri, kode_antrean, alamat_kantor, telepon FROM kecamatan ORDER BY id').all();
  res.json({ data: rows });
});

// List kelurahan by kecamatan
router.get('/kelurahan', (req, res) => {
  const db = getDb();
  const { kecamatan_id } = req.query;
  let sql = 'SELECT id, kecamatan_id, nama, kode_pos FROM kelurahan';
  const params = [];
  if (kecamatan_id) {
    sql += ' WHERE kecamatan_id = ?';
    params.push(kecamatan_id);
  }
  sql += ' ORDER BY nama';
  res.json({ data: db.prepare(sql).all(...params) });
});

// List kategori + sub layanan
router.get('/layanan', (req, res) => {
  const db = getDb();
  const kategori = db.prepare('SELECT * FROM kategori_layanan ORDER BY urutan').all();
  const sub = db.prepare('SELECT * FROM sub_layanan ORDER BY id').all();
  res.json({ kategori, sub });
});

// Detail sub layanan
router.get('/layanan/sub/:id', (req, res) => {
  const db = getDb();
  const row = db.prepare(
    `SELECT sl.*, k.nama as kategori_nama FROM sub_layanan sl
     JOIN kategori_layanan k ON sl.kategori_id = k.id WHERE sl.id = ?`
  ).get(req.params.id);
  if (!row) return res.status(404).json({ error: 'Sub layanan tidak ditemukan' });
  res.json(row);
});

export default router;
