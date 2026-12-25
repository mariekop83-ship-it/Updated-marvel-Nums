import React, { useEffect, useRef } from 'react';
import { Check } from 'lucide-react';

/**
 * One step of a step-by-step flow. The open step shows its choices; a finished step folds up into a one-line summary
 * with a Change button; steps not reached yet stay greyed out. When a step opens it scrolls into view, so after a
 * choice the customer is carried straight to the next thing to do.
 */
interface StepProps {
  n: number;
  title: string;
  /** what the customer chose, shown when the step is folded up */
  summary?: React.ReactNode;
  state: 'open' | 'done' | 'wait';
  onChange?: () => void;
  hint?: string;
  children?: React.ReactNode;
}

export const Step: React.FC<StepProps> = ({ n, title, summary, state, onChange, hint, children }) => {
  const ref = useRef<HTMLDivElement>(null);
  const first = useRef(true);
  const prev = useRef(state);
  useEffect(() => {
    // scroll only when this step has just opened because of a choice, not on the first paint
    if (!first.current && prev.current !== 'open' && state === 'open') {
      const t = setTimeout(() => ref.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 80);
      prev.current = state;
      return () => clearTimeout(t);
    }
    first.current = false; prev.current = state;
  }, [state]);

  return (
    <section ref={ref} style={{ scrollMarginTop: 80 }} className={`rounded-2xl border transition-colors ${state === 'open' ? 'bg-slate-900 border-emerald-500/50' : state === 'done' ? 'bg-slate-900 border-slate-800' : 'bg-slate-900/40 border-slate-800/60'}`}>
      <div className="flex items-center gap-3 p-4">
        <span className={`w-7 h-7 shrink-0 rounded-full flex items-center justify-center text-xs font-extrabold ${state === 'done' ? 'bg-emerald-500 text-white' : state === 'open' ? 'bg-emerald-500/20 text-emerald-700 border border-emerald-500/40' : 'bg-slate-800 text-slate-500'}`}>
          {state === 'done' ? <Check className="w-4 h-4" /> : n}
        </span>
        <div className="min-w-0 flex-1">
          <div className={`text-sm font-extrabold ${state === 'wait' ? 'text-slate-500' : 'text-slate-50'}`}>{title}</div>
          {state === 'done' && summary && <div className="text-xs text-emerald-700 font-semibold truncate">{summary}</div>}
          {state === 'open' && hint && <div className="text-[11px] text-slate-400 mt-0.5">{hint}</div>}
        </div>
        {state === 'done' && onChange && <button type="button" onClick={onChange} className="text-xs font-bold text-slate-300 hover:text-slate-50 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 shrink-0">Change</button>}
      </div>
      {state === 'open' && children && <div className="px-4 pb-4 space-y-3">{children}</div>}
    </section>
  );
};
