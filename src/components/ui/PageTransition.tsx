import React from 'react';

/**
 * Lightweight page change: the new page simply fades in (CSS only, 150ms).
 * No exit animation and no waiting, so navigation is instant and content is never hidden.
 */
export const PageTransition: React.FC<{ routeKey: string; children: React.ReactNode }> = ({ routeKey, children }) => (
  <div key={routeKey} className="page-enter">{children}</div>
);

/** Kept for compatibility; content is always visible (no scroll-triggered hiding). */
export const Reveal: React.FC<{ children: React.ReactNode; delay?: number; className?: string }> = ({ children, className }) => (
  <div className={className}>{children}</div>
);
