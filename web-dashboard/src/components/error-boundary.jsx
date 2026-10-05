import React from 'react';
import { AlertCircle, RotateCcw, Home } from 'lucide-react';
import { clearToken } from '@/lib/api';

export class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, errorInfo) {
    console.error('[ErrorBoundary caught error]:', error, errorInfo);
  }

  handleReload = () => {
    window.location.reload();
  };

  handleReset = () => {
    clearToken();
    window.location.href = '/login';
  };

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-slate-50 p-4">
          <div className="w-full max-w-md bg-white rounded-2xl border border-slate-200 shadow-soft-md p-6 text-center">
            <div className="w-12 h-12 rounded-xl bg-red-50 text-red-600 flex items-center justify-center mx-auto mb-4 border border-red-100">
              <AlertCircle size={24} />
            </div>
            <h2 className="text-base font-bold text-slate-900 mb-1">
              Terjadi Kendala Memuat Halaman
            </h2>
            <p className="text-xs text-slate-500 mb-5 leading-relaxed">
              Terdapat galat tak terduga saat merender tampilan dashboard. Silakan muat ulang halaman atau masuk kembali.
            </p>
            {this.state.error?.message && (
              <div className="mb-5 p-3 rounded-lg bg-slate-50 border border-slate-200 text-left">
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-500 block mb-1">
                  Detail Teknis
                </span>
                <code className="text-xs font-mono text-red-600 break-all">
                  {this.state.error.message}
                </code>
              </div>
            )}
            <div className="flex flex-col sm:flex-row gap-2">
              <button
                type="button"
                onClick={this.handleReload}
                className="btn-primary flex-1 py-2 text-xs justify-center"
              >
                <RotateCcw size={13} />
                <span>Muat Ulang</span>
              </button>
              <button
                type="button"
                onClick={this.handleReset}
                className="btn-secondary flex-1 py-2 text-xs justify-center"
              >
                <Home size={13} />
                <span>Masuk Ulang</span>
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
