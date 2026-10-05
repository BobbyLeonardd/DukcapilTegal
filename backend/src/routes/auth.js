import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { getDb } from '../db/index.js';
import { generateToken, authMiddleware } from '../middleware/auth.js';

const router = Router();

// Pengaman brute-force per (IP + akun): HANYA percobaan dengan password SALAH yang dihitung.
// Password benar selalu dilayani dan sekaligus menghapus hitungan gagal, jadi petugas yang salah
// ketik beberapa kali — atau berganti-ganti akun saat presentasi — tidak pernah terkunci.
// Dihitung per akun, bukan per IP saja, supaya kegagalan satu akun tidak memblokir akun lain
// dari kantor yang sama (semua petugas TPDK biasanya keluar lewat satu IP/NAT).
const BATAS_GAGAL = 10;
const JENDELA_GAGAL_MS = 15 * 60 * 1000;
const percobaanGagal = new Map();

// Guard kedua per AKUN (bukan per IP+akun): brute force merotasi IP terhadap satu akun
// tidak lolos dari penghitung ini. Batasnya longgar (30 gagal/15 menit) supaya pengguna
// sah di NAT yang sama tidak ikut terkunci, tapi percobaan terdistribusi tetap buntu.
const BATAS_AKUN = 30;
const percobaanGagalAkun = new Map();

function kunciPercobaan(req, username) {
  return `${req.ip}|${String(username).trim().toLowerCase()}`;
}

function kunciAkun(username) {
  return String(username).trim().toLowerCase();
}

function catatGagal(req, username) {
  const kunci = kunciPercobaan(req, username);
  const sekarang = Date.now();
  const catatan = percobaanGagal.get(kunci);
  const jumlah = catatan && catatan.kedaluwarsa > sekarang ? catatan.jumlah + 1 : 1;
  percobaanGagal.set(kunci, { jumlah, kedaluwarsa: sekarang + JENDELA_GAGAL_MS });

  const kunciA = kunciAkun(username);
  const catatanA = percobaanGagalAkun.get(kunciA);
  const jumlahA = catatanA && catatanA.kedaluwarsa > sekarang ? catatanA.jumlah + 1 : 1;
  percobaanGagalAkun.set(kunciA, { jumlah: jumlahA, kedaluwarsa: sekarang + JENDELA_GAGAL_MS });
  return jumlah;
}

function lupakanGagal(req, username) {
  percobaanGagal.delete(kunciPercobaan(req, username));
  percobaanGagalAkun.delete(kunciAkun(username));
}

function sisaBlokir(req, username, jumlah) {
  const sekarang = Date.now();
  let sisa = 0;
  if (jumlah >= BATAS_GAGAL) {
    const catatan = percobaanGagal.get(kunciPercobaan(req, username));
    sisa = catatan ? Math.max(1, Math.ceil((catatan.kedaluwarsa - sekarang) / 1000)) : 0;
  }
  const jumlahA = percobaanGagalAkun.get(kunciAkun(username));
  if (jumlahA && jumlahA.jumlah >= BATAS_AKUN) {
    const sisaA = Math.max(1, Math.ceil((jumlahA.kedaluwarsa - sekarang) / 1000));
    sisa = Math.max(sisa, sisaA);
  }
  return sisa;
}

// Buang catatan yang sudah kedaluwarsa supaya memori tidak tumbuh tanpa batas.
setInterval(() => {
  const sekarang = Date.now();
  for (const [kunci, catatan] of percobaanGagal) {
    if (catatan.kedaluwarsa <= sekarang) percobaanGagal.delete(kunci);
  }
  for (const [kunci, catatan] of percobaanGagalAkun) {
    if (catatan.kedaluwarsa <= sekarang) percobaanGagalAkun.delete(kunci);
  }
  for (const [kunci, catatan] of percobaanUbahSandi) {
    if (catatan.kedaluwarsa <= sekarang) percobaanUbahSandi.delete(kunci);
  }
}, JENDELA_GAGAL_MS).unref();

// Rate limit for PATCH /me: the route verifies the CURRENT password while holding a valid
// session, so without a cap a stolen session becomes an unlimited password oracle. 5 attempts
// / 15 min per (IP + account), counting every attempt. Unlike login, a successful change here
// does not need to keep the door open forever — the caller already proved the old password.
const BATAS_UBAH_SANDI = 5;
const JENDELA_UBAH_SANDI_MS = 15 * 60 * 1000;
const percobaanUbahSandi = new Map();

function limitUbahSandi(req, res, next) {
  const kunci = `${req.ip}|${req.user.id}`;
  const sekarang = Date.now();
  const catatan = percobaanUbahSandi.get(kunci);
  const jumlah = catatan && catatan.kedaluwarsa > sekarang ? catatan.jumlah + 1 : 1;
  percobaanUbahSandi.set(kunci, { jumlah, kedaluwarsa: sekarang + JENDELA_UBAH_SANDI_MS });
  if (jumlah > BATAS_UBAH_SANDI) {
    const sisa = Math.max(1, Math.ceil((percobaanUbahSandi.get(kunci).kedaluwarsa - sekarang) / 1000));
    res.set('Retry-After', String(sisa));
    return res.status(429).json({ error: 'Terlalu banyak percobaan. Coba lagi dalam 15 menit.' });
  }
  next();
}

