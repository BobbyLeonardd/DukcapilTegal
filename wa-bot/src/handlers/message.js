import { getSession, setStep, resetSession, updateSession } from './session.js';
import {
  createPengajuan,
  uploadDokumen,
  finalizeUpload,
  getLayanan,
  getKecamatan,
  submitRating,
  reopenPengajuan,
  hasActivePengajuan,
  cancelPengajuan,
  getMyPengajuan,
  resumePengajuan,
  getActiveLokasi,
  reportLidMap,
} from '../services/api.js';
import {
  KATEGORI_LIST,
  KECAMATAN_LIST,
  INFO_TPDK,
  KANTOR_PUSAT,
  APLIKASI_RESMI,
  KODE_LOKASI_SEMUA_LAYANAN,
  kategoriUntukLokasi,
} from '../constants/layanan.js';
import { OPEN_STATUSES } from '../constants/status.js';
import { resolveWargaNo, rememberLidPn } from '../services/lid-map.js';
import { normalizeMessageContent } from '@whiskeysockets/baileys';
import { writeFile, readFile, unlink, mkdir } from 'fs/promises';
import { existsSync } from 'fs';
import { join } from 'path';

// Emoji status dipakai konsisten di balasan STATUS dan daftar ANTREAN.
const STATUS_EMOJI = {
  DIAJUKAN: '📋',
  MENUNGGU_VERIFIKASI: '⏳',
  VALID: '✅',
  INVALID: '❌',
  DIPROSES: '🔄',
  SELESAI: '🎉',
  DIAMBIL: '📦',
  CANCELED: '🚫',
  EXPIRED: '⌛',
};

const TMP_DIR = './tmp';
const MAX_MEDIA_BYTES = Number(process.env.BOT_MAX_MEDIA_BYTES) || 5 * 1024 * 1024;

async function ensureTmpDir() {
  if (!existsSync(TMP_DIR)) {
    await mkdir(TMP_DIR, { recursive: true });
  }
}

// Nomor argumen perintah robust terhadap spasi ganda ("BATAL  MPP-001" dulu jatuh sebagai
// " MPP-001" → backend tidak menemukan tiket). Split berbasis whitespace, bukan substring.
function argNomor(text) {
  const bagian = String(text || '').trim().split(/\s+/);
  return (bagian[1] || '').toUpperCase();
}

// Persyaratan layanan disimpan sebagai JSON di DB. Bila field itu rusak, JSON.parse dulu membuat
// handler melempar dan warga tidak dapat balasan sama sekali — kembalikan daftar kosong saja.
// Field isian tambahan per layanan (sub_layanan.field_tambahan_json). Rusak/kosong -> daftar kosong,
// supaya layanan biasa tidak pernah gagal hanya karena kolom JSON ini bermasalah.
function parseFieldTambahan(json) {
  try {
    const v = JSON.parse(json || 'null');
    if (!Array.isArray(v)) return [];
    return v.filter((f) => f && typeof f.key === 'string' && typeof f.label === 'string');
  } catch {
    return [];
  }
}

// Petunjuk format per tipe field — dipakai di prompt maupun pesan galat.
function labelFieldTipe(f) {
  if (f.tipe === 'nik') return '16 digit angka';
  if (f.tipe === 'nama') return 'huruf, tanpa angka';
  if (f.tipe === 'tanggal') return 'format DD-MM-YYYY, contoh 25-12-2026';
  return 'teks bebas';
}

