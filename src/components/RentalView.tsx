import { myPerks } from '../myPerks';
import React, { useCallback, useEffect, useState } from 'react';
import { CalendarClock, Loader2, RefreshCw, X, ShoppingCart, Phone, MessageSquareText } from 'lucide-react';
import { Page, PageHeader, WalletChip, Tabs, BackButton, EmptyState, FocusCard, Chips } from './ui/PageKit';
import { Select } from './ui/Select';
import { confirmDialog } from './ui/Dialogs';
import { api } from '../api/client';
import { money, newRef, CopyButton, useCountdown, StatusPill, ErrorNote, InfoNote } from './smsShared';

interface Props { walletBalance: number; onOpenFundWallet: () => void; onBalanceUpdated: (n: number) => void }
interface Rental { id: string; kind: 'rental' | 'perservice'; service: string; country: string; number: string; price: number; status: string; expiresAt: number | null; createdAt: number; hours: number; smsCount: number; canCancel: boolean; canRenew: boolean }
interface PriceRow { provider: number; hours: number; label: string; price: number; cancelNote: string }
interface PsRow { code: string; name: string; preset: string; label: string; hours: number; price: number }
type Choice = { title: string; sub: string; price: number; body: Record<string, unknown>; path: string };

const LABELS = { active: 'Active', expired: 'Expired', cancelled: 'Cancelled', refunded: 'Refunded', review: 'Being checked' };

/** Rentals: keep a number for days or months. */
export const RentalView: React.FC<Props> = ({ walletBalance, onOpenFundWallet, onBalanceUpdated }) => {
  const [tab, setTab] = useState<'number' | 'service' | 'mine'>('number');
  const [orders, setOrders] = useState<Rental[] | null>(null);
  const load = useCallback(() => { api.sms.get<Rental[]>('/rental/orders').then(setOrders).catch(() => setOrders([])); }, []);
  useEffect(() => { load(); }, [load]);
  const bought = () => { load(); setTab('mine'); };
  return (
    <Page narrow>
      <PageHeader icon={CalendarClock} title="Rent a Number" subtitle="Keep a number for a week, a month or longer, and receive messages on it." actions={<WalletChip balance={walletBalance} onClick={onOpenFundWallet} />} />
      <Tabs fill value={tab} onChange={setTab} items={[{ id: 'number', label: 'Number', icon: Phone }, { id: 'service', label: 'One app', icon: ShoppingCart }, { id: 'mine', label: 'My rentals', icon: MessageSquareText }]} />
      {tab === 'mine'
        ? (orders === null ? <div className="skeleton h-40 rounded-2xl" /> : !orders.length ? <EmptyState icon={CalendarClock} title="No rentals yet" text="Numbers you rent will appear here." /> : <div className="space-y-3">{orders.map(o => <RentalCard key={o.id} initial={o} onChanged={load} onBalanceUpdated={onBalanceUpdated} />)}</div>)
        : <Browse mode={tab} walletBalance={walletBalance} onOpenFundWallet={onOpenFundWallet} onBalanceUpdated={onBalanceUpdated} onBought={bought} />}
    </Page>
  );
};

