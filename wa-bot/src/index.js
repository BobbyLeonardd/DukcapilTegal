// Muat wa-bot/.env SEBELUM import lain dievaluasi. ESM menghoist import lalu menjalankan body
// modul SESUDAH semua import selesai — jadi `dotenv.config()` sebagai statement di body TELAT:
// const level-modul yang membaca process.env sudah dievaluasi dengan env kosong. `import
// 'dotenv/config'` auto-load saat import pertama dievaluasi, sebelum import handler/api,
// jadi semua const level-modul (API_KEY/SUPERADMIN_WA/dst) kebaca benar dari .env.
import 'dotenv/config';

// Zona waktu proses WAJIB WIB (lihat backend/src/db/index.js): jadwal laporan harian,
// penanda tanggal tiket, dan pengecekan tiket telantar semuanya dihitung dalam waktu Jakarta.
// Nilai ini MENIMPA TZ host supaya mesin dengan zona lain tetap menghasilkan waktu WIB.
process.env.TZ = 'Asia/Jakarta';

import { readFileSync, writeFileSync, existsSync, readdirSync, statSync, unlinkSync, renameSync, mkdirSync } from 'fs';
import { fileURLToPath } from 'url';
import { join } from 'path';
import makeWASocket, { useMultiFileAuthState, DisconnectReason, fetchLatestBaileysVersion, generateWAMessageContent } from '@whiskeysockets/baileys';
import qrcode from 'qrcode-terminal';
import pino from 'pino';
import { handleMessage, sendNotification } from './handlers/message.js';
import { pruneSessions, getSession } from './handlers/session.js';
import { rememberLidPn, isPhoneNumber, knownMappings, canonicalWaId } from './services/lid-map.js';
import { periodKey, isDue } from './services/reportSchedule.js';
import {
  getPendingNotifications,
  claimNotifications,
  reportNotifications,
  getDailyReport,
  getReportConfig,
  markReportSent,
  expireStaleTickets,
  remindHpl,
  reportLidMap,
} from './services/api.js';

const SESSION_DIR = process.env.BOT_SESSION_DIR || './auth';
// Nomor fallback bila dashboard belum mengisi penerima (kompatibilitas .env lama).
const SUPERADMIN_WA = process.env.SUPERADMIN_WA || null; // e.g. 6281234567890
const STALE_TICKET_HOURS = Number(process.env.STALE_TICKET_HOURS || 72);
// Jarak peringatan sebelum ditutup. Harus lebih pendek dari SELISIH antar-jalankan
// housekeeping (6 jam), kalau tidak ada tiket yang terlewat tanpa peringatan.
const STALE_WARN_HOURS = Number(process.env.STALE_WARN_HOURS || 12);
const logger = pino({ level: process.env.BAILEYS_LOG_LEVEL || 'error' });

// Pemeriksaan wajib sebelum bot dihubungkan.
// Tanpa BOT_API_KEY, bot TETAP memunculkan QR dan tampak sehat — petugas scan, lalu semua
// chat warga ditolak backend dengan 401 dan bot diam saja. Kegagalan senyap seperti itu
// sangat sulit dilacak saat presentasi, jadi lebih baik berhenti sekarang dengan arahan jelas.
const BACKEND_URL = process.env.BACKEND_API_URL || '(default)';
const masalahKonfigurasi = [];
if (!process.env.BOT_API_KEY || !process.env.BOT_API_KEY.trim()) {
  masalahKonfigurasi.push('BOT_API_KEY belum diisi');
}
if (!process.env.BACKEND_API_URL || !process.env.BACKEND_API_URL.trim()) {
  masalahKonfigurasi.push('BACKEND_API_URL belum diisi');
}
if (masalahKonfigurasi.length) {
  console.error('');
  console.error('[Bot] GAGAL DIJALANKAN — berkas wa-bot/.env belum lengkap:');
  for (const m of masalahKonfigurasi) console.error(`  - ${m}`);
  console.error('');
  console.error('  Cara mengatasi:');
  console.error('    1) Buat berkas wa-bot/.env (lihat README bagian "Buat berkas .env").');
  console.error('    2) Isi BOT_API_KEY dengan kunci yang SAMA PERSIS seperti di backend/.env.');
  console.error('    3) Pastikan BACKEND_API_URL menunjuk ke backend, mis. http://localhost:3001/api.');
  console.error('');
  process.exit(1);
}
console.log(`[Bot] Konfigurasi OK — backend: ${BACKEND_URL}`);

