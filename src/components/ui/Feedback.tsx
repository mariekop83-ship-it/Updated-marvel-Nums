import React from 'react';
import { WifiOff, CheckCircle2, X } from 'lucide-react';

export const ConnectionBar: React.FC<{ offline: boolean; onRetry: () => void }> = ({ offline, onRetry }) => {
  if (!offline) return null;
  return (
    <div role="alert" className="fixed top-0 inset-x-0 z-[60] bg-amber-500 text-white text-sm font-medium px-4 py-2 flex items-center justify-center gap-3 page-enter">
      <WifiOff className="w-4 h-4 shrink-0" />
      <span>Connection lost. Reconnecting...</span>
      <button onClick={onRetry} className="underline font-semibold">Retry now</button>
    </div>
  );
};

export interface ToastData { id: number; title: string; text?: string }

export const Toasts: React.FC<{ items: ToastData[]; onClose: (id: number) => void }> = ({ items, onClose }) => (
  <div className="fixed z-[70] top-4 inset-x-4 sm:inset-x-auto sm:right-4 sm:w-80 space-y-2 pointer-events-none">
    {items.map(t => (
      <div key={t.id} className="toast-in pointer-events-auto flex items-start gap-3 rounded-2xl border border-emerald-500/30 bg-slate-900 shadow-xl shadow-slate-900/15 p-4">
        <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
        <div className="flex-1 min-w-0">
          <div className="text-sm font-semibold text-slate-50">{t.title}</div>
          {t.text && <div className="text-xs text-slate-400 mt-0.5 font-mono tracking-wide">{t.text}</div>}
        </div>
        <button onClick={() => onClose(t.id)} aria-label="Dismiss" className="text-slate-500 hover:text-slate-50"><X className="w-4 h-4" /></button>
      </div>
    ))}
  </div>
);
