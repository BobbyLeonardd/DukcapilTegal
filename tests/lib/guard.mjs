// Shared mutation guard for test suites that WRITE to the database.
//
// Any suite that creates/updates/deletes rows (fixtures, housekeeping sweep, direct DB setup)
// or that runs initDb()/seed MUST call assertMutationAllowed(label) BEFORE importing a single
// backend module: importing backend/src/db/index.js (and especially backend/src/db/seed.js)
// opens and mutates the database as an import side effect, so the check has to run first.
//
// Rule: the suite only runs against a test database (file name contains "test"), or when the
// operator explicitly forces it with E2E_ALLOW_MUTATION=1.
//
// The message stays Indonesian to match the style of the other suites.

import { existsSync, readFileSync } from 'node:fs';
import { isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const TEST_DB = /(^|[\\/._-])test([\\/._-]|$)/i;

const HERE = fileURLToPath(new URL('.', import.meta.url));

// Same layout trick as the suites: the project may be the real one (tests/lib -> ../..)
// or an outside copy (tests/lib -> ../../work).
function projectDir() {
  for (const rel of ['../..', '../../work']) {
    const base = resolve(HERE, rel);
    if (existsSync(join(base, 'backend', 'src'))) return base;
  }
  return resolve(HERE, '../..');
}
const PROJECT = projectDir();
const BACKEND = join(PROJECT, 'backend');

function readBackendEnv(key) {
  try {
    const txt = readFileSync(join(BACKEND, '.env'), 'utf8');
    const line = txt.split('\n').find((l) => l.trim().startsWith(`${key}=`));
    if (line) return line.slice(line.indexOf('=') + 1).trim().replace(/^["']|["']$/g, '');
  } catch {
    /* .env belum dibuat — pakai default */
  }
  return undefined;
}

// Database path that will actually be used:
//   1) DB_PATH of THIS process — same lookup backend/src/db/index.js performs;
//   2) DB_PATH from backend/.env — what the backend uses when it is not overridden;
//   3) default backend/data/dukcapil.db.
// A value found in backend/.env is written back into process.env so the test process opens
// the SAME file as the backend instead of silently falling back to the default one.
export function effectiveDbPath() {
  const fromEnv = process.env.DB_PATH;
  if (fromEnv) return isAbsolute(fromEnv) ? fromEnv : resolve(process.cwd(), fromEnv);
  const fromFile = readBackendEnv('DB_PATH');
  if (fromFile) {
    const abs = isAbsolute(fromFile) ? fromFile : join(BACKEND, fromFile);
    process.env.DB_PATH = abs;
    return abs;
  }
  const fallback = join(BACKEND, 'data', 'dukcapil.db');
  process.env.DB_PATH = fallback;
  return fallback;
}

// Exits the process (code 1) with an Indonesian explanation unless the database is clearly a
// test database or the operator opted in with E2E_ALLOW_MUTATION=1.
export async function assertMutationAllowed(label) {
  const dbPath = effectiveDbPath();
  if (process.env.E2E_ALLOW_MUTATION === '1' || TEST_DB.test(dbPath)) return dbPath;

  console.error('');
  console.error(`  UJI DIBATALKAN (${label}) — suite ini menulis data langsung ke database:`);
  console.error(`    ${dbPath}`);
  console.error('  Path di atas bukan database uji (nama tidak memuat "test").');
  console.error('  Menjalankannya pada database asli akan mengubah/menghapus data warga.');
  console.error('');
  console.error('  Cara aman:');
  console.error('    1) Pakai database uji, contoh (jalankan backend juga dengan DB_PATH yang sama):');
  console.error('         DB_PATH=./data/test.db npm run seed');
  console.error('         DB_PATH=./data/test.db node tests/<suite>.mjs');
  console.error('    2) Atau paksa (risiko ditanggung sendiri):');
  console.error('         E2E_ALLOW_MUTATION=1 node tests/<suite>.mjs');
  console.error('');

  // Best effort: mention whether a backend is reachable. /api/health does not expose the
  // database path, so the backend simply has to be started with the SAME DB_PATH as this suite.
  let origin = `http://127.0.0.1:${process.env.PORT || readBackendEnv('BACKEND_PORT') || 3001}`;
  if (process.env.E2E_BASE) {
    try {
      origin = new URL(process.env.E2E_BASE).origin;
    } catch {
      /* pakai origin default */
    }
  }
  try {
    const res = await fetch(`${origin}/api/health`, { signal: AbortSignal.timeout(1500) });
    console.error(`  Backend terjangkau di ${origin} (health=${res.status}); endpoint /api/health tidak`);
    console.error('  menampilkan path database — jalankan backend dengan DB_PATH yang sama dengan suite ini.');
  } catch {
    console.error(`  Backend tidak terjangkau di ${origin}; pastikan backend dijalankan dengan DB_PATH`);
    console.error('  yang sama dengan suite ini.');
  }
  console.error('');
  process.exit(1);
}
