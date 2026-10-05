import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import { randomBytes } from 'crypto';
import { existsSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, resolve, sep } from 'path';
import { initDb, getDb } from './db/index.js';
import authRoutes from './routes/auth.js';
import pengajuanRoutes from './routes/pengajuan.js';
import botRoutes from './routes/bot.js';
import publicRoutes from './routes/public.js';
import lokasiRoutes from './routes/lokasi.js';
import pengaturanRoutes from './routes/pengaturan.js';
import { authMiddleware } from './middleware/auth.js';
import { botApiKeyMiddleware } from './middleware/botAuth.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
dotenv.config();
dotenv.config({ path: resolve(__dirname, '../.env') });

// Semua waktu disimpan WIB EKSPLISIT via datetime('now', '+7 hours') di SQL (schema, service,
// route, seed) — BUKAN 'localtime'. process.env.TZ di bawah memasok operasi Date di Node
// (batas hari & laporan harian), bukan nilai SQLite.
process.env.TZ = 'Asia/Jakarta';

// Jangan pakai secret default yang tertulis di kode: siapa pun yang memegang repo bisa memalsukan
// token role superadmin. Produksi: berhenti. Non-produksi: pakai secret acak per-boot supaya demo
// tetap jalan tanpa kunci publik (sesi login hangus saat restart — set JWT_SECRET di .env).
// Guard sengaja di ATAS initDb(): boot yang batal karena secret kurang tidak boleh sempat
// membuka/memigrasi database sama sekali. Guard ini hanya membaca env, aman dipindah.
const DEFAULT_JWT_SECRET = 'dukcapil-tegal-secret-key-change-in-production';
if (!process.env.JWT_SECRET || process.env.JWT_SECRET === DEFAULT_JWT_SECRET) {
  if (process.env.NODE_ENV === 'production') {
    console.error('[BOOT] JWT_SECRET must be set to a strong random value in production. Aborting.');
    process.exit(1);
  }
  process.env.JWT_SECRET = randomBytes(32).toString('hex');
  console.warn('[BOOT] JWT_SECRET tidak diset — memakai secret acak per-boot. Set JWT_SECRET di .env untuk sesi tahan restart.');
}

initDb();

const app = express();
const PORT = process.env.BACKEND_PORT || 3001;

// Di belakang reverse proxy (nginx), req.ip = 127.0.0.1 tanpa ini, sehingga rate limit per-IP
// dan catatan IP login jadi tak bermakna. Default MATI supaya X-Forwarded-For tidak bisa
// dipalsukan saat backend diekspos langsung. Set TRUST_PROXY=1 HANYA bila berjalan di belakang
// TEPAT SATU reverse proxy; jangan pakai nilai 'true' (mempercayai semua hop → bisa spoof).
if (process.env.TRUST_PROXY) {
  const hop = Number(process.env.TRUST_PROXY);
  // Hanya integer ≥ 0 yang diterima. Nilai lain ('true', kata acak) mempercayai SEMUA hop →
  // X-Forwarded-For bisa dipalsukan dan mencemari req.ip (rate limit login jadi salah kunci).
  if (Number.isInteger(hop) && hop >= 0) {
    app.set('trust proxy', hop);
  } else {
    console.warn('[BOOT] TRUST_PROXY harus berupa angka hop (mis. 1). Nilai diabaikan.');
  }
}

const allowedOrigins = (process.env.CORS_ORIGINS || 'http://localhost:3000')
  .split(',')
  .map((o) => o.trim())
  .filter(Boolean);

app.use(
  cors({
    origin: allowedOrigins,
    methods: ['GET', 'POST', 'PATCH', 'PUT', 'DELETE', 'OPTIONS'],
  })
);
// Batas ukuran body JSON ditulis eksplisit supaya perilakunya pasti (bukan warisan default
// library yang bisa berubah). Berkas unggahan TIDAK lewat jalur ini (pakai multipart).
app.use(express.json({ limit: '1mb' }));

// The extended query parser turns `?a=1&a=2` (or `?a[b]=c`) into an array/object. Binding
// those into a `?` placeholder makes better-sqlite3 throw RangeError → 500 instead of a client
// error. Reject once, globally: no route accepts array/object query parameters (every
// req.query use in the codebase is scalar).
app.use((req, res, next) => {
  for (const value of Object.values(req.query)) {
    if (value !== null && typeof value === 'object') {
      return res.status(400).json({ error: 'Parameter query tidak valid.' });
    }
  }
  next();
});

