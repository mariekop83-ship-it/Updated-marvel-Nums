import { myPerks } from '../myPerks';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Smartphone, Loader2, RefreshCw, X, MessageSquareText, Search, ShoppingCart, Lock } from 'lucide-react';
import { Page, PageHeader, WalletChip, Tabs, BackButton, EmptyState, FocusCard, SearchBox } from './ui/PageKit';
import { Step } from './ui/Steps';
import { confirmDialog } from './ui/Dialogs';
import { api } from '../api/client';
import { money, newRef, CopyButton, useCountdown, StatusPill, usePolling, ErrorNote, InfoNote } from './smsShared';

interface Props { walletBalance: number; onOpenFundWallet: () => void; onBalanceUpdated: (n: number) => void }
interface NumOrder { id: string; server: number | null; country: string; service: string; number: string; price: number; status: string; sms: string | null; createdAt: number; expiresAt: number | null; cancelAvailableAt?: number | null; canCancel: boolean; canResend: boolean }
interface Svc { id: string; name: string; price: number }

/** Server II (on the Buy Number page): pick a line, a country and a service, then wait for the code. */
export const SmsNumbersView: React.FC<Props> = ({ walletBalance, onOpenFundWallet, onBalanceUpdated }) => {
  const [tab, setTab] = useState<'buy' | 'mine'>('buy');
  const [orders, setOrders] = useState<NumOrder[] | null>(null);
  const loadOrders = useCallback(() => { api.sms.get<NumOrder[]>('/numbers/orders').then(setOrders).catch(() => setOrders([])); }, []);
  useEffect(() => { loadOrders(); }, [loadOrders]);
  const live = (orders || []).filter(o => o.status === 'waiting').length;

  return (
    <Page narrow>
      <PageHeader icon={Smartphone} title="Server II" subtitle="Temporary numbers for verification codes. Your code shows here as soon as it arrives." actions={<WalletChip balance={walletBalance} onClick={onOpenFundWallet} />} />
      <Tabs fill value={tab} onChange={setTab} items={[{ id: 'buy', label: 'Get number', icon: ShoppingCart }, { id: 'mine', label: live ? `My numbers (${live})` : 'My numbers', icon: MessageSquareText }]} />
      {tab === 'buy'
        ? <Buy walletBalance={walletBalance} onOpenFundWallet={onOpenFundWallet} onBalanceUpdated={onBalanceUpdated} onBought={() => { loadOrders(); setTab('mine'); }} />
        : <Mine orders={orders} reload={loadOrders} />}
    </Page>
  );
};

