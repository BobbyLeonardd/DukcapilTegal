// Regression test: alur field tambahan (HPL — Hari Perkiraan Lahir).
//
// Mengunci tiga hal yang gampang rusak tanpa terlihat:
//   1. Layanan berfield tambahan menanyakan SATU field per pesan (bukan lompat langsung ke NIK).
//   2. Validasi per tipe: NIK wajib 16 digit, nama wajib huruf, teks punya batas panjang.
//   3. Jawaban terkirim ke backend sebagai data_tambahan saat tiket dibuat.
//   4. handleBack dari tahap field mengulang dari field pertama, pilihan layanan tetap.
//
// Jalankan: node tests/hpl-fields.mjs
// Tidak butuh backend sungguhan — endpoint bot diarahkan ke server tiruan lokal.

import { createServer } from 'node:http';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { assertMutationAllowed } from './lib/guard.mjs';

await assertMutationAllowed('hpl-fields');

const HPL_FIELDS = [
  { key: 'nik_ibu', label: 'NIK Ibu', tipe: 'nik', wajib: true },
  { key: 'nama_ibu', label: 'Nama Ibu', tipe: 'nama', wajib: true },
  { key: 'nik_ayah', label: 'NIK Ayah', tipe: 'nik', wajib: true },
  { key: 'nama_ayah', label: 'Nama Ayah', tipe: 'nama', wajib: true },
  { key: 'nama_fasyankes', label: 'Nama Fasilitas Kesehatan', tipe: 'teks', wajib: true },
  { key: 'alamat_fasyankes', label: 'Alamat Fasilitas Kesehatan', tipe: 'teks', wajib: true },
  { key: 'tanggal_hpl', label: 'Tanggal HPL (Hari Perkiraan Lahir)', tipe: 'tanggal', wajib: true },
];