// Compared against when the username does not exist, so a missing account costs the same CPU
// time as a real verify — login timing must not reveal which usernames are registered.
const HASH_PALSU = bcrypt.hashSync('dukcapil-timing-equalizer', 10);

router.post('/login', async (req, res, next) => {
  try {
    const { username, password } = req.body || {};
    // Guard tipe: body non-string (mis. {username:{}}) dulu membuat bind better-sqlite3 melempar
    // dan endpoint membalas 500, bukan 400.
    if (typeof username !== 'string' || typeof password !== 'string' || !username || !password) {
      return res.status(400).json({ error: 'Username dan password wajib diisi' });
    }

    const db = getDb();
    const petugas = db.prepare('SELECT * FROM petugas WHERE username = ?').get(username);
    // Async bcrypt.compare: compareSync blocks the event loop ~100ms per attempt (CPU DoS).
    const valid = await bcrypt.compare(password, petugas ? petugas.password_hash : HASH_PALSU);

    if (!valid) {
      const jumlah = catatGagal(req, username);
      const sisa = sisaBlokir(req, username, jumlah);
      if (sisa > 0) {
        res.set('Retry-After', String(sisa));
        return res.status(429).json({ error: 'Terlalu banyak percobaan login yang gagal. Coba lagi dalam 15 menit.' });
      }
      return res.status(401).json({ error: 'Username atau password salah' });
    }

    lupakanGagal(req, username);

    const kec = petugas.kecamatan_id
      ? db.prepare('SELECT id, nama, kode_antrean FROM kecamatan WHERE id = ?').get(petugas.kecamatan_id)
      : null;

    const token = generateToken(petugas);
    res.json({
      token,
      user: {
        id: petugas.id,
        username: petugas.username,
        nama: petugas.nama,
        role: petugas.role,
        kecamatan: kec,
      },
    });
  } catch (err) {
    // Express 4 does not catch rejected promises — without this any throw kills the process.
    next(err);
  }
});

// Ubah KATA SANDI akun sendiri. Username TIDAK dapat diubah sendiri (identitas akun; pengelolaan
// username hanya oleh Superadmin, fitur terpisah). Wajib verifikasi kata sandi saat ini supaya
// sesi yang valid (mis. komputer ditinggal login) tidak bisa diganti kredensialnya begitu saja.
// Semua role terautentikasi. Token diterbitkan ulang.
router.patch('/me', authMiddleware, limitUbahSandi, async (req, res, next) => {
  try {
    const db = getDb();
    const { new_username, current_password, new_password } = req.body || {};
    const id = req.user.id;

    if (!current_password) {
      return res.status(400).json({ error: 'Kata sandi saat ini wajib diisi untuk mengonfirmasi perubahan' });
    }

    const akun = db.prepare('SELECT username, password_hash, nama, role, kecamatan_id FROM petugas WHERE id = ?').get(id);
    if (!akun) {
      return res.status(404).json({ error: 'Akun tidak ditemukan' });
    }

    const cocok = await bcrypt.compare(current_password, akun.password_hash);
    if (!cocok) {
      return res.status(401).json({ error: 'Kata sandi saat ini salah' });
    }

    // Username tidak dapat diubah sendiri. Tolak bila ada upaya menggantinya (beda dari yang sekarang).
    if (
      new_username !== undefined &&
      new_username !== null &&
      String(new_username).trim() !== '' &&
      String(new_username).trim().toLowerCase() !== akun.username.toLowerCase()
    ) {
      return res.status(400).json({ error: 'Username tidak dapat diubah sendiri. Hubungi Superadmin jika perlu.' });
    }

    if (new_password === undefined || new_password === null || String(new_password) === '') {
      return res.status(400).json({ error: 'Isi kata sandi baru untuk memperbarui akun.' });
    }
    const p = String(new_password);
    if (p.length < 6) {
      return res.status(400).json({ error: 'Kata sandi baru minimal 6 karakter' });
    }

    // password_changed_at invalidates tokens issued before this moment (see authMiddleware).
    db.prepare(
      "UPDATE petugas SET password_hash = ?, password_changed_at = datetime('now', '+7 hours') WHERE id = ?"
    ).run(await bcrypt.hash(p, 10), id);

    // Profil terbaru + token baru supaya klien memperbarui sesi tanpa logout.
    const fresh = db.prepare('SELECT id, username, nama, role, kecamatan_id FROM petugas WHERE id = ?').get(id);
    const kec = fresh.kecamatan_id
      ? db.prepare('SELECT id, nama, kode_antrean FROM kecamatan WHERE id = ?').get(fresh.kecamatan_id)
      : null;
    const token = generateToken(fresh);
    res.json({
      token,
      user: {
        id: fresh.id,
        username: fresh.username,
        nama: fresh.nama,
        role: fresh.role,
        kecamatan: kec,
      },
      message: 'Kata sandi berhasil diperbarui',
    });
  } catch (err) {
    // Express 4 does not catch rejected promises — without this any throw kills the process.
    next(err);
  }
});

export default router;
