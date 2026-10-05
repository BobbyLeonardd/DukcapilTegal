import { useState, useEffect, useCallback, useRef } from 'react';
import { DashboardLayout } from '@/components/dashboard-layout';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { useToast } from '@/components/toast';
import { apiFetch } from '@/lib/api';
import { useAutoSync } from '@/lib/use-auto-sync';
import { useAuth } from '@/lib/auth-context';
import { KECAMATAN_MAP } from '@/lib/utils';
import {
  MapPin,
  Plus,
  Search,
  RefreshCw,
  Calendar,
  Clock,
  Pencil,
  Trash2,
  X,
  Loader2,
  Building2,
  School,
  Car,
  AlertCircle,
  CheckCircle2,
  Info,
} from 'lucide-react';

const TIPE_OPTIONS = [
  { value: 'jemput_bola', label: 'Jemput Bola (Sekolah / Lembaga)', icon: School },
  { value: 'pos_keliling', label: 'Layanan Keliling (Mobil / Posko)', icon: Car },
  { value: 'pos_khusus', label: 'Pos Pelayanan Khusus / Acara', icon: Building2 },
];

export default function LokasiPage() {
  return (
    <DashboardLayout>
      <LokasiContent />
    </DashboardLayout>
  );
}

function LokasiContent() {
  const { user } = useAuth();
  const toast = useToast();

  const isSuperadmin = user?.role === 'superadmin';

  const [lokasiList, setLokasiList] = useState([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [kecamatanFilter, setKecamatanFilter] = useState('all');

  // Modal State
  const [modalOpen, setModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState(null);
  const [saving, setSaving] = useState(false);

  // Form State
  const [formNama, setFormNama] = useState('');
  const [formTipe, setFormTipe] = useState('jemput_bola');
  const [formKecamatanId, setFormKecamatanId] = useState('');
  const [formAlamat, setFormAlamat] = useState('');
  const [formTanggalMulai, setFormTanggalMulai] = useState('');
  const [formTanggalSelesai, setFormTanggalSelesai] = useState('');
  const [formJamLayanan, setFormJamLayanan] = useState('08.30 - 13.00 WIB');
  const [formKeterangan, setFormKeterangan] = useState('');
  const [formIsAktif, setFormIsAktif] = useState(true);

  // Delete State
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  // Id of the lokasi whose status PATCH is in flight — guards double-click races.
  const [togglingId, setTogglingId] = useState(null);

  const fetchLokasi = useCallback(async (isRefresh = false, isSilent = false) => {
    // Refresh manual → spinner kecil (header). Auto-sync silent → TANPA spinner/loading,
    // jangan sampai seluruh grid unmount ke "Memuat..." setiap 30 detik.
    if (isRefresh && !isSilent) setRefreshing(true);
    else if (!isSilent) setLoading(true);
    try {
      const res = await apiFetch('/lokasi');
      setLokasiList(res?.data || []);
    } catch (err) {
      toast.error(err.message || 'Gagal memuat data titik layanan');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [toast]);

  useEffect(() => {
    // Jangan memanggil API sebelum gate superadmin — petugas akan menerima 401/403
    // yang memunculkan toast error sebelum panel "Akses Terbatas" tampil.
    if (isSuperadmin) fetchLokasi();
  }, [fetchLokasi, isSuperadmin]);

  useAutoSync(() => fetchLokasi(false, true), 30_000, !isSuperadmin || modalOpen || saving || deleting);

  const modalRef = useRef(null);

  // Modal berperilaku sebagai dialog: Escape menutup (kecuali saat menyimpan) dan Tab
  // tetap berada di dalam modal.
  useEffect(() => {
    if (!modalOpen) return undefined;
    const onKey = (e) => {
      if (e.key === 'Escape' && !saving) setModalOpen(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [modalOpen, saving]);

  function trapModalFocus(e) {
    if (e.key !== 'Tab' || !modalRef.current) return;
    const items = Array.from(
      modalRef.current.querySelectorAll('button, input, select, textarea')
    ).filter((el) => !el.disabled);
    if (!items.length) return;
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }

  function handleOpenCreate() {
    setEditingItem(null);
    setFormNama('');
    setFormTipe('jemput_bola');
    setFormKecamatanId('');
    setFormAlamat('');
    setFormTanggalMulai('');
    setFormTanggalSelesai('');
    setFormJamLayanan('08.30 - 13.00 WIB');
    setFormKeterangan('');
    setFormIsAktif(true);
    setModalOpen(true);
  }

  function handleOpenEdit(item) {
    setEditingItem(item);
    setFormNama(item.nama || '');
    setFormTipe(item.tipe || 'jemput_bola');
    setFormKecamatanId(item.kecamatan_id ? String(item.kecamatan_id) : '');
    setFormAlamat(item.alamat || '');
    setFormTanggalMulai(item.tanggal_mulai || '');
    setFormTanggalSelesai(item.tanggal_selesai || '');
    setFormJamLayanan(item.jam_layanan || '');
    setFormKeterangan(item.keterangan || '');
    setFormIsAktif(Boolean(item.is_aktif));
    setModalOpen(true);
  }

  async function handleSubmit(e) {
    e.preventDefault();
    if (!formNama.trim()) {
      toast.error('Nama kegiatan / titik layanan wajib diisi');
      return;
    }
    if (!formAlamat.trim()) {
      toast.error('Alamat / tempat pelaksanaan wajib diisi');
      return;
    }

    setSaving(true);
    const payload = {
      nama: formNama.trim(),
      tipe: formTipe,
      kecamatan_id: formKecamatanId ? Number(formKecamatanId) : null,
      alamat: formAlamat.trim(),
      tanggal_mulai: formTanggalMulai || null,
      tanggal_selesai: formTanggalSelesai || null,
      jam_layanan: formJamLayanan.trim() || null,
      keterangan: formKeterangan.trim() || null,
      is_aktif: formIsAktif ? 1 : 0,
    };

    try {
      if (editingItem) {
        await apiFetch(`/lokasi/${editingItem.id}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        });
        toast.success(`Titik layanan "${payload.nama}" berhasil diperbarui`);
      } else {
        await apiFetch('/lokasi', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        toast.success(`Titik layanan "${payload.nama}" berhasil ditambahkan`);
      }
      setModalOpen(false);
      fetchLokasi();
    } catch (err) {
      toast.error(err.message || 'Gagal menyimpan data titik layanan');
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleStatus(item) {
    if (togglingId !== null) return; // ignore while a PATCH is already in flight
    const nextStatus = item.is_aktif ? 0 : 1;
    setTogglingId(item.id);
    try {
      await apiFetch(`/lokasi/${item.id}`, {
        method: 'PATCH',
        body: JSON.stringify({ is_aktif: nextStatus }),
      });
      toast.success(
        nextStatus === 1
          ? `Titik layanan "${item.nama}" diaktifkan`
          : `Titik layanan "${item.nama}" dinonaktifkan`
      );
      fetchLokasi();
    } catch (err) {
      toast.error(err.message || 'Gagal mengubah status');
    } finally {
      setTogglingId(null);
    }
  }

  async function handleConfirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await apiFetch(`/lokasi/${deleteTarget.id}`, { method: 'DELETE' });
      toast.success(`Titik layanan "${deleteTarget.nama}" berhasil dihapus`);
      setDeleteTarget(null);
      fetchLokasi();
    } catch (err) {
      toast.error(err.message || 'Gagal menghapus titik layanan');
    } finally {
      setDeleting(false);
    }
  }

  // Filtered List
  const filtered = lokasiList.filter((item) => {
    if (statusFilter === 'aktif' && !item.is_aktif) return false;
    if (statusFilter === 'nonaktif' && item.is_aktif) return false;
    if (kecamatanFilter !== 'all' && String(item.kecamatan_id) !== kecamatanFilter) return false;
    if (search.trim()) {
      const q = search.toLowerCase();
      const matchNama = (item.nama || '').toLowerCase().includes(q);
      const matchAlamat = (item.alamat || '').toLowerCase().includes(q);
      const matchKec = (item.kecamatan_nama || '').toLowerCase().includes(q);
      const matchKet = (item.keterangan || '').toLowerCase().includes(q);
      return matchNama || matchAlamat || matchKec || matchKet;
    }
    return true;
  });

  const totalAktif = lokasiList.filter((l) => l.is_aktif).length;
  const totalJemputBola = lokasiList.filter((l) => l.tipe === 'jemput_bola').length;
  const totalKeliling = lokasiList.filter((l) => l.tipe === 'pos_keliling').length;

  if (!isSuperadmin) {
    return (
      <div className="max-w-xl mx-auto py-12 text-center">
        <div className="w-12 h-12 rounded-xl bg-amber-50 text-amber-700 mx-auto flex items-center justify-center mb-3 border border-amber-200">
          <AlertCircle size={24} />
        </div>
        <h2 className="text-base font-bold text-slate-900">Akses Terbatas</h2>
        <p className="text-xs text-slate-500 mt-1 max-w-sm mx-auto">
          Pengelolaan titik pelayanan dan layanan jemput bola hanya dapat diakses oleh akun Administrator Utama Disdukcapil Kota Tegal.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4 select-none">
      {/* Page Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pb-3 border-b border-slate-200">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-lg font-bold tracking-tight text-slate-900">
              Titik Pelayanan dan Layanan Jemput Bola
            </h1>
            <span className="px-2 py-0.5 rounded text-[10px] font-semibold bg-slate-100 text-slate-700 border border-slate-200">
              Administrator Utama
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            Kelola jadwal perekaman KTP-el keliling, pelayanan di sekolah, dan pos pelayanan di luar gedung.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={() => fetchLokasi(true, false)}
            disabled={refreshing}
            className="flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50 transition-soft cursor-pointer disabled:opacity-50"
            title="Perbarui data"
          >
            <RefreshCw size={13} className={refreshing ? 'animate-spin' : ''} />
            <span className="">Perbarui</span>
          </button>

          <button
            onClick={handleOpenCreate}
            className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-accent text-white text-xs font-semibold hover:bg-accent-hover transition-soft cursor-pointer shadow-xs"
          >
            <Plus size={14} />
            <span>Tambah Titik Pelayanan</span>
          </button>
        </div>
      </div>

      {/* Quick Summary Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="p-3.5 rounded-xl bg-white border border-slate-200 shadow-soft">
          <div className="flex items-center justify-between mb-1">
            <span className="text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
              Total Titik
            </span>
            <MapPin size={15} className="text-slate-500" />
          </div>
          <p className="text-xl font-bold text-slate-900">{lokasiList.length}</p>
          <span className="text-[11px] text-slate-500">Terdaftar di sistem</span>
        </div>

        <div className="p-3.5 rounded-xl bg-white border border-slate-200 shadow-soft">
          <div className="flex items-center justify-between mb-1">
            <span className="text-[11px] font-semibold text-emerald-600 uppercase tracking-wider">
              Sedang Aktif
            </span>
            <CheckCircle2 size={15} className="text-emerald-500" />
          </div>
          <p className="text-xl font-bold text-emerald-700">{totalAktif}</p>
          <span className="text-[11px] text-emerald-600/80">Ditampilkan pada informasi bot WhatsApp</span>
        </div>

        <div className="p-3.5 rounded-xl bg-white border border-slate-200 shadow-soft">
          <div className="flex items-center justify-between mb-1">
            <span className="text-[11px] font-semibold text-blue-600 uppercase tracking-wider">
              Jemput Bola Sekolah
            </span>
            <School size={15} className="text-blue-500" />
          </div>
          <p className="text-xl font-bold text-blue-700">{totalJemputBola}</p>
          <span className="text-[11px] text-slate-500">Perekaman pemula</span>
        </div>

        <div className="p-3.5 rounded-xl bg-white border border-slate-200 shadow-soft">
          <div className="flex items-center justify-between mb-1">
            <span className="text-[11px] font-semibold text-purple-600 uppercase tracking-wider">
              Pos Keliling
            </span>
            <Car size={15} className="text-purple-500" />
          </div>
          <p className="text-xl font-bold text-purple-700">{totalKeliling}</p>
          <span className="text-[11px] text-slate-500">Mobil atau kegiatan pelayanan keliling</span>
        </div>
      </div>

      {/* Info Banner */}
      <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 flex items-start gap-2.5 text-xs text-slate-600">
        <Info size={16} className="text-slate-500 shrink-0 mt-0.5" />
        <p className="leading-relaxed">
          Semua titik layanan dengan status <strong className="text-emerald-700 font-semibold">Aktif</strong> akan otomatis ditampilkan ke warga saat mengetik perintah <strong className="font-mono text-slate-900 bg-white px-1 py-0.5 rounded border border-slate-200">INFO</strong> di bot WhatsApp Dukcapil Tegal.
        </p>
      </div>

      {/* Filter & Search Bar */}
      <div className="bg-white p-3 sm:p-4 rounded-xl border border-slate-200 shadow-soft flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-2.5 sm:gap-3">
        <div className="relative flex-1">
          <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
          <input
            type="text"
            placeholder="Cari nama lokasi, alamat, atau sekolah..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="w-full pl-9 pr-3 py-2 text-xs rounded-lg border border-slate-200 focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-900 transition-soft"
          />
          {search && (
            <button
              onClick={() => setSearch('')}
              className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-500 hover:text-slate-600"
            >
              <X size={13} />
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 w-full lg:w-auto shrink-0">
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="px-2.5 py-2 text-xs rounded-lg border border-slate-200 bg-white text-slate-700 focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-900 transition-soft cursor-pointer"
          >
            <option value="all">Semua Status</option>
            <option value="aktif">Status: Aktif</option>
            <option value="nonaktif">Status: Selesai / Nonaktif</option>
          </select>

          <select
            value={kecamatanFilter}
            onChange={(e) => setKecamatanFilter(e.target.value)}
            className="px-2.5 py-2 text-xs rounded-lg border border-slate-200 bg-white text-slate-700 focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-900 transition-soft cursor-pointer"
          >
            <option value="all">Semua Kecamatan</option>
            {Object.entries(KECAMATAN_MAP).map(([id, kec]) => (
              <option key={id} value={id}>
                Kec. {kec.nama}
              </option>
            ))}
          </select>
        </div>
      </div>

      {/* Lokasi Card Grid */}
      {loading ? (
        <div className="p-12 text-center bg-white rounded-xl border border-slate-200 shadow-soft">
          <Loader2 size={24} className="animate-spin text-slate-500 mx-auto mb-2" />
          <p className="text-xs text-slate-500">Memuat daftar titik layanan...</p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="p-12 text-center bg-white rounded-xl border border-slate-200 shadow-soft">
          <div className="w-10 h-10 rounded-full bg-slate-100 text-slate-500 mx-auto flex items-center justify-center mb-2">
            <MapPin size={18} />
          </div>
          <p className="text-xs font-bold text-slate-700">Belum ada titik layanan</p>
          <p className="text-[11px] text-slate-500 mt-0.5">
            {search || statusFilter !== 'all' || kecamatanFilter !== 'all'
              ? 'Tidak ada lokasi yang cocok dengan filter yang dipilih.'
              : 'Pilih tombol "Tambah Titik Pelayanan" untuk mendaftarkan jadwal layanan jemput bola baru.'}
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
          {filtered.map((item) => {
            const isAktif = Boolean(item.is_aktif);
            const tipeOpt = TIPE_OPTIONS.find((t) => t.value === item.tipe) || TIPE_OPTIONS[0];
            const TipeIcon = tipeOpt.icon;

            return (
              <div
                key={item.id}
                className="bg-white rounded-xl border border-slate-200 shadow-soft p-4 flex flex-col justify-between transition-soft hover:border-slate-300"
              >
                <div>
                  {/* Top Badges */}
                  <div className="flex items-center justify-between gap-2 mb-2">
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[10px] font-semibold bg-slate-100 text-slate-700 border border-slate-200">
                      <TipeIcon size={11} className="text-slate-500" />
                      <span>{tipeOpt.label}</span>
                    </span>

                    <button
                      onClick={() => handleToggleStatus(item)}
                      disabled={togglingId !== null}
                      className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-semibold border cursor-pointer transition-soft disabled:opacity-60 disabled:cursor-not-allowed ${
                        isAktif
                          ? 'bg-emerald-50 text-emerald-700 border-emerald-200 hover:bg-emerald-100'
                          : 'bg-slate-100 text-slate-600 border-slate-200 hover:bg-slate-200'
                      }`}
                      title="Klik untuk ubah status aktif/selesai"
                    >
                      <span className={`w-1.5 h-1.5 rounded-full ${isAktif ? 'bg-emerald-500' : 'bg-slate-400'}`} />
                      <span>{isAktif ? 'Aktif (Tampil di WA)' : 'Selesai / Nonaktif'}</span>
                    </button>
                  </div>

                  {/* Title & Address */}
                  <h3 className="text-sm font-bold text-slate-900 tracking-tight leading-snug">
                    {item.nama}
                  </h3>
                  <div className="flex items-start gap-1.5 mt-1 text-xs text-slate-600">
                    <MapPin size={13} className="text-slate-500 shrink-0 mt-0.5" />
                    <span>
                      {item.alamat}
                      {item.kecamatan_nama && (
                        <span className="font-semibold text-slate-700"> (Kec. {item.kecamatan_nama})</span>
                      )}
                    </span>
                  </div>

                  {/* Schedule & Timing */}
                  {(item.tanggal_mulai || item.jam_layanan) && (
                    <div className="mt-3 p-2 rounded-lg bg-slate-50 border border-slate-100 text-[11px] text-slate-600 space-y-1">
                      {item.tanggal_mulai && (
                        <div className="flex items-center gap-1.5">
                          <Calendar size={12} className="text-slate-500 shrink-0" />
                          <span>
                            {item.tanggal_mulai}
                            {item.tanggal_selesai && item.tanggal_selesai !== item.tanggal_mulai
                              ? ` s.d. ${item.tanggal_selesai}`
                              : ''}
                          </span>
                        </div>
                      )}
                      {item.jam_layanan && (
                        <div className="flex items-center gap-1.5">
                          <Clock size={12} className="text-slate-500 shrink-0" />
                          <span>{item.jam_layanan}</span>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Description / Instructions */}
                  {item.keterangan && (
                    <p className="mt-2.5 text-[11px] text-slate-500 line-clamp-2">
                      <span className="font-semibold text-slate-600">Catatan:</span> {item.keterangan}
                    </p>
                  )}
                </div>

                {/* Card Action Buttons */}
                <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-end gap-2">
                  <button
                    onClick={() => handleOpenEdit(item)}
                    className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 text-[11px] font-semibold text-slate-700 hover:bg-slate-50 transition-soft cursor-pointer"
                  >
                    <Pencil size={12} />
                    <span>Edit</span>
                  </button>

                  <button
                    onClick={() => setDeleteTarget(item)}
                    className="flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-transparent text-[11px] font-semibold text-rose-600 hover:bg-rose-50 hover:border-rose-200 transition-soft cursor-pointer"
                  >
                    <Trash2 size={12} />
                    <span>Hapus</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Modal Tambah / Edit */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div
            ref={modalRef}
            role="dialog"
            aria-modal="true"
            aria-labelledby="lokasi-modal-title"
            onKeyDown={trapModalFocus}
            className="bg-white rounded-2xl border border-slate-200 shadow-xl max-w-lg w-full p-5 sm:p-6 space-y-4 my-8"
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-200">
              <div className="flex items-center gap-2">
                <div className="w-8 h-8 rounded-lg bg-slate-900 text-white flex items-center justify-center">
                  <MapPin size={16} />
                </div>
                <div>
                  <h3 id="lokasi-modal-title" className="text-sm font-bold text-slate-900">
                    {editingItem ? 'Edit Titik Layanan' : 'Tambah Titik Layanan Baru'}
                  </h3>
                  <p className="text-[11px] text-slate-500">
                    {editingItem ? 'Perbarui informasi jadwal atau lokasi' : 'Daftarkan jadwal perekaman jemput bola baru'}
                  </p>
                </div>
              </div>
              <button
                onClick={() => setModalOpen(false)}
                className="text-slate-500 hover:text-slate-600 p-1 rounded-lg hover:bg-slate-100"
              >
                <X size={16} />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-3.5">
              {/* Nama Lokasi */}
              <div>
                <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                  Nama Kegiatan / Lokasi <span className="text-rose-600">*</span>
                </label>
                <input
                  type="text"
                  placeholder="Misal: Perekaman KTP-el Pemula SMAN 1 Tegal"
                  value={formNama}
                  onChange={(e) => setFormNama(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-900 transition-soft"
                  autoFocus
                  required
                />
              </div>

              {/* Tipe & Kecamatan */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                    Tipe Layanan
                  </label>
                  <select
                    value={formTipe}
                    onChange={(e) => setFormTipe(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 bg-white text-slate-700 focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-900 transition-soft cursor-pointer"
                  >
                    {TIPE_OPTIONS.map((t) => (
                      <option key={t.value} value={t.value}>
                        {t.label}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                    Wilayah Kecamatan
                  </label>
                  <select
                    value={formKecamatanId}
                    onChange={(e) => setFormKecamatanId(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 bg-white text-slate-700 focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-900 transition-soft cursor-pointer"
                  >
                    <option value="">Pilih Kecamatan (Opsional)</option>
                    {Object.entries(KECAMATAN_MAP).map(([id, kec]) => (
                      <option key={id} value={id}>
                        Kec. {kec.nama}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Alamat Lengkap */}
              <div>
                <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                  Alamat / Ruangan Pelaksanaan <span className="text-rose-600">*</span>
                </label>
                <input
                  type="text"
                  placeholder="Misal: Jl. Menteri Supeno No. 16, Aula Utama SMAN 1"
                  value={formAlamat}
                  onChange={(e) => setFormAlamat(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-900 transition-soft"
                  required
                />
              </div>

              {/* Tanggal & Jam */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                    Tanggal Mulai
                  </label>
                  <input
                    type="date"
                    value={formTanggalMulai}
                    onChange={(e) => setFormTanggalMulai(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 text-slate-700 focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-900 transition-soft"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                    Tanggal Selesai
                  </label>
                  <input
                    type="date"
                    value={formTanggalSelesai}
                    onChange={(e) => setFormTanggalSelesai(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 text-slate-700 focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-900 transition-soft"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                    Jam Layanan
                  </label>
                  <input
                    type="text"
                    placeholder="08.30 - 13.00 WIB"
                    value={formJamLayanan}
                    onChange={(e) => setFormJamLayanan(e.target.value)}
                    className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 text-slate-700 focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-900 transition-soft"
                  />
                </div>
              </div>

              {/* Keterangan / Syarat Tambahan */}
              <div>
                <label className="block text-[11px] font-bold text-slate-700 uppercase tracking-wider mb-1">
                  Keterangan / Persyaratan Peserta
                </label>
                <textarea
                  rows={2}
                  placeholder="Misal: Khusus siswa usia 16-17 tahun. Membawa fotokopi Kartu Keluarga."
                  value={formKeterangan}
                  onChange={(e) => setFormKeterangan(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-slate-200 focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-900 transition-soft"
                />
              </div>

              {/* Status Aktif Switch */}
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 flex items-center justify-between">
                <div>
                  <p className="text-xs font-bold text-slate-900">Aktifkan Titik Layanan</p>
                  <p className="text-[11px] text-slate-500">
                    Jika aktif, info lokasi ini langsung tampil di WhatsApp bot.
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={formIsAktif}
                  onChange={(e) => setFormIsAktif(e.target.checked)}
                  className="w-4 h-4 rounded border-slate-300 text-slate-900 focus:ring-slate-900 cursor-pointer"
                />
              </div>

              {/* Modal Buttons */}
              <div className="pt-3 border-t border-slate-100 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  disabled={saving}
                  className="px-3.5 py-2 text-xs font-semibold text-slate-600 hover:bg-slate-100 rounded-lg transition-soft cursor-pointer"
                >
                  Batal
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="flex items-center gap-1.5 px-4 py-2 bg-accent hover:bg-accent-hover text-white text-xs font-semibold rounded-lg transition-soft cursor-pointer disabled:opacity-50 shadow-xs"
                >
                  {saving && <Loader2 size={13} className="animate-spin" />}
                  <span>{editingItem ? 'Simpan Perubahan' : 'Tambah Titik Pelayanan'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={!!deleteTarget}
        title="Hapus Titik Layanan?"
        message={
          deleteTarget
            ? `Apakah Anda yakin ingin menghapus lokasi ${deleteTarget.nama}? Data yang dihapus tidak dapat dipulihkan.`
            : ''
        }
        confirmLabel="Hapus"
        variant="danger"
        loading={deleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
