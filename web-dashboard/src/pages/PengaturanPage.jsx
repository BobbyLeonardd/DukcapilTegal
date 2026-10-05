import { useState, useEffect } from 'react';
import { DashboardLayout } from '@/components/dashboard-layout';
import { useToast } from '@/components/toast';
import { useAuth } from '@/lib/auth-context';
import { apiFetch } from '@/lib/api';
import { User, Lock, Save, Loader2, KeyRound, Eye, EyeOff, ShieldCheck } from 'lucide-react';

const WEEKDAYS = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const MONTHS = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];

export default function PengaturanPage() {
  return (
    <DashboardLayout>
      <PengaturanContent />
    </DashboardLayout>
  );
}

function PengaturanContent() {
  const { user, updatePassword } = useAuth();
  const toast = useToast();
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrentPass, setShowCurrentPass] = useState(false);
  const [showNewPass, setShowNewPass] = useState(false);
  const [loading, setLoading] = useState(false);

  const isSuperadmin = user?.role === 'superadmin';

  // --- Pengaturan Laporan Otomatis (khusus Superadmin) ---
  const [report, setReport] = useState(null);
  const [reportLoading, setReportLoading] = useState(false);
  const [reportSaving, setReportSaving] = useState(false);

  useEffect(() => {
    if (!isSuperadmin) return undefined;
    let alive = true;
    setReportLoading(true);
    apiFetch('/pengaturan/laporan')
      .then((res) => {
        if (alive) setReport(res.data || null);
      })
      .catch((e) => toast.error(`Gagal memuat pengaturan laporan: ${e.message}`))
      .finally(() => {
        if (alive) setReportLoading(false);
      });
    return () => {
      alive = false;
    };
  }, [isSuperadmin]); // eslint-disable-line react-hooks/exhaustive-deps

  function setReportField(key, value) {
    setReport((r) => ({ ...(r || {}), [key]: value }));
  }

  async function handleSaveReport(e) {
    e.preventDefault();
    if (!report) return;
    setReportSaving(true);
    try {
      const body = {
        enabled: !!report.enabled,
        frequency: report.frequency,
        hour: report.hour,
        weekday: report.weekday,
        day_of_month: report.day_of_month,
        month: report.month,
        recipient: report.recipient,
      };
      const res = await apiFetch('/pengaturan/laporan', { method: 'PUT', body: JSON.stringify(body) });
      setReport(res.data || report);
      toast.success('Pengaturan laporan berhasil disimpan');
    } catch (err) {
      toast.error(err.message || 'Gagal menyimpan pengaturan laporan');
    } finally {
      setReportSaving(false);
    }
  }

  const passwordFilled = newPassword.length > 0;
  const noChange = !passwordFilled;

  async function handleSubmit(e) {
    e.preventDefault();
    if (!currentPassword) {
      toast.error('Kata sandi saat ini wajib diisi untuk mengonfirmasi perubahan');
      return;
    }
    if (passwordFilled && newPassword !== confirmPassword) {
      toast.error('Konfirmasi kata sandi baru tidak cocok');
      return;
    }
    if (noChange) {
      toast.error('Tidak ada perubahan. Isi kata sandi baru.');
      return;
    }
    setLoading(true);
    try {
      await updatePassword(currentPassword, newPassword);
      toast.success('Kata sandi berhasil diperbarui. Sesi diperbarui otomatis tanpa perlu login ulang.');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
    } catch (err) {
      toast.error(err.message || 'Gagal memperbarui kata sandi');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="max-w-xl space-y-4 select-none">
      <div className="pb-3 border-b border-slate-200">
        <h1 className="text-lg font-bold tracking-tight text-slate-900">Pengaturan Akun</h1>
        <p className="text-xs text-slate-500 mt-0.5">
          Ubah kata sandi akun kedinasan ({user?.nama || user?.username}). Nama pengguna tidak dapat diubah secara mandiri.
        </p>
      </div>

      <form
        onSubmit={handleSubmit}
        className="bg-white rounded-xl border border-slate-200 shadow-soft p-5 sm:p-6 space-y-4"
      >
        {/* Username (identitas akun — tidak dapat diubah sendiri) */}
        <div>
          <label htmlFor="set-username" className="block text-xs font-bold text-slate-700 mb-1.5 uppercase tracking-wider">
            Nama Pengguna <span className="font-medium normal-case text-slate-500">(tidak dapat diubah)</span>
          </label>
          <div className="relative">
            <User size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500" />
            <input
              id="set-username"
              type="text"
              value={user?.username || ''}
              readOnly
              disabled
              className="w-full pl-10 pr-3.5 py-2.5 rounded-lg border border-slate-200 bg-slate-50 text-xs text-slate-500 transition-soft font-mono cursor-not-allowed"
            />
          </div>
          <p className="text-[11px] text-slate-500 mt-1">
            Nama pengguna merupakan identitas akun. Hubungi Administrator Utama apabila perlu diubah.
          </p>
        </div>

        {/* Current Password */}
        <div className="pt-2 border-t border-slate-100">
          <label htmlFor="set-currpass" className="block text-xs font-bold text-slate-700 mb-1.5 uppercase tracking-wider">
            Kata Sandi Saat Ini <span className="text-rose-600">*</span>
          </label>
          <div className="relative">
            <KeyRound size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500" />
            <input
              id="set-currpass"
              type={showCurrentPass ? 'text' : 'password'}
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
              placeholder="Wajib masukkan kata sandi aktif"
              className="w-full pl-10 pr-10 py-2.5 rounded-lg border border-slate-200 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-900 transition-soft font-mono"
              autoComplete="current-password"
              required
            />
            <button
              type="button"
              onClick={() => setShowCurrentPass(!showCurrentPass)}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-700 cursor-pointer p-1"
            >
              {showCurrentPass ? <EyeOff size={14} /> : <Eye size={14} />}
            </button>
          </div>
          <p className="text-[11px] text-slate-500 mt-1">
            Diperlukan untuk otorisasi keamanan sebelum perubahan diterapkan.
          </p>
        </div>

        {/* New Password */}
        <div className="pt-2 border-t border-slate-100">
          <label htmlFor="set-newpass" className="block text-xs font-bold text-slate-700 mb-1.5 uppercase tracking-wider">
            Kata Sandi Baru (Opsional)
          </label>
          <div className="relative">
            <Lock size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500" />
            <input
              id="set-newpass"
              type={showNewPass ? 'text' : 'password'}
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Kosongkan jika tidak ingin mengganti kata sandi"
              className="w-full pl-10 pr-10 py-2.5 rounded-lg border border-slate-200 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-900 transition-soft font-mono"
              autoComplete="new-password"
            />
            <button
              type="button"
              onClick={() => setShowNewPass(!showNewPass)}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-700 cursor-pointer p-1"
            >
              {showNewPass ? <EyeOff size={14} /> : <Eye size={14} />}
            </button>
          </div>
          <p className="text-[11px] text-slate-500 mt-1">
            Minimal 6 karakter.
          </p>
        </div>

        {/* Confirm New Password */}
        {passwordFilled && (
          <div className="animate-toast-in">
            <label htmlFor="set-confirmpass" className="block text-xs font-bold text-slate-700 mb-1.5 uppercase tracking-wider">
              Konfirmasi Kata Sandi Baru
            </label>
            <div className="relative">
              <Lock size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500" />
              <input
                id="set-confirmpass"
                type={showNewPass ? 'text' : 'password'}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Ulangi kata sandi baru"
                className="w-full pl-10 pr-3.5 py-2.5 rounded-lg border border-slate-200 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-900 transition-soft font-mono"
                autoComplete="new-password"
                required={passwordFilled}
              />
            </div>
          </div>
        )}

        <div className="pt-3 border-t border-slate-100 flex items-center justify-end">
          <button
            type="submit"
            disabled={loading || noChange}
            className="btn-primary py-2.5 px-4 text-xs"
          >
            {loading ? (
              <>
                <Loader2 size={13} className="animate-spin" />
                <span>Menyimpan perubahan...</span>
              </>
            ) : (
              <>
                <Save size={13} />
                <span>Simpan Kata Sandi Baru</span>
              </>
            )}
          </button>
        </div>
      </form>

      {isSuperadmin && (
        <form
          onSubmit={handleSaveReport}
          className="bg-white rounded-xl border border-slate-200 shadow-soft p-5 sm:p-6 space-y-4"
        >
          <div className="pb-3 border-b border-slate-100 flex items-center gap-2">
            <ShieldCheck size={16} className="text-accent" />
            <div>
              <h2 className="text-sm font-bold text-slate-900">Laporan Otomatis kepada Administrator Utama</h2>
              <p className="text-[11px] text-slate-500 mt-0.5">
                Atur jadwal dan penerima laporan. Perubahan berlaku tanpa restart bot.
              </p>
            </div>
          </div>

          {reportLoading || !report ? (
            <p className="text-xs text-slate-500">Memuat pengaturan laporan...</p>
          ) : (
            <>
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between">
                <div>
                  <p className="text-xs font-bold text-slate-900">Aktifkan Laporan Otomatis</p>
                  <p className="text-[11px] text-slate-500">Jika nonaktif, tidak ada laporan yang dikirim.</p>
                </div>
                <input
                  type="checkbox"
                  checked={!!report.enabled}
                  onChange={(e) => setReportField('enabled', e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 text-slate-900 focus:ring-slate-900 cursor-pointer"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label htmlFor="rep-freq" className="block text-xs font-bold text-slate-700 mb-1.5 uppercase tracking-wider">
                    Frekuensi
                  </label>
                  <select
                    id="rep-freq"
                    value={report.frequency || 'daily'}
                    onChange={(e) => setReportField('frequency', e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-900 transition-soft cursor-pointer"
                  >
                    <option value="daily">Harian</option>
                    <option value="weekly">Mingguan</option>
                    <option value="monthly">Bulanan</option>
                    <option value="yearly">Tahunan</option>
                  </select>
                </div>
                <div>
                  <label htmlFor="rep-hour" className="block text-xs font-bold text-slate-700 mb-1.5 uppercase tracking-wider">
                    Jam Kirim (WIB)
                  </label>
                  <select
                    id="rep-hour"
                    value={report.hour ?? 17}
                    onChange={(e) => setReportField('hour', Number(e.target.value))}
                    className="w-full px-3.5 py-2.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-900 transition-soft cursor-pointer"
                  >
                    {Array.from({ length: 24 }, (_, h) => (
                      <option key={h} value={h}>
                        {String(h).padStart(2, '0')}:00
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {report.frequency === 'weekly' && (
                <div>
                  <label htmlFor="rep-weekday" className="block text-xs font-bold text-slate-700 mb-1.5 uppercase tracking-wider">
                    Hari
                  </label>
                  <select
                    id="rep-weekday"
                    value={report.weekday ?? 1}
                    onChange={(e) => setReportField('weekday', Number(e.target.value))}
                    className="w-full px-3.5 py-2.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-900 transition-soft cursor-pointer"
                  >
                    {WEEKDAYS.map((nama, i) => (
                      <option key={nama} value={i}>
                        {nama}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              {(report.frequency === 'monthly' || report.frequency === 'yearly') && (
                <div>
                  <label htmlFor="rep-day" className="block text-xs font-bold text-slate-700 mb-1.5 uppercase tracking-wider">
                    Tanggal (1-31)
                  </label>
                  <input
                    id="rep-day"
                    type="number"
                    min={1}
                    max={31}
                    value={report.day_of_month ?? 1}
                    onChange={(e) => setReportField('day_of_month', Number(e.target.value))}
                    className="w-full px-3.5 py-2.5 rounded-lg border border-slate-200 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-900 transition-soft"
                  />
                  <p className="text-[11px] text-slate-500 mt-1">
                    Bulan yang tidak memiliki tanggal ini (mis. 31 di Februari) akan dilewati.
                  </p>
                </div>
              )}

              {report.frequency === 'yearly' && (
                <div>
                  <label htmlFor="rep-month" className="block text-xs font-bold text-slate-700 mb-1.5 uppercase tracking-wider">
                    Bulan
                  </label>
                  <select
                    id="rep-month"
                    value={report.month ?? 1}
                    onChange={(e) => setReportField('month', Number(e.target.value))}
                    className="w-full px-3.5 py-2.5 rounded-lg border border-slate-200 bg-white text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-900 transition-soft cursor-pointer"
                  >
                    {MONTHS.map((nama, i) => (
                      <option key={nama} value={i + 1}>
                        {nama}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div>
                <label htmlFor="rep-recipient" className="block text-xs font-bold text-slate-700 mb-1.5 uppercase tracking-wider">
                  Nomor WhatsApp Penerima
                </label>
                <input
                  id="rep-recipient"
                  type="text"
                  value={report.recipient || ''}
                  onChange={(e) => setReportField('recipient', e.target.value)}
                  placeholder="6281234567890"
                  className="w-full px-3.5 py-2.5 rounded-lg border border-slate-200 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-900 transition-soft font-mono"
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  Format 62..., tanpa tanda + atau spasi. Kosongkan untuk memakai nomor dari .env.
                </p>
              </div>

              <div className="pt-3 border-t border-slate-100 flex items-center justify-end">
                <button type="submit" disabled={reportSaving} className="btn-primary py-2.5 px-4 text-xs">
                  {reportSaving ? (
                    <>
                      <Loader2 size={13} className="animate-spin" />
                      <span>Menyimpan...</span>
                    </>
                  ) : (
                    <>
                      <Save size={13} />
                      <span>Simpan Pengaturan Laporan</span>
                    </>
                  )}
                </button>
              </div>
            </>
          )}
        </form>
      )}
    </div>
  );
}