let sock;
// Cache pesan KELUAR (bot -> warga) supaya Baileys bisa mengirim ULANG saat HP penerima gagal
// mendekripsi. Tanpa getMessage, permintaan retry dari HP dijawab "message not available" dan
// pesan menempel sebagai "Menunggu pesan ini..." selamanya. Murni in-memory: nol tabel, nol
// kolom, nol relasi DB.
const sentMessageCache = new Map();
const SENT_CACHE_MAX = 256;
// Cache juga ditulis ke disk supaya pesan yang dikirim SEBELUM restart tetap bisa dikirim ulang
// saat HP penerima gagal mendekripsi. Berkas lokal, BUKAN tabel/kolom DB.
// fileURLToPath WAJIB: path proyek memuat spasi ("semester 5") dan URL.pathname meng-encode
// spasi itu jadi %20 sehingga penulisan berkas gagal.
const CACHE_FILE = fileURLToPath(new URL('../data/outgoing-cache.json', import.meta.url));
const CACHE_DIR = fileURLToPath(new URL('../data/', import.meta.url));
let cacheSaveTimer = null;

function loadSentCache() {
  try {
    if (!existsSync(CACHE_FILE)) return;
    const parsed = JSON.parse(readFileSync(CACHE_FILE, 'utf8'));
    if (!Array.isArray(parsed)) return;
    for (const [id, entry] of parsed.slice(-SENT_CACHE_MAX)) {
      if (id && entry) sentMessageCache.set(id, entry);
    }
    console.log(`[Bot] Cache pesan keluar dimuat: ${sentMessageCache.size} entri.`);
  } catch (e) {
    console.error('[Bot] Cache pesan keluar tidak terbaca — mulai kosong:', e?.message || e);
  }
}

// Tulis-terus-rename (pola sama dengan session.js): crash saat menulis tidak boleh merusak
// berkas cache lama. Digabung timer supaya burst notifikasi tidak menulis per pesan.
function scheduleSaveSentCache() {
  if (cacheSaveTimer) return;
  cacheSaveTimer = setTimeout(() => {
    cacheSaveTimer = null;
    try {
      mkdirSync(CACHE_DIR, { recursive: true });
      const tmp = `${CACHE_FILE}.${process.pid}.tmp`;
      writeFileSync(tmp, JSON.stringify([...sentMessageCache]), 'utf8');
      renameSync(tmp, CACHE_FILE);
    } catch (e) {
      console.error('[Bot] Gagal menyimpan cache pesan keluar:', e?.message || e);
    }
  }, 300);
}

async function getMessageForRetry(key) {
  if (!key?.id) return undefined;
  const hit = sentMessageCache.get(key.id);
  // Jejak diagnostik: retry hanya terkirim kalau HP penerima gagal mendekripsi pesan bot.
  console.log(`[Bot] Retry pesan ${key.id}: ${hit ? 'ada di cache, kirim ulang' : 'TIDAK ada di cache'}`);
  if (!hit) return undefined;
  try {
    return await generateWAMessageContent(hit.content, { upload: sock.waUploadToServer });
  } catch (e) {
    console.error('[Bot] getMessage gagal menyusun ulang pesan:', e?.message || e);
    return undefined;
  }
}

// Bungkus sock.sendMessage: catat id + isi pesan yang benar-benar terkirim. Map menjaga urutan
// penyisipan, jadi kunci tertua ada di depan dan dipangkas lebih dulu.
function trackOutgoingMessages() {
  const original = sock.sendMessage.bind(sock);
  sock.sendMessage = async (jid, content, options) => {
    const result = await original(jid, content, options);
    const id = result?.key?.id;
    // Hanya payload teks yang di-cache: bot ini mengirim teks saja, dan Buffer media tidak
    // bisa diserialisasi ke JSON (akan membengkakkan berkas cache).
    if (id && typeof content?.text === 'string') {
      sentMessageCache.set(id, { jid, content });
      if (sentMessageCache.size > SENT_CACHE_MAX) {
        sentMessageCache.delete(sentMessageCache.keys().next().value);
      }
      scheduleSaveSentCache();
    }
    return result;
  };
}
let connected = false;
let pollerTimer = null;
let reportTimer = null;
let housekeepingTimer = null;
let reconnectTimer = null;
// Jeda tetap sebelum reconnect non-terminal: mencegah loop reprint QR ketat saat state auth
// rusak (badSession/multideviceMismatch/connectionClosed berulang).
const RECONNECT_DELAY_MS = 5000;

