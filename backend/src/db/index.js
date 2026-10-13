// Zona waktu WAJIB WIB. Timestamp DB memakai datetime('now','+7 hours') secara EKSPLISIT
// (bukan 'localtime') supaya tetap WIB di semua platform — termasuk Windows, di mana
// SQLite localtime() TIDAK menghormati env TZ=Asia/Jakarta (bug C runtime Windows: balik
// UTC+1). Baris TZ di bawah tetap dipasang untuk operasi Date di Node (jadwal laporan
// harian, dsb.), BUKAN untuk SQLite.
process.env.TZ = 'Asia/Jakarta';

import Database from 'better-sqlite3';
import { mkdirSync, readFileSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));

let db;

export function getDb() {
  if (!db) {
    // DB_PATH dibaca LAZY di sini: dotenv.config() baru jalan setelah modul ini dievaluasi
    // (ESM menghoist import), jadi const level-modul akan mengabaikan DB_PATH di .env.
    const DB_PATH = process.env.DB_PATH || join(__dirname, '../../data/dukcapil.db');
    // Folder database belum tentu ada (mis. project baru di-clone dan folder data/ belum dibuat,
    // atau DB sengaja dihapus untuk reset) — buat otomatis, kalau tidak better-sqlite3 gagal start.
    mkdirSync(dirname(DB_PATH), { recursive: true });
    db = new Database(DB_PATH);
    db.pragma('journal_mode = WAL');
    db.pragma('foreign_keys = ON');
  }
  return db;
}

// Kolom yang ditambahkan setelah rilis pertama. Database yang sudah terisi tetap jalan tanpa
// migrasi manual: kolom yang belum ada ditambahkan lewat ALTER TABLE saat start.
const ADDED_COLUMNS = [
  ['sub_layanan', 'lokasi', "TEXT NOT NULL DEFAULT 'kecamatan'"],
  ['sub_layanan', 'catatan_hadir', 'TEXT'],
  ['dokumen_upload', 'superseded_at', 'TEXT'],
  ['riwayat_status', 'meta', 'TEXT'],
  ['riwayat_status', 'attempts', 'INTEGER NOT NULL DEFAULT 0'],
  ['riwayat_status', 'last_error', 'TEXT'],
  ['riwayat_status', 'claimed_at', 'TEXT'],
  ['pengajuan', 'lokasi_id', 'INTEGER REFERENCES lokasi_layanan(id)'],
  // When the rating was given (not updated_at, which drifts on later status changes).
  ['pengajuan', 'rated_at', 'TEXT'],
  // Field isian tambahan per layanan (JSON) + penanda pengelola khusus Superadmin.
  ['sub_layanan', 'field_tambahan_json', 'TEXT'],
  ['sub_layanan', 'khusus_superadmin', 'INTEGER NOT NULL DEFAULT 0'],
  // Jawaban field tambahan untuk satu tiket (JSON object).
  ['pengajuan', 'data_tambahan', 'TEXT'],
  // When the password last changed — tokens issued before this moment are rejected.
  ['petugas', 'password_changed_at', 'TEXT'],
];

