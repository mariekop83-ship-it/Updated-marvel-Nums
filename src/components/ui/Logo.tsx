import React from 'react';
import { useConfig } from '../../config';

/** Your Marvelnum "M" logo (public/logo-mark.png). Same size options as before, so every place that shows the logo updates at once. */
export const LogoMark: React.FC<{ size?: number; className?: string }> = ({ size = 36, className = '' }) => {
  const { store } = useConfig();
  // On a reseller's store the mark is the store's initial in the store's colour, so it looks like their own site.
  if (store) {
    return (
      <span
        aria-hidden="true"
        className={`shrink-0 inline-flex items-center justify-center font-extrabold text-white bg-emerald-500 ${className}`}
        style={{ width: size, height: size, borderRadius: Math.round(size * 0.22), fontSize: Math.round(size * 0.5) }}
      >
        {(store.brandName.trim()[0] || '?').toUpperCase()}
      </span>
    );
  }
  return (
  <img
    src="/logo-mark.png"
    alt=""
    width={size}
    height={size}
    draggable={false}
    className={`shrink-0 object-cover ${className}`}
    style={{ width: size, height: size, borderRadius: Math.round(size * 0.22) }}
  />
  );
};

export const Logo: React.FC<{ name: string; size?: number; onDark?: boolean }> = ({ name, size = 34, onDark }) => (
  <span className="inline-flex items-center gap-2.5">
    <LogoMark size={size} />
    <span className={`font-display font-extrabold text-[17px] tracking-tight ${onDark ? 'text-[#fff]' : 'text-slate-50'}`}>{name}</span>
  </span>
);
