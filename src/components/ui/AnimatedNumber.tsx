import React, { useEffect, useRef, useState } from 'react';

/** Counts smoothly from the old value to the new one (about 600ms). Respects reduced-motion. */
export const AnimatedNumber: React.FC<{ value: number; format?: (n: number) => string }> = ({
  value,
  format = n => Math.round(n).toLocaleString('en-NG')
}) => {
  const [shown, setShown] = useState(value);
  const from = useRef(value);

  useEffect(() => {
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduce || from.current === value) { setShown(value); from.current = value; return; }
    const start = performance.now();
    const a = from.current;
    let raf = 0;
    const tick = (now: number) => {
      const t = Math.min(1, (now - start) / 600);
      const eased = 1 - Math.pow(1 - t, 3);
      setShown(a + (value - a) * eased);
      if (t < 1) raf = requestAnimationFrame(tick);
      else from.current = value;
    };
    raf = requestAnimationFrame(tick);
    return () => { cancelAnimationFrame(raf); from.current = value; };
  }, [value]);

  return <>{format(shown)}</>;
};
