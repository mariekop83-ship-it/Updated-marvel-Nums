import { myPerks } from '../myPerks';
import React, { useCallback, useEffect, useState } from 'react';
import { BadgeCheck, Loader2, Send } from 'lucide-react';
import { Page, PageHeader, WalletChip, Tabs, EmptyState } from './ui/PageKit';
import { confirmDialog } from './ui/Dialogs';
import { api } from '../api/client';
import { money, ErrorNote, InfoNote, StatusPill } from './smsShared';

interface Props { walletBalance: number; onOpenFundWallet: () => void; onBalanceUpdated: (n: number) => void }
interface Pkg { id: string; months: number; label: string; price: number }
interface Order { id: string; ref: string; username: string; months: number; price: number; status: string; adminNote: string; createdAt: number }
const LABELS = { processing: 'Processing', completed: 'Completed', cancelled: 'Cancelled (refunded)', review: 'Processing', received: 'Completed' };
const monthsText = (m: number) => `${m} month${m === 1 ? '' : 's'}`;

/** Telegram Tick: we verify a Telegram account for you. Your wallet is charged when you order. */
export const TelegramTickView: React.FC<Props> = ({ walletBalance, onOpenFundWallet, onBalanceUpdated }) => {
  const [tab, setTab] = useState<'order' | 'mine'>('order');
  const [data, setData] = useState<{ enabled: boolean; notice: string; packages: Pkg[] } | null>(null);
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [username, setUsername] = useState(''); const [pick, setPick] = useState('');
  const [error, setError] = useState(''); const [info, setInfo] = useState(''); const [busy, setBusy] = useState(false);

  const loadOrders = useCallback(() => { api.raw<Order[]>('/telegram-tick/orders').then(setOrders).catch(() => setOrders([])); }, []);
  useEffect(() => {
    api.raw<NonNullable<typeof data> & { balance: number }>('/telegram-tick/packages').then(d => { setData(d); if (d.packages[0]) setPick(d.packages[0].id); }).catch(e => setError(e.message));
    loadOrders();
  }, [loadOrders]);
  useEffect(() => { if (tab !== 'mine') return; const t = setInterval(loadOrders, 20000); return () => clearInterval(t); }, [tab, loadOrders]);

  const pkg = data?.packages.find(p => p.id === pick);
  const submit = async () => {
    setError(''); setInfo('');
    if (!pkg) return setError('Please select a package.');
    if (!/^@?[A-Za-z][A-Za-z0-9_]{4,31}$/.test(username.trim().replace(/^https?:\/\/(t\.me|telegram\.me)\//i, ''))) return setError('Enter a valid Telegram username (5 to 32 letters, numbers or underscore).');
    if (!(await confirmDialog({ title: 'Place this order?', message: `Telegram Tick for ${username.trim()} (${monthsText(pkg.months)}).\nYou will pay ${money(pkg.price)} from your wallet. If we cannot do it, you are refunded.`, confirmText: `Pay ${money(pkg.price)}` }))) return;
    setBusy(true);
    try {
      const r = await api.raw<any>('/telegram-tick/order', 'POST', { username, packageId: pkg.id });
      if (typeof r.balance === 'number') onBalanceUpdated(r.balance);
      setInfo('Order placed. We will verify the account and update the status here.'); setUsername(''); loadOrders(); setTab('mine');
    } catch (e: any) { setError(e.message); }
    setBusy(false);
  };

  const short = !!pkg && walletBalance + myPerks().maxOff < pkg.price;
  const input = 'w-full rounded-xl bg-slate-900 border border-slate-800 focus:border-emerald-500 outline-none px-3.5 py-3 text-sm text-slate-50 placeholder:text-slate-500';

  return (
    <Page narrow>
      <PageHeader icon={BadgeCheck} title="Telegram Tick" subtitle="Get your Telegram account verified. We do it for you and update the status here." actions={<WalletChip balance={walletBalance} onClick={onOpenFundWallet} />} />
      <Tabs fill value={tab} onChange={setTab} items={[{ id: 'order', label: 'Order', icon: Send }, { id: 'mine', label: 'My orders', icon: BadgeCheck }]} />
      {tab === 'mine' ? (
        orders === null ? <div className="skeleton h-32 rounded-2xl" /> : !orders.length ? <EmptyState icon={BadgeCheck} title="No orders yet" text="Your Telegram Tick orders will appear here." /> : (
          <div className="space-y-2.5">{orders.map(o => (
            <div key={o.id} className="p-4 rounded-2xl bg-slate-900 border border-slate-800 space-y-1.5">
              <div className="flex items-start justify-between gap-2"><div className="min-w-0"><div className="text-sm font-extrabold text-slate-50 truncate">@{o.username}</div><div className="text-[11px] text-slate-400">{monthsText(o.months)} · {money(o.price)} · {o.ref}</div></div>
                <StatusPill status={o.status === 'processing' ? 'review' : o.status === 'completed' ? 'received' : o.status} labels={LABELS} /></div>
              <div className="text-[11px] text-slate-500">{new Date(o.createdAt).toLocaleString()}</div>
              {o.adminNote && <div className="text-xs text-slate-300 bg-slate-950 border border-slate-800 rounded-xl p-2.5">{o.adminNote}</div>}
            </div>))}</div>
        )
      ) : data === null ? <div className="skeleton h-40 rounded-2xl" />
        : !data.enabled ? <EmptyState icon={BadgeCheck} title="Not available right now" text="Please check back later." />
        : data.packages.length === 0 ? <EmptyState icon={BadgeCheck} title="No packages yet" text="Packages will appear here soon." />
        : (
          <div className="space-y-4">
            {data.notice && <div className="text-xs text-amber-700 bg-amber-500/10 border border-amber-500/20 rounded-xl p-3 whitespace-pre-wrap">{data.notice}</div>}
            <div><label className="block text-[10px] uppercase tracking-wider font-bold text-slate-500 mb-1">Your Telegram username</label><input className={input} value={username} onChange={e => setUsername(e.target.value)} placeholder="@yourusername" autoCapitalize="none" autoCorrect="off" /></div>
            <div><label className="block text-[10px] uppercase tracking-wider font-bold text-slate-500 mb-1">Package</label>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">{data.packages.map(p => (
                <button key={p.id} onClick={() => setPick(p.id)} className={`flex items-center justify-between gap-3 p-4 rounded-2xl border text-left transition-colors ${pick === p.id ? 'bg-emerald-500/10 border-emerald-500/50' : 'bg-slate-900 border-slate-800 hover:border-emerald-500/30'}`}>
                  <span className="min-w-0"><span className="block text-sm font-bold text-slate-50">{monthsText(p.months)}</span>{p.label && <span className="block text-[11px] text-emerald-700 font-bold">{p.label}</span>}</span>
                  <span className="text-sm font-black font-mono text-emerald-700 shrink-0">{money(p.price)}</span>
                </button>))}</div></div>
            <ErrorNote text={error} /><InfoNote text={info} />
            {short ? <button onClick={onOpenFundWallet} className="w-full py-3.5 rounded-xl bg-amber-500 text-white text-sm font-bold">Fund wallet (you have {money(walletBalance)})</button>
              : <button onClick={submit} disabled={busy || !pkg} className="w-full py-3.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-sm font-bold disabled:opacity-50 inline-flex items-center justify-center gap-2">{busy && <Loader2 className="w-4 h-4 animate-spin" />}{busy ? 'Placing order…' : pkg ? `Place order · ${money(pkg.price)}` : 'Place order'}</button>}
          </div>
        )}
    </Page>
  );
};
