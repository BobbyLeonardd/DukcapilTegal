import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '@/lib/auth-context';
import {
  Building2,
  Loader2,
  AlertCircle,
  Lock,
  User,
  Eye,
  EyeOff,
  ArrowRight,
} from 'lucide-react';

export default function LoginPage() {
  const { user, login } = useAuth();
  const navigate = useNavigate();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (user) {
      navigate('/', { replace: true });
    }
  }, [user, navigate]);

  async function handleSubmit(e) {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      await login(username.trim(), password);
      navigate('/', { replace: true });
    } catch (err) {
      setError(err.message || 'Kredensial tidak valid. Periksa nama pengguna dan kata sandi.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen w-full flex items-center justify-center bg-sidebar bg-[radial-gradient(ellipse_at_top,rgba(201,154,46,0.22),transparent_55%)] px-4 py-8 select-none">
      <div className="w-full max-w-md">
        {/* Identitas instansi */}
        <div className="flex items-center gap-3 mb-6 justify-center">
          <div className="w-10 h-10 rounded-xl bg-gold flex items-center justify-center text-sidebar-deep shrink-0 shadow-lg shadow-black/10">
            <Building2 size={20} />
          </div>
          <div className="text-left">
            <p className="text-xs font-semibold text-gold uppercase tracking-wider">
              Disdukcapil Kota Tegal
            </p>
            <h1 className="text-base font-bold text-white tracking-tight">
              SIM Antrean Adminduk
            </h1>
          </div>
        </div>

        {/* Kartu masuk */}
        <div className="bg-white rounded-2xl border border-white/70 shadow-soft-lg p-6 sm:p-8">
          <div className="mb-6">
            <h2 className="text-lg font-bold tracking-tight text-slate-900">
              Masuk Dasbor Petugas
            </h2>
            <p className="text-xs text-slate-500 mt-1 leading-relaxed">
              Gunakan akun kedinasan untuk mengakses antrean TPDK dan verifikasi berkas.
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <label htmlFor="login-username" className="block text-xs font-bold text-slate-700 mb-1.5 uppercase tracking-wider">
                Nama Pengguna Petugas
              </label>
              <div className="relative">
                <User size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500" />
                <input
                  id="login-username"
                  type="text"
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  placeholder="Contoh: superadmin atau petugas_mpp"
                  className="w-full pl-10 pr-3.5 py-2.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-900 transition-soft placeholder:text-slate-500"
                  autoComplete="username"
                  autoFocus
                  required
                />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between mb-1.5">
                <label htmlFor="login-password" className="block text-xs font-bold text-slate-700 uppercase tracking-wider">
                  Kata Sandi
                </label>
              </div>
              <div className="relative">
                <Lock size={15} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500" />
                <input
                  id="login-password"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="••••••••••••"
                  className="w-full pl-10 pr-10 py-2.5 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-900 transition-soft placeholder:text-slate-500 font-mono"
                  autoComplete="current-password"
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword(!showPassword)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-700 cursor-pointer p-1"
                  aria-label={showPassword ? 'Sembunyikan kata sandi' : 'Tampilkan kata sandi'}
                >
                  {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                </button>
              </div>
            </div>

            {error && (
              <div
                role="alert"
                className="flex items-start gap-2.5 text-xs font-semibold text-rose-700 bg-rose-50 border border-rose-200 p-3 rounded-lg animate-toast-in"
              >
                <AlertCircle size={16} className="shrink-0 text-rose-600 mt-0.5" />
                <span className="leading-relaxed">{error}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={loading}
              className="btn-primary w-full py-2.5 text-xs mt-2"
            >
              {loading ? (
                <>
                  <Loader2 size={14} className="animate-spin" />
                  <span>Memeriksa kredensial...</span>
                </>
              ) : (
                <>
                  <span>Masuk ke Dasbor</span>
                  <ArrowRight size={14} />
                </>
              )}
            </button>
          </form>
        </div>

        <p className="mt-6 text-center text-xs text-slate-300 leading-relaxed">
          Pemerintah Kota Tegal &bull; Dinas Kependudukan dan Pencatatan Sipil
        </p>
      </div>
    </div>
  );
}
