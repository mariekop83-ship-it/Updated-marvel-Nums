import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { BrandLogo } from '../brandLogos';
import { Rocket, Search, History, PlusCircle, Wallet, ChevronLeft, RefreshCw, Loader2, Check, Lock, Link2 } from 'lucide-react';
import { Page, PageHeader, WalletChip, Tabs, BackButton } from './ui/PageKit';
import { confirmDialog, promptDialog } from './ui/Dialogs';
import { Step } from './ui/Steps';
import { api } from '../api/client';
import { BoostCategory, BoostOrderView, BoostService, BoostServerInfo, BoostStatus } from '../types';

const money = (n: number) => `₦${n.toLocaleString('en-NG', { maximumFractionDigits: 2 })}`;

const STATUS: Record<BoostStatus, { label: string; cls: string }> = {
  REVIEW: { label: 'Being confirmed', cls: 'bg-amber-500/15 text-amber-700' },
  PENDING: { label: 'Pending', cls: 'bg-amber-500/15 text-amber-700' },
  IN_PROGRESS: { label: 'In progress', cls: 'bg-sky-500/15 text-sky-700' },
  COMPLETED: { label: 'Completed', cls: 'bg-emerald-500/15 text-emerald-700' },
  PARTIAL: { label: 'Partly delivered', cls: 'bg-orange-500/15 text-orange-700' },
  CANCELED: { label: 'Cancelled', cls: 'bg-slate-800 text-slate-400' }
};
const isRunning = (s: BoostStatus) => s === 'REVIEW' || s === 'PENDING' || s === 'IN_PROGRESS';

interface Props {
  walletBalance: number;
  onOpenFundWallet: () => void;
  onBalanceUpdated: (n: number) => void;
}

