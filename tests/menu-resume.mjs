// Regression test: catatan pengajuan menggantung saat memperbaiki sesi bot yang hilang.
//
// Kasus yang dikunci:
//   * sesi bot kosong (bot sempat restart) padahal tiket warga masih DIAJUKAN di server
//     -> bot harus memberi tahu nomornya + cara melanjutkan (LANJUT)
//   * tiket INVALID (dokumen ditolak) -> diarahkan ULANG, bukan LANJUT
//   * tidak ada tiket menggantung -> menu tampil bersih tanpa catatan
//   * sesi masih menyimpan pengajuan berjalan -> catatan dari sesi, tanpa panggilan backend
//   * backend mati -> menu tetap tampil, tanpa catatan, tidak menebak
//   * endpoint daftar pengajuan menggantung -> dipotong ~3 detik, bukan timeout bawaan 15 s
//   * pengambilan catatan berjalan PARALEL dengan menu (tidak menambah waktu tunggu)
//
// Berjalan sendiri dengan backend tiruan di dalam proses — tidak menyentuh database produksi.

import { createServer } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

let rows = [];
let mode = 'normal'; // normal | mine-hangs | slow-all
let slowAll = 2000;

const server = createServer((req, res) => {
  req.resume();
  const balas = () => {
    if (/\/pengajuan\/mine/.test(req.url)) {
      if (mode === 'mine-hangs') return; // sengaja tidak pernah dijawab
      res.setHeader('Content-Type', 'application/json');
      return res.end(JSON.stringify({ data: rows, count: rows.length, max: 2 }));
    }
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ ok: true, data: [] }));
  };
  req.on('end', () => {
    if (mode === 'slow-all') setTimeout(balas, slowAll);
    else balas();
  });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;

const DIR = mkdtempSync(join(tmpdir(), 'menu-resume-'));
process.env.BACKEND_API_URL = `http://127.0.0.1:${port}/api`;
process.env.BOT_API_KEY = 'test-key';
process.env.BOT_CONVERSATION_DIR = DIR;
process.env.BOT_LID_MAP_FILE = join(DIR, 'lid.json');

const { handleMessage } = await import('../wa-bot/src/handlers/message.js');
const { updateSession, getSession } = await import('../wa-bot/src/handlers/session.js');

let pass = 0;
const failures = [];
const ok = (name, cond, extra = '') => {
  if (cond) { pass += 1; console.log(`  OK   ${name}`); }
  else { failures.push(name); console.log(`  FAIL ${name}  ${String(extra).slice(0, 160)}`); }
};
const sock = { out: [], async sendMessage(_j, c) { sock.out.push(c.text || ''); return { key: { id: '1' } }; } };
const msg = (jid, t) => ({ key: { remoteJid: jid, fromMe: false, id: `i${Math.random()}` }, message: { conversation: t }, pushName: 'W' });
const cetak = (jid, t) => { sock.out.length = 0; return handleMessage(sock, msg(jid, t)).then(() => sock.out.join('\n')); };

// ---------- A: sesi kosong, tiket DIAJUKAN menggantung ----------
console.log('\n--- A: sesi bot hilang, tiket DIAJUKAN masih ada ---');
{
  mode = 'normal';
  const jid = '6281200000011@s.whatsapp.net';
  updateSession(jid, { step: 'idle', pengajuan_id: null });
  rows = [{ nomor_antrean: 'TS-701', status: 'DIAJUKAN' }, { nomor_antrean: 'TS-700', status: 'SELESAI' }];
  const out = await cetak(jid, 'MENU');
  ok('menu tetap tampil', /Pilih lokasi pelayanan/.test(out));
  ok('ada catatan pengajuan belum selesai', /masih punya pengajuan yang belum selesai/i.test(out));
  ok('menyebut nomor tiket DIAJUKAN', /TS-701/.test(out));
  ok('mengarahkan LANJUT untuk DIAJUKAN', /\*LANJUT\* TS-701/.test(out));
  ok('tiket SELESAI tidak dianggap menggantung', !/\*LANJUT\* TS-700/.test(out));
  ok('step berlanjut ke pilih_kecamatan', getSession(jid).step === 'pilih_kecamatan', getSession(jid).step);
}

// ---------- B: tiket INVALID -> ULANG ----------
console.log('\n--- B: tiket INVALID (dokumen ditolak) ---');
{
  const jid = '6281200000012@s.whatsapp.net';
  updateSession(jid, { step: 'idle', pengajuan_id: null });
  rows = [{ nomor_antrean: 'MPP-702', status: 'INVALID' }];
  const out = await cetak(jid, 'MENU');
  ok('ada catatan', /masih punya pengajuan yang belum selesai/i.test(out));
  ok('mengarahkan ULANG untuk INVALID', /\*ULANG\* MPP-702/.test(out));
  ok('tidak salah mengarahkan ke LANJUT', !/\*LANJUT\* MPP-702/.test(out));
}

