// Hapus sesi WhatsApp (wa-bot/auth) supaya bot minta QR baru saat start.
// Jalankan: npm run wa:reset   (hentikan npm start dulu dengan Ctrl+C, lalu jalankan ini).
// Cross-platform: pakai fs.rmSync, jadi tidak bergantung shell (rm/rmdir/Remove-Item).
const fs = require('fs');
const path = require('path');

const AUTH_DIR = path.join(__dirname, 'wa-bot', 'auth');

console.log('==============================================================');
console.log('  RE-AUTH WHATSAPP BOT');
console.log('==============================================================');
console.log('  Menghapus sesi lama (wa-bot/auth)...');

if (fs.existsSync(AUTH_DIR)) {
  try {
    fs.rmSync(AUTH_DIR, { recursive: true, force: true });
    console.log('  Selesai — sesi lama dihapus.');
  } catch (e) {
    console.error('  Gagal menghapus sesi:', e.message);
    console.error('  Hapus manual folder wa-bot/auth, lalu jalankan: npm start');
    process.exit(1);
  }
} else {
  console.log('  Folder auth tidak ada (sudah bersih).');
}

console.log('');
console.log('  Sekarang start ulang semua service. QR baru akan muncul');
console.log('  di bagian [bot]. Scan dengan HP:');
console.log    ('    WhatsApp -> Settings -> Linked Devices -> Link a Device.');
console.log('');
console.log('  (Pastikan npm start sebelumnya sudah dihentikan dengan Ctrl+C)');
console.log('==============================================================');