const Buy: React.FC<Props & { onBought: () => void }> = ({ walletBalance, onOpenFundWallet, onBalanceUpdated, onBought }) => {
  const [servers, setServers] = useState<{ server_number: number; name: string }[]>([]);
  const [server, setServer] = useState('');
  const [countries, setCountries] = useState<{ id: string; name: string }[]>([]);
  const [country, setCountry] = useState('');
  const [cq, setCq] = useState('');
  const [lineOpen, setLineOpen] = useState(true);
  const [countryOpen, setCountryOpen] = useState(true);
  const [services, setServices] = useState<Svc[] | null>(null);
  const [q, setQ] = useState('');
  const [pick, setPick] = useState<Svc | null>(null);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');
  const [busy, setBusy] = useState(false);
  const [ref, setRef] = useState(newRef());

  useEffect(() => { api.sms.get<typeof servers>('/numbers/servers').then(s => { setServers(s); if (s.length === 1) { setServer(String(s[0].server_number)); setLineOpen(false); } }).catch(e => setError(e.message)); }, []);
  useEffect(() => {
    setCountry(''); setCountries([]); setServices(null); setPick(null); setCountryOpen(true); setCq('');
    if (!server) return;
    api.sms.get<typeof countries>(`/numbers/countries?server=${server}`).then(setCountries).catch(e => setError(e.message));
  }, [server]);
  useEffect(() => {
    setServices(null); setPick(null); setQ('');
    if (!server || !country) return;
    setError('');
    api.sms.get<Svc[]>(`/numbers/services?server=${server}&country=${country}`).then(setServices).catch(e => { setError(e.message); setServices([]); });
  }, [server, country]);

  const shown = useMemo(() => (services || []).filter(s => !q.trim() || s.name.toLowerCase().includes(q.trim().toLowerCase())), [services, q]);
  const countryName = countries.find(c => c.id === country)?.name || '';

  const buy = async () => {
    if (!pick) return;
    setBusy(true); setError(''); setInfo('');
    try {
      const r = await api.sms.post<any>('/numbers/buy', { server: Number(server), country, service: pick.id, clientRef: ref });
      if (r.pending) { setInfo(r.message); setBusy(false); return; }
      if (typeof r.balance === 'number') onBalanceUpdated(r.balance);
      setRef(newRef()); setPick(null); onBought();
    } catch (e: any) { setError(e.message || 'Could not buy this number.'); setRef(newRef()); }
    setBusy(false);
  };

  useEffect(() => { if (pick) setTimeout(() => document.getElementById('sms-confirm')?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 80); }, [pick]);

  if (pick) {
    const short = walletBalance + myPerks().maxOff < pick.price;
    return (
      <div id="sms-confirm" style={{ scrollMarginTop: 80 }}><FocusCard>
        <BackButton onClick={() => setPick(null)} />
        <div>
          <div className="text-[10px] uppercase tracking-wider font-bold text-slate-500">{countryName}</div>
          <h2 className="text-lg font-extrabold text-slate-50">{pick.name}</h2>
        </div>
        <div className="flex items-center justify-between p-4 rounded-2xl bg-slate-950 border border-slate-800">
          <span className="text-xs text-slate-400">Price</span><span className="text-xl font-black font-mono text-emerald-700">{money(pick.price)}</span>
        </div>
        <p className="text-xs text-slate-400">Your wallet is charged now. If no code arrives, the money is returned to your wallet automatically.</p>
        <ErrorNote text={error} /><InfoNote text={info} />
        {short
          ? <button onClick={onOpenFundWallet} className="w-full py-3 rounded-xl bg-amber-500 text-white text-sm font-bold">Fund wallet (you have {money(walletBalance)})</button>
          : <button onClick={buy} disabled={busy} className="w-full py-3 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-sm font-bold disabled:opacity-60 inline-flex items-center justify-center gap-2">{busy && <Loader2 className="w-4 h-4 animate-spin" />}{busy ? 'Getting your number…' : `Get number for ${money(pick.price)}`}</button>}
      </FocusCard></div>
    );
  }

  const lineName = servers.find(x => String(x.server_number) === server)?.name || '';
  const countriesShown = countries.filter(c => !cq.trim() || c.name.toLowerCase().includes(cq.trim().toLowerCase()));
  const multi = servers.length > 1;
  // numbering stays 1, 2, 3 whether or not there is a line to choose
  const n0 = multi ? 1 : 0;

  return (
    <div className="space-y-3">
      <ErrorNote text={error} />
      {multi && (
        <Step n={1} title="Choose a line" state={server && !lineOpen ? 'done' : 'open'} summary={lineName} onChange={() => setLineOpen(true)} hint="Each line has its own countries and prices.">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            {servers.map(s => (
              <button key={s.server_number} onClick={() => { setServer(String(s.server_number)); setLineOpen(false); }}
                className={`text-left p-4 rounded-2xl border transition-colors ${String(s.server_number) === server ? 'border-emerald-500 bg-emerald-500/10' : 'border-slate-800 bg-slate-950 hover:border-emerald-500/50'}`}>
                <span className="text-sm font-bold text-slate-50">{s.name}</span>
              </button>
            ))}
          </div>
        </Step>
      )}

      <Step n={n0 + 1} title="Choose a country" state={!server || lineOpen ? 'wait' : country && !countryOpen ? 'done' : 'open'}
        summary={countryName} onChange={() => setCountryOpen(true)} hint="Pick the country you want the number from.">
        <SearchBox value={cq} onChange={setCq} placeholder="Search country" icon={Search} />
        {countries.length === 0 ? <div className="skeleton h-32 rounded-2xl" /> : countriesShown.length === 0 ? (
          <p className="text-xs text-slate-500 text-center py-6">No country found.</p>
        ) : (
          <div className="max-h-72 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-1.5 pr-1">
            {countriesShown.map(c => (
              <button key={c.id} onClick={() => { setCountry(c.id); setCountryOpen(false); }}
                className={`text-left px-3.5 py-3 rounded-xl border text-sm font-semibold ${c.id === country ? 'border-emerald-500 bg-emerald-500/10 text-slate-50' : 'border-slate-800 bg-slate-950 text-slate-200 hover:border-emerald-500/50'}`}>{c.name}</button>
            ))}
          </div>
        )}
      </Step>

      <Step n={n0 + 2} title="Choose an app" state={country && !countryOpen ? 'open' : 'wait'} hint="Pick the app you need a code for. You then confirm the price before paying.">
        <SearchBox value={q} onChange={setQ} placeholder="Search apps (WhatsApp, Telegram…)" icon={Search} />
        {services === null ? <div className="skeleton h-40 rounded-2xl" /> : shown.length === 0 ? (
          <EmptyState icon={Search} title="Nothing available" text="Try another country or line." />
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-96 overflow-y-auto pr-1">
            {shown.map(s => (
              <button key={s.id} onClick={() => { setPick(s); }} className="flex items-center justify-between gap-3 p-4 rounded-2xl bg-slate-950 border border-slate-800 hover:border-emerald-500/60 text-left">
                <span className="text-sm font-bold text-slate-50 truncate">{s.name}</span>
                <span className="text-sm font-black font-mono text-emerald-700 shrink-0">{money(s.price)}</span>
              </button>
            ))}
          </div>
        )}
      </Step>
    </div>
  );
};

