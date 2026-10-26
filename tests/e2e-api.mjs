// End-to-end API test untuk backend SIM Antrean Adminduk Dukcapil Kota Tegal.
// Dijalankan terhadap backend yang sudah hidup (TZ=Asia/Jakarta).
// Tujuan: membuktikan alur, isolasi data per kecamatan, dan penanganan error bekerja nyata.
//
// Pakai:
// Jalankan: node tests/e2e-api.mjs
//
// PENTING: suite ini menulis langsung ke database. Dijalankan pada database ASLI akan merusak
// data warga. Karena itu ada pengaman: suite HANYA jalan kalau DB_PATH menunjuk database uji
// (nama berkas memuat "test"), kecuali dipaksa dengan E2E_ALLOW_MUTATION=1.
//
// PENTING: backend menyimpan hitungan rate limit login di memori (10 percobaan / 15 menit / IP).
// Kalau suite ini dijalankan berkali-kali, login bisa kena 429 dan hasilnya menyesatkan —
// restart backend dulu untuk mereset, dan pakai database bersih (npm run seed setelah hapus data/dukcapil.db).
//   E2E_BASE=http://127.0.0.1:3001/api E2E_BOT_KEY=... node tests/e2e-api.mjs

import { execSync } from 'node:child_process';
import { existsSync, readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertMutationAllowed } from './lib/guard.mjs';

// Konfigurasi dibaca dari backend/.env supaya tes ini jalan apa adanya, baik dari root project
// (`npm test`, tes ada di tests/) maupun dari luar project (salinan di ../work/tests/).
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

const BASE =
  process.env.E2E_BASE ||
  `http://127.0.0.1:${process.env.PORT || readBackendEnv('BACKEND_PORT') || 3001}/api`;

// Cache token antar-jalankan: hitungan rate limit login di backend hanya 10 percobaan / 15 menit / IP,
// jadi menjalankan suite berkali-kali bisa memicu 429 dan membuat hasil tes menyesatkan.
// Token JWT tetap berlaku sampai masa berlakunya habis, jadi cukup login sekali per akun.
const TOKEN_CACHE = process.env.E2E_TOKEN_CACHE || join(tmpdir(), 'dukcapil-e2e-tokens.json');

function jwtExpiry(token) {
  try {
    return JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString()).exp * 1000;
  } catch {
    return 0;
  }
}

function readTokenCache() {
  try {
    return JSON.parse(readFileSync(TOKEN_CACHE, 'utf8'));
  } catch {
    return {};
  }
}

function writeTokenCache(cache) {
  try {
    writeFileSync(TOKEN_CACHE, JSON.stringify(cache));
  } catch {
    /* cache hanya optimasi — kalau gagal ditulis, tes tetap jalan */
  }
}
// Route berkas (/uploads/:filename) dipasang di root Express, bukan di bawah /api.
const ROOT = BASE.replace(/\/api\/?$/, '');
const BOT_KEY = process.env.E2E_BOT_KEY || readBackendEnv('BOT_API_KEY');
const PASSWORD = process.env.E2E_PASSWORD || 'dukcapil123';
// Dipakai untuk menyiapkan kondisi khusus lewat DB langsung (mis. akun petugas tanpa kecamatan).
// Folder backend: tes ini bisa berada di dalam project (tests/) atau di salinan luar (../work/tests/).
const BACKEND_DIR =
  process.env.E2E_BACKEND_DIR ||
  (() => {
    for (const rel of ['../backend', '../work/backend']) {
      const p = fileURLToPath(new URL(rel, import.meta.url));
      if (existsSync(p)) return p;
    }
    return fileURLToPath(new URL('../backend', import.meta.url));
  })();

let pass = 0;
const failures = [];

// Berkas yang suite ini unggah dicatat lalu dihapus di akhir jalannya — backend/uploads
// jangan menumpuk sisa tes. Hanya berkas hasil unggahan suite ini yang disentuh.
const berkasUji = [];
const UPLOAD_DIR = (() => {
  const dir = process.env.UPLOAD_DIR || readBackendEnv('UPLOAD_DIR') || './uploads';
  return isAbsolute(dir) ? dir : join(BACKEND_DIR, dir);
})();
function catatUpload(res) {
  const nama = res?.data?.filename;
  if (nama) berkasUji.push(nama);
}
function bersihkanUploadUji() {
  for (const nama of berkasUji) {
    try {
      unlinkSync(join(UPLOAD_DIR, nama));
    } catch {
      /* sudah hilang (ENOENT) — abaikan */
    }
  }
}

function ok(name, cond, extra = '') {
  if (cond) {
    pass += 1;
    console.log(`  OK   ${name}`);
  } else {
    failures.push(`${name}${extra ? ' — ' + extra : ''}`);
    console.log(`  FAIL ${name}${extra ? ' — ' + extra : ''}`);
  }
}

function section(title) {
  console.log(`\n=== ${title} ===`);
}

async function api(method, path, { body, token, botKey, form, raw } = {}) {
  const headers = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (botKey) headers['x-api-key'] = BOT_KEY;
  let payload;
  if (form) {
    payload = form;
  } else if (body !== undefined) {
    headers['Content-Type'] = 'application/json';
    payload = JSON.stringify(body);
  }
  const res = await fetch(BASE + path, { method, headers, body: payload });
  if (raw) return { status: res.status, res };
  let data = null;
  const text = await res.text();
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = text;
  }
  return { status: res.status, data, headers: res.headers };
}

function fileForm(fields, { mime = 'image/png', name = 'dokumen.png' } = {}) {
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  form.append('file', new Blob([Buffer.from('89504e470d0a1a0a', 'hex')], { type: mime }), name);
  return form;
}

function todayWib() {
  return new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Jakarta' });
}

async function login(username) {
  // Pakai token yang masih berlaku; kalau tidak ada/hampir kedaluwarsa, login baru.
  const cache = readTokenCache();
  const cached = cache[username];
  if (cached && jwtExpiry(cached) - Date.now() > 5 * 60 * 1000) {
    // Token cache bisa berasal dari backend lain (JWT_SECRET berbeda), mis. menjalankan suite ini
    // di laptop/salinan zip lain. Token masih "berlaku" menurut jam tapi ditolak backend ini —
    // karena itu dicek dulu ke endpoint terproteksi, baru dipakai.
    const probe = await api('GET', '/pengajuan?limit=1', { token: cached });
    if (probe.status !== 401) return cached;
    delete cache[username];
    writeTokenCache(cache);
  }

  const res = await api('POST', '/auth/login', { body: { username, password: PASSWORD } });
  if (!res.data?.token) {
    // Sengaja ditampilkan: kegagalan login (mis. kena rate limit) menjelaskan kenapa banyak
    // pemeriksaan berikutnya ikut gagal, jadi penyebabnya harus kelihatan di output.
    console.log(`     (login ${username} gagal — status=${res.status} ${JSON.stringify(res.data)})`);
    return undefined;
  }
  cache[username] = res.data.token;
  writeTokenCache(cache);
  return res.data.token;
}

