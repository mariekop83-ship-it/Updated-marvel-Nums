import { off } from '../myPerks';
import { Price } from './Price';
import { myPerks } from '../myPerks';
import React, { useCallback, useEffect, useState } from 'react';
import { Image as ImageIcon, Wrench, ShoppingBag, Check, Copy, ExternalLink, X, PlayCircle, Package, Loader2, Wallet, BookOpen } from 'lucide-react';
import { Page, PageHeader, WalletChip, Tabs, EmptyState, useModalBehavior } from './ui/PageKit';
import { api } from '../api/client';
import { ShopCategory, ShopProduct, ShopPurchase } from '../types';

const COPY: Record<ShopCategory, { title: string; sub: string; icon: React.ElementType; empty: string }> = {
  picture: { title: 'Working Pictures', sub: 'Ready-to-use pictures and resources. Pay from your wallet and get access at once.', icon: ImageIcon, empty: 'No working pictures are available yet. Please check back soon.' },
  tool: { title: 'Tools', sub: 'Useful tools with step-by-step tutorials. Pay from your wallet and get access at once.', icon: Wrench, empty: 'No tools are available yet. Please check back soon.' }
};

const money = (n: number) => `₦${n.toLocaleString('en-NG', { maximumFractionDigits: 2 })}`;
const isOnlyUrl = (t: string) => /^https?:\/\/\S+$/i.test(t.trim());

/** Turns a tutorial link into something we can show: an embedded player, a video file, or a plain link. */
function tutorialKind(url: string): { kind: 'embed' | 'video' | 'link'; src: string } {
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^www\./, '');
    if (host === 'youtu.be') return { kind: 'embed', src: `https://www.youtube.com/embed/${encodeURIComponent(u.pathname.slice(1))}` };
    if (host.endsWith('youtube.com')) {
      const id = u.searchParams.get('v') || (/^\/(embed|shorts|live)\/([\w-]+)/.exec(u.pathname)?.[2] ?? '');
      if (id) return { kind: 'embed', src: `https://www.youtube.com/embed/${encodeURIComponent(id)}` };
    }
    if (host === 'vimeo.com' && /^\/\d+/.test(u.pathname)) return { kind: 'embed', src: `https://player.vimeo.com/video/${u.pathname.slice(1).split('/')[0]}` };
    if (/\.(mp4|webm|mov|m4v)(\?|#|$)/i.test(u.pathname + u.search)) return { kind: 'video', src: url };
  } catch { /* not a valid URL: shown as a link */ }
  return { kind: 'link', src: url };
}

/** Big photo for Working Pictures: shown whole (never cropped) so the person in it can be seen; tap to enlarge. */
const Photo: React.FC<{ src: string; name: string; onOpen?: () => void }> = ({ src, name, onOpen }) => {
  const [bad, setBad] = useState(false);
  if (!src || bad) return <Logo src="" name={name} size="w-full h-48" />;
  return (
    <button type="button" onClick={onOpen} aria-label={`View ${name} picture`} className="block w-full rounded-xl bg-slate-950 border border-slate-800 overflow-hidden cursor-zoom-in">
      <img src={src} alt={name} loading="lazy" onError={() => setBad(true)} className="w-full h-64 sm:h-72 object-contain" />
    </button>
  );
};

const Logo: React.FC<{ src: string; name: string; size?: string; whole?: boolean }> = ({ src, name, size = 'w-14 h-14', whole }) => {
  const [bad, setBad] = useState(false);
  return src && !bad ? (
    <img src={src} alt="" loading="lazy" onError={() => setBad(true)} className={`${size} rounded-2xl ${whole ? 'object-contain p-1.5' : 'object-cover'} bg-slate-800 border border-slate-700 shrink-0`} />
  ) : (
    <div className={`${size} rounded-2xl bg-emerald-500/12 ring-1 ring-emerald-500/25 flex items-center justify-center text-lg font-extrabold text-emerald-700 shrink-0`}>
      {name.trim().charAt(0).toUpperCase() || '?'}
    </div>
  );
};

