import { useEffect, useState } from 'react';
import { x } from './api/addons';

/** Which customer features the admin switched off (loaded once, refreshed whenever a screen asks again). */
export interface FeatureFlags { off: string[]; hideOutOfStock: boolean }
const NONE: FeatureFlags = { off: [], hideOutOfStock: false };
let cached: FeatureFlags = NONE;
const listeners = new Set<(f: FeatureFlags) => void>();

export const refreshFeatures = () => x.get<FeatureFlags>('/api/features').then(f => { cached = { off: f.off || [], hideOutOfStock: !!f.hideOutOfStock }; listeners.forEach(l => l(cached)); }).catch(() => {});

export function useFeatures() {
  const [f, setF] = useState<FeatureFlags>(cached);
  useEffect(() => { listeners.add(setF); refreshFeatures(); return () => { listeners.delete(setF); }; }, []);
  const on = (key: string) => !f.off.includes(key);
  const anyOn = (...keys: string[]) => keys.some(on);
  /** true when this menu page should be shown (every feature behind it is not switched off) */
  const pageOn = (to: string) =>
    to === '/marketplace' ? anyOn('mk1', 'mk2', 'mk3', 'mk4', 'manual')
    : to === '/boosting' ? anyOn('boost1', 'boost2')
    : to === '/pictures' ? on('picture')
    : to === '/tools' ? on('tool')
    : true;
  return { ...f, on, pageOn };
}
