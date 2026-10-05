import { createContext, useContext, useState, useCallback, useMemo, useRef } from 'react';
import { CheckCircle2, AlertTriangle, XCircle, Info, X } from 'lucide-react';

const ToastContext = createContext(null);

const VARIANTS = {
  success: {
    icon: CheckCircle2,
    cls: 'border-emerald-200 bg-white text-emerald-950',
    iconCls: 'text-emerald-600',
    indicator: 'bg-emerald-500',
  },
  error: {
    icon: XCircle,
    cls: 'border-rose-200 bg-white text-rose-950',
    iconCls: 'text-rose-600',
    indicator: 'bg-rose-500',
  },
  warning: {
    icon: AlertTriangle,
    cls: 'border-amber-200 bg-white text-amber-950',
    iconCls: 'text-amber-600',
    indicator: 'bg-amber-500',
  },
  info: {
    icon: Info,
    cls: 'border-slate-200 bg-white text-slate-900',
    iconCls: 'text-slate-600',
    indicator: 'bg-slate-500',
  },
};

export function ToastProvider({ children }) {
  const [toasts, setToasts] = useState([]);
  const idRef = useRef(0);

  const dismiss = useCallback((id) => {
    setToasts((t) => t.filter((x) => x.id !== id));
  }, []);

  const push = useCallback((message, variant = 'info', duration = 4000) => {
    const id = ++idRef.current;
    setToasts((t) => [...t, { id, message, variant }]);
    if (duration > 0) setTimeout(() => dismiss(id), duration);
    return id;
  }, [dismiss]);

  // Memoized so the toast object identity is stable across provider renders.
  // Pages that list `toast` in effect deps (e.g. LokasiPage) won't refetch needlessly.
  const toast = useMemo(
    () => ({
      success: (m) => push(m, 'success'),
      error: (m) => push(m, 'error', 6000),
      warning: (m) => push(m, 'warning', 5000),
      info: (m) => push(m, 'info'),
    }),
    [push]
  );

  return (
    <ToastContext.Provider value={toast}>
      {children}
      <div
        className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 w-[calc(100vw-2rem)] max-w-sm pointer-events-none"
        aria-live="polite"
        aria-atomic="true"
      >
        {toasts.map((t) => {
          const v = VARIANTS[t.variant] || VARIANTS.info;
          const Icon = v.icon;
          return (
            <div
              key={t.id}
              className={`pointer-events-auto relative overflow-hidden flex items-start gap-3 p-3.5 rounded-xl border shadow-soft-lg animate-toast-in ${v.cls}`}
              role="status"
            >
              <span className={`absolute left-0 top-0 bottom-0 w-1 ${v.indicator}`} />
              <Icon size={16} className={`${v.iconCls} shrink-0 mt-0.5`} />
              <p className="text-xs font-semibold leading-relaxed flex-1">{t.message}</p>
              <button
                onClick={() => dismiss(t.id)}
                className="text-slate-500 hover:text-slate-700 cursor-pointer shrink-0 p-0.5"
                aria-label="Tutup notifikasi"
              >
                <X size={14} />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used within ToastProvider');
  return ctx;
}
