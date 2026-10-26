// dotenv FIRST: ESM evaluates imports in source order, so this must precede the db import —
// DB_PATH/UPLOAD_DIR from backend/.env are read lazily but the process env must be populated
// before initDb() runs at module top level.
import 'dotenv/config';
import { getDb, initDb } from './index.js';
import bcrypt from 'bcryptjs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const db = initDb();

// --- Kecamatan ---
// Alamat & telepon kantor kecamatan/MPP (sumber: data kantor kecamatan Kota Tegal & MPP Alaya Sewagati).
const kecamatanData = [
  [1, 'MPP (Mal Pelayanan Publik)', '33.76.01', 'MPP', 'Jl. Kolonel Sugiono No. 19, Kemandungan (Gedung MPP Alaya Sewagati)', '08112970114'],
  [2, 'Tegal Timur', '33.76.02', 'TT', 'Jl. Wisanggeni No. 14, Tegal Timur 52124', '(0283) 353737'],
  [3, 'Tegal Selatan', '33.76.03', 'TS', 'Jl. Teuku Cik Ditiro No. 171, Tegal Selatan 52137', '(0283) 358131'],
  [4, 'Margadana', '33.76.04', 'MG', 'Jl. Cipto Mangunkusumo No. 73, Margadana 52141', '(0283) 356037'],
  // Kantor dinas sebagai lokasi pelayanan (revisi tim IT Disdukcapil, 26-10-2026). Baris ini
  // BUKAN kecamatan: dipakai sebagai tujuan antrean warga yang datang langsung ke kantor dan
  // sebagai lokasi yang melayani seluruh kategori (kode antrean DSC).
  [5, 'Kantor Disdukcapil', '33.76.00', 'DSC', 'Jl. Lele No. 14, Tegalsari, Tegal Barat, Kota Tegal 52111', '(0283) 343262'],
];

const insertKecamatan = db.prepare(
  `INSERT INTO kecamatan (id, nama, kode_kemendagri, kode_antrean, alamat_kantor, telepon)
   VALUES (?, ?, ?, ?, ?, ?)
   ON CONFLICT(id) DO UPDATE SET
     nama = excluded.nama,
     kode_kemendagri = excluded.kode_kemendagri,
     kode_antrean = excluded.kode_antrean,
     alamat_kantor = excluded.alamat_kantor,
     telepon = excluded.telepon`
);

kecamatanData.forEach((k) => insertKecamatan.run(...k));

// --- Kelurahan ---
const kelurahanData = [
  // MPP
  [1, 'Debong Lor', '52115'],
  [1, 'Kemandungan', '52114'],
  [1, 'Kraton', '52112'],
  [1, 'Muarareja', '52117'],
  [1, 'Pekauman', '52113'],
  [1, 'Pesurungan Kidul', '52117'],
  [1, 'Tegalsari', '52111'],
  // Tegal Timur
  [2, 'Kejambon', '52124'],
  [2, 'Mangkukusuman', '52123'],
  [2, 'Mintaragen', '52121'],
  [2, 'Panggung', '52122'],
  [2, 'Slerok', '52125'],
  // Tegal Selatan
  [3, 'Bandung', '52137'],
  [3, 'Debong Kidul', '52138'],
  [3, 'Debong Kulon', '52133'],
  [3, 'Debong Tengah', '52132'],
  [3, 'Kalinyamat Wetan', '52136'],
  [3, 'Keturen', '52134'],
  [3, 'Randugunting', '52131'],
  [3, 'Tunon', '52135'],
  // Margadana
  [4, 'Cabawan', '52147'],
  [4, 'Kaligangsa', '52147'],
  [4, 'Kalinyamat Kulon', '52144'],
  [4, 'Krandon', '52146'],
  [4, 'Margadana', '52143'],
  [4, 'Pesurungan Lor', '52147'],
  [4, 'Sumurpanggang', '52141'],
];

const insertKelurahan = db.prepare(
  `INSERT OR IGNORE INTO kelurahan (kecamatan_id, nama, kode_pos) VALUES (?, ?, ?)`
);

kelurahanData.forEach((k) => insertKelurahan.run(...k));

