// WhatsApp versi baru kadang kirim pesan 1:1 pakai LID (Linked Identity) alih-alih nomor HP,
// untuk privasi. Bot butuh nomor HP asli (PN) untuk kolom `no_wa` — supaya petugas bisa WA warga
// dan kepemilikan tiket konsisten.
//
// Sumber PN yang andal adalah message key: Baileys mengisi `key.senderPn` dari attribute
// `sender_pn` pada stanza (decode-wa-message.js). Event `chats.phoneNumberShare` hanya menyala
// untuk protocol SHARE_PHONE_NUMBER, jadi TIDAK cukup untuk pesan biasa.
//
// Mapping disimpan ke disk supaya tetap ada setelah bot restart, dan dipakai untuk memulihkan
// pesan yang terlanjur tersimpan sebagai LID (lihat backend POST /api/bot/lid-map).
import { readFileSync, writeFileSync, mkdirSync, renameSync, unlinkSync } from 'fs';
import { dirname } from 'path';

const lidToPn = new Map();
let loadedFrom = null;
let loaded = false;

function mapFile() {
  return process.env.BOT_LID_MAP_FILE || './data/lid-map.json';
}

function loadOnce() {
  if (loaded && loadedFrom === mapFile()) return;
  loaded = true;
  loadedFrom = mapFile();
  lidToPn.clear();
  let rawText;
  try {
    rawText = readFileSync(mapFile(), 'utf8');
  } catch (e) {
    // Berkas belum ada (run pertama) → mulai kosong tanpa suara. Selain itu → peringatan jelas.
    if (e.code !== 'ENOENT') {
      console.warn(`[LID] Berkas ${mapFile()} tidak terbaca — memulai dengan mapping kosong:`, e.message);
    }
    return;
  }
  try {
    const raw = JSON.parse(rawText);
    for (const [lid, pn] of Object.entries(raw || {})) {
      if (lid && pn) lidToPn.set(String(lid), String(pn));
    }
  } catch (e) {
    // Berkas rusak (JSON tidak valid) → mulai kosong; jangan crash, tapi jangan diam juga.
    console.warn(`[LID] Berkas ${mapFile()} rusak (JSON tidak valid) — memulai dengan mapping kosong:`, e.message);
  }
}

function persist() {
  const file = mapFile();
  const tmp = `${file}.${process.pid}.tmp`;
  try {
    mkdirSync(dirname(file), { recursive: true });
    // Tulis-ke-temp lalu rename: writeFileSync langsung memotong berkas lama dulu, jadi crash
    // di tengah menulis menghapus SEMUA mapping. rename atomik di filesystem yang sama.
    writeFileSync(tmp, JSON.stringify(Object.fromEntries(lidToPn)), 'utf8');
    renameSync(tmp, file);
  } catch (e) {
    console.error('[LID] Gagal menyimpan mapping LID:', e.message);
    try { unlinkSync(tmp); } catch { /* berkas temp mungkin tidak terbentuk */ }
  }
}

function digits(value) {
  return String(value || '').replace(/\D/g, '');
}

// Nomor HP WhatsApp yang bisa dihubungi (Indonesia): 62 diikuti 8-14 digit.
// LID mentah (mis. 197946905739497) dan nomor berawalan 0 tidak lolos.
// Dites pada NILAI ASLI (bukan hasil strip): gate penyimpan notifikasi memakai fungsi ini,
// jadi "62-812-..." tiruan harus tetap ditahan seperti yang tercatat di backend.
export function isPhoneNumber(value) {
  return /^62\d{8,14}$/.test(String(value || ''));
}

// Catat pasangan LID → nomor HP. Mengembalikan true hanya bila mapping baru/berubah,
// supaya pemanggil (message handler) tahu kapan perlu melapor ke backend.
export function rememberLidPn(lidJid, pnJid) {
  loadOnce();
  if (!lidJid || !pnJid) return false;
  const lid = digits(lidJid);
  const pn = digits(pnJid);
  if (!lid || lid === pn) return false;
  if (!isPhoneNumber(pn)) return false;
  if (lidToPn.get(lid) === pn) return false;
  lidToPn.set(lid, pn);
  persist();
  console.log(`[LID] Dipetakan: ${lid} -> ${pn}`);
  return true;
}

// Identitas warga KANONIK tanpa log: nomor HP bila diketahui, kalau tidak potongan LID/nomor.
// Dipakai sebagai kunci sesi & lock supaya pesan @lid dan notifikasi ke nomor HP menghasilkan
// kunci yang sama. Berbeda dari resolveWargaNo, fungsi ini TIDAK memperingatkan LID tak dikenal
// karena dipanggil sangat sering (setiap akses sesi).
export function canonicalWaId(jid, senderPn = null) {
  loadOnce();
  const pn = digits(senderPn);
  if (senderPn && isPhoneNumber(pn)) return pn;
  const s = String(jid || '');
  if (s.endsWith('@s.whatsapp.net')) return s.split('@')[0];
  if (s.endsWith('@lid')) {
    const lid = s.split('@')[0];
    return lidToPn.get(lid) || lid;
  }
  return s.split('@')[0] || s;
}

// Dari jid pesan, kembalikan nomor HP (format 62...).
// - Pesan @s.whatsapp.net → potongan angkanya.
// - Pesan @lid yang nomornya belum diketahui → kembalikan LID mentah + log. Kepemilikan tiket
//   tetap konsisten karena warga yang sama selalu mengirim sebagai LID yang sama, dan mapping
//   akan terisi begitu pesan berikutnya membawa senderPn.
export function resolveWargaNo(jid) {
  loadOnce();
  const s = String(jid || '');
  if (s.endsWith('@s.whatsapp.net')) return s.split('@')[0];
  if (s.endsWith('@lid')) {
    const lid = s.split('@')[0];
    const pn = lidToPn.get(lid);
    if (pn) return pn;
    console.warn('[Bot] Pesan masuk pakai LID, nomor HP belum diketahui:', s);
    return lid;
  }
  return s.split('@')[0];
}

// Semua pasangan LID→PN yang diketahui (dipakai untuk melapor ke backend satu kali saat start).
export function knownMappings() {
  loadOnce();
  return [...lidToPn.entries()].map(([lid, pn]) => ({ lid, pn }));
}