// ---------- C: tidak ada tiket menggantung -> menu bersih ----------
console.log('\n--- C: tidak ada tiket menggantung ---');
{
  const jid = '6281200000013@s.whatsapp.net';
  updateSession(jid, { step: 'idle', pengajuan_id: null });
  rows = [{ nomor_antrean: 'TS-703', status: 'SELESAI' }];
  const out = await cetak(jid, 'MENU');
  ok('menu tetap tampil', /Pilih lokasi pelayanan/.test(out));
  ok('tanpa catatan', !/masih punya pengajuan/i.test(out));
}

// ---------- D: sesi masih menyimpan pengajuan berjalan ----------
console.log('\n--- D: sesi masih menyimpan pengajuan berjalan ---');
{
  const jid = '6281200000014@s.whatsapp.net';
  rows = []; // backend kosong: catatan harus datang dari sesi
  updateSession(jid, {
    step: 'upload_dokumen', pengajuan_id: 705, nomor_antrean: 'TS-705',
    persyaratan: ['Kartu Keluarga'], uploaded_docs: [],
  });
  const out = await cetak(jid, 'MENU');
  ok('catatan dari sesi muncul', /masih berjalan/i.test(out));
  ok('mengarahkan LANJUT dengan nomor sesi', /\*LANJUT\* TS-705/.test(out));
}

// ---------- E: backend mati -> menu tetap tampil, tidak menebak ----------
console.log('\n--- E: backend mati ---');
{
  const jid = '6281200000015@s.whatsapp.net';
  updateSession(jid, { step: 'idle', pengajuan_id: null });
  const simpan = process.env.BACKEND_API_URL;
  process.env.BACKEND_API_URL = 'http://127.0.0.1:9/api'; // port tertutup
  const mulai = Date.now();
  const out = await cetak(jid, 'MENU');
  const ms = Date.now() - mulai;
  process.env.BACKEND_API_URL = simpan;
  ok('menu tetap tampil', /Pilih lokasi pelayanan/.test(out));
  ok('tanpa catatan', !/masih punya pengajuan/i.test(out));
  ok('tidak menunggu lama', ms < 6000, `${ms} ms`);
}

// ---------- F: endpoint daftar pengajuan menggantung -> dipotong ~3 detik ----------
console.log('\n--- F: endpoint daftar pengajuan menggantung ---');
{
  mode = 'mine-hangs'; // menu (daftar lokasi) tetap cepat; hanya /pengajuan/mine yang diam
  const jid = '6281200000016@s.whatsapp.net';
  updateSession(jid, { step: 'idle', pengajuan_id: null });
  const mulai = Date.now();
  const out = await cetak(jid, 'MENU');
  const ms = Date.now() - mulai;
  console.log(`  waktu balas: ${ms} ms`);
  ok('menu tetap tampil', /Pilih lokasi pelayanan/.test(out));
  ok('tanpa catatan (tidak menebak)', !/masih punya pengajuan/i.test(out));
  ok('dipotong ~3 detik, bukan timeout bawaan', ms >= 2500 && ms < 6000, `${ms} ms`);
  mode = 'normal';
}

// ---------- G: backend lambat -> catatan paralel, bukan berurutan ----------
console.log('\n--- G: backend lambat (2 detik) — catatan harus paralel ---');
{
  mode = 'slow-all';
  const jidBase = '6281200000017@s.whatsapp.net';
  updateSession(jidBase, {
    step: 'upload_dokumen', pengajuan_id: 706, nomor_antrean: 'TS-706',
    persyaratan: ['Kartu Keluarga'], uploaded_docs: [],
  });
  let m = Date.now();
  await cetak(jidBase, 'MENU'); // catatan dari sesi: tanpa panggilan backend tambahan
  const tBase = Date.now() - m;

  const jid = '6281200000018@s.whatsapp.net';
  updateSession(jid, { step: 'idle', pengajuan_id: null });
  m = Date.now();
  await cetak(jid, 'MENU'); // catatan dari backend, berjalan paralel dengan menu
  const ms = Date.now() - m;
  const delta = ms - tBase;
  console.log(`  baseline ${tBase} ms, dengan catatan ${ms} ms (delta ${delta} ms)`);
  ok('catatan paralel (delta < 800 ms)', delta < 800, `delta ${delta} ms`);
  mode = 'normal';
}

server.close();
rmSync(DIR, { recursive: true, force: true });

console.log(`\nHASIL CATATAN MENU: ${pass} lulus, ${failures.length} gagal`);
if (failures.length) {
  for (const f of failures) console.log('  -', f);
  process.exitCode = 1;
}