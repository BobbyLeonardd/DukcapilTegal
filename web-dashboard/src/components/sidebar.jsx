import { Link, useLocation } from 'react-router-dom';
import {
  LayoutDashboard,
  ListOrdered,
  History,
  LogOut,
  Building2,
  ChevronRight,
  Settings,
  Shield,
  MapPin,
  X,
  Baby,
} from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { cn, KECAMATAN_MAP } from '@/lib/utils';

const navItems = [
  { to: '/', label: 'Ringkasan Operasional', icon: LayoutDashboard },
  { to: '/antrean', label: 'Antrean dan Verifikasi', icon: ListOrdered },
  { to: '/hpl', label: 'Kelola HPL', icon: Baby, superadminOnly: true },
  { to: '/riwayat', label: 'Arsip dan Riwayat', icon: History },
  { to: '/lokasi', label: 'Titik Layanan & Jemput Bola', icon: MapPin, superadminOnly: true },
  { to: '/pengaturan', label: 'Pengaturan Akun', icon: Settings },
];

export function Sidebar({ open, onClose }) {
  const location = useLocation();
  const pathname = location.pathname;
  const { user, logout } = useAuth();

  const kecamatanNama = user?.kecamatan?.nama || KECAMATAN_MAP[user?.kecamatan_id]?.nama;
  const isSuperadmin = user?.role === 'superadmin';

  return (
    <>
      {open && (
        <div
          className="fixed inset-0 bg-slate-900/60 backdrop-blur-xs z-40 lg:hidden transition-opacity"
          onClick={onClose}
          aria-hidden="true"
        />
      )}
      <aside
        className={cn(
          'fixed lg:sticky top-0 inset-y-0 left-0 z-50 w-72 lg:w-64 h-[100dvh] bg-sidebar text-slate-100 border-r border-white/10 transition-transform duration-300 ease-in-out flex flex-col justify-between shadow-2xl lg:shadow-none shrink-0 select-none',
          open ? 'translate-x-0' : '-translate-x-full lg:translate-x-0'
        )}
      >
        <div className="flex flex-col min-h-0 flex-1 overflow-y-auto">
          {/* Header Branding */}
          <div className="px-4 py-4 border-b border-white/10 flex items-center justify-between shrink-0">
            <div className="flex items-center gap-3">
              <div className="w-8 h-8 rounded-lg bg-gold flex items-center justify-center text-sidebar-deep shrink-0 shadow-sm font-semibold">
                <Building2 size={16} />
              </div>
              <div className="min-w-0">
                <p className="text-[10px] font-bold text-slate-400 uppercase tracking-widest leading-none">
                  Disdukcapil Tegal
                </p>
                <h2 className="text-sm font-semibold text-white tracking-tight leading-snug truncate mt-1">
                  SIM Antrean Adminduk
                </h2>
              </div>
            </div>
            <button
              onClick={onClose}
              className="lg:hidden p-1.5 rounded text-slate-400 hover:text-white hover:bg-slate-800 transition-colors cursor-pointer"
              aria-label="Tutup navigasi"
            >
              <X size={18} />
            </button>
          </div>

          {/* Unit Pelayanan Card */}
          <div className="mx-3.5 mt-3.5 p-3 rounded-lg bg-white/5 border border-white/10">
            <div className="flex items-center gap-1.5 text-[10px] font-semibold text-gold uppercase tracking-wider mb-1">
              <MapPin size={12} />
              <span>Lokasi Pelayanan</span>
            </div>
            <p className="text-xs font-semibold text-slate-200 truncate">
              {isSuperadmin
                ? 'Kantor Pusat Disdukcapil'
                : kecamatanNama?.startsWith('MPP')
                  ? kecamatanNama
                  : `TPDK Kec. ${kecamatanNama || 'Kecamatan'}`}
            </p>
            <p className="text-[11px] text-slate-400 truncate mt-0.5">
              {isSuperadmin ? 'Pengawasan 5 Tempat Layanan' : 'Layanan Perekaman Adminduk'}
            </p>
          </div>

          {/* Navigation Links */}
          <nav className="p-3 space-y-0.5 mt-2">
            <p className="px-3 text-[10px] font-bold text-slate-500 uppercase tracking-widest mb-2">
              Menu Utama
            </p>
            {navItems
              .filter((item) => !item.superadminOnly || isSuperadmin)
              .map((item) => {
              const active = item.to === '/' ? pathname === '/' : pathname.startsWith(item.to);
              const Icon = item.icon;
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  onClick={onClose}
                  className={cn(
                    'flex items-center justify-between px-3 py-2 rounded text-xs transition-colors cursor-pointer group',
                    active
                       ? 'bg-white/12 text-white font-semibold border border-white/10 shadow-xs'
                       : 'text-slate-300 hover:bg-white/8 hover:text-white font-normal border border-transparent'
                  )}
                >
                  <div className="flex items-center gap-2.5">
                    <Icon size={16} className={active ? 'text-white' : 'text-slate-400 group-hover:text-slate-200'} />
                    <span>{item.label}</span>
                  </div>
                  {active && <ChevronRight size={14} className="text-white/80" />}
                </Link>
              );
            })}
          </nav>
        </div>

        {/* User Card & Logout (Safe for Mobile iOS & Desktop) */}
        <div className="p-3 border-t border-white/10 bg-sidebar-deep/70 shrink-0 mb-[env(safe-area-inset-bottom)]">
          <div className="flex items-center gap-2.5 p-2 rounded-lg mb-2 bg-white/5 border border-white/10">
            <div className="w-7 h-7 rounded-md bg-gold-soft text-sidebar-deep border border-gold/40 flex items-center justify-center font-semibold text-xs font-mono shrink-0">
              {(user?.nama || user?.username || 'U').charAt(0).toUpperCase()}
            </div>
            <div className="flex-1 min-w-0">
              <p className="text-xs font-semibold text-slate-200 truncate leading-tight">
                {user?.nama || user?.username}
              </p>
              <div className="flex items-center gap-1 mt-0.5">
                <Shield size={10} className="text-gold" />
                <p className="text-[10px] text-slate-400 truncate">
                  {/* Superadmin tidak punya wilayah tunggal — tunjukkan cakupan kerjanya, bukan mengulang nama kartu. */}
                  {isSuperadmin ? 'Semua Wilayah Layanan' : `Petugas ${kecamatanNama || ''}`}
                </p>
              </div>
            </div>
          </div>
          <button
            onClick={logout}
            className="flex items-center justify-center gap-2 px-3 py-2 w-full rounded-lg text-xs font-bold text-rose-100 hover:text-white bg-rose-900/40 hover:bg-rose-600 border border-rose-700/50 hover:border-rose-600 transition-soft cursor-pointer active:scale-98"
          >
            <LogOut size={14} />
            <span>Keluar Sesi</span>
          </button>
        </div>
      </aside>
    </>
  );
}
