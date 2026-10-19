import { useState, useEffect, useCallback, useRef } from 'react';
import { Link } from 'react-router-dom';
import { DashboardLayout } from '@/components/dashboard-layout';
import { useToast } from '@/components/toast';
import { apiFetch } from '@/lib/api';
import { useAutoSync } from '@/lib/use-auto-sync';
import { useAuth } from '@/lib/auth-context';
import { STATUS_CONFIG, formatRelativeTime, formatDate, parseLocalDate, KECAMATAN_MAP, ratingStars, todayWib } from '@/lib/utils';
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
  FileSpreadsheet,
  FileText,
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
  { key: 'DIAMBIL', label: 'Sudah Melaporkan' },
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

// Escape nilai dari DB sebelum disisipkan ke HTML ekspor (mencegah stored XSS lewat
// field seperti nama_input / catatan).
function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

// HPL adalah layanan PENDAFTARAN, bukan serah-terima dokumen fisik. Status DIAMBIL di halaman
// ini karenanya dibaca sebagai "sudah melaporkan" (permintaan tim IT 19-10-26). Berlaku HANYA
// untuk halaman/ekspor HPL — tiket layanan lain tetap memakai label bawaan STATUS_CONFIG.
function labelStatusHpl(status) {
  if (status === 'DIAMBIL') return 'Sudah Melaporkan';
  return STATUS_CONFIG[status]?.label || status || '';
}

// Pembaca data_tambahan yang aman: baris lama (sebelum field HPL ada) tidak punya JSON.
function tambahanOf(row) {
  try {
    return JSON.parse(row.data_tambahan || '{}') || {};
  } catch {
    return {};
  }
}

