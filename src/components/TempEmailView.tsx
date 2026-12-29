import { myPerks } from '../myPerks';
import React, { useCallback, useEffect, useState } from 'react';
import { Mail, Loader2, RefreshCw, X, Inbox, ShoppingCart } from 'lucide-react';
import { Page, PageHeader, WalletChip, Tabs, BackButton, EmptyState, FocusCard, Chips } from './ui/PageKit';
import { Select } from './ui/Select';
import { confirmDialog } from './ui/Dialogs';
import { api } from '../api/client';
import { money, newRef, CopyButton, StatusPill, usePolling, ErrorNote, InfoNote } from './smsShared';

interface Props { walletBalance: number; onOpenFundWallet: () => void; onBalanceUpdated: (n: number) => void }
interface EmailOrder { id: string; email: string; service: string; domain: string; site: string; price: number; status: string; code: string | null; createdAt: number; canCancel: boolean }
interface Item { id: string; name: string; price: number; count: number }

/** Temp Email: an email address that receives your verification code. */
export const TempEmailView: React.FC<Props> = ({ walletBalance, onOpenFundWallet, onBalanceUpdated }) => {
  const [tab, setTab] = useState<'buy' | 'mine'>('buy');
  const [orders, setOrders] = useState<EmailOrder[] | null>(null);
  const load = useCallback(() => { api.sms.get<EmailOrder[]>('/email/orders').then(setOrders).catch(() => setOrders([])); }, []);
  useEffect(() => { load(); }, [load]);
  return (
    <Page narrow>
      <PageHeader icon={Mail} title="Temp Email" subtitle="A disposable email address that receives your verification code." actions={<WalletChip balance={walletBalance} onClick={onOpenFundWallet} />} />
      <Tabs fill value={tab} onChange={setTab} items={[{ id: 'buy', label: 'Get an email', icon: ShoppingCart }, { id: 'mine', label: 'My emails', icon: Inbox }]} />
      {tab === 'buy'
        ? <Buy walletBalance={walletBalance} onOpenFundWallet={onOpenFundWallet} onBalanceUpdated={onBalanceUpdated} onBought={() => { load(); setTab('mine'); }} />
        : orders === null ? <div className="skeleton h-40 rounded-2xl" /> : !orders.length ? <EmptyState icon={Inbox} title="No emails yet" text="Emails you get will appear here with their codes." /> : <div className="space-y-3">{orders.map(o => <EmailCard key={o.id} initial={o} onChanged={load} />)}</div>}
    </Page>
  );
};