const Browse: React.FC<Props & { mode: 'number' | 'service'; onBought: () => void }> = ({ mode, walletBalance, onOpenFundWallet, onBalanceUpdated, onBought }) => {
  const [countries, setCountries] = useState<{ code: string; name: string }[]>([]);
  const [country, setCountry] = useState('');
  const [rows, setRows] = useState<Choice[] | null>(null);
  const [pick, setPick] = useState<Choice | null>(null);
  const [error, setError] = useState(''); const [info, setInfo] = useState('');
  const [busy, setBusy] = useState(false); const [ref, setRef] = useState(newRef());

  useEffect(() => { api.sms.get<typeof countries>('/rental/countries').then(setCountries).catch(e => setError(e.message)); }, []);
  useEffect(() => {
    setRows(null); setPick(null); setError('');
    if (!country) return;
    if (mode === 'number') {
      api.sms.get<PriceRow[]>(`/rental/pricing?country=${country}`).then(r => setRows(r.map(x => ({ title: x.label, sub: x.cancelNote, price: x.price, path: '/rental/buy', body: { country, provider: x.provider, hours: x.hours } })))).catch(e => { setError(e.message); setRows([]); });
    } else {
      api.sms.get<PsRow[]>(`/rental/ps-services?country=${country}`).then(r => setRows(r.map(x => ({ title: x.name, sub: x.label, price: x.price, path: '/rental/ps-buy', body: { country, serviceCode: x.code, preset: x.preset } })))).catch(e => { setError(e.message); setRows([]); });
    }
  }, [country, mode]);

  const buy = async () => {
    if (!pick) return;
    setBusy(true); setError(''); setInfo('');
    try {
      const r = await api.sms.post<any>(pick.path, { ...pick.body, clientRef: ref });
      if (r.pending) { setInfo(r.message); setBusy(false); return; }
      if (typeof r.balance === 'number') onBalanceUpdated(r.balance);
      setRef(newRef()); setPick(null); onBought();
    } catch (e: any) { setError(e.message || 'Could not complete the rental.'); setRef(newRef()); }
    setBusy(false);
  };

  if (pick) {
    const short = walletBalance + myPerks().maxOff < pick.price;
    return (
      <FocusCard>
        <BackButton onClick={() => setPick(null)} />
        <div><div className="text-[10px] uppercase tracking-wider font-bold text-slate-500">{countries.find(c => c.code === country)?.name}</div><h2 className="text-lg font-extrabold text-slate-50">{pick.title}</h2><p className="text-xs text-slate-400 mt-1">{pick.sub}</p></div>
        <div className="flex items-center justify-between p-4 rounded-2xl bg-slate-950 border border-slate-800"><span className="text-xs text-slate-400">Price</span><span className="text-xl font-black font-mono text-emerald-700">{money(pick.price)}</span></div>
        <ErrorNote text={error} /><InfoNote text={info} />
        {short ? <button onClick={onOpenFundWallet} className="w-full py-3 rounded-xl bg-amber-500 text-white text-sm font-bold">Fund wallet (you have {money(walletBalance)})</button>
          : <button onClick={buy} disabled={busy} className="w-full py-3 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-sm font-bold disabled:opacity-60 inline-flex items-center justify-center gap-2">{busy && <Loader2 className="w-4 h-4 animate-spin" />}{busy ? 'Renting…' : `Rent for ${money(pick.price)}`}</button>}
      </FocusCard>
    );
  }

  return (
    <div className="space-y-4">
      <div><label className="block text-[10px] uppercase tracking-wider font-bold text-slate-500 mb-1">Country</label>
        <Select value={country} onChange={setCountry} options={countries.map(c => ({ value: c.code, label: c.name }))} placeholder="Choose a country" searchable disabled={!countries.length} /></div>
      <ErrorNote text={error} />
      {!country ? <EmptyState icon={CalendarClock} title="Choose a country" text={mode === 'number' ? 'Then pick how long you want to keep the number.' : 'Then pick the app and how long you need it.'} />
        : rows === null ? <div className="skeleton h-32 rounded-2xl" />
        : rows.length === 0 ? <EmptyState icon={CalendarClock} title="Nothing available" text="Try another country." />
        : <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">{rows.map((r, i) => (
          <button key={i} onClick={() => setPick(r)} className="flex items-center justify-between gap-3 p-4 rounded-2xl bg-slate-900 border border-slate-800 hover:border-emerald-500/40 text-left">
            <span className="min-w-0"><span className="block text-sm font-bold text-slate-50 truncate">{r.title}</span><span className="block text-[11px] text-slate-400 truncate">{r.sub}</span></span>
            <span className="text-sm font-black font-mono text-emerald-700 shrink-0">{money(r.price)}</span>
          </button>))}</div>}
    </div>
  );
};

