import { useState, useEffect, useCallback, useRef } from 'react';
import { Link } from 'react-router-dom';
import { DashboardLayout } from '@/components/dashboard-layout';
import { useToast } from '@/components/toast';
import { apiFetch } from '@/lib/api';
import { useAutoSync } from '@/lib/use-auto-sync';
import { useAuth } from '@/lib/auth-context';
import { STATUS_CONFIG, formatRelativeTime, formatDate, parseLocalDate, KECAMATAN_MAP, ratingStars } from '@/lib/utils';
import {
  Search,
  RefreshCw,
  ChevronLeft,
  ChevronRight,
  MapPin,
  X,
  ArrowRight,
  RotateCcw,
  Inbox,
  Loader2,
  AlertCircle,
  Baby,
  ShieldCheck,
} from 'lucide-react';

// HPL dikelola Superadmin saja dan punya menu sendiri: tiketnya TIDAK ikut tampil di
// "Antrean dan Verifikasi" (backend mengecualikannya dari daftar itu), jadi halaman ini
// satu-satunya tempat mengurusnya.
const STATUS_TABS = [
  { key: 'all', label: 'Semua Status' },
  { key: 'MENUNGGU_VERIFIKASI', label: 'Menunggu Verifikasi' },
  { key: 'DIAJUKAN', label: 'Dokumen Belum Lengkap' },
  { key: 'VALID', label: 'Berkas Sah' },
  { key: 'DIPROSES', label: 'Sedang Diproses' },
  { key: 'SELESAI', label: 'Selesai' },
  { key: 'DIAMBIL', label: 'Sudah Diambil' },
  { key: 'INVALID', label: 'Ditolak' },
];

// HPL adalah TANGGAL, bukan dokumen. Yang dicari Superadmin di daftar ini adalah "kapan perkiraan
// lahirnya", jadi kolom status diganti tanggal + hitungan H-n. Status tiket tetap bisa disaring
// lewat tab di atas dan tetap tampil lengkap di halaman detail.
function HplCell({ tanggal }) {
  if (!tanggal) return <span className="text-slate-300">—</span>;
  const d = parseLocalDate(tanggal);
  if (!d) return <span className="text-slate-300">—</span>;
  const hariIni = new Date();
  const selisih = Math.round(
    (Date.UTC(d.getFullYear(), d.getMonth(), d.getDate())
      - Date.UTC(hariIni.getFullYear(), hariIni.getMonth(), hariIni.getDate())) / 86400000
  );
  const label = selisih === 0 ? 'Hari ini' : selisih > 0 ? `H-${selisih}` : `Lewat ${-selisih} hari`;
  const tone = selisih < 0
    ? 'bg-rose-50 text-rose-700 border-rose-200'
    : selisih <= 7
      ? 'bg-amber-50 text-amber-800 border-amber-300'
      : selisih <= 30
        ? 'bg-sky-50 text-sky-700 border-sky-200'
        : 'bg-slate-100 text-slate-700 border-slate-200';
  return (
    <div className="flex items-center gap-2">
      <span className="font-semibold text-slate-900 text-xs">{formatDate(tanggal)}</span>
      <span className={`px-1.5 py-0.5 rounded text-[10px] font-bold border ${tone}`}>{label}</span>
    </div>
  );
}

export default function HplPage() {
  return (
    <DashboardLayout>
      <HplContent />
    </DashboardLayout>
  );
}

