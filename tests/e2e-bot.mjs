// Uji logika bot WhatsApp TANPA koneksi WhatsApp asli.
//
// Cara kerja: handleMessage(sock, msg) dipanggil langsung dengan "sock" tiruan yang merekam
// setiap pesan keluar. Jadi seluruh percakapan warga (menu, pilih layanan, NIK, nama, upload,
// status, batalkan, lanjutkan) bisa diuji otomatis tanpa HP maupun QR.
//
// Prasyarat: backend sudah hidup (TZ=Asia/Jakarta) dengan DB hasil `npm run seed`,
//           dan BOT_API_KEY di .env sama dengan E2E_BOT_KEY di bawah.
// Jalankan: node tests/e2e-bot.mjs
//
// Catatan: pengiriman berkas (foto/PDF) TIDAK diuji di sini karena butuh media WhatsApp asli;
// jalur unggah sudah diuji di tests/e2e-api.mjs lewat endpoint backend.

import { rmSync, existsSync, readFileSync, unlinkSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { isAbsolute, join } from 'path';
import { assertMutationAllowed } from './lib/guard.mjs';

// Konfigurasi dibaca dari backend/.env supaya tes jalan apa adanya, baik dari root project
// (`npm test`, tes ada di tests/) maupun dari salinan luar (../work/tests/).
function readBackendEnv(key) {
  for (const rel of ['../backend/.env', '../work/backend/.env']) {
    try {
      const txt = readFileSync(new URL(rel, import.meta.url), 'utf8');
      const line = txt.split('\n').find((l) => l.trim().startsWith(`${key}=`));
      if (line) return line.slice(line.indexOf('=') + 1).trim().replace(/^["']|["']$/g, '');
    } catch {
      /* coba jalur berikutnya */
    }
  }
  return undefined;
}

// PENGAMAN: suite ini MENULIS (buat/hapus tiket lewat API, unggah dokumen). Dijalankan SEBELUM
// modul bot/database diimpor — jalankan hanya pada database uji atau E2E_ALLOW_MUTATION=1.
await assertMutationAllowed('e2e-bot');

process.env.BACKEND_API_URL =
  process.env.E2E_BASE ||
  `http://127.0.0.1:${process.env.PORT || readBackendEnv('BACKEND_PORT') || 3001}/api`;
process.env.BOT_API_KEY = process.env.E2E_BOT_KEY || readBackendEnv('BOT_API_KEY');
process.env.BOT_CONVERSATION_DIR = process.env.E2E_CONVERSATION_DIR || join(tmpdir(), 'e2e-bot-conversations');
process.env.BOT_LID_MAP_FILE = process.env.E2E_LID_MAP_FILE || join(tmpdir(), 'e2e-bot-lid-map.json');

rmSync(process.env.BOT_CONVERSATION_DIR, { recursive: true, force: true });
rmSync(process.env.BOT_LID_MAP_FILE, { force: true });

// Modul bot di-import dari dalam project (../wa-bot) atau dari salinan luar (../work/wa-bot).
const WA_BOT_MESSAGE = (() => {
  for (const rel of ['../wa-bot/src/handlers/message.js', '../work/wa-bot/src/handlers/message.js']) {
    const p = new URL(rel, import.meta.url);
    if (existsSync(p)) return p.href;
  }
  throw new Error('modul bot tidak ditemukan (wa-bot/src/handlers/message.js)');
})();
const { handleMessage } = await import(WA_BOT_MESSAGE);

const BASE = process.env.BACKEND_API_URL;
const BOT_KEY = process.env.BOT_API_KEY;
const PASSWORD = process.env.E2E_PASSWORD || 'dukcapil123';
// Folder backend: bisa di dalam project (../backend) atau di salinan luar (../work/backend).
const BACKEND_DIR =
  process.env.E2E_BACKEND_DIR ||
  (() => {
    for (const rel of ['../backend', '../work/backend']) {
      const p = new URL(rel, import.meta.url).pathname.replace(/\/$/, '');
      if (existsSync(p)) return p;
    }
    return new URL('../backend', import.meta.url).pathname.replace(/\/$/, '');
  })();

const { getDb } = await import(new URL('../backend/src/db/index.js', import.meta.url).href);

// Berkas hasil unggahan suite ini dibersihkan di akhir jalannya supaya backend/uploads tidak
// menumpuk sisa tes. Hanya berkas yang diunggah suite ini yang dicatat/dihapus.
const berkasUji = [];
const UPLOAD_DIR = (() => {
  const dir = process.env.UPLOAD_DIR || readBackendEnv('UPLOAD_DIR') || './uploads';
  return isAbsolute(dir) ? dir : join(BACKEND_DIR, dir);
})();
function bersihkanUploadUji() {
  for (const nama of berkasUji) {
    try {
      unlinkSync(join(UPLOAD_DIR, nama));
    } catch {
      /* sudah hilang (ENOENT) — abaikan */
    }
  }
}

// Nomor antrean (mis. TS-001) dipakai warga, sedangkan endpoint unggah memakai id numerik.
// Ambil id langsung dari database supaya tes tidak bergantung pada bentuk respons API.
function pengajuanIdByNomor(nomor) {
  const db = getDb();
  // Cukup berdasarkan nomor, ambil yang TERBARU. Filter tanggal_antrean=date('now','+7 hours')
  // membuat tes gagal saat suite melewati tengah malam WIB di tengah jalan (tiket dibuat tepat
  // sebelum tengah malam dicari dengan "hari ini" sesudahnya). Nomor antrean memang berulang
  // tiap hari, jadi baris dengan id terbesar adalah tiket yang barusan dibuat suite ini.
  const r = db.prepare('SELECT id FROM pengajuan WHERE nomor_antrean=? ORDER BY id DESC LIMIT 1').get(nomor);
  return r ? Number(r.id) : null;
}

function pengajuanNoWa(nomor) {
  const db = getDb();
  const r = db.prepare('SELECT no_wa FROM pengajuan WHERE nomor_antrean=? ORDER BY id DESC LIMIT 1').get(nomor);
  return r ? r.no_wa : null;
}

let pass = 0;
const failures = [];

function ok(name, cond, extra = '') {
  if (cond) {
    pass += 1;
    console.log(`  OK   ${name}`);
  } else {
    failures.push(`${name} ${extra}`.trim());
    console.log(`  FAIL ${name} ${extra}`);
  }
}

function section(title) {
  console.log(`\n=== ${title} ===`);
}

// --- Sock tiruan: merekam teks yang dikirim bot ---
function makeSock() {
  const sent = [];
  return {
    sent,
    async sendMessage(jid, content) {
      sent.push(content?.text ?? '');
      return { key: { id: `mock-${sent.length}` } };
    },
    async sendPresenceUpdate() {},
    async readMessages() {},
    async sendReceipt() {},
  };
}

function makeMsg(jid, text) {
  return { key: { remoteJid: jid, fromMe: false, id: `m${Math.random()}` }, message: { conversation: text } };
}

let sock = makeSock();

// Kirim satu pesan masuk, kembalikan gabungan balasan bot.
async function say(jid, text) {
  sock.sent.length = 0;
  await handleMessage(sock, makeMsg(jid, text));
  return sock.sent.join('\n');
}

// --- Helper HTTP untuk aksi yang biasanya dilakukan petugas di dashboard ---
async function api(method, path, { body, token, botKey } = {}) {
  const headers = { 'Content-Type': 'application/json' };
  if (token) headers.Authorization = `Bearer ${token}`;
  if (botKey) headers['x-api-key'] = BOT_KEY;
  const res = await fetch(BASE + path, { method, headers, body: body ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    data = text;
  }
  return { status: res.status, data };
}

// Cache token dipakai bersama suite API (/tmp/dukcapil-e2e-tokens.json): rate limit login backend
// hanya 10 percobaan / 15 menit / IP, jadi menjalankan suite berkali-kali harus memakai ulang token
// yang masih berlaku supaya tidak gagal karena 429.
const TOKEN_CACHE = process.env.E2E_TOKEN_CACHE || join(tmpdir(), 'dukcapil-e2e-tokens.json');
const TOKENS = (() => {
  try {
    return JSON.parse(readFileSync(TOKEN_CACHE, 'utf8'));
  } catch {
    return {};
  }
})();

function jwtExpiry(token) {
  try {
    return JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()).exp * 1000;
  } catch {
    return 0;
  }
}

async function login(username) {
  const cached = TOKENS[username];
  if (cached && jwtExpiry(cached) - Date.now() > 5 * 60 * 1000) return cached;

  const res = await api('POST', '/auth/login', { body: { username, password: PASSWORD } });
  if (!res.data?.token) console.log(`     (login ${username} gagal: ${res.status} ${JSON.stringify(res.data)})`);
  if (res.data?.token) {
    TOKENS[username] = res.data.token;
    try {
      writeFileSync(TOKEN_CACHE, JSON.stringify(TOKENS));
    } catch {
      /* cache hanya optimasi */
    }
  }
  return res.data?.token;
}

// Unggah satu dokumen seperti yang dilakukan bot (multipart + x-api-key).
// id = id numerik pengajuan (lihat pengajuanIdByNomor).
async function uploadDoc(pengajuanId, noWa, jenisDokumen, filename) {
  const form = new FormData();
  // Backend memverifikasi magic byte (PNG = 89 50 4E 47 0D 0A 1A 0A) — konten teks polos ditolak 400.
  const badan = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
    ...new TextEncoder().encode(`dummy-${jenisDokumen}`)]);
  form.append('file', new Blob([badan], { type: 'image/png' }), filename);
  form.append('jenis_dokumen', jenisDokumen);
  form.append('no_wa', noWa);
  const res = await fetch(`${BASE}/bot/pengajuan/${pengajuanId}/dokumen`, {
    method: 'POST',
    headers: { 'x-api-key': BOT_KEY },
    body: form,
  });
  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    data = text;
  }
  return { status: res.status, data };
}