// Warga mengetik tanggal seperti yang tertulis di Buku KIA (DD-MM-YYYY). Disimpan ISO supaya
// bisa dibandingkan di SQL dan diurutkan di dashboard. `new Date('2026-02-31')` bergulir diam-diam
// ke 3 Maret, jadi hasil parse selalu dibandingkan balik ke string aslinya.
function parseTanggalInput(teks) {
  const dmy = teks.match(/^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/);
  if (dmy) {
    const iso = `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
    const d = new Date(`${iso}T00:00:00Z`);
    if (!Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso) {
      return { nilai: iso, error: null };
    }
    return { nilai: null, error: 'bukan tanggal yang valid' };
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(teks)) {
    const d = new Date(`${teks}T00:00:00Z`);
    if (!Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === teks) {
      return { nilai: teks, error: null };
    }
    return { nilai: null, error: 'bukan tanggal yang valid' };
  }
  return { nilai: null, error: 'harus format DD-MM-YYYY (contoh 25-12-2026)' };
}

function parsePersyaratan(json) {
  try {
    const v = JSON.parse(json || '[]');
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}

async function saveMedia(mediaInfo, buffer) {
  await ensureTmpDir();
  const ext = mediaInfo.mimetype?.split('/')[1] || 'bin';
  const filename = `wa-${Date.now()}-${Math.round(Math.random() * 1e9)}.${ext}`;
  const filepath = join(TMP_DIR, filename);
  await writeFile(filepath, buffer);
  return { filepath, mimetype: mediaInfo.mimetype, filename };
}

export async function handleMessage(sock, msg) {
  const jid = msg.key.remoteJid;
  // Private chat only — group messages would mix sessions
  if (jid.endsWith('@g.us') || jid.endsWith('@newsletter') || jid.endsWith('@broadcast') || jid === 'status@broadcast') return;

  // WhatsApp privasi: bila pesan datang sebagai LID (@lid), Baileys menyertakan nomor HP asli di
  // key.senderPn. Catat mappingnya dan lapor backend sekali supaya baris lama yang tersimpan sebagai
  // LID ikut diperbaiki dan notifikasi "Selesai" tidak dikirim ke JID palsu.
  const senderPn = msg.key?.senderPn;
  if (senderPn && rememberLidPn(jid, senderPn)) {
    reportLidMap(String(jid).split('@')[0], String(senderPn).replace(/\D/g, '')).catch(() => {});
  }

  // Unwrap proto wrapper (ephemeralMessage / documentWithCaptionMessage / viewOnceMessageV2 /
  // editedMessage): tanpa ini chat disappearing-message dan PDF iOS dengan caption terbaca
  // kosong → bot diam total. Semua pembacaan di bawah memakai konten yang sudah dibungkus ulang.
  msg.message = normalizeMessageContent(msg.message) || undefined;
  if (!msg.message) return;

  // Caption media ikut dibaca: foto/PDF sering dikirim dengan keterangan (mis. "1" saat memilih
  // jenis dokumen) dan kalau diabaikan, warga diam saja tanpa balasan.
  const text = msg.message?.conversation
    || msg.message?.extendedTextMessage?.text
    || msg.message?.imageMessage?.caption
    || msg.message?.documentMessage?.caption
    || msg.message?.videoMessage?.caption
    || '';
  const hasMedia = Boolean(msg.message?.imageMessage || msg.message?.documentMessage);

  if (!text && !hasMedia) {
    const m = msg.message;
    // Pesan non-konten (reaksi, protokol WA, sinkronisasi perangkat) — diam saja,
    // membalas ini malah mengganggu warga.
    if (
      !m ||
      m.reactionMessage ||
      m.protocolMessage ||
      m.messageContextInfo ||
      m.senderKeyDistributionMessage ||
      m.deviceSentMessage ||
      m.deviceSyncMessage
    ) {
      return;
    }
    // Semua KONTEN lain yang tidak terbaca (poll, kontak, audio, sticker, video, dan
    // tipe baru apa pun dari versi WhatsApp mendatang) WAJIB dibalas — terutama pesan
    // pertama seorang warga: bot tidak boleh terkesan mati. Tipe baru otomatis ditangkap di sini.
    return sock.sendMessage(jid, {
      text: '⚠️ Format pesan ini belum didukung sistem.\n\nSilakan ketik *BANTUAN* untuk melihat panduan, atau kirim foto (JPG/PNG) / PDF dokumen yang diperlukan.',
    });
  }

  const session = getSession(jid);
  const upper = text.trim().toUpperCase();

  // --- Global commands ---
  // BANTUAN = panduan, TIDAK mereset sesi (dulu disamakan dengan MENU: warga yang mengetik
  // BANTUAN di tengah alur kehilangan seluruh progress dan hanya menerima menu ulang).
  if (upper === 'BANTUAN') {
    return sendBantuan(sock, jid, session);
  }

  if (upper === 'MENU' || upper === 'HALO' || upper === 'HI') {
    // Kalau warga kembali ke menu saat pengajuan masih berjalan (tahap unggah dokumen),
    // jangan biarkan dia mengira progresnya hilang: tiketnya masih DIAJUKAN di server dan
    // dokumen yang sudah terkirim tersimpan. Sertakan nomornya supaya cukup ketik
    // LANJUT <nomor> untuk melanjutkan — tanpa mengulang dari nol.
    const UPLOAD_STEPS = ['upload_dokumen', 'upload_back_confirm', 'pilih_jenis_dokumen'];
    // Catatan bisa berupa string (jalur sesi) atau Promise (jalur backend). Sengaja TIDAK
    // di-await di sini: sendWelcome yang menunggunya setelah daftar lokasi diambil, sehingga
    // kedua panggilan backend berjalan paralel dan menu tidak menanggung jumlah keduanya.
    let catatan = '';
    if (session.pengajuan_id && UPLOAD_STEPS.includes(session.step)) {
      catatan = `\n\n📌 Pengajuan *${session.nomor_antrean}* masih berjalan dan dokumen yang sudah Anda kirim tetap tersimpan.\nKetik *LANJUT* ${session.nomor_antrean} untuk melanjutkan pengunggahan.`;
    } else if (!session.pengajuan_id) {
      // Sesi bot hilang (mis. bot sempat restart) padahal tiketnya masih menggantung di server.
      catatan = catatanPengajuanMenggantung(jid);
    }
    resetSession(jid);
    return sendWelcome(sock, jid, catatan);
  }

  if (upper.startsWith('ULANG ')) {
    const nomor = argNomor(text);
    return handleReopen(sock, jid, nomor);
  }

  // LANJUT <nomor>: pemulihan sesi. Dipakai kalau sesi bot hilang (bot restart) atau warga
  // berhenti di tengah upload — tanpa ini tiket DIAJUKAN tidak bisa dilanjutkan sama sekali.
  if (upper.startsWith('LANJUT ')) {
    const nomor = argNomor(text);
    return handleLanjut(sock, jid, nomor);
  }

  // CATATAN: 'BATAL KIRIM' (buang berkas yang salah kirim di tahap pilih dokumen) TIDAK boleh
  // ditangkap di sini — dulu tertangkap sebagai "batalkan nomor KIRIM", berkas tmp tidak dibuang
  // dan warga nyangkut. Biarkan jatuh ke step handler pilih_jenis_dokumen.
  if (upper.startsWith('BATAL ') && upper !== 'BATAL KIRIM') {
    const nomor = argNomor(text);
    return handleCancel(sock, jid, nomor);
  }

  if (upper === 'SYARAT') {
    return handleSyaratStart(sock, jid);
  }

  if (upper === 'INFO') {
    return sendInfoTbdk(sock, jid);
  }

  if (upper.startsWith('STATUS ')) {
    const nomor = argNomor(text);
    return sendStatus(sock, jid, nomor);
  }

  if (upper.startsWith('ANTREAN') || upper.startsWith('ANTRIAN')) {
    return sendActiveAntrean(sock, jid);
  }

  // --- Rating flow ---
  // Termasuk step 'idle': petunjuk ANTREAN menawarkan "beri penilaian 1-5" dan sesi warga bisa
  // berada di idle saat itu (prompt rating datang saat warga tidak di tengah alur).
  if (session.awaiting_rating && /^\d$/.test(upper) && (session.step === 'await_rating' || session.step === 'idle')) {
    return handleRating(sock, jid, parseInt(upper));
  }

  // Angka di idle TANPA konteks rating (prompt rating pernah diabaikan / sesi ter-reset):
  // petunjuk ANTREAN "beri penilaian 1-5" tetap berfungsi — cari tiket SELESAI/DIAMBIL yang
  // belum dinilai, pasang konteksnya, lalu teruskan ke handler rating. Tanpa ini petunjuk
  // menjadi jebakan: warga mengetik angka dan malah dibalas menu utama.
  if (session.step === 'idle' && /^\d$/.test(upper)) {
    return handleRatingResume(sock, jid, parseInt(upper));
  }

  // --- Global back navigation: KEMBALI / BATALKAN / CANCEL step back ---
  if (upper === 'KEMBALI' || upper === 'BATALKAN') {
    return handleBack(sock, jid, session);
  }

  // --- Flow state machine ---
  switch (session.step) {
    case 'idle':
      return sendWelcome(sock, jid);

    case 'pilih_kecamatan':
      return handlePilihKecamatan(sock, jid, text);

    case 'pilih_kategori':
      return handlePilihKategori(sock, jid, text);

    case 'pilih_sub':
      return handlePilihSub(sock, jid, text);

    case 'browse_syarat_kategori':
      return handleBrowseSyaratKategori(sock, jid, text);

    case 'browse_syarat_sub':
      return handleBrowseSyaratSub(sock, jid, text);

    case 'input_field_tambahan':
      return handleInputFieldTambahan(sock, jid, text);

    case 'input_nik':
      return handleInputNik(sock, jid, text);

    case 'input_nama':
      return handleInputNama(sock, jid, text);

    case 'konfirmasi_nik':
      return handleKonfirmasiNik(sock, jid, text);

    case 'pilih_jenis_dokumen':
      return handlePilihJenisDokumen(sock, jid, text, msg);

    case 'upload_dokumen':
      if (upper === 'SELESAI') {
        return handleFinalize(sock, jid);
      }
      if (msg.message?.imageMessage || msg.message?.documentMessage) {
        return handleUpload(sock, jid, msg);
      }
      return sock.sendMessage(jid, { text: '📎 Kirim foto atau PDF dokumen, atau ketik *SELESAI* apabila semua sudah terkirim.\n\nKetik *KEMBALI* untuk memilih layanan lain. Ketik *MENU* untuk menu utama.' });

    case 'upload_back_confirm':
      // After KEMBALI at upload stage — any non-command input returns to upload flow.
      setStep(jid, 'upload_dokumen');
      if (msg.message?.imageMessage || msg.message?.documentMessage) {
        return handleUpload(sock, jid, msg);
      }
      return sock.sendMessage(jid, {
        text: `📎 Kembali ke tahap unggah pengajuan ${session.nomor_antrean}.\n\nKirim dokumen yang belum terkirim, atau ketik *SELESAI* jika sudah lengkap.\nKetik *BATAL* ${session.nomor_antrean} untuk membatalkan pengajuan ini.`,
      });

    case 'await_rating':
      if (/^[1-5]$/.test(upper)) {
        return handleRating(sock, jid, parseInt(upper));
      }
      return sock.sendMessage(jid, { text: '⭐ Masukkan penilaian 1-5:' });

    default:
      return sendWelcome(sock, jid);
  }
}

async function getAvailableLokasiList() {
  const options = KECAMATAN_LIST.map((k) => ({
    type: 'kecamatan',
    id: k.id,
    nama: k.nama,
    kode: k.kode,
    kecamatan_id: k.id,
    lokasi_id: null,
  }));

  try {
    const res = await getActiveLokasi();
    if (res?.data && Array.isArray(res.data) && res.data.length > 0) {
      res.data.forEach((lok) => {
        options.push({
          type: 'jemput_bola',
          id: `lok_${lok.id}`,
          nama: `[Jemput Bola] ${lok.nama}`,
          lokasi_nama_asli: lok.nama,
          alamat: lok.alamat,
          // Titik jemput bola mewarisi aturan kategori wilayah induknya (default MPP = semua).
          kode: (KECAMATAN_LIST.find((k) => k.id === (lok.kecamatan_id || 1)) || {}).kode || 'MPP',
          kecamatan_id: lok.kecamatan_id || 1,
          lokasi_id: lok.id,
        });
      });
    }
  } catch {
    // Fail soft jika backend belum siap / timeout
  }
  return options;
}

// Label langkah untuk konteks panduan BANTUAN.
function labelLangkah(step) {
  const label = {
    pilih_kecamatan: 'memilih lokasi pelayanan',
    pilih_kategori: 'memilih kategori layanan',
    pilih_sub: 'memilih jenis layanan',
    input_field_tambahan: 'mengisi data tambahan layanan',
    input_nik: 'mengisi NIK',
    input_nama: 'mengisi nama',
    konfirmasi_nik: 'mengonfirmasi data pemohon',
    upload_dokumen: 'mengunggah dokumen',
    pilih_jenis_dokumen: 'memilih jenis dokumen',
    upload_back_confirm: 'menimbang lanjut/batal mengunggah',
    browse_syarat_kategori: 'melihat persyaratan (kategori)',
    browse_syarat_sub: 'melihat persyaratan (layanan)',
    await_rating: 'memberikan penilaian layanan',
  };
  return label[step] || null;
}

// Panduan perintah. Sesi TIDAK direset: warga yang sedang di tengah alur tetap aman.
async function sendBantuan(sock, jid, session) {
  const langkah = session ? labelLangkah(session.step) : null;
  const konteks = langkah
    ? `🧭 Anda sedang berada pada tahap ${langkah}. Mengetik *BANTUAN* tidak menghapus data alur Anda; ketik *KEMBALI* untuk mundur satu langkah, atau *MENU* untuk memulai dari awal.\n\n`
    : '';
  await sock.sendMessage(jid, {
    text: `${konteks}❓ Panduan Penggunaan Layanan WhatsApp Dukcapil Kota Tegal\n\n🧭 Perintah utama:\n• 🆕 *HALO* / *MENU* — memulai pengajuan baru (kembali ke awal)\n• 📋 *STATUS* [nomor antrean] — memeriksa status pengajuan\n• 📂 *ANTREAN* — daftar seluruh pengajuan atas nomor Anda\n• ▶️ *LANJUT* [nomor antrean] — melanjutkan unggah dokumen yang tertunda\n• 🔁 *ULANG* [nomor antrean] — mengunggah ulang dokumen yang ditolak\n• 🚫 *BATAL* [nomor antrean] — membatalkan pengajuan (hanya status DIAJUKAN)\n• 📄 *SYARAT* — melihat persyaratan seluruh layanan\n• 🏛️ *INFO* — lokasi, jam layanan, dan kontak\n• ↩️ *KEMBALI* — kembali satu langkah\n• ❓ *BANTUAN* — menampilkan panduan ini\n\n📎 Saat mengunggah dokumen:\n• 📷 Kirim foto (JPG/PNG) atau PDF satu per satu, ukuran maksimal 5 MB per berkas\n• ✅ Ketik *SELESAI* apabila seluruh dokumen telah terkirim\n• 🗑️ Ketik *BATAL KIRIM* untuk membuang berkas yang salah kirim\n\n⭐ Penilaian layanan:\n• 🔢 Balas dengan angka 1-5 pada pesan penilaian yang dikirim sistem, atau cukup ketik angka 1-5 setelah perintah *ANTREAN*`,
  });
}

// Sesi bot bisa hilang (bot restart, atau sesi lokal ter-evict) sementara tiket warga masih
// DIAJUKAN / INVALID di server. Tanpa catatan ini warga cuma melihat menu biasa dan tidak tahu
// pengajuannya belum selesai — maupun nomor yang harus dia ketik untuk melanjutkan.
async function catatanPengajuanMenggantung(jid) {
  const noWa = resolveWargaNo(jid);
  // LID yang belum teresolusi tidak akan cocok dengan no_wa mana pun di backend — lewati.
  if (!/^62\d{8,14}$/.test(String(noWa || ''))) return '';
  let timer;
  try {
    const batasWaktu = new Promise((r) => { timer = setTimeout(() => r(null), 3000); });
    // getMyPengajuan yang kalah balapan tetap ditutup dengan .catch supaya tidak ada
    // rejection tak tertangani setelah timeout.
    const res = await Promise.race([getMyPengajuan(noWa, 10).catch(() => null), batasWaktu]);
    const rows = Array.isArray(res?.data) ? res.data : [];
    const menggantung = rows.filter((r) => r.status === 'DIAJUKAN' || r.status === 'INVALID');
    if (!menggantung.length) return '';
    const baris = menggantung
      .map((r) => (r.status === 'INVALID'
        ? `• *${r.nomor_antrean}* — dokumen ditolak, ketik *ULANG* ${r.nomor_antrean}`
        : `• *${r.nomor_antrean}* — dokumen belum lengkap, ketik *LANJUT* ${r.nomor_antrean}`))
      .join('\n');
    return `\n\n📌 Anda masih punya pengajuan yang belum selesai:\n${baris}`;
  } catch {
    // Backend tidak terjangkau: menu tetap tampil tanpa catatan, warga tidak dihambat.
    return '';
  } finally {
    clearTimeout(timer);
  }
}

async function sendWelcome(sock, jid, catatan = '') {
  resetSession(jid);
  setStep(jid, 'pilih_kecamatan');

  const options = await getAvailableLokasiList();
  updateSession(jid, { _availableLokasi: options });

  const regularKec = options.filter((o) => o.type === 'kecamatan');
  const jemputBola = options.filter((o) => o.type === 'jemput_bola');

  let listText = regularKec.map((k, i) => `🏢 ${i + 1}. ${k.nama}`).join('\n');
  if (jemputBola.length > 0) {
    const jbText = jemputBola.map((jb, i) => `${regularKec.length + i + 1}. ${jb.nama}`).join('\n');
    listText += `\n\n🚐 Titik Layanan Jemput Bola atau Keliling:\n${jbText}`;
  }

  // catatan dapat berupa string atau Promise — tunggu di sini supaya paralel dengan
  // pengambilan daftar lokasi di atas, bukan berurutan sebelumnya.
  const catatanTeks = await catatan;

  await sock.sendMessage(jid, {
    text: `👋 Selamat datang di Layanan Adminduk Kota Tegal.\n\n📍 Pilih lokasi pelayanan Anda:\n${listText}\n\n👉 Ketik nomor lokasi untuk memulai pengajuan.\n\n📢 Lainnya:\n• 📋 *STATUS* [nomor antrean]: periksa status\n• 📂 *ANTREAN*: daftar pengajuan Anda\n• ▶️ *LANJUT* [nomor antrean]: lanjutkan unggah dokumen\n• 🔁 *ULANG* [nomor antrean]: unggah ulang dokumen yang ditolak\n• 🚫 *BATAL* [nomor antrean]: batalkan pengajuan\n• 📄 *SYARAT*: lihat persyaratan semua layanan\n• 🏛️ *INFO*: lokasi dan jam layanan TPDK\n• ❓ *BANTUAN*: panduan\n\n💡 Petunjuk: apabila salah memilih, ketik *KEMBALI* (kembali satu langkah) atau *MENU* (kembali ke menu utama).${catatanTeks}`,
  });
}

async function handlePilihKecamatan(sock, jid, text) {
  let session = getSession(jid);
  let options = session._availableLokasi;
  if (!options || !options.length) {
    options = await getAvailableLokasiList();
    updateSession(jid, { _availableLokasi: options });
  }

  const num = parseInt(text.trim());
  if (!num || num < 1 || num > options.length) {
    return sock.sendMessage(jid, {
      text: `📍 Pilih nomor 1-${options.length} sesuai daftar lokasi pelayanan.\n\nKetik *MENU* untuk menu utama.`,
    });
  }

  const selected = options[num - 1];
  if (selected.type === 'jemput_bola') {
    updateSession(jid, {
      kecamatan_id: selected.kecamatan_id,
      kecamatan_nama: selected.lokasi_nama_asli,
      lokasi_id: selected.lokasi_id,
      lokasi_nama: selected.lokasi_nama_asli,
      lokasi_kode: selected.kode,
    });
  } else {
    updateSession(jid, {
      kecamatan_id: selected.kecamatan_id,
      kecamatan_nama: selected.nama,
      lokasi_id: null,
      lokasi_nama: null,
      lokasi_kode: selected.kode,
    });
  }

  setStep(jid, 'pilih_kategori');

  // Kategori yang ditampilkan bergantung lokasi: TPDK kecamatan hanya 5 layanan, MPP dan
  // Kantor Disdukcapil semua layanan (revisi tim IT Disdukcapil, 26-10-2026).
  const daftarKategori = kategoriUntukLokasi(selected);
  updateSession(jid, { _kategori: daftarKategori });

  const lokasiDisplay = selected.lokasi_nama_asli ? `${selected.lokasi_nama_asli} (Jemput Bola)` : selected.nama;
  const list = daftarKategori.map((k, i) => `📁 ${String(i + 1).padStart(2, '0')}. ${k.nama}`).join('\n');
  await sock.sendMessage(jid, {
    text: `📍 Lokasi: ${lokasiDisplay}\n\n📋 Pilih kategori layanan:\n${list}\n\nKetik nomor layanan. Ketik *KEMBALI* untuk mengganti lokasi. Ketik *MENU* untuk menu utama.`,
  });
}

async function handlePilihKategori(sock, jid, text) {
  const session = getSession(jid);
  const daftarKategori = session._kategori?.length ? session._kategori : KATEGORI_LIST;
  const num = parseInt(text.trim());
  if (!num || num < 1 || num > daftarKategori.length) {
    return sock.sendMessage(jid, { text: `📋 Pilih nomor 1-${daftarKategori.length}.\n\nKetik *KEMBALI* untuk mengganti lokasi pelayanan. Ketik *MENU* untuk menu utama.` });
  }
  const kat = daftarKategori[num - 1];
  updateSession(jid, {
    kategori_id: kat.id,
    kategori_nama: kat.nama,
  });

  // Fetch sub-layanan from backend
  try {
    const res = await getLayanan();
    const subs = res.sub.filter((s) => s.kategori_id === kat.id);
    if (!subs.length) {
      return sock.sendMessage(jid, { text: '📋 Tidak ada sub-layanan untuk kategori ini.' });
    }
    updateSession(jid, { _subs: subs });
    setStep(jid, 'pilih_sub');

    const list = subs.map((s, i) => `📌 ${i + 1}. ${s.nama}`).join('\n');
    await sock.sendMessage(jid, { text: `📋 Layanan: ${kat.nama}\n\nPilih jenis:\n${list}\n\nKetik nomor layanan. Ketik *KEMBALI* untuk mengganti kategori. Ketik *MENU* untuk menu utama.` });
  } catch (e) {
    return sock.sendMessage(jid, { text: '⚠️ Data layanan tidak dapat dimuat. Silakan coba kembali beberapa saat lagi.' });
  }
}

async function handlePilihSub(sock, jid, text) {
  const session = getSession(jid);
  const subs = session._subs;
  if (!subs) {
    setStep(jid, 'pilih_kategori');
    return sock.sendMessage(jid, { text: '🔄 Sesi berakhir. Silakan mulai ulang dengan ketik *MENU*.' });
  }
  const num = parseInt(text.trim());
  if (!num || num < 1 || num > subs.length) {
    return sock.sendMessage(jid, { text: `📋 Pilih nomor 1-${subs.length}.\n\nKetik *KEMBALI* untuk mengganti layanan. Ketik *MENU* untuk menu utama.` });
  }
  const sub = subs[num - 1];
  const persyaratan = parsePersyaratan(sub.persyaratan_json);

  // Layanan bertanda kantor_pusat hanya diarahkan keluar TPDK kecamatan. MPP dan Kantor
  // Disdukcapil melayani seluruh kategori, jadi warga di dua lokasi itu tetap boleh mengantre.
  if (
    sub.lokasi === 'kantor_pusat' &&
    !KODE_LOKASI_SEMUA_LAYANAN.includes(String(session.lokasi_kode || '').toUpperCase())
  ) {
    updateSession(jid, { _subs: undefined });
    // Step ikut mundur ke pilih_kategori (sama seperti KEMBALI): kalau tetap 'pilih_sub' tanpa
    // _subs, input berikutnya jatuh ke "Sesi berakhir" padahal pesan menjanjikan KEMBALI.
    setStep(jid, 'pilih_kategori');
    const docList = persyaratan.map((d, i) => `• ${i + 1}. ${d}`).join('\n');
    const katList = KATEGORI_LIST.map((k, i) => `📁 ${String(i + 1).padStart(2, '0')}. ${k.nama}`).join('\n');
    return sock.sendMessage(jid, {
      text: `🏢 Layanan: ${sub.nama}\n\nLayanan ini TIDAK dilayani di TPDK kecamatan, melainkan di ${KANTOR_PUSAT.nama}.\n${KANTOR_PUSAT.alamat}\nTelp: ${KANTOR_PUSAT.telepon}\n\n📄 Dokumen yang perlu dibawa:\n${docList}\n\nJam layanan:\n${KANTOR_PUSAT.jam}\n\nSilakan datang langsung ke kantor tersebut. Layanan adminduk tidak dipungut biaya.\n\nPilih kategori layanan lain:\n${katList}\n\nKetik nomor layanan. Ketik *KEMBALI* untuk memilih lokasi lain. Ketik *MENU* untuk menu utama.`,
    });
  }

  // Layanan tertentu (mis. HPL) meminta data terstruktur tambahan SEBELUM NIK pemohon.
  const fieldTambahan = parseFieldTambahan(sub.field_tambahan_json);

  updateSession(jid, {
    sub_layanan_id: sub.id,
    sub_layanan_nama: sub.nama,
    persyaratan,
    _subs: undefined,
    _fields: fieldTambahan.length ? fieldTambahan : undefined,
    _fieldValues: undefined,
    data_tambahan: null,
  });
  setStep(jid, fieldTambahan.length ? 'input_field_tambahan' : 'input_nik');

  const docList = persyaratan.map((d, i) => `• ${i + 1}. ${d}`).join('\n');
  const hadir = sub.catatan_hadir ? `\nCatatan: ${sub.catatan_hadir}\n` : '';
  const header = `📄 ${session.kategori_nama} - ${sub.nama}\n\nDokumen wajib:\n${docList}\n${hadir}`;
  if (fieldTambahan.length) {
    await sock.sendMessage(jid, {
      text: `${header}\n🧾 Lengkapi data berikut terlebih dahulu (${fieldTambahan.length} data).\n\nMasukkan *${fieldTambahan[0].label}* (${labelFieldTipe(fieldTambahan[0])}):\n\nKetik *KEMBALI* untuk memilih jenis layanan lain. Ketik *MENU* untuk menu utama.`,
    });
  } else {
    await sock.sendMessage(jid, {
      text: `${header}\n🧾 Masukkan NIK (16 digit angka):\n\nKetik *KEMBALI* untuk memilih jenis layanan lain. Ketik *MENU* untuk menu utama.`,
    });
  }
}

// Isi field tambahan satu per satu. Satu pesan = satu field, supaya warga tidak perlu menulis
// format gabungan dan salah tulis bisa ditolak di tempat (bukan setelah semua data masuk).
async function handleInputFieldTambahan(sock, jid, text) {
  const session = getSession(jid);
  const fields = Array.isArray(session._fields) ? session._fields : [];
  const values = session._fieldValues || {};
  const sisa = fields.filter((f) => values[f.key] === undefined);

  // Sesi tertinggal tanpa definisi field (bot restart / bug lupa reset): jangan tahan warga,
  // lanjut saja ke tahap NIK.
  if (!fields.length || !sisa.length) {
    setStep(jid, 'input_nik');
    return sock.sendMessage(jid, { text: '🧾 Masukkan NIK (16 digit angka):' });
  }

  const f = sisa[0];
  let raw = text.trim().replace(/\s+/g, ' ');
  if (!raw) {
    return sock.sendMessage(jid, { text: `⚠️ *${f.label}* tidak boleh kosong. Silakan isi kembali:` });
  }
  if (f.tipe === 'tanggal') {
    const cek = parseTanggalInput(raw);
    if (cek.error) {
      return sock.sendMessage(jid, {
        text: `⚠️ ${f.label} ${cek.error}.\n\nContoh: 25-12-2026\n\nSilakan coba lagi:`,
      });
    }
    raw = cek.nilai;
  }
  if (f.tipe === 'nik' && !/^\d{16}$/.test(raw)) {
    return sock.sendMessage(jid, { text: `⚠️ ${f.label} harus 16 digit angka. Silakan coba lagi:` });
  }
  if (f.tipe === 'nama' && (raw.length < 3 || raw.length > 60 || !/^[A-Za-z.,'\s-]+$/.test(raw))) {
    return sock.sendMessage(jid, { text: `⚠️ ${f.label} harus 3-60 karakter huruf (tanpa angka atau gelar). Contoh: Siti Aminah\n\nSilakan coba lagi:` });
  }
  if (f.tipe === 'teks' && (raw.length < 3 || raw.length > 120)) {
    return sock.sendMessage(jid, { text: `⚠️ ${f.label} harus 3-120 karakter. Silakan coba lagi:` });
  }

  const baru = { ...values, [f.key]: raw };
  const sisaSetelah = fields.filter((x) => baru[x.key] === undefined);

  if (sisaSetelah.length) {
    updateSession(jid, { _fieldValues: baru });
    const berikut = sisaSetelah[0];
    const nomor = fields.length - sisaSetelah.length + 1;
    return sock.sendMessage(jid, {
      text: `✅ ${f.label} tersimpan.\n\n🧾 Data ${nomor} dari ${fields.length}\n\nMasukkan *${berikut.label}* (${labelFieldTipe(berikut)}):`,
    });
  }

  updateSession(jid, { data_tambahan: baru, _fieldValues: undefined });
  setStep(jid, 'input_nik');
  const ringkas = fields.map((x) => `• ${x.label}: ${baru[x.key]}`).join('\n');
  return sock.sendMessage(jid, {
    text: `✅ Data tambahan lengkap:\n${ringkas}\n\n🧾 Masukkan NIK PEMOHON (16 digit angka):\n\nKetik *MENU* untuk menu utama.`,
  });
}

async function handleInputNik(sock, jid, text) {
  const nik = text.trim();
  if (nik.length !== 16 || !/^\d{16}$/.test(nik)) {
    return sock.sendMessage(jid, { text: '⚠️ NIK harus 16 digit angka. Silakan coba lagi:\n\nKetik *KEMBALI* untuk memilih layanan lain. Ketik *MENU* untuk menu utama.' });
  }

  updateSession(jid, { _pendingNik: nik });
  setStep(jid, 'input_nama');

  await sock.sendMessage(jid, {
    text: `✅ NIK diterima.\n\n👤 Selanjutnya, masukkan NAMA LENGKAP pemohon sesuai KTP atau KK.\nNama tersebut akan dilihat petugas pada dasbor, sehingga mohon ditulis lengkap tanpa gelar.\n\nKetik *KEMBALI* untuk memilih layanan lain. Ketik *MENU* untuk menu utama.`,
  });
}

async function handleInputNama(sock, jid, text) {
  const nama = text.trim().replace(/\s+/g, ' ');
  if (nama.length < 3 || nama.length > 60 || !/^[A-Za-z.,'\s-]+$/.test(nama)) {
    return sock.sendMessage(jid, {
      text: '⚠️ Nama harus 3-60 karakter dan hanya berisi huruf (tanpa gelar atau angka). Contoh: Ahmad Fauzi\n\nKetik *MENU* untuk menu utama.',
    });
  }

  const session = getSession(jid);
  updateSession(jid, { _pendingNama: nama });
  setStep(jid, 'konfirmasi_nik');

  const lokasiLabel = session.lokasi_nama ? `Lokasi: ${session.lokasi_nama} (Jemput Bola)` : `Kecamatan: ${session.kecamatan_nama}`;
  // Data tambahan ikut ditampilkan: warga harus bisa memeriksa NIK ibu/ayah dan fasyankes sebelum
  // tiket terbit — setelah tiket dibuat, memperbaikinya butuh petugas.
  const dataTambahanTeks = session.data_tambahan
    ? `\n${Object.entries(session.data_tambahan)
        .map(([k, v]) => {
          const def = (session._fields || []).find((x) => x.key === k);
          return `• ${def ? def.label : k}: ${v}`;
        })
        .join('\n')}`
    : '';
  await sock.sendMessage(jid, {
    text: `🔎 Mohon periksa kembali sebelum melanjutkan:\n\n${lokasiLabel}\nLayanan: ${session.kategori_nama} - ${session.sub_layanan_nama}\nNIK: ${session._pendingNik}\nNama: ${nama}${dataTambahanTeks}\n\nKetik *YA* untuk melanjutkan dan membuat nomor antrean.\nKetik *ULANGI* untuk mengisi ulang NIK dan nama.\nKetik *KEMBALI* untuk memilih layanan lain.\nKetik *MENU* untuk menu utama.`,
  });
}

async function handleKonfirmasiNik(sock, jid, text) {
  const session = getSession(jid);
  const answer = text.trim().toUpperCase();
  const nik = session._pendingNik;
  const nama = session._pendingNama;

  if (answer === 'YA') {
    // Spam guard: max 2 unfinished pengajuan per WA number
    try {
      const check = await hasActivePengajuan(resolveWargaNo(jid));
      if (check.active >= 2) {
        setStep(jid, 'idle');
        return sock.sendMessage(jid, {
          text: '⚠️ Anda masih memiliki 2 pengajuan aktif. Selesaikan atau periksa status pengajuan Anda terlebih dahulu (*STATUS* [nomor antrean]) sebelum membuat pengajuan baru.\n\nKetik *MENU* untuk menu utama.',
        });
      }
    } catch {
      // If check fails, let the flow continue — backend still validates input
    }

    try {
      const res = await createPengajuan({
        kategori_id: session.kategori_id,
        sub_layanan_id: session.sub_layanan_id,
        nik_input: nik,
        // Nama pemohon dikirim ke backend supaya petugas melihat nama warga, bukan "Warga".
        nama_input: nama,
        no_wa: resolveWargaNo(jid),
        kecamatan_id: session.kecamatan_id,
        lokasi_id: session.lokasi_id || null,
        // Layanan berfield tambahan (mis. HPL) mengirim jawabannya sekalian; backend memvalidasi
        // ulang terhadap definisi field di DB, jadi bot tidak bisa jadi satu-satunya penjaga.
        data_tambahan: session.data_tambahan || null,
      });

      if (res && res.error) {
        console.error('[Bot] createPengajuan ditolak backend:', res.error);
        return sock.sendMessage(jid, { text: '⚠️ Maaf, layanan sedang tidak dapat diakses. Silakan coba beberapa saat lagi, atau ketik *MENU* untuk memulai ulang.' });
      }

      updateSession(jid, {
        nik,
        nama,
        pengajuan_id: res.id,
        nomor_antrean: res.nomor_antrean,
        uploaded_docs: [],
        _pendingNik: undefined,
        _pendingNama: undefined,
      });
      setStep(jid, 'upload_dokumen');

      const remaining = session.persyaratan.filter((d) => !session.uploaded_docs.includes(d));
      const lokasiDisplay = session.lokasi_nama
        ? `\nLokasi: ${session.lokasi_nama} (Jemput Bola)`
        : `\nKecamatan: ${session.kecamatan_nama}`;

      // WAJIB return: tanpa ini eksekusi jatuh ke pesan "Ketik YA, ULANGI, KEMBALI, atau MENU."
      // setelah nomor antrean terbit — warga melihat instruksi yang salah dan mengira gagal.
      return sock.sendMessage(jid, {
        text: `🎉 Pengajuan berhasil dibuat.\n\n🎫 Nomor Antrean: ${res.nomor_antrean}\nNama: ${nama}${lokasiDisplay}\nStatus: DIAJUKAN\n\nSilakan unggah dokumen wajib berikut:\n${remaining.map((d, i) => `• ${i + 1}. ${d}`).join('\n')}\n\nKirim dokumen satu per satu (foto atau PDF). Sistem akan menanyakan jenis setiap dokumen.\nKetik *SELESAI* apabila seluruh dokumen sudah diunggah.\nKetik *BATAL* ${res.nomor_antrean} untuk membatalkan pengajuan ini.`,
      });
    } catch (e) {
      // Pemulihan idempoten: response bisa hilang SETELAH backend commit (timeout/jaringan).
      // Kalau tiket DIAJUKAN untuk layanan yang sama sudah terbentuk, pakai tiket itu —
      // jangan buat nomor antrean kedua. Tanpa ini, ULANGI → tiket duplikat.
      try {
        const mine = await getMyPengajuan(resolveWargaNo(jid), 10);
        const tiket = (Array.isArray(mine?.data) ? mine.data : []).find(
          (r) => r.status === 'DIAJUKAN' && r.sub_layanan_id === session.sub_layanan_id
        );
        if (tiket) {
          console.warn('[Bot] createPengajuan sudah ter-commit di backend — pakai tiket', tiket.nomor_antrean);
          updateSession(jid, {
            nik,
            nama,
            pengajuan_id: tiket.id,
            nomor_antrean: tiket.nomor_antrean,
            uploaded_docs: [],
            _pendingNik: undefined,
            _pendingNama: undefined,
          });
          setStep(jid, 'upload_dokumen');

          const remaining = session.persyaratan.filter((d) => !session.uploaded_docs.includes(d));
          const lokasiDisplay = session.lokasi_nama
            ? `\nLokasi: ${session.lokasi_nama} (Jemput Bola)`
            : `\nKecamatan: ${session.kecamatan_nama}`;
          return sock.sendMessage(jid, {
            text: `🎉 Pengajuan berhasil dibuat.\n\n🎫 Nomor Antrean: ${tiket.nomor_antrean}\nNama: ${nama}${lokasiDisplay}\nStatus: DIAJUKAN\n\nSilakan unggah dokumen wajib berikut:\n${remaining.map((d, i) => `• ${i + 1}. ${d}`).join('\n')}\n\nKirim dokumen satu per satu (foto atau PDF). Sistem akan menanyakan jenis setiap dokumen.\nKetik *SELESAI* apabila seluruh dokumen sudah diunggah.\nKetik *BATAL* ${tiket.nomor_antrean} untuk membatalkan pengajuan ini.`,
          });
        }
      } catch {
        // pemeriksaan pemulihan gagal (backend down) — jatuh ke pesan gagal biasa
      }
      return sock.sendMessage(jid, { text: '⚠️ Gagal membuat pengajuan. Ketik *ULANGI* untuk mencoba kembali atau *MENU* untuk menu utama.' });
    }
  } else if (answer === 'ULANGI') {
    updateSession(jid, { _pendingNama: undefined, _pendingNik: undefined });
    setStep(jid, 'input_nik');
    return sock.sendMessage(jid, { text: '🧾 Silakan masukkan NIK (16 digit angka):' });
  } else if (answer === 'KEMBALI') {
    return handleBack(sock, jid, session);
  } else if (answer === 'MENU') {
    return sendWelcome(sock, jid);
  }

  return sock.sendMessage(jid, { text: '❗ Ketik *YA*, *ULANGI*, *KEMBALI*, atau *MENU*.' });
}

// Step-back navigation — undo one step, keep earlier choices
async function handleBack(sock, jid, session) {
  switch (session.step) {
    case 'pilih_kecamatan':
    case 'browse_syarat_kategori':
    case 'input_nik':
    case 'konfirmasi_nik':
      // No safe partial undo for NIK stage — restart selection flow
      return sendWelcome(sock, jid);

    case 'pilih_kategori': {
      return sendWelcome(sock, jid);
    }

    case 'pilih_sub': {
      setStep(jid, 'pilih_kategori');
      const daftarKategori = session._kategori?.length ? session._kategori : KATEGORI_LIST;
      const list = daftarKategori.map((k, i) => `📁 ${String(i + 1).padStart(2, '0')}. ${k.nama}`).join('\n');
      return sock.sendMessage(jid, {
        text: `📋 Pilih kategori layanan:\n${list}\n\nKetik nomor layanan. Ketik *KEMBALI* untuk memilih kecamatan lain. Ketik *MENU* untuk menu utama.`,
      });
    }

    case 'browse_syarat_sub': {
      setStep(jid, 'browse_syarat_kategori');
      const list = KATEGORI_LIST.map((k, i) => `📁 ${String(i + 1).padStart(2, '0')}. ${k.nama}`).join('\n');
      return sock.sendMessage(jid, {
        text: `📄 Persyaratan Layanan
📋 Pilih kategori:\n${list}\n\nKetik nomor kategori. Ketik MENU untuk menu utama.`,
      });
    }

    case 'input_field_tambahan': {
      // Isi ulang data tambahan dari awal; pilihan lokasi/kategori/layanan dipertahankan.
      const fields = Array.isArray(session._fields) ? session._fields : [];
      if (!fields.length) return sendWelcome(sock, jid);
      updateSession(jid, { _fieldValues: undefined });
      setStep(jid, 'input_field_tambahan');
      return sock.sendMessage(jid, {
        text: `🔁 Mengisi ulang data tambahan.\n\nMasukkan *${fields[0].label}* (${labelFieldTipe(fields[0])}):`,
      });
    }

    case 'input_nama': {
      // KEMBALI dari pengisian nama → ulangi pengisian NIK. Pilihan kecamatan/kategori/layanan
      // dipertahankan (dulu jatuh ke default → seluruh alur diulang dari pilih kecamatan).
      setStep(jid, 'input_nik');
      return sock.sendMessage(jid, {
        text: '🧾 Silakan masukkan NIK (16 digit angka):\n\nKetik *KEMBALI* untuk memilih layanan lain. Ketik *MENU* untuk menu utama.',
      });
    }

    case 'upload_dokumen': {
      // Pengajuan sudah dibuat di DB — tawarkan cancel atau tetap
      setStep(jid, 'upload_back_confirm');
      return sock.sendMessage(jid, {
        text: `⚠️ Pengajuan ${session.nomor_antrean} sudah dibuat dan sebagian dokumen mungkin sudah terkirim.\n\nKetik *BATAL* ${session.nomor_antrean} untuk membatalkan pengajuan ini, atau melanjutkan pengiriman dokumen.`,
      });
    }

    case 'await_rating': {
      // Jangan buang konteks rating (dulu jatuh ke sendWelcome → resetSession → rating hilang
      // dan petunjuk "beri penilaian 1-5" jadi menyesatkan). Kembali ke idle, awaiting_rating
      // tetap disimpan sehingga balasan angka 1-5 tetap diterima.
      setStep(jid, 'idle');
      return sock.sendMessage(jid, {
        text: '⭐ Penilaian dapat diberikan pada waktu lain. Cukup balas dengan angka 1-5 untuk memberikan penilaian.\nKetik *MENU* untuk menu utama.',
      });
    }

    case 'pilih_jenis_dokumen': {
      // Warga mundur saat memilih label berkas: buang berkas tmp, kembali ke tahap unggah.
      if (session._pendingUpload?.filepath) {
        await unlink(session._pendingUpload.filepath).catch(() => {});
      }
      updateSession(jid, { _pendingUpload: undefined });
      setStep(jid, 'upload_dokumen');
      return sock.sendMessage(jid, {
        text: `📎 Kembali ke tahap unggah pengajuan ${session.nomor_antrean}. Kirim dokumen yang belum terkirim, atau ketik *SELESAI* jika sudah lengkap.`,
      });
    }

    default:
      return sendWelcome(sock, jid);
  }
}

async function handleUpload(sock, jid, msg) {
  const session = getSession(jid);
  if (!session.pengajuan_id) {
    return sock.sendMessage(jid, { text: '⚠️ Sesi tidak valid. Ketik *MENU* untuk memulai.' });
  }

  let mediaInfo;
  if (msg.message.imageMessage) {
    mediaInfo = msg.message.imageMessage;
  } else if (msg.message.documentMessage) {
    mediaInfo = msg.message.documentMessage;
  } else {
    return sock.sendMessage(jid, { text: '⚠️ Format tidak didukung. Silakan kirim foto atau PDF dokumen.' });
  }

  // Tolak lebih awal tipe berkas yang tidak didukung (Word, ZIP, APK, dsb.) supaya warga diberi
  // tahu sekarang, bukan setelah backend menolak dengan pesan generik.
  const mime = String(mediaInfo.mimetype || '');
  if (mime && !/^(image\/(jpe?g|png)|application\/pdf)$/.test(mime)) {
    return sock.sendMessage(jid, { text: '⚠️ Format tidak didukung. Kirim foto (JPG/PNG) atau PDF dokumen.' });
  }
  // Backend hanya mengenali image/jpeg (ALLOWED_UPLOADS) — image/jpg dari sebagian HP dinormalkan
  // di sini supaya upload tidak ditolak fileFilter backend.
  if (mime === 'image/jpg') mediaInfo = { ...mediaInfo, mimetype: 'image/jpeg' };

  // Cek ukuran sebelum download (backend batas 5MB). fileLength di baileys bisa berupa Long.
  const fl = mediaInfo?.fileLength;
  let sizeBytes = 0;
  if (fl !== undefined && fl !== null) {
    sizeBytes = typeof fl.toNumber === 'function' ? fl.toNumber() : Number(fl);
    if (!Number.isFinite(sizeBytes)) sizeBytes = 0;
  }
  if (sizeBytes && sizeBytes > MAX_MEDIA_BYTES) {
    return sock.sendMessage(jid, { text: '⚠️ Berkas terlalu besar (maksimal 5 MB). Silakan kirim berkas dengan ukuran lebih kecil.' });
  }

  let buffer;
  try {
    buffer = await downloadMedia(sock, msg);
  } catch {
    return sock.sendMessage(jid, { text: '⚠️ Gagal mengunduh berkas. Silakan kirim ulang foto atau PDF tersebut.' });
  }

  const { filepath, mimetype } = await saveMedia(mediaInfo, buffer);

  const remaining = session.persyaratan.filter((d) => !session.uploaded_docs.includes(d));
  if (!remaining.length) {
    try { await unlink(filepath); } catch {}
    return sock.sendMessage(jid, { text: '✅ Semua dokumen sudah diunggah. Ketik *SELESAI*.' });
  }

  // Kalau tinggal satu dokumen, langsung pakai. Kalau masih ada beberapa, WARGA yang menentukan
  // dokumen ini yang mana — bukan urutan kirim. Ini mencegah label tertukar (mis. foto KK
  // tersimpan sebagai "Surat pengantar RT") dan tidak bisa diperbaiki lagi setelah tersimpan.
  if (remaining.length > 1) {
    updateSession(jid, { _pendingUpload: { filepath, mimetype } });
    setStep(jid, 'pilih_jenis_dokumen');
    return sock.sendMessage(jid, {
      text: `📎 Dokumen diterima. Silakan pilih jenis dokumen untuk berkas ini:\n\n${remaining.map((d, i) => `• ${i + 1}. ${d}`).join('\n')}\n\nBalas dengan nomor urut sesuai daftar. Ketik *BATAL KIRIM* untuk menghapus berkas ini.`,
    });
  }

  return uploadDokumenBerlabel(sock, jid, remaining[0], filepath, mimetype);
}

// Warga memilih jenis dokumen untuk file yang barusan dikirim.
async function handlePilihJenisDokumen(sock, jid, text, msg) {
  const session = getSession(jid);
  const pending = session._pendingUpload;
  const upper = text.trim().toUpperCase();

  // A new document arriving before the previous one is labelled must not be dropped: replace the
  // pending file so the warga labels only the latest upload, once.
  if (msg?.message?.imageMessage || msg?.message?.documentMessage) {
    if (pending?.filepath) {
      try { await unlink(pending.filepath); } catch {}
    }
    updateSession(jid, { _pendingUpload: undefined });
    return handleUpload(sock, jid, msg);
  }

  if (upper === 'BATAL KIRIM' || upper === 'BATALKAN') {
    if (pending?.filepath) {
      try { await unlink(pending.filepath); } catch {}
    }
    updateSession(jid, { _pendingUpload: undefined });
    setStep(jid, 'upload_dokumen');
    return sock.sendMessage(jid, { text: '🗑️ Berkas dihapus. Silakan kirim ulang dokumen yang benar, atau ketik *SELESAI*.' });
  }

  if (!pending) {
    setStep(jid, 'upload_dokumen');
    // Sesi bisa tertinggal di tahap ini tanpa berkas tertunda (bot restart, atau bug lupa reset
    // step). Kalau warga langsung mengirim dokumen lagi, proses sebagai upload biasa — jangan
    // paksa dia mengirim ulang berkali-kali.
    if (msg?.message?.imageMessage || msg?.message?.documentMessage) {
      return handleUpload(sock, jid, msg);
    }
    return sock.sendMessage(jid, { text: '⚠️ Berkas tidak ditemukan (kemungkinan sudah kedaluwarsa). Silakan kirim ulang dokumen tersebut.' });
  }

  const remaining = session.persyaratan.filter((d) => !session.uploaded_docs.includes(d));
  const num = parseInt(text.trim(), 10);
  if (!num || num < 1 || num > remaining.length) {
    return sock.sendMessage(jid, {
      text: `📋 Balas dengan nomor 1-${remaining.length} sesuai daftar:\n${remaining.map((d, i) => `• ${i + 1}. ${d}`).join('\n')}\n\nAtau ketik *BATAL KIRIM* untuk menghapus berkas ini.`,
    });
  }

  const jenisDokumen = remaining[num - 1];
  updateSession(jid, { _pendingUpload: undefined });
  // WAJIB reset step: kalau tidak, sesi nyangkut di 'pilih_jenis_dokumen' dan dokumen BERIKUTNYA
  // ikut masuk ke handler ini tanpa berkas tertunda → warga dapat "File tidak ditemukan" padahal
  // tidak ada yang salah (harus kirim ulang). Ini penyebab laporan bug.
  setStep(jid, 'upload_dokumen');
  return uploadDokumenBerlabel(sock, jid, jenisDokumen, pending.filepath, pending.mimetype);
}

// Kirim satu file ke backend dengan label yang sudah pasti, lalu kabari sisa dokumen.
async function uploadDokumenBerlabel(sock, jid, jenisDokumen, filepath, mimetype) {
  const session = getSession(jid);
  const noWa = resolveWargaNo(jid);
  try {
    const res = await uploadDokumen(session.pengajuan_id, filepath, jenisDokumen, mimetype, noWa);
    if (res && res.error) {
      throw new Error(res.error);
    }
    if (!session.uploaded_docs.includes(jenisDokumen)) {
      // Disimpan lewat updateSession (bukan push in-memory) supaya daftar dokumen selamat
      // dari restart bot.
      updateSession(jid, { uploaded_docs: [...session.uploaded_docs, jenisDokumen] });
    }

    const stillRemaining = session.persyaratan.filter((d) => !session.uploaded_docs.includes(d));
    if (stillRemaining.length) {
      await sock.sendMessage(jid, {
        text: `✅ Dokumen diterima: ${jenisDokumen}\nDokumen yang belum terkirim: ${stillRemaining.length} dokumen\n${stillRemaining.map((d, i) => `• ${i + 1}. ${d}`).join('\n')}\n\nSilakan kirim dokumen berikutnya, atau ketik *MENU* untuk menu utama.`,
      });
    } else {
      await sock.sendMessage(jid, {
        text: `✅ Dokumen diterima: ${jenisDokumen}\n\nSemua dokumen sudah lengkap.\nKetik *SELESAI* untuk mengirim pengajuan ini.`,
      });
    }
  } catch (e) {
    console.error('[Bot] uploadDokumen gagal:', e?.message || e);
    await sock.sendMessage(jid, { text: '⚠️ Gagal mengunggah dokumen. Silakan kirim ulang berkas ini beberapa saat lagi.' });
  } finally {
    // File tmp dibuang setelah percobaan (berhasil maupun gagal) — asli sudah tersimpan di backend.
    try { await unlink(filepath); } catch {}
  }
}

async function handleFinalize(sock, jid) {
  const session = getSession(jid);
  if (!session.pengajuan_id) {
    return sock.sendMessage(jid, { text: '⚠️ Tidak ada pengajuan aktif. Ketik *HALO* untuk memulai pengajuan baru.' });
  }

  // Keputusan lengkap/tidak ditentukan SERVER, bukan daftar dokumen di sesi lokal. Kalau bot
  // pernah restart (atau warga melanjutkan lewat LANJUT), daftar lokal kosong padahal berkas
  // sudah diterima — dengan cek lokal, warga terjebak tidak bisa mengirim pengajuan.
  try {
    const res = await finalizeUpload(session.pengajuan_id, resolveWargaNo(jid));
    if (res && res.error) {
      const kurang = Array.isArray(res.dokumen_kurang) ? res.dokumen_kurang : [];
      if (kurang.length) {
        // Sinkronkan daftar dokumen lokal dengan yang benar-benar tersimpan di server, supaya
        // warga hanya diminta mengirim berkas yang belum diterima (bukan mengulang semuanya).
        updateSession(jid, {
          uploaded_docs: Array.isArray(res.dokumen_terkirim) ? res.dokumen_terkirim : session.uploaded_docs,
        });
        return sock.sendMessage(jid, {
          text: `⚠️ Belum dapat dikirim. Dokumen berikut belum diterima oleh sistem:\n${kurang.map((d, i) => `• ${i + 1}. ${d}`).join('\n')}\n\nKirim dokumen di atas, lalu ketik *SELESAI* kembali.\nKetik *STATUS* ${session.nomor_antrean} untuk memeriksa status.`,
        });
      }
      console.error('[Bot] finalizeUpload ditolak backend:', res.error);
      return sock.sendMessage(jid, { text: '⚠️ Maaf, gagal mengirim pengajuan. Silakan ketik *SELESAI* kembali beberapa saat lagi.' });
    }

    const lokasiDisplay = session.lokasi_nama ? `Lokasi: ${session.lokasi_nama} (Jemput Bola)` : `Kecamatan: ${session.kecamatan_nama}`;
    await sock.sendMessage(jid, {
      text: `🎉 Pengajuan ${session.nomor_antrean} berhasil dikirim.\n\nNomor Antrean: ${session.nomor_antrean}\n${lokasiDisplay}\nLayanan: ${session.kategori_nama} - ${session.sub_layanan_nama}\nNIK: ${session.nik}\nStatus: MENUNGGU VERIFIKASI\n\nPetugas akan memverifikasi dokumen Anda. Anda akan menerima notifikasi apabila terdapat pembaruan.\n\nKetik *STATUS* ${session.nomor_antrean} untuk memeriksa status kapan saja.\nKetik *MENU* untuk menu utama.`,
    });
    resetSession(jid);
  } catch (e) {
    await sock.sendMessage(jid, { text: '⚠️ Gagal menyelesaikan pengajuan. Silakan coba kembali.' });
  }
}

async function sendStatus(sock, jid, nomor) {
  try {
    const { getStatusByNomor } = await import('../services/api.js');
    const res = await getStatusByNomor(nomor, resolveWargaNo(jid));
    if (res.error) {
      // Backend membedakan 403 (tiket ada, nomor bukan pemilik) dan 404 (tiket tidak ada);
      // jangan keduanya ditampilkan sebagai "tidak ditemukan". Kegagalan non-JSON backend
      // (proxy 502 → invalid_response) BUKAN berarti tiket tidak ada.
      const pesanError = String(res.error);
      if (/tidak sesuai/i.test(pesanError)) {
        return sock.sendMessage(jid, { text: '⛔ Nomor WhatsApp tidak sesuai dengan pemohon. Hanya nomor pembuat pengajuan yang dapat memeriksa status ini.' });
      }
      if (pesanError === 'invalid_response') {
        return sock.sendMessage(jid, { text: '⏳ Sistem sedang sibuk. Silakan coba beberapa saat lagi.' });
      }
      return sock.sendMessage(jid, { text: `❌ Pengajuan ${nomor} tidak ditemukan.` });
    }
    const statusEmoji = STATUS_EMOJI[res.status] || '📋';
    let msg = `${statusEmoji} Pengajuan ${res.nomor_antrean}\nStatus: ${res.status}`;
    if (res.kategori_nama && res.sub_layanan_nama) {
      msg += `\n📋 Layanan: ${res.kategori_nama} - ${res.sub_layanan_nama}`;
    }
    if (res.lokasi_nama) {
      msg += `\n📍 Lokasi: ${res.lokasi_nama} (Jemput Bola)`;
    } else if (res.kecamatan_nama) {
      msg += `\n📍 Kecamatan: ${res.kecamatan_nama}`;
    }
    if (res.catatan_petugas) msg += `\n📝 Catatan: ${res.catatan_petugas}`;
    if (res.estimasi_selesai && res.status === 'DIPROSES') {
      msg += `\n⏰ Perkiraan selesai: ${res.estimasi_selesai.slice(11, 16)} WIB`;
    }

    // Posisi & estimasi hanya relevan untuk tiket di antrean hari yang sama.
    if (OPEN_STATUSES.includes(res.status)) {
      msg += `\n\n🔢 Posisi antrean: ${res.posisi_antrean} dari ${res.total_antrean_aktif} antrean aktif`;
      if (res.estimasi_tunggu_menit > 0) {
        msg += `\n⏰ Perkiraan tunggu: ± ${res.estimasi_tunggu_menit} menit`;
      }
    }

    if (res.status === 'INVALID') {
      msg += `\n\n❌ Dokumen ditolak. Ketik *ULANG* ${res.nomor_antrean} untuk mengunggah ulang dokumen.`;
    }
    if (res.status === 'DIAJUKAN') {
      msg += `\n\n⏳ Pengajuan belum selesai (dokumen belum lengkap). Ketik *LANJUT* ${res.nomor_antrean} untuk melanjutkan unggahan dokumen.`;
    }
    if (res.status === 'EXPIRED') {
      msg += `\n\n⌛ Pengajuan ditutup otomatis karena tidak dilanjutkan. Ketik *HALO* untuk membuat pengajuan baru.`;
    }
    if (res.status === 'DIAMBIL') {
      // HPL = layanan pendaftaran: tidak ada dokumen fisik, jadi kata "melaporkan" yang benar.
      msg += res.khusus_superadmin
        ? `\n\n📦 Pendaftaran sudah dilaporkan. Proses pendaftaran selesai; pengingat jadwal tetap berjalan sampai tanggalnya.`
        : `\n\n📦 Dokumen sudah diserahkan. Pengajuan telah selesai sepenuhnya.`;
    }

    await sock.sendMessage(jid, { text: msg });
  } catch (e) {
    console.error('[Bot] STATUS gagal:', e);
    await sock.sendMessage(jid, { text: '⚠️ Gagal memeriksa status. Pastikan nomor antrean benar.' });
  }
}

// --- SYARAT browse mode (view requirements without creating pengajuan) ---
async function handleSyaratStart(sock, jid) {
  resetSession(jid);
  setStep(jid, 'browse_syarat_kategori');
  const list = KATEGORI_LIST.map((k, i) => `📁 ${String(i + 1).padStart(2, '0')}. ${k.nama}`).join('\n');
  await sock.sendMessage(jid, {
    text: `📄 Persyaratan Layanan Adminduk\n\n📋 Pilih kategori:\n${list}\n\nKetik nomor kategori. Ketik *MENU* untuk menu utama.`,
  });
}

async function handleBrowseSyaratKategori(sock, jid, text) {
  const num = parseInt(text.trim());
  if (!num || num < 1 || num > KATEGORI_LIST.length) {
    return sock.sendMessage(jid, { text: `📋 Pilih nomor 1-${KATEGORI_LIST.length}. Atau ketik *KEMBALI* atau *MENU* untuk kembali.` });
  }
  const kat = KATEGORI_LIST[num - 1];

  try {
    const res = await getLayanan();
    const subs = res.sub.filter((s) => s.kategori_id === kat.id);
    if (!subs.length) {
      return sock.sendMessage(jid, { text: '📋 Tidak ada sub-layanan untuk kategori ini.' });
    }
    updateSession(jid, { _browseSubs: subs, _browseKat: kat.nama });
    setStep(jid, 'browse_syarat_sub');

    const list = subs.map((s, i) => `📌 ${i + 1}. ${s.nama}`).join('\n');
    await sock.sendMessage(jid, { text: `📋 ${kat.nama}\n\nPilih jenis layanan:\n${list}\n\nKetik nomor layanan. Ketik *KEMBALI* untuk mengganti kategori. Ketik *MENU* untuk menu utama.` });
  } catch {
    return sock.sendMessage(jid, { text: '⚠️ Data layanan tidak dapat dimuat. Silakan coba kembali beberapa saat lagi.' });
  }
}

async function handleBrowseSyaratSub(sock, jid, text) {
  const session = getSession(jid);
  const subs = session._browseSubs;
  if (!subs) {
    setStep(jid, 'idle');
    return sendWelcome(sock, jid);
  }
  const num = parseInt(text.trim());
  if (!num || num < 1 || num > subs.length) {
    return sock.sendMessage(jid, { text: `📋 Pilih nomor 1-${subs.length}. Atau ketik *KEMBALI* atau *MENU* untuk kembali.` });
  }
  const sub = subs[num - 1];
  const persyaratan = parsePersyaratan(sub.persyaratan_json);
  const docList = persyaratan.map((d, i) => `• ${i + 1}. ${d}`).join('\n');

  const msg = `📄 Informasi Persyaratan\n\nKategori: ${session._browseKat}\nLayanan: ${sub.nama}\n\nDokumen wajib:\n${docList}\n${sub.formulir ? `\nFormulir: ${sub.formulir}\n` : ''}Perkiraan proses: ${sub.estimasi_menit} menit\n\nKetik *SYARAT* untuk melihat layanan lain. Ketik *HALO* untuk memulai pengajuan.`;
  resetSession(jid);
  await sock.sendMessage(jid, { text: msg });
}

async function sendInfoTbdk(sock, jid) {
  const info = INFO_TPDK;
  // Kantor Disdukcapil bukan TPDK: sudah tampil sebagai kantor pusat di kepala pesan INFO.
  const kecList = KECAMATAN_LIST.filter((k) => k.kode !== 'DSC')
    .map((k) => `• 🏢 ${k.nama}`)
    .join('\n');

  let jemputBolaSection = '';
  try {
    const res = await getActiveLokasi();
    if (res?.data && Array.isArray(res.data) && res.data.length > 0) {
      const items = res.data.map((l) => {
        const tgl = l.tanggal_mulai ? (l.tanggal_selesai && l.tanggal_selesai !== l.tanggal_mulai ? `${l.tanggal_mulai} s.d. ${l.tanggal_selesai}` : l.tanggal_mulai) : '';
        const jam = l.jam_layanan ? ` (${l.jam_layanan})` : '';
        const tglJam = (tgl || jam) ? `\n   Jadwal: ${tgl}${jam}` : '';
        const ket = l.keterangan ? `\n   Catatan: ${l.keterangan}` : '';
        return `• *${l.nama}*\n   Lokasi: ${l.alamat}${l.kecamatan_nama ? ` (Kec. ${l.kecamatan_nama})` : ''}${tglJam}${ket}`;
      }).join('\n\n');
      jemputBolaSection = `\n\n🚐 Jadwal Perekaman Jemput Bola atau Keliling Aktif:\n${items}`;
    }
  } catch {
    // Fail soft if backend is temporarily unreachable
  }

  const msg = `🏛️ Info Lokasi & Jam Layanan\n\n🏢 ${info.pusat.nama}\n${info.pusat.alamat}\nTelp: ${info.pusat.telepon}\n\n${info.mpp.nama}\n${info.mpp.alamat}\nTelp/WA: ${info.mpp.telepon}\n\nTPDK tersedia di 4 kantor kecamatan:\n${kecList}${jemputBolaSection}\n\nJam layanan:\n${info.jamPelayanan.map((j) => `• ${j}`).join('\n')}\n\n${info.catatan.join('\n')}\n\nAplikasi resmi: ${APLIKASI_RESMI.nama}\nKeterangan: ${APLIKASI_RESMI.keterangan}\n\nKetik *HALO* untuk memulai pengajuan atau *SYARAT* untuk melihat persyaratan.`;
  await sock.sendMessage(jid, { text: msg });
}

async function handleCancel(sock, jid, nomor) {
  try {
    const res = await cancelPengajuan(nomor, resolveWargaNo(jid));
    if (res.error) {
      return sock.sendMessage(jid, { text: `❌ Pengajuan ${nomor} tidak ditemukan atau sudah diproses (hanya status DIAJUKAN yang dapat dibatalkan).` });
    }
    const session = getSession(jid);
    if (session.pengajuan_id && session.nomor_antrean === nomor) {
      resetSession(jid);
    }
    await sock.sendMessage(jid, { text: `🚫 Pengajuan ${nomor} berhasil dibatalkan.\n\nKetik *HALO* untuk membuat pengajuan baru.` });
  } catch (e) {
    console.error('[Bot] BATAL gagal:', e);
    await sock.sendMessage(jid, { text: '⚠️ Gagal membatalkan pengajuan. Pastikan nomor antrean benar.' });
  }
}

async function handleReopen(sock, jid, nomor) {
  try {
    const res = await reopenPengajuan(nomor, resolveWargaNo(jid));
    if (res.error) {
      return sock.sendMessage(jid, { text: `❌ Pengajuan ${nomor} tidak ditemukan atau tidak dapat diajukan ulang.` });
    }

    resetSession(jid);
    const terkirim = Array.isArray(res.dokumen_terkirim) ? res.dokumen_terkirim : [];
    const kurang = Array.isArray(res.dokumen_kurang) && res.dokumen_kurang.length
      ? res.dokumen_kurang
      : res.persyaratan.filter((d) => !terkirim.includes(d));

    updateSession(jid, {
      kecamatan_id: res.kecamatan_id,
      kecamatan_nama: res.kecamatan_nama,
      kategori_id: res.kategori_id,
      kategori_nama: res.kategori_nama,
      sub_layanan_id: res.sub_layanan_id,
      sub_layanan_nama: res.sub_layanan_nama,
      pengajuan_id: res.id,
      nomor_antrean: res.nomor_antrean,
      persyaratan: res.persyaratan,
      uploaded_docs: terkirim,
    });
    setStep(jid, 'upload_dokumen');

    const alasan = res.catatan_penolakan ? `\nAlasan penolakan petugas: ${res.catatan_penolakan}\n` : '';
    const daftar = kurang.length
      ? `Dokumen yang perlu dikirim ulang:\n${kurang.map((d, i) => `• ${i + 1}. ${d}`).join('\n')}\n\nDokumen yang sudah diterima sebelumnya tetap tersimpan, sehingga tidak perlu dikirim ulang.`
      : 'Semua dokumen sudah diterima. Ketik *SELESAI* untuk mengirim ulang pengajuan.';
    await sock.sendMessage(jid, {
      text: `🔁 Pengajuan ${res.nomor_antrean} dibuka ulang.${alasan}\n${daftar}\n\nKirim dokumen (foto atau PDF), lalu ketik *SELESAI*.`,
    });
  } catch (e) {
    console.error('[Bot] ULANG gagal:', e);
    await sock.sendMessage(jid, { text: '⚠️ Gagal membuka ulang pengajuan. Pastikan nomor antrean benar dan statusnya INVALID.' });
  }
}

// LANJUT <nomor>: bangun ulang sesi dari data pengajuan yang tersimpan di backend.
// Ini jalur pemulihan setelah bot restart (sesi in-memory hilang) atau warga berhenti di tengah.
async function handleLanjut(sock, jid, nomor) {
  try {
    const res = await resumePengajuan(nomor, resolveWargaNo(jid));
    if (res.error) {
      console.error('[Bot] resumePengajuan ditolak backend:', res.error);
      return sock.sendMessage(jid, { text: `⚠️ Maaf, tidak dapat melanjutkan ${nomor} saat ini. Silakan coba beberapa saat lagi.` });
    }

    resetSession(jid);
    const terkirim = Array.isArray(res.dokumen_terkirim) ? res.dokumen_terkirim : [];
    const kurang = Array.isArray(res.dokumen_kurang) ? res.dokumen_kurang : [];

    updateSession(jid, {
      kecamatan_id: res.kecamatan_id,
      kecamatan_nama: res.kecamatan_nama,
      kategori_id: res.kategori_id,
      kategori_nama: res.kategori_nama,
      sub_layanan_id: res.sub_layanan_id,
      sub_layanan_nama: res.sub_layanan_nama,
      pengajuan_id: res.id,
      nomor_antrean: res.nomor_antrean,
      persyaratan: res.persyaratan,
      uploaded_docs: terkirim,
    });
    setStep(jid, 'upload_dokumen');

    const alasan = res.catatan_petugas ? `\nCatatan petugas: ${res.catatan_petugas}\n` : '';
    const daftar = kurang.length
      ? `Dokumen yang belum diterima:\n${kurang.map((d, i) => `• ${i + 1}. ${d}`).join('\n')}`
      : 'Semua dokumen sudah diterima.';

    await sock.sendMessage(jid, {
      text: `▶️ Melanjutkan pengajuan ${res.nomor_antrean}.\nLayanan: ${res.kategori_nama} - ${res.sub_layanan_nama}\nKecamatan: ${res.kecamatan_nama}${alasan}\n${daftar}\n\nKirim dokumen (foto atau PDF), lalu ketik *SELESAI*.`,
    });
  } catch (e) {
    console.error('[Bot] LANJUT gagal:', e);
    await sock.sendMessage(jid, { text: '⚠️ Gagal melanjutkan pengajuan. Pastikan nomor antrean benar.' });
  }
}

// ANTREAN: daftar pengajuan milik nomor ini — bukan cuma menyuruh mengetik STATUS.
async function sendActiveAntrean(sock, jid) {
  const noWa = resolveWargaNo(jid);
  try {
    const res = await getMyPengajuan(noWa);
    if (res && res.error) {
      // Gagal non-JSON / backend error jangan dibalas "belum ada pengajuan" — itu info salah.
      return sock.sendMessage(jid, {
        text: '⚠️ Gagal mengambil daftar pengajuan. Silakan coba beberapa saat lagi.\n\nUntuk satu pengajuan, ketik: *STATUS* [nomor antrean], contoh: *STATUS* MPP-001',
      });
    }
    const rows = Array.isArray(res.data) ? res.data : [];
    if (!rows.length) {
      return sock.sendMessage(jid, {
        text: '📭 Belum ada pengajuan atas nomor ini.\n\nKetik *HALO* untuk memulai pengajuan baru, atau *SYARAT* untuk melihat persyaratan layanan.',
      });
    }

    const label = {
      DIAJUKAN: 'belum melengkapi unggahan dokumen',
      MENUNGGU_VERIFIKASI: 'menunggu verifikasi petugas',
      VALID: 'dokumen valid, menunggu diproses',
      INVALID: 'dokumen ditolak',
      DIPROSES: 'sedang diproses',
      SELESAI: 'selesai, dokumen siap diambil',
      DIAMBIL: 'sudah diambil warga',
      DIAMBIL_HPL: 'sudah melaporkan',
      CANCELED: 'dibatalkan',
      EXPIRED: 'kedaluwarsa (tidak dilanjutkan)',
    };

    const baris = rows.map((r) => {
      // Tiket layanan khusus Superadmin (mis. HPL) bersifat pendaftaran: DIAMBIL dibaca
      // "sudah melaporkan". Label dipilih per baris, bukan diubah global.
      const labelStatus = r.status === 'DIAMBIL' && r.khusus_superadmin ? label.DIAMBIL_HPL : label[r.status];
      let baris1 = `• ${STATUS_EMOJI[r.status] || '📋'} ${r.nomor_antrean} - ${r.status} (${labelStatus || 'status tidak dikenal'})`;
      const locDisplay = r.lokasi_nama ? `${r.lokasi_nama} (Jemput Bola)` : r.kecamatan_nama;
      baris1 += `\n  ${r.kategori_nama} - ${r.sub_nama} (${locDisplay})`;
      if (r.status === 'DIAJUKAN') baris1 += `\n  - ketik LANJUT ${r.nomor_antrean} untuk melanjutkan`;
      if (r.status === 'INVALID') baris1 += `\n  - ketik ULANG ${r.nomor_antrean} untuk mengirim dokumen baru`;
      if (r.status === 'SELESAI' && !r.rating) baris1 += `\n  - beri penilaian 1-5 (cukup ketik angkanya)`;
      return baris1;
    }).join('\n\n');

    await sock.sendMessage(jid, {
      text: `📋 Pengajuan atas nomor ini (${rows.length}):\n\n${baris}\n\nKetik *STATUS* [nomor] untuk rincian satu pengajuan.\nKetik *HALO* untuk pengajuan baru.`,
    });
  } catch (e) {
    console.error('[Bot] ANTREAN gagal:', e);
    await sock.sendMessage(jid, {
      text: '⚠️ Gagal mengambil daftar pengajuan. Silakan coba beberapa saat lagi.\n\nUntuk satu pengajuan, ketik: *STATUS* [nomor antrean], contoh: *STATUS* MPP-001',
    });
  }
}

// Resume rating saat warga mengetik angka di idle tanpa konteks rating (prompt terlewat).
// Ambil tiket SELESAI/DIAMBIL terbaru yang belum dinilai dari backend, pasang konteksnya,
// lalu jalankan handler rating yang sama.
async function handleRatingResume(sock, jid, rating) {
  try {
    const mine = await getMyPengajuan(resolveWargaNo(jid), 10);
    const tiket = (Array.isArray(mine?.data) ? mine.data : []).find(
      (r) => (r.status === 'SELESAI' || r.status === 'DIAMBIL') && !r.rating
    );
    if (!tiket) {
      return sock.sendMessage(jid, {
        text: '⭐ Tidak ada pengajuan yang dapat dinilai saat ini. Penilaian tersedia setelah pengajuan Anda berstatus SELESAI.\n\nKetik *MENU* untuk menu utama.',
      });
    }
    updateSession(jid, { awaiting_rating: tiket.id, nomor_antrean: tiket.nomor_antrean });
    setStep(jid, 'await_rating');
    return handleRating(sock, jid, rating);
  } catch (e) {
    console.error('[Bot] resume rating gagal:', e?.message || e);
    return sock.sendMessage(jid, { text: '⚠️ Gagal memuat pengajuan. Silakan coba beberapa saat lagi.' });
  }
}

async function handleRating(sock, jid, rating) {
  const session = getSession(jid);
  if (!session.awaiting_rating) {
    return sock.sendMessage(jid, { text: '⭐ Tidak ada pengajuan yang dapat dinilai.' });
  }
  try {
    const res = await submitRating(session.awaiting_rating, rating, null, resolveWargaNo(jid));
    // Backend menolak dengan 403/409 (nomor bukan pemilik / sudah dinilai / bukan SELESAI) —
    // jangan dibalas "Terima kasih" dan jangan hapus konteks rating, supaya warga bisa mencoba lagi.
    if (res && res.error) {
      console.error('[Bot] submitRating ditolak backend:', res.error);
      const detail = res.error === 'invalid_response' ? null : res.error;
      return sock.sendMessage(jid, {
        text: detail ? `⚠️ Penilaian tidak diterima: ${detail}.` : 'Gagal mengirim penilaian. Silakan coba kembali beberapa saat lagi.',
      });
    }
    await sock.sendMessage(jid, { text: `🙏 Terima kasih atas penilaian Anda (${rating}/5). Masukan tersebut kami gunakan untuk meningkatkan layanan.` });
    resetSession(jid);
  } catch (e) {
    console.error('[Bot] handleRating gagal:', e);
    await sock.sendMessage(jid, { text: '⚠️ Gagal mengirim penilaian. Silakan coba kembali beberapa saat lagi.' });
  }
}

async function downloadMedia(sock, msg) {
  const { downloadMediaMessage } = await import('@whiskeysockets/baileys');
  return await downloadMediaMessage(msg, 'buffer', {});
}

// Send notification to warga (called by notification poller)
export async function sendNotification(sock, jid, message) {
  await sock.sendMessage(jid, { text: message });
}

// Minta rating setelah notifikasi SELESAI. Lokasi pengambilan TIDAK diulang di sini:
// notifikasi SELESAI dari backend sudah menyebut tempat yang benar (kantor kecamatan atau
// Kantor Disdukcapil untuk layanan yang hanya dilayani di sana). Mengulanginya di sini
// berisiko menyebut tempat yang salah.
export async function promptRating(sock, jid, pengajuanId, nomorAntrean) {
  updateSession(jid, { awaiting_rating: pengajuanId, nomor_antrean: nomorAntrean });
  setStep(jid, 'await_rating');
  await sock.sendMessage(jid, {
    text: `⭐ Pengajuan ${nomorAntrean} sudah selesai.\n\nSeberapa puas Anda terhadap layanan ini? Balas dengan angka 1-5 (1 = kurang, 5 = sangat puas).`,
  });
}
