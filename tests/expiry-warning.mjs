// Regression test: peringatan SEBELUM tiket ditutup otomatis.
//
// Kenapa ada: status EXPIRED tidak pernah menghasilkan notifikasi, jadi tiket warga bisa hangus
// dalam senyap — dia baru tahu kalau sendiri mengetik STATUS. Suite ini mengunci perilaku baru:
// pada jendela (ambang - jarak peringatan) .. ambang, warga dikirimi WA berisi sisa waktu dan cara
// melanjutkan; sekali saja per tiket; dan tiket yang sudah lewat ambang tetap ditutup, bukan
// diperingatkan basi.
//
// Menulis langsung ke database -> hanya jalan bila DB_PATH menunjuk database uji (lihat lib/guard).

import { readFileSync } from 'node:fs';
import { assertMutationAllowed } from './lib/guard.mjs';

// WAJIB sebelum impor modul backend: db/index.js membuka database saat diimpor.
const dbPath = await assertMutationAllowed('expiry-warning');

function readBackendEnv(key) {
  for (const rel of ['../backend/.env', '../work/backend/.env']) {
    try {
      const txt = readFileSync(new URL(rel, import.meta.url), 'utf8');
      const line = txt.split('\n').find((l) => l.trim().startsWith(`${key}=`));
      if (line) return line.slice(line.indexOf('=') + 1).trim().replace(/^["']|["']$/g, '');
    } catch {
      /* lanjut ke jalur berikutnya */
    }
  }
  return undefined;
}

const BASE =
  process.env.E2E_BASE ||
  `http://127.0.0.1:${process.env.PORT || readBackendEnv('BACKEND_PORT') || 3001}/api`;
const BOT_KEY = process.env.E2E_BOT_KEY || readBackendEnv('BOT_API_KEY');

const { getDb } = await import('../backend/src/db/index.js');
const db = getDb();

let pass = 0;
const failures = [];
const ok = (nama, cond, extra = '') => {
  if (cond) { pass += 1; console.log(`  OK   ${nama}`); }
  else { failures.push(nama); console.log(`  FAIL ${nama}  ${String(extra).slice(0, 160)}`); }
};

const RUN = (process.env.E2E_RUN_ID || String(Date.now() % 1000000)).padStart(6, '0');
const PREFIX = `WR${RUN}`;
const WA = `6299${RUN}7`;
const NIK = '3376010101800001';

// nomor antrean unik per jalankan, supaya sisa jalankan sebelumnya tidak mengacaukan hitungan
const TIKET = {
  dalamJendela: `${PREFIX}-A`, // 65 jam: di dalam jendela 60..72
  batasBawah: `${PREFIX}-E`,   // 61 jam: masih di dalam jendela
  terlaluBaru: `${PREFIX}-F`,  // 55 jam: belum masuk jendela
  lewatAmbang: `${PREFIX}-B`,  // 73 jam: harus ditutup, bukan diperingatkan
};

function bersihkan() {
  db.prepare('DELETE FROM pengajuan WHERE nomor_antrean LIKE ?').run(`${PREFIX}%`);
}

function buatTiket(nomor, jamLalu, status = 'DIAJUKAN') {
  db.prepare(
    `INSERT INTO pengajuan
       (nomor_antrean, kategori_id, sub_layanan_id, nik_input, nama_input, no_wa, kecamatan_id,
        status, created_at, tanggal_antrean)
     VALUES (?, 1, 3, ?, 'Uji Peringatan', ?, 3, ?, datetime('now','+7 hours',?), date('now','+7 hours',?))`
  ).run(nomor, NIK, WA, status, `-${jamLalu} hours`, `-${jamLalu} hours`);
}

async function panggilExpire(body) {
  const res = await fetch(`${BASE}/bot/maintenance/expire`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-api-key': BOT_KEY },
    body: JSON.stringify(body),
  });
  return { status: res.status, data: await res.json().catch(() => null) };
}

const statusDari = (nomor) =>
  db.prepare('SELECT id, status FROM pengajuan WHERE nomor_antrean = ?').get(nomor);
const notifDari = (id) =>
  db.prepare(
    "SELECT id, catatan, meta, status FROM riwayat_status WHERE pengajuan_id = ? AND status = 'NOTIF_QUEUED'"
  ).all(id);

console.log(`database uji: ${dbPath}`);
console.log(`backend: ${BASE}`);

bersihkan();
buatTiket(TIKET.dalamJendela, 65);
buatTiket(TIKET.batasBawah, 61);
buatTiket(TIKET.terlaluBaru, 55);
buatTiket(TIKET.lewatAmbang, 73);

// ---------- 1. sapuan dengan jendela peringatan 12 jam ----------
console.log('\n--- 1. sapuan (ambang 72 jam, peringatan 12 jam sebelumnya) ---');
const satu = await panggilExpire({ max_age_hours: 72, warn_before_hours: 12 });
ok('POST /bot/maintenance/expire 200', satu.status === 200, `status=${satu.status} ${JSON.stringify(satu.data)}`);

const diperingatkan = satu.data?.nomor_diperingatkan || [];
const ditutup = satu.data?.nomor || [];

ok('respons memuat jumlah peringatan', typeof satu.data?.warned === 'number', JSON.stringify(satu.data));
ok('tiket 65 jam diperingatkan', diperingatkan.includes(TIKET.dalamJendela), JSON.stringify(diperingatkan));
ok('tiket 61 jam (batas bawah jendela) diperingatkan', diperingatkan.includes(TIKET.batasBawah), JSON.stringify(diperingatkan));
ok('tiket 55 jam TIDAK diperingatkan', !diperingatkan.includes(TIKET.terlaluBaru), JSON.stringify(diperingatkan));
ok('tiket 73 jam TIDAK diperingatkan (sudah lewat ambang)', !diperingatkan.includes(TIKET.lewatAmbang), JSON.stringify(diperingatkan));
ok('tiket 73 jam ditutup', ditutup.includes(TIKET.lewatAmbang), JSON.stringify(ditutup));
ok('tiket 65 jam tidak ikut ditutup', !ditutup.includes(TIKET.dalamJendela), JSON.stringify(ditutup));

// ---------- 2. keadaan database sesudah sapuan ----------
console.log('\n--- 2. keadaan database ---');
const rowDalam = statusDari(TIKET.dalamJendela);
const rowLewat = statusDari(TIKET.lewatAmbang);
ok('tiket yang diperingatkan tetap DIAJUKAN', rowDalam?.status === 'DIAJUKAN', rowDalam?.status);
ok('tiket lewat ambang jadi EXPIRED', rowLewat?.status === 'EXPIRED', rowLewat?.status);

const notifDalam = notifDari(rowDalam.id);
ok('tiket yang diperingatkan punya 1 notifikasi menunggu', notifDalam.length === 1, `${notifDalam.length} baris`);
ok('notifikasi belum terkirim (menunggu antrean bot)', notifDalam[0]?.status === 'NOTIF_QUEUED', notifDalam[0]?.status);
ok('meta menandai jenis peringatan', String(notifDalam[0]?.meta || '').includes('expiry_warning'), notifDalam[0]?.meta);
// meta.prompt_rating membuat bot MENAHAN pengiriman sampai sesi warga idle — peringatan tidak boleh
// memakai penanda itu, kalau tidak notifikasinya bisa tertahan justru saat warga sedang mengunggah.
ok('meta bukan prompt_rating (peringatan tidak ditahan bot)', !/prompt_rating/.test(String(notifDalam[0]?.meta || '')), notifDalam[0]?.meta);

const pesan = notifDalam[0]?.catatan || '';
console.log('  isi pesan:', JSON.stringify(pesan));
ok('pesan menyebut nomor antrean', pesan.includes(TIKET.dalamJendela));
ok('pesan menyebut sisa waktu', /sisa waktu ± 12 jam/i.test(pesan));
ok('pesan mengarahkan LANJUT dengan nomor itu', pesan.includes(`*LANJUT* ${TIKET.dalamJendela}`));
ok('pesan menjelaskan dokumen belum lengkap', /belum selesai/i.test(pesan));

ok('tiket 55 jam tidak dapat notifikasi', notifDari(statusDari(TIKET.terlaluBaru).id).length === 0);
ok('tiket 73 jam tidak dapat notifikasi', notifDari(rowLewat.id).length === 0);

const riwayatExpired = db
  .prepare("SELECT catatan FROM riwayat_status WHERE pengajuan_id = ? AND status = 'EXPIRED'")
  .get(rowLewat.id);
ok('jejak EXPIRED menyebut ambang 72 jam', /72 jam/.test(riwayatExpired?.catatan || ''), riwayatExpired?.catatan);

// ---------- 3. idempoten: sapuan berikutnya tidak mengirim ulang ----------
console.log('\n--- 3. sapuan kedua (idempoten) ---');
const dua = await panggilExpire({ max_age_hours: 72, warn_before_hours: 12 });
const diperingatkan2 = dua.data?.nomor_diperingatkan || [];
ok('tiket yang sudah diperingatkan tidak diulang', !diperingatkan2.includes(TIKET.dalamJendela), JSON.stringify(diperingatkan2));
ok('masih tidak ada notifikasi tambahan', notifDari(rowDalam.id).length === 1, `${notifDari(rowDalam.id).length} baris`);

// ---------- 4. jarak peringatan bisa diatur ----------
console.log('\n--- 4. jarak peringatan diatur (48 jam) ---');
const tiga = await panggilExpire({ max_age_hours: 72, warn_before_hours: 48 });
const diperingatkan3 = tiga.data?.nomor_diperingatkan || [];
ok('tiket 55 jam kini masuk jendela 24..72', diperingatkan3.includes(TIKET.terlaluBaru), JSON.stringify(diperingatkan3));
ok('pesan memakai sisa waktu sesuai pengaturan', /sisa waktu ± 48 jam/i.test(notifDari(statusDari(TIKET.terlaluBaru).id)[0]?.catatan || ''));

// ---------- 5. jendela tidak boleh menjaring tiket yang sudah lewat ambang ----------
console.log('\n--- 5. jendela sangat lebar (96 jam) tetap tidak menjaring yang lewat ambang ---');
const empat = await panggilExpire({ max_age_hours: 72, warn_before_hours: 96 });
const diperingatkan4 = empat.data?.nomor_diperingatkan || [];
ok('jarak peringatan > ambang tidak membuat peringatan basi', !diperingatkan4.includes(TIKET.lewatAmbang), JSON.stringify(diperingatkan4));

bersihkan();

console.log(`\nHASIL PERINGATAN KADALUARSA: ${pass} lulus, ${failures.length} gagal`);
if (failures.length) {
  for (const f of failures) console.log('  -', f);
  process.exitCode = 1;
}