// --- Petugas ---
const saltRounds = 10;
const petugasData = [
  [null, 'superadmin', await bcrypt.hash('dukcapil123', saltRounds), 'Super Admin Dukcapil', 'superadmin'],
  [1, 'petugas_mpp', await bcrypt.hash('dukcapil123', saltRounds), 'Petugas MPP (Mal Pelayanan Publik)', 'petugas'],
  [2, 'petugas_tt', await bcrypt.hash('dukcapil123', saltRounds), 'Petugas TPDK Tegal Timur', 'petugas'],
  [3, 'petugas_ts', await bcrypt.hash('dukcapil123', saltRounds), 'Petugas TPDK Tegal Selatan', 'petugas'],
  [4, 'petugas_mg', await bcrypt.hash('dukcapil123', saltRounds), 'Petugas TPDK Margadana', 'petugas'],
];

const insertPetugas = db.prepare(
  `INSERT OR IGNORE INTO petugas (kecamatan_id, username, password_hash, nama, role) VALUES (?, ?, ?, ?, ?)`
);

// Akun default HANYA dibuat saat tabel petugas benar-benar kosong. Kalau seed dijalankan ulang
// (mis. saat update/pemasangan), akun TIDAK dibuat ulang dan kata sandi TIDAK ditimpa: kalau tidak,
// mengubah kredensial bawaan lalu menjalankan `npm run seed` akan menghidupkan kembali
// superadmin/dukcapil123 — celah keamanan nyata untuk sistem instansi.
if (db.prepare('SELECT COUNT(*) AS n FROM petugas').get().n === 0) {
  petugasData.forEach((p) => insertPetugas.run(...p));
} else {
  console.log('[Seed] Akun petugas sudah ada — pembuatan akun default dilewati (kredensial yang sudah diubah tidak dihidupkan ulang).');
}

// --- Kategori Layanan ---
const kategoriData = [
  [1, 'KTP-el', 'Penerbitan dan pencetakan KTP elektronik', 'id-card', 1],
  [2, 'Kartu Keluarga', 'Penerbitan dan perubahan Kartu Keluarga', 'users', 2],
  [3, 'Surat Pindah', 'Perpindahan penduduk antar wilayah', 'map-pin', 3],
  [4, 'KIA', 'Kartu Identitas Anak', 'child', 4],
  [5, 'Akta Kelahiran', 'Pencatatan kelahiran', 'baby', 5],
  [6, 'Akta Kematian', 'Pencatatan kematian', 'heart', 6],
  [7, 'Akta Perkawinan', 'Pencatatan perkawinan', 'rings', 7],
  [8, 'Akta Perceraian', 'Pencatatan perceraian', 'scale', 8],
  [9, 'Pengakuan Anak', 'Pencatatan pengakuan anak', 'user-plus', 9],
  [10, 'Pengesahan Anak', 'Pencatatan pengesahan anak', 'check-circle', 10],
  [11, 'Pengangkatan Anak', 'Pencatatan pengangkatan anak', 'heart', 11],
  [12, 'IKD', 'Aktivasi Identitas Kependudukan Digital', 'smartphone', 12],
  [13, 'Pembetulan dan Pembatalan Akta', 'Pembetulan atau pembatalan akta pencatatan sipil', 'edit', 13],
  [14, 'Perubahan Nama', 'Pencatatan perubahan nama', 'text', 14],
  [15, 'Peristiwa Penting Lainnya', 'Pencatatan peristiwa penting selain kelahiran, kematian, perkawinan, dan perceraian', 'file-text', 15],
  [16, 'Keterangan Kependudukan', 'Biodata dan surat keterangan kependudukan', 'file', 16],
  [17, 'HPL (Hari Perkiraan Lahir)', 'Pencatatan Hari Perkiraan Lahir untuk pengurusan cuti melahirkan', 'baby', 17],
];

const insertKategori = db.prepare(
  `INSERT OR IGNORE INTO kategori_layanan (id, nama, deskripsi, icon, urutan) VALUES (?, ?, ?, ?, ?)`
);

kategoriData.forEach((k) => insertKategori.run(...k));

