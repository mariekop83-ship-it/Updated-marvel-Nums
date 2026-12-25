import React, { useEffect, useState, useSyncExternalStore } from 'react';
import { Globe } from 'lucide-react';
import { api } from './api/client';

/**
 * Brand logos. The admin adds a name (Facebook, TikTok...) with a logo in the admin panel.
 * Anywhere an item's name or category contains that word, <BrandLogo /> shows the logo.
 * The list loads once and is shared by every screen.
 */
export interface Logo { id: string; keyword: string; url: string; /** only for the one product with exactly this name */ exact?: boolean }

let logos: Logo[] = [];
let loaded = false;
let loading = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach(l => l());

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

export const loadBrandLogos = (force = false) => {
  if (loading || (loaded && !force)) return;
  loading = true;
  api.getBrandLogos()
    .then(r => { logos = r.logos || []; loaded = true; emit(); })
    .catch(() => { loaded = true; })
    .finally(() => { loading = false; });
};
/** Used by the admin screen after adding or deleting, so every screen updates at once. */
export const setBrandLogos = (list: Logo[]) => { logos = list; loaded = true; emit(); };

const subscribe = (cb: () => void) => { listeners.add(cb); return () => { listeners.delete(cb); }; };
const snapshot = () => logos;

export const useBrandLogos = (): Logo[] => {
  useEffect(() => { loadBrandLogos(); }, []);
  return useSyncExternalStore(subscribe, snapshot, snapshot);
};

/** Finds the logo for some text. The longest matching name wins ("Facebook Pro" beats "Facebook"). */
export const findLogo = (list: Logo[], ...texts: (string | undefined)[]): Logo | null => {
  // A logo set for one exact product always wins over a word-based logo.
  const first = norm(texts[0] || '');
  if (first) { const own = list.find(l => l.exact && norm(l.keyword) === first); if (own) return own; }
  const hay = norm(texts.filter(Boolean).join(' | '));
  if (!hay) return null;
  const padded = ` ${hay} `;
  const compact = hay.replace(/ /g, '');
  let best: Logo | null = null; let bestLen = 0;
  for (const l of list) {
    if (l.exact) continue;
    const k = norm(l.keyword);
    if (k.length < 2) continue;
    const hit = padded.includes(` ${k} `) || (k.replace(/ /g, '').length >= 4 && compact.includes(k.replace(/ /g, '')));
    if (hit && k.length > bestLen) { best = l; bestLen = k.length; }
  }
  return best;
};

export const useBrandLogo = (...texts: (string | undefined)[]): string | null => {
  const list = useBrandLogos();
  return findLogo(list, ...texts)?.url || null;
};

/** A square logo tile. Shows a neutral icon until a logo is added for that name. */
export const BrandLogo: React.FC<{ name?: string; category?: string; size?: number; className?: string }> = ({ name, category, size = 56, className = '' }) => {
  const url = useBrandLogo(name, category);
  const [broken, setBroken] = useState(false);
  useEffect(() => { setBroken(false); }, [url]);
  const radius = Math.round(size * 0.25);
  return (
    <div className={`shrink-0 overflow-hidden bg-slate-800 border border-slate-700 flex items-center justify-center ${className}`} style={{ width: size, height: size, borderRadius: radius }}>
      {url && !broken
        ? <img src={url} alt="" loading="lazy" onError={() => setBroken(true)} className="w-full h-full object-cover" />
        : <Globe className="text-emerald-700" style={{ width: size * 0.45, height: size * 0.45 }} />}
    </div>
  );
};
