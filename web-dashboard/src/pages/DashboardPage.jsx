import { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { DashboardLayout } from '@/components/dashboard-layout';
import { useToast } from '@/components/toast';
import { apiFetch } from '@/lib/api';
import { useAutoSync } from '@/lib/use-auto-sync';
import { useAuth } from '@/lib/auth-context';
import { STATUS_CONFIG, formatRelativeTime, KECAMATAN_MAP, parseLocalDate } from '@/lib/utils';
import {
  Clock,
  CheckCircle2,
  Loader2,
  TrendingUp,
  BarChart3,
  RefreshCw,
  ArrowRight,
  Inbox,
  FileText,
  MapPin,
  ChevronRight,
  ShieldCheck,
  PackageCheck,
  Star,
  AlertCircle,
  Building2,
} from 'lucide-react';
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  BarChart,
  Bar,
  Cell,
} from 'recharts';

export default function DashboardPage() {
  return (
    <DashboardLayout>
      <DashboardContent />
    </DashboardLayout>
  );
}

function DashboardContent() {
  const { user } = useAuth();
  const toast = useToast();
  const [stats, setStats] = useState(null);
  const [recent, setRecent] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [lastRefreshedAt, setLastRefreshedAt] = useState('');
  const [loadError, setLoadError] = useState(false);

  const isSuperadmin = user?.role === 'superadmin';
  const kecamatanNama = user?.kecamatan?.nama || KECAMATAN_MAP[user?.kecamatan_id]?.nama;

  const loadData = useCallback(async (isSilent = false) => {
    try {
      const [s, r] = await Promise.all([
        apiFetch('/pengajuan/stats/summary'),
        apiFetch('/pengajuan?limit=8').catch(() => ({ data: [] })),
      ]);
      setStats(s);
      setRecent(r.data || []);
      setLoadError(false);
      setLastRefreshedAt(
        new Date().toLocaleTimeString('id-ID', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
          timeZone: 'Asia/Jakarta',
        })
      );
    } catch (e) {
      console.error('[Dashboard] Fetch error:', e);
      // Gagal total (belum pernah ada stats) → jangan render KPI bernilai 0
      // seolah-olah angkanya faktual; tampilkan status error dengan tombol coba lagi.
      if (!isSilent) {
        setLoadError(true);
        toast.error(`Gagal memuat statistik: ${e.message}`);
      }
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  useAutoSync(() => loadData(true), 15_000);

  if (loading) {
    return (
      <div className="space-y-6">
        <div className="h-12 bg-slate-200/60 rounded-xl animate-pulse" />
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3.5">
          {[1, 2, 3, 4, 5, 6, 7].map((i) => (
            <div key={i} className="h-28 bg-slate-200/60 rounded-xl animate-pulse" />
          ))}
        </div>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          <div className="h-72 bg-slate-200/60 rounded-xl animate-pulse" />
          <div className="h-72 bg-slate-200/60 rounded-xl animate-pulse" />
        </div>
      </div>
    );
  }

  if (loadError && !stats) {
    return (
      <div className="space-y-3.5">
        <div
          className="bg-white p-6 rounded-2xl border border-rose-200 shadow-soft flex flex-col items-center text-center gap-2"
          role="alert"
        >
          <AlertCircle size={28} className="text-rose-500" />
          <p className="text-sm font-bold text-slate-900">Statistik gagal dimuat</p>
          <p className="text-xs text-slate-500 max-w-sm">
            Data ringkasan tidak dapat diambil dari server. Periksa koneksi lalu coba lagi.
          </p>
          <button
            type="button"
            onClick={() => { setLoading(true); loadData(); }}
            className="btn-secondary text-xs mt-1 py-1.5 px-3"
          >
            Coba Muat Ulang
          </button>
        </div>
      </div>
    );
  }

  const statusCounts = stats?.statusCounts || [];
  const hitung = (rows, status) => rows.find((s) => s.status === status)?.count || 0;
  const counts = {
    total: stats?.totalToday ?? 0,
    waiting: hitung(statusCounts, 'MENUNGGU_VERIFIKASI'),
    valid: hitung(statusCounts, 'VALID'),
    process: hitung(statusCounts, 'DIPROSES'),
    doneToday: stats?.selesaiToday ?? 0,
    takenToday: stats?.diambilToday ?? 0,
  };

  const kpiCards = [
    {
      label: 'Pengajuan Masuk Hari Ini',
      value: counts.total,
      sublabel: 'Permohonan via WhatsApp',
      icon: Inbox,
      badge: 'Hari Ini',
      badgeClass: 'bg-slate-100 text-slate-700 border border-slate-200',
      hero: true,
      tint: 'bg-white/15 text-white border-white/25',
    },
    {
      label: 'Menunggu Verifikasi',
      value: counts.waiting,
      sublabel: counts.waiting > 0 ? 'Perlu tindakan petugas' : 'Antrean bersih',
      icon: Clock,
      tint: 'bg-amber-50 text-amber-700 border-amber-200',
      badge: counts.waiting > 0 ? 'Perlu Tindakan' : 'Terkendali',
      badgeClass:
        counts.waiting > 0
          ? 'bg-amber-50 text-amber-800 border border-amber-300 font-bold'
          : 'bg-slate-100 text-slate-600 border border-slate-200',
      urgent: counts.waiting > 0,
    },
    {
      label: 'Berkas Sah / Valid',
      value: counts.valid,
      sublabel: 'Siap dikerjakan',
      icon: CheckCircle2,
      tint: 'bg-emerald-50 text-emerald-700 border-emerald-200',
      badge: 'Lolos Verifikasi',
      badgeClass: 'bg-emerald-50 text-emerald-800 border border-emerald-200',
    },
    {
      label: 'Sedang Diproses',
      value: counts.process,
      sublabel: 'Pencetakan fisik dokumen',
      icon: Loader2,
      tint: 'bg-blue-50 text-blue-700 border-blue-200',
      badge: 'Dalam Pengerjaan',
      badgeClass: 'bg-blue-50 text-blue-800 border border-blue-200',
    },
    {
      label: 'Selesai Hari Ini',
      value: counts.doneToday,
      sublabel: 'Dokumen siap diambil',
      icon: ShieldCheck,
      tint: 'bg-slate-100 text-slate-700 border-slate-200',
      badge: 'Tuntas',
      badgeClass: 'bg-slate-100 text-slate-700 border border-slate-200',
    },
    {
      label: 'Sudah Diambil',
      value: counts.takenToday,
      sublabel: 'Berkas diserahkan ke warga',
      icon: PackageCheck,
      tint: 'bg-teal-50 text-teal-700 border-teal-200',
      badge: 'Diambil',
      badgeClass: 'bg-emerald-50 text-emerald-800 border border-emerald-200',
    },
    {
      label: 'Penilaian Layanan',
      value: stats?.ratingAvg ? `${stats.ratingAvg}/5` : '—',
      sublabel: stats?.ratingCount ? `${stats.ratingCount} penilaian warga` : 'Belum ada penilaian',
      icon: Star,
      tint: 'bg-amber-50 text-amber-700 border-amber-200',
      badge: stats?.ratingAvg ? 'Kepuasan' : 'Kosong',
      badgeClass: 'bg-amber-50 text-amber-800 border border-amber-200',
    },
  ];

  const chartData = (stats?.last7Days || []).map((d) => {
    // parseLocalDate menafsirkan YYYY-MM-DD sebagai tengah malam WIB, lalu tanggal
    // dirender eksplisit di zona Asia/Jakarta agar tidak bergeser di zona lain.
    const dt = parseLocalDate(d.date);
    return {
      date: dt
        ? dt.toLocaleDateString('id-ID', {
            weekday: 'short',
            day: 'numeric',
            month: 'short',
            timeZone: 'Asia/Jakarta',
          })
        : d.date,
      count: d.count,
    };
  });

  const kategoriData = (stats?.byKategori || []).slice(0, 5).map((k) => ({
    name: k.nama.length > 20 ? k.nama.substring(0, 18) + '...' : k.nama,
    fullName: k.nama,
    count: k.count,
  }));

  return (
    <div className="space-y-3.5">
      {/* Top Banner / Context Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 py-3.5 px-4 bg-gradient-to-r from-sidebar-deep via-sidebar to-primary rounded-xl border border-sidebar-deep shadow-soft-md">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gold text-sidebar-deep flex items-center justify-center shrink-0 shadow-md shadow-black/20">
            <Building2 size={19} />
          </div>
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-sm font-bold text-white leading-tight">
                {isSuperadmin ? 'Panel Pemantauan Disdukcapil Kota Tegal' : `TPDK Kecamatan ${kecamatanNama}`}
              </h1>
            </div>
            <p className="text-[11px] text-slate-300 leading-tight mt-0.5">
              {isSuperadmin
                ? 'Pemantauan antrean administrasi kependudukan secara terpusat di seluruh wilayah pelayanan'
                : 'Verifikasi dan penyelesaian dokumen administrasi kependudukan warga'}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto shrink-0">
          {lastRefreshedAt && (
            <span className="text-[10px] font-mono text-slate-400">
              Diperbarui: {lastRefreshedAt} WIB
            </span>
          )}
          <button
            onClick={() => {
              setRefreshing(true);
              loadData(true);
            }}
            disabled={refreshing}
            className="flex items-center gap-1.5 text-[11px] font-semibold py-1.5 px-2.5 rounded-lg text-sky-200 border border-white/25 hover:bg-white/10 hover:text-white transition-soft cursor-pointer disabled:opacity-60"
            title="Muat ulang data terkini"
          >
            <RefreshCw size={12} className={refreshing ? 'animate-spin' : ''} />
            <span>Perbarui</span>
          </button>
        </div>
      </div>

      {/* KPI Bento Grid */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
        {kpiCards.map((kpi) => {
          const Icon = kpi.icon;
          if (kpi.hero) {
            return (
              <div
                key={kpi.label}
                className="col-span-2 p-4 rounded-2xl bg-gradient-to-br from-sidebar-deep via-sidebar to-primary border border-sidebar-deep flex flex-col justify-between shadow-soft-md"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wider text-sky-300">{kpi.label}</span>
                  <span className="w-8 h-8 rounded-xl bg-white/10 border border-white/20 text-white flex items-center justify-center">
                    <Icon size={16} />
                  </span>
                </div>
                <p className="text-4xl font-bold font-mono text-white tabular-nums leading-none my-2">
                  {kpi.value}
                </p>
                <div className="flex items-center justify-between gap-2">
                   <span className="text-[10px] text-slate-300 truncate">{kpi.sublabel}</span>
                  <span className={`text-[9px] px-2 py-0.5 rounded-full font-bold uppercase tracking-wider ${kpi.badgeClass}`}>
                    {kpi.badge}
                  </span>
                </div>
              </div>
            );
          }
          return (
            <div
              key={kpi.label}
              className={`bg-white p-3 rounded-2xl border transition-soft shadow-soft flex flex-col justify-between hover:shadow-soft-md hover:-translate-y-0.5 ${
                kpi.urgent ? 'border-amber-300 ring-2 ring-amber-500/10' : 'border-slate-200'
              }`}
            >
              <div className="flex items-center gap-2 mb-1.5">
                <span className={`w-8 h-8 rounded-lg border flex items-center justify-center shrink-0 ${kpi.tint}`}>
                  <Icon size={15} />
                </span>
                <span className="text-[11px] font-bold text-slate-600 leading-tight">{kpi.label}</span>
              </div>
              <p className="text-2xl font-bold font-mono text-slate-900 tabular-nums leading-none my-1">
                {kpi.value}
              </p>
              <div className="flex items-center justify-between pt-1.5 mt-1 border-t border-slate-100 gap-1">
                <span className="text-[10px] text-slate-500 truncate">{kpi.sublabel}</span>
                <span className={`text-[9px] px-1.5 py-0.5 rounded font-semibold whitespace-nowrap ${kpi.badgeClass}`}>
                  {kpi.badge}
                </span>
              </div>
            </div>
          );
        })}
      </div>

      {/* Charts Section */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3.5">
        {/* Trend Permohonan */}
        <div className="lg:col-span-7 bg-white p-3.5 rounded-xl border border-slate-200 shadow-soft flex flex-col justify-between">
          <div className="flex items-center justify-between pb-2 mb-2 border-b border-slate-100">
            <div className="flex items-center gap-1.5">
              <TrendingUp size={14} className="text-accent" />
              <h2 className="text-[11px] font-bold uppercase tracking-wider text-slate-800">
                Tren Volume Pengajuan (7 Hari Terakhir)
              </h2>
            </div>
            <span className="text-[10px] font-medium text-slate-500">Total harian</span>
          </div>

          <div className="h-40 w-full">
            {chartData.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={chartData} margin={{ top: 5, right: 10, left: -25, bottom: 0 }}>
                  <defs>
                    <linearGradient id="chartGradient" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#1F5C49" stopOpacity={0.25} />
                      <stop offset="95%" stopColor="#1F5C49" stopOpacity={0.0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#F1F5F9" />
                  <XAxis dataKey="date" tick={{ fontSize: 10, fill: '#64748B' }} axisLine={false} tickLine={false} />
                  <YAxis tick={{ fontSize: 10, fill: '#64748B' }} axisLine={false} tickLine={false} allowDecimals={false} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#12382D',
                      color: '#FFFFFF',
                      borderRadius: '8px',
                      border: 'none',
                      fontSize: '11px',
                    }}
                    labelStyle={{ color: '#94A3B8' }}
                  />
                  <Area
                    type="monotone"
                    dataKey="count"
                    name="Pengajuan"
                    stroke="#1F5C49"
                    strokeWidth={2}
                    fillOpacity={1}
                    fill="url(#chartGradient)"
                  />
                </AreaChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex items-center justify-center text-xs text-slate-500">
                Belum ada data permohonan 7 hari terakhir
              </div>
            )}
          </div>
        </div>

        {/* Distribusi Kategori Layanan */}
        <div className="lg:col-span-5 bg-white p-3.5 rounded-xl border border-slate-200 shadow-soft flex flex-col justify-between">
          <div className="flex items-center justify-between pb-2 mb-2 border-b border-slate-100">
            <div className="flex items-center gap-1.5">
              <BarChart3 size={14} className="text-accent" />
              <h2 className="text-[11px] font-bold uppercase tracking-wider text-slate-800">
                 Lima Kategori Layanan Terbanyak
              </h2>
            </div>
            <span className="text-[10px] font-medium text-slate-500">Permohonan</span>
          </div>

          <div className="h-40 w-full">
            {kategoriData.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={kategoriData} layout="vertical" margin={{ top: 2, right: 15, left: -5, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#F1F5F9" />
                  <XAxis type="number" tick={{ fontSize: 10, fill: '#64748B' }} axisLine={false} tickLine={false} allowDecimals={false} />
                  <YAxis dataKey="name" type="category" tick={{ fontSize: 10, fill: '#173229' }} axisLine={false} tickLine={false} width={80} />
                  <Tooltip
                    formatter={(value, name, item) => [value, item.payload.fullName]}
                    contentStyle={{
                      backgroundColor: '#12382D',
                      color: '#FFFFFF',
                      borderRadius: '8px',
                      border: 'none',
                      fontSize: '11px',
                    }}
                  />
                  <Bar dataKey="count" fill="#1F5C49" radius={[0, 4, 4, 0]} barSize={14}>
                    {kategoriData.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={index === 0 ? '#C99A2E' : '#1F5C49'} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex items-center justify-center text-xs text-slate-500">
                Belum ada data kategori
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Tabel Permohonan Terbaru */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-soft overflow-hidden">
        <div className="p-3 sm:px-4 sm:py-2.5 border-b border-slate-200 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <FileText size={15} className="text-slate-700" />
            <h2 className="text-xs font-bold text-slate-900">
              Permohonan Antrean Terbaru
            </h2>
          </div>
          <Link
            to="/antrean"
            className="text-[11px] font-semibold text-accent hover:text-accent-hover flex items-center gap-1 transition-soft"
          >
            <span>Buka Semua Antrean</span>
            <ChevronRight size={13} />
          </Link>
        </div>

        <div className="overflow-x-auto">
          <table className="mobile-card-table w-full text-left text-sm sm:text-xs">
            <thead className="bg-slate-50 text-slate-500 font-semibold uppercase tracking-wider border-b border-slate-200 text-[10px]">
              <tr>
                <th className="py-2 px-3">Nomor Antrean</th>
                <th className="py-2 px-3">Pemohon & NIK</th>
                <th className="py-2 px-3">Layanan Adminduk</th>
                <th className="py-2 px-3">Kecamatan</th>
                <th className="py-2 px-3">Status</th>
                <th className="py-2 px-3">Waktu</th>
                <th className="py-2 px-3 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              {recent.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-500 text-xs">
                    Belum ada antrean permohonan yang tercatat.
                  </td>
                </tr>
              ) : (
                recent.map((row) => {
                  const sc = STATUS_CONFIG[row.status] || {};
                  return (
                    <tr key={row.id} className="hover:bg-slate-50/80 transition-soft">
                      <td data-label="Nomor Antrean" className="py-2 px-3 font-mono font-bold text-slate-900 whitespace-nowrap">
                        {row.nomor_antrean}
                      </td>
                      <td data-label="Pemohon" className="py-2 px-3">
                        <div className="font-semibold text-slate-900 truncate max-w-[150px] leading-tight">
                          {row.nama_input || 'Warga'}
                        </div>
                        <div className="font-mono text-[10px] text-slate-500 leading-tight">
                          {row.nik_input}
                        </div>
                      </td>
                      <td data-label="Layanan" className="py-2 px-3">
                        <div className="font-medium text-slate-800 truncate max-w-[190px] leading-tight">
                          {row.sub_nama}
                        </div>
                        <div className="text-[10px] text-slate-500 truncate max-w-[190px] leading-tight">
                          {row.kategori_nama}
                        </div>
                      </td>
                      <td data-label="Wilayah" className="py-2 px-3 whitespace-nowrap">
                        <span className="inline-flex items-center gap-1 text-slate-600 text-[11px]">
                          <MapPin size={10} className="text-slate-500" />
                          <span>{row.kecamatan_nama}</span>
                        </span>
                      </td>
                      <td data-label="Status" className="py-2 px-3 whitespace-nowrap">
                        <span className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded text-[10px] font-semibold border ${sc.badge || 'bg-slate-100 text-slate-700'}`}>
                          <span className={`w-1.5 h-1.5 rounded-full ${sc.dot || 'bg-slate-400'}`} />
                          {sc.label || row.status}
                        </span>
                      </td>
                      <td data-label="Waktu Masuk" className="py-2 px-3 whitespace-nowrap text-slate-500 font-mono text-xs">
                        {formatRelativeTime(row.created_at)}
                      </td>
                      <td data-label="Tindakan" className="py-2 px-3 text-right whitespace-nowrap">
                        <Link
                          to={`/antrean/${row.id}`}
                          className="btn-secondary py-0.5 px-2 text-[10px]"
                        >
                          <span>Periksa</span>
                          <ArrowRight size={10} />
                        </Link>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
