import React, { useEffect } from 'react';
import { ChevronLeft, Wallet } from 'lucide-react';

/**
 * Shared building blocks so every customer page has the same width, header, tabs, empty state and back button.
 * Use these for any new page instead of writing the markup again.
 */
const money = (n: number) => `₦${n.toLocaleString('en-NG', { maximumFractionDigits: 2 })}`;

/** Standard page: same width and spacing everywhere. `narrow` is for forms and single-card pages. */
export const Page: React.FC<{ narrow?: boolean; children: React.ReactNode }> = ({ narrow, children }) => (
  <div className={`space-y-5 sm:space-y-6 mx-auto w-full ${narrow ? 'max-w-2xl' : 'max-w-5xl'}`}>{children}</div>
);

interface HeaderProps {
  icon?: React.ElementType;
  title: string;
  subtitle?: string;
  /** buttons shown on the right (below the text on phones) */
  actions?: React.ReactNode;
  live?: boolean;
}
export const PageHeader: React.FC<HeaderProps> = ({ icon: Icon, title, subtitle, actions, live }) => (
  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-5 sm:p-6 rounded-3xl bg-slate-900 border border-slate-800 shadow-xl">
    <div className="flex items-center gap-3.5 min-w-0">
      {Icon && <div className="w-11 h-11 sm:w-12 sm:h-12 shrink-0 rounded-2xl bg-emerald-500/12 ring-1 ring-emerald-500/25 flex items-center justify-center"><Icon className="w-5 h-5 sm:w-6 sm:h-6 text-emerald-700" /></div>}
      <div className="min-w-0">
        <div className="flex items-center gap-2">
          {live && <span className="relative flex w-2.5 h-2.5"><span className="absolute inline-flex w-full h-full rounded-full bg-emerald-400 opacity-60 animate-ping" /><span className="relative inline-flex w-2.5 h-2.5 rounded-full bg-emerald-500" /></span>}
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-50 tracking-tight leading-tight">{title}</h1>
        </div>
        {subtitle && <p className="text-xs text-slate-400 mt-0.5 max-w-xl">{subtitle}</p>}
      </div>
    </div>
    {actions && <div className="flex flex-wrap items-center gap-2.5 sm:shrink-0">{actions}</div>}
  </div>
);

/** Wallet balance chip: tap to fund. */
export const WalletChip: React.FC<{ balance: number; onClick: () => void }> = ({ balance, onClick }) => (
  <button onClick={onClick} className="px-4 py-2.5 rounded-xl bg-slate-950 border border-slate-700 hover:border-emerald-500/50 text-xs font-bold text-slate-200 inline-flex items-center gap-2 transition-colors">
    <Wallet className="w-4 h-4 text-emerald-700" /> Balance {money(balance)}
  </button>
);

/** Segmented tabs (scroll sideways on small phones instead of wrapping). */
export function Tabs<T extends string>({ value, onChange, items, fill }: { value: T; onChange: (v: T) => void; items: { id: T; label: string; icon?: React.ElementType }[]; fill?: boolean }) {
  // `fill` shares the width equally so every tab is visible on a small phone instead of scrolling sideways.
  return (
    <div className={fill ? 'grid gap-1.5' : 'flex gap-1.5 overflow-x-auto no-scrollbar -mx-1 px-1 pb-0.5'} style={fill ? { gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` } : undefined} role="tablist">
      {items.map(t => (
        <button key={t.id} role="tab" aria-selected={value === t.id} onClick={() => onChange(t.id)}
          className={`${fill ? 'min-w-0 justify-center px-1.5 sm:px-4 py-2.5 text-[11px] sm:text-xs' : 'shrink-0 px-4 py-2.5 text-xs'} rounded-xl font-bold inline-flex items-center gap-1.5 transition-colors ${value === t.id ? 'bg-emerald-500 text-white shadow-sm shadow-emerald-500/25' : 'bg-slate-900 border border-slate-800 text-slate-400 hover:text-slate-50 hover:border-slate-700'}`}>
          {t.icon && <t.icon className={`w-3.5 h-3.5 shrink-0 ${fill ? 'hidden min-[400px]:block' : ''}`} />}<span className={fill ? 'truncate' : ''}>{t.label}</span>
        </button>
      ))}
    </div>
  );
}

/** Chips for choosing between sources / servers / categories. */
export function Chips<T extends string>({ value, onChange, items }: { value: T; onChange: (v: T) => void; items: { id: T; label: string }[] }) {
  return (
    <div className="flex gap-2 overflow-x-auto no-scrollbar -mx-1 px-1 pb-0.5">
      {items.map(t => (
        <button key={t.id} onClick={() => onChange(t.id)} className={`shrink-0 px-4 py-2 rounded-full text-xs font-bold transition-colors ${value === t.id ? 'bg-slate-50 text-slate-900' : 'bg-slate-900 border border-slate-800 text-slate-400 hover:text-slate-50 hover:border-slate-700'}`}>{t.label}</button>
      ))}
    </div>
  );
}

export const BackButton: React.FC<{ onClick: () => void; label?: string }> = ({ onClick, label = 'Back' }) => (
  <button onClick={onClick} className="text-xs font-bold text-slate-400 hover:text-slate-50 inline-flex items-center gap-1 -ml-1 px-1 py-1 transition-colors"><ChevronLeft className="w-4 h-4" /> {label}</button>
);

export const EmptyState: React.FC<{ icon: React.ElementType; title: string; text?: string; action?: React.ReactNode }> = ({ icon: Icon, title, text, action }) => (
  <div className="py-14 px-4 text-center space-y-3 rounded-3xl border border-dashed border-slate-700 bg-slate-900/50">
    <div className="w-14 h-14 mx-auto rounded-2xl bg-slate-800 flex items-center justify-center"><Icon className="w-6 h-6 text-slate-500" /></div>
    <h2 className="text-base font-extrabold text-slate-50">{title}</h2>
    {text && <p className="text-sm text-slate-400 max-w-sm mx-auto">{text}</p>}
    {action}
  </div>
);

/** A single focused card, centred (used for "buy this", receipts, details). */
export const FocusCard: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <div className="max-w-lg mx-auto w-full p-5 sm:p-6 rounded-3xl bg-slate-900 border border-slate-800 shadow-xl space-y-4 page-enter">{children}</div>
);

export const SearchBox: React.FC<{ value: string; onChange: (v: string) => void; placeholder: string; icon: React.ElementType }> = ({ value, onChange, placeholder, icon: Icon }) => (
  <div className="relative flex-1 min-w-0">
    <Icon className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
    <input value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} className="w-full rounded-xl bg-slate-900 border border-slate-800 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/15 outline-none pl-10 pr-3 py-2.5 text-sm text-slate-50 placeholder:text-slate-500 transition-colors" />
  </div>
);

/** Close a pop-up with the Escape key and stop the page behind it from scrolling while it is open. */
export function useModalBehavior(onClose: () => void, active = true) {
  useEffect(() => {
    if (!active) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prev; };
  }, [onClose, active]);
}