export const BoostingView: React.FC<Props> = ({ walletBalance, onOpenFundWallet, onBalanceUpdated }) => {
  const [servers, setServers] = useState<BoostServerInfo[] | null>(null);
  const [server, setServer] = useState<BoostServerInfo | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    api.getBoostServers().then(r => setServers(r.servers)).catch(e => { setError(e.message || 'Could not load.'); setServers([]); });
  }, []);

  const header = <PageHeader icon={Rocket} title="Boosting" subtitle="Followers, likes, views and more. Pay from your wallet." actions={<WalletChip balance={walletBalance} onClick={onOpenFundWallet} />} />;

  if (server) {
    return (
      <Page>
        {header}
        <ServerPanel server={server} walletBalance={walletBalance} onOpenFundWallet={onOpenFundWallet} onBalanceUpdated={onBalanceUpdated} onBack={() => setServer(null)} />
      </Page>
    );
  }

  return (
    <Page>
      {header}
      {error && <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-700">{error}</div>}
      <div>
        <div className="mb-3">
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="text-sm font-extrabold text-slate-50">Choose your server</h2>
            {servers && servers.length > 1 && <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500 text-white">{servers.length} servers available</span>}
          </div>
          <p className="text-xs text-slate-400 mt-0.5">Tap a server to start. Each one has its own services and prices, so if one does not have what you need, come back and try the other.</p>
        </div>
        {servers === null ? <div className="grid grid-cols-1 sm:grid-cols-2 gap-4"><div className="skeleton h-32 rounded-2xl" /><div className="skeleton h-32 rounded-2xl" /></div> : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {servers.map(s => (
              <button
                key={s.id}
                disabled={!s.available}
                onClick={() => setServer(s)}
                className={`text-left p-5 rounded-2xl border transition-colors ${s.available ? 'bg-slate-900 border-slate-800 hover:border-emerald-500/50' : 'bg-slate-900/60 border-slate-800/60 cursor-not-allowed'}`}
              >
                <div className="flex items-center gap-3.5">
                  <div className={`w-14 h-14 rounded-2xl flex items-center justify-center text-xl font-black font-serif ${s.available ? 'bg-emerald-500/12 ring-1 ring-emerald-500/25 text-emerald-700' : 'bg-slate-800 text-slate-500'}`}>{s.numeral}</div>
                  <div className="min-w-0 flex-1">
                    <div className={`text-base font-extrabold ${s.available ? 'text-slate-50' : 'text-slate-400'}`}>{s.name}</div>
                    <div className="text-[11px] text-slate-500">{s.available ? 'New order and order history' : 'Coming soon'}</div>
                  </div>
                  {!s.available && <Lock className="w-4 h-4 text-slate-600" />}
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
    </Page>
  );
};

const ServerPanel: React.FC<Props & { server: BoostServerInfo; onBack: () => void }> = ({ server, walletBalance, onOpenFundWallet, onBalanceUpdated, onBack }) => {
  const [tab, setTab] = useState<'new' | 'history'>('new');
  const [orders, setOrders] = useState<BoostOrderView[] | null>(null);

  const loadOrders = useCallback(async () => {
    try { setOrders((await api.getBoostOrders()).orders); } catch { setOrders(prev => prev ?? []); }
  }, []);
  useEffect(() => { loadOrders(); }, [loadOrders]);
  // keep running orders fresh while the page is open
  const anyRunning = orders?.some(o => isRunning(o.status)) ?? false;
  useEffect(() => {
    if (!anyRunning) return;
    const t = setInterval(loadOrders, 30_000);
    return () => clearInterval(t);
  }, [anyRunning, loadOrders]);

  const mine = (orders || []).filter(o => o.serverId === server.id);
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <BackButton onClick={onBack} label="All servers" />
        <div className="text-sm font-extrabold text-slate-50 inline-flex items-center gap-2"><span className="w-7 h-7 rounded-lg bg-emerald-500/12 text-emerald-700 text-xs font-black font-serif flex items-center justify-center">{server.numeral}</span>{server.name}</div>
      </div>
      <Tabs value={tab} onChange={setTab} items={[{ id: 'new', label: 'New order', icon: PlusCircle }, { id: 'history', label: `History${mine.length ? ` (${mine.length})` : ''}`, icon: History }]} />
      {tab === 'new'
        ? <NewOrder server={server} walletBalance={walletBalance} onOpenFundWallet={onOpenFundWallet} onBalanceUpdated={onBalanceUpdated} onPlaced={() => { loadOrders(); setTab('history'); }} />
        : <HistoryList orders={mine} loading={orders === null} reload={loadOrders} />}
    </div>
  );
};

const input = 'w-full rounded-xl bg-slate-950 border border-slate-700 focus:border-emerald-500 outline-none px-3.5 py-3 text-sm text-slate-50 placeholder:text-slate-500';

const NewOrder: React.FC<{ server: BoostServerInfo; walletBalance: number; onOpenFundWallet: () => void; onBalanceUpdated: (n: number) => void; onPlaced: () => void }> = ({ server, walletBalance, onOpenFundWallet, onBalanceUpdated, onPlaced }) => {
  const [cats, setCats] = useState<BoostCategory[] | null>(null);
  const [error, setError] = useState('');
  const [category, setCategory] = useState('');
  const [query, setQuery] = useState('');
  const [service, setService] = useState<BoostService | null>(null);
  const [link, setLink] = useState('');
  const [qty, setQty] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  useEffect(() => {
    api.getBoostServices(server.id).then(r => { setCats(r.categories); }).catch(e => { setError(e.message || 'Could not load services.'); setCats([]); });
  }, [server.id]);

  const visible = useMemo(() => {
    if (!cats) return [];
    const q = query.trim().toLowerCase();
    if (q) return cats.flatMap(c => c.services.filter(s => s.name.toLowerCase().includes(q) || c.category.toLowerCase().includes(q) || s.id === q).map(s => ({ ...s, category: c.category }))).slice(0, 60);
    return [...(cats.find(c => c.category === category)?.services || [])].sort((a, b) => a.per1000 - b.per1000).map(s => ({ ...s, category }));
  }, [cats, category, query]);

  const quantity = Number(qty);
  const qtyOk = service && Number.isInteger(quantity) && quantity >= service.min && quantity <= service.max;
  const total = service && quantity > 0 ? Math.max(1, Math.ceil(service.per1000 * quantity / 1000 * 100) / 100) : 0;

  const submit = async () => {
    if (!service) return;
    setBusy(true); setMsg('');
    try {
      const r = await api.placeBoostOrder(server.id, { serviceId: service.id, link: link.trim(), quantity });
      onBalanceUpdated(r.newBalance);
      onPlaced();
    } catch (e: any) { setMsg(e.message || 'Could not place the order.'); }
    finally { setBusy(false); }
  };

  if (cats === null) return <div className="skeleton h-64 rounded-2xl" />;
  if (cats.length === 0) return <div className="py-14 text-center text-sm text-slate-500">{error || 'No services are available right now. Please check back soon.'}</div>;

  const searching = query.trim().length > 0;
  // typing in the search box keeps step 1 open and shows matching services right there; picking one jumps to step 3
  const stage: 1 | 2 | 3 = service ? 3 : category ? 2 : 1;
  const goBack = (to: 1 | 2) => { setService(null); setMsg(''); if (to === 1) { setCategory(''); setQuery(''); } };

  const serviceList = (
        <div className="max-h-96 overflow-y-auto -mx-1 px-1 space-y-1.5">
          {visible.length === 0 && <p className="text-xs text-slate-500 py-6 text-center">No services match.</p>}
          {visible.map(s => (
            <button key={s.id} onClick={() => { setService(s); setMsg(''); }} className="w-full text-left px-3.5 py-3 rounded-xl border border-slate-800 bg-slate-950 hover:border-emerald-500/50 transition-colors flex items-start gap-3">
              <BrandLogo name={s.name} category={s.category} size={40} />
              <div className="min-w-0 flex-1">
                {query && <div className="text-[10px] text-slate-500 mb-0.5">{s.category}</div>}
                <div className="text-sm font-semibold text-slate-50 leading-snug">{s.name}</div>
                <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-slate-400">
                  <span className="font-mono font-bold text-emerald-700">{money(s.per1000)} / 1000</span>
                  <span>Min {s.min.toLocaleString()} • Max {s.max.toLocaleString()}</span>
                  {s.refill && <span className="text-sky-700 font-bold">Refill</span>}
                  {s.cancel && <span className="text-slate-300 font-bold">Can cancel</span>}
                </div>
              </div>
            </button>
          ))}
        </div>
  );

  return (
    <div className="space-y-3 max-w-2xl mx-auto">
      <Step n={1} title="What do you want to boost?" state={stage === 1 ? 'open' : 'done'} summary={searching && !category ? `Search: ${query.trim()}` : category} onChange={() => goBack(1)}
        hint="Search for it, or pick a category. Then we take you to the services.">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input value={query} onChange={e => { setQuery(e.target.value); setCategory(''); setService(null); }} placeholder="Search services (for example: instagram followers)" className={input + ' pl-10'} />
        </div>
        {searching ? serviceList : <div className="max-h-80 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-1.5 pr-1">
          {cats.map(c => (
            <button key={c.category} onClick={() => { setCategory(c.category); setQuery(''); setService(null); }} className="text-left px-3.5 py-3 rounded-xl border border-slate-800 bg-slate-950 hover:border-emerald-500/50">
              <div className="text-sm font-semibold text-slate-50 leading-snug">{c.category}</div>
              <div className="text-[11px] text-slate-500 mt-0.5">{c.services.length} services</div>
            </button>
          ))}
        </div>}
      </Step>

      <Step n={2} title="Choose a service" state={stage === 3 ? 'done' : stage === 2 ? 'open' : 'wait'} summary={service?.name} onChange={() => goBack(2)}
        hint="Check the price per 1,000 and the minimum and maximum, then tap the one you want.">
        {serviceList}
      </Step>

      <Step n={3} title="Add your link and quantity" state={stage === 3 ? 'open' : 'wait'} hint="Paste the link or username, enter how many you want, then place the order.">
        {service && (
          <>
            <div>
              <div className="text-[10px] uppercase tracking-wider font-bold text-slate-500 mb-1">Selected</div>
              <div className="text-sm font-extrabold text-slate-50 leading-snug">{service.name}</div>
            </div>
            <div>
              <label className="text-[10px] uppercase tracking-wider font-bold text-slate-500 mb-1 flex items-center gap-1"><Link2 className="w-3 h-3" /> Link or username</label>
              <input value={link} onChange={e => setLink(e.target.value)} placeholder="https://..." className={input} autoCapitalize="none" autoCorrect="off" />
            </div>
            <div>
              <label className="text-[10px] uppercase tracking-wider font-bold text-slate-500 mb-1 block">Quantity ({service.min.toLocaleString()} to {service.max.toLocaleString()})</label>
              <input value={qty} onChange={e => setQty(e.target.value.replace(/\D/g, ''))} inputMode="numeric" className={input} />
            </div>
            <div className="rounded-xl bg-slate-950 border border-slate-800 p-3 text-xs space-y-1.5 text-slate-400">
              <div className="flex justify-between"><span>Total</span><b className="font-mono text-slate-50 text-sm">{money(total)}</b></div>
              <div className="flex justify-between"><span>Your wallet</span><b className={`font-mono ${total > walletBalance ? 'text-rose-700' : 'text-slate-50'}`}>{money(walletBalance)}</b></div>
            </div>
            {msg && <p className="text-xs text-rose-700">{msg}</p>}
            {total > walletBalance ? (
              <button onClick={onOpenFundWallet} className="w-full px-4 py-3 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-sm font-bold">Fund wallet</button>
            ) : (
              <button onClick={submit} disabled={busy || !qtyOk || !link.trim()} className="w-full px-4 py-3 rounded-xl bg-emerald-500 hover:bg-emerald-600 disabled:opacity-50 text-white text-sm font-bold inline-flex items-center justify-center gap-2">
                {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Rocket className="w-4 h-4" />} {busy ? 'Placing order...' : 'Place order'}
              </button>
            )}
            <p className="text-[10px] text-slate-500 leading-relaxed">Make sure the page or profile is public. If an order cannot be fully delivered, the undelivered part is returned to your wallet.</p>
          </>
        )}
      </Step>
    </div>
  );
};

const HistoryList: React.FC<{ orders: BoostOrderView[]; loading: boolean; reload: () => void }> = ({ orders, loading, reload }) => {
  const [busy, setBusy] = useState('');
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  const act = async (id: string, kind: 'refill' | 'cancel') => {
    if (kind === 'cancel' && !(await confirmDialog({ title: 'Cancel this order?', message: 'If it can still be stopped, your money is returned to your wallet.', confirmText: 'Cancel order', cancelText: 'Keep order', tone: 'danger' }))) return;
    setBusy(id + kind); setNote(null);
    try {
      const r = kind === 'refill' ? await api.refillBoostOrder(id) : await api.cancelBoostOrder(id);
      setNote({ ok: true, text: r.message });
      reload();
    } catch (e: any) { setNote({ ok: false, text: e.message || 'Something went wrong.' }); }
    finally { setBusy(''); }
  };

  if (loading) return <div className="skeleton h-40 rounded-2xl" />;
  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <span className="text-xs text-slate-500">{orders.length} order{orders.length === 1 ? '' : 's'}</span>
        <button onClick={reload} className="text-xs font-bold text-slate-400 hover:text-slate-50 inline-flex items-center gap-1.5"><RefreshCw className="w-3.5 h-3.5" /> Refresh</button>
      </div>
      {note && <div className={`rounded-xl px-4 py-3 text-xs border ${note.ok ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700' : 'border-rose-500/30 bg-rose-500/10 text-rose-700'}`}>{note.text}</div>}
      {orders.length === 0 ? <div className="py-14 text-center text-sm text-slate-500">No boost orders yet.</div> : orders.map(o => {
        const st = STATUS[o.status];
        const delivered = o.remains !== null && o.status !== 'PENDING' ? Math.max(0, o.quantity - o.remains) : null;
        return (
          <div key={o.id} className="p-4 rounded-2xl bg-slate-900 border border-slate-800 space-y-3">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="text-sm font-extrabold text-slate-50 leading-snug">{o.serviceName}</div>
                <div className="text-[11px] text-slate-500 font-mono mt-0.5">Order {o.orderNo} • {new Date(o.createdAt).toLocaleString()}</div>
              </div>
              <span className={`shrink-0 text-[10px] font-bold px-2.5 py-1 rounded-full ${st.cls}`}>{st.label}</span>
            </div>
            <div className="text-xs text-slate-400 break-all">{o.link}</div>
            <div className="flex flex-wrap gap-x-5 gap-y-1 text-xs text-slate-400">
              <span>Quantity <b className="font-mono text-slate-50">{o.quantity.toLocaleString()}</b></span>
              {o.startCount !== null && <span>Started at <b className="font-mono text-slate-50">{o.startCount.toLocaleString()}</b></span>}
              {delivered !== null && <span>Delivered <b className="font-mono text-slate-50">{delivered.toLocaleString()}</b></span>}
              <span>Paid <b className="font-mono text-slate-50">{money(o.charge)}</b></span>
              {o.refunded && <span className="text-sky-700 font-bold">Refunded {money(o.refundAmount)}</span>}
            </div>
            {delivered !== null && isRunning(o.status) && (
              <div className="h-1.5 rounded-full bg-slate-800 overflow-hidden"><div className="h-full bg-emerald-500 transition-all" style={{ width: `${Math.min(100, (delivered / o.quantity) * 100)}%` }} /></div>
            )}
            {(o.canRefill || o.canCancel) && (
              <div className="flex gap-2">
                {o.canRefill && <button disabled={!!busy} onClick={() => act(o.id, 'refill')} className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-50 text-xs font-bold inline-flex items-center gap-1.5 disabled:opacity-50">{busy === o.id + 'refill' ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />} Request refill</button>}
                {o.canCancel && <button disabled={!!busy} onClick={() => act(o.id, 'cancel')} className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-50 text-xs font-bold disabled:opacity-50">Cancel order</button>}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
};
