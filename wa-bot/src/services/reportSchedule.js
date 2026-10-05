// Logika jadwal laporan otomatis (pure, WIB). Dipakai bot + diuji di tests/report-schedule.mjs.
// `date` dianggap sudah dalam zona WIB (bot memaksa process.env.TZ='Asia/Jakarta'); fungsi ini
// membaca field lokal (getHours/getDay/getDate/...) apa adanya.

function pad2(n) {
  return String(n).padStart(2, '0');
}

// Nomor minggu ISO 8601 + tahun minggu (kamis sebagai acuan).
export function isoWeek(date) {
  const d = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()));
  const dayNum = d.getUTCDay() || 7; // Senin=1..Minggu=7
  d.setUTCDate(d.getUTCDate() + 4 - dayNum); // Kamis di minggu ini
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1));
  const week = Math.ceil(((d - yearStart) / 86400000 + 1) / 7);
  return { year: d.getUTCFullYear(), week };
}

// Kunci periode untuk anti-kirim-ganda.
export function periodKey(config, date) {
  const y = date.getFullYear();
  const m = pad2(date.getMonth() + 1);
  const d = pad2(date.getDate());
  switch (config.frequency) {
    case 'weekly': {
      const { year, week } = isoWeek(date);
      return `${year}-W${pad2(week)}`;
    }
    case 'monthly':
      return `${y}-${m}`;
    case 'yearly':
      return `${y}`;
    case 'daily':
    default:
      return `${y}-${m}-${d}`;
  }
}

// Apakah periode saat ini sudah jatuh tempo pada `date` (jam WIB)?
// Catatan: mingguan/bulanan/tahunan cocok HANYA di hari yang tepat — kalau bot mati sepanjang
// hari terjadwal, periode itu terlewat (bukan dikirim telat).
// Catatan tanggal 29-31: di bulan pendek di-clamp ke hari TERAKHIR (31 → 28 Feb), supaya
// konfigurasi "tanggal 31" tetap masuk akal tiap bulan.
export function isDue(config, date) {
  if (!config || !config.enabled) return false;
  const hour = Number(config.hour);
  if (!Number.isFinite(hour) || date.getHours() < hour) return false;
  switch (config.frequency) {
    case 'weekly':
      return date.getDay() === Number(config.weekday);
    case 'monthly': {
      const lastDay = new Date(date.getFullYear(), date.getMonth() + 1, 0).getDate();
      return date.getDate() === Math.min(Number(config.day_of_month), lastDay);
    }
    case 'yearly': {
      const bulan = Number(config.month);
      const lastDay = new Date(date.getFullYear(), bulan, 0).getDate();
      return (
        date.getMonth() + 1 === bulan &&
        date.getDate() === Math.min(Number(config.day_of_month), lastDay)
      );
    }
    case 'daily':
    default:
      return true;
  }
}