// Antrian per-jid: pesan dari nomor yang sama diproses berurutan. Tanpa ini, dua pesan
// cepat (mis. "YA" lalu dokumen) saling interleaving di await dan state machine jadi kacau.
const jidLocks = new Map();
function withJidLock(jid, fn) {
  const prev = jidLocks.get(jid) || Promise.resolve();
  const next = prev.then(fn).catch((e) => {
    console.error('[Bot] Error handling message:', e);
  });
  jidLocks.set(jid, next);
  next.finally(() => {
    if (jidLocks.get(jid) === next) jidLocks.delete(jid);
  });
  return next;
}

async function connectToWhatsApp() {
  loadSentCache();
  const { state, saveCreds } = await useMultiFileAuthState(SESSION_DIR);
  const { version } = await fetchLatestBaileysVersion();

  sock = makeWASocket({
    version,
    auth: state,
    printQRInTerminal: false,
    logger,
    browser: ['Dukcapil Tegal Bot', 'Chrome', '1.0.0'],
    getMessage: getMessageForRetry,
  });
  trackOutgoingMessages();

  sock.ev.on('connection.update', (update) => {
    const { connection, lastDisconnect, qr } = update;

    if (qr) {
      // Path relatif modul (bukan hardcoded): di VPS WorkingDirectory=/opt/dukcapil sehingga
      // path dev tidak ada → write gagal → unhandled rejection → crash loop systemd.
      try {
        writeFileSync(new URL('../latest-qr.txt', import.meta.url), qr);
      } catch (e) {
        console.warn('[Bot] Gagal menulis latest-qr.txt:', e.message);
      }
      console.log('\n========================================');
      console.log('Scan QR Code berikut dengan WhatsApp Anda:');
      console.log('========================================\n');
      qrcode.generate(qr, { small: true });
      console.log('\n========================================\n');
    }

    if (connection === 'close') {
      const statusCode = lastDisconnect?.error?.output?.statusCode;
      const loggedOut = statusCode === DisconnectReason.loggedOut;
      connected = false;
      if (loggedOut) {
        // Nomor di-unlink dari HP: Baileys TIDAK bisa reconnect dengan kredensial lama,
        // jadi bot berhenti diam-diam kalau tidak dijelaskan. Beri arahan eksplisit.
        console.error('');
        console.error('[Bot] ===========================================');
        console.error('[Bot]  SESI WHATSAPP LOGGED OUT (nomor di-unlink dari HP).');
        console.error('[Bot]  Bot TIDAK reconnect otomatis. Cara perbaiki:');
        console.error('[Bot]    1) Tekan Ctrl+C untuk stop semua service.');
        console.error('[Bot]    2) Jalankan perintah: npm run wa:reset');
        console.error('[Bot]    3) Scan QR baru yang muncul di terminal.');
        console.error('[Bot] ===========================================');
        console.error('');
      } else {
        console.log(`[Bot] Connection closed (status=${statusCode ?? 'n/a'}). Reconnecting otomatis dalam ${RECONNECT_DELAY_MS / 1000} detik...`);
        scheduleReconnect('Reconnect');
      }
    } else if (connection === 'open') {
      connected = true;
      console.log('[Bot] WhatsApp connected!');
      verifyBackendKey();
      reportKnownMappings();
      startNotificationPoller();
      startDailyReport();
      startHousekeeping();
    }
  });

  sock.ev.on('creds.update', saveCreds);

  // WhatsApp privasi (LID): catat mapping LID -> nomor HP saat WhatsApp membagikan nomor
  // pengirim (chats.phoneNumberShare), supaya no_wa yang tersimpan nomor HP asli, bukan LID.
  // Mapping baru dilaporkan ke backend agar baris lama (yang terlanjur LID) ikut diperbaiki.
  sock.ev.on('chats.phoneNumberShare', ({ lid, jid } = {}) => {
    if (rememberLidPn(lid, jid)) {
      reportLidMap(String(lid).split('@')[0], String(jid).split('@')[0]).catch(() => {});
    }
  });

  sock.ev.on('messages.upsert', ({ messages }) => {
    for (const msg of messages) {
      if (msg.key.fromMe) continue;
      // Lock per identitas KANONIK: pesan @lid dan notifikasi ke nomor HP warga yang sama
      // WAJIB berbagi kunci, kalau tidak keduanya bisa saling menimpa state sesi (mis. rating).
      withJidLock(canonicalWaId(msg.key.remoteJid, msg.key?.senderPn), () => handleMessage(sock, msg));
    }
  });
}

