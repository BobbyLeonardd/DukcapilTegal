import { createReadStream } from 'fs';
import http from 'node:http';
import https from 'node:https';

async function request(method, path, body, formData, timeoutMs = 15000) {
  // Dibaca LAZY (di sini, bukan const level-modul) karena dotenv.config() di index.js baru
  // dijalankan SETELAH import modul ini dievaluasi (ESM menghoist import sebelum body modul).
  // Kalau dipakai const level-modul, BOT_API_KEY masih kosong → semua request bot ditolak 401.
  const BASE = process.env.BACKEND_API_URL || 'http://localhost:3001/api';
  const API_KEY = process.env.BOT_API_KEY || '';
  const url = new URL(BASE + path);

  const transport = url.protocol === 'https:' ? https : http;

  if (formData) {
    return new Promise((resolve, reject) => {
      let timer;
      // Sumber stream file ikut disimpan di form (lihat uploadDokumen): kalau request gagal /
      // timeout, stream harus di-destroy juga — req.destroy() saja meninggalkan fd bocor per upload.
      const source = formData.fileStream;
      const req = transport.request(url, { method, headers: { 'x-api-key': API_KEY, ...formData.getHeaders() } }, (res) => {
        let data = '';
        res.on('data', (c) => (data += c));
        res.on('end', () => {
          clearTimeout(timer);
          try { resolve(JSON.parse(data)); } catch { reject(new Error(`Respons backend tidak valid (HTTP ${res.statusCode})`)); }
        });
      });
      req.on('error', (err) => {
        clearTimeout(timer);
        try { source?.destroy(); } catch { /* stream mungkin sudah tertutup */ }
        reject(err);
      });
      timer = setTimeout(() => {
        try { source?.destroy(); } catch { /* stream mungkin sudah tertutup */ }
        req.destroy(new Error('request timeout'));
        reject(new Error('request timeout'));
      }, timeoutMs);
      // combined-stream re-emits a source-stream error (ENOENT/EIO/read failure) on the FormData.
      // Unhandled, that 'error' event is uncaught and kills the whole bot process, so reject this
      // request instead and tear down the pending stream/request.
      formData.on('error', (err) => {
        clearTimeout(timer);
        try { source?.destroy(); } catch { /* stream may already be closed */ }
        try { req.destroy(); } catch { /* request may already be closed */ }
        reject(err);
      });
      formData.pipe(req);
    });
  }

  return new Promise((resolve, reject) => {
    const opts = {
      method,
      hostname: url.hostname,
      port: url.port,
      path: url.pathname + url.search,
      headers: { 'Content-Type': 'application/json', 'x-api-key': API_KEY },
    };
    let timer;
    const req = transport.request(opts, (res) => {
      let data = '';
      res.on('data', (c) => (data += c));
      res.on('end', () => {
        clearTimeout(timer);
        // Bukan JSON (mis. halaman error HTML 502 dari proxy) → jangan diperlakukan sebagai
        // sukses: kembalikan objek error agar pemanggil tidak menganggap respons valid.
        try { resolve(JSON.parse(data)); } catch { resolve({ error: 'invalid_response' }); }
      });
    });
    req.on('error', (err) => { clearTimeout(timer); reject(err); });
    timer = setTimeout(() => {
      req.destroy(new Error('request timeout'));
      reject(new Error('request timeout'));
    }, timeoutMs);
    if (body) req.write(JSON.stringify(body));
    req.end();
  });
}

export async function createPengajuan(data) {
  return request('POST', '/bot/pengajuan', data);
}

export async function uploadDokumen(pengajuanId, filePath, jenisDokumen, mimetype, noWa) {
  const FormData = (await import('form-data')).default;
  const form = new FormData();
  const fileStream = createReadStream(filePath);
  form.append('file', fileStream, { contentType: mimetype });
  // Disimpan di form supaya request() bisa menutup stream saat gagal/timeout (cegah fd bocor).
  form.fileStream = fileStream;
  form.append('jenis_dokumen', jenisDokumen);
  // no_wa wajib ikut: backend mencocokkan pemilik tiket sebelum menerima berkas,
  // supaya nomor lain tidak bisa menitipkan dokumen ke pengajuan orang.
  if (noWa) form.append('no_wa', noWa);
  return request('POST', `/bot/pengajuan/${pengajuanId}/dokumen`, null, form, 60000);
}

