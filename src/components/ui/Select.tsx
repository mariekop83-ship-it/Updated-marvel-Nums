import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown, Search } from 'lucide-react';

/**
 * Branded drop-down that replaces the browser's <select>.
 * Opens as a floating list on computers and a bottom sheet on phones. Works with the keyboard.
 */
export interface SelectOption<T extends string = string> { value: T; label: string; hint?: string }
interface Props<T extends string> {
  value: T;
  onChange: (v: T) => void;
  options: SelectOption<T>[];
  placeholder?: string;
  className?: string;
  /** show a search box (automatic above 8 options) */
  searchable?: boolean;
  title?: string;
  disabled?: boolean;
  compact?: boolean;
}

export function Select<T extends string>({ value, onChange, options, placeholder = 'Select', className = '', searchable, title, disabled, compact }: Props<T>) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [hi, setHi] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const showSearch = searchable ?? options.length > 8;
  const current = options.find(o => o.value === value);

  const shown = useMemo(() => { const t = q.trim().toLowerCase(); return t ? options.filter(o => (o.label + ' ' + (o.hint || '')).toLowerCase().includes(t)) : options; }, [options, q]);

  const close = useCallback(() => { setOpen(false); setQ(''); btn.current?.focus({ preventScroll: true }); }, []);
  const openIt = () => { if (disabled) return; setRect(btn.current?.getBoundingClientRect() || null); setHi(Math.max(0, options.findIndex(o => o.value === value))); setOpen(true); };
  const pick = (o: SelectOption<T>) => { onChange(o.value); close(); };

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent | TouchEvent) => { const t = e.target as Node; if (!list.current?.contains(t) && !btn.current?.contains(t)) close(); };
    // Opening the search box can scroll the page a little, and on a phone the keyboard changes the window height.
    // Neither should close the list: only a real scroll of the page, or a change of width, does.
    const startY = window.scrollY, startW = window.innerWidth;
    const onScroll = (e: Event) => { if (!list.current?.contains(e.target as Node) && window.innerWidth >= 640 && Math.abs(window.scrollY - startY) > 80) close(); };
    const onResize = () => { if (window.innerWidth !== startW) close(); };
    document.addEventListener('mousedown', onDown); document.addEventListener('touchstart', onDown);
    window.addEventListener('scroll', onScroll, true); window.addEventListener('resize', onResize);
    const prev = document.body.style.overflow; if (window.innerWidth < 640) document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('touchstart', onDown); window.removeEventListener('scroll', onScroll, true); window.removeEventListener('resize', onResize); document.body.style.overflow = prev; };
  }, [open, close]);

  useLayoutEffect(() => { if (open) list.current?.querySelector<HTMLElement>('[data-hi="true"]')?.scrollIntoView({ block: 'nearest' }); }, [open, hi]);

  const onKey = (e: React.KeyboardEvent) => {
    if (!open) { if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) { e.preventDefault(); openIt(); } return; }
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); setHi(h => Math.min(shown.length - 1, h + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setHi(h => Math.max(0, h - 1)); }
    else if (e.key === 'Enter') { e.preventDefault(); if (shown[hi]) pick(shown[hi]); }
  };

  const mobile = typeof window !== 'undefined' && window.innerWidth < 640;
  let style: React.CSSProperties = {};
  if (open && rect && !mobile) {
    const below = window.innerHeight - rect.bottom; const up = below < 260 && rect.top > below;
    style = { position: 'fixed', left: Math.min(rect.left, window.innerWidth - Math.max(rect.width, 220) - 8), minWidth: Math.max(rect.width, 200), maxWidth: 360, ...(up ? { bottom: window.innerHeight - rect.top + 6 } : { top: rect.bottom + 6 }) };
  }

  return (
    <>
      <button ref={btn} type="button" disabled={disabled} onClick={() => (open ? close() : openIt())} onKeyDown={onKey} aria-haspopup="listbox" aria-expanded={open}
        className={`${compact ? 'px-3 py-2' : 'px-3.5 py-2.5'} w-full flex items-center justify-between gap-2 rounded-xl bg-slate-900 border text-left text-sm transition-colors disabled:opacity-60 ${open ? 'border-emerald-500 ring-2 ring-emerald-500/15' : 'border-slate-700 hover:border-slate-600'} ${className}`}>
        <span className={`truncate ${current ? 'text-slate-50' : 'text-slate-500'}`}>{current?.label ?? placeholder}</span>
        <ChevronDown className={`w-4 h-4 shrink-0 text-slate-500 transition-transform ${open ? 'rotate-180' : ''}`} />
      </button>
      {open && createPortal(
        <div className={mobile ? 'fixed inset-0 z-[90] flex items-end bg-slate-950/50 backdrop-blur-[2px] dialog-fade' : 'contents'} onKeyDown={onKey}>
          <div ref={list} role="listbox" style={mobile ? undefined : style}
            className={mobile ? 'dialog-pop w-full max-h-[75vh] flex flex-col rounded-t-3xl bg-slate-900 border-t border-slate-800 shadow-2xl pb-[env(safe-area-inset-bottom)]' : 'z-[90] dialog-pop flex flex-col max-h-72 rounded-2xl bg-slate-900 border border-slate-800 shadow-2xl shadow-slate-900/15 overflow-hidden'}>
            {mobile && <div className="px-5 pt-4 pb-2 text-sm font-extrabold text-slate-50">{title || placeholder}</div>}
            {showSearch && (
              <div className="p-2 border-b border-slate-800 relative">
                <Search className="w-4 h-4 text-slate-500 absolute left-5 top-1/2 -translate-y-1/2" />
                <input ref={el => { if (el && !el.dataset.f) { el.dataset.f = '1'; el.focus({ preventScroll: true }); } }} value={q} onChange={e => { setQ(e.target.value); setHi(0); }} placeholder="Search" className="w-full rounded-lg bg-slate-950 border border-slate-800 focus:border-emerald-500 outline-none pl-9 pr-3 py-2 text-sm text-slate-50 placeholder:text-slate-500" />
              </div>
            )}
            <div className="overflow-y-auto p-1.5">
              {shown.length === 0 ? <div className="px-3 py-6 text-center text-xs text-slate-500">Nothing found</div> : shown.map((o, i) => (
                <button key={o.value} type="button" role="option" aria-selected={o.value === value} data-hi={i === hi} onMouseEnter={() => setHi(i)} onClick={() => pick(o)}
                  className={`w-full flex items-center justify-between gap-3 px-3 py-2.5 rounded-xl text-left text-sm transition-colors ${i === hi ? 'bg-slate-800' : ''} ${o.value === value ? 'text-emerald-700 font-bold' : 'text-slate-200'}`}>
                  <span className="min-w-0"><span className="block truncate">{o.label}</span>{o.hint && <span className="block text-[11px] text-slate-500 truncate">{o.hint}</span>}</span>
                  {o.value === value && <Check className="w-4 h-4 shrink-0" />}
                </button>
              ))}
            </div>
          </div>
        </div>, document.body)}
    </>
  );
}
