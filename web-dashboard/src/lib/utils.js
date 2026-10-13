import { clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';

export function cn(...inputs) {
  return twMerge(clsx(inputs));
}

export const KECAMATAN_MAP = {
  1: { nama: 'MPP (Mal Pelayanan Publik)', kode: 'MPP' },
  2: { nama: 'Tegal Timur', kode: 'TT' },
  3: { nama: 'Tegal Selatan', kode: 'TS' },
  4: { nama: 'Margadana', kode: 'MG' },
};

export const STATUS_CONFIG = {
  DIAJUKAN: {
    label: 'Diajukan',
    bg: 'bg-amber-50',
    text: 'text-amber-800',
    border: 'border-amber-200',
    dot: 'bg-amber-500',
    badge: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  DOKUMEN_DIUPLOAD: {
    label: 'Dokumen Diunggah',
    bg: 'bg-amber-50',
    text: 'text-amber-800',
    border: 'border-amber-200',
    dot: 'bg-amber-500',
    badge: 'bg-amber-50 text-amber-800 border-amber-200',
  },
  MENUNGGU_VERIFIKASI: {
    label: 'Menunggu Verifikasi',
    bg: 'bg-amber-50',
    text: 'text-amber-900',
    border: 'border-amber-300',
    dot: 'bg-amber-500',
    badge: 'bg-amber-50 text-amber-900 border-amber-300',
  },
  VALID: {
    label: 'Terverifikasi Valid',
    bg: 'bg-emerald-50',
    text: 'text-emerald-700',
    border: 'border-emerald-200',
    dot: 'bg-emerald-500',
    badge: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  INVALID: {
    label: 'Dokumen Ditolak',
    bg: 'bg-rose-50',
    text: 'text-rose-700',
    border: 'border-rose-200',
    dot: 'bg-rose-500',
    badge: 'bg-rose-50 text-rose-700 border-rose-200',
  },
  DIPROSES: {
    label: 'Sedang Diproses',
    bg: 'bg-blue-50',
    text: 'text-blue-700',
    border: 'border-blue-200',
    dot: 'bg-blue-500',
    badge: 'bg-blue-50 text-blue-700 border-blue-200',
  },
  SELESAI: {
    label: 'Selesai',
    bg: 'bg-slate-100',
    text: 'text-slate-700',
    border: 'border-slate-200',
    dot: 'bg-slate-500',
    badge: 'bg-slate-100 text-slate-700 border-slate-200',
  },
  DIAMBIL: {
    label: 'Sudah Diambil Warga',
    bg: 'bg-emerald-50',
    text: 'text-emerald-700',
    border: 'border-emerald-200',
    dot: 'bg-emerald-600',
    badge: 'bg-emerald-50 text-emerald-700 border-emerald-200',
  },
  CANCELED: {
    label: 'Dibatalkan',
    bg: 'bg-slate-100',
    text: 'text-slate-500',
    border: 'border-slate-200',
    dot: 'bg-slate-400',
    badge: 'bg-slate-100 text-slate-500 border-slate-200',
  },
  EXPIRED: {
    label: 'Kedaluwarsa',
    bg: 'bg-slate-100',
    text: 'text-slate-500',
    border: 'border-slate-200',
    dot: 'bg-slate-400',
    badge: 'bg-slate-100 text-slate-500 border-slate-200',
  },
};

// Baris riwayat berjenis AKSI (bukan status pengajuan). Dipakai Timeline supaya nilainya
// tampil sebagai kalimat, bukan kode mentah. Nilai-nilainya ditulis backend ke kolom
// riwayat_status.status, jadi menambah jenis baru tidak mengubah skema database.
export const AKSI_TIMELINE = {
  PESAN_PETUGAS: {
    label: 'Pesan Petugas ke Warga',
    dot: 'bg-sky-500',
    badge: 'bg-sky-50 text-sky-700 border-sky-200',
  },
  RATING_DIISI: {
    label: 'Penilaian Warga',
    dot: 'bg-amber-500',
    badge: 'bg-amber-50 text-amber-800 border-amber-200',
  },
};

export const QUICK_REJECT_REASONS = [
  'Foto dokumen buram atau tidak terbaca jelas',
  'Berkas persyaratan belum lengkap (kurang formulir pendukung)',
  'KTP atau surat keterangan kepolisian telah kadaluarsa',
  'Nama atau NIK pada berkas tidak cocok dengan data pendaftaran',
  'Dokumen yang diunggah salah jenis layanan',
];

// Semua waktu dari server disimpan sebagai waktu lokal WIB ("YYYY-MM-DD HH:MM:SS", tanpa offset).
// Ditafsirkan dengan offset +07:00 supaya tampilan tetap WIB walaupun laptop petugas memakai
// zona waktu lain — kalau tidak, jam dan batas hari bisa meleset beberapa jam.
const WIB_OFFSET = '+07:00';
const TIME_ZONE = 'Asia/Jakarta';

export function parseLocalDate(dateStr) {
  if (!dateStr) return null;
  const teks = String(dateStr).trim();
  if (!teks) return null;
  // Sudah membawa offset/Z (mis. dari toISOString) → biarkan apa adanya.
  const sudahAdaZona = /(?:Z|[+-]\d{2}:?\d{2})$/.test(teks);
  const iso = teks.replace(' ', 'T') + (sudahAdaZona ? '' : WIB_OFFSET);
  const d = new Date(iso);
  return isNaN(d.getTime()) ? null : d;
}

export function formatDate(dateStr) {
  const d = parseLocalDate(dateStr);
  if (!d) return '-';
  return d.toLocaleString('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZone: TIME_ZONE,
  });
}

export function formatRelativeTime(dateStr) {
  const d = parseLocalDate(dateStr);
  if (!d) return '-';
  const diffMs = Date.now() - d.getTime();
  const diffMinutes = Math.floor(diffMs / 60000);

  if (diffMinutes < 0) return 'Baru saja'; // clock skew guard
  if (diffMinutes < 1) return 'Baru saja';
  if (diffMinutes < 60) return `${diffMinutes} mnt lalu`;
  const diffHours = Math.floor(diffMinutes / 60);
  if (diffHours < 24) return `${diffHours} jam lalu`;
  const diffDays = Math.floor(diffHours / 24);
  if (diffDays === 1) return 'Kemarin';
  if (diffDays < 7) return `${diffDays} hari lalu`;

  return d.toLocaleDateString('id-ID', { day: 'numeric', month: 'short', timeZone: TIME_ZONE });
}

export function formatFileSize(bytes) {
  if (!bytes) return '-';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1048576) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1048576).toFixed(1)} MB`;
}

// Bintang rating dengan clamp: rating di luar 1-5 (data manual/seed) tidak lagi melempar
// RangeError ('★'.repeat(n) throw) yang menggelapkan seluruh halaman lewat ErrorBoundary.
export function ratingStars(rating) {
  const n = Math.min(5, Math.max(0, Math.round(Number(rating) || 0)));
  return '★'.repeat(n) + '☆'.repeat(5 - n);
}

// Jam berjalan untuk header dashboard. Sengaja memakai zona WIB eksplisit: labelnya
// "WIB", jadi tidak boleh mengikuti zona waktu laptop petugas.
export function formatClockWib(date = new Date()) {
  const tanggal = date.toLocaleDateString('id-ID', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    timeZone: TIME_ZONE,
  });
  const jam = date.toLocaleTimeString('id-ID', {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    timeZone: TIME_ZONE,
  });
  return `${tanggal} • ${jam} WIB`;
}

// Tanggal hari ini (YYYY-MM-DD) menurut WIB — dipakai untuk nama berkas ekspor.
export function todayWib(date = new Date()) {
  const bagian = new Intl.DateTimeFormat('en-CA', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    timeZone: TIME_ZONE,
  }).format(date);
  return bagian;
}

