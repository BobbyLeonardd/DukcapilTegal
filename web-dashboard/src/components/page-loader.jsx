// Spinner layar penuh — dipakai bersama oleh App (Suspense fallback) dan DashboardLayout
// (saat memulihkan sesi), supaya tidak ada dua salinan markup yang bisa menyimpang.
export function PageLoader({ label = 'Memuat...' }) {
  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-50">
      <div className="flex flex-col items-center gap-2.5">
        <div className="w-8 h-8 rounded-full border-2 border-slate-300 border-t-slate-900 animate-spin" />
        <span className="text-xs font-semibold text-slate-600">{label}</span>
      </div>
    </div>
  );
}