// Reconnect non-terminal dengan jeda tetap: tanpa jeda, state auth yang rusak membuat loop
// reconnect + reprint QR tiap milidetik. Satu jadwal dalam satu waktu (tidak menumpuk timer).
function scheduleReconnect(context) {
  if (reconnectTimer) return;
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    connectToWhatsApp().catch((err) => {
      console.error(`[Bot] ${context} gagal:`, err.message);
      scheduleReconnect('Reconnect ulang');
    });
  }, RECONNECT_DELAY_MS);
}

// Laporkan ulang mapping LID→PN yang tersimpan di disk tiap kali bot terhubung, supaya backend
// memperbaiki baris lama (bot bisa belajar mapping sebelum laporan sempat terkirim).
async function reportKnownMappings() {
  const mappings = knownMappings();
  // Berurutan + jeda kecil: banyak mapping membuat burst request yang bisa kena rate limit.
  for (let i = 0; i < mappings.length; i++) {
    const { lid, pn } = mappings[i];
    await reportLidMap(lid, pn).catch(() => {});
    if (i < mappings.length - 1) await new Promise((r) => setTimeout(r, 150));
  }
}

let pollerFailures = 0;
let pollerNextAllowed = 0;
// In-flight guard: a tick that runs longer than the 5s interval must not overlap the next one,
// or two ticks race to claim/send the same NOTIF_QUEUED rows.
let pollerRunning = false;

// WhatsApp menolak kirim ke alamat nomor (PN) untuk akun yang sudah pindah ke LID
// (server balas bad-request), padahal balasan biasa lewat @lid selalu jalan.
// Pakai LID yang sudah dikenal; fallback ke PN seperti sebelumnya.
function lidJidForPn(pn) {
  const digits = String(pn).replace(/\D/g, '');
  for (const { lid, pn: mapped } of knownMappings()) {
    if (String(mapped).replace(/\D/g, '') === digits) return `${lid}@lid`;
  }
  return null;
}

function parseNotifMeta(notif) {
  try {
    return notif.meta ? JSON.parse(notif.meta) : null;
  } catch {
    return null;
  }
}

// prompt_rating tidak boleh diklaim saat warga masih di tengah alur lain: klaim menaikkan
// attempts, jadi notif yang diklaim lalu dilewatkan membakar percobaan tanpa pernah dikirim.
// Dibiarkan QUEUED supaya dicoba lagi tick berikutnya saat sesi warga sudah idle.
function ratingPromptBusy(notif) {
  const meta = parseNotifMeta(notif);
  if (!meta || !meta.prompt_rating) return false;
  const s = getSession(`${notif.no_wa}@s.whatsapp.net`);
  return s.step !== 'idle' && s.step !== 'await_rating';
}

// Kesalahan sementara (timeout/socket/rate limit) diulang di tick yang sama sebelum dilaporkan
// gagal. Backend menaikkan attempts saat KLAIM, jadi satu klaim = satu percobaan di mata backend
// berapa pun kali kirim diulang di sini — report gagal setelah 3 kali = 1 attempt terpakai.
const PERMANENT_SEND_ERROR = /not-authorized|forbidden|blocked|jid[_ ]?not[_ ]?in[_ ]?(whatsapp|app)|number (is )?not|user not found|item-not-found|unlink/i;

async function sendNotificationWithRetry(jid, text) {
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      await sendNotification(sock, jid, text);
      return;
    } catch (e) {
      const msg = String(e?.message || e);
      if (attempt === 3 || PERMANENT_SEND_ERROR.test(msg)) throw e;
      console.warn(`[Bot] Notification send gagal (percobaan ${attempt}/3), mengulang: ${msg}`);
      await new Promise((r) => setTimeout(r, 1500));
    }
  }
}