const Mine: React.FC<{ orders: NumOrder[] | null; reload: () => void }> = ({ orders, reload }) => {
  if (orders === null) return <div className="skeleton h-40 rounded-2xl" />;
  if (!orders.length) return <EmptyState icon={MessageSquareText} title="No numbers yet" text="Numbers you get will appear here with their codes." />;
  return <div className="space-y-3">{orders.map(o => <NumberCard key={o.id} initial={o} onChanged={reload} />)}</div>;
};

const NumberCard: React.FC<{ initial: NumOrder; onChanged: () => void }> = ({ initial, onChanged }) => {
  const [o, setO] = useState(initial);
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState(''); const [err, setErr] = useState('');
  const left = useCountdown(o.status === 'waiting' ? o.expiresAt : null);
  const lockUntil = o.status === 'waiting' && o.cancelAvailableAt && o.cancelAvailableAt > Date.now() ? o.cancelAvailableAt : null;
  const lockLeft = useCountdown(lockUntil);
  const locked = !!lockUntil && lockLeft !== 'Expired';
  useEffect(() => { setO(initial); }, [initial]);

  const check = useCallback(() => { api.sms.get<{ order: NumOrder }>(`/numbers/sms/${o.id}`).then(r => { setO(r.order); if (r.order.status !== 'waiting') onChanged(); }).catch(() => {}); }, [o.id, onChanged]);
  usePolling(check, 5000, o.status === 'waiting');

  const act = async (kind: 'resend' | 'cancel') => {
    if (kind === 'cancel' && !(await confirmDialog({ title: 'Cancel this number?', message: 'Your money is returned to your wallet if no code has arrived.', confirmText: 'Cancel number' }))) return;
    setBusy(kind); setErr(''); setMsg('');
    try { const r = await api.sms.post<any>(`/numbers/${kind}/${o.id}`); if (r.order) setO(r.order); if (r.message) setMsg(r.message); if (kind === 'cancel') onChanged(); }
    catch (e: any) { setErr(e.message); }
    setBusy('');
  };

  return (
    <div className="p-4 rounded-2xl bg-slate-900 border border-slate-800 space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0"><div className="text-sm font-extrabold text-slate-50 truncate">{o.service}</div><div className="text-[11px] text-slate-400">{o.country} · {money(o.price)}</div></div>
        <StatusPill status={o.status} />
      </div>
      {o.number && (
        <div className="flex items-center justify-between gap-2 p-3 rounded-xl bg-slate-950 border border-slate-800">
          <span className="font-mono text-base font-bold text-slate-50 break-all">{o.number}</span><CopyButton value={o.number} />
        </div>
      )}
      {o.sms ? (
        <div className="flex items-center justify-between gap-2 p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/25">
          <div><div className="text-[10px] uppercase tracking-wider font-bold text-emerald-700">Your code</div><div className="font-mono text-2xl font-black text-slate-50 break-all">{o.sms}</div></div><CopyButton value={o.sms} />
        </div>
      ) : o.status === 'waiting' ? (
        <div className="space-y-1">
          <div className="flex items-center gap-2 text-xs text-slate-400"><Loader2 className="w-3.5 h-3.5 animate-spin text-amber-700" /> Waiting for the code{left && left !== 'Expired' ? ` · ${left} left` : ''}</div>
          {left === 'Expired' && <div className="text-[11px] text-amber-700 font-semibold">No code in 20 minutes. Your {money(o.price)} is being returned to your wallet.</div>}
        </div>
      ) : o.status === 'expired' && !o.sms ? (
        <div className="text-[11px] text-slate-400">No code arrived. {money(o.price)} was refunded to your wallet.</div>
      ) : null}
      <ErrorNote text={err} /><InfoNote text={msg} />
      {o.status === 'waiting' && (
        <div className="flex gap-2">
          <button onClick={check} className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-bold text-slate-200 inline-flex items-center gap-1.5"><RefreshCw className="w-3.5 h-3.5" />Check now</button>
          {o.canResend && <button onClick={() => act('resend')} disabled={!!busy} className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-bold text-slate-200 disabled:opacity-50">{busy === 'resend' ? 'Asking…' : 'Send code again'}</button>}
          {o.canCancel && locked && <button disabled className="px-3 py-2 rounded-xl bg-slate-800 text-slate-500 text-xs font-bold inline-flex items-center gap-1.5 ml-auto cursor-not-allowed"><Lock className="w-3.5 h-3.5" />Cancel in <span className="font-mono">{lockLeft}</span></button>}
          {o.canCancel && !locked && left !== 'Expired' && <button onClick={() => act('cancel')} disabled={!!busy} className="px-3 py-2 rounded-xl bg-rose-500/10 text-rose-600 text-xs font-bold disabled:opacity-50 inline-flex items-center gap-1.5 ml-auto"><X className="w-3.5 h-3.5" />{busy === 'cancel' ? 'Cancelling…' : 'Cancel'}</button>}
        </div>
      )}
    </div>
  );
};
