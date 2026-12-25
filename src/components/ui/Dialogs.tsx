import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, HelpCircle, X } from 'lucide-react';

/**
 * Branded replacements for the browser's confirm() and prompt() pop-ups.
 *   if (await confirmDialog({ title: 'Delete it?', message: '...', tone: 'danger' })) ...
 *   const reason = await promptDialog({ title: 'Reason', required: true });   // null when cancelled
 * <DialogHost /> is mounted once in main.tsx.
 */
interface BaseOpts { title: string; message?: string; confirmText?: string; cancelText?: string; tone?: 'danger' | 'primary'; hideCancel?: boolean }
interface PromptOpts extends BaseOpts { placeholder?: string; defaultValue?: string; required?: boolean; label?: string }
type Req =
  | ({ kind: 'confirm'; resolve: (v: boolean) => void } & BaseOpts)
  | ({ kind: 'prompt'; resolve: (v: string | null) => void } & PromptOpts);

let push: ((r: Req) => void) | null = null;
const early: Req[] = [];
const enqueue = (r: Req) => { if (push) push(r); else early.push(r); };

export const confirmDialog = (o: BaseOpts) => new Promise<boolean>(resolve => enqueue({ kind: 'confirm', resolve, ...o }));
/** A message with a single OK button (for errors the person must notice). */
export const noticeDialog = (o: Omit<BaseOpts, 'hideCancel'>) => confirmDialog({ confirmText: 'OK', ...o, hideCancel: true });
export const promptDialog = (o: PromptOpts) => new Promise<string | null>(resolve => enqueue({ kind: 'prompt', resolve, ...o }));

export const DialogHost: React.FC = () => {
  const [queue, setQueue] = useState<Req[]>([]);
  const [text, setText] = useState('');
  const [err, setErr] = useState('');
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const current = queue[0];

  useEffect(() => {
    push = r => setQueue(q => [...q, r]);
    early.splice(0).forEach(r => setQueue(q => [...q, r]));
    return () => { push = null; };
  }, []);

  useEffect(() => {
    setErr('');
    setText(current?.kind === 'prompt' ? current.defaultValue || '' : '');
    if (current?.kind === 'prompt') setTimeout(() => inputRef.current?.focus(), 50);
  }, [current]);

  const close = useCallback((ok: boolean) => {
    if (!current) return;
    if (current.kind === 'confirm') current.resolve(ok);
    else {
      if (ok && current.required && !text.trim()) { setErr('Please type a short reason first.'); inputRef.current?.focus(); return; }
      current.resolve(ok ? text.trim() : null);
    }
    setQueue(q => q.slice(1));
  }, [current, text]);

  useEffect(() => {
    if (!current) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') { e.stopPropagation(); close(false); }
      if (e.key === 'Enter' && current.kind === 'confirm') { e.preventDefault(); close(true); }
    };
    document.addEventListener('keydown', onKey, true);
    const prev = document.body.style.overflow; document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey, true); document.body.style.overflow = prev; };
  }, [current, close]);

  if (!current) return null;
  const danger = current.tone === 'danger';
  return (
    <div className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-950/60 backdrop-blur-sm dialog-fade" onClick={() => close(false)} role="presentation">
      <div role="alertdialog" aria-modal="true" aria-label={current.title} onClick={e => e.stopPropagation()}
        className="dialog-pop w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl bg-slate-900 border border-slate-800 shadow-2xl p-5 sm:p-6 pb-[max(1.25rem,env(safe-area-inset-bottom))]">
        <div className="flex items-start gap-3.5">
          <div className={`w-11 h-11 shrink-0 rounded-2xl flex items-center justify-center ${danger ? 'bg-rose-500/12 ring-1 ring-rose-500/25' : 'bg-emerald-500/12 ring-1 ring-emerald-500/25'}`}>
            {danger ? <AlertTriangle className="w-5 h-5 text-rose-600" /> : <HelpCircle className="w-5 h-5 text-emerald-700" />}
          </div>
          <div className="flex-1 min-w-0 pt-0.5">
            <h2 className="text-base font-extrabold text-slate-50 leading-snug">{current.title}</h2>
            {current.message && <p className="text-sm text-slate-400 mt-1 leading-relaxed whitespace-pre-line">{current.message}</p>}
          </div>
          <button onClick={() => close(false)} aria-label="Close" className="p-1.5 -mr-1 -mt-1 rounded-lg text-slate-400 hover:text-slate-50 hover:bg-slate-800"><X className="w-4 h-4" /></button>
        </div>
        {current.kind === 'prompt' && (
          <div className="mt-4 space-y-1.5">
            {current.label && <label className="block text-[10px] uppercase tracking-wider font-bold text-slate-500">{current.label}</label>}
            <textarea ref={inputRef} rows={3} value={text} onChange={e => { setText(e.target.value); setErr(''); }} placeholder={current.placeholder}
              onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); close(true); } }}
              className={`w-full rounded-xl bg-slate-950 border outline-none px-3.5 py-3 text-sm text-slate-50 placeholder:text-slate-500 resize-none ${err ? 'border-rose-500' : 'border-slate-700 focus:border-emerald-500'}`} />
            {err && <p className="text-xs text-rose-600">{err}</p>}
          </div>
        )}
        <div className="mt-5 flex flex-col-reverse sm:flex-row sm:justify-end gap-2">
          {!current.hideCancel && <button onClick={() => close(false)} className="px-5 py-3 sm:py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-sm font-bold">{current.cancelText || 'Cancel'}</button>}
          <button onClick={() => close(true)} autoFocus={current.kind === 'confirm'} className={`px-5 py-3 sm:py-2.5 rounded-xl text-white text-sm font-bold ${danger ? 'bg-rose-600 hover:bg-rose-700' : 'bg-emerald-500 hover:bg-emerald-600'}`}>{current.confirmText || 'Confirm'}</button>
        </div>
      </div>
    </div>
  );
};