function HplContent() {
  const { user } = useAuth();
  const toast = useToast();
  const [data, setData] = useState([]);
  const [total, setTotal] = useState(0);
  const [stats, setStats] = useState(null);
  const [page, setPage] = useState(1);
  const [limit] = useState(15);
  const [status, setStatus] = useState('all');
  const [search, setSearch] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [autoRefresh, setAutoRefresh] = useState(true);
  const [nowTs, setNowTs] = useState(0);
  const [loadError, setLoadError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const fetchSeq = useRef(0);

  const isSuperadmin = user?.role === 'superadmin';
  const totalPages = Math.max(1, Math.ceil(total / limit));

  const fetchData = useCallback(async (isSilent = false, report = false) => {
    // Petugas kecamatan tidak boleh memanggil endpoint ini sama sekali — tanpa guard ini,
    // halaman "Akses ditolak" tetap menembak API dan memunculkan toast error yang membingungkan.
    if (!isSuperadmin) {
      setLoading(false);
      return;
    }
    const seq = ++fetchSeq.current;
    try {
      const params = new URLSearchParams({ page: String(page), limit: String(limit) });
      if (status !== 'all') params.set('status', status);
      if (search) params.set('search', search);

      const [res, st] = await Promise.all([
        apiFetch(`/pengajuan/hpl?${params}`),
        apiFetch('/pengajuan/hpl/stats').catch(() => null),
      ]);
      if (seq !== fetchSeq.current) return;
      setData(res.data || []);
      setTotal(res.total || 0);
      if (st) setStats(st);
      setLoadError(false);
      const totalHalaman = Math.max(1, Math.ceil((res.total || 0) / limit));
      if (page > totalHalaman) {
        setPage(totalHalaman);
        setReloadKey((k) => k + 1);
      }
    } catch (err) {
      if (seq !== fetchSeq.current) return;
      console.error('[HPL] Fetch error:', err);
      if (!isSilent) setLoadError(true);
      if (!isSilent || report) toast.error(`Gagal memuat data HPL: ${err.message}`);
    } finally {
      if (seq === fetchSeq.current) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [page, limit, status, search, reloadKey, isSuperadmin]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  useEffect(() => {
    const tick = () => setNowTs(Date.now());
    tick();
    const interval = setInterval(tick, 60000);
    return () => clearInterval(interval);
  }, []);

  useAutoSync(() => fetchData(true), 10_000, !autoRefresh);

  function handleRefreshClick() {
    setRefreshing(true);
    fetchData(true, true);
  }

  function handleSearch(e) {
    e.preventDefault();
    setLoading(true);
    setPage(1);
    setSearch(searchInput.trim());
    setReloadKey((k) => k + 1);
  }

  function handleClearSearch() {
    setLoading(true);
    setSearchInput('');
    setSearch('');
    setPage(1);
    setReloadKey((k) => k + 1);
  }

  function resetAllFilters() {
    setLoading(true);
    setStatus('all');
    setSearchInput('');
    setSearch('');
    setPage(1);
    setReloadKey((k) => k + 1);
  }

  function handleStatusTab(key) {
    setLoading(true);
    setStatus(key);
    setPage(1);
    setReloadKey((k) => k + 1);
  }

  function goToPage(next) {
    setLoading(true);
    setPage(next);
    setReloadKey((k) => k + 1);
  }

  const countOf = (key) => stats?.statusCounts?.find((s) => s.status === key)?.count || 0;

  // Halaman ini khusus Superadmin. Kalau petugas kecamatan membukanya (mis. lewat bookmark),
  // jangan tampilkan tabel kosong yang membingungkan — jelaskan kenapa.
  if (!isSuperadmin) {
    return (
      <div className="p-12 text-center bg-white rounded-xl border border-slate-200 shadow-soft max-w-lg mx-auto mt-12">
        <ShieldCheck size={40} className="mx-auto text-slate-300 mb-3" />
        <h3 className="text-base font-bold text-slate-900">Akses ditolak</h3>
        <p className="text-xs text-slate-500 mt-1">
          Layanan HPL (Hari Perkiraan Lahir) hanya dikelola oleh Superadmin.
        </p>
        <Link to="/" className="inline-flex items-center gap-1.5 px-4 py-2 mt-4 rounded-lg bg-accent text-white text-xs font-semibold hover:bg-primary-hover transition-soft">
          <ArrowRight size={14} />
          <span>Kembali ke Ringkasan</span>
        </Link>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {/* Header Halaman */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-2 border-b border-slate-200">
        <div>
          <h1 className="text-lg font-bold text-slate-900 tracking-tight flex items-center gap-2">
            <Baby size={18} className="text-accent" />
            <span>Kelola HPL (Hari Perkiraan Lahir)</span>
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Pengajuan HPL dikelola khusus oleh Superadmin. Tiket ini tidak muncul di menu Antrean dan Verifikasi.
          </p>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto">
          <button
            type="button"
            onClick={() => setAutoRefresh(!autoRefresh)}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold border transition-soft cursor-pointer ${
              autoRefresh
                ? 'bg-emerald-50 text-emerald-800 border-emerald-300'
                : 'bg-slate-100 text-slate-600 border-slate-200'
            }`}
          >
            <span className={`w-1.5 h-1.5 rounded-full ${autoRefresh ? 'bg-emerald-600' : 'bg-slate-400'}`} />
            <span>{autoRefresh ? 'Sinkronisasi otomatis aktif' : 'Sinkronisasi otomatis nonaktif'}</span>
          </button>

          <button
            type="button"
            onClick={handleRefreshClick}
            disabled={refreshing}
            className="btn-secondary py-1.5 px-3 text-xs"
            title="Muat ulang sekarang"
          >
            <RefreshCw size={13} className={refreshing ? 'animate-spin text-slate-900' : 'text-slate-500'} />
            <span>Perbarui</span>
          </button>
        </div>
      </div>

      {/* Ringkasan HPL */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {[
          { label: 'Total Pengajuan HPL', value: stats?.total ?? '—', tone: 'text-slate-900', sub: 'Seluruh status' },
          { label: 'Perlu Verifikasi', value: countOf('MENUNGGU_VERIFIKASI'), tone: 'text-amber-700', sub: 'Menunggu tindakan' },
          { label: 'Sedang Diproses', value: countOf('DIPROSES') + countOf('VALID'), tone: 'text-sky-700', sub: 'Berkas sah / dikerjakan' },
          { label: 'Selesai', value: countOf('SELESAI') + countOf('DIAMBIL'), tone: 'text-emerald-700', sub: 'Tuntas' },
        ].map((k) => (
          <div key={k.label} className="bg-white rounded-xl border border-slate-200 shadow-soft p-3.5">
            <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block">{k.label}</span>
            <span className={`text-xl font-bold font-mono ${k.tone} block mt-1`}>{k.value}</span>
            <span className="text-[10px] text-slate-500">{k.sub}</span>
          </div>
        ))}
      </div>

      {/* Status Tabs */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-soft p-1.5 overflow-x-auto scrollbar-none">
        <div className="flex items-center gap-1 min-w-max">
          {STATUS_TABS.map((tab) => {
            const active = status === tab.key;
            return (
              <button
                key={tab.key}
                type="button"
                onClick={() => handleStatusTab(tab.key)}
                className={`flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold whitespace-nowrap transition-soft cursor-pointer ${
                  active ? 'bg-accent text-white shadow-xs' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Pencarian */}
      <div className="bg-white p-3 sm:p-4 rounded-xl border border-slate-200 shadow-soft flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3">
        <form onSubmit={handleSearch} className="w-full lg:max-w-md flex items-center gap-2">
          <div className="relative flex-1">
            <Search size={14} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Cari nomor antrean, NIK, atau nama pemohon..."
              className="w-full pl-9 pr-8 py-2 rounded-lg border border-slate-200 bg-white text-xs font-medium text-slate-900 focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-900 transition-soft placeholder:text-slate-500"
            />
            {searchInput && (
              <button
                type="button"
                onClick={handleClearSearch}
                className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-600 p-0.5 cursor-pointer"
              >
                <X size={13} />
              </button>
            )}
          </div>
          <button type="submit" className="btn-primary text-xs py-2 px-3.5">
            Cari
          </button>
        </form>

        {(search || status !== 'all') && (
          <button
            type="button"
            onClick={resetAllFilters}
            className="btn-ghost text-xs py-2 px-2.5 text-slate-500 hover:text-rose-600 self-start lg:self-auto"
            title="Reset semua filter"
          >
            <RotateCcw size={12} />
            <span>Reset</span>
          </button>
        )}
      </div>

      {/* Tabel */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-soft overflow-hidden">
        <div className="overflow-x-auto">
          <table className="mobile-card-table w-full text-left text-sm sm:text-xs">
            <thead className="bg-slate-50 text-slate-500 font-semibold uppercase tracking-wider border-b border-slate-200 text-[11px]">
              <tr>
                <th className="py-3.5 px-4">No. Antrean</th>
                <th className="py-3.5 px-4">Pemohon & NIK</th>
                <th className="py-3.5 px-4">Layanan</th>
                <th className="py-3.5 px-4">Lokasi</th>
                <th className="py-3.5 px-4">Hari Perkiraan Lahir</th>
                <th className="py-3.5 px-4">Penilaian</th>
                <th className="py-3.5 px-4">Waktu Masuk</th>
                <th className="py-3.5 px-4 text-right">Tindakan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              {loading ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-slate-500">
                    <div className="flex flex-col items-center justify-center gap-2" role="status" aria-live="polite">
                      <Loader2 size={20} className="animate-spin text-slate-900" />
                      <span className="text-xs">Memuat data HPL...</span>
                    </div>
                  </td>
                </tr>
              ) : loadError ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-slate-500">
                    <div className="flex flex-col items-center justify-center gap-2 max-w-sm mx-auto" role="alert">
                      <AlertCircle size={32} className="text-rose-400" />
                      <p className="text-sm font-bold text-slate-800">Data gagal dimuat</p>
                      <p className="text-xs text-slate-500 leading-relaxed">
                        Terjadi gangguan saat mengambil data HPL. Muat ulang untuk mencoba lagi.
                      </p>
                      <button
                        type="button"
                        onClick={() => { setLoading(true); setReloadKey((k) => k + 1); }}
                        className="btn-secondary text-xs mt-2 py-1.5 px-3"
                      >
                        Coba Muat Ulang
                      </button>
                    </div>
                  </td>
                </tr>
              ) : data.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-slate-500">
                    <div className="flex flex-col items-center justify-center gap-2 max-w-sm mx-auto">
                      <Inbox size={32} className="text-slate-300" />
                      <p className="text-sm font-bold text-slate-800">Belum ada pengajuan HPL</p>
                      <p className="text-xs text-slate-500 leading-relaxed">
                        {search || status !== 'all'
                          ? 'Tidak ada permohonan HPL yang cocok dengan kriteria pencarian Anda.'
                          : 'Saat ini belum ada warga yang mengajukan layanan HPL melalui WhatsApp Bot.'}
                      </p>
                      {(search || status !== 'all') && (
                        <button type="button" onClick={resetAllFilters} className="btn-secondary text-xs mt-2 py-1.5 px-3">
                          Tampilkan Semua HPL
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ) : (
                data.map((row) => {
                  const createdAtMs = parseLocalDate(row.created_at)?.getTime();
                  const isNew = nowTs > 0 && createdAtMs != null && Date.now() - createdAtMs < 30 * 60 * 1000;
                  return (
                    <tr key={row.id} className="hover:bg-slate-50/80 transition-soft">
                      <td data-label="Nomor Antrean" className="py-3.5 px-4 whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <span className="font-mono font-bold text-xs text-slate-900">{row.nomor_antrean}</span>
                          {isNew && (
                            <span className="px-1 py-0.2 rounded bg-amber-100 text-amber-800 text-[10px] font-bold">Baru</span>
                          )}
                        </div>
                        <span className="text-[10px] text-slate-500 font-mono block mt-0.5">#{row.id}</span>
                      </td>

                      <td data-label="Pemohon" className="py-3.5 px-4">
                        <div className="font-semibold text-slate-900 truncate max-w-[170px]">
                          {row.nama_input || 'Warga'}
                        </div>
                        <div className="font-mono text-[11px] text-slate-500 tracking-tight">{row.nik_input}</div>
                      </td>

                      <td data-label="Layanan" className="py-3.5 px-4">
                        <div className="font-medium text-slate-800 truncate max-w-[210px]">{row.sub_nama}</div>
                        <div className="text-[11px] text-slate-500 truncate max-w-[210px]">{row.kategori_nama}</div>
                      </td>

                      <td data-label="Lokasi" className="py-3.5 px-4 whitespace-nowrap">
                        {row.lokasi_nama ? (
                          <div>
                            <span className="inline-flex items-center gap-1 text-purple-700 font-semibold text-[11px] bg-purple-50 px-2 py-0.5 rounded border border-purple-200">
                              <MapPin size={11} className="text-purple-600" />
                              <span>{row.lokasi_nama}</span>
                            </span>
                            <span className="text-[10px] text-slate-500 block mt-0.5">
                              Jemput Bola ({row.kecamatan_nama})
                            </span>
                          </div>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-slate-600">
                            <MapPin size={11} className="text-slate-500" />
                            <span>{KECAMATAN_MAP[row.kecamatan_id]?.nama || row.kecamatan_nama}</span>
                          </span>
                        )}
                      </td>

                      <td data-label="Hari Perkiraan Lahir" className="py-3.5 px-4 whitespace-nowrap">
                        <HplCell tanggal={row.tanggal_hpl} />
                      </td>

                      <td data-label="Penilaian" className="py-3.5 px-4 whitespace-nowrap">
                        {row.rating ? (
                          <span className="inline-flex items-center gap-1">
                            <span className="text-amber-500 tracking-tight">{ratingStars(row.rating)}</span>
                            <span className="font-mono text-[11px] font-semibold text-slate-600">{row.rating}/5</span>
                          </span>
                        ) : (
                          <span className="text-slate-300">—</span>
                        )}
                      </td>

                      <td data-label="Waktu Masuk" className="py-3.5 px-4 whitespace-nowrap text-slate-500 font-mono text-xs">
                        <div>{formatDate(row.created_at)}</div>
                        <div className="text-slate-500 text-[10px]">{formatRelativeTime(row.created_at)}</div>
                      </td>

                      <td data-label="Tindakan" className="py-3.5 px-4 text-right whitespace-nowrap">
                        <Link to={`/antrean/${row.id}`} className="btn-primary py-1.5 px-3 text-xs">
                          <span>Periksa</span>
                          <ArrowRight size={12} />
                        </Link>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        <div className="p-4 border-t border-slate-200 flex flex-col sm:flex-row items-center justify-between gap-3 text-xs text-slate-500">
          <div>
            Menampilkan <span className="font-semibold text-slate-700">{data.length}</span> dari{' '}
            <span className="font-semibold text-slate-700">{total}</span> pengajuan HPL
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => goToPage(page - 1)}
              disabled={page <= 1}
              className="btn-secondary py-1 px-2.5 text-xs disabled:opacity-40"
            >
              <ChevronLeft size={13} />
              <span>Sebelumnya</span>
            </button>
            <span className="font-semibold font-mono text-slate-700 px-2">
              Halaman {page} / {totalPages}
            </span>
            <button
              type="button"
              onClick={() => goToPage(page + 1)}
              disabled={page >= totalPages}
              className="btn-secondary py-1 px-2.5 text-xs disabled:opacity-40"
            >
              <span>Selanjutnya</span>
              <ChevronRight size={13} />
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