function startNotificationPoller() {
  if (pollerTimer) return;
  console.log('[Bot] Notification poller started');
  pollerTimer = setInterval(async () => {
    if (pollerRunning) return;
    if (!connected || !sock) return;
    // Backoff: saat backend bermasalah, tunda tick supaya tidak spam log tiap 5 detik.
    const now = Date.now();
    if (now < pollerNextAllowed) return;
    pollerRunning = true;
    try {
      const res = await getPendingNotifications();
      pollerFailures = 0;
      pollerNextAllowed = 0;
      if (!res.data || !res.data.length) return;

      // Nomor HP asli belum diketahui (pesan masuk sebagai LID) → JANGAN kirim ke JID palsu.
      // Baris seperti ini TIDAK diklaim, supaya tetap QUEUED dan dicoba lagi setelah mapping
      // LID→PN diketahui (auto-heal). Sama halnya untuk prompt_rating saat sesi warga sibuk.
      const siapKirim = res.data.filter((n) => isPhoneNumber(n.no_wa) && !ratingPromptBusy(n));

      // Klaim dulu (tandai NOTIF_SENDING + naikkan attempts) SEBELUM mengirim, supaya tidak
      // terkirim ganda bila laporan "sent" gagal. Hanya id yang benar-benar diklaim yang dikirim.
      let claimedIds = [];
      if (siapKirim.length) {
        const claimRes = await claimNotifications(siapKirim.map((n) => n.id));
        claimedIds = Array.isArray(claimRes?.claimed) ? claimRes.claimed : [];
      }
      const claimedSet = new Set(claimedIds);
      const claimedNotifs = siapKirim.filter((n) => claimedSet.has(n.id));
      if (!claimedNotifs.length) return;

      const sentIds = [];
      const failures = [];
      for (const notif of claimedNotifs) {
        // Throttle saat batch besar agar tidak kena rate-limit WhatsApp.
        if (claimedNotifs.length > 8) await new Promise((r) => setTimeout(r, 250));
        const jid = notif.no_wa.includes('@')
          ? notif.no_wa
          : (lidJidForPn(notif.no_wa) || `${notif.no_wa}@s.whatsapp.net`);
        try {
          await sendNotificationWithRetry(jid, notif.message);
        } catch (sendError) {
          // Percobaan gagal dicatat ke backend: hitungan percobaan (yang sudah dinaikkan saat
          // klaim) menentukan apakah dicoba lagi atau dihentikan. Tanpa ini nomor tidak valid
          // dicoba tiap 5 detik selamanya.
          console.error('[Bot] Notification send failed:', sendError.message);
          failures.push({ id: notif.id, error: sendError.message });
          continue;
        }

        // Jenis notifikasi dibaca dari meta terstruktur, bukan dari teks pesan.
        const meta = parseNotifMeta(notif);
        if (meta && meta.prompt_rating) {
          const { promptRating } = await import('./handlers/message.js');
          // Lewat lock per-JID yang sama dengan handler pesan: tanpa ini prompt rating bisa
          // menimpa sesi warga yang sedang upload tiket lain (nomor_antrean/step ke-clobber).
          const applied = await withJidLock(canonicalWaId(jid), async () => {
            const s = getSession(jid);
            if (s.step !== 'idle' && s.step !== 'await_rating') return false;
            await promptRating(sock, jid, notif.pengajuan_id, notif.nomor_antrean);
            return true;
          });
          // Sesi berubah jadi sibuk di tengah tick → jangan ditandai terkirim; biarkan klaim
          // kedaluwarsa dan dicoba lagi setelah sesi warga kembali idle.
          if (!applied) continue;
        }
        sentIds.push(notif.id);
      }

      if (sentIds.length || failures.length) {
        await reportNotifications(sentIds, failures);
      }
    } catch (e) {
      pollerFailures++;
      // 15s, 30s, 45s, ... cap 60s — tidak spam log tiap 5 detik saat backend down.
      pollerNextAllowed = Date.now() + Math.min(60000, pollerFailures * 15000);
      console.error(`[Bot] Notification poller failed (attempt ${pollerFailures}):`, e.message);
    } finally {
      pollerRunning = false;
    }
  }, 5000);
}