// --- Sub Layanan with persyaratan ---
const subLayananData = [
  // KTP-el
  [1, 1, 'KTP-el Baru (Perekaman Biometrik)', JSON.stringify(['Kartu Keluarga (KK)']), 'F-1.02', 30],
  [2, 1, 'Cetak Ulang KTP-el - Hilang (Tanpa Rekam)', JSON.stringify(['Surat Keterangan Kehilangan Kepolisian', 'Kartu Keluarga (KK)']), 'F-1.02', 15],
  [3, 1, 'Ganti Foto KTP-el / Rusak Fisik (Wajib Hadir)', JSON.stringify(['KTP-el lama asli', 'Kartu Keluarga (KK)']), 'F-1.02', 20],
  [4, 1, 'Perubahan Elemen Data KTP-el (Tanpa Rekam)', JSON.stringify(['KTP-el lama asli', 'Kartu Keluarga terbaru', 'Dokumen pendukung perubahan']), 'F-1.02', 20],

  // Kartu Keluarga
  [5, 2, 'KK Baru', JSON.stringify(['KTP-el anggota keluarga', 'Surat pengantar RT/RW', 'Buku nikah atau akta kelahiran anggota']), 'F-1.01', 15],
  [6, 2, 'KK Hilang atau Rusak', JSON.stringify(['Surat keterangan hilang dari kepolisian atau KK yang rusak', 'KTP-el pemohon']), 'F-1.02', 15],
  [7, 2, 'Perubahan Data KK', JSON.stringify(['KK lama', 'KTP-el pemohon', 'Dokumen pendukung perubahan (akta, buku nikah, atau surat keterangan)']), 'F-1.02', 20],

  // Surat Pindah
  [8, 3, 'Pindah dalam Kota', JSON.stringify(['KK', 'KTP-el']), 'F-1.03', 20],
  [9, 3, 'Pindah Keluar Daerah (SKPWNI)', JSON.stringify(['KK', 'KTP-el', 'KIA (jika ada)']), 'F-1.03', 20],
  [10, 3, 'Pindah Datang dari Luar Daerah', JSON.stringify(['SKPWNI dari daerah asal', 'KTP-el', 'KK penjamin dan surat pernyataan tidak keberatan (jika menumpang)']), 'F-1.03', 20],
  [11, 3, 'Pindah ke Luar Negeri', JSON.stringify(['KK', 'KTP-el']), 'F-1.03', 20],
  [12, 3, 'Datang dari Luar Negeri', JSON.stringify(['Paspor Republik Indonesia', 'Surat keterangan pindah luar negeri atau surat keterangan dari perwakilan RI']), 'F-1.03', 20],

  // KIA
  [13, 4, 'Penerbitan KIA Baru', JSON.stringify(['Kartu Keluarga', 'Akta kelahiran anak', 'KTP-el orang tua', 'Pas foto anak']), 'F-1.02', 15],
  [24, 4, 'KIA Hilang atau Rusak', JSON.stringify(['Surat keterangan hilang dari kepolisian atau KIA yang rusak', 'Kartu Keluarga', 'KTP-el orang tua']), 'F-1.02', 15],

  // Akta Kelahiran
  [14, 5, 'Pencatatan Akta Kelahiran', JSON.stringify(['Surat keterangan kelahiran dari dokter, bidan, atau penolong kelahiran', 'KTP-el kedua orang tua', 'Kartu Keluarga', 'Buku nikah atau akta perkawinan orang tua']), 'F-2.01', 15],

  // Akta Kematian
  [15, 6, 'Pencatatan Akta Kematian', JSON.stringify(['Surat keterangan kematian dari dokter, rumah sakit, atau lurah', 'KTP-el almarhum', 'KTP-el pelapor dan dua orang saksi', 'Kartu Keluarga']), 'F-2.01', 15],

  // Akta Perkawinan
  [16, 7, 'Pencatatan Perkawinan Non-Muslim', JSON.stringify(['Surat keterangan telah terjadi perkawinan dari pemuka agama', 'Pas foto berdua', 'KTP-el kedua mempelai', 'Kartu Keluarga', 'Akta kematian atau perceraian (jika duda atau janda)']), 'F-2.01', 15],

  // Akta Perceraian
  [17, 8, 'Pencatatan Perceraian Non-Muslim', JSON.stringify(['Salinan putusan pengadilan yang berkekuatan hukum tetap', 'Kutipan akta perkawinan', 'KTP-el', 'Kartu Keluarga']), 'F-2.01', 15],

  // Pengakuan Anak
  [18, 9, 'Pencatatan Pengakuan Anak', JSON.stringify(['Surat pernyataan pengakuan anak dari ayah biologis yang disetujui ibu', 'Kutipan akta kelahiran anak', 'KTP-el ayah dan ibu', 'Kartu Keluarga']), 'F-2.01', 15],

  // Pengesahan Anak
  [19, 10, 'Pencatatan Pengesahan Anak', JSON.stringify(['Kutipan akta kelahiran anak', 'Kutipan akta perkawinan orang tua', 'Kartu Keluarga orang tua']), 'F-2.01', 15],

  // Pengangkatan Anak
  [20, 11, 'Pencatatan Pengangkatan Anak', JSON.stringify(['Salinan penetapan pengadilan tentang pengangkatan anak', 'Kutipan akta kelahiran anak', 'KTP-el dan Kartu Keluarga orang tua angkat']), 'F-2.01', 15],

  // IKD
  [21, 12, 'Aktivasi IKD', JSON.stringify(['KTP-el aktif', 'Nomor ponsel aktif', 'Surel aktif', 'Aplikasi Identitas Kependudukan Digital']), null, 10],

  // Pembetulan dan pembatalan akta
  [22, 13, 'Pembetulan Akta Pencatatan Sipil', JSON.stringify(['Kutipan akta yang akan dibetulkan', 'Dokumen autentik yang menunjukkan data benar']), 'F-2.01', 15],
  [25, 13, 'Pembatalan Akta Pencatatan Sipil', JSON.stringify(['Kutipan akta yang akan dibatalkan', 'Salinan putusan pengadilan yang berkekuatan hukum tetap']), 'F-2.01', 20],

  // Perubahan Nama
  [23, 14, 'Pencatatan Perubahan Nama', JSON.stringify(['Salinan penetapan pengadilan tentang perubahan nama', 'Kutipan akta pencatatan sipil', 'KTP-el', 'Kartu Keluarga']), 'F-2.01', 15],

  // Peristiwa penting lainnya
  [26, 15, 'Surat Keterangan Lahir Mati', JSON.stringify(['Surat keterangan dari dokter, bidan, atau penolong kelahiran', 'KTP-el pelapor', 'Kartu Keluarga']), 'F-2.01', 15],
  [27, 15, 'Pembatalan Perkawinan', JSON.stringify(['Salinan putusan pengadilan yang berkekuatan hukum tetap', 'Kutipan akta perkawinan', 'KTP-el']), 'F-2.01', 20],
  [28, 15, 'Pembatalan Perceraian', JSON.stringify(['Salinan putusan pengadilan yang berkekuatan hukum tetap', 'Kutipan akta perceraian', 'KTP-el']), 'F-2.01', 20],
  [29, 15, 'Perubahan Status Kewarganegaraan', JSON.stringify(['Petikan keputusan kewarganegaraan atau bukti kewarganegaraan', 'Dokumen perjalanan', 'Dokumen keimigrasian']), 'F-2.01', 20],

  // Keterangan kependudukan
  [30, 16, 'Biodata Penduduk', JSON.stringify(['KTP-el', 'Kartu Keluarga']), 'F-1.01', 10],
  [31, 16, 'Surat Keterangan Kependudukan', JSON.stringify(['KTP-el atau surat keterangan pengganti', 'Kartu Keluarga', 'Surat pengantar kelurahan']), null, 15],

  // HPL — hanya dikelola Superadmin; butuh data terstruktur tambahan (lihat HPL_FIELDS).
  [32, 17, 'Pencatatan HPL (Hari Perkiraan Lahir)', JSON.stringify(['Buku Nikah / Akta Perkawinan', 'Kartu Keluarga (KK)']), 'F-2.01', 15],
];

