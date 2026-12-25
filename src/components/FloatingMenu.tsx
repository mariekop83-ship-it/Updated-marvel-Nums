import React, { useEffect, useState } from 'react';
import { LayoutGrid, X, PhoneCall, Wallet, Headphones, Image as ImageIcon, Wrench, Rocket, Store, Layers } from 'lucide-react';
import { navigate, usePath } from '../router';
import { api } from '../api/client';
import { supportUrl } from '../support';
import { useFeatures } from '../features';
import { useMoreItems } from '../moreServices';

interface FloatingMenuProps {
  onOpenFundWallet: () => void;
  activeOrdersCount: number;
}

/**
 * Floating quick-menu for signed-in customers.
 * One round button that fans its tools out as round buttons in circles (arcs), instead of opening a box.
 *
 *   Circle 1 and 2 (closest): the everyday tools (buy number, fund wallet, support, boosting, market...).
 *   Circle 3 and 4 (outside):  everything that lives under "More" (partner program, API docs, airtime...).
 *
 * Distances are worked out so no round button or name ever covers another one.
 * Angles go from straight up (0) to straight left (90). On small screens, circles that would run off the screen
 * are skipped, and whatever does not fit is reachable through the "All" button, which opens the More page.
 */
const BTN = 48; // size of each round button, in px
const MAIN_R = [122, 202];                       // circles for the everyday tools
const MORE_RINGS = [{ r: 282, cap: 6 }, { r: 364, cap: 7 }]; // circles for the More tools

/** n angles spread evenly between lo and hi degrees */
const spread = (n: number, lo: number, hi: number) => n === 1 ? [(lo + hi) / 2] : Array.from({ length: n }, (_, i) => lo + (hi - lo) * i / (n - 1));
const MAIN_ANGLES: Record<number, number[]> = { 3: [8, 45, 82], 5: [5, 27, 49, 71, 90] };
const mainAngles = (n: number) => MAIN_ANGLES[n] || spread(n, n === 2 ? 25 : 8, n === 2 ? 65 : 88);

type Tool = { key: string; icon: React.ElementType; title: string; badge?: number; to?: string; run: () => void; more?: boolean };

