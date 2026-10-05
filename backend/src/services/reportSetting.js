// Pengaturan Laporan Otomatis (baris tunggal id=1). Dikonfigurasi Superadmin lewat dashboard,
// dibaca bot tiap tick. Lihat backend/src/db/schema.sql (tabel pengaturan_laporan).
import { getDb } from '../db/index.js';

export const FREQUENCIES = ['daily', 'weekly', 'monthly', 'yearly'];

// Pastikan baris tunggal ada (DB lama belum punya baris). Idempotent.
function ensureRow(db) {
  db.prepare('INSERT OR IGNORE INTO pengaturan_laporan (id) VALUES (1)').run();
}

export function getReportSetting() {
  const db = getDb();
  ensureRow(db);
  return db.prepare('SELECT * FROM pengaturan_laporan WHERE id = 1').get();
}

function isIntIn(value, min, max) {
  return Number.isInteger(value) && value >= min && value <= max;
}

// Validasi + simpan. Mengembalikan { error } bila tidak valid, atau { setting } bila sukses.
export function updateReportSetting(payload = {}) {
  const db = getDb();
  ensureRow(db);

  const enabled = payload.enabled ? 1 : 0;

  const frequency = String(payload.frequency || 'daily');
  if (!FREQUENCIES.includes(frequency)) {
    return { error: `Frekuensi harus salah satu dari: ${FREQUENCIES.join(', ')}` };
  }

  const hour = Number(payload.hour);
  if (!isIntIn(hour, 0, 23)) return { error: 'Jam harus bilangan bulat 0-23 (WIB)' };

  // Field kondisional: wajib sesuai frekuensi, null bila tidak relevan.
  let weekday = null;
  let dayOfMonth = null;
  let month = null;

  if (frequency === 'weekly') {
    weekday = Number(payload.weekday);
    if (!isIntIn(weekday, 0, 6)) return { error: 'Hari (weekday) mingguan harus 0-6 (0=Minggu)' };
  }
  if (frequency === 'monthly' || frequency === 'yearly') {
    dayOfMonth = Number(payload.day_of_month);
    if (!isIntIn(dayOfMonth, 1, 31)) return { error: 'Tanggal harus bilangan bulat 1-31' };
  }
  if (frequency === 'yearly') {
    month = Number(payload.month);
    if (!isIntIn(month, 1, 12)) return { error: 'Bulan harus bilangan bulat 1-12' };
  }

  const recipient = payload.recipient ? String(payload.recipient).replace(/\D/g, '') : null;
  if (recipient && !/^62\d{8,14}$/.test(recipient)) {
    return { error: 'Nomor penerima harus format WhatsApp (62...) atau dikosongkan' };
  }

  db.prepare(
    `UPDATE pengaturan_laporan
     SET enabled = ?, frequency = ?, hour = ?, weekday = ?, day_of_month = ?, month = ?,
         recipient = ?, updated_at = datetime('now', '+7 hours')
     WHERE id = 1`
  ).run(enabled, frequency, hour, weekday, dayOfMonth, month, recipient);

  return { setting: getReportSetting() };
}

// Bot menandai periode terakhir yang sudah dikirim (anti dobel).
export function markReportSent(period) {
  const db = getDb();
  ensureRow(db);
  db.prepare(
    `UPDATE pengaturan_laporan SET last_sent_period = ?, updated_at = datetime('now', '+7 hours') WHERE id = 1`
  ).run(period ? String(period) : null);
}
