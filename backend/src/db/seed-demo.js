// Data latihan untuk GLADI BERSIH presentasi — BUKAN data warga asli.
//
// Tujuan: dashboard tidak kosong saat latihan/demo (kartu statistik, grafik, tabel antrean, dan
// riwayat harian langsung ada isinya). Semua baris ditandai awalan nomor WA 62899… sehingga bisa
// dihapus bersih kapan saja tanpa menyentuh data asli.
//
// Jalankan:
//   npm run seed:demo            → isi tiket latihan (butuh `npm run seed` sudah dijalankan)
//   npm run seed:demo -- --clean → hapus semua tiket latihan + berkas contoh
//
// Sebelum demo resmi, jalankan --clean kalau tidak ingin ada tiket lama di daftar antrean.

// Zona waktu WAJIB WIB — data latihan memakai tanggal WIB, sama seperti backend (lihat db/index.js).
process.env.TZ = 'Asia/Jakarta';

// dotenv FIRST (ESM import order): DB_PATH/UPLOAD_DIR from backend/.env must be loaded before
// initDb() runs inside this module body.
import 'dotenv/config';
import { mkdirSync, writeFileSync, unlinkSync, existsSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { getDb, initDb } from './index.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const UPLOAD_DIR = process.env.UPLOAD_DIR || join(__dirname, '../../uploads');
const DEMO_WA_PREFIX = '62899';
const DEMO_TAG = '[latihan]';

const db = initDb();

// --- Berkas contoh: PDF satu halaman kecil supaya panel pratinjau dokumen benar-benar tampil ---
function tinyPdf(text) {
  const stream = `BT /F1 12 Tf 40 780 Td (${text.replace(/[()\\]/g, '')}) Tj ET`;
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = [];
  objects.forEach((obj, i) => {
    offsets.push(pdf.length);
    pdf += `${i + 1} 0 obj\n${obj}\nendobj\n`;
  });
  const xref = pdf.length;
  pdf += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
  for (const off of offsets) pdf += `${String(off).padStart(10, '0')} 00000 n \n`;
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(pdf, 'latin1');
}

function cleanDemo() {
  const rows = db.prepare(`SELECT id FROM pengajuan WHERE no_wa LIKE '${DEMO_WA_PREFIX}%'`).all();
  const files = db
    .prepare(
      `SELECT d.file_path FROM dokumen_upload d JOIN pengajuan p ON d.pengajuan_id = p.id
       WHERE p.no_wa LIKE '${DEMO_WA_PREFIX}%'`
    )
    .all();
  // dokumen_upload & riwayat_status punya ON DELETE CASCADE (foreign_keys = ON di getDb()).
  db.prepare(`DELETE FROM pengajuan WHERE no_wa LIKE '${DEMO_WA_PREFIX}%'`).run();
  db.prepare(`DELETE FROM lokasi_layanan WHERE keterangan LIKE '%${DEMO_TAG}%'`).run();
  let removed = 0;
  for (const f of files) {
    const path = join(UPLOAD_DIR, f.file_path);
    if (existsSync(path)) {
      unlinkSync(path);
      removed += 1;
    }
  }
  console.log(`[Demo] Dihapus: ${rows.length} tiket latihan, ${removed} berkas contoh.`);
}

// --- Rencana tiket: [status, umur (hari lalu), jam WIB, sub_layanan_id, rating] ---
const PLAN = [
  ['SELESAI', 9, 8, 1, 5],
  ['SELESAI', 9, 10, 6, 4],
  ['SELESAI', 8, 9, 2, 5],
  ['SELESAI', 7, 11, 8, 4],
  ['SELESAI', 6, 8, 14, 5],
  ['SELESAI', 5, 13, 7, 3],
  ['SELESAI', 3, 9, 21, 5],
  ['SELESAI', 2, 10, 30, 4],
  ['DIPROSES', 1, 9, 3, null],
  ['DIPROSES', 1, 11, 15, null],
  ['DIPROSES', 0, 8, 5, null],
  ['VALID', 0, 9, 9, null],
  ['VALID', 0, 10, 24, null],
  ['MENUNGGU_VERIFIKASI', 0, 8, 4, null],
  ['MENUNGGU_VERIFIKASI', 0, 9, 6, null],
  ['MENUNGGU_VERIFIKASI', 0, 11, 18, null],
  ['MENUNGGU_VERIFIKASI', 0, 13, 31, null],
  ['INVALID', 2, 10, 2, null],
  ['INVALID', 1, 14, 7, null],
  ['DIAJUKAN', 0, 15, 1, null],
  ['CANCELED', 4, 9, 8, null],
  ['EXPIRED', 5, 8, 6, null],
  ['EXPIRED', 4, 10, 14, null],
  ['SELESAI', 1, 14, 2, 5],
];

const NAMA = [
  'Ahmad Fauzi', 'Siti Aminah', 'Budi Santoso', 'Dewi Lestari', 'Rizki Pratama',
  'Nur Hidayah', 'Agus Setiawan', 'Rina Wulandari', 'Joko Susilo', 'Maya Puspita',
  'Hendra Gunawan', 'Lilis Suryani', 'Bambang Riyadi', 'Fitri Handayani', 'Dedi Kurniawan',
  'Wahyu Nugroho', 'Sri Mulyani', 'Tono Prasetyo', 'Yuni Kartika', 'Eko Prasetyo',
  'Ratna Dewi', 'Slamet Riyadi', 'Ani Susanti', 'Iwan Setiadi',
];

const CATATAN_TOLAK = [
  'Foto KTP-el terpotong, mohon difoto ulang seluruh permukaan.',
  'Kartu Keluarga yang diunggah bukan milik pemohon.',
];

function insertTickets() {
  mkdirSync(UPLOAD_DIR, { recursive: true });

  const insertPengajuan = db.prepare(
    `INSERT INTO pengajuan
       (nomor_antrean, kategori_id, sub_layanan_id, nik_input, nama_input, no_wa, kecamatan_id,
        status, catatan_petugas, petugas_id, rating, rating_komentar, estimasi_selesai,
        created_at, updated_at, finalized_at, tanggal_antrean)
     VALUES (@nomor_antrean, @kategori_id, @sub_layanan_id, @nik_input, @nama_input, @no_wa,
             @kecamatan_id, @status, @catatan_petugas, @petugas_id, @rating, @rating_komentar,
             @estimasi_selesai, @created_at, @updated_at, @finalized_at, @tanggal_antrean)`
  );
  const insertDokumen = db.prepare(
    `INSERT INTO dokumen_upload (pengajuan_id, jenis_dokumen, file_path, file_size, mime_type, uploaded_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  );
  const insertRiwayat = db.prepare(
    `INSERT INTO riwayat_status (pengajuan_id, status, catatan, actor_type, actor_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?)`
  );
  const nextSeq = db.prepare(
    `SELECT COUNT(*) as c FROM pengajuan WHERE kecamatan_id = ? AND tanggal_antrean = ?`
  );

  const petugasIdByKec = new Map(
    db
      .prepare("SELECT id, kecamatan_id FROM petugas WHERE role = 'petugas' AND kecamatan_id IS NOT NULL")
      .all()
      .map((p) => [p.kecamatan_id, p.id])
  );

  let dibuat = 0;
  PLAN.forEach(([status, daysAgo, hour, subId, rating], i) => {
    const subRow = db
      .prepare(
        `SELECT id, nama, kategori_id, persyaratan_json, estimasi_menit
         FROM sub_layanan WHERE id = ?`
      )
      .get(subId);
    if (!subRow) return;

    const kecamatanId = ((i % 4) + 1);
    const kec = db.prepare('SELECT kode_antrean FROM kecamatan WHERE id = ?').get(kecamatanId);
    const date = db
      .prepare("SELECT date('now', '+7 hours', ?) as d")
      .get(`-${daysAgo} days`).d;
    const seq = nextSeq.get(kecamatanId, date).c + 1;
    const nomor = `${kec.kode_antrean}-${String(seq).padStart(3, '0')}`;
    const persyaratan = subRow.persyaratan_json;
    const createdAt = `${date} ${String(hour).padStart(2, '0')}:${String((i * 7) % 60).padStart(2, '0')}:00`;
    const updatedAt = `${date} ${String(Math.min(hour + 2, 16)).padStart(2, '0')}:30:00`;
    const estimasi = status === 'DIPROSES' ? `${db.prepare("SELECT date('now','+7 hours','+2 days') as d").get().d} 15:00:00` : null;

    const info = insertPengajuan.run({
      nomor_antrean: nomor,
      kategori_id: subRow.kategori_id,
      sub_layanan_id: subRow.id,
      nik_input: `33760${String(1010100000 + i * 137).slice(0, 11)}`,
      nama_input: NAMA[i % NAMA.length],
      no_wa: `${DEMO_WA_PREFIX}${String(1000000 + i).padStart(7, '0')}`,
      kecamatan_id: kecamatanId,
      status,
      catatan_petugas:
        status === 'INVALID' ? CATATAN_TOLAK[i % CATATAN_TOLAK.length] : null,
      // petugas_id = akun petugas kecamatan terkait (dicari per kecamatan, bukan asumsi "id = kec+1").
      petugas_id: ['MENUNGGU_VERIFIKASI', 'VALID', 'DIPROSES', 'SELESAI', 'INVALID'].includes(status)
        ? (petugasIdByKec.get(kecamatanId) ?? null)
        : null,
      rating: rating || null,
      rating_komentar: rating ? ['Pelayanan cepat dan ramah.', 'Petugas informatif.', 'Prosesnya jelas, terima kasih.', ''][i % 4] : null,
      estimasi_selesai: estimasi,
      created_at: createdAt,
      updated_at: updatedAt,
      finalized_at: status === 'DIAJUKAN' || status === 'EXPIRED' || status === 'CANCELED' ? null : updatedAt,
      tanggal_antrean: date,
    });
    const id = info.lastInsertRowid;

    // Berkas contoh untuk setiap persyaratan (kecuali yang belum diunggah warga).
    const docList = JSON.parse(persyaratan || '[]');
    const terunggah =
      status === 'DIAJUKAN' ? 0 : status === 'EXPIRED' ? Math.min(1, docList.length) : docList.length;
    docList.slice(0, terunggah).forEach((jenis, di) => {
      const file = `demo-${id}-${di + 1}.pdf`;
      writeFileSync(join(UPLOAD_DIR, file), tinyPdf(`${jenis} — ${nomor} ${DEMO_TAG}`));
      insertDokumen.run(id, jenis, file, 900, 'application/pdf', createdAt);
    });

    // Jejak audit sesuai status akhir.
    const jejak = ['DIAJUKAN'];
    if (['MENUNGGU_VERIFIKASI', 'VALID', 'DIPROSES', 'SELESAI', 'INVALID'].includes(status)) jejak.push('MENUNGGU_VERIFIKASI');
    if (['VALID', 'DIPROSES', 'SELESAI'].includes(status)) jejak.push('VALID');
    if (['DIPROSES', 'SELESAI'].includes(status)) jejak.push('DIPROSES');
    if (status === 'INVALID') jejak.push('INVALID');
    if (status === 'SELESAI') jejak.push('SELESAI');
    if (status === 'CANCELED') jejak.push('CANCELED');
    if (status === 'EXPIRED') jejak.push('EXPIRED');
    jejak.forEach((st, si) => {
      const actor = ['DIAJUKAN', 'MENUNGGU_VERIFIKASI'].includes(st) ? 'warga' : 'petugas';
      insertRiwayat.run(
        id,
        st,
        st === 'INVALID' ? CATATAN_TOLAK[i % CATATAN_TOLAK.length] : null,
        actor,
        actor === 'petugas' ? 2 : null,
        `${date} ${String(Math.min(hour + si, 16)).padStart(2, '0')}:${String(si * 5).padStart(2, '0')}:00`
      );
    });

    dibuat += 1;
  });

  db.prepare(`
    INSERT INTO lokasi_layanan (nama, tipe, kecamatan_id, alamat, tanggal_mulai, tanggal_selesai, jam_layanan, keterangan, is_aktif)
    VALUES (?, ?, ?, ?, date('now', '+7 hours'), date('now', '+7 hours', '+2 days'), ?, ?, 1)
  `).run(
    'Perekaman KTP-el Pemula — SMAN 1 Tegal',
    'jemput_bola',
    2,
    'Jl. Menteri Supeno No. 16, Kejambon (Aula Utama)',
    '08.30 - 13.00 WIB',
    `Perekaman biometrik jemput bola bagi siswa usia 16-17 tahun ${DEMO_TAG}`
  );

  console.log(`[Demo] ${dibuat} tiket latihan dibuat (awalan WA ${DEMO_WA_PREFIX}…).`);
  const rekap = db
    .prepare(
      `SELECT status, COUNT(*) as jumlah FROM pengajuan WHERE no_wa LIKE '${DEMO_WA_PREFIX}%'
       GROUP BY status ORDER BY jumlah DESC`
    )
    .all();
  for (const r of rekap) console.log(`  - ${r.status}: ${r.jumlah}`);
}

const isDirectRun = process.argv[1] && (
  process.argv[1].endsWith('seed-demo.js') ||
  process.argv[1].endsWith('seed-demo')
);

if (isDirectRun) {
  if (process.argv.includes('--clean')) {
    cleanDemo();
  } else {
    const jumlah = db.prepare(`SELECT COUNT(*) as c FROM pengajuan WHERE no_wa LIKE '${DEMO_WA_PREFIX}%'`).get().c;
    if (jumlah > 0) {
      console.log(`[Demo] Sudah ada ${jumlah} tiket latihan. Jalankan dengan --clean dulu bila ingin mengulang.`);
    } else {
      insertTickets();
    }
  }
}

export { cleanDemo, insertTickets };
