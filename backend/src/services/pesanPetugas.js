// Pesan petugas ke warga, dikirim lewat NOMOR BOT — bukan nomor pribadi petugas.
//
// Dua baris ditulis dalam SATU transaksi ke riwayat_status (tabel yang sudah ada):
//   NOTIF_QUEUED   → perintah kirim untuk bot (disembunyikan dari Timeline, lihat GET /:id)
//   PESAN_PETUGAS  → jejak audit yang TAMPIL di Timeline pengajuan
//
// Tidak ada tabel/kolom baru: kolom status memang sudah berisi nilai campuran
// (status pengajuan + NOTIF_*), jadi PESAN_PETUGAS mengikuti pola yang sama.
import { getDb } from '../db/index.js';

export function queuePesanPetugas(pengajuanId, pesan, petugasId) {
  const db = getDb();
  const jalankan = db.transaction(() => {
    db.prepare(
      `INSERT INTO riwayat_status (pengajuan_id, status, catatan, actor_type, actor_id, meta)
       VALUES (?, 'NOTIF_QUEUED', ?, 'system', NULL, ?)`
    ).run(pengajuanId, pesan, JSON.stringify({ kind: 'pesan_petugas' }));
    db.prepare(
      `INSERT INTO riwayat_status (pengajuan_id, status, catatan, actor_type, actor_id)
       VALUES (?, 'PESAN_PETUGAS', ?, 'petugas', ?)`
    ).run(pengajuanId, pesan, petugasId || null);
  });
  jalankan();
}
