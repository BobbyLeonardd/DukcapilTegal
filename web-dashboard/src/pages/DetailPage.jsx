import { useState, useEffect, useCallback } from 'react';
import { useParams, Link } from 'react-router-dom';
import { DashboardLayout } from '@/components/dashboard-layout';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { useToast } from '@/components/toast';
import { apiFetch, getFileUrl } from '@/lib/api';
import { useAutoSync } from '@/lib/use-auto-sync';
import { STATUS_CONFIG, AKSI_TIMELINE, formatDate, formatFileSize, formatRelativeTime, QUICK_REJECT_REASONS, ratingStars } from '@/lib/utils';
import {
  ArrowLeft,
  CheckCircle,
  XCircle,
  Loader2,
  FileText,
  Clock,
  ExternalLink,
  MessageCircle,
  MapPin,
  ShieldCheck,
  Check,
  AlertTriangle,
  Copy,
  CheckCheck,
  ZoomIn,
  ZoomOut,
  RotateCw,
  Phone,
  User,
  RotateCcw,
} from 'lucide-react';

export default function DetailPage() {
  return (
    <DashboardLayout>
      <DetailContent />
    </DashboardLayout>
  );
}

function DetailContent() {
  const params = useParams();
  const toast = useToast();
  const id = params.id;
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [loadStatus, setLoadStatus] = useState(null);
  const [actionLoading, setActionLoading] = useState(false);
  const [catatan, setCatatan] = useState('');
  const [showReject, setShowReject] = useState(false);
  const [confirm, setConfirm] = useState(null);
  const [copiedNik, setCopiedNik] = useState(false);
  const [activeDocIdx, setActiveDocIdx] = useState(0);
  const [zoomLevel, setZoomLevel] = useState(1);
  const [rotation, setRotation] = useState(0);
  // Modal pesan ke warga (dikirim lewat nomor bot, bukan nomor pribadi petugas).
  const [showPesan, setShowPesan] = useState(false);
  const [pesanTeks, setPesanTeks] = useState('');
  const [templates, setTemplates] = useState([]);
  const [pesanLoading, setPesanLoading] = useState(false);

  const loadDetail = useCallback(async (initial = false) => {
    if (initial) {
      setLoading(true);
      setLoadError(false);
      setLoadStatus(null);
    }
    try {
      const result = await apiFetch(`/pengajuan/${id}`);
      setData(result);
      setLoadError(false);
    } catch (e) {
      console.error('[Detail] Error:', e);
      if (initial) {
        setLoadError(true);
        setLoadStatus(e.status ?? null);
        toast.error(`Gagal memuat detail pengajuan: ${e.message}`);
      }
    } finally {
      if (initial) setLoading(false);
    }
  }, [id, toast]);

  useEffect(() => {
    // Reset tampilan dokumen supaya tiket sebelumnya tidak tersisa saat navigasi /antrean/:id.
    setActiveDocIdx(0);
    setZoomLevel(1);
    setRotation(0);
    loadDetail(true);
  }, [id, loadDetail]);

  useAutoSync(() => loadDetail(false), 10_000, actionLoading || Boolean(confirm) || showReject || showPesan || loadStatus === 404 || loadStatus === 403);

  // Template pesan diambil sekali saat modal dibuka. Isi placeholder {nama} dan {nomor} diisi
  // di sisi klien supaya petugas melihat kalimat utuh dan bisa langsung mengeditnya.
  async function openPesan() {
    setShowPesan(true);
    setPesanTeks('');
    if (templates.length) return;
    try {
      const res = await apiFetch('/pengajuan/template-pesan');
      setTemplates(res.data || []);
    } catch (e) {
      console.error('[Detail] Gagal memuat template pesan:', e);
      toast.error('Gagal memuat template pesan');
    }
  }

  function pakaiTemplate(t) {
    const isi = String(t.teks || '')
      .replaceAll('{nama}', data?.nama_input || 'Bapak/Ibu')
      .replaceAll('{nomor}', data?.nomor_antrean || '');
    setPesanTeks(isi);
  }

  async function kirimPesan() {
    const teks = pesanTeks.trim();
    if (teks.length < 5) {
      toast.error('Pesan terlalu pendek (minimal 5 karakter)');
      return;
    }
    setPesanLoading(true);
    try {
      await apiFetch(`/pengajuan/${id}/pesan`, {
        method: 'POST',
        body: JSON.stringify({ pesan: teks }),
      });
      toast.success('Pesan dikirim ke warga melalui nomor resmi Disdukcapil');
      setShowPesan(false);
      setPesanTeks('');
      loadDetail(false);
    } catch (e) {
      console.error('[Detail] Gagal mengirim pesan:', e);
      toast.error(e.message || 'Gagal mengirim pesan');
    } finally {
      setPesanLoading(false);
    }
  }

  function requestAction(action, body = {}, meta = {}) {
    setConfirm({
      action,
      body,
      title: meta.title || 'Konfirmasi Tindakan',
      message: meta.message || 'Tindakan ini akan mengubah status pengajuan dan mengirim notifikasi WhatsApp ke warga.',
      label: meta.label || 'Ya, Lanjutkan',
      variant: meta.variant || 'primary',
    });
  }

  async function executeAction() {
    if (!confirm) return;
    const { action, body } = confirm;
    setActionLoading(true);
    try {
      await apiFetch(`/pengajuan/${id}/${action}`, {
        method: 'PATCH',
        body: JSON.stringify(body),
      });
      setCatatan('');
      setShowReject(false);
      setConfirm(null);
      // DIAMBIL tidak mengirim notifikasi WA (prosedur internal serah terima) — jangan
      // mengklaim "notifikasi telah diantrekan" untuk aksi itu.
      toast.success(confirm.action === 'diambil'
        ? 'Status diperbarui: dokumen ditandai sudah diambil warga (tanpa notifikasi WhatsApp).'
        : 'Status berhasil diperbarui dan notifikasi WhatsApp telah diantrekan.');
      // Refetch terpisah: PATCH sudah sukses: kegagalan GET hanya membuat data
      // tampil usang, jangan dilaporkan sebagai kegagalan tindakan.
      try {
        const fresh = await apiFetch(`/pengajuan/${id}`);
        setData(fresh);
      } catch (e) {
        console.error('[Detail] Refetch gagal:', e);
      }
    } catch (e) {
      toast.error(e.message || 'Terjadi kesalahan sistem');
    } finally {
      setActionLoading(false);
    }
  }

  function handleCopyNik() {
    if (!data?.nik_input) return;
    navigator.clipboard
      .writeText(data.nik_input)
      .then(() => {
        setCopiedNik(true);
        setTimeout(() => setCopiedNik(false), 2000);
      })
      .catch(() => {
        // Clipboard bisa ditolak (izin prompt / konteks non-HTTPS); tangani agar
        // tidak memunculkan unhandled promise rejection.
      });
  }

  if (loading) {
    return (
      <div className="space-y-4">
        <div className="h-14 bg-slate-200/70 rounded-xl animate-pulse" />
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-7 h-[650px] bg-slate-200/70 rounded-xl animate-pulse" />
          <div className="lg:col-span-5 h-[650px] bg-slate-200/70 rounded-xl animate-pulse" />
        </div>
      </div>
    );
  }

  if (!data) {
    return (
      <div className="p-12 text-center bg-white rounded-xl border border-slate-200 shadow-soft max-w-lg mx-auto mt-12">
        <FileText size={40} className="mx-auto text-slate-300 mb-3" />
        <h3 className="text-base font-bold text-slate-900">
          {loadStatus === 404
            ? 'Pengajuan tidak ditemukan'
            : loadStatus === 403
              ? 'Akses ditolak'
              : loadError
                ? 'Data gagal dimuat'
                : 'Pengajuan tidak ditemukan'}
        </h3>
        <p className="text-xs text-slate-500 mt-1">
          {loadStatus === 404
            ? 'Nomor permohonan yang Anda tuju tidak terdaftar di sistem.'
            : loadStatus === 403
              ? 'Nomor permohonan ini berada di luar wilayah kerja Anda.'
              : loadError
                ? 'Terjadi kesalahan koneksi ke server. Coba muat ulang halaman ini.'
                : 'Nomor permohonan yang Anda tuju tidak terdaftar di sistem.'}
        </p>
        <Link
          to="/antrean"
          className="inline-flex items-center gap-1.5 px-4 py-2 mt-4 rounded-lg bg-accent text-white text-xs font-semibold hover:bg-primary-hover transition-soft"
        >
          <ArrowLeft size={14} />
          <span>Kembali ke Daftar Antrean</span>
        </Link>
      </div>
    );
  }

  const sc = STATUS_CONFIG[data.status] || {};
  // HPL adalah layanan PENDAFTARAN: DIAMBIL berarti warga sudah MELAPORKAN, bukan sudah
  // mengambil dokumen fisik. Label khusus ini hanya untuk layanan khusus Superadmin; tiket
  // layanan lain tetap memakai label bawaan STATUS_CONFIG.
  const isHpl = !!data.khusus_superadmin;
  const labelStatus = data.status === 'DIAMBIL' && isHpl ? 'Sudah Melaporkan' : (sc.label || data.status);
  const persyaratan = (() => {
    try {
      return JSON.parse(data.persyaratan_json || '[]');
    } catch {
      // Nilai malformed jangan melempar seluruh halaman ke ErrorBoundary.
      return [];
    }
  })();
  // Field isian tambahan layanan (mis. HPL): definisi dari sub_layanan + jawaban warga dari
  // pengajuan. Keduanya JSON — nilai rusak jangan melempar seluruh halaman ke ErrorBoundary.
  const fieldTambahan = (() => {
    try {
      const v = JSON.parse(data.field_tambahan_json || 'null');
      return Array.isArray(v) ? v : [];
    } catch {
      return [];
    }
  })();
  const dataTambahan = (() => {
    try {
      const v = JSON.parse(data.data_tambahan || 'null');
      return v && typeof v === 'object' && !Array.isArray(v) ? v : {};
    } catch {
      return {};
    }
  })();

  const activeDocName = persyaratan[activeDocIdx] || persyaratan[0];
  const uploadedDoc = data.dokumen?.find((d) => d.jenis_dokumen === activeDocName);
  const activeFileUrl = uploadedDoc ? getFileUrl(uploadedDoc.file_path) : '';
  const isPdf = uploadedDoc?.mime_type?.includes('pdf');

  const uploadedCount = persyaratan.filter((doc) =>
    data.dokumen?.some((d) => d.jenis_dokumen === doc)
  ).length;

  const steps = [
    { key: 'diajukan', label: '1. Diajukan', done: true },
    {
      key: 'verifikasi',
      label: '2. Verifikasi',
      done: ['VALID', 'DIPROSES', 'SELESAI', 'DIAMBIL'].includes(data.status),
      active: data.status === 'MENUNGGU_VERIFIKASI',
      error: data.status === 'INVALID',
    },
    {
      key: 'proses',
      label: '3. Pengerjaan',
      done: ['SELESAI', 'DIAMBIL'].includes(data.status),
      active: data.status === 'DIPROSES',
    },
    {
      key: 'selesai',
      label: '4. Selesai & Ambil',
      done: ['SELESAI', 'DIAMBIL'].includes(data.status),
    },
  ];

  // Blok rating dipakai di dua tahap (SELESAI dan DIAMBIL) supaya rating warga tidak hilang
  // begitu petugas menandai dokumen sudah diambil.
  const ratingCard = data.rating ? (
    <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200">
      <div className="flex items-center justify-between text-xs">
        <span className="font-bold text-emerald-900">Penilaian Kepuasan Warga</span>
        <span className="font-mono font-bold text-emerald-800">{data.rating} / 5</span>
      </div>
      <div className="text-amber-500 text-sm tracking-widest mt-0.5">
        {ratingStars(data.rating)}
      </div>
      {data.rating_komentar && (
        <p className="text-[11px] text-emerald-900 mt-1 italic">
          &ldquo;{data.rating_komentar}&rdquo;
        </p>
      )}
    </div>
  ) : null;

  return (
    <div className="space-y-4">
      {/* Header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-3 border-b border-slate-200">
        <div className="flex items-center gap-3">
          <Link
            to="/antrean"
            className="btn-secondary text-xs py-1.5 px-3"
          >
            <ArrowLeft size={14} />
            <span>Kembali</span>
          </Link>
          <div className="h-4 w-px bg-slate-200" />
          <div className="flex items-center gap-2">
            <span className="font-mono font-bold text-sm text-slate-900">
              {data.nomor_antrean}
            </span>
            <span className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded text-xs font-semibold border ${sc.badge || ''}`}>
              <span className={`w-1.5 h-1.5 rounded-full ${sc.dot || 'bg-slate-400'}`} />
              {labelStatus}
            </span>
            {data.khusus_superadmin ? (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded text-[11px] font-bold border border-accent/30 bg-accent/10 text-accent">
                <ShieldCheck size={11} />
                <span>Khusus Superadmin</span>
              </span>
            ) : null}
          </div>
        </div>

        {/* Kontak pemohon — pesan dikirim lewat NOMOR BOT Disdukcapil, bukan nomor pribadi
            petugas, dan tercatat di Timeline pengajuan. Hanya muncul bila nomor warga sudah
            terverifikasi; kalau belum, antrean notifikasi akan menahan pesannya. */}
        {/^62\d{8,14}$/.test(String(data.no_wa || '').replace(/\D/g, '')) ? (
          <button
            type="button"
            onClick={openPesan}
            className="btn-secondary text-xs py-1.5 px-3 text-emerald-700 hover:text-emerald-800 hover:bg-emerald-50 border-emerald-200 self-start sm:self-auto"
          >
            <MessageCircle size={14} />
            <span>Kirim Pesan ke Pemohon</span>
          </button>
        ) : (
          <span
            className="text-[11px] text-slate-500 italic self-start sm:self-auto"
            title="Nomor pemohon belum terverifikasi sistem, pesan belum dapat dikirim"
          >
            Nomor pemohon belum terverifikasi
          </span>
        )}
      </div>

      {/* Progress Timeline */}
      <div className="bg-white px-4 py-3 rounded-xl border border-slate-200 shadow-soft">
        <div className="grid grid-cols-2 md:grid-cols-4 gap-2">
          {steps.map((step) => {
            let bg = 'bg-slate-50 border-slate-200 text-slate-500';
            let icon = <span className="w-2 h-2 rounded-full bg-slate-300" />;

            if (step.error) {
              bg = 'bg-rose-50 border-rose-300 text-rose-800 font-bold';
              icon = <XCircle size={14} className="text-rose-600 shrink-0" />;
            } else if (step.done) {
              bg = 'bg-slate-100 border-slate-200 text-slate-700 font-semibold';
              icon = <CheckCircle size={14} className="text-slate-700 shrink-0" />;
            } else if (step.active) {
              bg = 'bg-slate-900 border-slate-900 text-white font-bold shadow-xs';
              icon = <Loader2 size={14} className="text-white animate-spin shrink-0" />;
            }

            return (
              <div
                key={step.key}
                className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-xs ${bg}`}
              >
                {icon}
                <span className="truncate">{step.label}</span>
              </div>
            );
          })}
        </div>
      </div>

      {/* Panel Pemeriksaan & Aksi */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Kolom Kiri: Document Viewer */}
        <div className="lg:col-span-7 flex flex-col bg-white rounded-xl border border-slate-200 shadow-soft overflow-hidden">
          {/* Tab Dokumen Persyaratan */}
          <div className="p-3 border-b border-slate-200 bg-slate-50">
            <div className="flex items-center justify-between gap-2 mb-2">
              <span className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                Dokumen Persyaratan ({uploadedCount}/{persyaratan.length})
              </span>
              {uploadedDoc && (
                <span className="text-[11px] font-mono text-slate-500">
                  {formatFileSize(uploadedDoc.file_size)}
                </span>
              )}
            </div>

            {/* Tab Buttons */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 scrollbar-none">
              {persyaratan.map((doc, idx) => {
                const isUploaded = data.dokumen?.some((d) => d.jenis_dokumen === doc);
                const isCurrent = activeDocIdx === idx;

                return (
                  <button
                    key={doc}
                    type="button"
                    onClick={() => {
                      setActiveDocIdx(idx);
                      setZoomLevel(1);
                      setRotation(0);
                    }}
                    className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold whitespace-nowrap transition-soft cursor-pointer border ${
                      isCurrent
                        ? 'bg-accent text-white border-accent shadow-xs'
                        : isUploaded
                        ? 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                        : 'bg-amber-50 text-amber-800 border-amber-200 hover:bg-amber-100'
                    }`}
                  >
                    {isUploaded ? (
                      <Check size={13} className={isCurrent ? 'text-emerald-400' : 'text-emerald-600'} />
                    ) : (
                      <Clock size={13} className="text-amber-600" />
                    )}
                    <span>{doc}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Main Inspection Canvas */}
          <div className="flex-1 min-h-[460px] bg-slate-100 relative flex items-center justify-center p-4 overflow-hidden">
            {uploadedDoc ? (
              isPdf ? (
                <div className="w-full h-full min-h-[440px] flex flex-col items-center justify-center bg-white rounded-lg border border-slate-200 p-6 text-center">
                  <FileText size={48} className="text-rose-500 mb-3" />
                  <h4 className="text-sm font-bold text-slate-900 mb-1">{activeDocName} (PDF)</h4>
                  <p className="text-xs text-slate-500 mb-4 max-w-sm">
                    Berkas dalam format PDF. Anda dapat melihat langsung di tab browser baru atau mengunduhnya.
                  </p>
                  <a
                    href={activeFileUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn-primary text-xs py-2 px-4"
                  >
                    <ExternalLink size={14} />
                    <span>Buka PDF di Tab Baru</span>
                  </a>
                </div>
              ) : (
                <div className="w-full h-full flex items-center justify-center overflow-auto p-2">
                  <img
                    src={activeFileUrl}
                    alt={activeDocName}
                    style={{
                      transform: `scale(${zoomLevel}) rotate(${rotation}deg)`,
                      transition: 'transform 150ms ease-out',
                    }}
                    className="max-h-[440px] object-contain rounded border border-slate-200 shadow-soft bg-white"
                  />
                </div>
              )
            ) : (
              <div className="text-center p-8">
                <Clock size={36} className="text-amber-500 mx-auto mb-2" />
                <h4 className="text-sm font-bold text-slate-800">Dokumen Belum Diunggah</h4>
                <p className="text-xs text-slate-500 mt-1 max-w-xs mx-auto leading-relaxed">
                  Pemohon belum mengirimkan berkas <span className="font-semibold">{activeDocName}</span>. Warga dapat melengkapi lewat WhatsApp bot.
                </p>
              </div>
            )}

            {/* Viewer Controls (Zoom / Rotate) for images */}
            {uploadedDoc && !isPdf && (
              <div className="absolute bottom-3 right-3 flex items-center gap-1 bg-white/95 backdrop-blur-xs p-1 rounded-lg border border-slate-200 shadow-soft">
                <button
                  type="button"
                  onClick={() => setZoomLevel((z) => Math.max(0.6, z - 0.2))}
                  className="p-1.5 rounded hover:bg-slate-100 text-slate-600 hover:text-slate-900 cursor-pointer"
                  title="Perkecil"
                >
                  <ZoomOut size={14} />
                </button>
                <span className="text-[11px] font-mono text-slate-600 font-semibold px-1">
                  {Math.round(zoomLevel * 100)}%
                </span>
                <button
                  type="button"
                  onClick={() => setZoomLevel((z) => Math.min(2.4, z + 0.2))}
                  className="p-1.5 rounded hover:bg-slate-100 text-slate-600 hover:text-slate-900 cursor-pointer"
                  title="Perbesar"
                >
                  <ZoomIn size={14} />
                </button>
                <div className="h-3 w-px bg-slate-200 mx-0.5" />
                <button
                  type="button"
                  onClick={() => setRotation((r) => (r + 90) % 360)}
                  className="p-1.5 rounded hover:bg-slate-100 text-slate-600 hover:text-slate-900 cursor-pointer"
                  title="Putar 90 Derajat"
                >
                  <RotateCw size={14} />
                </button>
                <button
                  type="button"
                  onClick={() => { setZoomLevel(1); setRotation(0); }}
                  className="p-1.5 rounded hover:bg-slate-100 text-slate-600 hover:text-slate-900 cursor-pointer"
                  title="Reset Tampilan"
                >
                  <RotateCcw size={14} />
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Kolom Kanan: Data Pemohon & Aksi Tindakan */}
        <div className="lg:col-span-5 space-y-4">
          {/* Card Identitas Pemohon */}
          <div className="bg-white rounded-xl border border-slate-200 shadow-soft p-4 sm:p-5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-3 pb-2 border-b border-slate-100">
              Data Pemohon & Layanan
            </h3>

            <div className="space-y-3 text-xs">
              {/* NIK */}
              <div className="flex items-center justify-between p-2.5 rounded-lg bg-slate-50 border border-slate-200">
                <div>
                  <span className="text-[10px] text-slate-500 font-semibold uppercase block">NIK (16 Digit)</span>
                  <span className="font-mono font-bold text-slate-900 text-sm tracking-wide">
                    {data.nik_input}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleCopyNik}
                  className="btn-secondary py-1 px-2.5 text-[11px]"
                  title="Salin NIK"
                >
                  {copiedNik ? <CheckCheck size={12} className="text-emerald-600" /> : <Copy size={12} />}
                  <span>{copiedNik ? 'Tersalin' : 'Salin'}</span>
                </button>
              </div>

              {/* Nama Pemohon */}
              <div className="flex items-center gap-2.5">
                <User size={15} className="text-slate-500 shrink-0" />
                <div className="min-w-0 flex-1">
                  <span className="text-[11px] text-slate-500">Nama Lengkap:</span>
                  <p className="font-bold text-slate-900 text-sm truncate">{data.nama_input || 'Warga'}</p>
                </div>
              </div>

              {/* No WhatsApp */}
              <div className="flex items-center gap-2.5">
                <Phone size={15} className="text-slate-500 shrink-0" />
                <div className="min-w-0 flex-1">
                  <span className="text-[11px] text-slate-500">Nomor WhatsApp:</span>
                  <p className="font-mono font-semibold text-slate-800">{data.no_wa}</p>
                </div>
              </div>

              {/* Layanan */}
              <div className="pt-2 border-t border-slate-100">
                <span className="text-[11px] text-slate-500">Jenis Layanan Adminduk:</span>
                <p className="font-bold text-slate-900 text-xs mt-0.5">{data.kategori_nama}</p>
                <p className="text-xs text-slate-600 mt-0.5">{data.sub_nama}</p>
                {data.catatan_hadir && (
                  <div className="mt-2 p-2 rounded bg-amber-50 border border-amber-200 text-amber-900 text-[11px] font-medium leading-relaxed">
                    Catatan: {data.catatan_hadir}
                  </div>
                )}
              </div>

              {/* Titik Pelayanan */}
              <div className="pt-2 border-t border-slate-100">
                <span className="text-[11px] text-slate-500">Titik Pelayanan:</span>
                {data.lokasi_nama ? (
                  <div className="mt-1">
                    <span className="inline-flex items-center gap-1 text-purple-700 font-bold text-xs bg-purple-50 px-2 py-0.5 rounded border border-purple-200">
                      <MapPin size={12} className="text-purple-600" />
                      <span>{data.lokasi_nama}</span>
                    </span>
                    <span className="text-[11px] text-slate-500 block mt-0.5">
                      Layanan Jemput Bola / Keliling (Wilayah {data.kecamatan_nama})
                    </span>
                  </div>
                ) : (
                  <div className="flex items-center gap-1.5 mt-0.5 text-slate-800 font-semibold text-xs">
                    <MapPin size={13} className="text-slate-500" />
                    <span>Kantor TPDK {data.kecamatan_nama}</span>
                  </div>
                )}
              </div>

              {/* Waktu Pengajuan */}
              <div className="pt-2 border-t border-slate-100 flex items-center justify-between text-[11px] text-slate-500 font-mono">
                <span>Waktu Pengajuan:</span>
                <span className="font-semibold text-slate-700">{formatDate(data.created_at)}</span>
              </div>
            </div>
          </div>

          {/* Card Data Tambahan Layanan (mis. HPL: NIK & nama orang tua, fasyankes) */}
          {fieldTambahan.length > 0 && (
            <div className="bg-white rounded-xl border border-slate-200 shadow-soft p-4 sm:p-5">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-3 pb-2 border-b border-slate-100">
                Data Tambahan Layanan
              </h3>
              <div className="space-y-2.5 text-xs">
                {fieldTambahan.map((f) => {
                  const nilai = dataTambahan[f.key];
                  return (
                    <div key={f.key} className="flex items-start justify-between gap-3">
                      <span className="text-[11px] text-slate-500 shrink-0">{f.label}:</span>
                      <span
                        className={
                          nilai
                            ? 'font-semibold text-slate-900 text-right break-words min-w-0'
                            : 'font-semibold text-red-600 text-right'
                        }
                      >
                        {nilai || 'Belum diisi'}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Card Tindakan Verifikasi */}
          <div className="bg-white rounded-xl border border-slate-200 shadow-soft p-4 sm:p-5">
            <div className="flex items-center gap-2 pb-3 mb-3 border-b border-slate-100">
              <ShieldCheck size={16} className="text-accent" />
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-800">
                Tindakan Pelayanan Petugas
              </h3>
            </div>

            {/* MENUNGGU_VERIFIKASI */}
            {data.status === 'MENUNGGU_VERIFIKASI' && (
              <div className="space-y-3">
                <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-amber-900 text-xs">
                  <div className="flex items-center gap-1.5 font-bold mb-1">
                    <Clock size={14} className="text-amber-600" />
                    <span>Perlu Diverifikasi Petugas</span>
                  </div>
                  <p className="text-[11px] leading-relaxed text-amber-800">
                    Periksa kelengkapan dan keabsahan berkas di panel kiri. Pilih verifikasi sah jika berkas valid, atau tolak dengan alasan resmi.
                  </p>
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <button
                    onClick={() =>
                      requestAction('verifikasi', { valid: true }, {
                        title: 'Verifikasi Berkas Sah?',
                        message: `Pengajuan ${data.nomor_antrean} akan disahkan. Pemohon akan menerima pesan WhatsApp bahwa berkas lolos verifikasi.`,
                        label: 'Ya, Sahkan Berkas',
                        variant: 'primary',
                      })
                    }
                    disabled={actionLoading}
                    className="btn-primary w-full text-xs"
                  >
                    <CheckCircle size={14} />
                    <span>Sahkan (Valid)</span>
                  </button>
                  <button
                    onClick={() => setShowReject(!showReject)}
                    disabled={actionLoading}
                    className="btn-destructive w-full text-xs"
                  >
                    <XCircle size={14} />
                    <span>Tolak Berkas</span>
                  </button>
                </div>

                {/* Reject Reason Form */}
                {showReject && (
                  <div className="mt-3 p-3.5 rounded-lg bg-rose-50 border border-rose-200 animate-toast-in">
                    <p className="text-xs font-bold text-rose-900 mb-1.5">
                      Pilih Alasan Penolakan Standar:
                    </p>
                    <div className="flex flex-wrap gap-1.5 mb-2.5">
                      {QUICK_REJECT_REASONS.map((reason) => (
                        <button
                          key={reason}
                          type="button"
                          onClick={() => setCatatan(reason)}
                          className="text-[10px] text-left px-2 py-1 rounded bg-white border border-rose-200 text-rose-900 hover:bg-rose-100 transition-soft cursor-pointer"
                        >
                          + {reason}
                        </button>
                      ))}
                    </div>
                    <textarea
                      value={catatan}
                      onChange={(e) => setCatatan(e.target.value)}
                      placeholder="Tuliskan alasan penolakan secara spesifik..."
                      rows={3}
                      className="w-full p-2.5 rounded-md border border-rose-300 bg-white text-slate-900 text-xs focus:outline-none focus:ring-2 focus:ring-rose-500 transition-soft mb-2.5"
                    />
                    <button
                      onClick={() =>
                        requestAction('verifikasi', { valid: false, catatan }, {
                          title: 'Tolak Berkas Pengajuan?',
                          message: `Pengajuan ${data.nomor_antrean} akan ditolak. Pemohon akan menerima notifikasi alasan dan diminta mengunggah ulang.`,
                          label: 'Ya, Tolak Berkas Ini',
                          variant: 'danger',
                        })
                      }
                      disabled={actionLoading || !catatan.trim()}
                      className="btn-destructive w-full text-xs"
                    >
                      Kirim Penolakan ke Pemohon via WhatsApp
                    </button>
                  </div>
                )}
              </div>
            )}

            {/* DIAJUKAN */}
            {data.status === 'DIAJUKAN' && (
              <div className="space-y-3">
                <div className="p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-900">
                  <p className="font-bold mb-1">Menunggu Berkas dari Warga</p>
                  <p className="text-[11px] leading-relaxed text-amber-800">
                    Warga belum menyelesaikan seluruh unggahan dokumen wajib. Warga dapat melanjutkan via WhatsApp bot (ketik <span className="font-mono font-bold">LANJUT {data.nomor_antrean}</span>).
                  </p>
                </div>
                <button
                  onClick={() =>
                    requestAction('batalkan', {}, {
                      title: 'Batalkan Pengajuan Telantar?',
                      message: `Pengajuan ${data.nomor_antrean} akan ditutup sebagai DIBATALKAN.`,
                      label: 'Ya, Tutup Pengajuan',
                      variant: 'danger',
                    })
                  }
                  disabled={actionLoading}
                  className="btn-destructive w-full text-xs"
                >
                  <XCircle size={14} />
                  <span>Tutup Pengajuan (Warga Tidak Melanjutkan)</span>
                </button>
              </div>
            )}

            {/* VALID */}
            {data.status === 'VALID' && (
              <div className="space-y-3">
                <div className="p-3 rounded-lg bg-emerald-50 text-emerald-900 border border-emerald-200 text-xs">
                  Berkas telah dinyatakan sah. Klik tombol di bawah saat loket mulai mencetak dokumen adminduk pemohon.
                </div>
                <button
                  onClick={() =>
                    requestAction('proses', {}, {
                      title: 'Mulai Pengerjaan Dokumen?',
                      message: `Pengajuan ${data.nomor_antrean} akan ditandai DIPROSES dan estimasi waktu selesai dikirim ke pemohon.`,
                      label: 'Mulai Pengerjaan',
                      variant: 'primary',
                    })
                  }
                  disabled={actionLoading}
                  className="btn-primary w-full text-xs"
                >
                  <Loader2 size={14} />
                  <span>Mulai Pengerjaan Dokumen (DIPROSES)</span>
                </button>
              </div>
            )}

            {/* DIPROSES */}
            {data.status === 'DIPROSES' && (
              <div className="space-y-3">
                <div className="p-3 rounded-lg bg-blue-50 text-blue-900 border border-blue-200 text-xs">
                  Dokumen sedang dikerjakan di loket TPDK. Jika fisik dokumen sudah selesai dan siap diambil warga, tandai selesai.
                </div>
                {data.estimasi_selesai && (
                  <div className="p-2.5 rounded-lg bg-slate-50 border border-slate-200 text-[11px] text-slate-700 font-mono">
                    Perkiraan selesai: <span className="font-bold text-slate-900">{formatDate(data.estimasi_selesai)}</span>
                  </div>
                )}
                <button
                  onClick={() =>
                    requestAction('selesai', {}, {
                      title: 'Tandai Pelayanan Selesai?',
                      message: `Pengajuan ${data.nomor_antrean} akan ditutup sebagai SELESAI. Notifikasi tempat pengambilan dan survei rating kepuasan akan dikirim ke pemohon.`,
                      label: 'Tandai Selesai',
                      variant: 'primary',
                    })
                  }
                  disabled={actionLoading}
                  className="btn-primary w-full text-xs"
                >
                  <CheckCircle size={14} />
                  <span>Tandai Selesai &amp; Beritahukan Pemohon via WhatsApp</span>
                </button>
              </div>
            )}

            {/* SELESAI — dokumen siap diambil */}
            {data.status === 'SELESAI' && (
              <div className="space-y-3">
                <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-700">
                  <div className="flex items-center gap-1.5 font-bold text-emerald-700 mb-1">
                    <CheckCircle size={14} />
                    <span>Pelayanan Tuntas</span>
                  </div>
                  <p className="text-[11px] text-slate-500 leading-relaxed">
                    {isHpl
                      ? 'Pendaftaran HPL sudah diproses. Tandai "Sudah Melaporkan" setelah warga menyelesaikan pelaporannya.'
                      : 'Dokumen siap diserahkan kepada pemohon di loket yang ditentukan. Tandai "Sudah Diambil" setelah berkas benar-benar diserahkan ke warga.'}
                  </p>
                </div>

                {ratingCard}

                <button
                  onClick={() =>
                    requestAction('diambil', {}, {
                      title: isHpl ? 'Tandai Sudah Melaporkan?' : 'Tandai Dokumen Sudah Diambil?',
                      message: isHpl
                        ? `Pendaftaran ${data.nomor_antrean} akan ditandai sudah melaporkan. Tidak ada notifikasi WhatsApp yang dikirim.`
                        : `Pengajuan ${data.nomor_antrean} akan ditandai DIAMBIL (dokumen sudah diserahkan ke warga). Tidak ada notifikasi WhatsApp yang dikirim.`,
                      label: isHpl ? 'Ya, Sudah Melaporkan' : 'Ya, Sudah Diambil',
                      variant: 'primary',
                    })
                  }
                  disabled={actionLoading}
                  className="btn-primary w-full text-xs"
                >
                  <CheckCircle size={14} />
                  <span>{isHpl ? 'Tandai Sudah Melaporkan' : 'Tandai Dokumen Sudah Diambil oleh Warga'}</span>
                </button>
              </div>
            )}

            {/* DIAMBIL — dokumen sudah diserahkan ke warga */}
            {data.status === 'DIAMBIL' && (
              <div className="space-y-3">
                <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
                  <div className="flex items-center gap-1.5 font-bold mb-1">
                    <CheckCircle size={14} />
                    <span>{isHpl ? 'Sudah Melaporkan' : 'Dokumen Sudah Diambil oleh Warga'}</span>
                  </div>
                  <p className="text-[11px] text-emerald-800 leading-relaxed">
                    {isHpl
                      ? 'Warga sudah melaporkan pendaftaran HPL-nya. Pengajuan selesai sepenuhnya, pengingat HPL tetap berjalan sampai tanggal perkiraan lahir.'
                      : 'Berkas telah diserahkan kepada pemohon. Pengajuan selesai sepenuhnya, tidak ada tindakan lanjutan.'}
                  </p>
                </div>

                {ratingCard}
              </div>
            )}

            {/* INVALID */}
            {data.status === 'INVALID' && (
              <div className="p-3 rounded-lg bg-rose-50 border border-rose-200 text-xs text-rose-900">
                <div className="flex items-center gap-1.5 font-bold mb-1">
                  <AlertTriangle size={14} className="text-rose-600" />
                  <span>Permohonan Ditolak</span>
                </div>
                <p className="text-[11px] text-rose-800 leading-relaxed">
                  Alasan: {data.catatan_petugas || 'Dokumen persyaratan belum sesuai.'}
                </p>
              </div>
            )}

            {/* CANCELED / EXPIRED: no pending action, show a closing note instead of an empty card */}
            {(data.status === 'CANCELED' || data.status === 'EXPIRED') && (
              <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600 leading-relaxed">
                {data.status === 'CANCELED'
                  ? 'Pengajuan telah dibatalkan. Tidak ada tindakan lanjutan yang diperlukan.'
                  : 'Pengajuan ditutup otomatis karena tidak dilanjutkan. Warga dapat membuat pengajuan baru melalui WhatsApp.'}
              </div>
            )}
          </div>

          {/* Riwayat Status Timeline */}
          <div className="bg-white rounded-xl border border-slate-200 shadow-soft p-4 sm:p-5">
            <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-3 pb-2 border-b border-slate-100">
              Riwayat Status Pengajuan
            </h3>
            <div className="space-y-3">
              {data.riwayat?.map((r, i) => {
                // Baris aksi (mis. PESAN_PETUGAS) tidak ada di STATUS_CONFIG — pakai peta aksi
                // supaya label & warnanya jelas, bukan kode mentah.
                const rsc = STATUS_CONFIG[r.status] || AKSI_TIMELINE[r.status] || {};
                return (
                  <div key={r.id} className="flex gap-2.5">
                    <div className="flex flex-col items-center">
                      <div className={`w-2 h-2 rounded-full mt-1.5 ${rsc.dot || 'bg-slate-400'}`} />
                      {i < data.riwayat.length - 1 && <div className="w-px flex-1 bg-slate-200 mt-1" />}
                    </div>
                    <div className="pb-1.5 min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1">
                        <span className="text-xs font-bold text-slate-800">
                          {rsc.label || r.status}
                        </span>
                        <span className="text-[10px] font-semibold px-1.5 py-0.2 rounded bg-slate-100 text-slate-600 uppercase">
                          {r.actor_type}
                        </span>
                      </div>
                      <p className="text-[10px] text-slate-500 font-mono mt-0.5">
                        {formatDate(r.created_at)}
                      </p>
                      {r.catatan && (
                        <p className="text-[11px] text-slate-600 mt-1 p-2 rounded bg-slate-50 border border-slate-200 leading-relaxed">
                          {r.catatan}
                        </p>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>
      </div>

      <ConfirmDialog
        open={!!confirm}
        title={confirm?.title}
        message={confirm?.message}
        confirmLabel={confirm?.label}
        variant={confirm?.variant}
        loading={actionLoading}
        onConfirm={executeAction}
        onCancel={() => setConfirm(null)}
      />
      {/* Modal Pesan ke Pemohon — dikirim lewat nomor bot Disdukcapil, bukan nomor petugas */}
      {showPesan && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div
            className="absolute inset-0 bg-slate-900/50 backdrop-blur-xs transition-opacity"
            onClick={pesanLoading ? undefined : () => setShowPesan(false)}
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="pesan-dialog-title"
            className="relative bg-white rounded-xl border border-slate-200 shadow-soft-lg w-full max-w-lg p-5 animate-toast-in max-h-[90dvh] overflow-y-auto"
          >
            <div className="flex items-start gap-3 pb-3 mb-3 border-b border-slate-100">
              <div className="w-9 h-9 rounded-lg bg-emerald-50 text-emerald-700 border border-emerald-200 flex items-center justify-center shrink-0">
                <MessageCircle size={18} />
              </div>
              <div className="min-w-0 flex-1">
                <h3 id="pesan-dialog-title" className="text-sm font-bold text-slate-900">
                  Kirim Pesan ke Pemohon
                </h3>
                <p className="text-[11px] text-slate-500 mt-0.5 leading-relaxed">
                  Pesan dikirim dari nomor resmi Disdukcapil (bot), bukan nomor pribadi Anda, dan
                  tercatat di Timeline pengajuan.
                </p>
              </div>
            </div>

            {/* Template siap pakai */}
            {templates.length > 0 && (
              <div className="mb-3">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block mb-1.5">
                  Template Pesan
                </span>
                <div className="flex flex-wrap gap-1.5">
                  {templates.map((t) => (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => pakaiTemplate(t)}
                      className="px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-700 hover:bg-accent hover:text-white hover:border-accent transition-soft cursor-pointer"
                    >
                      {t.label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="mb-3">
              <div className="flex items-center justify-between mb-1.5">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500">
                  Isi Pesan
                </span>
                <span className={`text-[10px] font-mono ${pesanTeks.length > 500 ? 'text-rose-600 font-bold' : 'text-slate-500'}`}>
                  {pesanTeks.length}/500
                </span>
              </div>
              <textarea
                value={pesanTeks}
                onChange={(e) => setPesanTeks(e.target.value)}
                rows={7}
                placeholder="Pilih template di atas lalu sesuaikan, atau tulis pesan sendiri..."
                className="w-full p-3 rounded-lg border border-slate-200 bg-white text-xs text-slate-900 leading-relaxed focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-900 transition-soft placeholder:text-slate-500 resize-y"
              />
              <p className="text-[10px] text-slate-500 mt-1.5 leading-relaxed">
                Balasan warga TIDAK masuk ke dashboard ini — bot melayani balasan tersebut sebagai
                pesan biasa. Sertakan perintah bot di dalam kalimat (mis. ketik ULANG {data?.nomor_antrean})
                agar warga langsung diarahkan ke langkah yang benar.
              </p>
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100">
              <button
                type="button"
                onClick={() => setShowPesan(false)}
                disabled={pesanLoading}
                className="btn-ghost text-xs"
              >
                Batal
              </button>
              <button
                type="button"
                onClick={kirimPesan}
                disabled={pesanLoading || pesanTeks.trim().length < 5 || pesanTeks.length > 500}
                className="btn-primary text-xs disabled:opacity-40"
              >
                {pesanLoading ? (
                  <>
                    <Loader2 size={13} className="animate-spin" />
                    <span>Mengirim...</span>
                  </>
                ) : (
                  <>
                    <MessageCircle size={13} />
                    <span>Kirim via Nomor Bot</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}