/** The access details and tutorial. Only ever rendered for something the customer bought. */
const Access: React.FC<{ p: ShopPurchase }> = ({ p }) => {
  const [copied, setCopied] = useState(false);
  const t = p.tutorialUrl ? tutorialKind(p.tutorialUrl) : null;
  const copy = () => { navigator.clipboard?.writeText(p.credentials); setCopied(true); setTimeout(() => setCopied(false), 1800); };
  return (
    <div className="space-y-4">
      <div>
        <div className="text-[10px] uppercase tracking-wider font-bold text-slate-500 mb-1.5">Your access</div>
        {p.credentials ? (
          <div className="rounded-xl bg-slate-950 border border-slate-700 p-3.5 space-y-2.5">
            {isOnlyUrl(p.credentials) ? (
              <a href={p.credentials.trim()} target="_blank" rel="noopener noreferrer" className="text-sm font-semibold text-emerald-700 underline underline-offset-2 break-all inline-flex items-start gap-1.5">
                <ExternalLink className="w-4 h-4 mt-0.5 shrink-0" /> {p.credentials.trim()}
              </a>
            ) : (
              <pre className="whitespace-pre-wrap break-words text-sm font-mono text-slate-50 max-h-72 overflow-y-auto select-text">{p.credentials}</pre>
            )}
            <button onClick={copy} className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold inline-flex items-center gap-1.5">
              {copied ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />} {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
        ) : <p className="text-xs text-slate-500">The seller has not added the access details yet. Please contact support.</p>}
      </div>

      {(t || p.tutorialNote) && (
        <div>
          <div className="text-[10px] uppercase tracking-wider font-bold text-slate-500 mb-1.5 flex items-center gap-1.5"><BookOpen className="w-3.5 h-3.5" /> Tutorial</div>
          <div className="space-y-2.5">
            {t?.kind === 'embed' && (
              <div className="aspect-video rounded-xl overflow-hidden border border-slate-700 bg-black">
                <iframe src={t.src} title={`${p.name} tutorial`} className="w-full h-full" allow="accelerometer; encrypted-media; fullscreen; picture-in-picture" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" />
              </div>
            )}
            {t?.kind === 'video' && <video src={t.src} controls preload="metadata" className="w-full rounded-xl border border-slate-700 bg-black max-h-80" />}
            {t?.kind === 'link' && (
              <a href={t.src} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-50 text-xs font-bold">
                <PlayCircle className="w-4 h-4 text-emerald-700" /> Open tutorial
              </a>
            )}
            {p.tutorialNote && <p className="text-xs text-slate-300 whitespace-pre-wrap leading-relaxed">{p.tutorialNote}</p>}
          </div>
        </div>
      )}
    </div>
  );
};

const Modal: React.FC<{ onClose: () => void; children: React.ReactNode; title: string }> = ({ onClose, children, title }) => {
  useModalBehavior(onClose);
  return (
  <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-950/70 backdrop-blur-sm" onClick={onClose} role="dialog" aria-modal="true" aria-label={title}>
    <div className="w-full sm:max-w-lg max-h-[92vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-slate-900 border border-slate-800 shadow-2xl p-5 sm:p-6" onClick={e => e.stopPropagation()}>
      <div className="flex items-center justify-between mb-4">
        <h3 className="text-base font-extrabold text-slate-50">{title}</h3>
        <button onClick={onClose} aria-label="Close" className="p-1.5 rounded-lg text-slate-400 hover:text-slate-50 hover:bg-slate-800"><X className="w-4 h-4" /></button>
      </div>
      {children}
    </div>
  </div>
  );
};

interface ShopViewProps {
  category: ShopCategory;
  walletBalance: number;
  onOpenFundWallet: () => void;
  onBalanceUpdated: (n: number) => void;
}

export const ShopView: React.FC<ShopViewProps> = ({ category, walletBalance, onOpenFundWallet, onBalanceUpdated }) => {
  const copy = COPY[category];
  const [tab, setTab] = useState<'browse' | 'mine'>('browse');
  const [products, setProducts] = useState<ShopProduct[] | null>(null);
  const [mine, setMine] = useState<ShopPurchase[]>([]);
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState<ShopProduct | null>(null);
  const [zoom, setZoom] = useState<{ src: string; name: string } | null>(null);
  const [buying, setBuying] = useState(false);
  const [buyError, setBuyError] = useState('');
  const [opened, setOpened] = useState<ShopPurchase | null>(null);

  const load = useCallback(async () => {
    try {
      const [p, m] = await Promise.all([api.getProducts(category), api.getMyPurchases()]);
      setProducts(p.products);
      setMine(m.purchases.filter(x => x.category === category));
      setError('');
    } catch (e: any) { setError(e.message || 'Could not load this page.'); setProducts(prev => prev ?? []); }
  }, [category]);

  useEffect(() => { setProducts(null); setTab('browse'); load(); }, [load]);

  const openMine = (productId: string) => {
    const found = mine.find(x => x.productId === productId);
    if (found) setOpened(found);
  };

  const buy = async () => {
    if (!confirm) return;
    setBuying(true); setBuyError('');
    try {
      const r = await api.buyProduct(confirm.id);
      onBalanceUpdated(r.newBalance);
      setConfirm(null);
      setOpened(r.purchase);
      await load();
    } catch (e: any) { setBuyError(e.message || 'Purchase failed.'); load(); }
    finally { setBuying(false); }
  };

  const Icon = copy.icon;
  return (
    <Page>
      <PageHeader icon={Icon} title={copy.title} subtitle={copy.sub} actions={<WalletChip balance={walletBalance} onClick={onOpenFundWallet} />} />
      <Tabs value={tab} onChange={setTab} items={[{ id: 'browse', label: 'Browse' }, { id: 'mine', label: `My purchases${mine.length ? ` (${mine.length})` : ''}` }]} />

      {error && <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-700">{error}</div>}

      {products === null ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">{[0, 1, 2, 3].map(i => <div key={i} className="skeleton h-40 rounded-2xl" />)}</div>
      ) : tab === 'browse' ? (
        products.length === 0 ? (
          <EmptyState icon={Package} title="Nothing here yet" text={copy.empty} />
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {products.map(p => (
              <div key={p.id} className="p-5 rounded-2xl bg-slate-900 border border-slate-800/80 hover:border-slate-700 transition-colors flex flex-col gap-4">
                {category === 'picture' && <Photo src={p.logoUrl} name={p.name} onOpen={() => p.logoUrl && setZoom({ src: p.logoUrl, name: p.name })} />}
                <div className="flex items-start gap-3.5">
                  {category !== 'picture' && <Logo src={p.logoUrl} name={p.name} size="w-24 h-24" whole />}
                  <div className="min-w-0 flex-1">
                    <div className="text-base font-extrabold text-slate-50 leading-tight break-words">{p.name}</div>
                    <div className="mt-1 flex flex-wrap items-center gap-1.5">
                      <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${p.soldOut ? 'bg-rose-500/15 text-rose-700' : p.remaining !== null ? 'bg-amber-500/15 text-amber-700' : 'bg-emerald-500/15 text-emerald-700'}`}>
                        {p.soldOut ? 'Sold out' : p.remaining !== null ? `${p.remaining} left` : 'Unlimited stock'}
                      </span>
                      {p.owned && <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-sky-500/15 text-sky-700">You own this</span>}
                    </div>
                  </div>
                </div>
                {p.description && <p className="text-xs text-slate-400 leading-relaxed whitespace-pre-wrap line-clamp-4">{p.description}</p>}
                <div className="mt-auto flex items-center justify-between gap-3">
                  <div className="text-lg font-black font-mono text-slate-50"><Price value={p.price} /></div>
                  {p.owned ? (
                    <button onClick={() => openMine(p.id)} className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-50 text-xs font-bold">View access</button>
                  ) : (
                    <button disabled={p.soldOut} onClick={() => { setBuyError(''); setConfirm(p); }} className="px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 disabled:bg-slate-800 disabled:text-slate-500 text-white text-xs font-bold inline-flex items-center gap-1.5">
                      <ShoppingBag className="w-3.5 h-3.5" /> {p.soldOut ? 'Sold out' : 'Buy now'}
                    </button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )
      ) : mine.length === 0 ? (
        <EmptyState icon={Package} title="No purchases yet" text="Things you buy here will appear in this list." />
      ) : (
        <div className="space-y-3">
          {mine.map(m => (
            <button key={m.id} onClick={() => setOpened(m)} className="w-full text-left p-4 rounded-2xl bg-slate-900 border border-slate-800/80 hover:border-slate-700 flex items-center gap-3.5">
              <Logo src={m.logoUrl} name={m.name} size={m.category === 'picture' ? 'w-12 h-12' : 'w-16 h-16'} whole={m.category !== 'picture'} />
              <div className="flex-1 min-w-0">
                <div className="text-sm font-extrabold text-slate-50 truncate">{m.name}</div>
                <div className="text-[11px] text-slate-500 font-mono">Order {m.orderNo} • {new Date(m.createdAt).toLocaleDateString()}</div>
              </div>
              <span className="text-xs font-bold text-emerald-700">Open</span>
            </button>
          ))}
        </div>
      )}

      {zoom && (
        <Modal onClose={() => setZoom(null)} title={zoom.name}>
          <img src={zoom.src} alt={zoom.name} className="w-full max-h-[70vh] object-contain rounded-xl bg-slate-950" />
        </Modal>
      )}

      {confirm && (
        <Modal onClose={() => !buying && setConfirm(null)} title="Confirm purchase">
          <div className="flex items-center gap-3.5 mb-4">
            <Logo src={confirm.logoUrl} name={confirm.name} size={category === 'picture' ? 'w-14 h-14' : 'w-20 h-20'} whole={category !== 'picture'} />
            <div className="min-w-0"><div className="text-sm font-extrabold text-slate-50 break-words">{confirm.name}</div><div className="text-lg font-black font-mono text-slate-50"><Price value={confirm.price} /></div></div>
          </div>
          <div className="rounded-xl bg-slate-950 border border-slate-800 p-3 text-xs space-y-1.5 text-slate-400">
            <div className="flex justify-between"><span>Your wallet</span><b className="font-mono text-slate-50">{money(walletBalance)}</b></div>
            <div className="flex justify-between"><span>After purchase</span><b className={`font-mono ${walletBalance + myPerks().maxOff < confirm.price ? 'text-rose-700' : 'text-slate-50'}`}>{money(Math.max(0, walletBalance - off(confirm.price)))}</b></div>
          </div>
          {buyError && <p className="mt-3 text-xs text-rose-700">{buyError}</p>}
          <div className="mt-4 flex gap-2">
            {walletBalance + myPerks().maxOff < confirm.price ? (
              <button onClick={() => { setConfirm(null); onOpenFundWallet(); }} className="flex-1 px-4 py-3 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-sm font-bold">Fund wallet</button>
            ) : (
              <button onClick={buy} disabled={buying} className="flex-1 px-4 py-3 rounded-xl bg-emerald-500 hover:bg-emerald-600 disabled:opacity-60 text-white text-sm font-bold inline-flex items-center justify-center gap-2">
                {buying && <Loader2 className="w-4 h-4 animate-spin" />} {buying ? 'Processing...' : `Pay ${money(off(confirm.price))}`}
              </button>
            )}
            <button onClick={() => setConfirm(null)} disabled={buying} className="px-4 py-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-sm font-bold">Cancel</button>
          </div>
        </Modal>
      )}

      {opened && (
        <Modal onClose={() => setOpened(null)} title={opened.name}>
          <div className="flex items-center gap-3.5 mb-4">
            <Logo src={opened.logoUrl} name={opened.name} size={category === 'picture' ? 'w-14 h-14' : 'w-20 h-20'} whole={category !== 'picture'} />
            <div className="min-w-0"><div className="text-[11px] text-emerald-700 font-bold">Purchased</div><div className="text-[11px] text-slate-500 font-mono">Order {opened.orderNo}</div></div>
          </div>
          {opened.description && <p className="text-xs text-slate-400 whitespace-pre-wrap mb-4 leading-relaxed">{opened.description}</p>}
          <Access p={opened} />
        </Modal>
      )}
    </Page>
  );
};

/** Boosting is on the way: this page holds its place in the menu. */
export const BoostingSoon: React.FC = () => (
  <div className="max-w-xl mx-auto py-16 text-center space-y-3">
    <div className="w-14 h-14 mx-auto rounded-2xl bg-emerald-500/12 ring-1 ring-emerald-500/25 flex items-center justify-center"><Package className="w-7 h-7 text-emerald-700" /></div>
    <h1 className="text-2xl font-extrabold text-slate-50">Boosting is coming soon</h1>
    <p className="text-sm text-slate-400">Social media boosting is being set up. We will announce it here and in your notifications as soon as it is live.</p>
  </div>
);