export async function finalizeUpload(pengajuanId, noWa) {
  return request('POST', `/bot/pengajuan/${pengajuanId}/selesai-upload`, { no_wa: noWa });
}

export async function getStatusByNomor(nomor, noWa) {
  return request('GET', `/bot/pengajuan/${encodeURIComponent(nomor)}/status?no_wa=${encodeURIComponent(noWa)}`);
}

export async function getMyPengajuan(noWa, limit = 10) {
  return request('GET', `/bot/pengajuan/mine?no_wa=${encodeURIComponent(noWa)}&limit=${limit}`);
}

export async function resumePengajuan(nomor, noWa) {
  return request('GET', `/bot/pengajuan/${encodeURIComponent(nomor)}/resume?no_wa=${encodeURIComponent(noWa)}`);
}

export async function reopenPengajuan(nomor, noWa) {
  return request('POST', `/bot/pengajuan/${encodeURIComponent(nomor)}/reopen`, { no_wa: noWa });
}

export async function cancelPengajuan(nomor, noWa) {
  return request('POST', `/bot/pengajuan/${encodeURIComponent(nomor)}/cancel`, { no_wa: noWa });
}

export async function getDailyReport() {
  return request('GET', '/bot/report/daily');
}

// Konfigurasi laporan otomatis (dibaca bot tiap tick). { data: {...} }
export async function getReportConfig() {
  return request('GET', '/bot/report/config');
}

// Bot menandai periode laporan yang sudah dikirim (anti dobel).
export async function markReportSent(period) {
  return request('POST', '/bot/report/sent', { period });
}

export async function hasActivePengajuan(noWa) {
  return request('GET', `/bot/pengajuan/active?no_wa=${encodeURIComponent(noWa)}`);
}

export async function getLayanan() {
  return request('GET', '/layanan');
}

export async function getKecamatan() {
  return request('GET', '/kecamatan');
}

export async function getActiveLokasi() {
  return request('GET', '/lokasi?aktif=1');
}

export async function getPendingNotifications() {
  return request('GET', '/bot/notifications');
}

// Klaim dulu sebelum kirim: backend menandai baris NOTIF_SENDING dan menaikkan attempts di sini,
// sehingga tidak ada pengiriman ganda bila laporan "sent" gagal. Mengembalikan { claimed: [id...] }.
export async function claimNotifications(ids) {
  return request('POST', '/bot/notifications/claim', { ids });
}

// ids = notifikasi yang berhasil terkirim, failures = [{ id, error }] yang gagal.
// Backend menaikkan hitungan percobaan dan berhenti setelah batas tercapai.
export async function reportNotifications(ids, failures = []) {
  return request('POST', '/bot/notifications/sent', { ids, failed: failures });
}

// Housekeeping: peringatkan tiket yang hampir telantar, lalu tutup yang sudah lewat ambang —
// supaya warga masih sempat melanjutkan sebelum tiketnya ditutup otomatis.
export async function expireStaleTickets(maxAgeHours = 72, warnBeforeHours = 12) {
  return request('POST', '/bot/maintenance/expire', {
    max_age_hours: maxAgeHours,
    warn_before_hours: warnBeforeHours,
  });
}

// Pengingat HPL berjalan sendiri di backend (tidak mengikuti status tiket): layanan HPL adalah
// pendaftaran, jadi tiketnya biasanya sudah ditutup jauh sebelum tanggal perkiraan lahir tiba.
export async function remindHpl() {
  return request('POST', '/bot/maintenance/remind-hpl', {});
}

export async function submitRating(pengajuanId, rating, komentar, noWa) {
  return request('PATCH', `/pengajuan/${pengajuanId}/rating`, { rating, komentar, no_wa: noWa });
}

// Beri tahu backend nomor HP asli untuk sebuah LID. Dipakai untuk memulihkan baris lama
// (warga/pengajuan) yang terlanjur tersimpan sebagai LID, supaya dashboard menampilkan nomor
// yang benar dan notifikasi "Selesai" tidak dikirim ke JID palsu. Idempotent.
export async function reportLidMap(lid, pn) {
  return request('POST', '/bot/lid-map', { lid: String(lid), pn: String(pn) });
}