function migrate(database) {
  const added = [];
  for (const [table, column, ddl] of ADDED_COLUMNS) {
    const columns = database.prepare(`PRAGMA table_info(${table})`).all().map((c) => c.name);
    if (columns.includes(column)) continue;
    database.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${ddl}`);
    added.push(`${table}.${column}`);
  }
  // Legacy rows: rated_at didn't exist when the rating was stored; updated_at is the best
  // available approximation (it drifts only for rows that changed status after rating).
  // Idempotent: fills only rows that have a rating but no rated_at.
  database.prepare(
    "UPDATE pengajuan SET rated_at = updated_at WHERE rating IS NOT NULL AND rated_at IS NULL"
  ).run();
  if (added.length) console.log(`[DB] Kolom baru ditambahkan: ${added.join(', ')}`);
}

// Tabel sisa dari rancangan awal yang tidak dipakai kode mana pun. Sesi percakapan warga
// disimpan bot di wa-bot/data/conversations (satu berkas JSON per nomor), jadi tabel ini mati.
// Dibuang HANYA kalau benar-benar kosong supaya tidak menghapus data tanpa sengaja.
const DEAD_TABLES = ['bot_sessions'];

function dropDeadTables(database) {
  for (const table of DEAD_TABLES) {
    const exists = database
      .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?")
      .get(table);
    if (!exists) continue;
    const { count } = database.prepare(`SELECT COUNT(*) as count FROM ${table}`).get();
    if (count === 0) {
      database.exec(`DROP TABLE ${table}`);
      console.log(`[DB] Tabel ${table} kosong dan sudah tidak dipakai — dibersihkan.`);
    }
  }
}

// Data yang terlanjur berlipat dari seed lama harus dirapikan SEBELUM schema dijalankan, karena
// schema membuat index unik kelurahan — index itu gagal dibuat kalau baris duplikat masih ada.
// Baris pertama (id terkecil) dipertahankan; sisanya dihapus. Tidak ada tabel lain yang mengacu
// ke kelurahan.id, jadi penghapusan ini tidak memutus relasi.
function dedupeKelurahan(database) {
  const table = database
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'kelurahan'")
    .get();
  if (!table) return;
  const { count } = database
    .prepare(
      `SELECT COUNT(*) as count FROM kelurahan
       WHERE id NOT IN (SELECT MIN(id) FROM kelurahan GROUP BY kecamatan_id, nama)`
    )
    .get();
  if (!count) return;
  database
    .prepare(
      `DELETE FROM kelurahan
       WHERE id NOT IN (SELECT MIN(id) FROM kelurahan GROUP BY kecamatan_id, nama)`
    )
    .run();
  console.log(`[DB] ${count} baris kelurahan duplikat dihapus (seed lama dijalankan berulang).`);
}

// warga.no_wa must map to exactly one row (code assumes one row per number: bot create does
// find-or-insert, lid-map heals by number). Merge duplicates BEFORE the unique index exists:
// keep the newest row, delete older ones ONLY when no pengajuan references them — rows still
// linked to pengajuan are left alone and handled by the index-creation fallback below.
function dedupeWargaNoWa(database) {
  const table = database
    .prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'warga'")
    .get();
  if (!table) return;
  const dup = database
    .prepare(
      `SELECT no_wa FROM warga WHERE no_wa IS NOT NULL AND no_wa != '' GROUP BY no_wa HAVING COUNT(*) > 1`
    )
    .all();
  if (!dup.length) return;
  let buang = 0;
  const gabung = database.transaction(() => {
    for (const { no_wa } of dup) {
      const rows = database.prepare('SELECT id FROM warga WHERE no_wa = ? ORDER BY id').all(no_wa);
      const keeper = rows[rows.length - 1].id;
      for (const r of rows) {
        if (r.id === keeper) continue;
        const linked = database
          .prepare('SELECT COUNT(*) AS n FROM pengajuan WHERE warga_id = ?')
          .get(r.id).n;
        if (linked) continue;
        database.prepare('DELETE FROM warga WHERE id = ?').run(r.id);
        buang += 1;
      }
    }
  });
  gabung();
  if (buang) console.log(`[DB] ${buang} baris warga duplikat no_wa dihapus (baris yang masih dirujuk pengajuan dipertahankan).`);
}

export function initDb() {
  const database = getDb();
  dedupeKelurahan(database);
  dedupeWargaNoWa(database);
  const schema = readFileSync(join(__dirname, 'schema.sql'), 'utf-8');
  database.exec(schema);
  migrate(database);
  dropDeadTables(database);
  // UNIQUE index lives here rather than in schema.sql on purpose: schema.exec() failure would
  // abort boot on a database that still carries unmergeable duplicates. Degrade to a warning —
  // the index hardens lid-map/create against ambiguity, it must never block startup.
  try {
    database.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_warga_no_wa_unique ON warga(no_wa)');
  } catch (e) {
    console.warn(`[DB] Peringatan: index unik warga(no_wa) tidak dapat dibuat (duplikat tersisa): ${e.message}`);
  }
  console.log('[DB] Schema initialized');
  return database;
}