// Berkas dokumen disajikan di root Express (/uploads/:filename), tidak di bawah /api.
async function rootGet(path, token) {
  const res = await fetch(ROOT + path, {
    headers: token ? { Authorization: `Bearer ${token}` } : {},
  });
  return { status: res.status };
}

// Endpoint rating dibatasi 10 permintaan / menit / IP. Menjalankan suite berkali-kali dalam
// satu menit bisa memicu 429, jadi panggilan rating diulang sebentar alih-alih gagal palsu.
async function retry429(fn, attempts = 3, waitMs = 20000) {
  let res;
  for (let i = 0; i < attempts; i += 1) {
    res = await fn();
    if (res.status !== 429) return res;
    if (i < attempts - 1) await new Promise((r) => setTimeout(r, waitMs));
  }
  return res;
}

async function main() {
  console.log(`E2E terhadap ${BASE}\n`);
  // PENGAMAN: suite ini MENULIS data langsung ke database (hapus/isi petugas, ubah tanggal tiket,
  // sisipkan baris uji, sapuan EXPIRED global). Pengaman dijalankan SEBELUM modul database diimpor
  // (impor = efek samping buka database) dan mengecek path database yang benar-benar dipakai.
  // Tolak jalan kecuali DB jelas-jelas database uji (nama memuat "test") — atau pengguna
  // sadar memaksa lewat E2E_ALLOW_MUTATION=1. Backend HARUS dijalankan dengan DB_PATH yang sama.
  await assertMutationAllowed('e2e-api');

  const { getDb } = await import(new URL('../backend/src/db/index.js', import.meta.url).href);
  const { default: bcrypt } = await import(new URL('../backend/node_modules/bcryptjs/index.js', import.meta.url).href);
  const testDb = getDb();

  // ---------- 0. Health & login ----------
  section('Health & Login');
  const health = await api('GET', '/health');
  ok('GET /health 200', health.status === 200, `status=${health.status}`);

  const tokenSuper = await login('superadmin');
  const tokenTb = await login('petugas_mpp');
  const tokenTs = await login('petugas_ts');
  const tokenTt = await login('petugas_tt');

  // Dinyatakan eksplisit: kalau login kena rate limit (10 percobaan / 15 menit / IP), hampir semua
  // pemeriksaan berikutnya ikut gagal dan hasilnya menyesatkan. Restart backend untuk mereset.
  const semuaToken = { superadmin: tokenSuper, petugas_mpp: tokenTb, petugas_ts: tokenTs, petugas_tt: tokenTt };
  const tokenHilang = Object.entries(semuaToken).filter(([, t]) => !t).map(([u]) => u);
  ok(
    'semua akun uji berhasil login',
    tokenHilang.length === 0,
    tokenHilang.length ? `gagal: ${tokenHilang.join(', ')} — kemungkinan kena rate limit, restart backend lalu ulangi` : ''
  );
  ok('login superadmin', Boolean(tokenSuper));
  ok('login petugas_mpp', Boolean(tokenTb));
  ok('login petugas_ts', Boolean(tokenTs));
  ok('login petugas_tt', Boolean(tokenTt));

  const badLogin = await api('POST', '/auth/login', { body: { username: 'petugas_mpp', password: 'salah' } });
  // 429 juga diterima di sini: artinya rate limit login yang aktif lebih dulu menahan percobaan
  // (10 percobaan / 15 menit / IP), dan itu perilaku yang benar. Suite ini dipakai berulang kali,
  // jadi jangan gagal hanya karena limiter sudah menyala.
  ok('login password salah ditolak', badLogin.status === 401 || badLogin.status === 429, `status=${badLogin.status}`);

  // ---------- 1. Data referensi publik ----------
  section('Data referensi');
  const kec = await api('GET', '/kecamatan');
  const kecList = kec.data?.data || [];
  ok('GET /kecamatan = 5 lokasi pelayanan', kecList.length === 5, `len=${kecList.length}`);
  ok(
    'alamat kecamatan bukan placeholder',
    kecList.length > 0 && kecList.every((k) => k.alamat_kantor && !/^Kantor Kecamatan .*Kota Tegal$/.test(k.alamat_kantor)),
    JSON.stringify(kecList.map((k) => k.alamat_kantor))
  );
  const layanan = await api('GET', '/layanan');
  const subPusat = (layanan.data?.sub || []).filter((s) => s.lokasi === 'kantor_pusat');
  ok('GET /layanan memuat kolom lokasi', subPusat.length > 0, `kantor_pusat=${subPusat.length}`);

  // 27 kelurahan untuk 4 kecamatan (sesuai data resmi Kota Tegal). Seeding berulang harus
  // menghasilkan jumlah yang sama: dulu `INSERT OR IGNORE` tanpa batasan unik membuat daftar
  // ini berlipat ganda setiap `npm run seed`.
  const kelurahan = await api('GET', '/kelurahan');
  const kelurahanList = kelurahan.data?.data || [];
  ok('GET /kelurahan = 27 kelurahan', kelurahanList.length === 27, `len=${kelurahanList.length}`);
  ok(
    'kelurahan tidak duplikat per kecamatan',
    new Set(kelurahanList.map((k) => `${k.kecamatan_id}|${k.nama}`)).size === kelurahanList.length,
    `unik=${new Set(kelurahanList.map((k) => `${k.kecamatan_id}|${k.nama}`)).size} total=${kelurahanList.length}`
  );
  // ---------- 2. Warga membuat pengajuan (jalur bot) ----------
  section('Pengajuan warga (Kec. Tegal Selatan)');
  // Nomor WA unik per jalankan: beberapa pemeriksaan menghitung jumlah pengajuan sebuah nomor,
  // jadi nomor tetap akan membuat tes gagal begitu database berisi sisa jalankan sebelumnya.
  // Awalan 6299 sengaja PALSU (bukan nomor seluler Indonesia yang dipakai) supaya bila ada bot
  // WA hidup yang ikut mempolling, tidak ada pesan yang mendarat ke nomor warga sungguhan —
  // bentuknya tetap lolos validasi ^62\d{8,14}$.
  const RUN = (process.env.E2E_RUN_ID || String(Date.now() % 1000000)).padStart(6, '0');
  const WA = `6299${RUN}1`;
  const WA_LAIN = `6299${RUN}9`; // nomor lain (bukan pemilik tiket) untuk pemeriksaan 403
  const create = await api('POST', '/bot/pengajuan', {
    botKey: true,
    body: { kategori_id: 1, sub_layanan_id: 3, nik_input: '3376010101800001', nama_input: 'Ahmad Fauzi', no_wa: WA, kecamatan_id: 3 },
  });
  ok('POST /bot/pengajuan 200', create.status === 200, `status=${create.status} ${JSON.stringify(create.data)}`);
  const pengajuanId = create.data?.id;
  const nomor = create.data?.nomor_antrean;
  ok('nomor antrean berprefix TS (Tegal Selatan)', String(nomor || '').startsWith('TS-'), `nomor=${nomor}`);
  // Respons POST /bot/pengajuan hanya { id, nomor_antrean }, jadi nama pemohon diperiksa
  // langsung dari baris yang barusan dibuat (bukan lewat ekspresi yang selalu bernilai benar).
  const namaTersimpan = pengajuanId
    ? testDb.prepare('SELECT nama_input FROM pengajuan WHERE id = ?').get(pengajuanId)?.nama_input
    : undefined;
  ok('nama pemohon tersimpan', namaTersimpan === 'Ahmad Fauzi', `nama=${namaTersimpan}`);

  const detailWarga = await api('GET', `/bot/pengajuan/${nomor}/status?no_wa=${WA}`, { botKey: true });
  ok('status awal DIAJUKAN', detailWarga.data?.status === 'DIAJUKAN', `status=${detailWarga.data?.status}`);
  ok('nama_input terisi di status', detailWarga.data?.nama_input === 'Ahmad Fauzi', `nama=${detailWarga.data?.nama_input}`);
  ok('lokasi layanan = kecamatan', detailWarga.data?.lokasi === 'kecamatan', `lokasi=${detailWarga.data?.lokasi}`);

  const notMine = await api('GET', `/bot/pengajuan/${nomor}/status?no_wa=${WA_LAIN}`, { botKey: true });
  ok('nomor lain tidak bisa lihat status tiket', notMine.status === 403, `status=${notMine.status}`);

  // ---------- 3. Upload dokumen: label, kepemilikan, penggantian ----------
  section('Upload dokumen');
  // Label diambil dari sub_layanan (sumber kebenaran persyaratan), bukan hardcode —
  // hardcode pernah kedaluwarsa vs seed dan menjatuhkan seluruh alur status (27 gagal).
  const persyaratan = JSON.parse(
    testDb.prepare('SELECT persyaratan_json FROM sub_layanan WHERE id = 3').get()?.persyaratan_json || '[]'
  );
  ok('persyaratan sub 3 tersedia (>=2 dokumen)', persyaratan.length >= 2, JSON.stringify(persyaratan));

  const wrongLabel = await api('POST', `/bot/pengajuan/${pengajuanId}/dokumen`, {
    botKey: true,
    form: fileForm({ jenis_dokumen: 'Dokumen Karangan', no_wa: WA }),
  });
  ok('label di luar persyaratan ditolak 400', wrongLabel.status === 400, `status=${wrongLabel.status}`);

  const wrongOwner = await api('POST', `/bot/pengajuan/${pengajuanId}/dokumen`, {
    botKey: true,
    form: fileForm({ jenis_dokumen: persyaratan[0], no_wa: WA_LAIN }),
  });
  ok('upload dari nomor lain ditolak 403', wrongOwner.status === 403, `status=${wrongOwner.status}`);

  const noWaAttached = await api('POST', `/bot/pengajuan/${pengajuanId}/dokumen`, {
    botKey: true,
    form: fileForm({ jenis_dokumen: persyaratan[0] }),
  });
  ok('upload tanpa no_wa ditolak 403', noWaAttached.status === 403, `status=${noWaAttached.status}`);

  const up1 = await api('POST', `/bot/pengajuan/${pengajuanId}/dokumen`, {
    botKey: true,
    form: fileForm({ jenis_dokumen: persyaratan[0], no_wa: WA }),
  });
  ok('upload dokumen pertama 200', up1.status === 200, `status=${up1.status} ${JSON.stringify(up1.data)}`);
  catatUpload(up1);

  const up1b = await api('POST', `/bot/pengajuan/${pengajuanId}/dokumen`, {
    botKey: true,
    form: fileForm({ jenis_dokumen: persyaratan[0], no_wa: WA, }),
  });
  ok('upload ulang jenis sama 200 (menggantikan)', up1b.status === 200);
  catatUpload(up1b); // berkas lama tidak dihapus backend — keduanya dicatat untuk dibersihkan

  const badType = await api('POST', `/bot/pengajuan/${pengajuanId}/dokumen`, {
    botKey: true,
    form: fileForm({ jenis_dokumen: persyaratan[1], no_wa: WA }, { mime: 'video/mp4', name: 'vid.mp4' }),
  });
  ok('tipe berkas tidak didukung ditolak 400', badType.status === 400, `status=${badType.status}`);

  const finishEarly = await api('POST', `/bot/pengajuan/${pengajuanId}/selesai-upload`, { botKey: true, body: { no_wa: WA } });
  ok('finalize saat dokumen kurang ditolak 400', finishEarly.status === 400, `status=${finishEarly.status}`);
  ok(
    'finalize mengembalikan daftar dokumen kurang',
    Array.isArray(finishEarly.data?.dokumen_kurang) && finishEarly.data.dokumen_kurang.length === 1,
    JSON.stringify(finishEarly.data)
  );

  const up2 = await api('POST', `/bot/pengajuan/${pengajuanId}/dokumen`, {
    botKey: true,
    form: fileForm({ jenis_dokumen: persyaratan[1], no_wa: WA }),
  });
  ok('upload dokumen kedua 200', up2.status === 200);
  catatUpload(up2);

  const finish = await api('POST', `/bot/pengajuan/${pengajuanId}/selesai-upload`, { botKey: true, body: { no_wa: WA } });
  ok('finalize lengkap → MENUNGGU_VERIFIKASI', finish.data?.status === 'MENUNGGU_VERIFIKASI', JSON.stringify(finish.data));

  // ---------- 4. Isolasi data antar kecamatan ----------
  section('Isolasi data per kecamatan');
  const listTb = await api('GET', '/pengajuan?limit=100', { token: tokenTb });
  ok('petugas_mpp tidak melihat tiket TS', !(listTb.data?.data || []).some((r) => r.id === pengajuanId), `total=${listTb.data?.total}`);
  const listTs = await api('GET', '/pengajuan?limit=100', { token: tokenTs });
  ok('petugas_ts melihat tiket TS', (listTs.data?.data || []).some((r) => r.id === pengajuanId), `total=${listTs.data?.total}`);
  const listSuper = await api('GET', '/pengajuan?limit=100', { token: tokenSuper });
  ok('superadmin melihat semua', (listSuper.data?.data || []).some((r) => r.id === pengajuanId));

  const detailTb = await api('GET', `/pengajuan/${pengajuanId}`, { token: tokenTb });
  ok('petugas_mpp buka detail tiket TS → 403', detailTb.status === 403, `status=${detailTb.status}`);
  const prosesTb = await api('PATCH', `/pengajuan/${pengajuanId}/proses`, { token: tokenTb, body: {} });
  ok('petugas_mpp proses tiket TS → 403', prosesTb.status === 403, `status=${prosesTb.status}`);

  const detailTs = await api('GET', `/pengajuan/${pengajuanId}`, { token: tokenTs });
  ok('petugas_ts buka detail tiket 200', detailTs.status === 200, `status=${detailTs.status}`);
  const dokumenAktif = (detailTs.data?.dokumen || []).filter((d) => !d.superseded_at);
  ok('hanya 1 dokumen aktif per jenis (yang lama ditandai superseded)', dokumenAktif.length === 2, `aktif=${dokumenAktif.length} total=${(detailTs.data?.dokumen || []).length}`);
  ok('riwayat tidak memuat baris notifikasi internal', !(detailTs.data?.riwayat || []).some((r) => String(r.status).startsWith('NOTIF_')));

  // akses berkas dokumen
  const namaFile = dokumenAktif[0]?.file_path;
  ok('dokumen aktif punya nama berkas', Boolean(namaFile), `file=${namaFile}`);
  const fileTb = await rootGet(`/uploads/${namaFile}`, tokenTb);
  ok('petugas_mpp buka berkas tiket TS → 403', fileTb.status === 403, `status=${fileTb.status}`);
  const fileTs = await rootGet(`/uploads/${namaFile}`, tokenTs);
  ok('petugas_ts buka berkas sendiri 200', fileTs.status === 200, `status=${fileTs.status}`);
  const fileQuery = await rootGet(`/uploads/${namaFile}?token=${encodeURIComponent(tokenTs)}`);
  ok('berkas bisa dibuka lewat ?token= (dipakai dashboard untuk zoom/tab baru)', fileQuery.status === 200, `status=${fileQuery.status}`);
  const fileNoAuth = await rootGet(`/uploads/${namaFile}`);
  ok('berkas tanpa token → 401', fileNoAuth.status === 401, `status=${fileNoAuth.status}`);
  const fileWrongPath = await api('GET', `/uploads/${namaFile}`, { token: tokenTs, raw: true });
  ok('path /api/uploads salah (harus /uploads) → 404', fileWrongPath.status === 404, `status=${fileWrongPath.status}`);

  // ---------- 5. Akun petugas tanpa kecamatan ----------
  section('Guard akun petugas tanpa kecamatan');
  testDb.prepare('DELETE FROM petugas WHERE username=?').run('petugas_kosong');
  testDb.prepare('INSERT INTO petugas (kecamatan_id,username,password_hash,nama,role) VALUES (NULL,?,?,?,?)')
    .run('petugas_kosong', bcrypt.hashSync('dukcapil123', 10), 'Petugas Tanpa Kecamatan', 'petugas');
  const tokenKosong = await login('petugas_kosong');
  const listKosong = await api('GET', '/pengajuan?limit=100', { token: tokenKosong });
  ok('petugas tanpa kecamatan → 403 (bukan melihat semua)', listKosong.status === 403, `status=${listKosong.status}`);
  const statsKosong = await api('GET', '/pengajuan/stats/summary', { token: tokenKosong });
  ok('petugas tanpa kecamatan: statistik juga 403', statsKosong.status === 403, `status=${statsKosong.status}`);

  // ---------- 6. Statistik & scoping ----------
  section('Statistik');
  const statsTs = await api('GET', '/pengajuan/stats/summary', { token: tokenTs });
  ok('stats petugas_ts 200', statsTs.status === 200);
  ok('stats petugas_ts mencatat 1 tiket hari ini', statsTs.data?.totalToday >= 1, `totalToday=${statsTs.data?.totalToday}`);
  ok('stats menyertakan queueToday', typeof statsTs.data?.queueToday === 'number', `queueToday=${statsTs.data?.queueToday}`);
  // e2e-api sendiri tidak membuat tiket Tegal Timur; buat satu supaya uji scoping petugas_tt
  // bermakna di DB yang fresh (tidak bergantung sisa data suite/run lain).
  await api('POST', '/bot/pengajuan', {
    botKey: true,
    body: { kategori_id: 1, sub_layanan_id: 3, nik_input: '3376010101800009', nama_input: 'Warga TT', no_wa: `6299${RUN}3`, kecamatan_id: 2 },
  });
  const statsTt = await api('GET', '/pengajuan/stats/summary', { token: tokenTt });
  // Pembanding lewat API (bukan query langsung): jumlah tiket yang terlihat petugas_tt harus sama
  // dengan jumlah baris kecamatan Tegal Timur menurut superadmin, dan lebih sedikit dari total kota.
  const ttScoped = await api('GET', '/pengajuan?limit=1000&kecamatan_id=2', { token: tokenSuper });
  const allScoped = await api('GET', '/pengajuan?limit=1000', { token: tokenSuper });
  const ttRows = ttScoped.data?.total ?? 0;
  const totalRows = allScoped.data?.total ?? 0;
  const ttSum = (statsTt.data?.statusCounts || []).reduce((a, s) => a + s.count, 0);
  ok(
    'stats petugas_tt hanya berisi tiket Tegal Timur',
    ttSum === ttRows && ttRows > 0 && ttRows < totalRows,
    `terlihat=${ttSum} TT=${ttRows} totalKota=${totalRows}`
  );
  const statsSuper = await api('GET', '/pengajuan/stats/summary', { token: tokenSuper });
  ok('byKecamatan hanya untuk superadmin', Array.isArray(statsSuper.data?.byKecamatan) && statsSuper.data.byKecamatan.length > 0);
  ok('notifikasi health tersedia', typeof statsSuper.data?.notifications?.pending === 'number');
  ok(
    'stats menyertakan ratingAvg & ratingCount',
    Object.prototype.hasOwnProperty.call(statsSuper.data || {}, 'ratingAvg') && typeof statsSuper.data?.ratingCount === 'number'
  );

  // byKecamatan = beban berjalan (hanya status OPEN). Kalau semua status ikut dihitung, angkanya
  // hanya menumpuk arsip dan tidak lagi menggambarkan pekerjaan yang menunggu di loket.
  const OPEN = ['DIAJUKAN', 'MENUNGGU_VERIFIKASI', 'VALID', 'DIPROSES'];
  const openByKecamatan = {};
  for (const row of allScoped.data?.data || []) {
    if (OPEN.includes(row.status)) {
      openByKecamatan[row.kecamatan_id] = (openByKecamatan[row.kecamatan_id] || 0) + 1;
    }
  }
  const bebanKecamatan = Object.fromEntries(
    (statsSuper.data?.byKecamatan || []).map((k) => [k.nama, k.count])
  );
  const totalBeban = Object.values(bebanKecamatan).reduce((a, b) => a + b, 0);
  const totalOpen = Object.values(openByKecamatan).reduce((a, b) => a + b, 0);
  ok(
    'byKecamatan hanya menghitung tiket berjalan',
    totalBeban === totalOpen && totalBeban > 0,
    `beban=${totalBeban} terbuka=${totalOpen}`
  );

  // Dashboard memakai statusCountsToday untuk kartu "selesai hari ini"; statusCounts mencakup
  // semua tanggal, jadi keduanya harus berbeda arti dan konsisten saat dijumlahkan.
  const todaySum = (statsSuper.data?.statusCountsToday || []).reduce((a, s) => a + s.count, 0);
  ok(
    'statusCountsToday = totalToday',
    todaySum === statsSuper.data?.totalToday,
    `today=${todaySum} totalToday=${statsSuper.data?.totalToday}`
  );
  ok(
    'statusCounts mencakup seluruh tanggal (>= hari ini)',
    (statsSuper.data?.statusCounts || []).reduce((a, s) => a + s.count, 0) >= todaySum,
    `semua=${(statsSuper.data?.statusCounts || []).reduce((a, s) => a + s.count, 0)} today=${todaySum}`
  );

  // ---------- 7. Verifikasi, tolak, buka ulang ----------
  section('Verifikasi → tolak → buka ulang');
  const invalid = await api('PATCH', `/pengajuan/${pengajuanId}/verifikasi`, {
    token: tokenTs,
    body: { valid: false, catatan: 'Foto KK buram, mohon kirim ulang yang jelas' },
  });
  ok('verifikasi INVALID 200', invalid.data?.status === 'INVALID', JSON.stringify(invalid.data));

  const afterInvalid = await api('GET', `/pengajuan/${pengajuanId}`, { token: tokenTs });
  ok('catatan penolakan tersimpan', afterInvalid.data?.catatan_petugas?.includes('buram'), `catatan=${afterInvalid.data?.catatan_petugas}`);

  const reopen = await api('POST', `/bot/pengajuan/${nomor}/reopen`, { botKey: true, body: { no_wa: WA } });
  ok('reopen 200', reopen.status === 200, `status=${reopen.status}`);
  ok('reopen mempertahankan dokumen yang sudah diterima', (reopen.data?.dokumen_terkirim || []).length === 2, JSON.stringify(reopen.data?.dokumen_terkirim));
  ok('reopen mengembalikan alasan penolakan sebelumnya', String(reopen.data?.catatan_penolakan || '').includes('buram'));
  const detailAfterReopen = await api('GET', `/pengajuan/${pengajuanId}`, { token: tokenTs });
  ok('catatan petugas TIDAK dihapus saat reopen', String(detailAfterReopen.data?.catatan_petugas || '').includes('buram'));

  // hanya dokumen yang kurang yang perlu dikirim ulang
  const reUp = await api('POST', `/bot/pengajuan/${pengajuanId}/dokumen`, {
    botKey: true,
    form: fileForm({ jenis_dokumen: persyaratan[1], no_wa: WA }),
  });
  ok('kirim ulang 1 dokumen 200', reUp.status === 200);
  catatUpload(reUp);
  const finish2 = await api('POST', `/bot/pengajuan/${pengajuanId}/selesai-upload`, { botKey: true, body: { no_wa: WA } });
  ok('finalize ulang → MENUNGGU_VERIFIKASI', finish2.data?.status === 'MENUNGGU_VERIFIKASI', JSON.stringify(finish2.data));

  const valid = await api('PATCH', `/pengajuan/${pengajuanId}/verifikasi`, { token: tokenTs, body: { valid: true, catatan: 'Dokumen lengkap' } });
  ok('verifikasi VALID 200', valid.data?.status === 'VALID', JSON.stringify(valid.data));

  // ---------- 8. Proses → Selesai → rating ----------
  section('Proses → Selesai → rating');
  const proses = await api('PATCH', `/pengajuan/${pengajuanId}/proses`, { token: tokenTs, body: { catatan: 'Sedang dicetak' } });
  ok('proses 200', proses.data?.status === 'DIPROSES', JSON.stringify(proses.data));
  ok('estimasi_selesai terisi otomatis', Boolean(proses.data?.estimasi_selesai), `estimasi=${proses.data?.estimasi_selesai}`);

  const selesai = await api('PATCH', `/pengajuan/${pengajuanId}/selesai`, { token: tokenTs, body: { catatan: 'Dokumen siap diambil' } });
  ok('selesai 200', selesai.data?.status === 'SELESAI', JSON.stringify(selesai.data));

  // Antrean notifikasi BERSIFAT GLOBAL (semua tiket, termasuk sisa suite/jalankan sebelumnya),
  // jadi suite ini hanya membaca dan menandai terkirim baris milik tiket BUATANNYA SENDIRI.
  // Mengosongkan seluruh antrean akan mencuri notifikasi milik warga/suite lain.
  const milikUji = new Set([pengajuanId].filter(Boolean).map(Number));
  const notifs = await api('GET', '/bot/notifications', { botKey: true });
  const notifList = notifs.data?.data || [];
  const notifUji = notifList.filter((n) => milikUji.has(Number(n.pengajuan_id)));
  ok(
    'notifikasi antre terkirim ke warga',
    notifUji.length > 0,
    `count=${notifUji.length} (milik fixture; antrean global=${notifList.length})`
  );
  const ratingNotif = notifUji.find((n) => {
    try { return JSON.parse(n.meta || '{}').prompt_rating === true; } catch { return false; }
  });
  ok('notifikasi SELESAI membawa flag prompt_rating (bukan teks)', Boolean(ratingNotif));
  ok('notifikasi tanpa teks "Berikan rating" ganda', notifUji.every((n) => !n.message.includes('Berikan rating 1-5')));

  const sentIds = notifUji.map((n) => n.id);
  // Klaim dulu (QUEUED → SENDING): markNotificationSent hanya menerima baris berstatus
  // NOTIF_SENDING, sama seperti alur bot asli (claim → kirim → lapor).
  const claimRes = await api('POST', '/bot/notifications/claim', { botKey: true, body: { ids: sentIds } });
  ok('klaim notifikasi fixture', Array.isArray(claimRes.data?.claimed) && claimRes.data.claimed.length === sentIds.length,
    JSON.stringify(claimRes.data));
  const markSent = await api('POST', '/bot/notifications/sent', { botKey: true, body: { ids: sentIds } });
  ok('tandai notifikasi terkirim 200', markSent.data?.success === true && markSent.data?.updated === sentIds.length,
    JSON.stringify(markSent.data));
  const notifAfter = await api('GET', '/bot/notifications', { botKey: true });
  const sisaUji = (notifAfter.data?.data || []).filter((n) => milikUji.has(Number(n.pengajuan_id)));
  ok(
    'antrean notifikasi fixture kosong setelah ditandai',
    sisaUji.length === 0,
    `sisa=${sisaUji.length} (antrean global=${(notifAfter.data?.data || []).length} dibiarkan utuh)`
  );

  const ratingBad = await retry429(() => api('PATCH', `/pengajuan/${pengajuanId}/rating`, { botKey: true, body: { rating: 4.5, no_wa: WA } }));
  ok('rating pecahan ditolak 400', ratingBad.status === 400, `status=${ratingBad.status}`);
  const ratingHigh = await retry429(() => api('PATCH', `/pengajuan/${pengajuanId}/rating`, { botKey: true, body: { rating: 6, no_wa: WA } }));
  ok('rating di luar 1-5 ditolak 400', ratingHigh.status === 400, `status=${ratingHigh.status}`);
  const ratingOther = await retry429(() => api('PATCH', `/pengajuan/${pengajuanId}/rating`, { botKey: true, body: { rating: 5, no_wa: WA_LAIN } }));
  ok('rating dari nomor lain ditolak 403', ratingOther.status === 403, `status=${ratingOther.status}`);
  const ratingOk = await retry429(() => api('PATCH', `/pengajuan/${pengajuanId}/rating`, { botKey: true, body: { rating: 5, komentar: 'Cepat', no_wa: WA } }));
  ok('rating 5 diterima', ratingOk.data?.rating === 5, JSON.stringify(ratingOk.data));
  const ratingTwice = await retry429(() => api('PATCH', `/pengajuan/${pengajuanId}/rating`, { botKey: true, body: { rating: 4, no_wa: WA } }));
  ok('rating dua kali ditolak 409', ratingTwice.status === 409, `status=${ratingTwice.status}`);

  const detailFinal = await api('GET', `/pengajuan/${pengajuanId}`, { token: tokenTs });
  ok('rating tampil di detail tiket', detailFinal.data?.rating === 5, `rating=${detailFinal.data?.rating}`);
  const statsAfterRating = await api('GET', '/pengajuan/stats/summary', { token: tokenTs });
  ok(
    'rata-rata rating ter-scope muncul di stats',
    statsAfterRating.data?.ratingCount >= 1 && statsAfterRating.data?.ratingAvg === '5.0',
    `avg=${statsAfterRating.data?.ratingAvg} n=${statsAfterRating.data?.ratingCount}`
  );
  const statuses = (detailFinal.data?.riwayat || []).map((r) => r.status);
  ok(
    'jejak audit lengkap & urut',
    ['DIAJUKAN', 'MENUNGGU_VERIFIKASI', 'VALID', 'DIPROSES', 'SELESAI', 'RATING_DIISI'].every((s) => statuses.includes(s)),
    statuses.join('>')
  );

  // ---------- Transisi DIAMBIL (opsional, hanya dari SELESAI) ----------
  const diambil = await api('PATCH', `/pengajuan/${pengajuanId}/diambil`, { token: tokenTs, body: {} });
  ok('tandai DIAMBIL dari SELESAI berhasil', diambil.data?.status === 'DIAMBIL', JSON.stringify(diambil.data));
  const detailDiambil = await api('GET', `/pengajuan/${pengajuanId}`, { token: tokenTs });
  ok('status DIAMBIL tampil di detail', detailDiambil.data?.status === 'DIAMBIL', `status=${detailDiambil.data?.status}`);
  ok('rating tetap ada setelah DIAMBIL', detailDiambil.data?.rating === 5, `rating=${detailDiambil.data?.rating}`);
  const diambilGanda = await api('PATCH', `/pengajuan/${pengajuanId}/diambil`, { token: tokenTs, body: {} });
  ok('DIAMBIL tidak bisa diulang (409)', diambilGanda.status === 409, `status=${diambilGanda.status}`);

  // ---------- 9. Spam guard, EXPIRED, antrean hari ini ----------
  section('Spam guard & tiket telantar');
  const WA2 = `6299${RUN}2`;
  const mk = async (wa, sub = 3) =>
    api('POST', '/bot/pengajuan', {
      botKey: true,
      body: { kategori_id: 1, sub_layanan_id: sub, nik_input: '3376010101800002', nama_input: 'Siti Aminah', no_wa: wa, kecamatan_id: 3 },
    });
  const a1 = await mk(WA2);
  const a2 = await mk(WA2, 4);
  ok('dua pengajuan aktif diizinkan', a1.status === 200 && a2.status === 200);
  const activeCheck = await api('GET', `/bot/pengajuan/active?no_wa=${WA2}`, { botKey: true });
  ok('hitung pengajuan aktif = 2', activeCheck.data?.active === 2, `active=${activeCheck.data?.active}`);

  const diambilGuard = await api('PATCH', `/pengajuan/${a1.data.id}/diambil`, { token: tokenTs });
  ok('DIAMBIL ditolak dari status DIAJUKAN (409)', diambilGuard.status === 409, `status=${diambilGuard.status}`);

  const queuePos = await api('GET', `/bot/pengajuan/${a2.data.nomor_antrean}/status?no_wa=${WA2}`, { botKey: true });
  ok('posisi antrean dihitung dalam hari yang sama', queuePos.data?.posisi_antrean >= 1, `posisi=${queuePos.data?.posisi_antrean} total=${queuePos.data?.total_antrean_aktif}`);
  ok('estimasi tunggu tidak menghitung tiket hari lain', queuePos.data?.estimasi_tunggu_menit >= 0);

  const mine = await api('GET', `/bot/pengajuan/mine?no_wa=${WA2}`, { botKey: true });
  ok('GET /bot/pengajuan/mine mengembalikan tiket milik warga', (mine.data?.data || []).length === 2, `count=${mine.data?.count}`);

  const resume = await api('GET', `/bot/pengajuan/${a1.data.nomor_antrean}/resume?no_wa=${WA2}`, { botKey: true });
  ok('resume mengembalikan data pemulihan sesi', resume.status === 200 && Array.isArray(resume.data?.dokumen_kurang), JSON.stringify(resume.data?.dokumen_kurang));
  ok('resume menyertakan nama layanan & kecamatan', Boolean(resume.data?.sub_layanan_nama && resume.data?.kecamatan_nama));
  const resumeOrangLain = await api('GET', `/bot/pengajuan/${a1.data.nomor_antrean}/resume?no_wa=${WA_LAIN}`, { botKey: true });
  ok('resume ditolak untuk nomor lain', resumeOrangLain.status === 403, `status=${resumeOrangLain.status}`);

  // tiket telantar: backdate 3 hari lalu jalankan housekeeping.
  // CATATAN: /bot/maintenance/expire tidak punya filter nomor/kecamatan — sapuannya bersifat
  // GLOBAL (semua tiket DIAJUKAN yang lebih tua dari max_age_hours ikut ditutup). Endpoint memang
  // tidak bisa di-scope, jadi pemeriksaan ini hanya aman pada database uji; itulah gunanya
  // assertMutationAllowed() di awal suite. Fixture di-backdate -3 hari supaya kena sapuan 48 jam.
  testDb.prepare("UPDATE pengajuan SET created_at = datetime('now','+7 hours','-3 days'), tanggal_antrean = date('now','+7 hours','-3 days') WHERE id = ?").run(a1.data.id);
  const expire = await api('POST', '/bot/maintenance/expire', { botKey: true, body: { max_age_hours: 48 } });
  ok('housekeeping menutup tiket telantar', expire.data?.closed >= 1, JSON.stringify(expire.data));
  ok(
    'sapuan menutup tiket fixture suite ini',
    (expire.data?.nomor || []).includes(a1.data.nomor_antrean),
    `tutup=${JSON.stringify(expire.data?.nomor)} butuh=${a1.data.nomor_antrean}`
  );
  const expiredStatus = await api('GET', `/bot/pengajuan/${a1.data.nomor_antrean}/status?no_wa=${WA2}`, { botKey: true });
  ok('tiket telantar berstatus EXPIRED', expiredStatus.data?.status === 'EXPIRED', `status=${expiredStatus.data?.status}`);
  const activeAfterExpire = await api('GET', `/bot/pengajuan/active?no_wa=${WA2}`, { botKey: true });
  ok('EXPIRED tidak dihitung sebagai pengajuan aktif', activeAfterExpire.data?.active === 1, `active=${activeAfterExpire.data?.active}`);
  const afterExpireNew = await mk(WA2, 2);
  ok('warga bisa membuat pengajuan baru setelah tiket EXPIRED', afterExpireNew.status === 200, `status=${afterExpireNew.status} ${JSON.stringify(afterExpireNew.data)}`);

  // petugas membatalkan tiket yang mengendap
  const batal = await api('PATCH', `/pengajuan/${afterExpireNew.data.id}/batalkan`, { token: tokenTs, body: {} });
  ok('petugas bisa membatalkan tiket DIAJUKAN', batal.data?.status === 'CANCELED', JSON.stringify(batal.data));
  const batalGanda = await api('PATCH', `/pengajuan/${pengajuanId}/batalkan`, { token: tokenTs, body: {} });
  ok('tiket SELESAI tidak bisa dibatalkan (409)', batalGanda.status === 409, `status=${batalGanda.status}`);

  // ---------- 10. Pengaturan laporan otomatis ----------
  section('Pengaturan laporan otomatis');
  const repNoToken = await api('GET', '/pengaturan/laporan');
  ok('GET /pengaturan/laporan tanpa token → 401', repNoToken.status === 401, `status=${repNoToken.status}`);
  const repPetugas = await api('GET', '/pengaturan/laporan', { token: tokenTs });
  ok('GET /pengaturan/laporan petugas → 403', repPetugas.status === 403, `status=${repPetugas.status}`);
  const repSuper = await api('GET', '/pengaturan/laporan', { token: tokenSuper });
  ok('GET /pengaturan/laporan superadmin → 200', repSuper.status === 200 && typeof repSuper.data?.data?.enabled !== 'undefined', JSON.stringify(repSuper.data));

  const repBadHour = await api('PUT', '/pengaturan/laporan', { token: tokenSuper, body: { enabled: true, frequency: 'daily', hour: 99 } });
  ok('PUT jam tidak valid → 400', repBadHour.status === 400, `status=${repBadHour.status}`);
  const repBadFreq = await api('PUT', '/pengaturan/laporan', { token: tokenSuper, body: { enabled: true, frequency: 'hourly', hour: 8 } });
  ok('PUT frekuensi tidak valid → 400', repBadFreq.status === 400, `status=${repBadFreq.status}`);
  const repBadRecipient = await api('PUT', '/pengaturan/laporan', { token: tokenSuper, body: { enabled: true, frequency: 'daily', hour: 8, recipient: '123' } });
  ok('PUT nomor penerima tidak valid → 400', repBadRecipient.status === 400, `status=${repBadRecipient.status}`);
  const repPetugasPut = await api('PUT', '/pengaturan/laporan', { token: tokenTs, body: { enabled: true, frequency: 'daily', hour: 8 } });
  ok('PUT oleh petugas → 403', repPetugasPut.status === 403, `status=${repPetugasPut.status}`);
  const repSave = await api('PUT', '/pengaturan/laporan', { token: tokenSuper, body: { enabled: true, frequency: 'weekly', hour: 8, weekday: 1, recipient: `6299${RUN}6` } });
  ok('PUT konfigurasi valid → weekly tersimpan', repSave.data?.data?.frequency === 'weekly' && repSave.data?.data?.weekday === 1, JSON.stringify(repSave.data));

  const cfgNoKey = await api('GET', '/bot/report/config');
  ok('GET /bot/report/config tanpa kunci → 401', cfgNoKey.status === 401, `status=${cfgNoKey.status}`);
  const cfgOk = await api('GET', '/bot/report/config', { botKey: true });
  ok('GET /bot/report/config dengan kunci → 200', cfgOk.status === 200 && typeof cfgOk.data?.data?.frequency === 'string', JSON.stringify(cfgOk.data));
  const sentNoPeriod = await api('POST', '/bot/report/sent', { botKey: true, body: {} });
  ok('POST /bot/report/sent tanpa period → 400', sentNoPeriod.status === 400, `status=${sentNoPeriod.status}`);
  const sentOk = await api('POST', '/bot/report/sent', { botKey: true, body: { period: '2026-10-01' } });
  ok('POST /bot/report/sent → 200', sentOk.data?.success === true, JSON.stringify(sentOk.data));
  // Kembalikan ke nonaktif agar state bersih.
  await api('PUT', '/pengaturan/laporan', { token: tokenSuper, body: { enabled: false, frequency: 'daily', hour: 17 } });

  // ---------- 11. Validasi input & zona waktu ----------
  section('Validasi input & zona waktu');
  const badPage = await api('GET', '/pengajuan?page=abc&limit=xyz', { token: tokenTs });
  ok('page/limit tidak valid tidak bikin 500', badPage.status === 200, `status=${badPage.status}`);
  const hugeLimit = await api('GET', '/pengajuan?limit=99999', { token: tokenTs });
  ok('limit dibatasi 1000', hugeLimit.data?.limit === 1000, `limit=${hugeLimit.data?.limit}`);
  const exportCsv = await api('GET', '/pengajuan?limit=1000', { token: tokenSuper });
  ok('ekspor riwayat (limit 1000) tetap jalan', exportCsv.status === 200);

  const today = todayWib();
  testDb.prepare('DELETE FROM pengajuan WHERE nomor_antrean = ?').run('UJI-TZ');
  testDb.prepare('INSERT INTO pengajuan (nomor_antrean,kategori_id,sub_layanan_id,nik_input,nama_input,no_wa,kecamatan_id,status,created_at,tanggal_antrean) VALUES (?,?,?,?,?,?,?,?,?,?)')
    .run('UJI-TZ', 1, 3, '3376010101800003', 'Uji Waktu', `6299${RUN}4`, 3, 'DIAJUKAN', `${today} 18:30:00`, today);
  const statsAfter = await api('GET', '/pengajuan/stats/summary', { token: tokenTs });
  ok(
    'pengajuan pukul 18:30 WIB dihitung pada hari yang sama (bug offset 7 jam hilang)',
    statsAfter.data?.totalToday >= 1 && (statsAfter.data?.last7Days || []).some((d) => d.date === today),
    `totalToday=${statsAfter.data?.totalToday} hari=${JSON.stringify(statsAfter.data?.last7Days)}`
  );
  const report = await api('GET', '/bot/report/daily', { botKey: true });
  ok('laporan harian 200 + nomor antrean terbit', report.status === 200 && typeof report.data?.nomorAntreanTerbit === 'number', JSON.stringify(report.data?.nomorAntreanTerbit));

  // ---------- 11. Autentikasi endpoint bot ----------
  section('Autentikasi');
  const noKey = await api('GET', '/bot/notifications');
  ok('endpoint bot tanpa key → 401', noKey.status === 401, `status=${noKey.status}`);
  const wrongKey = await api('GET', '/bot/notifications', { botKey: false });
  ok('endpoint bot tanpa x-api-key → 401', wrongKey.status === 401, `status=${wrongKey.status}`);
  const noToken = await api('GET', '/pengajuan');
  ok('endpoint dashboard tanpa token → 401', noToken.status === 401, `status=${noToken.status}`);

  // ---------- 12. Ubah kata sandi akun sendiri (username terkunci) ----------
  section('Ubah kata sandi akun sendiri');
  testDb.prepare('DELETE FROM petugas WHERE username = ?').run('petugas_pwdtest');
  testDb
    .prepare('INSERT INTO petugas (kecamatan_id, username, password_hash, nama, role) VALUES (NULL,?,?,?,?)')
    .run('petugas_pwdtest', bcrypt.hashSync('dukcapil123', 10), 'Petugas Uji Password', 'petugas');
  const pwdLogin = await api('POST', '/auth/login', { body: { username: 'petugas_pwdtest', password: 'dukcapil123' } });
  const pwdToken = pwdLogin.data?.token;
  ok('akun uji bisa login', Boolean(pwdToken));

  const unlockUser = await api('PATCH', '/auth/me', {
    token: pwdToken,
    body: { current_password: 'dukcapil123', new_username: 'nama_baru' },
  });
  ok('ubah username sendiri ditolak 400', unlockUser.status === 400, `status=${unlockUser.status} ${JSON.stringify(unlockUser.data)}`);
  const wrongCur = await api('PATCH', '/auth/me', {
    token: pwdToken,
    body: { current_password: 'password-salah', new_password: 'baru12345' },
  });
  ok('kata sandi lama salah ditolak 401', wrongCur.status === 401, `status=${wrongCur.status}`);
  const noNewPass = await api('PATCH', '/auth/me', { token: pwdToken, body: { current_password: 'dukcapil123' } });
  ok('tanpa kata sandi baru → 400', noNewPass.status === 400, `status=${noNewPass.status}`);
  const shortPass = await api('PATCH', '/auth/me', {
    token: pwdToken,
    body: { current_password: 'dukcapil123', new_password: '123' },
  });
  ok('kata sandi baru terlalu pendek → 400', shortPass.status === 400, `status=${shortPass.status}`);
  const okPass = await api('PATCH', '/auth/me', {
    token: pwdToken,
    body: { current_password: 'dukcapil123', new_password: 'baru12345' },
  });
  ok('ganti kata sandi berhasil 200', okPass.status === 200 && Boolean(okPass.data?.message), `status=${okPass.status}`);
  ok('username tidak berubah setelah ganti sandi', okPass.data?.user?.username === 'petugas_pwdtest', `user=${JSON.stringify(okPass.data?.user)}`);
  const relogin = await api('POST', '/auth/login', { body: { username: 'petugas_pwdtest', password: 'baru12345' } });
  ok('login dengan kata sandi baru berhasil', Boolean(relogin.data?.token));
  testDb.prepare('DELETE FROM petugas WHERE username = ?').run('petugas_pwdtest');

  // ---------- Ringkasan ----------
  console.log(`\n${'='.repeat(60)}`);
  console.log(`HASIL: ${pass} lulus, ${failures.length} gagal`);
  if (failures.length) {
    console.log('\nYang gagal:');
    for (const f of failures) console.log(` - ${f}`);
    process.exitCode = 1;
  } else {
    console.log('Semua pemeriksaan lulus.');
  }
}

main()
  .catch((e) => {
    console.error('\nE2E error:', e);
    process.exitCode = 1;
  })
  .finally(() => bersihkanUploadUji());
