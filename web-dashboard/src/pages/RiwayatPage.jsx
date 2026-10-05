import { useState, useEffect, useCallback, useRef } from 'react';
import { Link } from 'react-router-dom';
import { DashboardLayout } from '@/components/dashboard-layout';
import { useToast } from '@/components/toast';
import { apiFetch } from '@/lib/api';
import { useAutoSync } from '@/lib/use-auto-sync';
import { useAuth } from '@/lib/auth-context';
import { STATUS_CONFIG, formatDate, todayWib, ratingStars } from '@/lib/utils';
import {
  Search,
  ChevronLeft,
  ChevronRight,
  FileSpreadsheet,
  Printer,
  Loader2,
  ArrowRight,
  RotateCcw,
  Inbox,
} from 'lucide-react';

// Escape nilai dari DB sebelum disisipkan ke HTML cetak (document.write) untuk
// mencegah stored XSS lewat field seperti nama_input / catatan.
function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export default function RiwayatPage() {
  return (
    <DashboardLayout>
      <RiwayatContent />
    </DashboardLayout>
  );
}

function RiwayatContent() {
  const toast = useToast();
  const [data, setData] = useState([]);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [limit] = useState(15);
  const [search, setSearch] = useState('');
  const [searchInput, setSearchInput] = useState('');
  const [status, setStatus] = useState('all');
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);

  const { user } = useAuth();
  const isSuperadmin = user?.role === 'superadmin';
  const [printing, setPrinting] = useState(false);
  // Bumped by every handler that starts a load so that re-submitting an unchanged
  // query (same page/status/search) still triggers fetchData instead of a stuck spinner.
  const [reloadKey, setReloadKey] = useState(0);
  // Nomor urut request: respons dari fetch lama (polling 30 dtk vs filter) yang sampai
  // belakangan dibuang, jangan menimpa data terbaru — pola sama dengan AntreanPage.
  const fetchSeq = useRef(0);

  const totalPages = Math.max(1, Math.ceil(total / limit));

  const fetchData = useCallback(async () => {
    const seq = ++fetchSeq.current;
    try {
      const params = new URLSearchParams({ page: String(page), limit: String(limit) });
      if (search) params.set('search', search);
      if (status !== 'all') params.set('status', status);

      const res = await apiFetch(`/pengajuan?${params}`);
      if (seq !== fetchSeq.current) return; // respons basi — buang
      setData(res.data || []);
      setTotal(res.total || 0);
    } catch (e) {
      if (seq !== fetchSeq.current) return;
      console.error('[Riwayat] Error:', e);
      toast.error(`Gagal memuat arsip: ${e.message}`);
    } finally {
      if (seq === fetchSeq.current) setLoading(false);
    }
  }, [page, limit, search, status, reloadKey]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  useAutoSync(fetchData, 30_000, exporting || printing);

  // Backend caps `limit` at 1000, so page through every row using `total`.
  async function fetchAllPengajuan() {
    const pageSize = 1000;
    let allRows = [];
    let pageNum = 1;
    let total = Infinity;
    // Honor the active archive filters so export/print match what the operator sees.
    const filters = new URLSearchParams();
    if (search) filters.set('search', search);
    if (status !== 'all') filters.set('status', status);
    while (allRows.length < total) {
      const params = new URLSearchParams(filters);
      params.set('page', String(pageNum));
      params.set('limit', String(pageSize));
      const res = await apiFetch(`/pengajuan?${params}`);
      const batch = res.data || [];
      total = typeof res.total === 'number' ? res.total : allRows.length + batch.length;
      allRows = allRows.concat(batch);
      if (batch.length === 0) break;
      pageNum += 1;
    }
    return allRows;
  }

  function handleSearch(e) {
    e.preventDefault();
    setLoading(true);
    setPage(1);
    setSearch(searchInput.trim());
    setReloadKey((k) => k + 1);
  }

  function handleReset() {
    setLoading(true);
    setSearchInput('');
    setSearch('');
    setStatus('all');
    setPage(1);
    setReloadKey((k) => k + 1);
  }

  function handleStatusChange(value) {
    setLoading(true);
    setStatus(value);
    setPage(1);
    setReloadKey((k) => k + 1);
  }

  function goToPage(next) {
    setLoading(true);
    setPage(next);
    setReloadKey((k) => k + 1);
  }

  async function exportFullExcel() {
    if (!isSuperadmin) {
      toast.error('Akses ditolak. Ekspor laporan hanya dapat dilakukan oleh Administrator Utama.');
      return;
    }
    setExporting(true);
    try {
      const allRows = await fetchAllPengajuan();
      if (!allRows.length) {
        toast.error('Tidak ada data arsip untuk diekspor.');
        return;
      }

      const totalSelesai = allRows.filter((r) => r.status === 'SELESAI').length;
      const totalInvalid = allRows.filter((r) => r.status === 'INVALID').length;
      const ratedRows = allRows.filter((r) => r.rating);
      const avgRating = ratedRows.length
        ? (ratedRows.reduce((acc, r) => acc + Number(r.rating), 0) / ratedRows.length).toFixed(1)
        : 'Belum ada';

      const NAMA_BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
      const tanggalSortir = allRows.map((r) => String(r.created_at || '').slice(0, 10)).filter(Boolean).sort();
      const tanggalPanjang = (iso) => {
        const [y, m, d] = String(iso).split('-');
        return `${Number(d)} ${NAMA_BULAN[Number(m) - 1]} ${y}`;
      };
      const cakupanData = tanggalSortir.length
        ? `${tanggalPanjang(tanggalSortir[0])} s.d. ${tanggalPanjang(tanggalSortir[tanggalSortir.length - 1])}`
        : '-';

      const headers = [
        'No. Antrean', 'Tanggal Antrean', 'NIK', 'Nama Pemohon', 'No. WhatsApp',
        'Wilayah Kerja', 'Titik Pelayanan', 'Kategori Adminduk', 'Sub-Layanan',
        'Status Akhir', 'Catatan Pelayanan Petugas', 'Penilaian (1-5)', 'Ulasan Warga',
        'Waktu Pendaftaran (WIB)',
      ];
      const lebarKolom = [30, 65, 65, 85, 95, 75, 65, 90, 80, 120, 65, 140, 45, 120, 90];
      const LEBAR_TOTAL = lebarKolom.reduce((a, b) => a + b, 0);

      const barisData = allRows
        .map((p, idx) => {
          const titikLayanan = p.lokasi_nama
            ? `${p.lokasi_nama} (Jemput Bola)`
            : (p.kecamatan_id === 1 ? 'Gedung MPP Alaya Sewagati' : `Kantor TPDK ${p.kecamatan_nama || ''}`);
          const statusLabel = STATUS_CONFIG[p.status]?.label || p.status;
          const ratingText = p.rating ? `${p.rating} / 5` : 'Belum dinilai';
          const isiTd = (v) => `<td>${escapeHtml(v)}</td>`;
          // NIK & No WA dipaksa format teks (mso-number-format @) agar Excel tidak
          // memotongnya menjadi notasi ilmiah dan menghilangkan angka.
          const teksTd = (v) => `<td style="mso-number-format:'\\@';">${escapeHtml(v)}</td>`;
          return `
          <tr>
            <td style="text-align: center;">${idx + 1}</td>
            <td style="font-family: Courier New; font-weight: bold;">${escapeHtml(p.nomor_antrean)}</td>
            ${isiTd(p.tanggal_antrean || '')}
            ${teksTd(p.nik_input)}
            ${isiTd(p.nama_input || 'Warga')}
            ${teksTd(p.no_wa || '')}
            ${isiTd(p.kecamatan_nama || '')}
            ${isiTd(titikLayanan)}
            ${isiTd(p.kategori_nama || '')}
            ${isiTd(p.sub_nama || '')}
            ${isiTd(statusLabel)}
            ${isiTd(p.catatan_petugas || '-')}
            <td style="text-align: center;">${escapeHtml(ratingText)}</td>
            ${isiTd(p.rating_komentar || '-')}
            ${isiTd(formatDate(p.created_at))}
          </tr>`;
        })
        .join('');

      const xlsHtml = `
        <!DOCTYPE html>
        <html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel">
        <head>
          <meta charset="utf-8">
          <style>
            @page { mso-page-orientation: portrait; margin: 12mm 10mm 14mm 10mm; }
            table { border-collapse: collapse; font-family: Arial; font-size: 10px; }
            td { border: 1px solid #b8c8bf; padding: 4px 5px; vertical-align: top; }
          </style>
          <!--[if gte mso 9]><xml>
            <x:ExcelWorkbook xmlns:x="urn:schemas-microsoft-com:office:excel">
              <x:ExcelWorksheets><x:ExcelWorksheet>
                <x:Name>Laporan Resmi</x:Name>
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
          <table width="${LEBAR_TOTAL}">
            <colgroup>${lebarKolom.map((w) => `<col width="${w}">`).join('')}</colgroup>
            <tbody>
              <tr><td colspan="15" style="border: none; text-align: center; font-weight: bold; font-size: 12px;">PEMERINTAH KOTA TEGAL</td></tr>
              <tr><td colspan="15" style="border: none; text-align: center; font-weight: bold; font-size: 16px;">DINAS KEPENDUDUKAN DAN PENCATATAN SIPIL</td></tr>
              <tr><td colspan="15" style="border: none; text-align: center; font-size: 9px;">Jl. Lele No. 14, Tegalsari, Kota Tegal, Jawa Tengah 52111 | Telp: (0283) 351411</td></tr>
              <tr><td colspan="15" style="border: none; border-bottom: 2px solid #173229; text-align: center; font-weight: bold; font-size: 11px;">LAPORAN REKAPITULASI PELAYANAN ADMINDUK<br><span style="font-weight: normal; font-size: 9px;">Masa data: ${cakupanData} (${allRows.length} pengajuan)</span></td></tr>
              <tr><td colspan="15" style="border: none; text-align: center; font-size: 9px;">Dicetak: ${new Date().toLocaleString('id-ID', { dateStyle: 'long', timeStyle: 'short', timeZone: 'Asia/Jakarta' })} WIB — Operator: Administrator Utama</td></tr>
              <tr><td colspan="15" style="border: none; text-align: center; font-size: 9px;">Ringkasan: Tuntas ${totalSelesai} | Ditolak ${totalInvalid} | Penilaian rata-rata ${avgRating} / 5 (${ratedRows.length} penilaian)</td></tr>
              <tr><td colspan="15" style="border: none; height: 8px;"></td></tr>
            </tbody>
            <thead><tr>
              <th style="border: 1px solid #8aa39a; background: #173229; color: #ffffff; font-weight: bold; padding: 4px 5px; text-align: center;">No</th>
              ${headers.map((h) => `<th style="border: 1px solid #8aa39a; background: #173229; color: #ffffff; font-weight: bold; padding: 4px 5px; text-align: left;">${escapeHtml(h)}</th>`).join('')}
            </tr></thead>
            <tbody>
              ${barisData}
              <tr>
                <td colspan="14" style="border: none; border-top: 2px solid #173229; text-align: right; font-weight: bold;">Jumlah pengajuan</td>
                <td style="border: none; border-top: 2px solid #173229; text-align: center; font-weight: bold;">${allRows.length}</td>
              </tr>
              <tr><td colspan="15" style="border: none; height: 10px;"></td></tr>
              <tr><td colspan="11" style="border: none;"></td><td colspan="4" style="border: none; text-align: right; font-size: 10px;">Kota Tegal, ${new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Jakarta' })}</td></tr>
              <tr><td colspan="11" style="border: none;"></td><td colspan="4" style="border: none; text-align: right; font-size: 10px;">Mengetahui,<br><br><br><strong>Administrator Utama Disdukcapil</strong><br>NIP. ................................................</td></tr>
            </tbody>
          </table>
        </body>
        </html>`;

      // BOM (\uFEFF) + charset utf-8: teks bintang/karakter khusus tidak rusak di Excel.
      const blob = new Blob(['\uFEFF' + xlsHtml], { type: 'application/vnd.ms-excel;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `laporan-resmi-pelayanan-adminduk-kota-tegal-${todayWib()}.xls`;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      URL.revokeObjectURL(url);
      toast.success('Data laporan resmi berhasil diekspor (XLS, A4 tegak).');
    } catch (err) {
      toast.error('Gagal mengekspor data: ' + err.message);
    } finally {
      setExporting(false);
    }
  }

  async function printExecutiveReport() {
    if (!isSuperadmin) {
      toast.error('Akses ditolak. Pencetakan rekapitulasi hanya dapat dilakukan oleh Administrator Utama.');
      return;
    }
    setPrinting(true);
    try {
      const allRows = await fetchAllPengajuan();
      if (!allRows.length) {
        toast.error('Tidak ada data arsip untuk dicetak.');
        return;
      }

      const totalSelesai = allRows.filter((r) => r.status === 'SELESAI').length;
      const totalInvalid = allRows.filter((r) => r.status === 'INVALID').length;
      const ratedRows = allRows.filter((r) => r.rating);
      const avgRating = ratedRows.length
        ? (ratedRows.reduce((acc, r) => acc + Number(r.rating), 0) / ratedRows.length).toFixed(1)
        : '-';

      // Periode data yang tercakup laporan (dari tiket pertama hingga terakhir dalam arsip).
      const NAMA_BULAN = ['Januari', 'Februari', 'Maret', 'April', 'Mei', 'Juni', 'Juli', 'Agustus', 'September', 'Oktober', 'November', 'Desember'];
      const tanggalSortir = allRows.map((r) => String(r.created_at || '').slice(0, 10)).filter(Boolean).sort();
      const tanggalPanjang = (iso) => {
        const [y, m, d] = String(iso).split('-');
        return `${Number(d)} ${NAMA_BULAN[Number(m) - 1]} ${y}`;
      };
      const cakupanData = tanggalSortir.length
        ? `${tanggalPanjang(tanggalSortir[0])} s.d. ${tanggalPanjang(tanggalSortir[tanggalSortir.length - 1])}`
        : '-';

      const tableRows = allRows
        .map(
          (p, idx) => `
          <tr>
            <td style="text-align: center;">${idx + 1}</td>
            <td style="font-family: monospace; font-weight: bold;">${escapeHtml(p.nomor_antrean)}</td>
            <td><strong>${escapeHtml(p.nama_input || 'Warga')}</strong><br><small style="color: #64748b;">NIK: ${escapeHtml(p.nik_input)}</small></td>
            <td>${escapeHtml(p.sub_nama || p.kategori_nama)}<br><small style="color: #64748b;">${escapeHtml(p.kategori_nama)}</small></td>
            <td>${escapeHtml(p.lokasi_nama ? `${p.lokasi_nama} (Jemput Bola)` : (p.kecamatan_id === 1 ? 'Gedung MPP' : p.kecamatan_nama))}</td>
            <td style="text-align: center;"><span class="badge status-${escapeHtml(p.status)}">${escapeHtml(STATUS_CONFIG[p.status]?.label || p.status)}</span></td>
            <td style="text-align: center;">${p.rating ? `${escapeHtml(p.rating)} / 5 ★` : '-'}</td>
            <td style="font-size: 11px;">${escapeHtml(formatDate(p.created_at))}</td>
          </tr>`
        )
        .join('');

      const printHtml = `
        <!DOCTYPE html>
        <html>
        <head>
          <meta charset="utf-8">
          <title>Laporan Rekapitulasi Pelayanan Adminduk - Disdukcapil Kota Tegal</title>
          <style>
             @page { size: A4 portrait; margin: 12mm 12mm 14mm; }
             * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
             body { font-family: Arial, sans-serif; font-size: 11px; color: #173229; margin: 0; padding: 0; }
             .header-kop { text-align: center; border-bottom: 3px double #173229; padding-bottom: 10px; margin-bottom: 14px; }
            .header-kop h2 { margin: 0; font-size: 15px; text-transform: uppercase; letter-spacing: 0.5px; }
            .header-kop h1 { margin: 4px 0; font-size: 18px; text-transform: uppercase; letter-spacing: 1px; color: #0f172a; }
            .header-kop p { margin: 2px 0; font-size: 11px; color: #475569; }
             .meta-info { margin-bottom: 12px; font-size: 10px; display: flex; justify-content: space-between; }
             .kpi-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-bottom: 14px; }
             .kpi-card { border: 1px solid #b8c8bf; border-radius: 4px; padding: 8px; text-align: center; background: #f4f7f3; }
            .kpi-card span { display: block; font-size: 10px; color: #64748b; text-transform: uppercase; font-weight: bold; }
            .kpi-card strong { display: block; font-size: 18px; margin-top: 2px; color: #0f172a; }
            tbody tr:nth-child(even) { background: #f8faf8; }
             table { width: 100%; border-collapse: collapse; margin-top: 10px; font-size: 9px; table-layout: fixed; }
             thead { display: table-header-group; }
             tr { page-break-inside: avoid; break-inside: avoid; }
             th, td { border: 1px solid #b8c8bf; padding: 5px 6px; text-align: left; overflow-wrap: anywhere; vertical-align: top; }
            th { background: #f1f5f9; font-weight: bold; text-transform: uppercase; font-size: 10px; color: #334155; }
            .badge { display: inline-block; padding: 2px 6px; border-radius: 4px; font-size: 10px; font-weight: bold; }
            .status-SELESAI { background: #e2e8f0; color: #334155; }
            .status-DIAMBIL { background: #d1fae5; color: #065f46; }
            .status-DIPROSES { background: #dbeafe; color: #1e40af; }
            .status-VALID { background: #dcfce7; color: #166534; }
            .status-INVALID { background: #ffe4e6; color: #9f1239; }
             .ttd-box { margin-top: 24px; display: flex; justify-content: flex-end; page-break-inside: avoid; }
            .ttd { text-align: center; width: 230px; font-size: 11px; }
            .ttd-space { height: 60px; }
          </style>
        </head>
        <body>
          <div class="header-kop">
            <h2>Pemerintah Kota Tegal</h2>
            <h1>Dinas Kependudukan dan Pencatatan Sipil</h1>
            <p>Jl. Lele No. 14, Tegalsari, Kec. Tegal Barat, Kota Tegal, Jawa Tengah 52111 | Telp: (0283) 351411</p>
          </div>

          <div class="meta-info">
            <div>
              <strong>LAPORAN REKAPITULASI PELAYANAN ADMINDUK</strong><br>
              <span>Sumber Data: SIM Antrean WhatsApp Bot & Web Loket</span>
            </div>
            <div style="text-align: right;">
              <span>Dicetak: ${new Date().toLocaleString('id-ID', { dateStyle: 'long', timeStyle: 'short', timeZone: 'Asia/Jakarta' })} WIB</span><br>
              <span>Cakupan Data: ${cakupanData} (${allRows.length} pengajuan)</span><br>
              <span>Operator: Administrator Utama</span>
            </div>
          </div>

          <div class="kpi-grid">
            <div class="kpi-card">
              <span>Total Permohonan</span>
              <strong>${allRows.length}</strong>
            </div>
            <div class="kpi-card">
              <span>Pelayanan Tuntas</span>
              <strong style="color: #166534;">${totalSelesai}</strong>
            </div>
            <div class="kpi-card">
              <span>Berkas Ditolak</span>
              <strong style="color: #9f1239;">${totalInvalid}</strong>
            </div>
            <div class="kpi-card">
              <span>Indeks Kepuasan</span>
              <strong style="color: #b45309;">${avgRating} / 5 ★</strong>
            </div>
          </div>

          <table>
            <thead>
              <tr>
                <th style="width: 34px; text-align: center; white-space: nowrap;">No</th>
                <th style="width: 65px;">No. Antrean</th>
                <th>Pemohon & NIK</th>
                <th>Layanan Adminduk</th>
                <th>Wilayah / Lokasi</th>
                <th style="text-align: center; width: 80px;">Status</th>
                <th style="text-align: center; width: 78px;">Penilaian</th>
                <th style="width: 90px;">Waktu Daftar</th>
              </tr>
            </thead>
            <tbody>
              ${tableRows}
            </tbody>
          </table>

          <div class="ttd-box">
            <div class="ttd">
              Kota Tegal, ${new Date().toLocaleDateString('id-ID', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Jakarta' })}<br>
              Mengetahui,<br>
              <strong>Penanggung Jawab Sistem</strong>
              <div class="ttd-space"></div>
              <strong><u>Administrator Utama Disdukcapil</u></strong><br>
              <span>NIP. ................................................</span>
            </div>
          </div>

          <script>
            (function () {
              // Apple touch devices keep the report open for the native share/print flow.
              if (/iP(hone|ad|od)/.test(navigator.userAgent) || typeof window.print !== 'function') {
                return;
              }
              window.onload = function() { window.print(); }
            })();
          </script>
        </body>
        </html>
      `;

      // iOS Safari memblokir window.open DAN a.click() target=_blank yang dijalankan setelah
      // await (user activation habis) tanpa pesan apa pun — klik terasa "tidak ngaruh".
      // Navigasi tab yang sama tidak butuh user activation, selalu jalan; Back kembali ke
      // dashboard. Selain iOS: <a target="_blank"> + blob, bukan kategori popup.
      const url = URL.createObjectURL(new Blob([printHtml], { type: 'text/html;charset=utf-8' }));
      const isAppleTouch =
        /iP(hone|ad|od)/.test(navigator.userAgent) ||
        (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
      if (isAppleTouch) {
        window.location.assign(url);
      } else {
        const a = document.createElement('a');
        a.href = url;
        a.target = '_blank';
        a.rel = 'noopener';
        document.body.appendChild(a);
        a.click();
        a.remove();
      }
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (err) {
      toast.error('Gagal menyiapkan cetak laporan: ' + err.message);
    } finally {
      setPrinting(false);
    }
  }

  const isFiltered = status !== 'all' || search !== '';

  return (
    <div className="space-y-4">
      {/* Header Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-2 border-b border-slate-200">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="text-xs font-bold px-2 py-0.5 rounded bg-slate-100 text-slate-700 border border-slate-200 font-mono">
              {total} Berkas Arsip
            </span>
          </div>
          <h1 className="text-lg font-bold tracking-tight text-slate-900">
            Arsip dan Riwayat Pelayanan
          </h1>
          <p className="text-xs text-slate-500 mt-0.5">
            Rekam jejak seluruh permohonan adminduk beserta hasil survei warga.
          </p>
        </div>

        {/* Action Buttons: Khusus Superadmin */}
        {isSuperadmin && (
          <div className="flex items-center gap-2 self-start sm:self-center">
            <button
              onClick={printExecutiveReport}
              disabled={printing}
              className="btn-secondary text-xs py-2 px-3 flex items-center gap-1.5"
              title="Cetak format rekapitulasi resmi atau simpan sebagai PDF"
            >
              {printing ? <Loader2 size={13} className="animate-spin" /> : <Printer size={13} />}
              <span>{printing ? 'Menyiapkan...' : 'Cetak / PDF'}</span>
            </button>
            <button
              onClick={exportFullExcel}
              disabled={exporting}
              className="btn-primary text-xs py-2 px-3.5 flex items-center gap-1.5"
              title="Ekspor seluruh basis data arsip ke laporan Excel (XLS, A4 tegak)"
            >
              {exporting ? <Loader2 size={13} className="animate-spin" /> : <FileSpreadsheet size={13} />}
              <span>{exporting ? 'Menyiapkan...' : 'Ekspor Data Excel'}</span>
            </button>
          </div>
        )}
      </div>

      {/* Filter Toolbar */}
      <div className="flex flex-col sm:flex-row gap-3">
        <form onSubmit={handleSearch} className="relative flex-1">
          <Search size={14} className="absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-500" />
          <input
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Cari berdasarkan nomor antrean, NIK, atau nama pemohon..."
            className="w-full pl-9 pr-4 py-2 rounded-lg border border-slate-200 bg-white text-slate-900 text-xs focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-900 transition-soft placeholder:text-slate-500"
          />
        </form>

        <select
          value={status}
          onChange={(e) => handleStatusChange(e.target.value)}
          className="px-3 py-2 rounded-lg border border-slate-200 bg-white text-slate-700 text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-slate-900/10 focus:border-slate-900 transition-soft cursor-pointer"
        >
          <option value="all">Semua Status</option>
          <option value="SELESAI">Selesai</option>
          <option value="DIAMBIL">Sudah Diambil Warga</option>
          <option value="DIPROSES">Sedang Diproses</option>
          <option value="VALID">Berkas Sah (Valid)</option>
          <option value="MENUNGGU_VERIFIKASI">Menunggu Verifikasi</option>
          <option value="INVALID">Ditolak</option>
          <option value="CANCELED">Dibatalkan</option>
          <option value="EXPIRED">Kedaluwarsa</option>
        </select>

        {isFiltered && (
          <button
            type="button"
            onClick={handleReset}
            className="btn-ghost text-xs py-2 px-3 border border-slate-200"
          >
            <RotateCcw size={13} className="text-slate-500" />
            <span>Reset</span>
          </button>
        )}
      </div>

      {/* Table Card */}
      <div className="bg-white rounded-xl border border-slate-200 shadow-soft overflow-hidden">
        <div className="overflow-x-auto">
          <table className="mobile-card-table w-full text-left text-sm sm:text-xs">
            <thead className="bg-slate-50 text-slate-500 font-semibold uppercase tracking-wider border-b border-slate-200 text-[11px]">
              <tr>
                <th className="py-3.5 px-4">No. Antrean</th>
                <th className="py-3.5 px-4">Identitas Pemohon</th>
                <th className="py-3.5 px-4 ">Layanan Adminduk</th>
                <th className="py-3.5 px-4">Status</th>
                <th className="py-3.5 px-4 ">Penilaian Kepuasan</th>
                <th className="py-3.5 px-4 ">Tanggal Masuk</th>
                <th className="py-3.5 px-4 text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-500">
                    <div className="flex flex-col items-center justify-center gap-2" role="status" aria-live="polite">
                      <Loader2 size={20} className="animate-spin text-slate-900" />
                      <span>Memuat arsip berkas...</span>
                    </div>
                  </td>
                </tr>
              ) : data.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-slate-500">
                    <div className="flex flex-col items-center justify-center gap-2 max-w-sm mx-auto">
                      <Inbox size={32} className="text-slate-300" />
                      <p className="text-sm font-bold text-slate-800">Tidak ada arsip yang cocok</p>
                      <p className="text-xs text-slate-500 leading-relaxed">
                        Coba gunakan kata kunci pencarian yang berbeda atau reset filter status.
                      </p>
                    </div>
                  </td>
                </tr>
              ) : (
                data.map((row) => {
                  const sc = STATUS_CONFIG[row.status] || {};
                  return (
                    <tr key={row.id} className="hover:bg-slate-50/80 transition-soft">
                      <td data-label="Nomor Antrean" className="py-3.5 px-4 font-mono font-bold text-slate-900 whitespace-nowrap">
                        {row.nomor_antrean}
                      </td>

                      <td data-label="Pemohon" className="py-3.5 px-4">
                        <div className="font-semibold text-slate-900 truncate max-w-[170px]">
                          {row.nama_input || 'Warga'}
                        </div>
                        <div className="font-mono text-[11px] text-slate-500">
                          {row.nik_input}
                        </div>
                      </td>

                      <td data-label="Layanan" className="py-3.5 px-4 ">
                        <div className="font-medium text-slate-800 truncate max-w-[200px]">
                          {row.sub_nama}
                        </div>
                        <div className="text-[11px] text-slate-500 truncate max-w-[200px]">
                          {row.kategori_nama}
                        </div>
                        {row.lokasi_nama && (
                          <span className="inline-block mt-1 text-[10px] font-semibold text-purple-700 bg-purple-50 px-1.5 py-0.5 rounded border border-purple-200">
                            Jemput Bola: {row.lokasi_nama}
                          </span>
                        )}
                      </td>

                      <td data-label="Status" className="py-3.5 px-4 whitespace-nowrap">
                        <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded text-xs font-semibold border ${sc.badge || 'bg-slate-100 text-slate-700'}`}>
                          <span className={`w-1.5 h-1.5 rounded-full ${sc.dot || 'bg-slate-400'}`} />
                          {sc.label || row.status}
                        </span>
                      </td>

                      <td data-label="Penilaian" className="py-3.5 px-4 whitespace-nowrap ">
                        {row.rating ? (
                          <div className="flex items-center gap-1.5">
                            <div className="flex text-amber-500">
                              {ratingStars(row.rating)}
                            </div>
                            <span className="font-mono text-[11px] font-bold text-slate-700">
                              {row.rating}/5
                            </span>
                          </div>
                        ) : (
                          <span className="text-slate-500 text-[11px] italic">Belum dinilai</span>
                        )}
                      </td>

                      <td data-label="Tanggal Masuk" className="py-3.5 px-4 whitespace-nowrap text-slate-500 font-mono text-xs">
                        {formatDate(row.created_at)}
                      </td>

                      <td data-label="Tindakan" className="py-3.5 px-4 text-right whitespace-nowrap">
                        <Link
                          to={`/antrean/${row.id}`}
                          className="btn-secondary py-1 px-2.5 text-[11px]"
                        >
                          <span>Rincian</span>
                          <ArrowRight size={11} />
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
            <span className="font-semibold text-slate-700">{total}</span> rekaman arsip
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