const Buy: React.FC<Props & { onBought: () => void }> = ({ walletBalance, onOpenFundWallet, onBalanceUpdated, onBought }) => {
  const [opts, setOpts] = useState<{ domains1: string[]; sites: string[] } | null>(null);
  const [server, setServer] = useState<'1' | '2'>('1');
  const [domain, setDomain] = useState(''); const [site, setSite] = useState('');
  const [items, setItems] = useState<Item[] | null>(null);
  const [pick, setPick] = useState<Item | null>(null);
  const [error, setError] = useState(''); const [info, setInfo] = useState('');
  const [busy, setBusy] = useState(false); const [ref, setRef] = useState(newRef());

  useEffect(() => { api.sms.get<NonNullable<typeof opts>>('/email/options').then(o => { setOpts(o); setDomain(o.domains1[0] || ''); setSite(o.sites[0] || ''); }).catch(e => setError(e.message)); }, []);
  useEffect(() => {
    setItems(null); setPick(null); setError('');
    if (!opts) return;
    const key = server === '1' ? domain : site;
    if (!key) return;
    const qs = server === '1' ? `server=1&domain=${encodeURIComponent(domain)}` : `server=2&site=${encodeURIComponent(site)}`;
    api.sms.get<Item[]>(`/email/services?${qs}`).then(setItems).catch(e => { setError(e.message); setItems([]); });
  }, [server, domain, site, opts]);

  const buy = async () => {
    if (!pick) return;
    setBusy(true); setError(''); setInfo('');
    try {
      const r = await api.sms.post<any>('/email/buy', server === '1' ? { server: 1, serviceId: pick.id, domain, clientRef: ref } : { server: 2, domain: pick.id, site, clientRef: ref });
      if (r.pending) { setInfo(r.message); setBusy(false); return; }
      if (typeof r.balance === 'number') onBalanceUpdated(r.balance);
      setRef(newRef()); setPick(null); onBought();
    } catch (e: any) { setError(e.message || 'Could not buy this email.'); setRef(newRef()); }
    setBusy(false);
  };

  if (pick) {
    const short = walletBalance + myPerks().maxOff < pick.price;
    return (
      <FocusCard>
        <BackButton onClick={() => setPick(null)} />
        <h2 className="text-lg font-extrabold text-slate-50">{pick.name}</h2>
        <div className="flex items-center justify-between p-4 rounded-2xl bg-slate-950 border border-slate-800"><span className="text-xs text-slate-400">Price</span><span className="text-xl font-black font-mono text-emerald-700">{money(pick.price)}</span></div>
        <p className="text-xs text-slate-400">If no code arrives, you can cancel and the money returns to your wallet.</p>
        <ErrorNote text={error} /><InfoNote text={info} />
        {short ? <button onClick={onOpenFundWallet} className="w-full py-3 rounded-xl bg-amber-500 text-white text-sm font-bold">Fund wallet (you have {money(walletBalance)})</button>
          : <button onClick={buy} disabled={busy} className="w-full py-3 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-sm font-bold disabled:opacity-60 inline-flex items-center justify-center gap-2">{busy && <Loader2 className="w-4 h-4 animate-spin" />}{busy ? 'Getting your email…' : `Get email for ${money(pick.price)}`}</button>}
      </FocusCard>
    );
  }

  return (
    <div className="space-y-4">
      <Chips value={server} onChange={setServer} items={[{ id: '1', label: 'Server 1' }, { id: '2', label: 'Server 2' }]} />
      {opts && (server === '1'
        ? <div><label className="block text-[10px] uppercase tracking-wider font-bold text-slate-500 mb-1">Mail domain</label><Select value={domain} onChange={setDomain} options={opts.domains1.map(d => ({ value: d, label: d }))} /></div>
        : <div><label className="block text-[10px] uppercase tracking-wider font-bold text-slate-500 mb-1">Website the code comes from</label><Select value={site} onChange={setSite} options={opts.sites.map(d => ({ value: d, label: d }))} searchable /></div>)}
      <ErrorNote text={error} />
      {items === null ? <div className="skeleton h-32 rounded-2xl" /> : items.length === 0 ? <EmptyState icon={Mail} title="Nothing available" text="Try another domain, website or server." /> : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {items.map(i => (
            <button key={i.id} disabled={i.count <= 0} onClick={() => setPick(i)} className="flex items-center justify-between gap-3 p-4 rounded-2xl bg-slate-900 border border-slate-800 hover:border-emerald-500/40 text-left disabled:opacity-50">
              <span className="min-w-0"><span className="block text-sm font-bold text-slate-50 truncate">{i.name}</span><span className="block text-[11px] text-slate-400">{i.count > 0 ? `${i.count.toLocaleString()} in stock` : 'Out of stock'}</span></span>
              <span className="text-sm font-black font-mono text-emerald-700 shrink-0">{money(i.price)}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
};

const EmailCard: React.FC<{ initial: EmailOrder; onChanged: () => void }> = ({ initial, onChanged }) => {
  const [o, setO] = useState(initial); const [busy, setBusy] = useState(false); const [err, setErr] = useState('');
  useEffect(() => { setO(initial); }, [initial]);
  const check = useCallback(() => { api.sms.get<{ order: EmailOrder }>(`/email/code/${o.id}`).then(r => { setO(r.order); if (r.order.status !== 'active') onChanged(); }).catch(() => {}); }, [o.id, onChanged]);
  usePolling(check, 6000, o.status === 'active');
  const cancel = async () => {
    if (!(await confirmDialog({ title: 'Cancel this email?', message: 'Your money is returned to your wallet if no code has arrived.', confirmText: 'Cancel email' }))) return;
    setBusy(true); setErr('');
    try { const r = await api.sms.post<{ order: EmailOrder }>(`/email/cancel/${o.id}`); setO(r.order); onChanged(); } catch (e: any) { setErr(e.message); }
    setBusy(false);
  };
  return (
    <div className="p-4 rounded-2xl bg-slate-900 border border-slate-800 space-y-3">
      <div className="flex items-start justify-between gap-2"><div className="min-w-0"><div className="text-sm font-extrabold text-slate-50 truncate">{o.service}</div><div className="text-[11px] text-slate-400">{money(o.price)}</div></div><StatusPill status={o.status} /></div>
      {o.email && <div className="flex items-center justify-between gap-2 p-3 rounded-xl bg-slate-950 border border-slate-800"><span className="font-mono text-sm font-bold text-slate-50 break-all">{o.email}</span><CopyButton value={o.email} /></div>}
      {o.code ? (
        <div className="flex items-center justify-between gap-2 p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25"><div><div className="text-[10px] uppercase tracking-wider font-bold text-emerald-700">Your code</div><div className="font-mono text-2xl font-black text-slate-50 break-all">{o.code}</div></div><CopyButton value={o.code} /></div>
      ) : o.status === 'active' ? <div className="flex items-center gap-2 text-xs text-slate-400"><Loader2 className="w-3.5 h-3.5 animate-spin text-amber-700" /> Waiting for the code. Use this email now.</div> : null}
      <ErrorNote text={err} />
      {o.status === 'active' && <div className="flex gap-2"><button onClick={check} className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-bold text-slate-200 inline-flex items-center gap-1.5"><RefreshCw className="w-3.5 h-3.5" />Check now</button>{o.canCancel && <button onClick={cancel} disabled={busy} className="px-3 py-2 rounded-xl bg-rose-500/10 text-rose-600 text-xs font-bold disabled:opacity-50 inline-flex items-center gap-1.5 ml-auto"><X className="w-3.5 h-3.5" />{busy ? 'Cancelling…' : 'Cancel'}</button>}</div>}
    </div>
  );
};
