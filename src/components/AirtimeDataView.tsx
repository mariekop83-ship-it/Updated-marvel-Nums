import { myPerks } from '../myPerks';
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Zap, Phone, Wifi, Tv, History, Loader2, CheckCircle2 } from 'lucide-react';
import { Page, PageHeader, WalletChip, Tabs, EmptyState, Chips } from './ui/PageKit';
import { confirmDialog } from './ui/Dialogs';
import { api } from '../api/client';
import { money, newRef, ErrorNote, InfoNote, StatusPill } from './smsShared';

interface Props { walletBalance: number; onOpenFundWallet: () => void; onBalanceUpdated: (n: number) => void }
interface Net { id: string; name: string }
interface Status { enabled: boolean; airtimePct: number; airtimeMin: number; airtimeMax: number; message: string }
interface HistoryRow { id: string; label: string; kind: string; amount: number; createdAt: number; status: string }

const STATUS_LABELS = { success: 'Successful', failed: 'Failed', processing: 'Processing', pending: 'Processing' };
const withMarkup = (base: number, pct: number) => Math.ceil(Math.round(base * (100 + pct)) / 100);

/** Airtime, data and cable TV. Prices come from the server, never from this page. */
export const AirtimeDataView: React.FC<Props> = ({ walletBalance, onOpenFundWallet, onBalanceUpdated }) => {
  const [tab, setTab] = useState<'airtime' | 'data' | 'tv' | 'history'>('airtime');
  const [status, setStatus] = useState<Status | null>(null);
  const [history, setHistory] = useState<HistoryRow[] | null>(null);
  const loadHistory = useCallback(() => { api.vtu.get<HistoryRow[]>('/orders').then(setHistory).catch(() => setHistory([])); }, []);
  useEffect(() => { api.vtu.get<Status>('/status').then(setStatus).catch(() => setStatus({ enabled: false, airtimePct: 0, airtimeMin: 50, airtimeMax: 5000, message: '' })); loadHistory(); }, [loadHistory]);

  return (
    <Page narrow>
      <PageHeader icon={Zap} title="Airtime, Data & Cable" subtitle="Top up any network or pay your cable TV, paid from your wallet." actions={<WalletChip balance={walletBalance} onClick={onOpenFundWallet} />} />
      <Tabs fill value={tab} onChange={setTab} items={[{ id: 'airtime', label: 'Airtime', icon: Phone }, { id: 'data', label: 'Data', icon: Wifi }, { id: 'tv', label: 'Cable TV', icon: Tv }, { id: 'history', label: 'History', icon: History }]} />
      {status === null ? <div className="skeleton h-40 rounded-2xl" />
        : !status.enabled ? <EmptyState icon={Zap} title="Not available right now" text={status.message || 'Please check back shortly.'} />
        : tab === 'history' ? <HistoryList rows={history} />
        : <Form key={tab} kind={tab} status={status} walletBalance={walletBalance} onOpenFundWallet={onOpenFundWallet} onBalanceUpdated={onBalanceUpdated} onDone={loadHistory} />}
    </Page>
  );
};

const HistoryList: React.FC<{ rows: HistoryRow[] | null }> = ({ rows }) => {
  if (rows === null) return <div className="skeleton h-32 rounded-2xl" />;
  if (!rows.length) return <EmptyState icon={History} title="No purchases yet" text="Your airtime, data and cable purchases will appear here." />;
  return (
    <div className="space-y-2.5">{rows.map(r => (
      <div key={r.id} className="flex items-center justify-between gap-3 p-4 rounded-2xl bg-slate-900 border border-slate-800">
        <div className="min-w-0"><div className="text-sm font-bold text-slate-50 truncate">{r.label}</div><div className="text-[11px] text-slate-400">{new Date(r.createdAt).toLocaleString()} · {money(r.amount)}</div></div>
        <StatusPill status={r.status === 'processing' ? 'review' : r.status === 'success' ? 'received' : r.status} labels={{ ...STATUS_LABELS, review: 'Processing', received: 'Successful' }} />
      </div>))}</div>
  );
};

const QUICK = [100, 200, 500, 1000, 2000];

