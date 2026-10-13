import { useState, useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { Menu, Clock } from 'lucide-react';
import { useAuth } from '@/lib/auth-context';
import { formatClockWib } from '@/lib/utils';

export function Topbar({ onMenuClick }) {
  const { user } = useAuth();
  const location = useLocation();
  const pathname = location.pathname;
  const [timeStr, setTimeStr] = useState('');
  const [jamPendek, setJamPendek] = useState('');

  const initials = (user?.nama || user?.username || '?').charAt(0).toUpperCase();

  useEffect(() => {
    const updateClock = () => {
      setTimeStr(formatClockWib());
      // Versi pendek untuk layar sempit: tanggal lengkap (±230px) menghalau judul halaman
      // sampai terpotong 18px / hilang sama sekali di rata-rata ponsel (390-430px).
      setJamPendek(
        new Date().toLocaleTimeString('id-ID', {
          hour: '2-digit',
          minute: '2-digit',
          timeZone: 'Asia/Jakarta',
        })
      );
    };
    updateClock();
    const timer = setInterval(updateClock, 1000);
    return () => clearInterval(timer);
  }, []);

  const pageTitle = pathname === '/'
    ? 'Ringkasan'
    : pathname.startsWith('/antrean/')
    ? 'Detail'
    : pathname.startsWith('/antrean')
    ? 'Antrean'
    : pathname.startsWith('/riwayat')
    ? 'Riwayat'
    : pathname.startsWith('/hpl')
    ? 'Kelola HPL'
    : pathname.startsWith('/lokasi')
    ? 'Titik Layanan'
    : pathname.startsWith('/pengaturan')
    ? 'Pengaturan'
    : 'Dasbor';

  return (
    <header className="sticky top-0 z-30 bg-white/90 backdrop-blur-md border-b border-slate-200 select-none px-3.5 sm:px-6 shadow-[0_1px_12px_rgba(18,56,45,0.04)]">
      <div className="flex items-center justify-between h-14 gap-2">
        {/* Sisi Kiri: Menu Drawer & Judul Halaman */}
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          <button
            onClick={onMenuClick}
            className="lg:hidden p-2 -ml-1 rounded-lg hover:bg-slate-100 text-slate-700 active:scale-95 transition-soft cursor-pointer shrink-0"
            aria-label="Buka navigasi"
          >
            <Menu size={20} />
          </button>

          <div className="flex items-baseline gap-2 min-w-0">
            <h1 className="text-base font-bold text-slate-900 tracking-tight leading-none truncate flex items-center gap-2 min-w-0">
              <span className="w-1.5 h-5 rounded-full bg-accent inline-block shrink-0" aria-hidden="true" />
              {pageTitle}
            </h1>
          </div>
        </div>

        {/* Sisi Kanan: Status & Jam (Adaptive) */}
        <div className="flex items-center gap-2 shrink-0">
          {/* Jam Realtime — lengkap di layar lebar, jam pendek saja di layar sempit */}
          <div className="flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-sidebar text-slate-100 font-mono text-xs border border-sidebar-deep shrink-0">
            <Clock size={12} className="text-gold" />
            <span className="hidden md:inline tabular-nums font-semibold">{timeStr || 'WIB'}</span>
            <span className="inline md:hidden tabular-nums font-semibold">{jamPendek || 'WIB'}</span>
          </div>

          {/* User Badge */}
          <div className="flex items-center gap-1.5 pl-1.5 border-l border-slate-200">
            <div className="w-7 h-7 rounded-full bg-accent text-white flex items-center justify-center text-xs font-bold font-mono">
              {initials}
            </div>
            <span className="hidden md:inline text-xs font-semibold text-slate-700 max-w-[120px] truncate">
              {user?.nama || user?.username}
            </span>
          </div>
        </div>
      </div>
    </header>
  );
}
