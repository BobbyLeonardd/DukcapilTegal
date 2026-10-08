// Regression test: alur akhir pengajuan lewat WhatsApp.
//
// Mengunci tiga perilaku yang pernah rusak / diminta berubah:
//   1. Saat SELURUH dokumen wajib sudah diterima, bot HANYA menawarkan SELESAI —
//      tidak menawarkan MENU (warga jadi bingung dan mengetik MENU padahal harus SELESAI).
//   2. Setelah SELESAI, pesan sukses memuat keterangan + navigasi (STATUS, ANTREAN, MENU).
//   3. Warga yang tidak sengaja mengetik MENU di tengah unggah dokumen tetap melihat menu,
//      TAPI diberi tahu pengajuannya masih tersimpan + nomornya, sehingga cukup mengetik
//      LANJUT <nomor> untuk melanjutkan tanpa mengulang dari nol.
//
// Jalankan: node tests/completion-flow.mjs
// Tidak butuh backend sungguhan — upload & resume diarahkan ke server tiruan lokal.

import { createServer } from 'node:http';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// Server tiruan: POST dokumen → sukses; GET resume → memulihkan tiket.
const server = createServer((req, res) => {
  req.resume();
  req.on('end', () => {
    res.setHeader('Content-Type', 'application/json');
    if (/\/resume(\?|$)/.test(req.url)) {
      return res.end(JSON.stringify({
        id: 301, nomor_antrean: 'TS-301',
        kecamatan_id: 3, kecamatan_nama: 'Tegal Selatan',
        kategori_id: 1, kategori_nama: 'Kartu Keluarga',
        sub_layanan_id: 1, sub_layanan_nama: 'KK Baru',
        persyaratan: ['Kartu Keluarga', 'KTP-el pemohon'],
        dokumen_terkirim: ['Kartu Keluarga'],
        dokumen_kurang: ['KTP-el pemohon'],
        catatan_petugas: null,
      }));
    }
    res.end(JSON.stringify({ ok: true }));
  });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;

const SESSION_DIR = mkdtempSync(join(tmpdir(), 'dukcapil-completion-'));
process.env.BACKEND_API_URL = `http://127.0.0.1:${port}/api`;
process.env.BOT_API_KEY = 'test-key';
process.env.BOT_CONVERSATION_DIR = SESSION_DIR;
process.env.BOT_LID_MAP_FILE = join(SESSION_DIR, 'lid.json');

const { handleMessage } = await import(new URL('../wa-bot/src/handlers/message.js', import.meta.url).href);
const { updateSession, getSession } = await import(new URL('../wa-bot/src/handlers/session.js', import.meta.url).href);

let pass = 0;
const failures = [];
const ok = (name, cond, extra = '') => {
  if (cond) { pass += 1; console.log(`  OK   ${name}`); }
  else { failures.push(`${name}${extra ? ` — ${String(extra).slice(0, 140)}` : ''}`); console.log(`  FAIL ${name}  ${String(extra).slice(0, 140)}`); }
};
const section = (t) => console.log(`\n=== ${t} ===`);

function makeSock() {
  const sent = [];
  return {
    sent,
    async sendMessage(_j, c) { sent.push(c); return { key: { id: `m${sent.length}` } }; },
    last() { return sent[sent.length - 1]?.text || ''; },
    all() { return sent.map((c) => c.text || '').join('\n'); },
  };
}
const msg = (jid, extra) => ({
  key: { remoteJid: jid, fromMe: false, id: `in-${Math.random()}` },
  message: extra, pushName: 'Warga Uji',
});
const pendingFile = () => {
  const p = join(tmpdir(), `pending-${Date.now()}-${Math.random()}.jpg`);
  writeFileSync(p, 'dummy');
  return p;
};

// ---------------------------------------------------------------- 1
section('Dokumen terakhir diterima → hanya SELESAI');
{
  const jid = '629900000401@s.whatsapp.net';
  const sock = makeSock();
  updateSession(jid, {
    step: 'pilih_jenis_dokumen', pengajuan_id: 301, nomor_antrean: 'TS-301',
    kecamatan_nama: 'Tegal Selatan', kategori_nama: 'Kartu Keluarga', sub_layanan_nama: 'KK Baru',
    persyaratan: ['Kartu Keluarga'], uploaded_docs: [],
    _pendingUpload: { filepath: pendingFile(), mimetype: 'image/jpeg' },
  });
  await handleMessage(sock, msg(jid, { conversation: '1' }));
  const out = sock.last();
  ok('konfirmasi dokumen diterima', /Dokumen diterima: Kartu Keluarga/i.test(out), out);
  ok('menyebut semua dokumen sudah lengkap', /sudah lengkap/i.test(out), out);
  ok('menawarkan SELESAI', /\*SELESAI\*/.test(out), out);
  ok('TIDAK menawarkan MENU di titik ini', !/\*MENU\*/.test(out), out);

  // ---------------------------------------------------------------- 2
  section('Setelah SELESAI → keterangan + navigasi menu');
  sock.sent.length = 0;
  await handleMessage(sock, msg(jid, { conversation: 'SELESAI' }));
  const done = sock.last();
  ok('pengajuan berhasil dikirim', /berhasil dikirim/i.test(done), done);
  ok('status MENUNGGU VERIFIKASI', /MENUNGGU VERIFIKASI/i.test(done), done);
  ok('nomor antrean tercantum', /TS-301/.test(done), done);
  ok('navigasi STATUS tersedia', /\*STATUS\* TS-301/.test(done), done);
  ok('navigasi MENU tersedia setelah selesai', /\*MENU\*/.test(done), done);
  ok('sesi direset setelah finalisasi', getSession(jid).step === 'idle', getSession(jid).step);
}

// ---------------------------------------------------------------- 3
section('MENU di tengah unggah → menu tetap tampil + catatan LANJUT');
{
  const jid = '629900000402@s.whatsapp.net';
  const sock = makeSock();
  updateSession(jid, {
    step: 'upload_dokumen', pengajuan_id: 301, nomor_antrean: 'TS-301',
    persyaratan: ['Kartu Keluarga', 'KTP-el pemohon'],
    uploaded_docs: ['Kartu Keluarga'],
    _pendingUpload: { filepath: pendingFile(), mimetype: 'image/jpeg' },
  });
  await handleMessage(sock, msg(jid, { conversation: 'MENU' }));
  const out = sock.last();
  ok('menu utama tetap tampil', /Pilih lokasi pelayanan/.test(out), out);
  ok('warga diberi tahu pengajuan masih berjalan', /masih berjalan/i.test(out), out);
  ok('dokumen dinyatakan tetap tersimpan', /tetap tersimpan/i.test(out), out);
  ok('nomor antrean disebutkan', /TS-301/.test(out), out);
  ok('diarahkan mengetik LANJUT', /\*LANJUT\* TS-301/.test(out), out);

  // ---------------------------------------------------------------- 4
  section('LANJUT memulihkan sesi (tidak mulai dari nol)');
  const sock2 = makeSock();
  await handleMessage(sock2, msg(jid, { conversation: 'LANJUT TS-301' }));
  const s = getSession(jid);
  ok('pengajuan_id pulih', s.pengajuan_id === 301, String(s.pengajuan_id));
  ok('kecamatan pulih', s.kecamatan_nama === 'Tegal Selatan', String(s.kecamatan_nama));
  ok('dokumen terkirim pulih', (s.uploaded_docs || []).includes('Kartu Keluarga'), JSON.stringify(s.uploaded_docs));
  ok('step kembali ke unggah dokumen', s.step === 'upload_dokumen', s.step);
  ok('sisa dokumen diberitahukan', /KTP-el pemohon/.test(sock2.last()), sock2.last());
}

// ---------------------------------------------------------------- 5
section('MENU tanpa pengajuan berjalan → tanpa catatan');
{
  const jid = '629900000403@s.whatsapp.net';
  const sock = makeSock();
  await handleMessage(sock, msg(jid, { conversation: 'MENU' }));
  const out = sock.last();
  ok('menu tampil', /Pilih lokasi pelayanan/.test(out), out);
  ok('tanpa catatan pengajuan', !/masih berjalan/i.test(out), out);
  ok('step pilih_kecamatan', getSession(jid).step === 'pilih_kecamatan', getSession(jid).step);
}

server.close();
rmSync(SESSION_DIR, { recursive: true, force: true });

console.log(`\nHASIL: ${pass} lulus, ${failures.length} gagal`);
if (failures.length) {
  console.log('Gagal:');
  for (const f of failures) console.log(`  - ${f}`);
  process.exitCode = 1;
}