const Form: React.FC<Props & { kind: 'airtime' | 'data' | 'tv'; status: Status; onDone: () => void }> = ({ kind, status, walletBalance, onOpenFundWallet, onBalanceUpdated, onDone }) => {
  const [nets, setNets] = useState<Net[] | null>(null);
  const [net, setNet] = useState('');
  const [plans, setPlans] = useState<any[] | null>(null);
  const [cat, setCat] = useState('All');
  const [planCode, setPlanCode] = useState('');
  const [phone, setPhone] = useState(''); const [card, setCard] = useState('');
  const [amount, setAmount] = useState('');
  const [holder, setHolder] = useState('');
  const [error, setError] = useState(''); const [info, setInfo] = useState(''); const [okMsg, setOkMsg] = useState('');
  const [busy, setBusy] = useState(false); const [ref, setRef] = useState(newRef());

  useEffect(() => {
    api.vtu.get<{ services: Net[] }>(`/services?type=${kind}`).then(r => { setNets(r.services); if (r.services[0]) setNet(r.services[0].id); }).catch(e => { setError(e.message); setNets([]); });
  }, [kind]);
  useEffect(() => {
    setPlans(null); setPlanCode(''); setCat('All'); setHolder('');
    if (!net || kind === 'airtime') return;
    api.vtu.get<{ plans: any[] }>(`/${kind === 'data' ? 'data-plans' : 'cable-plans'}?service_id=${encodeURIComponent(net)}`).then(r => setPlans(r.plans)).catch(e => { setError(e.message); setPlans([]); });
  }, [net, kind]);

  const cats = useMemo(() => ['All', ...Array.from(new Set((plans || []).map(p => p.category).filter(Boolean)))] as string[], [plans]);
  const shown = (plans || []).filter(p => cat === 'All' || p.category === cat);
  const plan = (plans || []).find(p => p.code === planCode);
  const amt = Math.floor(Number(amount));
  const total = kind === 'airtime' ? (amt > 0 ? withMarkup(amt, status.airtimePct) : 0) : plan ? plan.price : 0;

  const verify = async () => {
    setError(''); setHolder('');
    try { const r = await api.vtu.post<{ name: string }>('/verify-cable', { service_id: net, smartcard_number: card, phone }); setHolder(r.name || 'Verified'); }
    catch (e: any) { setError(e.message); }
  };

  const submit = async () => {
    setError(''); setInfo(''); setOkMsg('');
    if (kind !== 'tv' && !/^0\d{10}$/.test(phone)) return setError('Enter a valid 11-digit phone number.');
    if (kind === 'airtime' && !(amt >= status.airtimeMin && amt <= status.airtimeMax)) return setError(`Airtime must be between ${money(status.airtimeMin)} and ${money(status.airtimeMax)}.`);
    if (kind !== 'airtime' && !plan) return setError('Choose a plan first.');
    if (kind === 'tv' && !/^\d{6,20}$/.test(card)) return setError('Enter a valid smartcard number.');
    const what = kind === 'airtime' ? `${money(amt)} airtime to ${phone}` : kind === 'data' ? `${plan.name} to ${phone}` : `${plan.name} for card ${card}${holder ? ` (${holder})` : ''}`;
    if (!(await confirmDialog({ title: 'Confirm purchase', message: `${what}\nYou will pay ${money(total)} from your wallet.`, confirmText: `Pay ${money(total)}` }))) return;
    setBusy(true);
    try {
      const body = kind === 'airtime' ? { service_id: net, phone, amount: amt }
        : kind === 'data' ? { service_id: plan.service_id, network_service_id: net, phone, plan_code: plan.code }
        : { service_id: net, smartcard_number: card, phone: phone || undefined, plan_code: plan.code };
      const r = await api.vtu.post<any>(`/${kind === 'tv' ? 'cable' : kind}`, { ...body, clientRef: ref });
      if (r.pending) setInfo(r.message); else setOkMsg(r.message || 'Successful');
      if (typeof r.balance === 'number') onBalanceUpdated(r.balance);
      setRef(newRef()); onDone();
      if (!r.pending) { setAmount(''); setPlanCode(''); }
    } catch (e: any) { setError(e.message || 'Could not complete this purchase.'); setRef(newRef()); }
    setBusy(false);
  };

  const short = total > 0 && walletBalance + myPerks().maxOff < total;
  const input = 'w-full rounded-xl bg-slate-900 border border-slate-800 focus:border-emerald-500 outline-none px-3.5 py-3 text-sm text-slate-50 placeholder:text-slate-500';
  const lab = 'block text-[10px] uppercase tracking-wider font-bold text-slate-500 mb-1';

  return (
    <div className="space-y-4">
      {nets === null ? <div className="skeleton h-12 rounded-xl" /> : nets.length > 0 && (
        <div><label className={lab}>{kind === 'tv' ? 'Provider' : 'Network'}</label><Chips value={net} onChange={setNet} items={nets.map(n => ({ id: n.id, label: n.name }))} /></div>
      )}

      {kind === 'tv' ? (
        <>
          <div><label className={lab}>Smartcard / IUC number</label>
            <div className="flex gap-2"><input className={input} inputMode="numeric" value={card} onChange={e => { setCard(e.target.value.replace(/\D/g, '')); setHolder(''); }} placeholder="Smartcard number" />
              <button onClick={verify} disabled={!/^\d{6,20}$/.test(card)} className="px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-bold text-slate-200 disabled:opacity-50 shrink-0">Verify</button></div>
            {holder && <div className="mt-2 text-xs text-emerald-700 font-bold inline-flex items-center gap-1.5"><CheckCircle2 className="w-4 h-4" />{holder}</div>}</div>
          <div><label className={lab}>Phone number (optional)</label><input className={input} inputMode="numeric" value={phone} onChange={e => setPhone(e.target.value.replace(/\D/g, '').slice(0, 11))} placeholder="080…" /></div>
        </>
      ) : (
        <div><label className={lab}>Phone number</label><input className={input} inputMode="numeric" value={phone} onChange={e => setPhone(e.target.value.replace(/\D/g, '').slice(0, 11))} placeholder="08012345678" /></div>
      )}

      {kind === 'airtime' ? (
        <div className="space-y-2">
          <label className={lab}>Amount (₦{status.airtimeMin} to ₦{status.airtimeMax.toLocaleString()})</label>
          <input className={input} inputMode="numeric" value={amount} onChange={e => setAmount(e.target.value.replace(/\D/g, ''))} placeholder="Enter amount" />
          <div className="flex flex-wrap gap-2">{QUICK.filter(q => q >= status.airtimeMin && q <= status.airtimeMax).map(q => <button key={q} onClick={() => setAmount(String(q))} className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-xs font-bold text-slate-200">{money(q)}</button>)}</div>
        </div>
      ) : (
        <div className="space-y-2">
          <label className={lab}>{kind === 'data' ? 'Data plan' : 'Package'}</label>
          {cats.length > 2 && <Chips value={cat} onChange={setCat} items={cats.map(c => ({ id: c, label: c }))} />}
          {plans === null ? <div className="skeleton h-32 rounded-2xl" /> : shown.length === 0 ? <EmptyState icon={kind === 'data' ? Wifi : Tv} title="No plans found" text="Try another network." />
            : <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">{shown.map(p => (
              <button key={p.code + p.service_id} onClick={() => setPlanCode(p.code)} className={`flex items-center justify-between gap-3 p-3.5 rounded-2xl border text-left transition-colors ${planCode === p.code ? 'bg-emerald-500/10 border-emerald-500/50' : 'bg-slate-900 border-slate-800 hover:border-emerald-500/30'}`}>
                <span className="text-sm font-bold text-slate-50 min-w-0 break-words">{p.name}</span><span className="text-sm font-black font-mono text-emerald-700 shrink-0">{money(p.price)}</span>
              </button>))}</div>}
        </div>
      )}

      <ErrorNote text={error} /><InfoNote text={info} />
      {okMsg && <div className="text-xs text-emerald-700 bg-emerald-500/10 border border-emerald-500/25 rounded-xl p-3 inline-flex items-center gap-2 w-full"><CheckCircle2 className="w-4 h-4 shrink-0" />{okMsg}</div>}

      {short ? <button onClick={onOpenFundWallet} className="w-full py-3.5 rounded-xl bg-amber-500 text-white text-sm font-bold">Fund wallet (you have {money(walletBalance)})</button>
        : <button onClick={submit} disabled={busy || total <= 0} className="w-full py-3.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-sm font-bold disabled:opacity-50 inline-flex items-center justify-center gap-2">{busy && <Loader2 className="w-4 h-4 animate-spin" />}{busy ? 'Processing…' : total > 0 ? `Pay ${money(total)}` : 'Continue'}</button>}
    </div>
  );
};
