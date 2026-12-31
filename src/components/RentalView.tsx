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

/** Rentals: new numbers come from OTPSuite. Older rentals stay listed until they expire. */
export const RentalView: React.FC<Props> = ({ walletBalance, onOpenFundWallet, onBalanceUpdated }) => {
  const [tab, setTab] = useState<'number' | 'mine'>('number');
  const [mine, setMine] = useState<any[] | null>(null);
  const [old, setOld] = useState<Rental[]>([]);
  const load = useCallback(() => {
    api.otp.get('/rentals').then(setMine).catch(() => setMine([]));
    api.sms.get<Rental[]>('/rental/orders').then(setOld).catch(() => setOld([]));
  }, []);
  useEffect(() => { load(); }, [load]);
  return (
    <Page narrow>
      <PageHeader icon={CalendarClock} title="Rent a Number" subtitle="Keep a number and receive codes on it until it expires." actions={<WalletChip balance={walletBalance} onClick={onOpenFundWallet} />} />
      <Tabs fill value={tab} onChange={setTab} items={[{ id: 'number', label: 'Rent', icon: Phone }, { id: 'mine', label: 'My rentals', icon: MessageSquareText }]} />
      {tab === 'number'
        ? <Browse walletBalance={walletBalance} onBalanceUpdated={onBalanceUpdated} onOpenFundWallet={onOpenFundWallet} onBought={() => { load(); setTab('mine'); }} />
        : <div className="space-y-3">
            {mine?.map(o => <OtpCard key={o.id} initial={o} onBalanceUpdated={onBalanceUpdated} />)}
            {old.map(o => <RentalCard key={o.id} initial={o} onChanged={load} onBalanceUpdated={onBalanceUpdated} />)}
            {mine && !mine.length && !old.length && <EmptyState icon={CalendarClock} title="No rentals yet" text="Numbers you rent will appear here." />}
          </div>}
    </Page>
  );
};

const Browse: React.FC<Props & { onBought: () => void }> = ({ walletBalance, onOpenFundWallet, onBalanceUpdated, onBought }) => {
  const [countries, setCountries] = useState<{ code: string; name: string }[]>([]);
  const [country, setCountry] = useState('');
  const [rows, setRows] = useState<any[] | null>(null);
  const [error, setError] = useState(''); const [busy, setBusy] = useState(false);
  useEffect(() => { api.otp.get('/countries').then(setCountries).catch(e => setError(e.message)); }, []);
  useEffect(() => { setRows(null); setError(''); if (country) api.otp.get(`/services?country=${country}`).then(setRows).catch(e => { setError(e.message); setRows([]); }); }, [country]);
  const buy = async (r: any) => {
    if (walletBalance + myPerks().maxOff < r.price) return onOpenFundWallet();
    if (!(await confirmDialog({ title: `Rent ${r.name} for ${r.days} days?`, message: `You will be charged ${money(r.price)} from your wallet.`, confirmText: 'Rent' }))) return;
    setBusy(true); setError('');
    try { const x = await api.otp.rent({ country, service: r.service, days: r.days, clientRef: newRef() }); onBalanceUpdated(x.balance); if (x.pending) setError(x.message); else onBought(); }
    catch (e: any) { setError(e.message); }
    setBusy(false);
  };
  return (
    <div className="space-y-3">
      <Select value={country} onChange={setCountry} options={countries.map(c => ({ value: c.code, label: c.name }))} placeholder="Choose a country" searchable />
      <ErrorNote text={error} />
      {country && rows === null && <div className="skeleton h-32 rounded-2xl" />}
      {rows?.length === 0 && <EmptyState icon={CalendarClock} title="Nothing available" text="Try another country." />}
      {rows?.map(r => (
        <button key={r.service + r.days} disabled={busy} onClick={() => buy(r)} className="w-full flex justify-between gap-3 p-4 rounded-2xl bg-slate-900 border border-slate-800 text-left disabled:opacity-50">
          <span className="text-sm font-bold text-slate-50">{r.name} · {r.days} days</span><span className="text-sm font-black font-mono text-emerald-700">{money(r.price)}</span>
        </button>))}
    </div>
  );
};

export const OtpCard: React.FC<{ initial: any; onBalanceUpdated: (n: number) => void }> = ({ initial, onBalanceUpdated }) => {
  const [o, setO] = useState(initial); const [err, setErr] = useState('');
  const run = useCallback(async (path: string, post?: boolean) => {
    try { const x = await (post ? api.otp.post(path) : api.otp.get(path)); setO(x.order); onBalanceUpdated(x.balance); setErr(''); } catch (e: any) { setErr(e.message); }
  }, [onBalanceUpdated]);
  useEffect(() => {
    if (o.status !== 'active') return;
    run(`/sms/${o.id}`);
    const t = setInterval(() => run(`/sms/${o.id}`), 8000);
    return () => clearInterval(t);
  }, [o.id, o.status, run]);
  return (
    <div className="p-4 rounded-2xl bg-slate-900 border border-slate-800 space-y-3">
      <div className="flex justify-between gap-2"><div className="text-sm font-extrabold text-slate-50">{o.service} · {o.country}</div><StatusPill status={o.status} labels={LABELS} /></div>
      {o.number && <div className="flex justify-between gap-2"><span className="font-mono text-base font-bold text-slate-50">+{o.number}</span><CopyButton value={'+' + o.number} /></div>}
      {o.expiresAt && <div className="text-xs text-slate-400">Expires {new Date(o.expiresAt).toLocaleString()}</div>}
      {o.codes.map((c: any, i: number) => <div key={i} className="p-3 rounded-xl bg-slate-950 text-sm text-slate-50 break-words">{c.text || c.code}</div>)}
      {o.status === 'active' && !o.codes.length && <div className="text-xs text-slate-400">Waiting for a code…</div>}
      <ErrorNote text={err} />
      {o.canCancel && <button onClick={async () => { if (await confirmDialog({ title: 'Cancel this rental?', message: 'Your money is returned to your wallet.', confirmText: 'Cancel rental' })) run(`/cancel/${o.id}`, true); }} className="px-3 py-2 rounded-xl bg-rose-500/10 text-rose-600 text-xs font-bold">Cancel & refund</button>}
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
