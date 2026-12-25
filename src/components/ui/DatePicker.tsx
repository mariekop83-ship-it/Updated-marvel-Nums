import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';

/** Branded date picker (value is YYYY-MM-DD). Replaces the browser's own date box. */
const pad = (n: number) => String(n).padStart(2, '0');
const toStr = (y: number, m: number, d: number) => `${y}-${pad(m + 1)}-${pad(d)}`;
const parse = (s: string) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s); return m ? { y: +m[1], m: +m[2] - 1, d: +m[3] } : null; };
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

export const DatePicker: React.FC<{ value: string; onChange: (v: string) => void; min?: string; max?: string; placeholder?: string; className?: string }> = ({ value, onChange, min, max, placeholder = 'Pick a date', className = '' }) => {
  const sel = parse(value);
  const now = new Date();
  const [open, setOpen] = useState(false);
  const [view, setView] = useState({ y: sel?.y ?? now.getFullYear(), m: sel?.m ?? now.getMonth() });
  const [rect, setRect] = useState<DOMRect | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const mobile = typeof window !== 'undefined' && window.innerWidth < 640;

  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    const onDown = (e: MouseEvent | TouchEvent) => { const t = e.target as Node; if (!pop.current?.contains(t) && !btn.current?.contains(t)) close(); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') close(); };
    document.addEventListener('mousedown', onDown); document.addEventListener('touchstart', onDown); document.addEventListener('keydown', onKey);
    window.addEventListener('resize', close);
    const onScroll = (e: Event) => { if (!pop.current?.contains(e.target as Node) && window.innerWidth >= 640) close(); };
    window.addEventListener('scroll', onScroll, true);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('touchstart', onDown); document.removeEventListener('keydown', onKey); window.removeEventListener('resize', close); window.removeEventListener('scroll', onScroll, true); };
  }, [open]);

  const openIt = () => { setRect(btn.current?.getBoundingClientRect() || null); if (sel) setView({ y: sel.y, m: sel.m }); setOpen(true); };
  const first = new Date(view.y, view.m, 1).getDay();
  const days = new Date(view.y, view.m + 1, 0).getDate();
  const cells: (number | null)[] = [...Array(first).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
  const disabled = (d: number) => { const s = toStr(view.y, view.m, d); return (!!min && s < min) || (!!max && s > max); };
  const shift = (n: number) => setView(v => { const t = new Date(v.y, v.m + n, 1); return { y: t.getFullYear(), m: t.getMonth() }; });
  const today = toStr(now.getFullYear(), now.getMonth(), now.getDate());
  const label = sel ? new Date(sel.y, sel.m, sel.d).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '';

  let style: React.CSSProperties = {};
  if (open && rect && !mobile) {
    const up = window.innerHeight - rect.bottom < 340 && rect.top > 340;
    style = { position: 'fixed', left: Math.max(8, Math.min(rect.left, window.innerWidth - 296)), ...(up ? { bottom: window.innerHeight - rect.top + 6 } : { top: rect.bottom + 6 }) };
  }

  return (
    <>
      <button ref={btn} type="button" onClick={() => (open ? setOpen(false) : openIt())} aria-haspopup="dialog" aria-expanded={open}
        className={`w-full flex items-center justify-between gap-2 px-3.5 py-2.5 rounded-xl bg-slate-950 border text-left text-sm transition-colors ${open ? 'border-emerald-500 ring-2 ring-emerald-500/15' : 'border-slate-700 hover:border-slate-600'} ${className}`}>
        <span className={label ? 'text-slate-50' : 'text-slate-500'}>{label || placeholder}</span>
        <CalendarDays className="w-4 h-4 text-slate-500 shrink-0" />
      </button>
      {open && createPortal(
        <div className={mobile ? 'fixed inset-0 z-[90] flex items-end bg-slate-950/50 backdrop-blur-[2px] dialog-fade' : 'contents'}>
          <div ref={pop} role="dialog" aria-label="Choose a date" style={mobile ? undefined : style}
            className={mobile ? 'dialog-pop w-full rounded-t-3xl bg-slate-900 border-t border-slate-800 shadow-2xl p-4 pb-[max(1rem,env(safe-area-inset-bottom))]' : 'z-[90] dialog-pop w-[288px] rounded-2xl bg-slate-900 border border-slate-800 shadow-2xl shadow-slate-900/15 p-3'}>
            <div className="flex items-center justify-between mb-2">
              <button type="button" onClick={() => shift(-1)} aria-label="Previous month" className="p-2 rounded-lg hover:bg-slate-800 text-slate-300"><ChevronLeft className="w-4 h-4" /></button>
              <div className="text-sm font-extrabold text-slate-50">{MONTHS[view.m]} {view.y}</div>
              <button type="button" onClick={() => shift(1)} aria-label="Next month" className="p-2 rounded-lg hover:bg-slate-800 text-slate-300"><ChevronRight className="w-4 h-4" /></button>
            </div>
            <div className="grid grid-cols-7 text-center text-[10px] font-bold uppercase text-slate-500 mb-1">{['S', 'M', 'T', 'W', 'T', 'F', 'S'].map((d, i) => <div key={i} className="py-1">{d}</div>)}</div>
            <div className="grid grid-cols-7 gap-0.5">
              {cells.map((d, i) => d === null ? <div key={i} /> : (
                <button key={i} type="button" disabled={disabled(d)} onClick={() => { onChange(toStr(view.y, view.m, d)); setOpen(false); }}
                  className={`aspect-square rounded-lg text-xs font-semibold transition-colors disabled:opacity-30 disabled:cursor-not-allowed ${toStr(view.y, view.m, d) === value ? 'bg-emerald-500 text-white' : toStr(view.y, view.m, d) === today ? 'ring-1 ring-emerald-500/50 text-emerald-700 hover:bg-slate-800' : 'text-slate-200 hover:bg-slate-800'}`}>{d}</button>
              ))}
            </div>
            <div className="flex justify-between mt-2 pt-2 border-t border-slate-800">
              <button type="button" onClick={() => setView({ y: now.getFullYear(), m: now.getMonth() })} className="text-xs font-bold text-emerald-700 px-2 py-1">Today</button>
              {value && <button type="button" onClick={() => { onChange(''); setOpen(false); }} className="text-xs font-bold text-slate-400 hover:text-slate-50 px-2 py-1">Clear</button>}
            </div>
          </div>
        </div>, document.body)}
    </>
  );
};