// Persyaratan dokumen sebuah sub layanan diambil dari API, bukan ditulis ulang di tes,
// supaya perubahan daftar persyaratan di seed tidak membuat tes lulus/gagal palsu.
async function subRequirements(subLayananId) {
  const res = await fetch(`${BASE}/layanan/sub/${subLayananId}`);
  const row = await res.json();
  return JSON.parse(row.persyaratan_json || '[]');
}

async function uploadAll(subLayananId, pengajuanId, noWa) {
  const reqs = await subRequirements(subLayananId);
  const results = [];
  for (const [i, jenis] of reqs.entries()) {
    const r = await uploadDoc(pengajuanId, noWa, jenis, `doc${i + 1}.png`);
    if (r.data?.filename) berkasUji.push(r.data.filename);
    results.push(r);
  }
  return results;
}

async function main() {
  console.log(`Uji bot terhadap ${BASE}\n`);

  const tokenTs = await login('petugas_ts');
  // Nomor unik per jalankan: guard "maksimal 2 pengajuan aktif" menghitung tiket sebuah nomor,
  // jadi nomor tetap membuat tes gagal begitu database berisi sisa jalankan sebelumnya.
  const RUN = String(process.env.E2E_RUN_ID || Date.now() % 1000000).padStart(6, '0');
  // Awalan 6299 sengaja PALSU (bukan nomor seluler Indonesia yang dipakai) supaya bila ada bot
  // WA hidup yang ikut mempolling, tidak ada pesan yang mendarat ke nomor warga sungguhan —
  // bentuknya tetap lolos validasi ^62\d{8,14}$.
  const WA1 = `6299${RUN}1`;
  const WA2 = `6299${RUN}2`;
  const WA3 = `6299${RUN}3`;
  const WA4 = `6299${RUN}4`;
  const WA5 = `6299${RUN}5`;
  const JID1 = `${WA1}@s.whatsapp.net`;

  // ---------- 1. Menu utama & validasi pilihan ----------
  section('Menu utama & validasi');
  let out = await say(JID1, 'HALO');
  ok('HALO menampilkan daftar kecamatan', out.includes('Pilih lokasi pelayanan') && out.includes('Tegal Selatan'));
  ok('menu menyebut perintah baru (ANTREAN & LANJUT)', out.includes('ANTREAN') && out.includes('LANJUT'));
  out = await say(JID1, '99');
  // Jumlah pilihan ikut data lokasi aktif (titik jemput bola bisa ditambah dari dashboard),
  // jadi yang diuji adalah penolakan di luar rentang, bukan angka pastinya.
  ok('nomor kecamatan di luar daftar ditolak', /Pilih nomor 1-\d+/.test(out), out.slice(0, 80));

  // ---------- 2. Alur lengkap sampai nomor antrean terbit ----------
  section('Alur pengajuan warga');
  out = await say(JID1, '3');
  ok('pilih kecamatan → daftar kategori', out.includes('Lokasi: Tegal Selatan') && out.includes('KTP-el'));
  out = await say(JID1, '1');
  ok('pilih kategori → daftar sub layanan', out.includes('Layanan: KTP-el') && out.includes('KTP-el Baru'));
  out = await say(JID1, '1');
  ok('pilih sub layanan → dokumen wajib + minta NIK', out.includes('Dokumen wajib') && out.includes('Masukkan NIK'));
  out = await say(JID1, '123');
  ok('NIK kurang dari 16 digit ditolak', out.includes('NIK harus 16 digit'));
  out = await say(JID1, '3376010101800001');
  ok('NIK valid → minta nama lengkap', out.includes('NAMA LENGKAP'));
  out = await say(JID1, 'A');
  ok('nama terlalu pendek ditolak', out.includes('Nama harus 3-60 karakter'));
  out = await say(JID1, 'Ahmad Fauzi');
  ok('nama valid → ringkasan konfirmasi', out.includes('Tegal Selatan') && out.includes('Ahmad Fauzi') && out.includes('3376010101800001'));
  out = await say(JID1, 'YA');
  const nomor1 = (out.match(/TS-\d+/) || [])[0];
  ok('YA menerbitkan nomor antrean', Boolean(nomor1), out.slice(0, 120));
  ok('balasan menyebut status DIAJUKAN & daftar dokumen', out.includes('Status: DIAJUKAN') && /dokumen wajib/i.test(out));
  ok('nama warga dikirim ke backend (bukan "Warga")', !out.includes('Tanpa Nama'));

  // ---------- 3. Perintah status & informasi ----------
  section('Perintah STATUS / ANTREAN / INFO');
  out = await say(JID1, 'ANTREAN');
  ok('ANTREAN menampilkan tiket milik nomor ini', out.includes(nomor1), out.slice(0, 120));
  out = await say(JID1, `STATUS ${nomor1}`);
  ok('STATUS menampilkan status tiket', out.includes('DIAJUKAN'), out.slice(0, 120));
  out = await say(JID1, 'INFO');
  ok('INFO memuat alamat Disdukcapil & aplikasi resmi', out.includes('Disdukcapil') && out.includes('Jakwir'));

  // ---------- 4. Batas kategori per lokasi (revisi IT Disdukcapil, 26-10-2026) ----------
  section('Kategori per lokasi pelayanan');
  const JID4 = `${WA4}@s.whatsapp.net`;
  await say(JID4, 'HALO');
  out = await say(JID4, '3'); // TPDK Tegal Selatan
  ok('TPDK kecamatan hanya menampilkan 5 kategori', out.includes('KTP-el') && !out.includes('Akta Perkawinan'), out.slice(0, 160));
  out = await say(JID4, '7');
  ok('kategori di luar 5 ditolak di kecamatan', /Pilih nomor 1-5\b/.test(out), out.slice(0, 120));
  await say(JID4, 'MENU');
  out = await say(JID4, '1'); // MPP
  ok('MPP menampilkan seluruh kategori', out.includes('Akta Perkawinan') && out.includes('HPL'), out.slice(0, 160));

  // ---------- 5. SELESAI setelah dokumen lengkap (unggah lewat API) ----------
  section('Finalisasi dokumen (SELESAI)');
  const uploads1 = await uploadAll(1, pengajuanIdByNomor(nomor1), WA1);
  ok('unggahan dokumen diterima backend', uploads1.every((r) => r.status === 200 || r.status === 201), JSON.stringify(uploads1.map((r) => r.status)));
  out = await say(JID1, 'SELESAI');
  ok('SELESAI setelah dokumen lengkap → menunggu verifikasi', /MENUNGGU[ _]VERIFIKASI|berhasil dikirim/i.test(out), out.slice(0, 200));

  // ---------- 6. Batalkan pengajuan ----------
  section('Pembatalan oleh warga');
  const JID2 = `${WA2}@s.whatsapp.net`;
  await say(JID2, 'HALO');
  await say(JID2, '2');
  await say(JID2, '1');
  await say(JID2, '1');
  await say(JID2, '3376010101800002');
  await say(JID2, 'Siti Aminah');
  out = await say(JID2, 'YA');
  const nomor2 = (out.match(/TT-\d+/) || [])[0];
  ok('warga kedua dapat nomor antrean Tegal Timur', Boolean(nomor2), out.slice(0, 120));
  out = await say(JID2, `BATAL ${nomor2}`);
  ok('BATAL menutup pengajuan', /dibatalkan|CANCELED|dibatal/i.test(out), out.slice(0, 160));

  // ---------- 7. Ditolak petugas → warga unggah ulang (ULANG) ----------
  section('Penolakan berkas & unggah ulang');
  const JID3 = `${WA3}@s.whatsapp.net`;
  await say(JID3, 'HALO');
  await say(JID3, '3');
  await say(JID3, '1');
  await say(JID3, '1');
  await say(JID3, '3376010101800003');
  await say(JID3, 'Budi Santoso');
  out = await say(JID3, 'YA');
  const nomor3 = (out.match(/TS-\d+/) || [])[0];
  await uploadAll(1, pengajuanIdByNomor(nomor3), WA3);
  await say(JID3, 'SELESAI');
  const tolak = await api('PATCH', `/pengajuan/${pengajuanIdByNomor(nomor3)}/verifikasi`, {
    token: tokenTs,
    body: { valid: false, catatan: 'Foto KTP-el terpotong, mohon difoto ulang seluruh permukaan.' },
  });
  ok('petugas bisa menolak berkas lewat dashboard/API', tolak.status === 200, `status=${tolak.status}`);
  out = await say(JID3, `STATUS ${nomor3}`);
  ok('status warga menjadi Ditolak setelah petugas menolak', /INVALID|Ditolak/i.test(out), out.slice(0, 160));
  ok('alasan penolakan tersimpan dan terbaca warga', /terpotong/i.test(out), out.slice(0, 200));
  out = await say(JID3, `ULANG ${nomor3}`);
  ok('ULANG membuka jalur unggah ulang', /dibuka ulang|mengirim ulang|SELESAI/i.test(out), out.slice(0, 200));
  ok('ULANG mempertahankan dokumen yang sudah diterima', /sudah diterima/i.test(out), out.slice(0, 200));
  out = await say(JID3, `STATUS ${nomor3}`);
  ok('setelah ULANG tiket kembali DIAJUKAN dengan catatan penolakan', /DIAJUKAN/.test(out) && /Catatan:/i.test(out), out.slice(0, 200));

  // ---------- 8. Batas 2 pengajuan aktif ----------
  section('Guard maksimal 2 pengajuan aktif');
  const JID5 = `${WA5}@s.whatsapp.net`;
  const namaUji = ['Warga Uji Satu', 'Warga Uji Dua'];
  for (let i = 0; i < 2; i += 1) {
    await say(JID5, 'HALO');
    await say(JID5, '4');
    await say(JID5, '1');
    await say(JID5, '1');
    await say(JID5, `337601010180001${i}`);
    await say(JID5, namaUji[i]);
    await say(JID5, 'YA');
  }
  await say(JID5, 'HALO');
  await say(JID5, '4');
  await say(JID5, '1');
  await say(JID5, '1');
  await say(JID5, '3376010101800019');
  await say(JID5, 'Warga Uji Tiga');
  out = await say(JID5, 'YA');
  ok('pengajuan ketiga diblokir selama 2 masih aktif', /2 pengajuan aktif/i.test(out), out.slice(0, 160));

  // ---------- 9. Pesan grup diabaikan ----------
  section('Keamanan alur pesan');
  sock.sent.length = 0;
  await handleMessage(sock, makeMsg('629900000009@g.us', 'HALO'));
  ok('pesan grup tidak diproses (sesi per nomor tidak tercampur)', sock.sent.length === 0, `terkirim=${sock.sent.length}`);

  // ---------- 10. Identitas LID → nomor HP asli ----------
  section('Identitas LID (privasi WhatsApp) → nomor HP asli');
  {
    const LID = `1979${String(Date.now()).slice(-11)}`;
    // Nomor HP "asli" untuk uji LID juga memakai awalan 6299 yang sengaja palsu.
    const PN = `6299${String(Date.now()).slice(-7)}`;
    const LID_JID = `${LID}@lid`;
    const sendLid = (text) => {
      sock.sent.length = 0;
      return handleMessage(sock, {
        key: { remoteJid: LID_JID, fromMe: false, id: `lid-${Math.random()}`, senderPn: `${PN}@s.whatsapp.net` },
        message: { conversation: text },
      });
    };
    await sendLid('HALO');
    await sendLid('3');
    await sendLid('1');
    await sendLid('1');
    await sendLid('3376010101800001');
    await sendLid('Ahmad LID');
    await sendLid('YA');
    const nomorLid = (sock.sent.join('\n').match(/TS-\d+/) || [])[0];
    ok('tiket dari identitas LID terbit', Boolean(nomorLid), sock.sent.join('\n').slice(0, 120));
    const noWaTersimpan = pengajuanNoWa(nomorLid);
    ok('no_wa tersimpan sebagai nomor HP asli, bukan LID', noWaTersimpan === PN, `got=${noWaTersimpan} want=${PN}`);
  }

  // ---------- Hasil ----------
  console.log('\n============================================================');
  console.log(`HASIL: ${pass} lulus, ${failures.length} gagal`);
  if (failures.length) {
    console.log('Gagal:');
    for (const f of failures) console.log(`  - ${f}`);
    process.exitCode = 1;
  } else {
    console.log('Semua pemeriksaan lulus.');
  }
}

try {
  await main();
} finally {
  bersihkanUploadUji();
}
