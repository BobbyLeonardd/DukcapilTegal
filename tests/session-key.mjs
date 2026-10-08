// Unit test untuk kunci sesi KANONIK (wa-bot/src/handlers/session.js) — inti perbaikan rating LID.
//
// Memastikan sesi warga yang sama TIDAK terpecah antara JID @lid dan nomor HP: keduanya harus
// menunjuk state yang sama, sehingga balasan rating dari pengguna mode privasi tidak dibuang.
// Memakai direktori sementara — tidak menyentuh data asli.
//
// Jalankan: node tests/session-key.mjs

import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

const dir = mkdtempSync(join(tmpdir(), 'session-key-test-'));
process.env.BOT_CONVERSATION_DIR = join(dir, 'conversations');
process.env.BOT_LID_MAP_FILE = join(dir, 'lid-map.json');

const lid = await import(new URL('../wa-bot/src/services/lid-map.js', import.meta.url).href);
const sess = await import(new URL('../wa-bot/src/handlers/session.js', import.meta.url).href);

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

const LID = '197946905739497';
const PN = '6299000000123';
const lidJid = `${LID}@lid`;
const pnJid = `${PN}@s.whatsapp.net`;

console.log('Menguji kunci sesi kanonik (session.js)\n');

lid.rememberLidPn(lidJid, pnJid);

// Set state lewat @lid, baca lewat nomor HP — harus state yang sama.
sess.updateSession(lidJid, { step: 'await_rating', awaiting_rating: 42 });
ok('sesi @lid dan nomor HP menunjuk state yang sama', sess.getSession(pnJid).awaiting_rating === 42);
ok('reset lewat nomor HP menghapus state yang sama', (sess.resetSession(pnJid), sess.getSession(lidJid).awaiting_rating === null));

// Set lewat nomor HP (jalur poller), baca lewat @lid (jalur pesan masuk).
sess.updateSession(pnJid, { step: 'upload_dokumen', pengajuan_id: 7 });
ok('state dari jalur nomor HP terbaca lewat @lid', sess.getSession(lidJid).pengajuan_id === 7);

// LID yang belum dipetakan tetap punya sesi terpisah (fallback LID mentah).
const LID2 = '123456789012345';
sess.updateSession(`${LID2}@lid`, { step: 'input_nik' });
ok('LID belum dipetakan tetap punya sesi sendiri', sess.getSession(`${LID2}@lid`).step === 'input_nik');

rmSync(dir, { recursive: true, force: true });

console.log(`\nHASIL: ${pass} lulus, ${failures.length} gagal`);
if (failures.length) {
  for (const f of failures) console.log(`  - ${f}`);
  process.exitCode = 1;
}
