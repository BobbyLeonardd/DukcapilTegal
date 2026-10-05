// Regression test: sesi TIDAK boleh nyangkut di step 'pilih_jenis_dokumen' setelah warga memilih
// jenis dokumen. Dulu step lupa direset, sehingga dokumen BERIKUTNYA masuk ke handler pilih-dokumen
// tanpa berkas tertunda → warga dapat "File tidak ditemukan" padahal kirimannya benar (harus kirim
// ulang dua kali). Test ini mengunci transisi step itu.
//
// Jalankan: node tests/bot-upload-step.mjs
// Tidak butuh backend sungguhan — upload diarahkan ke server tiruan lokal.

import { createServer } from 'node:http';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { assertMutationAllowed } from './lib/guard.mjs';

// PENGAMAN: suite ini hanya menulis sesi sementara, tetapi tetap dijaga seperti suite lain
// (rantai `npm test` memakai database uji) — jalankan hanya pada database uji atau paksa
// dengan E2E_ALLOW_MUTATION=1.
await assertMutationAllowed('bot-upload-step');

// Server tiruan: terima POST dokumen dan balas JSON sukses.
const server = createServer((req, res) => {
  req.resume();
  req.on('end', () => {
    res.setHeader('Content-Type', 'application/json');
    res.end(JSON.stringify({ ok: true }));
  });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;

const SESSION_DIR = mkdtempSync(join(tmpdir(), 'dukcapil-step-'));
process.env.BACKEND_API_URL = `http://127.0.0.1:${port}/api`;
process.env.BOT_API_KEY = 'test-key';
process.env.BOT_CONVERSATION_DIR = SESSION_DIR;

const { handleMessage } = await import(new URL('../wa-bot/src/handlers/message.js', import.meta.url).href);
const { getSession, updateSession } = await import(new URL('../wa-bot/src/handlers/session.js', import.meta.url).href);

let pass = 0;
const failures = [];
function ok(name, cond, extra = '') {
  if (cond) { pass += 1; console.log(`  OK   ${name}`); }
  else { failures.push(`${name} ${extra}`.trim()); console.log(`  FAIL ${name} ${extra}`.trim()); }
}

function makeSock(jid) {
  const sent = [];
  return {
    sent,
    async sendMessage(_j, content) { sent.push(content); return { key: { id: `m${sent.length}` } }; },
    last() { return sent[sent.length - 1]?.text || ''; },
    all() { return sent.map((c) => c.text || '').join('\n'); },
  };
}

const msg = (jid, extra) => ({
  key: { remoteJid: jid, fromMe: false, id: `in-${Math.random()}` },
  message: extra,
  pushName: 'Warga Uji',
});

// --- Skenario 1: pilih jenis dokumen lewat picker → step HARUS kembali ke upload_dokumen ---
{
  // JID memakai awalan 6299 yang sengaja palsu (bukan nomor seluler yang dipakai); suite ini
  // memakai server tiruan sehingga tidak ada pesan yang keluar, bentuknya tetap sah sebagai JID.
  const jid = '629900000001@s.whatsapp.net';
  const sock = makeSock(jid);
  const filepath = join(tmpdir(), `pending-${Date.now()}.jpg`);
  writeFileSync(filepath, 'dummy');

  updateSession(jid, {
    step: 'pilih_jenis_dokumen',
    pengajuan_id: 1,
    nomor_antrean: 'TS-1',
    persyaratan: ['Kartu Keluarga', 'KTP-el pemohon'],
    uploaded_docs: [],
    _pendingUpload: { filepath, mimetype: 'image/jpeg' },
  });

  await handleMessage(sock, msg(jid, { conversation: '1' }));

  const s = getSession(jid);
  ok('setelah pilih jenis dokumen, step kembali ke upload_dokumen', s.step === 'upload_dokumen', `step=${s.step}`);
  ok('dokumen yang dipilih tersimpan sebagai label benar', s.uploaded_docs.includes('Kartu Keluarga'), JSON.stringify(s.uploaded_docs));
  ok('warga diberi tahu sisa dokumen', /Dokumen diterima: Kartu Keluarga/i.test(sock.all()), sock.last().slice(0, 80));
}

// --- Skenario 2: step tertinggal di picker TANPA berkas tertunda + kirim dokumen → jangan "File tidak ditemukan" ---
{
  const jid = '629900000002@s.whatsapp.net';
  const sock = makeSock(jid);
  updateSession(jid, {
    step: 'pilih_jenis_dokumen',
    pengajuan_id: 2,
    nomor_antrean: 'TS-2',
    persyaratan: ['KTP-el pemohon'],
    uploaded_docs: [],
    _pendingUpload: undefined,
  });

  await handleMessage(sock, msg(jid, { imageMessage: { mimetype: 'image/jpeg', fileLength: 1000 } }));
  ok('dokumen baru tidak dijawab "File tidak ditemukan"', !/File tidak ditemukan/i.test(sock.all()), sock.last().slice(0, 80));
}

server.close();
rmSync(SESSION_DIR, { recursive: true, force: true });

console.log(`\nHASIL: ${pass} lulus, ${failures.length} gagal`);
if (failures.length) {
  console.log('Gagal:');
  for (const f of failures) console.log(`  - ${f}`);
  process.exitCode = 1;
}
