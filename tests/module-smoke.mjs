// Smoke test: pastikan SEMUA modul backend & wa-bot bisa di-import.
// Menangkap kelas error yang tidak terlihat dari `node --check`, terutama
// "does not provide an export named ..." — inilah yang membuat bot WA gagal start
// di project asli (constants/layanan.js tidak mendefinisikan KECAMATAN_LIST/KATEGORI_LIST).
//
// File entry (backend/src/index.js, wa-bot/src/index.js) TIDAK di-import karena keduanya
// langsung menyalakan server / koneksi WhatsApp — diuji terpisah saat runtime.
// backend/src/db/seed.js & seed-demo.js juga dilewati: keduanya menjalankan seed PENUH di
// top-level modul (`const db = initDb();`) sehingga mengimpornya menulis database proyek.
// Jalankan: node tests/module-smoke.mjs

import { existsSync, readdirSync, statSync } from 'fs';
import { join, resolve } from 'path';
import { fileURLToPath } from 'url';
import { assertMutationAllowed } from './lib/guard.mjs';

const HERE = fileURLToPath(new URL('.', import.meta.url));

// PENGAMAN: dijalankan SEBELUM satu pun modul backend diimpor. Mengimpor modul backend
// membuka database (dan seed.js menjalankan seed penuh) sebagai efek samping impor,
// jadi pemeriksaan database uji harus lebih dulu.
await assertMutationAllowed('module-smoke');

// Tes ini bisa dijalankan dari dalam project (tests/ → ../backend) atau dari salinan luar
// (~/scripts/dukcapil-fix/tests/ → ../work/backend). Pilih yang benar-benar ada.
function projectDir() {
  for (const rel of ['..', '../work']) {
    const base = resolve(HERE, rel);
    if (existsSync(join(base, 'backend', 'src')) && existsSync(join(base, 'wa-bot', 'src'))) {
      return base;
    }
  }
  throw new Error('folder backend/wa-bot tidak ditemukan dari ' + HERE);
}

const PROJECT = projectDir();
const ROOTS = [join(PROJECT, 'backend', 'src'), join(PROJECT, 'wa-bot', 'src')];
const SKIP = new Set(['index.js', 'seed-demo.js', 'seed.js']); // entry point / CLI / seed: dijalankan lewat npm script, bukan di-import

function walk(dir) {
  const out = [];
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...walk(full));
    else if (entry.endsWith('.js')) out.push(full);
  }
  return out;
}

let ok = 0;
const failures = [];

for (const root of ROOTS) {
  const base = root + '/';
  for (const file of walk(root)) {
    if (SKIP.has(file.split(/[/\\]/).pop())) continue;
    const specifier = 'file://' + file;
    try {
      await import(specifier);
      ok += 1;
    } catch (e) {
      failures.push(`${file.slice(PROJECT.length + 1)} → ${e.constructor.name}: ${e.message}`);
    }
  }
  void base;
}

console.log(`Modul berhasil di-import: ${ok}`);
if (failures.length) {
  console.log(`\nGAGAL (${failures.length}):`);
  for (const f of failures) console.log(`  - ${f}`);
  process.exitCode = 1;
} else {
  console.log('Semua modul bisa di-import tanpa error.');
}
