// Per-user session state for WA bot conversation flow
// State machine: idle → pilih_kecamatan → pilih_kategori → pilih_sub → input_nik → input_nama
//              → konfirmasi_nik → upload_dokumen (↔ pilih_jenis_dokumen) → done
//
// State disimpan sebagai berkas JSON (satu berkas per nomor) supaya alur warga TIDAK hilang
// saat bot restart. Sebelumnya sesi hanya ada di memori: begitu bot restart, warga yang masih
// di tengah upload tidak bisa melanjutkan tiketnya dan tiketnya nyangkut di status DIAJUKAN.

import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync, statSync, unlinkSync, renameSync } from 'fs';
import { createHash } from 'crypto';
import { join, basename } from 'path';
import { canonicalWaId } from '../services/lid-map.js';

const SESSION_DIR = process.env.BOT_CONVERSATION_DIR || './data/conversations';
const MAX_AGE_MS = Number(process.env.BOT_CONVERSATION_MAX_DAYS || 7) * 24 * 60 * 60 * 1000; // sesi telantar dibuang saat housekeeping

const DEFAULT_STATE = {
  step: 'idle',
  kecamatan_id: null,
  kecamatan_nama: null,
  kategori_id: null,
  kategori_nama: null,
  sub_layanan_id: null,
  sub_layanan_nama: null,
  persyaratan: [],
  nik: null,
  nama: null,
  pengajuan_id: null,
  nomor_antrean: null,
  uploaded_docs: [],
  awaiting_rating: null,
  // Layanan dengan field isian tambahan (mis. HPL): daftar field + jawabannya, diisi sebelum NIK.
  _fields: undefined,
  _fieldValues: undefined,
  data_tambahan: null,
};

const cache = new Map();
// Cache dibatasi: tanpa batas, sesi warga menumpuk tanpa henti sepanjang umur proses.
// Map mempertahankan urutan sisipan → sisipan tertua keluar lebih dulu.
const CACHE_MAX = 200;

function cacheSet(key, state) {
  if (!cache.has(key) && cache.size >= CACHE_MAX) {
    cache.delete(cache.keys().next().value);
  }
  cache.set(key, state);
}

// Kunci sesi = identitas warga KANONIK (nomor HP bila diketahui, kalau tidak LID). Ini menyatukan
// sesi ketika warga mengirim pesan via @lid tetapi notifikasi/rating dibalas ke nomor HP: keduanya
// menghasilkan kunci sama, sehingga alur rating tidak putus untuk pengguna mode privasi WhatsApp.
function keyOf(jid) {
  return canonicalWaId(jid);
}

function fileFor(jid) {
  const hash = createHash('sha1').update(String(keyOf(jid))).digest('hex').slice(0, 16);
  return join(SESSION_DIR, `${hash}.json`);
}

function persist(jid, state) {
  const file = fileFor(jid);
  const tmp = `${file}.${process.pid}.tmp`;
  try {
    mkdirSync(SESSION_DIR, { recursive: true });
    // Write-to-temp then atomic rename (same as lid-map): a crash mid-write must not truncate
    // the previous session file and lose a warga's in-progress state.
    writeFileSync(tmp, JSON.stringify(state), 'utf8');
    renameSync(tmp, file);
  } catch (e) {
    console.error('[Session] Gagal menyimpan sesi:', e.message);
    try { unlinkSync(tmp); } catch { /* temp file may not exist */ }
  }
}

export function getSession(jid) {
  const key = keyOf(jid);
  if (cache.has(key)) return cache.get(key);

  let state = { ...DEFAULT_STATE };
  const file = fileFor(jid);
  if (existsSync(file)) {
    try {
      const parsed = JSON.parse(readFileSync(file, 'utf8'));
      state = { ...DEFAULT_STATE, ...parsed };
    } catch {
      // berkas rusak / separuh tertulis → mulai dari state bersih, jangan sampai bot crash
      console.error('[Session] Berkas sesi tidak terbaca, memulai sesi baru:', file);
    }
  }
  cacheSet(key, state);
  return state;
}

export function setStep(jid, step) {
  const s = getSession(jid);
  s.step = step;
  persist(jid, s);
  return s;
}

export function resetSession(jid) {
  const key = keyOf(jid);
  // Lewat getSession (bukan cache.get) supaya sesi yang ter-evict dari cache tetap terbaca dari
  // disk — kalau tidak, berkas _pendingUpload yang belum dilabeli tidak ikut dibuang.
  const prev = getSession(jid);
  // Berkas tmp yang menunggu dipilih labelnya ikut dibuang supaya reset sesi (MENU/BANTUAN)
  // tidak meninggalkan berkas yatim di disk.
  if (prev?._pendingUpload?.filepath) {
    try {
      unlinkSync(prev._pendingUpload.filepath);
    } catch {
      // berkas mungkin sudah tidak ada
    }
  }
  const s = { ...DEFAULT_STATE };
  cacheSet(key, s);
  persist(jid, s);
  return s;
}

export function updateSession(jid, patch) {
  const s = getSession(jid);
  Object.assign(s, patch);
  persist(jid, s);
  return s;
}

// Housekeeping: sesi yang tidak disentuh lebih dari maxAgeMs dihapus dari disk & cache.
export function pruneSessions(maxAgeMs = MAX_AGE_MS) {
  let removed = 0;
  try {
    if (!existsSync(SESSION_DIR)) return 0;
    const now = Date.now();
    const keepHashes = new Set([...cache.keys()].map((jid) => basename(fileFor(jid))));

    for (const name of readdirSync(SESSION_DIR)) {
      if (!name.endsWith('.json')) continue;
      const full = join(SESSION_DIR, name);
      const age = now - statSync(full).mtimeMs;
      if (age <= maxAgeMs || keepHashes.has(name)) continue;
      // Berkas unggahan yang menunggu label ikut dibuang — kalau tidak, file di ./tmp jadi yatim.
      try {
        const parsed = JSON.parse(readFileSync(full, 'utf8'));
        const pending = parsed?._pendingUpload?.filepath;
        if (pending) {
          try { unlinkSync(pending); } catch { /* berkas mungkin sudah tidak ada */ }
        }
      } catch {
        // berkas sesi rusak: tetap dibuang
      }
      unlinkSync(full);
      removed += 1;
    }
  } catch (e) {
    console.error('[Session] Housekeeping sesi gagal:', e.message);
  }
  return removed;
}
