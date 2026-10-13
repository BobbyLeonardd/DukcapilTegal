import { lazy, Suspense } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider } from '@/lib/auth-context';
import { ToastProvider } from '@/components/toast';
import { ErrorBoundary } from '@/components/error-boundary';
import { PageLoader } from '@/components/page-loader';

const DashboardPage = lazy(() => import('@/pages/DashboardPage'));
const AntreanPage = lazy(() => import('@/pages/AntreanPage'));
const DetailPage = lazy(() => import('@/pages/DetailPage'));
const RiwayatPage = lazy(() => import('@/pages/RiwayatPage'));
const PengaturanPage = lazy(() => import('@/pages/PengaturanPage'));
const LokasiPage = lazy(() => import('@/pages/LokasiPage'));
const HplPage = lazy(() => import('@/pages/HplPage'));
const LoginPage = lazy(() => import('@/pages/LoginPage'));

export default function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <ToastProvider>
          <BrowserRouter>
            <Suspense fallback={<PageLoader label="Memuat antrean adminduk..." />}>
              <Routes>
                <Route path="/" element={<DashboardPage />} />
                <Route path="/antrean" element={<AntreanPage />} />
                <Route path="/antrean/:id" element={<DetailPage />} />
                <Route path="/riwayat" element={<RiwayatPage />} />
                <Route path="/lokasi" element={<LokasiPage />} />
                <Route path="/hpl" element={<HplPage />} />
                <Route path="/pengaturan" element={<PengaturanPage />} />
                <Route path="/login" element={<LoginPage />} />
                <Route path="*" element={<Navigate to="/" replace />} />
              </Routes>
            </Suspense>
          </BrowserRouter>
        </ToastProvider>
      </AuthProvider>
    </ErrorBoundary>
  );
}