// Server tiruan: /layanan mengembalikan satu layanan berfield tambahan, dan createPengajuan
// merekam body yang diterima supaya payload data_tambahan bisa diperiksa.
let captured = null;
const server = createServer((req, res) => {
  let body = '';
  req.on('data', (c) => (body += c));
  req.on('end', () => {
    res.setHeader('Content-Type', 'application/json');
    if (req.url.includes('/layanan')) {
      return res.end(
        JSON.stringify({
          kategori: [{ id: 17, nama: 'HPL (Hari Perkiraan Lahir)' }],
          sub: [
            {
              id: 32,
              kategori_id: 17,
              nama: 'Pencatatan HPL (Hari Perkiraan Lahir)',
              persyaratan_json: JSON.stringify(['Buku Nikah / Akta Perkawinan', 'Kartu Keluarga (KK)']),
              field_tambahan_json: JSON.stringify(HPL_FIELDS),
              lokasi: 'kecamatan',
              estimasi_menit: 15,
            },
          ],
        })
      );
    }
    if (req.url.includes('/pengajuan') && req.method === 'POST') {
      try {
        captured = JSON.parse(body);
      } catch {
        captured = null;
      }
      return res.end(JSON.stringify({ id: 999, nomor_antrean: 'MPP-999' }));
    }
    res.end(JSON.stringify({ data: [] }));
  });
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const port = server.address().port;

const SESSION_DIR = mkdtempSync(join(tmpdir(), 'dukcapil-hpl-'));
process.env.BACKEND_API_URL = `http://127.0.0.1:${port}/api`;
process.env.BOT_API_KEY = 'test-key';
process.env.BOT_CONVERSATION_DIR = SESSION_DIR;
process.env.BOT_LID_MAP_FILE = join(SESSION_DIR, 'lid-map.json');

const { handleMessage } = await import(new URL('../wa-bot/src/handlers/message.js', import.meta.url).href);
const { getSession, updateSession } = await import(new URL('../wa-bot/src/handlers/session.js', import.meta.url).href);

let pass = 0;
const failures = [];
function ok(name, cond, extra = '') {
  if (cond) { pass += 1; console.log(`  OK   ${name}`); }
  else { failures.push(`${name} ${extra}`.trim()); console.log(`  FAIL ${name} ${extra}`.trim()); }
}

function makeSock() {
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

// --- Skenario 1: pilih kategori 17 lalu layanan 32 → step field tambahan, field pertama ditanya ---
const jid = '629900000101@s.whatsapp.net';
{
  const sock = makeSock();
  // Sesi dibuat langsung di tahap pilih_sub dengan daftar layanan dari server tiruan.
  const layanan = await fetch(`http://127.0.0.1:${port}/api/layanan`).then((r) => r.json());
  updateSession(jid, {
    step: 'pilih_sub',
    kecamatan_id: 1,
    kecamatan_nama: 'MPP (Mal Pelayanan Publik)',
    kategori_id: 17,
    kategori_nama: 'HPL (Hari Perkiraan Lahir)',
    _subs: layanan.sub.filter((s) => s.kategori_id === 17),
  });

  await handleMessage(sock, msg(jid, { conversation: '1' }));
  const s = getSession(jid);
  ok('pilih layanan HPL → step input_field_tambahan', s.step === 'input_field_tambahan', `step=${s.step}`);
  ok('field tambahan termuat 7 field', Array.isArray(s._fields) && s._fields.length === 7, JSON.stringify(s._fields?.length));
  ok('field pertama yang ditanya = NIK Ibu', /NIK Ibu/.test(sock.last()), sock.last().slice(0, 90));
}

// --- Skenario 2: NIK ibu salah → ditolak, step tetap ---
{
  const sock = makeSock();
  await handleMessage(sock, msg(jid, { conversation: '12345' }));
  ok('NIK ibu bukan 16 digit ditolak', /16 digit/.test(sock.last()), sock.last().slice(0, 90));
  ok('step tetap di input_field_tambahan', getSession(jid).step === 'input_field_tambahan');
}

// --- Skenario 3: isi 6 field berurutan ---
{
  const answers = [
    ['3328000000000002', 'NIK Ibu'],
    ['Siti Aminah', 'Nama Ibu'],
    ['3328000000000003', 'NIK Ayah'],
    ['Budi Santoso', 'Nama Ayah'],
    ['RS Karmel Tegal', 'Nama Fasilitas Kesehatan'],
    ['Jl. Sumbodro No. 1 Tegal', 'Alamat Fasilitas Kesehatan'],
    ['25-12-2026', 'Tanggal HPL'],
  ];
  for (const [jawab, label] of answers) {
    const sock = makeSock();
    await handleMessage(sock, msg(jid, { conversation: jawab }));
    ok(`jawaban "${label}" diterima`, !/⚠️/.test(sock.last()), sock.last().slice(0, 90));
  }
  const s = getSession(jid);
  ok('semua field tersimpan di data_tambahan', s.data_tambahan && Object.keys(s.data_tambahan).length === 7, JSON.stringify(s.data_tambahan));
  ok('tanggal DD-MM-YYYY dinormalkan ke ISO', s.data_tambahan?.tanggal_hpl === '2026-12-25', String(s.data_tambahan?.tanggal_hpl));
  ok('step lanjut ke input_nik', s.step === 'input_nik', `step=${s.step}`);
}

// --- Skenario 3b: tanggal tidak valid ditolak, tanggal mustahil juga ditolak ---
{
  const jidT = '629900000105@s.whatsapp.net';
  updateSession(jidT, {
    step: 'input_field_tambahan',
    _fields: HPL_FIELDS,
    _fieldValues: {
      nik_ibu: '3328000000000002',
      nama_ibu: 'Siti Aminah',
      nik_ayah: '3328000000000003',
      nama_ayah: 'Budi Santoso',
      nama_fasyankes: 'RS Karmel Tegal',
      alamat_fasyankes: 'Jl. Sumbodro No. 1 Tegal',
    },
    persyaratan: ['Buku Nikah / Akta Perkawinan'],
    sub_layanan_id: 32,
  });
  const sockA = makeSock();
  await handleMessage(sockA, msg(jidT, { conversation: 'besok pagi' }));
  ok('tanggal ngawur ditolak', /DD-MM-YYYY/.test(sockA.last()), sockA.last().slice(0, 90));
  ok('step tetap di input_field_tambahan', getSession(jidT).step === 'input_field_tambahan');
  const sockB = makeSock();
  await handleMessage(sockB, msg(jidT, { conversation: '31-02-2026' }));
  ok('tanggal mustahil (31 Februari) ditolak', /valid/.test(sockB.last()), sockB.last().slice(0, 90));
}

// --- Skenario 4: nama dengan angka ditolak di tipe nama ---
{
  const jid2 = '629900000102@s.whatsapp.net';
  updateSession(jid2, {
    step: 'input_field_tambahan',
    _fields: HPL_FIELDS,
    // Field pertama sudah diisi supaya yang ditanya berikutnya = Nama Ibu (tipe 'nama').
    _fieldValues: { nik_ibu: '3328000000000002' },
    persyaratan: ['Buku Nikah / Akta Perkawinan'],
    sub_layanan_id: 32,
  });
  const sock = makeSock();
  await handleMessage(sock, msg(jid2, { conversation: 'Siti 123' }));
  ok('nama berisi angka ditolak', /huruf/.test(sock.last()), sock.last().slice(0, 90));
}

// --- Skenario 5: data_tambahan ikut terkirim saat tiket dibuat ---
{
  const jid3 = '629900000103@s.whatsapp.net';
  updateSession(jid3, {
    step: 'konfirmasi_nik',
    kecamatan_id: 1,
    kecamatan_nama: 'MPP (Mal Pelayanan Publik)',
    kategori_id: 17,
    kategori_nama: 'HPL (Hari Perkiraan Lahir)',
    sub_layanan_id: 32,
    sub_layanan_nama: 'Pencatatan HPL (Hari Perkiraan Lahir)',
    persyaratan: ['Buku Nikah / Akta Perkawinan', 'Kartu Keluarga (KK)'],
    uploaded_docs: [],
    _pendingNik: '3328000000000001',
    _pendingNama: 'Warga Uji',
    _fields: HPL_FIELDS,
    data_tambahan: {
      nik_ibu: '3328000000000002',
      nama_ibu: 'Siti Aminah',
      nik_ayah: '3328000000000003',
      nama_ayah: 'Budi Santoso',
      nama_fasyankes: 'RS Karmel Tegal',
      alamat_fasyankes: 'Jl. Sumbodro No. 1 Tegal',
      tanggal_hpl: '2026-12-25',
    },
  });
  const sock = makeSock();
  await handleMessage(sock, msg(jid3, { conversation: 'YA' }));
  ok('tiket dibuat (nomor antrean tampil)', /MPP-999/.test(sock.all()), sock.last().slice(0, 90));
  ok('payload berisi data_tambahan lengkap', captured?.data_tambahan?.nik_ibu === '3328000000000002' && captured?.data_tambahan?.nama_fasyankes === 'RS Karmel Tegal', JSON.stringify(captured?.data_tambahan));
  ok('payload membawa tanggal_hpl', captured?.data_tambahan?.tanggal_hpl === '2026-12-25', String(captured?.data_tambahan?.tanggal_hpl));
}

// --- Skenario 6: KEMBALI di tahap field mengulang dari field pertama ---
{
  const jid4 = '629900000104@s.whatsapp.net';
  updateSession(jid4, {
    step: 'input_field_tambahan',
    kecamatan_id: 1,
    kategori_id: 17,
    sub_layanan_id: 32,
    _fields: HPL_FIELDS,
    _fieldValues: { nik_ibu: '3328000000000002', nama_ibu: 'Siti Aminah' },
    persyaratan: ['Buku Nikah / Akta Perkawinan'],
  });
  const sock = makeSock();
  await handleMessage(sock, msg(jid4, { conversation: 'KEMBALI' }));
  const s = getSession(jid4);
  ok('KEMBALI di tahap field mengulang dari field pertama', s.step === 'input_field_tambahan' && /NIK Ibu/.test(sock.last()), sock.last().slice(0, 90));
  ok('pilihan layanan tetap (sub_layanan_id 32)', s.sub_layanan_id === 32, String(s.sub_layanan_id));
}

server.close();
rmSync(SESSION_DIR, { recursive: true, force: true });

console.log(`\nHASIL: ${pass} lulus, ${failures.length} gagal`);
if (failures.length) {
  console.log('Gagal:');
  for (const f of failures) console.log(`  - ${f}`);
  process.exitCode = 1;
}
