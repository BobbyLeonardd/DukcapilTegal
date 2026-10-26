// Aturan lokasi pelayanan <-> kategori layanan (revisi tim IT Disdukcapil, 26-10-2026).
// Kantor Disdukcapil dan MPP melayani SELURUH kategori; TPDK kecamatan hanya 5 kategori.
// Daftar ini HARUS sama dengan wa-bot/src/constants/layanan.js — kalau aturan berubah,
// ubah dua tempat itu dan tests/api-surface.mjs.

// Kode antrean lokasi yang melayani seluruh kategori (lihat tabel kecamatan).
export const KODE_LOKASI_SEMUA_LAYANAN = ['MPP', 'DSC'];

// KTP-el, Kartu Keluarga, Surat Pindah, KIA, IKD.
export const KATEGORI_LAYANAN_KECAMATAN = [1, 2, 3, 4, 12];

export function lokasiMelayaniSemua(kodeAntrean) {
  return KODE_LOKASI_SEMUA_LAYANAN.includes(String(kodeAntrean || '').toUpperCase());
}

export function kategoriDiizinkan(kodeAntrean, kategoriId) {
  if (lokasiMelayaniSemua(kodeAntrean)) return true;
  return KATEGORI_LAYANAN_KECAMATAN.includes(Number(kategoriId));
}