const uploadRoot = resolve(process.env.UPLOAD_DIR || './uploads');
// `?token=` exists only because <img>/new-tab cannot send an Authorization header. Containment:
// this route is the ONLY place the query token is ever read (every other route ignores it and
// falls back to the normal 401), GET-only, and responses authenticated through it are marked
// no-store so a shared cache never keeps a URL that embeds a bearer token.
app.get('/uploads/:filename', (req, res, next) => {
  if (req.method === 'GET' && !req.headers.authorization && typeof req.query.token === 'string' && req.query.token) {
    req.headers.authorization = `Bearer ${req.query.token}`;
    res.set('Cache-Control', 'private, no-store');
  }
  next();
}, authMiddleware, (req, res) => {
  const filename = req.params.filename;
  const filePath = resolve(uploadRoot, filename);
  if (filePath !== uploadRoot && !filePath.startsWith(uploadRoot + sep)) {
    return res.status(400).json({ error: 'Path tidak valid' });
  }

  const db = getDb();
  const doc = db.prepare(
    'SELECT d.id, p.kecamatan_id, p.lokasi_id FROM dokumen_upload d JOIN pengajuan p ON p.id = d.pengajuan_id WHERE d.file_path = ?'
  ).get(filename);
  if (!doc) return res.status(404).json({ error: 'Berkas tidak ditemukan' });
  // Petugas tidak boleh mengunduh berkas dari kecamatan lain, DAN tidak boleh mengunduh berkas
  // tiket jemput-bola (lokasi_id terisi) — sama seperti scoping daftar pengajuan.
  if (req.user.role !== 'superadmin' && (doc.kecamatan_id !== req.user.kecamatan_id || doc.lokasi_id)) {
    return res.status(403).json({ error: 'Akses ditolak' });
  }
  // Existence check comes AFTER authorization: probing filenames must not reveal which files
  // are on disk to callers that would receive 403 anyway (404-vs-403 oracle).
  if (!existsSync(filePath)) return res.status(404).json({ error: 'Berkas tidak ditemukan' });
  res.sendFile(filePath);
});

app.get('/api/health', (req, res) => {
  res.json({ status: 'ok', service: 'dukcapil-backend' });
});

app.use('/api/auth', authRoutes);
app.use('/api/pengajuan', pengajuanRoutes);
app.use('/api/bot', botApiKeyMiddleware, botRoutes);
app.use('/api/lokasi', lokasiRoutes);
app.use('/api/pengaturan', pengaturanRoutes);
app.use('/api', publicRoutes);

// JSON 404 for any /api path that matched no route above. Without this they fell through to
// the SPA fallback and got Express's default HTML 404 instead of a machine-readable body.
app.use('/api', (req, res) => {
  res.status(404).json({ error: 'Endpoint tidak ditemukan.' });
});

// Sajikan dashboard frontend (hasil build Vite) jika direktori dist/ tersedia
const clientDist = resolve(process.env.CLIENT_DIST || '../web-dashboard/dist');
if (existsSync(clientDist)) {
  app.use(express.static(clientDist));
  app.get('*', (req, res, next) => {
    if (req.path.startsWith('/api') || req.path.startsWith('/uploads')) {
      return next();
    }
    res.sendFile(resolve(clientDist, 'index.html'));
  });
}

// Penanganan galat terpusat. Bedakan dua jenis supaya perilaku API benar:
//  - galat yang disebabkan PERMINTAAN salah (JSON rusak, body terlalu besar, dsb.) → 400/413
//    dengan pesan Bahasa Indonesia; ini kesalahan pemanggil, bukan kerusakan server.
//  - galat lain (tak terduga) → 500 generik, detail asli hanya dicatat di log agar tidak bocor.
app.use((err, req, res, next) => {
  // body-parser menandai galatnya dengan `type`/`status`/`statusCode`.
  const status = Number(err?.status || err?.statusCode || 0);
  if (err?.type === 'entity.parse.failed' || (status >= 400 && status < 500)) {
    const pesan =
      err?.type === 'entity.parse.failed'
        ? 'Format JSON pada isi permintaan tidak valid.'
        : err?.type === 'entity.too.large'
          ? 'Isi permintaan terlalu besar.'
          : 'Permintaan tidak valid.';
    return res.status(status >= 400 && status < 500 ? status : 400).json({ error: pesan });
  }

  console.error('[ERROR]', err);
  res.status(500).json({ error: 'Internal server error' });
});

// Default 127.0.0.1: DB berisi PII dan static yang sudah served oleh proxy publik tidak butuh
// interface lain. Untuk akses langsung dari perangkat lain (demo LAN), set HOST=0.0.0.0 di .env.
const HOST = process.env.HOST || '127.0.0.1';
const server = app.listen(PORT, HOST, () => {
  console.log(`[Backend] Running on http://${HOST}:${PORT}`);
});

// Port bentrok adalah kesalahan yang paling sering terjadi saat pemasangan (menjalankan
// backend dua kali, atau ada aplikasi lain memakai port yang sama). Pesan bawaan Node
// (stack trace EADDRINUSE) membingungkan pengguna non-teknis, jadi diganti dengan arahan
// yang bisa langsung ditindaklanjuti, lalu keluar dengan rapi (bukan crash).
server.on('error', (err) => {
  if (err?.code === 'EADDRINUSE') {
    console.error('');
    console.error(`[Backend] GAGAL DIJALANKAN — port ${PORT} sedang dipakai program lain.`);
    console.error('  Kemungkinan: backend ini masih jalan di jendela terminal lain,');
    console.error('  atau ada aplikasi lain memakai port yang sama.');
    console.error('');
    console.error('  Cara mengatasi:');
    console.error('    1) Tutup jendela terminal tempat backend sebelumnya berjalan (Ctrl+C), lalu jalankan lagi.');
    console.error(`    2) Atau pakai port lain: ubah BACKEND_PORT di backend/.env (mis. 3002),`);
    console.error('       lalu samakan BACKEND_API_URL di wa-bot/.env dan CORS_ORIGINS di backend/.env.');
    console.error('');
    process.exit(1);
  }
  console.error('[Backend] Gagal dijalankan:', err?.message || err);
  process.exit(1);
});
