// Uji ALUR NYATA WA Bot: meniru warga Kota Tegal memakai handleMessage dengan socket tiruan,
// tetapi berbicara ke BACKEND SUNGGUHAN (bukan mock API). Fokus:
//   1. Alur warga lengkap dari HALO sampai SELESAI (multi dokumen, multi kecamatan)
//   2. Isolasi kecamatan: tiket hanya tampil di dashboard kecamatan pemiliknya
//   3. Informasi instansi benar-benar ada (alamat, jam, formulir, persyaratan)
//   4. Bot tidak pernah "sukses palsu": kalau backend menolak, warga diberi tahu
//
// Jalankan (backend harus hidup): node tests/e2e-flow.mjs
// Port & BOT_API_KEY dibaca otomatis dari backend/.env.

import { readFileSync, existsSync, unlinkSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertMutationAllowed } from './lib/guard.mjs';

const HERE = fileURLToPath(new URL('.', import.meta.url));

function projectDir() {
  for (const rel of ['..', '../work']) {
    const base = resolve(HERE, rel);
    if (existsSync(join(base, 'backend', 'src')) && existsSync(join(base, 'wa-bot', 'src'))) return base;
  }
  throw new Error('backend/wa-bot tidak ditemukan dari ' + HERE);
}
const PROJECT = projectDir();

// PENGAMAN: suite ini MENULIS lewat API backend (buat tiket, unggah, verifikasi → selesai).
// Jalankan hanya pada database uji atau paksa dengan E2E_ALLOW_MUTATION=1; backend harus
// memakai DB_PATH yang sama.
await assertMutationAllowed('e2e-flow');