const RentalCard: React.FC<{ initial: Rental; onChanged: () => void; onBalanceUpdated: (n: number) => void }> = ({ initial, onChanged, onBalanceUpdated }) => {
  const [o, setO] = useState(initial);
  const [msgs, setMsgs] = useState<{ content: string; sender: string; at: string | null }[] | null>(null);
  const [renew, setRenew] = useState<{ value: string; label: string; price: number }[] | null>(null);
  const [busy, setBusy] = useState(''); const [err, setErr] = useState(''); const [info, setInfo] = useState('');
  const left = useCountdown(o.status === 'active' ? o.expiresAt : null);
  useEffect(() => { setO(initial); }, [initial]);

  const loadMsgs = async () => {
    setBusy('sms'); setErr('');
    try { const r = await api.sms.get<{ messages: NonNullable<typeof msgs>; order: Rental }>(`/rental/sms/${o.id}`); setMsgs(r.messages); setO(r.order); } catch (e: any) { setErr(e.message); }
    setBusy('');
  };
  const openRenew = async () => {
    setBusy('renewopts'); setErr('');
    try { setRenew(await api.sms.get(`/rental/renew-options/${o.id}`)); } catch (e: any) { setErr(e.message); }
    setBusy('');
  };
  const doRenew = async (opt: { value: string; label: string; price: number }) => {
    if (!(await confirmDialog({ title: `Extend by ${opt.label}?`, message: `You will be charged ${money(opt.price)} from your wallet.`, confirmText: 'Extend' }))) return;
    setBusy('renew'); setErr(''); setInfo('');
    try { const r = await api.sms.post<any>(`/rental/renew/${o.id}`, { value: opt.value }); if (r.pending) setInfo(r.message); else { setO(r.order); if (typeof r.balance === 'number') onBalanceUpdated(r.balance); setRenew(null); } } catch (e: any) { setErr(e.message); }
    setBusy('');
  };
  const cancel = async () => {
    if (!(await confirmDialog({ title: 'Cancel this rental?', message: 'Your money is returned to your wallet.', confirmText: 'Cancel rental' }))) return;
    setBusy('cancel'); setErr('');
    try { const r = await api.sms.post<{ order: Rental }>(`/rental/cancel/${o.id}`); setO(r.order); onChanged(); } catch (e: any) { setErr(e.message); }
    setBusy('');
  };

  return (
    <div className="p-4 rounded-2xl bg-slate-900 border border-slate-800 space-y-3">
      <div className="flex items-start justify-between gap-2"><div className="min-w-0"><div className="text-sm font-extrabold text-slate-50 truncate">{o.service}</div><div className="text-[11px] text-slate-400">{o.country} · {money(o.price)}</div></div><StatusPill status={o.status} labels={LABELS} /></div>
      {o.number && <div className="flex items-center justify-between gap-2 p-3 rounded-xl bg-slate-950 border border-slate-800"><span className="font-mono text-base font-bold text-slate-50 break-all">{o.number}</span><CopyButton value={o.number} /></div>}
      {o.status === 'active' && left && <div className="text-xs text-slate-400">Time left: <b className="text-slate-50">{left}</b></div>}
      <ErrorNote text={err} /><InfoNote text={info} />
      {msgs && (msgs.length === 0 ? <div className="text-xs text-slate-400">No messages yet.</div> : (
        <div className="space-y-2">{msgs.map((m, i) => (<div key={i} className="p-3 rounded-xl bg-slate-950 border border-slate-800"><div className="text-[10px] text-slate-500 mb-1">{m.sender || 'Message'}{m.at ? ` · ${m.at}` : ''}</div><div className="text-sm text-slate-50 break-words">{m.content}</div></div>))}</div>
      ))}
      {renew && (
        <div className="space-y-2"><div className="text-[10px] uppercase tracking-wider font-bold text-slate-500">Extend for</div>
          {renew.length === 0 ? <div className="text-xs text-slate-400">No extension options right now.</div> : renew.map(r => (
            <button key={r.value} onClick={() => doRenew(r)} disabled={busy === 'renew'} className="w-full flex items-center justify-between p-3 rounded-xl bg-slate-950 border border-slate-800 hover:border-emerald-500/40 text-sm"><span className="font-bold text-slate-50">{r.label}</span><span className="font-mono font-black text-emerald-700">{money(r.price)}</span></button>))}
        </div>
      )}
      {(o.status === 'active' || o.status === 'expired') && (
        <div className="flex flex-wrap gap-2">
          <button onClick={loadMsgs} disabled={busy === 'sms'} className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-bold text-slate-200 inline-flex items-center gap-1.5 disabled:opacity-50"><RefreshCw className={`w-3.5 h-3.5 ${busy === 'sms' ? 'animate-spin' : ''}`} />Check messages{o.smsCount ? ` (${o.smsCount})` : ''}</button>
          {o.canRenew && <button onClick={openRenew} disabled={busy === 'renewopts'} className="px-3 py-2 rounded-xl bg-emerald-500/15 text-emerald-700 text-xs font-bold disabled:opacity-50">Extend</button>}
          {o.canCancel && <button onClick={cancel} disabled={busy === 'cancel'} className="px-3 py-2 rounded-xl bg-rose-500/10 text-rose-600 text-xs font-bold disabled:opacity-50 inline-flex items-center gap-1.5 ml-auto"><X className="w-3.5 h-3.5" />Cancel</button>}
        </div>
      )}
    </div>
  );
};
