import React, { useEffect, useState } from 'react';
import { off } from '../myPerks';

const naira = (n: number) => `₦${n.toLocaleString('en-NG', { maximumFractionDigits: 2 })}`;

/** A price. When a discount is running, the old price is crossed out beside the new one. */
export const Price: React.FC<{ value: number }> = ({ value }) => {
  const [, redraw] = useState(0);
  useEffect(() => {
    const f = () => redraw(n => n + 1);
    window.addEventListener('perks', f);
    f();
    return () => window.removeEventListener('perks', f);
  }, []);
  const now = off(value);
  if (now >= value) return <>{naira(value)}</>;
  return (
    <span className="inline-flex flex-wrap items-baseline gap-x-1.5">
      <s className="text-[0.75em] font-medium text-slate-500">{naira(value)}</s>
      <span>{naira(now)}</span>
    </span>
  );
};
