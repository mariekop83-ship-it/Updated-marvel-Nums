import { useEffect, useState } from 'react';

export interface MyPerks { discount: number; hasPromos: boolean; maxOff: number; note: { id: string; message: string } | null }
let cached: MyPerks = { discount: 0, hasPromos: false, maxOff: 0, note: null };
export const myPerks = () => cached;
export const setPerks = (p: MyPerks) => { cached = p; window.dispatchEvent(new Event('perks')); };

/** Loads discount, promo and banner info for the signed-in customer. */
export function usePerks(load: () => Promise<MyPerks>) {
  const [p, setP] = useState(cached);
  useEffect(() => { load().then(r => { setPerks(r); setP(r); }).catch(() => {}); }, []);
  return p;
}

/** What the customer pays after the store discount (same rule as the server). */
const SALE_PAGES = /^\/(marketplace|pictures|tools)(\/|$)/;
export const off = (price: number) => !SALE_PAGES.test(window.location.pathname) ? price : Math.min(price, Math.max(1, Math.round((price - myPerks().discount) * 100) / 100));
