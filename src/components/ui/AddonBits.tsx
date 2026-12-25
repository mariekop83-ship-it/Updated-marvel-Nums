import React, { useEffect, useRef, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { confirmDialog, noticeDialog } from './Dialogs';

export const money = (n: number) => `₦${Number(n || 0).toLocaleString('en-NG', { maximumFractionDigits: 2 })}`;
export const inputCls = 'w-full rounded-xl bg-slate-950 border border-slate-700 focus:border-emerald-500 outline-none px-3.5 py-3 text-sm text-slate-50 placeholder:text-slate-500';
export const labelCls = 'text-[10px] uppercase tracking-wider font-bold text-slate-500 mb-1 block';
export const primaryBtn = 'w-full px-4 py-3 rounded-xl bg-emerald-500 hover:bg-emerald-600 disabled:opacity-50 text-white text-sm font-bold inline-flex items-center justify-center gap-2 transition-colors';
export const ghostBtn = 'px-3.5 py-2 rounded-xl bg-slate-900 border border-slate-700 hover:border-slate-600 text-xs font-bold text-slate-200 inline-flex items-center gap-1.5 transition-colors disabled:opacity-50';
export const card = 'p-5 rounded-2xl bg-slate-900 border border-slate-800';

export const PILL: Record<string, string> = {
  good: 'bg-emerald-500/15 text-emerald-700', wait: 'bg-amber-500/15 text-amber-700', info: 'bg-sky-500/15 text-sky-700', bad: 'bg-rose-500/15 text-rose-700', mute: 'bg-slate-800 text-slate-400'
};
export const Pill: React.FC<{ tone: keyof typeof PILL; children: React.ReactNode }> = ({ tone, children }) => (
  <span className={`shrink-0 text-[10px] font-bold px-2.5 py-1 rounded-full ${PILL[tone]}`}>{children}</span>
);

/** Copy button that says "Copied" for a moment. */
export const CopyButton: React.FC<{ text: string; label?: string }> = ({ text, label = 'Copy' }) => {
  const [done, setDone] = useState(false);
  return (
    <button onClick={() => { navigator.clipboard?.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1500); }).catch(() => {}); }} className={ghostBtn}>
      {done ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />} {done ? 'Copied' : label}
    </button>
  );
};

/** Counts down to a time and shows mm:ss (or hours/days when long). */
export const Countdown: React.FC<{ to: number | null; doneText?: string }> = ({ to, doneText = 'Expired' }) => {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, []);
  if (!to) return null;
  const s = Math.floor((to - now) / 1000);
  if (s <= 0) return <>{doneText}</>;
  const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
  return <>{d > 0 ? `${d}d ${h}h` : h > 0 ? `${h}h ${m}m` : `${m}:${String(sec).padStart(2, '0')}`}</>;
};

/** Runs `fn` every `ms` while `active` (and the tab is visible). */
export function usePoll(fn: () => void, ms: number, active: boolean) {
  const ref = useRef(fn); ref.current = fn;
  useEffect(() => {
    if (!active) return;
    const t = setInterval(() => { if (!document.hidden) ref.current(); }, ms);
    return () => clearInterval(t);
  }, [ms, active]);
}

/** Shows a branded dialog for a failed purchase; offers to fund the wallet when the balance is the problem. */
export async function purchaseFailed(e: any, opts: { balance: number; onFund: () => void; what?: string }) {
  const m = String(e?.message || '');
  if (/insufficient/i.test(m)) {
    const ok = await confirmDialog({ title: 'Your balance is too low', message: `${m.replace(/Please fund your wallet\.?$/i, '').trim()}\nFund your wallet to continue.`, confirmText: 'Fund wallet', cancelText: 'Not now' });
    if (ok) opts.onFund();
    return;
  }
  await noticeDialog({ title: opts.what || 'Could not complete this', message: m || 'Something went wrong. You were not charged. Please try again.', tone: 'danger' });
}

/** Shared props of every purchase page. */
export interface BuyProps { walletBalance: number; onOpenFundWallet: () => void; onBalanceUpdated: (n: number) => void }

export const Skel: React.FC<{ h?: string }> = ({ h = 'h-40' }) => <div className={`skeleton ${h} rounded-2xl`} />;
