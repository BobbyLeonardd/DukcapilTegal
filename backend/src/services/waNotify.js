// WA notification service
// Backend menyimpan notifikasi sebagai baris riwayat_status berstatus 'NOTIF_QUEUED';
// bot mengambilnya lewat polling lalu melaporkan mana yang terkirim / gagal.

import { getDb } from '../db/index.js';

const MAX_ATTEMPTS = 5;
// Baris NOTIF_SENDING yang tidak dilaporkan dalam rentang ini dianggap nyangkut (bot mati setelah
// klaim, atau laporan "sent" gagal) dan dikembalikan ke antrean agar tidak menggantung selamanya.
const CLAIM_TIMEOUT_MINUTES = 10;

// kind: opsional { prompt_rating: true } — disimpan sebagai meta terstruktur supaya bot tidak
// perlu menebak jenis notifikasi dari isi teks pesan.
export function queueNotification(pengajuanId, message, kind = null) {
  const db = getDb();
  db.prepare(
    `INSERT INTO riwayat_status (pengajuan_id, status, catatan, actor_type, actor_id, meta)
     VALUES (?, 'NOTIF_QUEUED', ?, 'system', NULL, ?)`
  ).run(pengajuanId, message, kind ? JSON.stringify(kind) : null);
}

function reclaimStaleClaims(db) {
  db.prepare(
    `UPDATE riwayat_status SET status = 'NOTIF_QUEUED', claimed_at = NULL
     WHERE status = 'NOTIF_SENDING'
       AND (claimed_at IS NULL OR claimed_at <= datetime('now', '+7 hours', ?))`
  ).run(`-${CLAIM_TIMEOUT_MINUTES} minutes`);
}

export function getPendingNotifications() {
  const db = getDb();
  // Kembalikan dulu klaim telantar, baru ambil yang siap dikirim.
  reclaimStaleClaims(db);
  // Dead-letter: a row whose attempts already hit MAX but was never reported (bot died right
  // after claim, "sent" report lost) would otherwise sit in NOTIF_QUEUED forever — the SELECT
  // below filters attempts < MAX, so it would never surface again. Reclaim above runs first:
  // stale SENDING rows re-enter QUEUED with their incremented attempts and land here.
  db.prepare(
    `UPDATE riwayat_status SET status = 'NOTIF_FAILED', claimed_at = NULL
     WHERE status = 'NOTIF_QUEUED' AND attempts >= ?`
  ).run(MAX_ATTEMPTS);
  return db.prepare(
    `SELECT rs.id, rs.pengajuan_id, rs.catatan as message, rs.meta, rs.attempts,
            p.no_wa, p.nomor_antrean
     FROM riwayat_status rs
     JOIN pengajuan p ON rs.pengajuan_id = p.id
     WHERE rs.status = 'NOTIF_QUEUED' AND rs.attempts < ?
     ORDER BY rs.created_at ASC
     LIMIT 50`
  ).all(MAX_ATTEMPTS);
}

// Klaim sekelompok notifikasi SEBELUM dikirim: tandai NOTIF_SENDING + naikkan attempts sekali di
// sini. Ini mencegah pengiriman ganda bila laporan "sent" gagal. Mengembalikan id yang benar-benar
// berhasil diklaim (baris yang sudah tidak QUEUED / attempts habis dilewati).
export function claimNotifications(ids) {
  if (!Array.isArray(ids) || !ids.length) return [];
  const db = getDb();
  const claim = db.prepare(
    `UPDATE riwayat_status
     SET status = 'NOTIF_SENDING', claimed_at = datetime('now', '+7 hours'), attempts = attempts + 1
     WHERE id = ? AND status = 'NOTIF_QUEUED' AND attempts < ?`
  );
  const claimed = [];
  const run = db.transaction((list) => {
    for (const raw of list) {
      const id = Number(raw);
      if (!Number.isInteger(id)) continue;
      if (claim.run(id, MAX_ATTEMPTS).changes) claimed.push(id);
    }
  });
  run(ids);
  return claimed;
}

export function markNotificationSent(ids) {
  if (!Array.isArray(ids) || !ids.length) return 0;
  const db = getDb();
  const placeholders = ids.map(() => '?').join(',');
  // Status guard: only rows the bot actually CLAIMED (NOTIF_SENDING) may flip to SENT.
  // Reporting an id that was never claimed would silently drop a queued notification that
  // no one ever sent. Failure reports are guarded the same way (see markNotificationAttempt).
  return db.prepare(
    `UPDATE riwayat_status SET status = 'NOTIF_SENT', last_error = NULL, claimed_at = NULL
     WHERE id IN (${placeholders}) AND status = 'NOTIF_SENDING'`
  ).run(...ids).changes;
}

// Percobaan gagal: attempts sudah dinaikkan saat claim. Bila belum habis → kembalikan ke QUEUED
// (coba lagi); bila sudah mencapai batas → NOTIF_FAILED supaya nomor tidak valid berhenti dicoba.
export function markNotificationAttempt(failures) {
  if (!Array.isArray(failures) || !failures.length) return { retried: 0, failed: 0 };
  const db = getDb();
  const giveUp = db.prepare(
    `UPDATE riwayat_status SET status = 'NOTIF_FAILED', claimed_at = NULL, last_error = ?
     WHERE id = ? AND status = 'NOTIF_SENDING' AND attempts >= ?`
  );
  const requeue = db.prepare(
    `UPDATE riwayat_status SET status = 'NOTIF_QUEUED', claimed_at = NULL, last_error = ?
     WHERE id = ? AND status = 'NOTIF_SENDING' AND attempts < ?`
  );
  let retried = 0;
  let failed = 0;
  const run = db.transaction((items) => {
    for (const item of items) {
      const id = Number(item && item.id);
      if (!Number.isInteger(id)) continue;
      const error = String((item && item.error) || 'unknown error').slice(0, 500);
      failed += giveUp.run(error, id, MAX_ATTEMPTS).changes;
      retried += requeue.run(error, id, MAX_ATTEMPTS).changes;
    }
  });
  run(failures);
  return { retried, failed };
}

// Ringkasan kesehatan antrean notifikasi (dipakai dashboard pusat).
export function getNotificationHealth() {
  const db = getDb();
  const row = db.prepare(
    `SELECT
       SUM(CASE WHEN status IN ('NOTIF_QUEUED', 'NOTIF_SENDING') THEN 1 ELSE 0 END) AS pending,
       SUM(CASE WHEN status = 'NOTIF_FAILED' THEN 1 ELSE 0 END) AS failed
     FROM riwayat_status`
  ).get();
  return { pending: row.pending || 0, failed: row.failed || 0, maxAttempts: MAX_ATTEMPTS };
}

export { MAX_ATTEMPTS };
