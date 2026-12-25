import React, { useEffect, useRef, useState } from 'react';
import { Copy, Check } from 'lucide-react';

export const money = (n: number) => `₦${n.toLocaleString('en-NG', { maximumFractionDigits: 2 })}`;

/** A fresh purchase reference for every attempt, so a double tap can never buy twice. */
export const newRef = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `r${Date.now()}${Math.random().toString(36).slice(2, 10)}`);

export const CopyButton: React.FC<{ value: string; label?: string }> = ({ value, label }) => {
  const [done, setDone] = useState(false);
  return (
    <button
      onClick={() => { navigator.clipboard?.writeText(value).then(() => { setDone(true); setTimeout(() => setDone(false), 1500); }).catch(() => {}); }}
      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold text-slate-200"
      aria-label={label || 'Copy'}
    >
      {done ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}{done ? 'Copied' : (label || 'Copy')}
    </button>
  );
};

/** Time left until a moment in the future ("12:34", "2 days 3 hr"). */
export const useCountdown = (until: number | null | undefined) => {
  const [now, setNow] = useState(Date.now());
  useEffect(() => { if (!until) return; const t = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(t); }, [until]);
  if (!until) return '';
  const ms = until - now; if (ms <= 0) return 'Expired';
  const s = Math.floor(ms / 1000); const d = Math.floor(s / 86400); const h = Math.floor((s % 86400) / 3600); const m = Math.floor((s % 3600) / 60); const sec = s % 60;
  if (d > 0) return `${d} ${d === 1 ? 'day' : 'days'} ${h} hr`;
  if (h > 0) return `${h} hr ${m} min`;
  return `${m}:${String(sec).padStart(2, '0')}`;
};

const TONES: Record<string, string> = {
  waiting: 'bg-amber-500/15 text-amber-700', active: 'bg-amber-500/15 text-amber-700', pending: 'bg-amber-500/15 text-amber-700', review: 'bg-amber-500/15 text-amber-700',
  received: 'bg-emerald-500/15 text-emerald-700',
  expired: 'bg-slate-800 text-slate-400', cancelled: 'bg-slate-800 text-slate-400', refunded: 'bg-slate-800 text-slate-400', failed: 'bg-rose-500/15 text-rose-600'
};
const LABELS: Record<string, string> = { waiting: 'Waiting for code', active: 'Active', review: 'Being checked', received: 'Code received', expired: 'Expired', cancelled: 'Cancelled', refunded: 'Refunded', failed: 'Failed', pending: 'Starting' };
export const StatusPill: React.FC<{ status: string; labels?: Record<string, string> }> = ({ status, labels }) => (
  <span className={`text-[11px] font-bold px-2.5 py-1 rounded-full ${TONES[status] || 'bg-slate-800 text-slate-400'}`}>{(labels && labels[status]) || LABELS[status] || status}</span>
);

/** Runs `fn` every `ms` while `active` is true (used to wait for codes). */
export const usePolling = (fn: () => void, ms: number, active: boolean) => {
  const ref = useRef(fn); ref.current = fn;
  useEffect(() => { if (!active) return; const t = setInterval(() => ref.current(), ms); return () => clearInterval(t); }, [ms, active]);
};

export const ErrorNote: React.FC<{ text: string }> = ({ text }) => text ? <div className="text-xs text-rose-600 bg-rose-500/10 border border-rose-500/20 rounded-xl p-3">{text}</div> : null;
export const InfoNote: React.FC<{ text: string }> = ({ text }) => text ? <div className="text-xs text-amber-700 bg-amber-500/10 border border-amber-500/20 rounded-xl p-3">{text}</div> : null;
