import jwt from 'jsonwebtoken';
import { getDb } from '../db/index.js';

// Read lazily (dotenv runs after ESM imports); boot guard in index.js guarantees a value after
// startup, so a missing secret here is an internal misconfig — fail loudly instead of silently
// falling back to the repo-public string.
const JWT_SECRET = () => {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error('JWT_SECRET tidak tersedia');
  return secret;
};

export function generateToken(petugas) {
  return jwt.sign(
    { id: petugas.id, username: petugas.username, role: petugas.role, kecamatan_id: petugas.kecamatan_id },
    JWT_SECRET(),
    { expiresIn: '24h' }
  );
}

export function authMiddleware(req, res, next) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Token tidak ditemukan' });
  }
  const token = header.split(' ')[1];
  try {
    const decoded = jwt.verify(token, JWT_SECRET(), { algorithms: ['HS256'] });
    // Role/kecamatan dibaca FRESH dari DB tiap request (bukan klaim token yang beku 24 jam):
    // perampokan token tidak bisa dipakai setelah akun diturunkan role-nya/dipindah kecamatan/
    // dinonaktifkan. Satu statement — lookup password_changed_at yang sudah ada diperluas.
    // Constraint token: iat (<password_changed_at) tetap merampokkan sesi lama setelah ganti sandi.
    if (decoded.id) {
      const row = getDb().prepare(
        'SELECT username, role, kecamatan_id, password_changed_at FROM petugas WHERE id = ?'
      ).get(decoded.id);
      if (!row) return res.status(401).json({ error: 'Akun tidak aktif. Silakan masuk kembali.' });
      req.user = {
        id: decoded.id,
        username: row.username,
        role: row.role,
        kecamatan_id: row.kecamatan_id,
      };
      const ubah = row.password_changed_at;
      if (ubah) {
        const ubahMs = Date.parse(String(ubah).replace(' ', 'T') + '+07:00');
        if (Number.isFinite(ubahMs) && (decoded.iat || 0) < Math.floor(ubahMs / 1000)) {
          return res.status(401).json({ error: 'Sesi kedaluwarsa setelah perubahan kata sandi. Silakan masuk kembali.' });
        }
      }
      next();
      return;
    }
    // Token tanpa `id` tidak pernah sah (semua token sah membawa id).
    return res.status(401).json({ error: 'Token tidak valid' });
  } catch {
    return res.status(401).json({ error: 'Token tidak valid' });
  }
}

export function requireRole(...roles) {
  return (req, res, next) => {
    if (!req.user || !roles.includes(req.user.role)) {
      return res.status(403).json({ error: 'Akses ditolak' });
    }
    next();
  };
}

export function getKecamatanFilter(req) {
  if (req.user.role === 'superadmin') {
    return req.query.kecamatan_id || null;
  }
  // requireKecamatanScope sudah menjamin nilai ini ada untuk role petugas. Kalau tidak ada,
  // kembalikan -1 supaya query tidak pernah mengembalikan data kecamatan lain.
  return req.user.kecamatan_id || -1;
}

// Petugas WAJIB terpetakan ke satu kecamatan. Tanpa ini, filter kecamatan jadi kosong dan
// query pengajuan tidak terfilter (= petugas bisa melihat seluruh kecamatan).
export function requireKecamatanScope(req, res, next) {
  if (req.user.role === 'superadmin') return next();
  if (!req.user.kecamatan_id) {
    return res.status(403).json({ error: 'Akun petugas belum dipetakan ke kecamatan' });
  }
  next();
}
