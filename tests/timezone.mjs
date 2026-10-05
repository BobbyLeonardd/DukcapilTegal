// Pengunci zona waktu: proyek WAJIB memakai WIB (Asia/Jakarta) di mana pun dijalankan.
// Skrip ini MENJALANKAN proses anak dengan TZ host yang "salah" (UTC dan America/New_York)
// lalu memeriksa bahwa backend tetap menghasilkan tanggal & jam WIB. Jadi kalau ada yang
// menghapus paksaan TZ di kode, tes ini gagal — bukan sekadar catatan di dokumentasi.
//
// Jalankan dari mana saja: node tests/timezone.mjs

import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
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
const BACKEND = join(PROJECT, 'backend');
const BOT = join(PROJECT, 'wa-bot');

// Proses anak memanggil initDb() (dedupe + schema + DROP) — arahkan ke database sementara
// supaya database asli tidak tersentuh. Nama berkas memuat "test" supaya pengaman
// assertMutationAllowed mengenali database uji.
const DIR_DB_UJI = mkdtempSync(join(tmpdir(), 'timezone-test-'));
process.env.DB_PATH = join(DIR_DB_UJI, 'timezone-test.db');
process.on('exit', () => rmSync(DIR_DB_UJI, { recursive: true, force: true }));
await assertMutationAllowed('timezone');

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

// Cuplikan yang menanyakan hal yang sama seperti kode produksi: tanggal & jam lokal
// menurut mesin dan menurut SQLite setelah db/index.js dipaksa WIB.
const SNIPPET_BACKEND = `
process.env.TZ = ${JSON.stringify('__TZ__')};
const { initDb, getDb } = await import('./src/db/index.js');
initDb();
const db = getDb();
const sqlite = db.prepare("SELECT date('now','+7 hours') d, datetime('now','+7 hours') dt").get();
const d = new Date();
console.log('##TZ##' + JSON.stringify({
  tz: process.env.TZ,
  sqliteDate: sqlite.d,
  sqliteHour: Number(sqlite.dt.slice(11, 13)),
  jsDate: [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-'),
  jam: d.getHours(),
  offset: -d.getTimezoneOffset() / 60,
}));
`;

// Bot tidak diimpor langsung (impor akan menyalakan koneksi WhatsApp). Sebagai gantinya,
// penetapan TZ dibaca dari berkas aslinya lalu dijalankan — jadi yang diuji tetap kode produksi.
const SNIPPET_BOT = `
import { readFileSync } from 'node:fs';
process.env.TZ = ${JSON.stringify('__TZ__')};
const src = readFileSync('./src/index.js', 'utf8');
const cocok = src.match(/process\\.env\\.TZ\\s*=\\s*'([^']+)'/);
if (!cocok) {
  console.log('##TZ##' + JSON.stringify({ gagal: 'penetapan TZ tidak ditemukan di wa-bot/src/index.js' }));
} else {
  process.env.TZ = cocok[1];
  const d = new Date();
  console.log('##TZ##' + JSON.stringify({
    tz: process.env.TZ,
    jsDate: [d.getFullYear(), String(d.getMonth() + 1).padStart(2, '0'), String(d.getDate()).padStart(2, '0')].join('-'),
    offset: -d.getTimezoneOffset() / 60,
  }));
}
`;

function jalankan(cwd, snippet, tzAwal) {
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', snippet.replace('__TZ__', tzAwal)], {
    cwd,
    encoding: 'utf8',
    timeout: 60000,
  });
  if (r.status !== 0) return { gagal: (r.stderr || '').split('\n').slice(0, 3).join(' | ') };
  const bertanda = (r.stdout || '')
    .split('\n')
    .filter((l) => l.startsWith('##TZ##'))
    .pop();
  if (!bertanda) return { gagal: `tidak ada keluaran bertanda; keluaran: ${(r.stdout || '').trim().split('\n').slice(-2).join(' | ')}` };
  try {
    return JSON.parse(bertanda.slice('##TZ##'.length));
  } catch {
    return { gagal: `keluaran tidak bisa dibaca: ${bertanda}` };
  }
}

// Waktu WIB yang benar menurut Node, apa pun TZ host, dipakai sebagai acuan.
// formatToParts dipakai supaya tanggal & jam terbaca pasti (bukan potong string).
function wibSekarang() {
  const bagian = Object.fromEntries(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Jakarta',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      hour12: false,
    })
      .formatToParts(new Date())
      .map((b) => [b.type, b.value])
  );
  const jam = Number(bagian.hour === '24' ? '0' : bagian.hour);
  return { tanggal: `${bagian.year}-${bagian.month}-${bagian.day}`, jam };
}
const acuanWib = wibSekarang();
const tanggalAcuan = acuanWib.tanggal;
const jamAcuan = acuanWib.jam;