// --- Laporan otomatis ke superadmin (jadwal dari DB, diatur Superadmin di dashboard) ---
// Bot membaca konfigurasi tiap tick (tanpa restart). Frekuensi: harian/mingguan/bulanan/tahunan.
// Anti kirim-ganda terbatas crash: kirim sukses → tandai lokal dulu, lalu ke backend. Bila
// markReportSent gagal/tengah-crash, tick berikutnya TIDAK mengirim ulang (kunci lokal), hanya
// mengulang pemberian tanda. Tanpa ini laporan bisa berulang tiap tick sampai tanda masuk.
const reportDikirimLokal = new Set();

async function maybeSendScheduledReport() {
  if (!connected || !sock) return;
  try {
    const res = await getReportConfig();
    const config = res?.data;
    if (!config || !config.enabled) return;
    let recipient = String(config.recipient || SUPERADMIN_WA || '').replace(/\D/g, '');
    // Normalize a local 0-prefixed number to the 62 international form the sender requires,
    // then skip (with a log) instead of failing silently when the recipient is unusable.
    if (recipient.startsWith('0')) recipient = `62${recipient.slice(1)}`;
    if (!isPhoneNumber(recipient)) {
      console.warn('[Bot] Nomor penerima laporan tidak valid, laporan dilewati:', recipient || '(kosong)');
      return;
    }

    // Zona WIB eksplisit (process TZ sudah dipaksa, ini menjaga konsistensi pembacaan jam/hari).
    const now = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Jakarta' }));
    if (!isDue(config, now)) return;

    const key = periodKey(config, now);
    if (config.last_sent_period === key) {
      // Terkonfirmasi di backend — bersihkan flag lokal supaya tidak tumbuh.
      reportDikirimLokal.delete(key);
      return;
    }
    if (reportDikirimLokal.has(key)) {
      // Sudah dikirim dari proses ini, tanda backend gagal masuk → ulangi tanda SAJA.
      await markReportSent(key).catch((e) => console.warn('[Bot] Ulangi tanda laporan gagal:', e?.message || e));
      return;
    }

    const r = await getDailyReport();
    if (!r || r.error) return;

    const statusLines = (r.byStatus || []).map((s) => `• ${s.status}: ${s.count}`).join('\n');
    const kecLines = (r.byKecamatan || []).map((k) => `• ${k.nama}: ${k.count}`).join('\n');
    const rating = r.ratingAvg ? `${r.ratingAvg}/5 (${r.ratingCount} penilaian)` : 'Belum ada';
    const label = { daily: 'Harian', weekly: 'Mingguan', monthly: 'Bulanan', yearly: 'Tahunan' }[config.frequency] || 'Otomatis';
    // Backend hanya punya endpoint rekap HARI INI (/bot/report/daily) — jangan diberi label
    // mingguan/bulanan padahal datanya hari ini. Jadwal kirim tetap mengikuti frekuensi.
    const msg = `📊 Rekap Data Hari Ini, Dukcapil Kota Tegal (${r.tanggal})\nDikirim otomatis sesuai jadwal ${label.toLowerCase()}.\n\nTotal pengajuan hari ini: ${r.total}\nNomor antrean terbit: ${r.nomorAntreanTerbit ?? r.total}\n\nPer status:\n${statusLines || 'Tidak ada'}\n\nPer kecamatan:\n${kecLines || 'Tidak ada'}\n\nPenilaian layanan: ${rating}`;

    await sendNotification(sock, lidJidForPn(recipient) || `${recipient}@s.whatsapp.net`, msg);
    reportDikirimLokal.add(key);
    try {
      await markReportSent(key);
    } catch (e) {
      console.warn(`[Bot] Tanda laporan (periode ${key}) gagal — tick berikut hanya mengulang tanda:`, e?.message || e);
    }
    console.log(`[Bot] Laporan ${label} terkirim ke ${recipient} (periode ${key}).`);
  } catch (e) {
    console.error('[Bot] Laporan terjadwal gagal:', e.message);
  }
}

function startDailyReport() {
  if (reportTimer) return;
  console.log('[Bot] Penjadwal laporan aktif — konfigurasi dibaca dari dashboard (Superadmin).');
  maybeSendScheduledReport();
  reportTimer = setInterval(maybeSendScheduledReport, 5 * 60 * 1000);
}

