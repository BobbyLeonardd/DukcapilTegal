// Daftar kecamatan & kategori layanan yang dipakai bot sebagai menu awal.
// id WAJIB sama dengan id di database (tabel kecamatan & kategori_layanan) karena id ini
// yang dikirim ke backend saat warga memilih. Kalau daftar di database berubah, ubah di sini juga.
// ponytail: hardcoded; pindahkan ke endpoint /layanan bila daftar sering berubah

export const KECAMATAN_LIST = [
  { id: 1, nama: 'MPP (Mal Pelayanan Publik)', kode: 'MPP' },
  { id: 2, nama: 'Tegal Timur', kode: 'TT' },
  { id: 3, nama: 'Tegal Selatan', kode: 'TS' },
  { id: 4, nama: 'Margadana', kode: 'MG' },
  { id: 5, nama: 'Kantor Disdukcapil', kode: 'DSC' },
];

// Aturan lokasi <-> kategori (revisi tim IT Disdukcapil, 26-10-2026): TPDK kecamatan hanya
// melayani KTP-el, KK, Surat Pindah, KIA, dan IKD. MPP dan Kantor Disdukcapil melayani semua.
// Daftar ini HARUS sama dengan backend/src/constants/lokasiLayanan.js.
export const KODE_LOKASI_SEMUA_LAYANAN = ['MPP', 'DSC'];
export const KATEGORI_LAYANAN_KECAMATAN = [1, 2, 3, 4, 12];

export function kategoriUntukLokasi(lokasi) {
  const kode = String(lokasi?.kode || '').toUpperCase();
  if (KODE_LOKASI_SEMUA_LAYANAN.includes(kode)) return KATEGORI_LIST;
  return KATEGORI_LIST.filter((k) => KATEGORI_LAYANAN_KECAMATAN.includes(k.id));
}

export const KATEGORI_LIST = [
  { id: 1, nama: 'KTP-el' },
  { id: 2, nama: 'Kartu Keluarga' },
  { id: 3, nama: 'Surat Pindah' },
  { id: 4, nama: 'KIA' },
  { id: 5, nama: 'Akta Kelahiran' },
  { id: 6, nama: 'Akta Kematian' },
  { id: 7, nama: 'Akta Perkawinan' },
  { id: 8, nama: 'Akta Perceraian' },
  { id: 9, nama: 'Pengakuan Anak' },
  { id: 10, nama: 'Pengesahan Anak' },
  { id: 11, nama: 'Pengangkatan Anak' },
  { id: 12, nama: 'IKD' },
  { id: 13, nama: 'Pembetulan dan Pembatalan Akta' },
  { id: 14, nama: 'Perubahan Nama' },
  { id: 15, nama: 'Peristiwa Penting Lainnya' },
  { id: 16, nama: 'Keterangan Kependudukan' },
  { id: 17, nama: 'HPL (Hari Perkiraan Lahir)' },
];

// Kantor Disdukcapil Kota Tegal — tujuan pengarahan untuk layanan yang tidak dilayani di kecamatan.
export const KANTOR_PUSAT = {
  nama: 'Kantor Disdukcapil Kota Tegal',
  alamat: 'Jl. Lele No. 14, Tegalsari, Tegal Barat, Kota Tegal 52111',
  telepon: '(0283) 343262',
  jam: 'Senin-Kamis 07.30-15.00 WIB, Jumat 08.30-15.00 WIB',
};

// Aplikasi resmi Pemerintah Kota Tegal untuk layanan adminduk daring.
export const APLIKASI_RESMI = {
  nama: 'Jakwir Cetem',
  keterangan:
    'Aplikasi layanan adminduk Kota Tegal untuk permohonan dokumen kependudukan secara daring.',
};

export const INFO_TPDK = {
  pusat: {
    nama: KANTOR_PUSAT.nama,
    alamat: KANTOR_PUSAT.alamat,
    telepon: KANTOR_PUSAT.telepon,
  },
  mpp: {
    nama: 'MPP Alaya Sewagati (Mal Pelayanan Publik Kota Tegal)',
    alamat: 'Jl. Kolonel Sugiono No. 19, Kemandungan',
    telepon: '08112970114 (WA Center)',
  },
  jamPelayanan: [
    'Senin-Kamis: 07.30-15.00 WIB',
    'Jumat: 08.30-15.00 WIB (jeda salat Jumat)',
    'Bulan Ramadan: 08.30-14.30 WIB (Sen-Kam)',
    'MPP Senin-Kamis: 08.00-16.00, Jumat: 08.00-11.00',
  ],
  catatan: [
    'Seluruh layanan administrasi kependudukan tidak dipungut biaya (UU No. 24 Tahun 2013).',
    'Layanan seperti pencatatan perkawinan dan perceraian non-Muslim, pengangkatan anak, perubahan nama,',
    'serta pembetulan dan pembatalan akta hanya dilayani di Kantor Disdukcapil, bukan di kantor kecamatan.',
  ],
};
