// Unit test untuk siklus klaim notifikasi (backend/src/services/waNotify.js).
//
// Mengunci perilaku baru: klaim menaikkan attempts + menandai NOTIF_SENDING, baris SENDING yang
// telantar dikembalikan ke antrean, kegagalan mengembalikan ke QUEUED sampai MAX_ATTEMPTS lalu
// ditandai NOTIF_FAILED. Memakai database sementara (DB_PATH ke file test) — tidak menyentuh DB asli.
//
// Jalankan: node tests/notif-claim.mjs

import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

const dir = mkdtempSync(join(tmpdir(), 'notif-claim-test-'));
process.env.DB_PATH = join(dir, 'notif-test.db');
process.env.TZ = 'Asia/Jakarta';

const { initDb, getDb } = await import(new URL('../backend/src/db/index.js', import.meta.url).href);
const wa = await import(new URL('../backend/src/services/waNotify.js', import.meta.url).href);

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

initDb();
const db = getDb();
db.prepare("INSERT INTO kecamatan (id, nama, kode_kemendagri, kode_antrean) VALUES (1,'Kec','33.76.99','XX')").run();
db.prepare("INSERT INTO kategori_layanan (id, nama) VALUES (1,'Kategori')").run();
db.prepare("INSERT INTO sub_layanan (id, kategori_id, nama, persyaratan_json) VALUES (1,1,'Sub','[]')").run();
db.prepare(
  `INSERT INTO pengajuan (id, kategori_id, sub_layanan_id, nik_input, no_wa, kecamatan_id, nomor_antrean)
   VALUES (1,1,1,'3376010101800001','6281100000001',1,'XX-001')`
).run();

const row = (id) => db.prepare('SELECT status, attempts, claimed_at FROM riwayat_status WHERE id = ?').get(id);

console.log('Menguji klaim notifikasi (waNotify.js)\n');

wa.queueNotification(1, 'pesan uji');
const pending = wa.getPendingNotifications();
ok('notifikasi baru muncul di antrean', pending.length === 1 && pending[0].no_wa === '6281100000001');
const id = pending[0].id;

const claimed = wa.claimNotifications([id]);
ok('claim mengembalikan id yang diklaim', claimed.length === 1 && claimed[0] === id);
ok('setelah claim: status SENDING + attempts 1', row(id).status === 'NOTIF_SENDING' && row(id).attempts === 1, JSON.stringify(row(id)));
ok('setelah claim: tidak lagi di antrean', wa.getPendingNotifications().length === 0);

const fail1 = wa.markNotificationAttempt([{ id, error: 'gagal-1' }]);
ok('kegagalan pertama → requeue (bukan FAILED)', fail1.retried === 1 && fail1.failed === 0, JSON.stringify(fail1));
ok('status kembali QUEUED, attempts tetap 1', row(id).status === 'NOTIF_QUEUED' && row(id).attempts === 1);

// Klaim + gagal berulang sampai attempts mencapai MAX_ATTEMPTS.
for (let i = 2; i <= wa.MAX_ATTEMPTS; i += 1) {
  wa.claimNotifications([id]);
  wa.markNotificationAttempt([{ id, error: `gagal-${i}` }]);
}
ok(`setelah ${wa.MAX_ATTEMPTS} percobaan → NOTIF_FAILED`, row(id).status === 'NOTIF_FAILED', JSON.stringify(row(id)));
ok('baris gagal tidak kembali ke antrean', wa.getPendingNotifications().length === 0);

// Klaim telantar (SENDING lama) harus dikembalikan ke antrean oleh getPendingNotifications.
wa.queueNotification(1, 'pesan telantar');
const straggler = wa.getPendingNotifications()[0];
wa.claimNotifications([straggler.id]);
db.prepare("UPDATE riwayat_status SET claimed_at = datetime('now','+7 hours','-30 minutes') WHERE id = ?").run(straggler.id);
const afterReclaim = wa.getPendingNotifications();
ok('klaim telantar dikembalikan ke antrean', afterReclaim.some((n) => n.id === straggler.id), JSON.stringify(afterReclaim.map((n) => n.id)));

const health = wa.getNotificationHealth();
ok('health menghitung QUEUED + SENDING sebagai pending', health.pending >= 1 && health.failed >= 1, JSON.stringify(health));

db.close?.();
rmSync(dir, { recursive: true, force: true });

console.log(`\nHASIL: ${pass} lulus, ${failures.length} gagal`);
if (failures.length) {
  for (const f of failures) console.log(`  - ${f}`);
  process.exitCode = 1;
}
