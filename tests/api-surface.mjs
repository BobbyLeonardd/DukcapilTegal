// Audit seluruh endpoint API: setiap route yang ada di kode diuji benar-benar hidup,
// plus kasus batas (input salah, akses lintas wilayah, tanpa kunci) supaya tidak ada
// endpoint yang "ada di kode tapi mati di runtime".
//
// Jalankan (backend harus hidup): node tests/api-surface.mjs
// Port & BOT_API_KEY dibaca otomatis dari backend/.env.

import { readFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { assertMutationAllowed } from './lib/guard.mjs';

const HERE = fileURLToPath(new URL('.', import.meta.url));
function projectDir() {
  for (const rel of ['..', '../work']) {
    const base = resolve(HERE, rel);
    if (existsSync(join(base, 'backend', 'src'))) return base;
  }
  throw new Error('backend tidak ditemukan dari ' + HERE);
}
const PROJECT = projectDir();

// PENGAMAN: suite ini MENULIS langsung ke database (baris petugas uji brute-force, lokasi
// jemput bola, pengajuan uji LID, sapuan /bot/maintenance/expire). Jalankan hanya pada
// database uji atau paksa dengan E2E_ALLOW_MUTATION=1 — SEBELUM modul database diimpor.
await assertMutationAllowed('api-surface');
function readEnv(file, key) {
  try {
    const txt = readFileSync(join(PROJECT, file), 'utf8');
    const line = txt.split('\n').find((l) => l.trim().startsWith(`${key}=`));
    if (line) return line.slice(line.indexOf('=') + 1).trim().replace(/^["']|["']$/g, '');
  } catch {
    /* diabaikan */
  }
  return undefined;
}
const PORT = process.env.PORT || readEnv('backend/.env', 'BACKEND_PORT') || 3001;
const API = process.env.E2E_BASE || `http://127.0.0.1:${PORT}/api`;
const ROOT = API.replace(/\/api\/?$/, '');
const KEY = process.env.E2E_BOT_KEY || readEnv('backend/.env', 'BOT_API_KEY') || readEnv('wa-bot/.env', 'BOT_API_KEY');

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

async function req(method, path, { token, key, body, raw } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (key) headers['x-api-key'] = key;
  if (body && !raw) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${API}${path}`, {
    method,
    headers,
    body: body ? (raw ? body : JSON.stringify(body)) : undefined,
  });
  let data;
  try {
    data = await res.json();
  } catch {
    data = undefined;
  }
  return { status: res.status, data };
}

// Cache token antar-jalankan dipakai bersama suite e2e-api/e2e-bot: rate limit login backend
// hanya 10 percobaan / 15 menit / IP, jadi token yang masih berlaku dipakai ulang. Lokasinya
// bisa di-override lewat E2E_TOKEN_CACHE — sama seperti tests/e2e-api.mjs.
const TOKEN_CACHE = process.env.E2E_TOKEN_CACHE || join(tmpdir(), 'dukcapil-e2e-tokens.json');
let tokenCache = {};
async function login(username) {
  const cacheFile = TOKEN_CACHE;
  if (Object.keys(tokenCache).length === 0) {
    try {
      tokenCache = JSON.parse(readFileSync(cacheFile, 'utf8'));
    } catch {
      tokenCache = {};
    }
  }
  if (tokenCache[username]) {
    const probe = await req('GET', '/pengajuan?limit=1', { token: tokenCache[username] });
    if (probe.status !== 401) return tokenCache[username];
  }
  const r = await req('POST', '/auth/login', { body: { username, password: 'dukcapil123' } });
  if (!r.data?.token) return undefined;
  tokenCache[username] = r.data.token;
  try {
    const { writeFileSync } = await import('node:fs');
    writeFileSync(cacheFile, JSON.stringify(tokenCache));
  } catch {
    /* cache hanya optimasi */
  }
  return r.data.token;
}

// ============================================================ PUBLIC
section('Endpoint publik');
{
  const kec = await req('GET', '/kecamatan');
  ok('GET /kecamatan hidup (5 lokasi pelayanan)', kec.status === 200 && (kec.data.data || kec.data).length === 5, `status=${kec.status}`);
  const kel = await req('GET', '/kelurahan');
  const kelList = kel.data?.data || kel.data || [];
  ok('GET /kelurahan hidup & 27 baris', kel.status === 200 && kelList.length === 27, `status=${kel.status} n=${kelList.length}`);
  ok('kelurahan tidak duplikat', new Set(kelList.map((k) => `${k.kecamatan_id}|${k.nama}`)).size === kelList.length);
  const lay = await req('GET', '/layanan');
  ok('GET /layanan hidup (17 kategori, 32 sub)', lay.status === 200 && lay.data.kategori.length === 17 && lay.data.sub.length === 32, `status=${lay.status}`);
  const layTpdk = await req('GET', '/layanan?kecamatan_id=2');
  ok(
    'layanan TPDK kecamatan hanya 5 kategori',
    layTpdk.status === 200 && layTpdk.data.kategori.length === 5 && layTpdk.data.kategori.every((k) => [1, 2, 3, 4, 12].includes(k.id)),
    `status=${layTpdk.status} n=${layTpdk.data?.kategori?.length}`
  );
  const layKantor = await req('GET', '/layanan?kecamatan_id=5');
  ok(
    'layanan Kantor Disdukcapil semua 17 kategori',
    layKantor.status === 200 && layKantor.data.kategori.length === 17,
    `status=${layKantor.status} n=${layKantor.data?.kategori?.length}`
  );
  const subId = lay.data.sub[0].id;
  const satuSub = await req('GET', `/layanan/sub/${subId}`);
  ok('GET /layanan/sub/:id hidup', satuSub.status === 200, `status=${satuSub.status}`);
  const subHilang = await req('GET', '/layanan/sub/999999');
  ok('GET /layanan/sub/:id yang tidak ada → 404', subHilang.status === 404, `status=${subHilang.status}`);
  const health = await req('GET', '/health');
  ok('GET /health hidup', health.status === 200 && health.data.status === 'ok', `status=${health.status}`);
}

// ============================================================ AUTH
section('Autentikasi & peran');
const superToken = await login('superadmin');
const tbToken = await login('petugas_mpp');
const tsToken = await login('petugas_ts');
ok('login superadmin & petugas berhasil', Boolean(superToken && tbToken && tsToken));
{
  const salah = await req('POST', '/auth/login', { body: { username: 'superadmin', password: 'salah-sekali' } });
  ok('login password salah → 401/429', [401, 429].includes(salah.status), `status=${salah.status}`);
  const kosong = await req('POST', '/auth/login', { body: {} });
  ok('login tanpa isi → 400', kosong.status === 400, `status=${kosong.status}`);
  for (const [nama, token] of [
    ['/pengajuan', undefined],
    ['/pengajuan/stats/summary', undefined],
  ]) {
    const r = await req('GET', nama, { token });
    ok(`GET ${nama} tanpa token → 401`, r.status === 401, `status=${r.status}`);
  }

  // Pengaman brute-force hanya boleh menghitung percobaan GAGAL. Petugas yang login berkali-kali
  // (ganti akun saat demo, muat ulang halaman) tidak boleh pernah terkunci.
  let sukses = 0;
  let terkunci = 0;
  for (let i = 0; i < 15; i += 1) {
    const r = await req('POST', '/auth/login', { body: { username: 'petugas_mpp', password: 'dukcapil123' } });
    if (r.status === 200 && r.data?.token) sukses += 1;
    if (r.status === 429) terkunci += 1;
  }
  ok('15 login benar berturut-turut tidak pernah kena 429', terkunci === 0 && sukses === 15, `sukses=${sukses} terkunci=${terkunci}`);

  // Sebaliknya, tebakan password yang salah harus tetap dibatasi. Dilakukan terhadap AKUN UJI
  // khusus suite ini — dibuat langsung lewat sqlite (pola yang sama dengan petugas_kosong di
  // tests/e2e-api.mjs) dan dihapus sesudahnya. 14 percobaan gagal pada petugas_mpp ASLI akan
  // mengunci akun itu sendiri (batas backend: 10 gagal / 15 menit / IP|akun) dan merusak
  // demo/pengguna berikutnya, jadi akun asli tidak boleh disentuh oleh pengujian brute-force.
  const { getDb } = await import(pathToFileURL(join(PROJECT, 'backend', 'src', 'db', 'index.js')).href);
  const { default: bcrypt } = await import(
    pathToFileURL(join(PROJECT, 'backend', 'node_modules', 'bcryptjs', 'index.js')).href
  );
  const db = getDb();
  const AKUN_UJI = 'petugas_uji_lock';
  // Baris sisa dari jalanan sebelumnya (kalau suite pernah terhenti) dibersihkan lebih dulu.
  db.prepare('DELETE FROM petugas WHERE username = ?').run(AKUN_UJI);
  db.prepare('INSERT INTO petugas (kecamatan_id, username, password_hash, nama, role) VALUES (NULL, ?, ?, ?, ?)')
    .run(AKUN_UJI, bcrypt.hashSync('dukcapil123', 10), 'Petugas Uji Brute Force', 'petugas');

  let gagal401 = 0;
  let gagal429 = 0;
  for (let i = 0; i < 14; i += 1) {
    const r = await req('POST', '/auth/login', { body: { username: AKUN_UJI, password: `salah-${i}` } });
    if (r.status === 401) gagal401 += 1;
    if (r.status === 429) gagal429 += 1;
  }
  ok('percobaan password salah tetap dibatasi (ada 429)', gagal429 > 0, `401=${gagal401} 429=${gagal429}`);
  // Aturan yang paling penting saat presentasi: password BENAR selalu bisa masuk, walau
  // sebelumnya salah ketik berkali-kali. Yang dibatasi hanya tebakan yang salah.
  const pulih = await req('POST', '/auth/login', { body: { username: AKUN_UJI, password: 'dukcapil123' } });
  ok('password benar tetap bisa login walau sudah banyak percobaan gagal', pulih.status === 200 && Boolean(pulih.data?.token), `status=${pulih.status}`);
  // Akun lain dari IP yang sama tidak boleh ikut terblokir.
  const akunLain = await req('POST', '/auth/login', { body: { username: 'petugas_ts', password: 'dukcapil123' } });
  ok('akun lain dari IP yang sama tidak ikut terblokir', akunLain.status === 200, `status=${akunLain.status}`);
  // Setelah login benar, hitungan gagal bersih → 10 salah ketik berikutnya kembali normal (401, bukan 429).
  const salahLagi = [];
  for (let i = 0; i < 3; i += 1) {
    const r = await req('POST', '/auth/login', { body: { username: AKUN_UJI, password: `salah-lagi-${i}` } });
    salahLagi.push(r.status);
  }
  ok('setelah login benar, hitungan gagal direset (401 lagi, bukan 429)', salahLagi.every((s) => s === 401), `status=${salahLagi.join(',')}`);
  // Login benar terakhir: menghapus hitungan gagal akun uji sebelum barisnya dihapus,
  // supaya tidak ada sisa hitungan terkunci yang menggantung di memori backend.
  await req('POST', '/auth/login', { body: { username: AKUN_UJI, password: 'dukcapil123' } });
  db.prepare('DELETE FROM petugas WHERE username = ?').run(AKUN_UJI);
}

// ============================================================ PENGAJUAN (dashboard)
section('Pengajuan (dashboard petugas)');
{
  const list = await req('GET', '/pengajuan?limit=5', { token: superToken });
  ok('GET /pengajuan hidup', list.status === 200 && Array.isArray(list.data.data), `status=${list.status}`);
  ok('respons memuat total & paginasi', typeof list.data.total === 'number' && 'page' in list.data, JSON.stringify(Object.keys(list.data)));
  const idTiket = list.data.data[0]?.id;
  if (!idTiket) {
    // Database uji masih kosong (belum ada tiket): subtes detail dilewati bersih, bukan
    // dijalankan dengan id=undefined sehingga gagal palsu.
    ok('GET /pengajuan/:id dilewati (belum ada tiket di database uji)', true, '');
  } else {
    const detail = await req('GET', `/pengajuan/${idTiket}`, { token: superToken });
    ok('GET /pengajuan/:id hidup (objek langsung + dokumen + riwayat)', detail.status === 200 && detail.data.id === idTiket, `status=${detail.status}`);
    ok('detail memuat daftar dokumen', Array.isArray(detail.data.dokumen), '');
    ok('detail memuat riwayat status', Array.isArray(detail.data.riwayat), '');
  }
  const hilang = await req('GET', '/pengajuan/99999999', { token: superToken });
  ok('GET /pengajuan/:id tidak ada → 404', hilang.status === 404, `status=${hilang.status}`);
  const idBukanAngka = await req('GET', '/pengajuan/abc', { token: superToken });
  ok('GET /pengajuan/:id bukan angka → 400/404 (tidak 500)', [400, 404].includes(idBukanAngka.status), `status=${idBukanAngka.status}`);

  // Field "valid" harus boolean: body kosong dulu diam-diam menandai INVALID (menolak berkas
  // warga), dan string "false" dianggap true. Keduanya sekarang ditolak sebagai 400.
  const verifKosong = await req('PATCH', '/pengajuan/1/verifikasi', { token: superToken, body: {} });
  ok('verifikasi tanpa "valid" boolean → 400 (bukan menolak tiket)', verifKosong.status === 400, `status=${verifKosong.status}`);
  const verifString = await req('PATCH', '/pengajuan/1/verifikasi', { token: superToken, body: { valid: 'false' } });
  ok('verifikasi "valid" berupa string → 400', verifString.status === 400, `status=${verifString.status}`);

  // paginasi & filter
  const lim = await req('GET', '/pengajuan?limit=99999', { token: superToken });
  ok('limit dibatasi (maks 1000)', lim.status === 200 && lim.data.data.length <= 1000, `n=${lim.data.data.length}`);
  const statusFilter = await req('GET', '/pengajuan?status=SELESAI&limit=100', { token: superToken });
  ok('filter status bekerja', statusFilter.status === 200 && statusFilter.data.data.every((x) => x.status === 'SELESAI'), '');
  const statKosong = await req('GET', '/pengajuan?status=STATUS_NGAWUR', { token: superToken });
  ok('filter status tidak dikenal tidak bikin error', statKosong.status === 200, `status=${statKosong.status}`);

  // pencarian: karakter khusus harus aman
  for (const q of ['TB-0', '100%', '_', "'; DROP TABLE pengajuan;--", '%']) {
    const r = await req('GET', `/pengajuan?search=${encodeURIComponent(q)}`, { token: superToken });
    ok(`pencarian "${q}" tidak error`, r.status === 200, `status=${r.status}`);
  }
  const masihAda = await req('GET', '/pengajuan?limit=1', { token: superToken });
  ok('tabel pengajuan masih ada setelah input aneh', masihAda.status === 200, '');

  // statistik
  const st = await req('GET', '/pengajuan/stats/summary', { token: superToken });
  const d = st.data;
  ok('stats: 7 hari, kategori, status hari ini tersedia', st.status === 200 && Array.isArray(d.last7Days) && Array.isArray(d.byKategori) && Array.isArray(d.statusCountsToday), '');
  ok('stats: totalToday masuk akal', typeof d.totalToday === 'number' && d.totalToday >= 0, `totalToday=${d.totalToday}`);
  ok(
    'stats: statusCountsToday = totalToday',
    (d.statusCountsToday || []).reduce((a, s) => a + s.count, 0) === d.totalToday,
    `today=${(d.statusCountsToday || []).reduce((a, s) => a + s.count, 0)} totalToday=${d.totalToday}`
  );
  ok('stats: statusCounts >= statusCountsToday', (d.statusCounts || []).reduce((a, s) => a + s.count, 0) >= d.totalToday, '');
  ok('stats: queueToday berupa angka (nomor terbit hari ini)', typeof d.queueToday === 'number', `queueToday=${d.queueToday}`);
  // byKecamatan harus = jumlah tiket BERJALAN (bukan seluruh arsip). Dihitung ulang dari daftar
  // tiket per status supaya angkanya benar-benar diverifikasi, bukan sekadar ada.
  const OPEN = ['DIAJUKAN', 'MENUNGGU_VERIFIKASI', 'VALID', 'DIPROSES'];
  let openNyata = 0;
  for (const st of OPEN) {
    const r = await req('GET', `/pengajuan?status=${st}&limit=1000`, { token: superToken });
    openNyata += (r.data?.data || []).length;
  }
  const bebanKec = (d.byKecamatan || []).reduce((a, k) => a + k.count, 0);
  ok(
    'stats: byKecamatan hanya menghitung tiket berjalan',
    bebanKec === openNyata,
    `byKecamatan=${bebanKec} tiketBerjalan=${openNyata}`
  );
  ok(
    'stats: byKecamatan memuat kelima tempat',
    (d.byKecamatan || []).length === 5,
    `n=${(d.byKecamatan || []).length}`
  );

  // statistik petugas: hanya wilayahnya
  const stTs = await req('GET', '/pengajuan/stats/summary', { token: tsToken });
  ok('stats petugas_ts hidup', stTs.status === 200, `status=${stTs.status}`);
  ok(
    'stats petugas_ts tidak memuat rincian byKecamatan (khusus superadmin)',
    Array.isArray(stTs.data.byKecamatan) && stTs.data.byKecamatan.length === 0,
    `byKecamatan=${JSON.stringify(stTs.data.byKecamatan)}`
  );
  const listTs = await req('GET', '/pengajuan?limit=300', { token: tsToken });
  ok(
    'daftar petugas_ts hanya Tegal Selatan',
    listTs.data.data.every((x) => x.kecamatan_nama === 'Tegal Selatan'),
    [...new Set(listTs.data.data.map((x) => x.kecamatan_nama))].join(',')
  );
}

// ============================================================ BOT
section('Endpoint bot (x-api-key)');
{
  ok('BOT_API_KEY terbaca dari .env', Boolean(KEY), '');
  const tanpaKey = await req('GET', '/bot/notifications');
  ok('GET /bot/notifications tanpa kunci → 401', tanpaKey.status === 401, `status=${tanpaKey.status}`);
  const keySalah = await req('GET', '/bot/notifications', { key: 'kunci-palsu' });
  ok('GET /bot/notifications kunci salah → 401', keySalah.status === 401, `status=${keySalah.status}`);
  const notif = await req('GET', '/bot/notifications', { key: KEY });
  ok('GET /bot/notifications dengan kunci benar → 200', notif.status === 200, `status=${notif.status}`);
  const aktif = await req('GET', '/bot/pengajuan/active?no_wa=628000000000', { key: KEY });
  ok('GET /bot/pengajuan/active hidup', aktif.status === 200, `status=${aktif.status}`);
  const laporan = await req('GET', '/bot/report/daily', { key: KEY });
  ok('GET /bot/report/daily hidup', laporan.status === 200, `status=${laporan.status}`);
  const takAdaStatus = await req('GET', '/bot/pengajuan/ZZ-999/status', { key: KEY });
  ok('status nomor tidak ada → 404 (bukan 500)', takAdaStatus.status === 404, `status=${takAdaStatus.status}`);
  const takAdaResume = await req('GET', '/bot/pengajuan/ZZ-999/resume', { key: KEY });
  ok('resume nomor tidak ada → 404 (bukan 500)', [404, 409].includes(takAdaResume.status), `status=${takAdaResume.status}`);
  const buatSalah = await req('POST', '/bot/pengajuan', { key: KEY, body: {} });
  ok('POST /bot/pengajuan tanpa field wajib → 400 (bukan 500)', buatSalah.status === 400, `status=${buatSalah.status}`);
  const buatKecamatanNgawur = await req('POST', '/bot/pengajuan', {
    key: KEY,
    body: { no_wa: '628000000001', nik_input: '3376010101800001', kategori_id: 1, sub_layanan_id: 1, kecamatan_id: 999 },
  });
  ok('POST /bot/pengajuan kecamatan tidak ada → 400/404 (bukan 500)', [400, 404].includes(buatKecamatanNgawur.status), `status=${buatKecamatanNgawur.status}`);
  const maintenance = await req('POST', '/bot/maintenance/expire', { key: KEY });
  ok('POST /bot/maintenance/expire hidup', maintenance.status === 200, `status=${maintenance.status}`);
}

// ============================================================ AUTO-HEAL NOMOR LID
section('Auto-heal nomor LID (pesan @lid → nomor HP asli)');
{
  const stamp = String(Date.now()).slice(-11);
  const LID = `1979${stamp}`; // 15 digit, meniru LID WhatsApp
  const PN = `628${String(Date.now()).slice(-9)}`; // nomor HP asli format JID

  const buat = await req('POST', '/bot/pengajuan', {
    key: KEY,
    body: { no_wa: LID, nik_input: '3376010101800001', kategori_id: 1, sub_layanan_id: 1, kecamatan_id: 3 },
  });
  ok('buat pengajuan dengan no_wa LID berhasil', buat.status === 200 && Boolean(buat.data?.nomor_antrean), `status=${buat.status}`);
  const nomor = buat.data?.nomor_antrean;

  const sebelum = await req('GET', `/bot/pengajuan/${nomor}/status?no_wa=${LID}`, { key: KEY });
  ok('status dengan LID pemilik → 200', sebelum.status === 200, `status=${sebelum.status}`);

  const noKey = await req('POST', '/bot/lid-map', { body: { lid: LID, pn: PN } });
  ok('POST /bot/lid-map tanpa kunci → 401', noKey.status === 401, `status=${noKey.status}`);
  const invalid = await req('POST', '/bot/lid-map', { key: KEY, body: { lid: '', pn: 'abc' } });
  ok('POST /bot/lid-map input tidak valid → 400', invalid.status === 400, `status=${invalid.status}`);

  const heal = await req('POST', '/bot/lid-map', { key: KEY, body: { lid: LID, pn: PN } });
  ok('POST /bot/lid-map memulihkan baris LID', heal.status === 200 && heal.data?.updated >= 1, `status=${heal.status} ${JSON.stringify(heal.data)}`);

  const sesudahLid = await req('GET', `/bot/pengajuan/${nomor}/status?no_wa=${LID}`, { key: KEY });
  ok('setelah heal, LID lama bukan pemilik lagi → 403', sesudahLid.status === 403, `status=${sesudahLid.status}`);
  const sesudahPn = await req('GET', `/bot/pengajuan/${nomor}/status?no_wa=${PN}`, { key: KEY });
  ok('setelah heal, nomor HP asli menjadi pemilik → 200', sesudahPn.status === 200, `status=${sesudahPn.status}`);
}

// ============================================================ PERMINTAAN CACAT
section('Isi permintaan cacat (tidak boleh 500)');
{
  // JSON rusak: pemanggil salah, jadi 400 — bukan 500. Sebelumnya dijawab 500.
  const rusak = await fetch(`${API}/bot/pengajuan`, {
    method: 'POST',
    headers: { 'x-api-key': KEY, 'Content-Type': 'application/json' },
    body: '{"no_wa":"6281200001299","kecamatan_id":}',
  });
  ok('JSON rusak → 400 (bukan 500)', rusak.status === 400, `status=${rusak.status}`);

  // Body kebesaran: 413. Dikirim ke endpoint publik supaya tidak perlu kunci.
  const besar = '{"a":"' + 'x'.repeat(2 * 1024 * 1024) + '"}';
  const kegedean = await fetch(`${API}/bot/pengajuan`, {
    method: 'POST',
    headers: { 'x-api-key': KEY, 'Content-Type': 'application/json' },
    body: besar,
  });
  ok('body melebihi batas → 413 (bukan 500)', kegedean.status === 413, `status=${kegedean.status}`);

  // Content-Type salah (teks biasa) → tetap dijawab rapi, bukan crash.
  const teksBiasa = await fetch(`${API}/bot/pengajuan`, {
    method: 'POST',
    headers: { 'x-api-key': KEY, 'Content-Type': 'text/plain' },
    body: '{"no_wa":"6281200001299"}',
  });
  ok('Content-Type teks biasa → 4xx rapi', teksBiasa.status >= 400 && teksBiasa.status < 500, `status=${teksBiasa.status}`);

  // Server masih sehat setelah semua itu.
  const sehat = await req('GET', '/health');
  ok('backend tetap sehat setelah permintaan cacat', sehat.status === 200 && sehat.data.status === 'ok', `status=${sehat.status}`);
}

// ============================================================ KONFIGURASI SAAT START
section('Penjagaan konfigurasi WA bot (gagal senyap dicegah)');
{
  // Bot TANPA wa-bot/.env tidak boleh tetap memunculkan QR lalu diam: petugas akan memindai
  // QR, mengira bot sehat, padahal setiap chat warga ditolak 401. Proses harus berhenti
  // dengan pesan yang bisa ditindaklanjuti. Diuji dengan menjalankan bot di folder sementara
  // yang sengaja tidak punya .env.
  const { spawnSync } = await import('node:child_process');
  const { mkdtempSync, rmSync, cpSync, symlinkSync, existsSync: ada } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const { join } = await import('node:path');

  const dir = mkdtempSync(join(tmpdir(), 'bot-tanpa-env-'));
  cpSync(join(PROJECT, 'wa-bot', 'src'), join(dir, 'src'), { recursive: true });
  const modul = join(PROJECT, 'wa-bot', 'node_modules');
  if (ada(modul)) symlinkSync(modul, join(dir, 'node_modules'));

  // Lingkungan dibersihkan dari kunci supaya benar-benar seperti .env yang belum dibuat.
  const envBersih = { ...process.env };
  delete envBersih.BOT_API_KEY;
  delete envBersih.BACKEND_API_URL;

  const r = spawnSync(process.execPath, ['src/index.js'], {
    cwd: dir,
    env: envBersih,
    encoding: 'utf8',
    timeout: 30000,
  });
  rmSync(dir, { recursive: true, force: true });

  const keluaran = `${r.stdout || ''}${r.stderr || ''}`;
  // status=null + signal terisi = anak proses DIBUNUH oleh timeout spawnSync, bukan keluar
  // sendiri. Itu kegagalan (bot tidak pernah menyelesaikan pemeriksaannya) — jangan dihitung lulus.
  ok(
    'bot tanpa .env berhenti (exit != 0)',
    r.status !== null && r.status !== 0,
    r.status === null ? `dibunuh timeout (signal=${r.signal}) — bot tidak keluar sendiri` : `status=${r.status}`
  );
  ok('pesan menyebut BOT_API_KEY / .env belum diisi', /BOT_API_KEY|belum diisi|\.env/i.test(keluaran), keluaran.split('\n')[1] || '');
  ok('pesan memberi cara mengatasi', /Cara mengatasi/i.test(keluaran), '');
  ok('bot TIDAK memunculkan QR saat konfigurasi kurang', !/Scan QR/i.test(keluaran), '');
}

// ============================================================ UPLOADS (root, bukan /api)
section('Berkas upload (root /uploads)');
{
  const noAuth = await fetch(`${ROOT}/uploads/berkas-tidak-ada.jpg`);
  ok('/uploads tanpa token → 401/404', [401, 404].includes(noAuth.status), `status=${noAuth.status}`);
  // Path traversal harus dikirim ter-encode: fetch/URL menormalkan '..' SEBELUM request CI,
  // jadi '/uploads/../backend/.env' berubah jadi '/backend/.env' (kena SPA fallback) dan tidak
  // pernah menguji penjaga sebenarnya. Bentuk %2e%2e%2f sampai ke server apa adanya.
  const noFile = await fetch(`${ROOT}/uploads/%2e%2e%2fbackend%2f.env`);
  ok('/uploads tidak bisa dipakai menembus berkas lain', [400, 401, 403, 404].includes(noFile.status), `status=${noFile.status}`);
}

// ============================================================ LOKASI LAYANAN (JEMPUT BOLA)
section('Titik layanan & jemput bola (/api/lokasi)');
{
  const listNoAuth = await req('GET', '/lokasi');
  ok('GET /lokasi tanpa token → 401', listNoAuth.status === 401, `status=${listNoAuth.status}`);

  const listPub = await req('GET', '/lokasi', { token: superToken });
  ok('GET /lokasi dengan superadmin hidup', listPub.status === 200 && Array.isArray(listPub.data?.data), `status=${listPub.status}`);

  const noAuthCreate = await req('POST', '/lokasi', { body: { nama: 'Test', alamat: 'Test' } });
  ok('POST /lokasi tanpa token → 401', noAuthCreate.status === 401, `status=${noAuthCreate.status}`);

  const petugasCreate = await req('POST', '/lokasi', { token: tbToken, body: { nama: 'Test', alamat: 'Test' } });
  ok('POST /lokasi dengan role petugas → 403 (superadmin only)', petugasCreate.status === 403, `status=${petugasCreate.status}`);

  const superCreate = await req('POST', '/lokasi', {
    token: superToken,
    body: {
      nama: 'Uji Jemput Bola SMAN 1 Tegal',
      tipe: 'jemput_bola',
      kecamatan_id: 2,
      alamat: 'Jl. Menteri Supeno No. 16, Tegal Timur',
      tanggal_mulai: '2026-10-05',
      tanggal_selesai: '2026-10-06',
      jam_layanan: '08.30 - 13.00 WIB',
      keterangan: 'Perekaman KTP-el pemula siswa',
      is_aktif: 1,
    },
  });
  ok('POST /lokasi dengan superadmin berhasil', superCreate.status === 201 && Boolean(superCreate.data?.data?.id), `status=${superCreate.status}`);
  const createdId = superCreate.data?.data?.id;

  if (createdId) {
    const detail = await req('GET', `/lokasi/${createdId}`, { token: superToken });
    ok('GET /lokasi/:id hidup', detail.status === 200 && detail.data?.data?.nama === 'Uji Jemput Bola SMAN 1 Tegal', `status=${detail.status}`);

    const patch = await req('PATCH', `/lokasi/${createdId}`, {
      token: superToken,
      body: { jam_layanan: '08.00 - 14.00 WIB', is_aktif: 0 },
    });
    ok('PATCH /lokasi/:id update data & status', patch.status === 200 && patch.data?.data?.is_aktif === 0, `status=${patch.status}`);

    const del = await req('DELETE', `/lokasi/${createdId}`, { token: superToken });
    ok('DELETE /lokasi/:id berhasil', del.status === 200 && del.data?.success === true, `status=${del.status}`);

    const checkDel = await req('GET', `/lokasi/${createdId}`, { token: superToken });
    ok('GET /lokasi/:id setelah dihapus → 404', checkDel.status === 404, `status=${checkDel.status}`);
  }
}


// ============================================================ HPL (menu khusus Superadmin)
// Tiket HPL punya menu sendiri dan TIDAK boleh muncul di antrean biasa; sebaliknya petugas
// kecamatan tidak boleh menyentuh endpoint HPL sama sekali.
{
  section('HPL — menu khusus Superadmin');
  const listBiasa = await req('GET', '/pengajuan?limit=1000', { token: superToken });
  const rowsBiasa = listBiasa.data?.data || [];
  ok(
    'antrean biasa tidak memuat tiket HPL',
    rowsBiasa.every((r) => !r.khusus_superadmin),
    `hpl_di_antrean=${rowsBiasa.filter((r) => r.khusus_superadmin).length}`
  );

  const hplSuper = await req('GET', '/pengajuan/hpl?limit=100', { token: superToken });
  ok('GET /pengajuan/hpl (superadmin) → 200', hplSuper.status === 200, `status=${hplSuper.status}`);
  ok('respons HPL punya bentuk paginasi sama', typeof hplSuper.data?.total === 'number' && Array.isArray(hplSuper.data?.data));
  ok(
    'semua baris di /pengajuan/hpl bertanda khusus_superadmin',
    (hplSuper.data?.data || []).every((r) => r.khusus_superadmin),
    `n=${(hplSuper.data?.data || []).length}`
  );

  const hplStats = await req('GET', '/pengajuan/hpl/stats', { token: superToken });
  ok('GET /pengajuan/hpl/stats → 200', hplStats.status === 200 && typeof hplStats.data?.total === 'number', `status=${hplStats.status}`);

  const hplPetugas = await req('GET', '/pengajuan/hpl', { token: tbToken });
  ok('petugas kecamatan → 403 di /pengajuan/hpl', hplPetugas.status === 403, `status=${hplPetugas.status}`);
  const hplStatsPetugas = await req('GET', '/pengajuan/hpl/stats', { token: tbToken });
  ok('petugas kecamatan → 403 di /pengajuan/hpl/stats', hplStatsPetugas.status === 403, `status=${hplStatsPetugas.status}`);
  const hplTanpaToken = await req('GET', '/pengajuan/hpl', {});
  ok('tanpa token → 401 di /pengajuan/hpl', hplTanpaToken.status === 401, `status=${hplTanpaToken.status}`);

  // Statistik operasional harus konsisten dengan daftar antrean biasa: keduanya sama-sama
  // mengecualikan layanan khusus, jadi jumlah tiket berjalan harus sama.
  const statsSuper = await req('GET', '/pengajuan/stats/summary', { token: superToken });
  const OPEN = ['DIAJUKAN', 'MENUNGGU_VERIFIKASI', 'VALID', 'DIPROSES'];
  const openDariDaftar = rowsBiasa.filter((r) => OPEN.includes(r.status)).length;
  const bebanDariStats = (statsSuper.data?.byKecamatan || []).reduce((a, k) => a + k.count, 0);
  ok(
    'statistik mengecualikan HPL sama seperti daftar antrean',
    bebanDariStats === openDariDaftar,
    `stats=${bebanDariStats} daftar=${openDariDaftar}`
  );
}


// ============================================================ Pesan petugas via nomor bot
// Pesan petugas TIDAK dikirim langsung: masuk antrean notifikasi (dikirim bot dari nomor
// resmi) dan meninggalkan baris audit PESAN_PETUGAS yang tampil di Timeline pengajuan.
{
  section('Pesan petugas (nomor bot)');
  const tpl = await req('GET', '/pengajuan/template-pesan', { token: tbToken });
  ok('GET /pengajuan/template-pesan → 200', tpl.status === 200 && Array.isArray(tpl.data?.data), `status=${tpl.status}`);
  ok('template punya id, label, dan teks', (tpl.data?.data || []).every((t) => t.id && t.label && t.teks));
  ok(
    'semua template memuat placeholder {nama} & {nomor}',
    (tpl.data?.data || []).every((t) => t.teks.includes('{nama}') && t.teks.includes('{nomor}'))
  );

  const tplNoToken = await req('GET', '/pengajuan/template-pesan', {});
  ok('template tanpa token → 401', tplNoToken.status === 401, `status=${tplNoToken.status}`);

  // Tiket uji dibuat lewat endpoint bot (jalur nyata) dengan nomor palsu berawalan 6299.
  const waUji = `6299${String(Date.now()).slice(-9)}`;
  const buat = await req('POST', '/bot/pengajuan', {
    key: KEY,
    body: {
      kategori_id: 1,
      sub_layanan_id: 1,
      nik_input: '3376010101800077',
      nama_input: 'Uji Pesan',
      no_wa: waUji,
      kecamatan_id: 1,
    },
  });
  const idUji = buat.data?.id;
  const nomorUji = buat.data?.nomor_antrean;
  ok('tiket uji pesan dibuat', buat.status === 200 && Boolean(idUji), `status=${buat.status}`);

  const pendek = await req('POST', `/pengajuan/${idUji}/pesan`, { token: tbToken, body: { pesan: 'ok' } });
  ok('pesan terlalu pendek → 400', pendek.status === 400, `status=${pendek.status}`);

  const kepanjangan = await req('POST', `/pengajuan/${idUji}/pesan`, { token: tbToken, body: { pesan: 'x'.repeat(501) } });
  ok('pesan > 500 karakter → 400', kepanjangan.status === 400, `status=${kepanjangan.status}`);

  const telanjang = await req('POST', `/pengajuan/${idUji}/pesan`, { token: tbToken, body: { pesan: 'MENU' } });
  ok('pesan yang HANYA berisi perintah bot → 400', telanjang.status === 400, `status=${telanjang.status}`);

  const perintahArg = await req('POST', `/pengajuan/${idUji}/pesan`, { token: tbToken, body: { pesan: 'ULANG MPP-001' } });
  ok('pesan yang hanya "ULANG <nomor>" → 400', perintahArg.status === 400, `status=${perintahArg.status}`);

  const tanpaToken = await req('POST', `/pengajuan/${idUji}/pesan`, { body: { pesan: 'halo bapak' } });
  ok('kirim pesan tanpa token → 401', tanpaToken.status === 401, `status=${tanpaToken.status}`);

  // Tiket wilayah lain tidak boleh dikirimi pesan oleh petugas MPP (scope wilayah).
  // Dibuat dinamis: id tiket seed tidak bisa diandalkan setelah data warga dikosongkan.
  const waLintas = `6299${String(Date.now()).slice(-7)}7`;
  const buatLintas = await req('POST', '/bot/pengajuan', {
    key: KEY,
    body: {
      kategori_id: 1,
      sub_layanan_id: 1,
      nik_input: '3376010101800078',
      nama_input: 'Uji Lintas Wilayah',
      no_wa: waLintas,
      kecamatan_id: 3,
    },
  });
  const idLintas = buatLintas.data?.id;
  ok('tiket lintas wilayah dibuat', buatLintas.status === 200 && Boolean(idLintas), `status=${buatLintas.status}`);
  const lintas = await req('POST', `/pengajuan/${idLintas}/pesan`, { token: tbToken, body: { pesan: 'pesan lintas wilayah' } });
  ok('petugas mengirim ke tiket wilayah lain → 403', lintas.status === 403, `status=${lintas.status}`);

  // Perintah bot di TENGAH kalimat justru yang dianjurkan — harus lolos.
  const isi = 'Yth. Bapak/Ibu, dokumen pengajuan belum lengkap. Ketik LANJUT untuk melanjutkan.';
  const kirim = await req('POST', `/pengajuan/${idUji}/pesan`, { token: tbToken, body: { pesan: isi } });
  ok('kirim pesan valid (perintah di tengah kalimat) → 200', kirim.status === 200, `status=${kirim.status}`);

  // Bukti 1: pesannya benar-benar masuk antrean kirim bot (bukan dikirim langsung).
  const antrean = await req('GET', '/bot/notifications', { key: KEY });
  const barisAntrean = (antrean.data?.data || []).filter((n) => n.pengajuan_id === idUji);
  ok(
    'pesan masuk antrean notifikasi bot (bukan dikirim langsung)',
    barisAntrean.length === 1 && barisAntrean[0].message === isi,
    `n=${barisAntrean.length}`
  );

  // Bukti 2: Timeline menampilkan baris audit, dan menyembunyikan baris NOTIF_*.
  const detail = await req('GET', `/pengajuan/${idUji}`, { token: tbToken });
  const riwayat = detail.data?.riwayat || [];
  const audit = riwayat.filter((r) => r.status === 'PESAN_PETUGAS');
  ok('Timeline menampilkan PESAN_PETUGAS', audit.length === 1 && audit[0].catatan === isi, `n=${audit.length}`);
  ok('baris audit tercatat atas nama petugas', audit[0]?.actor_type === 'petugas', String(audit[0]?.actor_type));
  ok(
    'Timeline menyembunyikan baris NOTIF_*',
    !riwayat.some((r) => String(r.status).startsWith('NOTIF_')),
    riwayat.map((r) => r.status).join(',')
  );

  // Bersihkan tiket uji supaya antrean notifikasi tidak menumpuk di DB uji.
  await req('POST', `/bot/pengajuan/${nomorUji}/cancel`, { key: KEY, body: { no_wa: waUji } });
}

// ============================================================ HASIL

console.log(`\n${'='.repeat(60)}`);
console.log(`HASIL PERMUKAAN API: ${pass} lulus, ${failures.length} gagal`);
if (failures.length) {
  console.log('\nGagal:');
  for (const f of failures) console.log(`  - ${f}`);
  process.exitCode = 1;
} else {
  console.log('Semua endpoint hidup dan validasi input bekerja.');
}
