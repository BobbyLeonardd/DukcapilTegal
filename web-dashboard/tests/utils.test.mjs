// Unit tests for pure dashboard helpers (no DOM, no backend). Run: npm run test:web
// These lock the timezone-critical parsing and formatting the dashboard relies on.
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cn,
  parseLocalDate,
  formatDate,
  formatRelativeTime,
  formatFileSize,
  formatClockWib,
  todayWib,
  KECAMATAN_MAP,
  STATUS_CONFIG,
} from '../src/lib/utils.js';

test('cn merges and de-duplicates tailwind classes', () => {
  assert.equal(cn('a', 'b'), 'a b');
  assert.equal(cn('p-2', 'p-4'), 'p-4');
  assert.equal(cn('px-2', false && 'hidden', undefined, 'py-1'), 'px-2 py-1');
});

test('parseLocalDate reads an offsetless server timestamp as WIB (+07:00)', () => {
  const d = parseLocalDate('2026-10-05 14:30:00');
  assert.ok(d instanceof Date);
  assert.equal(d.toISOString(), '2026-10-05T07:30:00.000Z');
});

test('parseLocalDate keeps an explicit zone and rejects empty input', () => {
  assert.equal(parseLocalDate('2026-10-05T07:30:00.000Z').toISOString(), '2026-10-05T07:30:00.000Z');
  assert.equal(parseLocalDate(''), null);
  assert.equal(parseLocalDate(null), null);
  assert.equal(parseLocalDate('bukan tanggal'), null);
});

test('todayWib returns the WIB date across the UTC midnight boundary', () => {
  // 2026-10-05T20:00Z is already 2026-10-06 03:00 in WIB.
  assert.equal(todayWib(new Date('2026-10-05T20:00:00Z')), '2026-10-06');
  // 2026-10-05T16:59Z is 2026-10-05 23:59 WIB.
  assert.equal(todayWib(new Date('2026-10-05T16:59:00Z')), '2026-10-05');
});

test('formatClockWib renders WIB explicitly', () => {
  const s = formatClockWib(new Date('2026-10-05T07:30:00Z'));
  assert.match(s, /WIB$/);
  assert.match(s, /2026/);
});

test('formatDate renders the WIB calendar day for a stored timestamp', () => {
  const s = formatDate('2026-10-05 23:30:00');
  assert.match(s, /2026/);
  assert.equal(formatDate(''), '-');
});

test('formatFileSize handles boundaries', () => {
  assert.equal(formatFileSize(0), '-');
  assert.equal(formatFileSize(null), '-');
  assert.equal(formatFileSize(500), '500 B');
  assert.equal(formatFileSize(2048), '2.0 KB');
  assert.equal(formatFileSize(1048576), '1.0 MB');
});

test('formatRelativeTime labels a future timestamp as "Baru saja" (clock skew guard)', () => {
  const future = new Date(Date.now() + 60 * 1000).toISOString();
  assert.equal(formatRelativeTime(future), 'Baru saja');
  assert.equal(formatRelativeTime(''), '-');
});

test('KECAMATAN_MAP and STATUS_CONFIG cover the domain', () => {
  assert.deepEqual(Object.keys(KECAMATAN_MAP), ['1', '2', '3', '4']);
  for (const status of ['DIAJUKAN', 'MENUNGGU_VERIFIKASI', 'VALID', 'INVALID', 'DIPROSES', 'SELESAI', 'DIAMBIL', 'CANCELED', 'EXPIRED']) {
    assert.ok(STATUS_CONFIG[status], `missing STATUS_CONFIG for ${status}`);
    assert.equal(typeof STATUS_CONFIG[status].label, 'string');
  }
});
