// Unit test logika jadwal laporan (wa-bot/src/services/reportSchedule.js) — pure, tanpa bot/backend.
// Date dibuat & dibaca dengan komponen lokal yang sama, jadi hasilnya tidak bergantung zona mesin.
//
// Jalankan: node tests/report-schedule.mjs

process.env.TZ = 'Asia/Jakarta';

const { periodKey, isDue } = await import(new URL('../wa-bot/src/services/reportSchedule.js', import.meta.url).href);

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

console.log('Menguji jadwal laporan (reportSchedule.js)\n');

// 2026-10-01 = Kamis (getDay()=4); 2026-01-01 = Kamis → ISO week 1/2026.
const kamis = new Date(2026, 9, 1, 10, 0, 0);
ok('prasyarat: 2026-10-01 hari Kamis', kamis.getDay() === 4, `day=${kamis.getDay()}`);

ok('kunci harian = YYYY-MM-DD', periodKey({ frequency: 'daily' }, kamis) === '2026-10-01');
ok('kunci bulanan = YYYY-MM', periodKey({ frequency: 'monthly' }, kamis) === '2026-10');
ok('kunci tahunan = YYYY', periodKey({ frequency: 'yearly' }, kamis) === '2026');
ok('kunci mingguan = YYYY-Www', /^\d{4}-W\d{2}$/.test(periodKey({ frequency: 'weekly' }, kamis)), periodKey({ frequency: 'weekly' }, kamis));
ok('ISO week 2026-01-01 = W01', periodKey({ frequency: 'weekly' }, new Date(2026, 0, 1)) === '2026-W01', periodKey({ frequency: 'weekly' }, new Date(2026, 0, 1)));

// Harian: jatuh tempo setelah jam yang diset.
ok('harian nonaktif → tidak jatuh tempo', isDue({ enabled: 0, frequency: 'daily', hour: 17 }, kamis) === false);
ok('harian 16:00 < jam 17 → belum', isDue({ enabled: 1, frequency: 'daily', hour: 17 }, new Date(2026, 9, 1, 16, 0)) === false);
ok('harian 17:00 = jam 17 → jatuh tempo', isDue({ enabled: 1, frequency: 'daily', hour: 17 }, new Date(2026, 9, 1, 17, 0)) === true);
ok('harian 20:00 > jam 17 → jatuh tempo', isDue({ enabled: 1, frequency: 'daily', hour: 17 }, new Date(2026, 9, 1, 20, 0)) === true);

// Mingguan: hanya di hari yang cocok.
ok('mingguan hari Kamis(4) → jatuh tempo', isDue({ enabled: 1, frequency: 'weekly', hour: 8, weekday: 4 }, new Date(2026, 9, 1, 9, 0)) === true);
ok('mingguan hari Rabu(3) → bukan', isDue({ enabled: 1, frequency: 'weekly', hour: 8, weekday: 3 }, new Date(2026, 9, 1, 9, 0)) === false);

// Bulanan: hanya di tanggal yang cocok.
ok('bulanan tanggal 15 → jatuh tempo', isDue({ enabled: 1, frequency: 'monthly', hour: 8, day_of_month: 15 }, new Date(2026, 9, 15, 9, 0)) === true);
ok('bulanan tanggal 14 → bukan', isDue({ enabled: 1, frequency: 'monthly', hour: 8, day_of_month: 15 }, new Date(2026, 9, 14, 9, 0)) === false);

// Tahunan: bulan + tanggal harus cocok.
ok('tahunan 1 Okt → jatuh tempo', isDue({ enabled: 1, frequency: 'yearly', hour: 8, month: 10, day_of_month: 1 }, new Date(2026, 9, 1, 9, 0)) === true);
ok('tahunan bulan salah → bukan', isDue({ enabled: 1, frequency: 'yearly', hour: 8, month: 11, day_of_month: 1 }, new Date(2026, 9, 1, 9, 0)) === false);

console.log(`\nHASIL: ${pass} lulus, ${failures.length} gagal`);
if (failures.length) {
  for (const f of failures) console.log(`  - ${f}`);
  process.exitCode = 1;
}