function readEnv(key) {
  try {
    const txt = readFileSync(join(PROJECT, 'backend', '.env'), 'utf8');
    const line = txt.split('\n').find((l) => l.trim().startsWith(`${key}=`));
    if (line) return line.slice(line.indexOf('=') + 1).trim().replace(/^["']|["']$/g, '');
  } catch {
    /* diabaikan */
  }
  return undefined;
}

const PORT = process.env.PORT || readEnv('BACKEND_PORT') || 3001;
const API = process.env.E2E_BASE || `http://127.0.0.1:${PORT}/api`;
const BOT_KEY =
  process.env.E2E_BOT_KEY ||
  (() => {
    try {
      const txt = readFileSync(join(PROJECT, 'wa-bot', '.env'), 'utf8');
      const line = txt.split('\n').find((l) => l.trim().startsWith('BOT_API_KEY='));
      if (line) return line.slice(line.indexOf('=') + 1).trim().replace(/^["']|["']$/g, '');
    } catch {
      /* diabaikan */
    }
    return undefined;
  })();
if (!BOT_KEY) {
  console.error('BOT_API_KEY tidak ditemukan di wa-bot/.env — buat berkas .env dulu (docs/CARA_PAKAI.md §1).');
  process.exit(2);
}

process.env.BACKEND_API_URL = API;
process.env.BOT_API_KEY = BOT_KEY;
process.env.BOT_CONVERSATION_DIR = '/tmp/e2e-flow-conversations';
rmSync(process.env.BOT_CONVERSATION_DIR, { recursive: true, force: true });

const { handleMessage } = await import(
  (() => {
    for (const rel of ['../wa-bot/src/handlers/message.js', '../work/wa-bot/src/handlers/message.js']) {
      const p = new URL(rel, import.meta.url);
      if (existsSync(p)) return p.href;
    }
    throw new Error('modul bot tidak ditemukan');
  })()
);

let pass = 0;
const failures = [];
function ok(name, cond, extra = '') {
  if (cond) {
    pass += 1;
    console.log(`  OK   ${name}`);
  } else {
    failures.push(`${name} ${extra}`.trim());
    console.log(`  FAIL ${name} ${extra}`.trim());
  }
}
function section(t) {
  console.log(`\n=== ${t} ===`);
}

// --- socket tiruan: merekam semua pesan keluar, mendukung teks & dokumen ----------
function makeSock(number) {
  const sent = [];
  const jid = `${number}@s.whatsapp.net`;
  return {
    sent,
    jid,
    async sendMessage(j, content) {
      sent.push(content);
      return { key: { id: `m${sent.length}` } };
    },
    last() {
      const c = sent[sent.length - 1];
      return c?.text || '';
    },
    all() {
      return sent.map((c) => c.text || '').join('\n');
    },
  };
}

const RUN = (process.env.E2E_RUN_ID || String(Date.now() % 1000000)).padStart(6, '0');
// Semua nomor WA fixture memakai awalan 6299 yang sengaja PALSU (bukan nomor seluler yang
// dipakai) supaya bila ada bot WA hidup yang ikut mempolling, tidak ada pesan nyasar ke nomor
// warga sungguhan — bentuknya tetap lolos validasi ^62\d{8,14}$.
let nomorWA = 628000000; // akan diisi per warga

async function kirim(sock, text) {
  await handleMessage(sock, {
    key: { remoteJid: sock.jid, fromMe: false, id: `in-${Date.now()}-${Math.random()}` },
    message: { conversation: text },
    pushName: 'Warga Uji',
  });
}

// Unggah satu dokumen memakai endpoint bot asli (seperti bot mengirim file WA).
// Endpoint mewajibkan label `jenis_dokumen` (harus salah satu persyaratan tiket) dan `no_wa`
// (harus sama dengan pemohon) — persis seperti yang dikirim wa-bot/src/services/api.js.
// Berkas upload suite ini dihapus saat proses selesai (apa pun hasilnya) — hanya berkas yang
// diunggah suite ini yang dicatat/dihapus, supaya backend/uploads tidak menumpuk sisa tes.
const berkasUji = [];
const UPLOAD_DIR = (() => {
  const dir = process.env.UPLOAD_DIR || readEnv('UPLOAD_DIR') || './uploads';
  return isAbsolute(dir) ? dir : join(PROJECT, 'backend', dir);
})();
process.on('exit', () => {
  for (const nama of berkasUji) {
    try {
      unlinkSync(join(UPLOAD_DIR, nama));
    } catch {
      /* sudah hilang (ENOENT) — abaikan */
    }
  }
});

// Unggah satu dokumen memakai endpoint bot asli (seperti bot mengirim file WA).
// Endpoint mewajibkan label `jenis_dokumen` (harus salah satu persyaratan tiket) dan `no_wa`
// (harus sama dengan pemohon) — persis seperti yang dikirim wa-bot/src/services/api.js.
async function unggahDokumen(pengajuanId, namaFile, isi, jenisDokumen, noWa) {
  const form = new FormData();
  // Backend memverifikasi magic byte (JPEG = FF D8 FF) — konten teks polos ditolak 400.
  const badan = new Uint8Array([0xff, 0xd8, 0xff, ...new TextEncoder().encode(String(isi))]);
  form.append('file', new Blob([badan], { type: 'image/jpeg' }), namaFile);
  form.append('jenis_dokumen', jenisDokumen);
  form.append('no_wa', noWa);
  const res = await fetch(`${API}/bot/pengajuan/${pengajuanId}/dokumen`, {
    method: 'POST',
    headers: { 'x-api-key': BOT_KEY },
    body: form,
  });
  const body = await res.json().catch(() => ({}));
  if (body?.filename) berkasUji.push(body.filename);
  return { status: res.status, body };
}

// Helper API dashboard untuk memeriksa isolasi kecamatan.
// Cache token dipakai bersama suite e2e-api/e2e-bot: rate limit login backend hanya 10
// percobaan / 15 menit / IP, jadi token yang masih berlaku dipakai ulang. Lokasinya bisa
// di-override lewat E2E_TOKEN_CACHE — sama seperti tests/e2e-api.mjs.
const TOKEN_CACHE = process.env.E2E_TOKEN_CACHE || join(tmpdir(), 'dukcapil-e2e-tokens.json');
let tokenCache = {};
async function login(username) {
  const cacheFile = TOKEN_CACHE;
  if (!tokenCache[username]) {
    try {
      tokenCache = JSON.parse(readFileSync(cacheFile, 'utf8'));
    } catch {
      tokenCache = {};
    }
  }
  if (tokenCache[username]) {
    const probe = await fetch(`${API}/pengajuan?limit=1`, {
      headers: { Authorization: `Bearer ${tokenCache[username]}` },
    });
    if (probe.status !== 401) return tokenCache[username];
  }
  const res = await fetch(`${API}/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password: 'dukcapil123' }),
  });
  const body = await res.json().catch(() => ({}));
  if (!body.token) return undefined;
  tokenCache[username] = body.token;
  try {
    writeFileSync(cacheFile, JSON.stringify(tokenCache));
  } catch {
    /* cache hanya optimasi */
  }
  return body.token;
}

async function daftarTiket(username) {
  const t = await login(username);
  if (!t) return undefined;
  const r = await fetch(`${API}/pengajuan?limit=300`, { headers: { Authorization: `Bearer ${t}` } });
  if (!r.ok) return { error: r.status };
  return r.json();
}

// =====================================================================================
section('Persiapan');
const layanan = await (await fetch(`${API}/layanan`)).json();
const kategori = layanan.kategori || [];
const sub = layanan.sub || [];
ok('endpoint /layanan memberi 17 kategori', kategori.length === 17, `kategori=${kategori.length}`);
ok('endpoint /layanan memberi 32 sub layanan', sub.length === 32, `sub=${sub.length}`);
const infoKec = await (await fetch(`${API}/kecamatan`)).json();
const kecamatan = infoKec.data || infoKec || [];
ok('5 lokasi pelayanan tersedia di API', kecamatan.length === 5, `kecamatan=${kecamatan.length}`);
ok(
  'sub layanan punya pemisahan lokasi (kecamatan vs kantor pusat)',
  sub.some((s) => s.lokasi === 'kecamatan') && sub.some((s) => s.lokasi !== 'kecamatan'),
  ''
);

// Teks yang dilihat warga harus memuat informasi instansi yang benar.
section('Informasi instansi di bot (INFO & SYARAT)');
{
  const sock = makeSock(`6299${RUN.slice(-6)}1`);
  nomorWA = `6299${RUN.slice(-6)}1`;
  await kirim(sock, 'INFO');
  const info = sock.all();
  ok('INFO memuat alamat kantor Disdukcapil', /Lele/i.test(info), info.slice(0, 120));
  ok('INFO memuat MPP Alaya Sewagati', /Alaya Sewagati/i.test(info), '');
  ok('INFO memuat jam layanan', /\d{2}[.:]\d{2}/.test(info), '');
  ok('INFO menyebut layanan gratis (tidak dipungut biaya)', /gratis|tidak dipungut biaya/i.test(info), '');

  await kirim(sock, 'SYARAT');
  await kirim(sock, '1');
  await kirim(sock, '1');
  const syarat = sock.all();
  ok('SYARAT menampilkan dokumen persyaratan', /(Kartu Keluarga|KTP)/i.test(syarat), '');
  ok('SYARAT menampilkan nomor formulir', /F-\d\.\d{2}/.test(syarat), '');
  ok('SYARAT tindak lanjut bisa lanjut mengajukan', /AJUKAN|LANJUT|HALO|MENU/i.test(syarat), '');
}

// =====================================================================================
section('Alur warga lengkap: Tegal Selatan (multi dokumen)');
const TS = kecamatan.find((k) => /selatan/i.test(k.nama));
ok('kecamatan Tegal Selatan ada di data', Boolean(TS), '');
{
  const sock = makeSock(`6299${RUN.slice(-6)}2`);
  nomorWA = `6299${RUN.slice(-6)}2`;
  await kirim(sock, 'HALO');
  ok('HALO menampilkan daftar 5 lokasi pelayanan', /MPP/.test(sock.all()) && /Margadana/.test(sock.all()));

  // pilih kecamatan Tegal Selatan berdasarkan urutannya di daftar
  const idxTS = kecamatan.findIndex((k) => /selatan/i.test(k.nama)) + 1;
  await kirim(sock, String(idxTS));
  ok('setelah pilih Tegal Selatan → muncul kategori layanan', /KTP-el/.test(sock.last()));

  // pilih kategori pertama, lalu sub layanan yang punya >= 2 dokumen (untuk uji multi-upload)
  const kat = kategori[0];
  await kirim(sock, '1');
  ok('pilih kategori → daftar sub layanan', Boolean(sock.last().length));

  // cari sub layanan dengan persyaratan terbanyak dalam kategori pertama
  const subKat1 = sub.filter((s) => s.kategori_id === kat.id);
  let target = subKat1[0];
  let targetIdx = 1;
  for (let i = 0; i < subKat1.length; i += 1) {
    let syarat = [];
    try {
      syarat = JSON.parse(subKat1[i].persyaratan_json || '[]');
    } catch {
      syarat = [];
    }
    let best = [];
    try {
      best = JSON.parse(target.persyaratan_json || '[]');
    } catch {
      best = [];
    }
    if (syarat.length > best.length) {
      target = subKat1[i];
      targetIdx = i + 1;
    }
  }
  const dokumenWajib = JSON.parse(target.persyaratan_json || '[]');
  await kirim(sock, String(targetIdx));
  ok(`pilih sub layanan (${target.nama}) → minta NIK`, /NIK/i.test(sock.last()));
  ok('jumlah dokumen wajib > 0 (data persyaratan terbaca)', dokumenWajib.length > 0, `${dokumenWajib.length}`);

  await kirim(sock, '3376030101900001');
  ok('NIK 16 digit diterima → minta nama', /nama/i.test(sock.last()));

  await kirim(sock, 'Warga Tegal Selatan');
  ok('nama diterima → ringkasan konfirmasi', /YA/i.test(sock.last()) && /Tegal Selatan/.test(sock.last()));

  await kirim(sock, 'YA');
  const penerbitan = sock.last();
  ok('pengajuan terbit dengan nomor Tegal Selatan (TS-)', /TS-\d+/.test(penerbitan), penerbitan.slice(0, 100));
  const nomor = (penerbitan.match(/TS-\d+/) || [])[0];

  // unggah SEMUA dokumen wajib satu per satu lewat jalur bot (endpoint asli)
  const tiket = await (async () => {
    const t = await login('superadmin');
    const r = await fetch(`${API}/pengajuan?limit=300&search=${encodeURIComponent(nomor)}`, {
      headers: { Authorization: `Bearer ${t}` },
    });
    const j = await r.json();
    return (j.data || []).find((x) => x.nomor_antrean === nomor);
  })();
  ok('tiket hasil bot ada di database', Boolean(tiket), nomor);
  if (tiket) {
    for (let i = 0; i < dokumenWajib.length; i += 1) {
      const res = await unggahDokumen(tiket.id, `dok-${i + 1}.jpg`, `isi-dokumen-${i + 1}`, dokumenWajib[i], nomorWA);
      ok(`unggah dokumen ${i + 1}/${dokumenWajib.length} (${dokumenWajib[i]}) diterima`, res.status === 200 || res.status === 201, `status=${res.status}`);
    }
    await kirim(sock, 'SELESAI');
    ok('SELESAI setelah semua dokumen → menunggu verifikasi', /VERIFIKASI|MENUNGGU/i.test(sock.last()), sock.last().slice(0, 90));

    const cek = await (async () => {
      const t = await login('superadmin');
      const r = await fetch(`${API}/pengajuan/${tiket.id}`, { headers: { Authorization: `Bearer ${t}` } });
      return r.json();
    })();
    ok('status tiket di backend = MENUNGGU_VERIFIKASI', cek.status === 'MENUNGGU_VERIFIKASI', `status=${cek.status}`);
    ok('semua dokumen tersimpan di backend', (cek.dokumen || []).length >= dokumenWajib.length, `tersimpan=${(cek.dokumen || []).length}`);

    // =============================================================================
    section('Isolasi kecamatan (inti: hanya muncul di kecamatan pemilik)');
    const ts = await daftarTiket('petugas_ts');
    const tb = await daftarTiket('petugas_mpp');
    ok('petugas Tegal Selatan melihat tiket TS baru', Boolean(ts?.data?.some((x) => x.nomor_antrean === nomor)), nomor);
    ok('petugas MPP TIDAK melihat tiket TS', Boolean(tb?.data && !tb.data.some((x) => x.nomor_antrean === nomor)), '');
    ok('daftar petugas_ts HANYA berisi Tegal Selatan', Boolean(ts?.data?.every((x) => x.kecamatan_nama === TS.nama)), '');
    ok('daftar petugas_mpp HANYA berisi MPP', Boolean(tb?.data?.every((x) => x.kecamatan_nama === 'MPP (Mal Pelayanan Publik)')), '');

    const tsKode = await login('petugas_ts');
    const cekLintas = await fetch(`${API}/pengajuan/${tiket.id}`, {
      headers: { Authorization: `Bearer ${await login('petugas_mpp')}` },
    });
    ok('petugas MPP buka detail tiket TS → 403', cekLintas.status === 403, `status=${cekLintas.status}`);
    const cekSendiri = await fetch(`${API}/pengajuan/${tiket.id}`, { headers: { Authorization: `Bearer ${tsKode}` } });
    ok('petugas Tegal Selatan buka detail tiketnya → 200', cekSendiri.status === 200, `status=${cekSendiri.status}`);

    // =============================================================================
    section('Verifikasi → DIPROSES → SELESAI + notifikasi ke warga');
    const v = await fetch(`${API}/pengajuan/${tiket.id}/verifikasi`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tsKode}` },
      body: JSON.stringify({ valid: true }),
    });
    ok('petugas TS memverifikasi VALID', v.status === 200, `status=${v.status}`);
    const p = await fetch(`${API}/pengajuan/${tiket.id}/proses`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tsKode}` },
      body: JSON.stringify({}),
    });
    ok('petugas TS memproses tiket', p.status === 200, `status=${p.status}`);
    const s = await fetch(`${API}/pengajuan/${tiket.id}/selesai`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tsKode}` },
      body: JSON.stringify({}),
    });
    ok('petugas TS menyelesaikan tiket', s.status === 200, `status=${s.status}`);

    // notifikasi untuk warga masuk antrean bot → ambil lewat API dan pastikan isinya benar
    const notif = await (
      await fetch(`${API}/bot/notifications`, { headers: { 'x-api-key': BOT_KEY } })
    ).json();
    const daftar = notif.data || notif.notifications || notif || [];
    const punya = Array.isArray(daftar) ? daftar.filter((n) => String(n.no_wa) === nomorWA || String(n.pengajuan_id) === String(tiket.id)) : [];
    ok('notifikasi WA untuk tiket ini antre terkirim', punya.length > 0, `jumlah=${punya.length}`);
    const teks = punya.map((n) => n.pesan || n.message || '').join(' | ');
    ok('notifikasi menyebut nomor tiket', teks.includes(nomor), teks.slice(0, 90));
    ok('notifikasi akhir memuat "SELESAI" & lokasi pengambilan', /SELESAI/i.test(teks) && /Tegal Selatan/i.test(teks), teks.slice(0, 120));

    // warga cek status lewat bot
    await kirim(sock, `STATUS ${nomor}`);
    ok('STATUS warga menampilkan SELESAI', /SELESAI/i.test(sock.last()), sock.last().slice(0, 90));
  }
}

