// Unit test for wa-bot/src/services/lid-map.js
//
// WhatsApp privacy delivers 1:1 messages from a LID (anonymous) identity instead of the
// phone number. The bot must store the real phone number for `no_wa`, learn it from the
// message key (`msg.key.senderPn`), and remember it across restarts.
//
// No backend needed. Run: node tests/lid-map.mjs

import { mkdtempSync, readFileSync, rmSync, existsSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

const dir = mkdtempSync(join(tmpdir(), 'lid-map-test-'));
process.env.BOT_LID_MAP_FILE = join(dir, 'lid-map.json');

const MODULE_URL = '../wa-bot/src/services/lid-map.js';
const load = (bust) => import(new URL(`${MODULE_URL}${bust ? `?v=${bust}` : ''}`, import.meta.url).href);

const { rememberLidPn, resolveWargaNo, canonicalWaId, isPhoneNumber } = await load();

const LID = '197946905739497';
const PN = '6299000000123';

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

console.log('Menguji lid-map.js\n');

// --- isPhoneNumber: a deliverable WhatsApp number (Indonesian) starts with 62 ---
ok('PN 62... dikenali sebagai nomor HP', isPhoneNumber(PN) === true);
ok('LID mentah bukan nomor HP', isPhoneNumber(LID) === false);
ok('nomor berawalan 0 bukan format JID', isPhoneNumber('0899000000123') === false);
ok('string kosong bukan nomor HP', isPhoneNumber('') === false);

// --- Plain @s.whatsapp.net JID resolves to its numeric part ---
ok('JID @s.whatsapp.net → nomor', resolveWargaNo(`${PN}@s.whatsapp.net`) === PN);

// --- Unknown LID falls back to the raw LID (ownership stays consistent) ---
ok('LID belum dipetakan → fallback LID', resolveWargaNo(`${LID}@lid`) === LID);

// --- Learning the PN ---
ok('rememberLidPn mengembalikan true saat mapping baru', rememberLidPn(`${LID}@lid`, `${PN}@s.whatsapp.net`) === true);
ok('LID terpetakan → nomor HP asli', resolveWargaNo(`${LID}@lid`) === PN);

// --- Persistence across a "restart" (fresh module instance reads the saved file) ---
ok('mapping disimpan ke berkas', existsSync(process.env.BOT_LID_MAP_FILE));
const fresh = await load('restart');
const freshResolved = fresh.resolveWargaNo(`${LID}@lid`);
ok('mapping bertahan setelah restart', freshResolved === PN, `got=${freshResolved}`);

// --- senderPn eksplisit dari message key: diprioritaskan canonicalWaId TANPA menyimpan ---
const LID2 = '123456789012345';
const PN2 = '628111222333';
ok('canonicalWaId: senderPn eksplisit diprioritaskan', canonicalWaId(`${LID2}@lid`, `${PN2}@s.whatsapp.net`) === PN2);
ok('canonicalWaId: @s.whatsapp.net → nomor', canonicalWaId(`${PN}@s.whatsapp.net`) === PN);
ok('canonicalWaId: LID belum dipetakan → fallback LID', canonicalWaId(`${LID2}@lid`) === LID2);
ok('canonicalWaId tidak menyimpan mapping sendiri', resolveWargaNo(`${LID2}@lid`) === LID2);

// --- rememberLidPn-lah yang menyimpan (dipanggil eksplisit oleh handler pesan) ---
ok('rememberLidPn menyimpan mapping LID2', rememberLidPn(`${LID2}@lid`, `${PN2}@s.whatsapp.net`) === true);
ok('setelah disimpan, resolveWargaNo → PN2', resolveWargaNo(`${LID2}@lid`) === PN2);

// --- A repeated identical mapping is not reported as new ---
ok('mapping sama tidak dilaporkan baru', rememberLidPn(`${LID}@lid`, `${PN}@s.whatsapp.net`) === false);

const saved = JSON.parse(readFileSync(process.env.BOT_LID_MAP_FILE, 'utf8'));
ok('berkas mapping berisi pasangan LID→PN', saved[LID] === PN && saved[LID2] === PN2, JSON.stringify(saved));

rmSync(dir, { recursive: true, force: true });

console.log(`\nHASIL: ${pass} lulus, ${failures.length} gagal`);
if (failures.length) {
  for (const f of failures) console.log(`  - ${f}`);
  process.exitCode = 1;
}