const insertSubLayanan = db.prepare(
  `INSERT OR IGNORE INTO sub_layanan (id, kategori_id, nama, persyaratan_json, formulir, estimasi_menit) VALUES (?, ?, ?, ?, ?, ?)`
);

subLayananData.forEach((s) => insertSubLayanan.run(...s));

// Layanan yang secara aturan hanya dilayani di Kantor Disdukcapil (bukan TPDK kecamatan):
// pencatatan perkawinan/perceraian non-Muslim, pengangkatan anak, perubahan nama, pembetulan
// dan pembatalan akta, lahir mati, pembatalan perkawinan/perceraian, dan perubahan kewarganegaraan.
// Bot memakai penanda ini untuk mengarahkan warga ke kantor yang benar, bukan mengantre di kecamatan.
const KANTOR_PUSAT_SUB_LAYANAN = [16, 17, 20, 22, 23, 25, 26, 27, 28, 29];
const setLokasiPusat = db.prepare("UPDATE sub_layanan SET lokasi = 'kantor_pusat' WHERE id = ?");
KANTOR_PUSAT_SUB_LAYANAN.forEach((id) => setLokasiPusat.run(id));

// Catatan kehadiran warga: layanan yang mengharuskan warga datang ke TPDK untuk foto/biometrik
// (KTP-el baru, KTP rusak, KIA baru), dan layanan yang cukup diambil tanpa rekam ulang
// (KTP hilang, KIA hilang/rusak). Bot menampilkan catatan ini saat warga memilih layanan.
// Layanan HPL: field isian tambahan di luar NIK/nama pemohon. Definisi ini yang dibaca bot untuk
// menanyakan satu per satu dan backend untuk memvalidasi, jadi keduanya tidak bisa lepas sinkron.
const HPL_FIELDS = [
  { key: 'nik_ibu', label: 'NIK Ibu', tipe: 'nik', wajib: true },
  { key: 'nama_ibu', label: 'Nama Ibu', tipe: 'nama', wajib: true },
  { key: 'nik_ayah', label: 'NIK Ayah', tipe: 'nik', wajib: true },
  { key: 'nama_ayah', label: 'Nama Ayah', tipe: 'nama', wajib: true },
  { key: 'nama_fasyankes', label: 'Nama Fasilitas Kesehatan', tipe: 'teks', wajib: true },
  { key: 'alamat_fasyankes', label: 'Alamat Fasilitas Kesehatan', tipe: 'teks', wajib: true },
  // Tanggal HPL = INTI layanan ini (pendaftaran, bukan serah-terima dokumen). Dipakai bot untuk
  // menjadwalkan pengingat H-30/H-14/H-7/H-3/H-1/hari H/H+7 dan dashboard untuk mengurutkan
  // tiket menurut perkiraan lahir terdekat.
  { key: 'tanggal_hpl', label: 'Tanggal HPL (Hari Perkiraan Lahir)', tipe: 'tanggal', wajib: true },
];
db.prepare('UPDATE sub_layanan SET field_tambahan_json = ?, khusus_superadmin = 1 WHERE id = 32')
  .run(JSON.stringify(HPL_FIELDS));

