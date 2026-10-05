// Status pengajuan — HARUS cocok dengan backend/src/services/pengajuanService.js
// (OPEN_STATUSES). Bot tidak bisa import backend, jadi konstanta ini
// diduplikasi; ubah kedua sisi bareng dan tambahkan cek drift di test bila ada status baru.
export const OPEN_STATUSES = ['DIAJUKAN', 'MENUNGGU_VERIFIKASI', 'VALID', 'DIPROSES'];