console.log('=== Zona waktu: proses dipaksa WIB walau host zona lain ===');
for (const tzHost of ['UTC', 'America/New_York', 'Europe/London']) {
  const hasil = jalankan(BACKEND, SNIPPET_BACKEND, tzHost);
  ok(
    `backend di host TZ=${tzHost} → TZ proses jadi Asia/Jakarta`,
    hasil.tz === 'Asia/Jakarta',
    `tz=${hasil.tz} ${hasil.gagal || ''}`
  );
  if (hasil.tz !== 'Asia/Jakarta') continue;
  ok(
    `backend di host TZ=${tzHost} → offset +7 jam`,
    hasil.offset === 7,
    `offset=${hasil.offset}`
  );
  // Tengah malam WIB bisa lewat di sela-sela jalannya suite (proses anak butuh waktu),
  // jadi acuan dibaca ulang SAAT pemeriksaan: hasil anak boleh cocok dengan acuan awal
  // maupun acuan terbaru — pemeriksaan tetap ketat terhadap selisih lebih dari satu jam.
  const acuanBaru = wibSekarang();
  const tanggalSah = (t) => t === tanggalAcuan || t === acuanBaru.tanggal;
  const jamSah = (j) => Math.abs(j - jamAcuan) <= 1 || Math.abs(j - acuanBaru.jam) <= 1;
  ok(
    `backend di host TZ=${tzHost} → tanggal WIB benar (${tanggalAcuan})`,
    tanggalSah(hasil.sqliteDate) && tanggalSah(hasil.jsDate),
    `sqlite=${hasil.sqliteDate} js=${hasil.jsDate} acuan=${tanggalAcuan}/${acuanBaru.tanggal}`
  );
  ok(
    `backend di host TZ=${tzHost} → jam WIB ≈ ${jamAcuan} (selisih ≤ 1)`,
    jamSah(hasil.sqliteHour) && jamSah(hasil.jam),
    `sqlite=${hasil.sqliteHour} js=${hasil.jam} acuan=${jamAcuan}/${acuanBaru.jam}`
  );
  // Perbedaan paling berbahaya: UTC dan WIB sering beda HARI, bukan cuma jam.
  ok(
    `backend di host TZ=${tzHost} → SQLite & JS tidak beda zona satu sama lain`,
    hasil.sqliteDate === hasil.jsDate,
    `sqlite=${hasil.sqliteDate} js=${hasil.jsDate}`
  );
}

console.log('\n=== WA bot juga dipaksa WIB ===');
for (const tzHost of ['UTC', 'Asia/Makassar']) {
  const hasil = jalankan(BOT, SNIPPET_BOT, tzHost);
  const acuanBaru = wibSekarang();
  ok(`wa-bot di host TZ=${tzHost} → offset +7 jam`, hasil.offset === 7, `offset=${hasil.offset} ${hasil.gagal || ''}`);
  ok(
    `wa-bot di host TZ=${tzHost} → tanggal WIB benar`,
    hasil.jsDate === tanggalAcuan || hasil.jsDate === acuanBaru.tanggal,
    `js=${hasil.jsDate} acuan=${tanggalAcuan}/${acuanBaru.tanggal}`
  );
}

console.log('\n=== Jadwal laporan harian memakai jam Jakarta ===');
{
  const src = readFileSync(join(BOT, 'src', 'index.js'), 'utf8');
  ok(
    'pemeriksaan jam laporan memakai timeZone Asia/Jakarta',
    /toLocaleString\('en-US',\s*\{\s*timeZone:\s*'Asia\/Jakarta'\s*\}\)/.test(src),
    ''
  );
  ok('TZ dipaksa (bukan `process.env.TZ || ...`) di wa-bot', /process\.env\.TZ = 'Asia\/Jakarta'/.test(src), '');
  const srcBackend = readFileSync(join(BACKEND, 'src', 'db', 'index.js'), 'utf8');
  ok('TZ dipaksa (bukan `process.env.TZ || ...`) di backend', /process\.env\.TZ = 'Asia\/Jakarta'/.test(srcBackend), '');
  const srcIdx = readFileSync(join(BACKEND, 'src', 'index.js'), 'utf8');
  ok('TZ dipaksa di titik masuk backend', /process\.env\.TZ = 'Asia\/Jakarta'/.test(srcIdx), '');
}

console.log(`\n${'='.repeat(60)}`);
console.log(`HASIL ZONA WAKTU: ${pass} lulus, ${failures.length} gagal`);
if (failures.length) {
  console.log('\nGagal:');
  for (const f of failures) console.log(`  - ${f}`);
  process.exitCode = 1;
} else {
  console.log('WIB terkunci: berlaku juga di laptop/VPS yang bukan zona Jakarta.');
}