// --- Housekeeping ---
// 1) Tutup tiket DIAJUKAN yang telantar supaya tidak mengunci warga dari pengajuan baru.
// 2) Buang berkas sesi lama.
function startHousekeeping() {
  if (housekeepingTimer) return;

  const run = async () => {
    try {
      const res = await expireStaleTickets(STALE_TICKET_HOURS, STALE_WARN_HOURS);
      if (res && res.closed) {
        console.log(`[Bot] Housekeeping: ${res.closed} tiket telantar ditutup (${(res.nomor || []).join(', ')})`);
      }
      if (res && res.warned) {
        console.log(`[Bot] Housekeeping: ${res.warned} tiket hampir telantar diperingatkan (${(res.nomor_diperingatkan || []).join(', ')})`);
      }
    } catch (e) {
      console.error('[Bot] Housekeeping tiket gagal:', e.message);
    }
    try {
      const hpl = await remindHpl();
      if (hpl && hpl.reminded) {
        console.log(`[Bot] Housekeeping: ${hpl.reminded} pengingat HPL diantrekan`);
      }
    } catch (e) {
      console.error('[Bot] Housekeeping pengingat HPL gagal:', e.message);
    }
    const pruned = pruneSessions();
    if (pruned) console.log(`[Bot] Housekeeping: ${pruned} berkas sesi lama dibuang`);
    // Buang berkas tmp yatim: crash di antara saveMedia dan updateSession(_pendingUpload)
    // meninggalkan berkas yang TIDAK dirujuk sesi mana pun — prune sesi tidak melihatnya.
    const swept = sweepOldTemp();
    if (swept) console.log(`[Bot] Housekeeping: ${swept} berkas tmp yatim dibuang`);
  };

  run();
  housekeepingTimer = setInterval(run, 6 * 60 * 60 * 1000);
}

// Scan ./tmp: berkas wa-* yang lebih tua dari 24 jam hapus apa pun sebarannya (session file
// yang mereferensinya secara sah sudah habis usainya juga, karena sesi punya jendela 7 hari).
function sweepOldTemp(maxAgeMs = 24 * 60 * 60 * 1000) {
  let n = 0;
  try {
    const dir = './tmp';
    if (!existsSync(dir)) return 0;
    const now = Date.now();
    for (const name of readdirSync(dir)) {
      if (!/^wa-.+\./.test(name)) continue;
      const full = join(dir, name);
      try {
        if (now - statSync(full).mtimeMs > maxAgeMs) {
          unlinkSync(full);
          n += 1;
        }
      } catch {
        // berkas bisa hilang di proses lain — abaikan
      }
    }
  } catch (e) {
    console.warn('[Bot] Sweep tmp gagal:', e.message);
  }
  return n;
}

// Cek satu kali saat bot terhubung: pastikan BOT_API_KEY cocok dengan backend. Kalau mismatch,
// setiap request bot akan 401 — lebih baik kasih peringatan jelas di terminal sekarang daripada
// warga menemui error "API key tidak valid" saat chat.
async function verifyBackendKey() {
  try {
    const res = await getPendingNotifications();
    if (res && res.error === 'invalid_response') {
      console.warn('[Bot] Backend merespons bukan JSON (error/proxy?) — verifikasi key dilewati.');
    } else if (res && res.error && /api key|tidak valid/i.test(String(res.error))) {
      console.error('');
      console.error('[Bot] ===========================================');
      console.error('[Bot]  BOT_API_KEY TIDAK COCOK DENGAN BACKEND!');
      console.error('[Bot]  wa-bot/.env BOT_API_KEY != backend/.env BOT_API_KEY.');
      console.error('[Bot]  Setiap request bot akan gagal (401).');
      console.error('[Bot]  Perbaiki: samakan BOT_API_KEY di kedua berkas .env, lalu');
      console.error('[Bot]             Ctrl+C -> npm run wa:reset (atau npm start).');
      console.error('[Bot] ===========================================');
      console.error('');
    } else {
      console.log('[Bot] BOT_API_KEY terverifikasi cocok dengan backend.');
    }
  } catch (e) {
    // Backend belum jalan / network error — bukan masalah key; poller akan retry.
    console.warn('[Bot] Verifikasi key dilewati (backend belum siap/network):', e.message);
  }
}

connectToWhatsApp().catch((err) => {
  console.error('[Bot] Failed to connect:', err);
  // Treat the first connection like any other drop: retry with backoff instead of leaving the
  // process with nothing pending after a transient boot failure.
  scheduleReconnect('Reconnect awal');
});
