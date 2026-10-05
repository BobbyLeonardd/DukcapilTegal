import { getDb } from '../db/index.js';

export function generateAntreanNumber(kecamatanId, lokasiId = null) {
  const db = getDb();

  if (lokasiId) {
    const lok = db.prepare('SELECT id, nama FROM lokasi_layanan WHERE id = ?').get(lokasiId);
    if (lok) {
      const row = db.prepare(
        `SELECT MAX(CAST(substr(nomor_antrean, instr(nomor_antrean, '-') + 1) AS INTEGER)) AS max_seq
         FROM pengajuan
         WHERE lokasi_id = ? AND tanggal_antrean = date('now', '+7 hours')`
      ).get(lokasiId);

      const seq = (row?.max_seq || 0) + 1;
      return `JB${lokasiId}-${String(seq).padStart(3, '0')}`;
    }
  }

  const kec = db.prepare('SELECT kode_antrean FROM kecamatan WHERE id = ?').get(kecamatanId);
  if (!kec) throw new Error('Kecamatan not found');

  // Use MAX sequence (not COUNT) so deleted rows never cause duplicates.
  // ponytail: single-process better-sqlite3 — if multiple backends ever share the DB,
  // move to an antrean_counter table with UPDATE ... RETURNING.
  const row = db.prepare(
    `SELECT MAX(CAST(substr(nomor_antrean, instr(nomor_antrean, '-') + 1) AS INTEGER)) AS max_seq
     FROM pengajuan
     WHERE kecamatan_id = ? AND lokasi_id IS NULL AND tanggal_antrean = date('now', '+7 hours')`
  ).get(kecamatanId);

  const seq = (row?.max_seq || 0) + 1;
  return `${kec.kode_antrean}-${String(seq).padStart(3, '0')}`;
}

export function addRiwayat(pengajuanId, status, catatan, actorType, actorId) {
  const db = getDb();
  db.prepare(
    `INSERT INTO riwayat_status (pengajuan_id, status, catatan, actor_type, actor_id) VALUES (?, ?, ?, ?, ?)`
  ).run(pengajuanId, status, catatan || null, actorType, actorId || null);
}

export function updatePengajuanStatus(pengajuanId, status, catatan, petugasId) {
  const db = getDb();
  // UPDATE + riwayat jadi SATU transaksi: pemanggil (diambil/batalkan) tidak selalu membungkus
  // sendiri; bila dipanggil di dalam transaksi lain otomatis jadi savepoint (better-sqlite3).
  const jalankan = db.transaction(() => {
    db.prepare(
      `UPDATE pengajuan SET status = ?, catatan_petugas = ?, petugas_id = ?, updated_at = datetime('now', '+7 hours') WHERE id = ?`
    ).run(status, catatan, petugasId, pengajuanId);
    addRiwayat(pengajuanId, status, catatan, 'petugas', petugasId);
  });
  jalankan();
}

// Status yang masih dianggap "di dalam antrean" (belum tuntas / batal / kadaluarsa).
// Dipakai bersama oleh posisi antrean, estimasi tunggu, dan spam guard supaya definisinya satu.
export const OPEN_STATUSES = ['DIAJUKAN', 'MENUNGGU_VERIFIKASI', 'VALID', 'DIPROSES'];

// Tandai SELESAI dan isi estimasi selesai dari estimasi sub-layanan.
export function markDiproses(pengajuanId, catatan, petugasId, estimasiMenit) {
  const db = getDb();
  const estimasi = Number(estimasiMenit) > 0 ? Number(estimasiMenit) : 15;
  let estimasiSelesai = null;
  const jalankan = db.transaction(() => {
    db.prepare(
      `UPDATE pengajuan
       SET status = 'DIPROSES', catatan_petugas = ?, petugas_id = ?,
           estimasi_selesai = datetime('now', '+7 hours', ?),
           updated_at = datetime('now', '+7 hours')
       WHERE id = ?`
    ).run(catatan, petugasId, `+${estimasi} minutes`, pengajuanId);
    addRiwayat(pengajuanId, 'DIPROSES', catatan, 'petugas', petugasId);
    estimasiSelesai = db.prepare('SELECT estimasi_selesai FROM pengajuan WHERE id = ?').get(pengajuanId).estimasi_selesai;
  });
  jalankan();
  return estimasiSelesai;
}

// Tutup tiket DIAJUKAN yang telantar (warga berhenti di tengah upload / bot restart).
// Tiket ditandai EXPIRED supaya tidak lagi dihitung antrean aktif dan tidak mengunci warga
// (spam guard hanya menghitung status OPEN).
export function expireStalePengajuan(maxAgeHours = 48) {
  const db = getDb();
  const rows = db.prepare(
    `SELECT id, nomor_antrean FROM pengajuan
     WHERE status = 'DIAJUKAN'
       AND created_at <= datetime('now', '+7 hours', ?)`
  ).all(`-${Number(maxAgeHours)} hours`);

  const close = db.transaction((tickets) => {
    for (const t of tickets) {
      db.prepare(
        `UPDATE pengajuan SET status = 'EXPIRED', updated_at = datetime('now', '+7 hours') WHERE id = ?`
      ).run(t.id);
      addRiwayat(t.id, 'EXPIRED', `Pengajuan ditutup otomatis (telantar > ${maxAgeHours} jam)`, 'system', null);
    }
  });
  close(rows);
  return rows;
}
