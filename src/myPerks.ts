import { useEffect, useState } from 'react';

export interface MyPerks { discount: number; hasPromos: boolean; maxOff: number; note: { id: string; message: string } | null }
let cached: MyPerks = { discount: 0, hasPromos: false, maxOff: 0, note: null };
export const myPerks = () => cached;
export const setPerks = (p: MyPerks) => { cached = p; };

/** Loads discount, promo and banner info for the signed-in customer. */
export function usePerks(load: () => Promise<MyPerks>) {
  const [p, setP] = useState(cached);
  useEffect(() => { load().then(r => { setPerks(r); setP(r); }).catch(() => {}); }, []);
  return p;
}