// =====================================================================================
section('Alur penolakan → ULANG → verifikasi lagi (Tegal Timur)');
{
  const TT = kecamatan.find((k) => /timur/i.test(k.nama));
  const sock = makeSock(`6299${RUN.slice(-6)}3`);
  nomorWA = `6299${RUN.slice(-6)}3`;
  await kirim(sock, 'HALO');
  await kirim(sock, String(kecamatan.findIndex((k) => /timur/i.test(k.nama)) + 1));
  await kirim(sock, '1');
  const subKat1 = sub.filter((s) => s.kategori_id === kategori[0].id);
  await kirim(sock, '1');
  await kirim(sock, '3376020102900002');
  await kirim(sock, 'Warga Tegal Timur');
  await kirim(sock, 'YA');
  const nomor = (sock.last().match(/TT-\d+/) || [])[0];
  ok('warga kedua terbit nomor Tegal Timur (TT-)', Boolean(nomor), sock.last().slice(0, 80));

  const tiket = await (async () => {
    const t = await login('superadmin');
    const r = await fetch(`${API}/pengajuan?limit=300&search=${encodeURIComponent(nomor)}`, {
      headers: { Authorization: `Bearer ${t}` },
    });
    const j = await r.json();
    return (j.data || []).find((x) => x.nomor_antrean === nomor);
  })();
  const dokumenTT = JSON.parse(subKat1[0].persyaratan_json || '[]');
  for (let i = 0; i < dokumenTT.length; i += 1) {
    await unggahDokumen(tiket.id, `tt-${i + 1}.jpg`, `tt-${i + 1}`, dokumenTT[i], nomorWA);
  }
  await kirim(sock, 'SELESAI');

  const tt = await login('petugas_tt');
  const tolak = await fetch(`${API}/pengajuan/${tiket.id}/verifikasi`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${tt}` },
    body: JSON.stringify({ valid: false, catatan: 'Foto KK buram, mohon kirim ulang yang jelas' }),
  });
  ok('petugas TT menolak berkas', tolak.status === 200, `status=${tolak.status}`);

  await kirim(sock, `STATUS ${nomor}`);
  ok('warga melihat status ditolak + alasan persis', /buram/i.test(sock.all()), '');
  ok('warga diberi arahan ULANG', /ULANG/i.test(sock.all()), '');

  await kirim(sock, `ULANG ${nomor}`);
  ok('ULANG membuka jalur unggah ulang', /(unggah|kirim|upload|dokumen)/i.test(sock.last()), sock.last().slice(0, 90));

  const sebelum = await (async () => {
    const t = await login('superadmin');
    return (await (await fetch(`${API}/pengajuan/${tiket.id}`, { headers: { Authorization: `Bearer ${t}` } })).json());
  })();
  ok('dokumen lama tetap tersimpan setelah ULANG (jejak audit)', (sebelum.dokumen || []).length > 0, `dokumen=${(sebelum.dokumen || []).length}`);
  void TT;
}

// =====================================================================================
section('Lokasi pengambilan: layanan kecamatan vs layanan kantor pusat');
{
  // Layanan yang hanya dilayani di Kantor Disdukcapil (lokasi='kantor_pusat') tidak boleh
  // diarahkan ke kantor kecamatan — warga akan datang ke tempat yang salah.
  const lay = await (await fetch(`${API}/layanan`)).json();
  const pusat = lay.sub.filter((s) => s.lokasi === 'kantor_pusat');
  const kecLayanan = lay.sub.filter((s) => s.lokasi === 'kecamatan');
  ok('ada layanan khusus kantor pusat (Disdukcapil)', pusat.length > 0, `n=${pusat.length}`);
  ok('ada layanan yang dilayani di kecamatan', kecLayanan.length > 0, `n=${kecLayanan.length}`);

  const subPusat = pusat[0];
  const subKec = kecLayanan[0];
  const kecTS = kecamatan.find((k) => k.nama === 'Tegal Selatan');
  const nomorWAUji = `6299${String(Date.now()).slice(-7)}`;

  // Respons POST /bot/pengajuan = { id, nomor_antrean } (tanpa sub_layanan_id), jadi sub
  // yang dipakai disimpan berdampingan supaya bisa dipakai untuk mengambil persyaratan.
  const buatTiket = async (sub, kecamatanId = kecTS.id) => {
    const res = await fetch(`${API}/bot/pengajuan`, {
      method: 'POST',
      headers: { 'x-api-key': BOT_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        no_wa: nomorWAUji,
        nik_input: '3376010101800001',
        kategori_id: sub.kategori_id,
        sub_layanan_id: sub.id,
        kecamatan_id: kecamatanId,
      }),
    });
    const j = await res.json();
    return { ...(j.data || j), sub };
  };

  // Revisi IT Disdukcapil 26-10-2026: layanan bertanda kantor_pusat TIDAK boleh dibuat di TPDK
  // kecamatan (kategorinya bahkan tidak ditampilkan), tetapi tetap dilayani di MPP dan Kantor
  // Disdukcapil. Dua perilaku itu diuji di sini.
  const tolakPusat = await buatTiket(subPusat);
  ok(
    'kategori kantor pusat ditolak di TPDK kecamatan',
    Boolean(tolakPusat?.error) && /tidak dilayani/i.test(tolakPusat.error),
    JSON.stringify(tolakPusat).slice(0, 120)
  );

  const tiketPusat = await buatTiket(subPusat, 1); // MPP melayani semua kategori
  const tiketKec = await buatTiket(subKec);
  ok('tiket layanan kantor pusat terbuat di MPP', Boolean(tiketPusat?.nomor_antrean), JSON.stringify(tiketPusat).slice(0, 90));
  ok('tiket layanan kecamatan terbuat', Boolean(tiketKec?.nomor_antrean), JSON.stringify(tiketKec).slice(0, 90));

  const tokenPetugasTs = await login('petugas_ts');
  const tokenPetugasMpp = await login('petugas_mpp');
  const authPetugas = { Authorization: `Bearer ${tokenPetugasTs}`, 'Content-Type': 'application/json' };
  const authPetugasMpp = { Authorization: `Bearer ${tokenPetugasMpp}`, 'Content-Type': 'application/json' };

  // Penyelesaian penuh: unggah semua dokumen wajib → finalisasi → verifikasi → proses → selesai.
  // Backend menolak verifikasi sebelum berkas lengkap, jadi jalur ini sekaligus membuktikan
  // penjagaan kelengkapan dokumen bekerja.
  const jalurPetugas = async (tiket, auth) => {
    // /layanan mengirim persyaratan sebagai string JSON di kolom `persyaratan_json`.
    const sub = lay.sub.find((s) => s.id === tiket.sub.id) || tiket.sub;
    const wajib = sub?.persyaratan_json;
    const daftarWajib = Array.isArray(wajib) ? wajib : JSON.parse(wajib || '[]');
    ok('persyaratan tiket lokasi terbaca', daftarWajib.length > 0, `n=${daftarWajib.length}`);
    for (let i = 0; i < daftarWajib.length; i += 1) {
      await unggahDokumen(tiket.id, `lok-${i + 1}.jpg`, `lok-${i + 1}`, daftarWajib[i], nomorWAUji);
    }
    const finalisasi = await fetch(`${API}/bot/pengajuan/${tiket.id}/selesai-upload`, {
      method: 'POST',
      headers: { 'x-api-key': BOT_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ no_wa: nomorWAUji }),
    });
    const tahap = [];
    tahap.push(['finalisasi', finalisasi.status]);
    for (const aksi of ['verifikasi', 'proses', 'selesai']) {
      const body = aksi === 'verifikasi' ? JSON.stringify({ valid: true }) : JSON.stringify({});
      const r = await fetch(`${API}/pengajuan/${tiket.id}/${aksi}`, { method: 'PATCH', headers: auth, body });
      tahap.push([aksi, r.status]);
    }
    return tahap;
  };
  const tahapPusat = tiketPusat?.id ? await jalurPetugas(tiketPusat, authPetugasMpp) : [];
  const tahapKec = tiketKec?.id ? await jalurPetugas(tiketKec, authPetugas) : [];
  ok('tiket layanan kantor pusat: finalisasi → verifikasi → proses → selesai semua 200',
    tahapPusat.every(([, s]) => s === 200), JSON.stringify(tahapPusat));
  ok('tiket layanan kecamatan: finalisasi → verifikasi → proses → selesai semua 200',
    tahapKec.every(([, s]) => s === 200), JSON.stringify(tahapKec));

  // Kantor Disdukcapil (DSC) bukan kecamatan: pesan pengambilan harus menyebut kantor dinas,
  // bukan "kantor kecamatan Kantor Disdukcapil".
  const tiketDsc = await buatTiket(subKec, 5);
  ok('tiket layanan di Kantor Disdukcapil terbuat', Boolean(tiketDsc?.nomor_antrean), JSON.stringify(tiketDsc).slice(0, 90));
  const tokenSuper = await login('superadmin');
  const authSuper = { Authorization: `Bearer ${tokenSuper}`, 'Content-Type': 'application/json' };
  const tahapDsc = tiketDsc?.id ? await jalurPetugas(tiketDsc, authSuper) : [];
  ok('tiket Kantor Disdukcapil: finalisasi → verifikasi → proses → selesai semua 200',
    tahapDsc.every(([, s]) => s === 200), JSON.stringify(tahapDsc));

  const notifRes = await fetch(`${API}/bot/notifications`, { headers: { 'x-api-key': BOT_KEY } });
  const notifJson = await notifRes.json();
  const semuaNotif = Array.isArray(notifJson) ? notifJson : notifJson.data || [];
  const pesanUntuk = (id) => semuaNotif.filter((n) => String(n.pengajuan_id) === String(id)).map((n) => n.pesan || n.message || '').join(' || ');
  const pesanPusat = pesanUntuk(tiketPusat?.id);
  const pesanKec = pesanUntuk(tiketKec?.id);

  ok(
    'notifikasi SELESAI layanan kantor pusat → arahkan ke Disdukcapil (bukan kecamatan)',
    /SELESAI/.test(pesanPusat) && /Disdukcapil/i.test(pesanPusat) && !/kantor kecamatan/i.test(pesanPusat),
    pesanPusat.slice(0, 150)
  );
  ok(
    'notifikasi SELESAI layanan kecamatan → arahkan ke kantor kecamatan',
    /SELESAI/.test(pesanKec) && /kantor kecamatan Tegal Selatan/i.test(pesanKec),
    pesanKec.slice(0, 150)
  );
  const pesanDsc = pesanUntuk(tiketDsc?.id);
  ok(
    'notifikasi SELESAI tiket Kantor Disdukcapil menyebut kantor dinas, bukan kecamatan',
    /SELESAI/.test(pesanDsc) && /Kantor Disdukcapil/i.test(pesanDsc) && !/kantor kecamatan/i.test(pesanDsc),
    pesanDsc.slice(0, 150)
  );
}

// =====================================================================================
section('Hasil');
console.log(`\n${'='.repeat(60)}`);
console.log(`HASIL ALUR NYATA: ${pass} lulus, ${failures.length} gagal`);
if (failures.length) {
  console.log('\nGagal:');
  for (const f of failures) console.log(`  - ${f}`);
  process.exitCode = 1;
} else {
  console.log('Semua alur warga & isolasi kecamatan lulus.');
}