const setCatatanHadir = db.prepare('UPDATE sub_layanan SET catatan_hadir = ? WHERE id = ?');
const catatanHadir = {
  1: '⚠️ WAJIB HADIR: Pemohon wajib datang ke TPDK untuk sesi perekaman biometrik (foto wajah, iris mata, sidik jari).',
  2: 'ℹ️ TIDAK PERLU REKAM ULANG: Petugas akan mencetak KTP dari arsip database. Anda cukup datang saat KTP selesai untuk mengambil fisik kartu dengan menyerahkan Surat Kehilangan Kepolisian & KK asli.',
  3: '⚠️ WAJIB HADIR: Penggantian foto KTP mengharuskan Anda hadir langsung di TPDK untuk foto ulang di kamera biometrik resmi.',
  4: 'ℹ️ TIDAK PERLU REKAM ULANG: Foto tetap menggunakan data biometrik lama. Petugas mencetak KTP baru setelah verifikasi dokumen. Anda cukup datang mengambil sambil menyerahkan KTP lama & dokumen pendukung fisik.',
  13: '⚠️ WAJIB HADIR: Anak wajib hadir ke TPDK untuk foto KIA (usia >5 tahun) atau membawa pas foto fisik anak.',
  24: 'ℹ️ TIDAK PERLU FOTO ULANG: KIA dicetak petugas dari data tersimpan. Cukup ambil di TPDK dengan menyerahkan surat kehilangan / KIA fisik yang rusak. Pengecualian: bila anak berusia 5 tahun ke atas dan KIA sebelumnya belum berfoto, wajib menyiapkan pas foto anak (usia 5-17 tahun wajib berfoto sesuai ketentuan KIA).',
};
Object.entries(catatanHadir).forEach(([id, catatan]) => setCatatanHadir.run(catatan, id));

console.log('[Seed] Data inserted successfully');
console.log(`  - ${kecamatanData.length} lokasi pelayanan`);
console.log(`  - ${kelurahanData.length} kelurahan`);
console.log(`  - ${petugasData.length} petugas (1 superadmin + 4 petugas)`);
console.log(`  - ${kategoriData.length} kategori layanan`);
console.log(`  - ${subLayananData.length} sub layanan`);

db.close();
