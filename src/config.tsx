import React, { createContext, useContext, useEffect, useState } from 'react';
import { api } from './api/client';

/** A reseller's store (set when the visitor is on name.yourdomain.com). */
export interface StoreInfo { username: string; brandName: string; color: string; whatsapp: string; telegram: string }

export interface AppConfig {
  brandName: string;
  googleClientId: string;
  adminPath: string;
  store: StoreInfo | null;
  /** Admin switches for the partner program and the API. Off = hidden everywhere. */
  partner: { reseller: boolean; api: boolean };
}

/** Makes the admin address forgiving: accepts "panel-x", "/panel-x/", " /panel-x " or a full link, and always returns "/panel-x". */
const cleanAdminPath = (raw: string): string => {
  let v = (raw || '').trim().replace(/^["']|["']$/g, '');
  v = v.replace(/^https?:\/\/[^/]+/i, '').split(/[?#]/)[0];
  v = '/' + v.replace(/^\/+/, '').replace(/\/+$/, '');
  return v === '/' ? '/staff-portal' : v;
};

const DEFAULT: AppConfig = { brandName: 'Marvel Nums', googleClientId: '', adminPath: '/staff-portal', store: null, partner: { reseller: false, api: false } };
const ConfigContext = createContext<AppConfig>(DEFAULT);

export const useConfig = () => useContext(ConfigContext);

// ---- Store colours: every screen uses the "emerald" palette, so a store just swaps those shades.
const mix = (rgb: number[], to: number, t: number) => rgb.map(c => Math.round(c + (to - c) * t));
const hex = (rgb: number[]) => '#' + rgb.map(c => c.toString(16).padStart(2, '0')).join('');
const SHADES: Record<string, [number, number]> = { 50: [255, 0.93], 100: [255, 0.86], 200: [255, 0.72], 300: [255, 0.55], 400: [255, 0.3], 600: [0, 0.15], 700: [0, 0.3], 800: [0, 0.45], 900: [0, 0.62], 950: [0, 0.72] };
export function applyBrandColor(color: string | null) {
  const root = document.documentElement.style;
  const all = ['50', '100', '200', '300', '400', '500', '600', '700', '800', '900', '950'];
  if (!color || !/^#[0-9a-fA-F]{6}$/.test(color)) { all.forEach(s => root.removeProperty(`--color-emerald-${s}`)); return; }
  const base = [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16));
  root.setProperty('--color-emerald-500', hex(base));
  for (const [shade, [to, t]] of Object.entries(SHADES)) root.setProperty(`--color-emerald-${shade}`, hex(mix(base, to, t)));
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', color);
}

export const ConfigProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [config, setConfig] = useState<AppConfig>(DEFAULT);

  useEffect(() => {
    api.getConfig()
      .then((c: any) => {
        const store: StoreInfo | null = c.store || null;
        setConfig({ brandName: c.brandName, googleClientId: c.googleClientId, adminPath: cleanAdminPath(c.adminPath), store, partner: { reseller: !!c.partner?.reseller, api: !!c.partner?.api } });
        applyBrandColor(store ? store.color : null);
      })
      .catch(() => { /* keep defaults */ });
  }, []);

  return <ConfigContext.Provider value={config}>{children}</ConfigContext.Provider>;
};