export const FloatingMenu: React.FC<FloatingMenuProps> = ({ onOpenFundWallet, activeOrdersCount }) => {
  const [open, setOpen] = useState(false);
  const [vp, setVp] = useState(() => ({ w: typeof window === 'undefined' ? 1200 : window.innerWidth, h: typeof window === 'undefined' ? 900 : window.innerHeight }));
  const path = usePath();
  const feats = useFeatures();
  // The More tools are looked up the first time the menu is opened
  const [wantMore, setWantMore] = useState(false);
  const more = useMoreItems(wantMore);

  useEffect(() => { setOpen(false); }, [path]);
  useEffect(() => { if (open) setWantMore(true); }, [open]);
  useEffect(() => {
    const onResize = () => setVp({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  const openSupport = () => {
    api.getSupportSettings().then(res => {
      const url = supportUrl(res, 'support');
      if (url) window.open(url, '_blank', 'noopener');
    }).catch(() => {});
  };

  const mainTools: Tool[] = ([
    { key: 'buy', icon: PhoneCall, title: 'Buy number', badge: activeOrdersCount, run: () => navigate('/buy') },
    { key: 'fund', icon: Wallet, title: 'Fund wallet', run: onOpenFundWallet },
    { key: 'support', icon: Headphones, title: 'Support', run: openSupport },
    { key: 'boost', icon: Rocket, title: 'Boosting', to: '/boosting', run: () => navigate('/boosting') },
    { key: 'market', icon: Store, title: 'Market', to: '/marketplace', run: () => navigate('/marketplace') },
    { key: 'pics', icon: ImageIcon, title: 'Pictures', to: '/pictures', run: () => navigate('/pictures') },
    { key: 'tools', icon: Wrench, title: 'Tools', to: '/tools', run: () => navigate('/tools') }
  ] as Tool[]).filter(i => !i.to || feats.pageOn(i.to));

  // How far the circles can reach on this screen. The button sits near the bottom right corner.
  const centerFromBottom = vp.w >= 1024 ? 52 : 168;
  const maxR = Math.min(vp.w - 77, vp.h - centerFromBottom - 40);
  const moreRings = MORE_RINGS.filter(r => r.r <= maxR);
  const capacity = moreRings.reduce((s, r) => s + r.cap, 0);

  // Partner program and API docs go first so they are always inside the circles
  const rank = (to: string) => to.startsWith('/partner') ? 0 : 1;
  const moreSorted = [...more.items].sort((a, b) => rank(a.to) - rank(b.to));
  const allBtn: Tool = { key: 'all', icon: Layers, title: 'All', run: () => navigate('/more'), more: true };
  let moreTools: Tool[] = moreSorted.map(m => ({ key: m.to, icon: m.icon, title: m.short, run: () => navigate(m.to), more: true }));
  if (moreRings.length === 0) {
    // Small screen: one "More" button in the everyday circle instead
    mainTools.push({ ...allBtn, title: 'More', more: false });
    moreTools = [];
  } else if (moreTools.length > capacity) moreTools = [...moreTools.slice(0, capacity - 1), allBtn];
  else if (moreTools.length > 0) moreTools = [...moreTools];

  // Work out where every button goes
  const placed: { tool: Tool; x: number; y: number }[] = [];
  const put = (tools: Tool[], r: number, angles: number[]) => tools.forEach((tool, i) => {
    const a = angles[i] * Math.PI / 180;
    placed.push({ tool, x: -r * Math.sin(a), y: -r * Math.cos(a) });
  });
  const ring1 = mainTools.slice(0, 3), ring2 = mainTools.slice(3, 8);
  put(ring1, MAIN_R[0], mainAngles(ring1.length));
  if (ring2.length) put(ring2, MAIN_R[1], mainAngles(ring2.length));
  let left = moreTools;
  for (const ring of moreRings) {
    if (!left.length) break;
    const chunk = left.slice(0, ring.cap);
    left = left.slice(ring.cap);
    put(chunk, ring.r, spread(chunk.length, 6, 90));
  }

  return (
    <>
      {open && (
        <div
          onClick={() => setOpen(false)}
          className="fixed inset-0 z-30 bg-slate-50/25 backdrop-blur-[2px] dialog-fade"
          aria-hidden="true"
        />
      )}
      <div className="fixed right-4 sm:right-6 bottom-[8.75rem] lg:bottom-6 z-40 w-14 h-14">
        {placed.map(({ tool, x, y }, i) => (
          <div
            key={tool.key}
            role="menu"
            aria-label="Quick menu"
            className="absolute flex flex-col items-center"
            style={{
              left: `calc(50% - ${BTN / 2}px)`,
              top: `calc(50% - ${BTN / 2}px)`,
              width: BTN,
              transform: open ? `translate(${x}px, ${y}px) scale(1)` : 'translate(0px, 0px) scale(0.2)',
              opacity: open ? 1 : 0,
              pointerEvents: open ? 'auto' : 'none',
              transition: 'transform 320ms cubic-bezier(.34,1.56,.64,1), opacity 200ms ease',
              transitionDelay: open ? `${i * 30}ms` : '0ms'
            }}
          >
            <button
              role="menuitem"
              tabIndex={open ? 0 : -1}
              onClick={() => { setOpen(false); tool.run(); }}
              aria-label={tool.title}
              style={{ width: BTN, height: BTN }}
              className={`relative rounded-full ring-1 shadow-lg shadow-slate-900/25 flex items-center justify-center active:scale-90 hover:bg-emerald-500 hover:text-white ${tool.more ? 'bg-emerald-500/10 text-emerald-700 ring-emerald-500/40' : 'bg-slate-900 text-emerald-600 ring-slate-700'}`}
            >
              <tool.icon className="w-5 h-5" />
              {tool.badge ? (
                <span className="absolute -top-1 -right-1 min-w-5 h-5 px-1 rounded-full bg-amber-400 text-slate-50 text-[11px] font-bold flex items-center justify-center ring-2 ring-slate-900">{tool.badge}</span>
              ) : null}
            </button>
            <span className="relative z-10 mt-1 px-2 py-0.5 rounded-full bg-slate-50 text-white text-[10px] font-semibold whitespace-nowrap shadow">{tool.title}</span>
          </div>
        ))}

        <button
          onClick={() => setOpen(o => !o)}
          aria-expanded={open}
          aria-label={open ? 'Close quick menu' : 'Open quick menu'}
          className="relative w-14 h-14 rounded-full bg-emerald-500 hover:bg-emerald-600 text-white shadow-xl shadow-emerald-500/30 flex items-center justify-center"
        >
          <span className="transition-transform duration-300" style={{ transform: open ? 'rotate(90deg)' : 'rotate(0deg)' }}>
            {open ? <X className="w-6 h-6" /> : <LayoutGrid className="w-6 h-6" />}
          </span>
          {!open && activeOrdersCount > 0 && <span className="absolute top-0 right-0 w-4 h-4 rounded-full bg-amber-400 ring-2 ring-slate-950" />}
        </button>
      </div>
    </>
  );
};