function wilayahOf(row) {
  if (row.lokasi_nama) return `${row.lokasi_nama} (Jemput Bola)`;
  return KECAMATAN_MAP[row.kecamatan_id]?.nama || row.kecamatan_nama || '';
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
  const [exporting, setExporting] = useState(false);
  const [exportingPdf, setExportingPdf] = useState(false);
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

  // Unduh tabel HPL sebagai Excel (.xls). Mengikuti pola halaman Arsip: yang diekspor adalah
  // SELURUH baris yang cocok dengan filter aktif (status + pencarian), bukan hanya halaman yang
  // sedang tampil. HPL adalah layanan pendaftaran, jadi kolom data pendaftar (orang tua +
  // fasyankes) ikut disertakan — itu inti nilai daftar ini bagi tim IT.
  async function fetchAllHpl() {
    const pageSize = 1000;
    let allRows = [];
    let pageNum = 1;
    let total = Infinity;
    const filters = new URLSearchParams();
    if (status !== 'all') filters.set('status', status);
    if (search) filters.set('search', search);
    while (allRows.length < total) {
      const params = new URLSearchParams(filters);
      params.set('page', String(pageNum));
      params.set('limit', String(pageSize));
      const res = await apiFetch(`/pengajuan/hpl?${params}`);
      const batch = res.data || [];
      total = typeof res.total === 'number' ? res.total : allRows.length + batch.length;
      allRows = allRows.concat(batch);
      if (batch.length === 0) break;
      pageNum += 1;
    }
    return allRows;
  }

  async function handleExport() {
    if (!isSuperadmin) return;
    setExporting(true);
    try {
      const rows = await fetchAllHpl();
      if (!rows.length) {
        toast.error('Tidak ada data HPL untuk diunduh.');
        return;
      }

      const headers = [
        'No', 'Nomor Antrean', 'Nama Pemohon', 'NIK Pemohon', 'Kategori', 'Layanan',
        'Wilayah / Lokasi', 'Tanggal HPL', 'Status',
        'NIK Ibu', 'Nama Ibu', 'NIK Ayah', 'Nama Ayah',
        'Fasilitas Kesehatan', 'Alamat Fasyankes', 'Waktu Masuk', 'Penilaian',
      ];

      const baris = rows.map((row, i) => {
        let tambahan = {};
        try { tambahan = JSON.parse(row.data_tambahan || '{}') || {}; } catch { tambahan = {}; }
        const wilayah = row.lokasi_nama
          ? `${row.lokasi_nama} (Jemput Bola)`
          : (KECAMATAN_MAP[row.kecamatan_id]?.nama || row.kecamatan_nama || '');
        const sel = [
          i + 1,
          row.nomor_antrean || '',
          row.nama_input || '',
          row.nik_input || '',
          row.kategori_nama || '',
          row.sub_nama || '',
          wilayah,
          row.tanggal_hpl ? formatDate(row.tanggal_hpl) : '',
          labelStatusHpl(row.status),
          tambahan.nik_ibu || '',
          tambahan.nama_ibu || '',
          tambahan.nik_ayah || '',
          tambahan.nama_ayah || '',
          tambahan.nama_fasyankes || '',
          tambahan.alamat_fasyankes || '',
          formatDate(row.created_at),
          row.rating ? `${row.rating}/5` : '',
        ];
        return `<tr>${sel.map((v) => `<td>${escapeHtml(v)}</td>`).join('')}</tr>`;
      }).join('');

      const cakupan = [
        status === 'all' ? 'Semua status' : labelStatusHpl(status),
        search ? `pencarian "${search}"` : null,
      ].filter(Boolean).join(' · ');

      const xlsHtml = `
        <!DOCTYPE html>
        <html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel">
        <head>
          <meta charset="utf-8">
          <style>
            @page { mso-page-orientation: landscape; margin: 10mm 8mm 12mm 8mm; }
            table { border-collapse: collapse; font-family: Arial; font-size: 10px; }
            td, th { border: 1px solid #b8c8bf; padding: 4px 5px; vertical-align: top; }
          </style>
          <!--[if gte mso 9]><xml>
            <x:ExcelWorkbook xmlns:x="urn:schemas-microsoft-com:office:excel">
              <x:ExcelWorksheets><x:ExcelWorksheet>
                <x:Name>Pendaftar HPL</x:Name>
                <x:WorksheetOptions>
                  <x:Print>
                    <x:ValidPrinterInfo/>
                    <x:PaperSizeIndex>9</x:PaperSizeIndex>
                    <x:Scale>60</x:Scale>
                  </x:Print>
                </x:WorksheetOptions>
              </x:ExcelWorksheet></x:ExcelWorksheets>
            </x:ExcelWorkbook>
          </xml><![endif]-->
        </head>
        <body>
          <table>
            <tbody>
              <tr><td colspan="17" style="border: none; text-align: center; font-weight: bold; font-size: 12px;">PEMERINTAH KOTA TEGAL</td></tr>
              <tr><td colspan="17" style="border: none; text-align: center; font-weight: bold; font-size: 16px;">DINAS KEPENDUDUKAN DAN PENCATATAN SIPIL</td></tr>
              <tr><td colspan="17" style="border: none; text-align: center; font-size: 9px;">Jl. Lele No. 14, Tegalsari, Kota Tegal, Jawa Tengah 52111 | Telp: (0283) 351411</td></tr>
              <tr><td colspan="17" style="border: none; border-bottom: 2px solid #173229; text-align: center; font-weight: bold; font-size: 11px;">DATA PENDAFTAR HARI PERKIRAAN LAHIR (HPL)<br><span style="font-weight: normal; font-size: 9px;">${escapeHtml(cakupan)} (${rows.length} pendaftar)</span></td></tr>
              <tr><td colspan="17" style="border: none; text-align: center; font-size: 9px;">Diunduh: ${new Date().toLocaleString('id-ID', { dateStyle: 'long', timeStyle: 'short', timeZone: 'Asia/Jakarta' })} WIB</td></tr>
              <tr><td colspan="17" style="border: none; height: 8px;"></td></tr>
            </tbody>
            <thead><tr>
              ${headers.map((h) => `<th style="border: 1px solid #8aa39a; background: #173229; color: #ffffff; font-weight: bold; padding: 4px 5px; text-align: left;">${escapeHtml(h)}</th>`).join('')}
            </tr></thead>
            <tbody>
              ${baris}
              <tr>
                <td colspan="16" style="border: none; border-top: 2px solid #173229; text-align: right; font-weight: bold;">Jumlah pendaftar</td>
                <td style="border: none; border-top: 2px solid #173229; text-align: center; font-weight: bold;">${rows.length}</td>
              </tr>
            </tbody>
          </table>
        </body>
        </html>`;

      // BOM (\uFEFF) + charset utf-8: teks khusus tidak rusak saat dibuka Excel.
      const blob = new Blob(['\uFEFF' + xlsHtml], { type: 'application/vnd.ms-excel;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `data-pendaftar-hpl-${todayWib()}.xls`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      toast.success(`Data HPL berhasil diunduh (${rows.length} pendaftar).`);
    } catch (err) {
      console.error('[HPL] Export error:', err);
      toast.error('Gagal mengunduh data HPL: ' + err.message);
    } finally {
      setExporting(false);
    }
  }

  // Unduh PDF A4 landscape. Library dimuat dinamis supaya bundle halaman tetap ringan —
  // jspdf + autotable cuma diunduh saat tombol ini benar-benar diklik.
  async function handleExportPdf() {
    if (!isSuperadmin) return;
    setExportingPdf(true);
    try {
      const rows = await fetchAllHpl();
      if (!rows.length) {
        toast.error('Tidak ada data HPL untuk diunduh.');
        return;
      }

      const [{ jsPDF }, { default: autoTable }] = await Promise.all([
        import('jspdf'),
        import('jspdf-autotable'),
      ]);

      // Lebar kolom dihitung supaya judul kolom TIDAK terlipat dua baris di A4 landscape
      // (total 269mm dari 281mm area cetak). Label memakai istilah adminduk yang lazim
      // dipakai petugas: "Fasyankes" = fasilitas kesehatan.
      // Lebar kolom dihitung dari teks TERPANJANG yang mungkin muncul, bukan dari rata-rata.
      // Kolom Status butuh 26mm: label terpanjangnya "Sudah Melaporkan" (16 karakter)
      // dan "Menunggu Verifikasi" — pada 17mm keduanya terlipat dua baris.
      // NIK = 16 digit; pada font 5.5pt butuh >= 20mm + padding supaya TIDAK terlipat dua baris
      // (kalau terlipat, NIK terbaca salah saat disalin dari PDF). Total 267mm dari 281mm area
      // cetak A4 landscape, dan tepi kanan tabel dipakai sebagai acuan kop + blok tanda tangan.
      const KOLOM = [
        { header: 'No', width: 7, nilai: (r, i) => String(i + 1) },
        { header: 'No. Antrean', width: 15, nilai: (r) => r.nomor_antrean || '' },
        { header: 'Nama Pemohon', width: 19, nilai: (r) => r.nama_input || '' },
        { header: 'NIK Pemohon', width: 21, nilai: (r) => r.nik_input || '', nik: true },
        { header: 'Kategori', width: 15, nilai: (r) => r.kategori_nama || '' },
        { header: 'Layanan', width: 17, nilai: (r) => r.sub_nama || '' },
        { header: 'Wilayah', width: 14, nilai: (r) => wilayahOf(r) },
        { header: 'Tgl. HPL', width: 13, nilai: (r) => (r.tanggal_hpl ? formatDate(r.tanggal_hpl) : '-') },
        { header: 'Status', width: 26, nilai: (r) => labelStatusHpl(r.status) },
        { header: 'NIK Ibu', width: 21, nilai: (r) => tambahanOf(r).nik_ibu || '', nik: true },
        { header: 'Nama Ibu', width: 12, nilai: (r) => tambahanOf(r).nama_ibu || '' },
        { header: 'NIK Ayah', width: 21, nilai: (r) => tambahanOf(r).nik_ayah || '', nik: true },
        { header: 'Nama Ayah', width: 12, nilai: (r) => tambahanOf(r).nama_ayah || '' },
        { header: 'Fasyankes', width: 15, nilai: (r) => tambahanOf(r).nama_fasyankes || '' },
        { header: 'Alamat Fasyankes', width: 18, nilai: (r) => tambahanOf(r).alamat_fasyankes || '' },
        { header: 'Waktu Masuk', width: 21, nilai: (r) => formatDate(r.created_at), kecil: true },
        { header: 'Nilai', width: 8, nilai: (r) => (r.rating ? `${r.rating}/5` : '-') },
      ];
      // Tepi kanan tunggal: kop, tabel, dan blok tanda tangan semuanya berhenti di sini.
      const MARGIN = 8;
      const LEBAR_TABEL = KOLOM.reduce((acc, k) => acc + k.width, 0);
      const TEPI_KANAN = MARGIN + LEBAR_TABEL;

      const doc = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
      const LEBAR = doc.internal.pageSize.getWidth();
      const cakupan = [
        status === 'all' ? 'Semua status' : labelStatusHpl(status),
        search ? `pencarian "${search}"` : null,
      ].filter(Boolean).join(' · ');

      // Kop instansi digambar ulang di setiap halaman lewat didDrawPage.
      const gambarKop = () => {
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(10);
        doc.text('PEMERINTAH KOTA TEGAL', LEBAR / 2, 10, { align: 'center' });
        doc.setFontSize(13);
        doc.text('DINAS KEPENDUDUKAN DAN PENCATATAN SIPIL', LEBAR / 2, 15.5, { align: 'center' });
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(7);
        doc.text('Jl. Lele No. 14, Tegalsari, Kota Tegal, Jawa Tengah 52111 | Telp: (0283) 351411', LEBAR / 2, 19.5, { align: 'center' });
        doc.setDrawColor(23, 50, 41);
        doc.setLineWidth(0.7);
        doc.line(MARGIN, 22, TEPI_KANAN, 22);
        doc.setFont('helvetica', 'bold');
        doc.setFontSize(9.5);
        doc.text('DATA PENDAFTAR HARI PERKIRAAN LAHIR (HPL)', LEBAR / 2, 27, { align: 'center' });
        doc.setFont('helvetica', 'normal');
        doc.setFontSize(6.8);
        doc.text(`${cakupan} (${rows.length} pendaftar)`, LEBAR / 2, 30.5, { align: 'center' });
        doc.text(
          `Diunduh: ${new Date().toLocaleString('id-ID', { dateStyle: 'long', timeStyle: 'short', timeZone: 'Asia/Jakarta' })} WIB`,
          LEBAR / 2, 33.5, { align: 'center' }
        );
      };

      autoTable(doc, {
        startY: 37,
        margin: { left: MARGIN, right: MARGIN, top: 37, bottom: 42 },
        head: [KOLOM.map((k) => k.header)],
        body: rows.map((r, i) => KOLOM.map((k) => String(k.nilai(r, i) ?? ''))),
        tableWidth: LEBAR_TABEL,
        styles: { font: 'helvetica', fontSize: 5.6, cellPadding: 1, overflow: 'linebreak', lineColor: [180, 196, 190], lineWidth: 0.1, textColor: [30, 41, 59], valign: 'middle' },
        headStyles: { fillColor: [23, 50, 41], textColor: 255, fontSize: 5.2, fontStyle: 'bold', halign: 'left', cellPadding: 1.1 },
        alternateRowStyles: { fillColor: [246, 249, 247] },
        // NIK dipaksa lebih kecil: 16 digit harus utuh dalam satu baris, jangan pernah terlipat.
        columnStyles: Object.fromEntries(
          KOLOM.map((k, idx) => [idx, { cellWidth: k.width, ...(k.nik || k.kecil ? { fontSize: 5.1 } : {}) }])
        ),
        didParseCell: (data) => {
          // Kolom angka pendek rata tengah biar rapi.
          if (data.section === 'body' && [0, 7, 15, 16].includes(data.column.index)) data.cell.styles.halign = 'center';
        },
        didDrawPage: gambarKop,
      });

      // Blok tanda tangan selalu menempel di bawah baris terakhir. Margin bawah 42mm di atas
      // sudah menjamin ruangnya, jadi TIDAK perlu addPage — tanpa itu dokumen bisa berakhir
      // dengan halaman berisi tanda tangan saja (terlihat seperti halaman nyasar).
      const tinggiHalaman = doc.internal.pageSize.getHeight();
      let y = (doc.lastAutoTable?.finalY ?? 40) + 10;
      doc.setFontSize(7);
      doc.setFont('helvetica', 'normal');
      const kota = new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Jakarta' });
      doc.text(`Kota Tegal, ${kota}`, TEPI_KANAN, y, { align: 'right' });
      doc.text('Mengetahui,', TEPI_KANAN, y + 4, { align: 'right' });
      doc.text('Kepala Dinas', TEPI_KANAN, y + 20, { align: 'right' });
      doc.text('NIP. ................................................', TEPI_KANAN, y + 25, { align: 'right' });

      // Nomor halaman.
      const totalHalaman = doc.getNumberOfPages();
      for (let i = 1; i <= totalHalaman; i += 1) {
        doc.setPage(i);
        doc.setFontSize(6.5);
        doc.setFont('helvetica', 'normal');
        doc.setTextColor(100);
        doc.text(`Halaman ${i} dari ${totalHalaman}`, MARGIN, tinggiHalaman - 6);
        doc.text(`${rows.length} pendaftar HPL`, TEPI_KANAN, tinggiHalaman - 6, { align: 'right' });
        doc.setTextColor(0);
      }

      doc.save(`data-pendaftar-hpl-${todayWib()}.pdf`);
      toast.success(`Data HPL berhasil diunduh sebagai PDF (${rows.length} pendaftar).`);
    } catch (err) {
      console.error('[HPL] Export PDF error:', err);
      toast.error('Gagal mengunduh PDF: ' + err.message);
    } finally {
      setExportingPdf(false);
    }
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
            onClick={handleExport}
            disabled={exporting || exportingPdf}
            className="btn-secondary py-1.5 px-3 text-xs"
            title="Unduh seluruh data HPL sesuai filter aktif (Excel)"
          >
            {exporting ? <Loader2 size={13} className="animate-spin text-slate-900" /> : <FileSpreadsheet size={13} className="text-slate-500" />}
            <span>{exporting ? 'Menyiapkan...' : 'Excel'}</span>
          </button>

          <button
            type="button"
            onClick={handleExportPdf}
            disabled={exporting || exportingPdf}
            className="btn-secondary py-1.5 px-3 text-xs"
            title="Unduh seluruh data HPL sesuai filter aktif (PDF A4 landscape)"
          >
            {exportingPdf ? <Loader2 size={13} className="animate-spin text-slate-900" /> : <FileText size={13} className="text-slate-500" />}
            <span>{exportingPdf ? 'Menyiapkan...' : 'PDF'}</span>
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
