import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { RefreshCw, Search, Eye, EyeOff, Loader2, Undo2, Save, Wallet } from 'lucide-react';
import { Tabs, Chips } from './ui/PageKit';
import { confirmDialog, promptDialog } from './ui/Dialogs';
import { Select } from './ui/Select';
import { api } from '../api/client';
import { AdminBoostOrder, AdminBoostServer, AdminBoostService } from '../types';

type Feedback = (f: { type: 'success' | 'error'; message: string }) => void;

const card = 'p-5 rounded-2xl bg-slate-900 border border-slate-800';
const input = 'w-full rounded-xl bg-slate-950 border border-slate-700 focus:border-emerald-500 outline-none px-3 py-2.5 text-sm text-slate-50 placeholder:text-slate-500';
const label = 'block text-[10px] uppercase tracking-wider font-bold text-slate-500 mb-1';
const primary = 'px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-bold disabled:opacity-50 inline-flex items-center gap-1.5';
const ghost = 'px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-slate-300 hover:bg-slate-800 text-xs font-bold disabled:opacity-50 inline-flex items-center gap-1.5';
const money = (n: number) => `₦${n.toLocaleString('en-NG', { maximumFractionDigits: 2 })}`;

const STATUS_CLS: Record<string, string> = {
  REVIEW: 'bg-rose-500/15 text-rose-700', PENDING: 'bg-amber-500/15 text-amber-700', IN_PROGRESS: 'bg-sky-500/15 text-sky-700',
  COMPLETED: 'bg-emerald-500/15 text-emerald-700', PARTIAL: 'bg-orange-500/15 text-orange-700', CANCELED: 'bg-slate-800 text-slate-400'
};

export const AdminBoost: React.FC<{ onFeedback: Feedback }> = ({ onFeedback }) => {
  const [servers, setServers] = useState<AdminBoostServer[] | null>(null);
  const [active, setActive] = useState('boost1');
  const [section, setSection] = useState<'settings' | 'services' | 'orders'>('orders');

  const loadServers = useCallback(async () => {
    try { setServers((await api.admin.getBoostServersAdmin()).servers); }
    catch (e: any) { onFeedback({ type: 'error', message: e.message || 'Could not load.' }); setServers([]); }
  }, [onFeedback]);
  useEffect(() => { loadServers(); }, [loadServers]);

  const server = servers?.find(s => s.id === active);
  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-lg font-extrabold text-slate-50">Boosting</h2>
        <p className="text-xs text-slate-400">Connect your boosting providers, set your profit, choose which services customers see and watch the orders.</p>
      </div>

      <Chips value={active} onChange={setActive} items={(servers || []).map(s => ({ id: s.id, label: s.name + (s.available ? '' : ' (off)') }))} />
      <Tabs value={section} onChange={setSection} items={[{ id: 'orders', label: 'Orders' }, { id: 'services', label: 'Services' }, { id: 'settings', label: 'Settings' }]} />

      {servers === null ? <div className="skeleton h-40 rounded-2xl" /> : !server ? null : section === 'settings' ? (
        <Settings key={server.id} server={server} reload={loadServers} onFeedback={onFeedback} />
      ) : section === 'services' ? (
        <Services key={server.id} server={server} reload={loadServers} onFeedback={onFeedback} />
      ) : (
        <Orders onFeedback={onFeedback} />
      )}
    </div>
  );
};

const Settings: React.FC<{ server: AdminBoostServer; reload: () => void; onFeedback: Feedback }> = ({ server, reload, onFeedback }) => {
  const [apiUrl, setApiUrl] = useState(server.apiUrl);
  const [apiKey, setApiKey] = useState('');
  const [rate, setRate] = useState(String(server.rateToNgn));
  const [markup, setMarkup] = useState(String(server.markupPercent));
  const [enabled, setEnabled] = useState(server.enabled);
  const [busy, setBusy] = useState(false);
  const [balance, setBalance] = useState<string>('');

  const save = async () => {
    setBusy(true);
    try {
      await api.admin.saveBoostSettings(server.id, { apiUrl, apiKey: apiKey || undefined, rateToNgn: Number(rate), markupPercent: Number(markup), enabled });
      setApiKey('');
      onFeedback({ type: 'success', message: `${server.name} saved.` });
      reload();
    } catch (e: any) { onFeedback({ type: 'error', message: e.message || 'Could not save.' }); }
    finally { setBusy(false); }
  };
  const checkBalance = async () => {
    setBalance('...');
    try { const r = await api.admin.getBoostBalance(server.id); setBalance(`${r.balance} ${r.currency}`); }
    catch (e: any) { setBalance(''); onFeedback({ type: 'error', message: e.message || 'Could not check the balance.' }); }
  };

  return (
    <div className={card + ' space-y-4 max-w-2xl'}>
      <div className="grid sm:grid-cols-2 gap-3">
        <div className="sm:col-span-2"><label className={label}>Provider API address (https)</label><input value={apiUrl} onChange={e => setApiUrl(e.target.value)} placeholder="https://provider.com/api/v2" className={input} /></div>
        <div className="sm:col-span-2">
          <label className={label}>API key {server.keyConfigured && <span className="normal-case text-slate-500 font-mono">(saved: {server.keyMasked})</span>}</label>
          <input type="password" autoComplete="off" value={apiKey} onChange={e => setApiKey(e.target.value)} placeholder={server.keyConfigured ? 'Leave empty to keep the saved key' : 'Paste the provider API key'} className={input} />
        </div>
        <div><label className={label}>Dollar rate (change it in Admin → Dollar Rate)</label><input readOnly type="number" min="1" value={rate} onChange={e => setRate(e.target.value)} className={input} /></div>
        <div><label className={label}>Your profit (%)</label><input type="number" min="0" value={markup} onChange={e => setMarkup(e.target.value)} className={input} /></div>
      </div>
      <p className="text-[11px] text-slate-500 leading-relaxed">Customer price = provider price × dollar rate × (1 + profit%). Update the dollar rate when the market moves, so you never sell below cost. Example: provider price $0.90 per 1000 at ₦{rate || '0'} and {markup || '0'}% profit sells for {money(0.9 * (Number(rate) || 0) * (1 + (Number(markup) || 0) / 100))} per 1000.</p>
      <label className="flex items-center gap-2 text-xs text-slate-300"><input type="checkbox" checked={enabled} onChange={e => setEnabled(e.target.checked)} className="w-4 h-4 accent-emerald-500" /> Open this server to customers</label>
      <div className="flex flex-wrap items-center gap-2">
        <button onClick={save} disabled={busy} className={primary}>{busy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />} Save</button>
        <button onClick={checkBalance} disabled={!server.keyConfigured} className={ghost}><Wallet className="w-3.5 h-3.5" /> Check provider balance</button>
        {balance && <span className="text-xs font-mono text-slate-50">{balance}</span>}
      </div>
    </div>
  );
};

const Services: React.FC<{ server: AdminBoostServer; reload: () => void; onFeedback: Feedback }> = ({ server, reload, onFeedback }) => {
  const [list, setList] = useState<AdminBoostService[] | null>(null);
  const [q, setQ] = useState('');
  const [cat, setCat] = useState('');
  const [busy, setBusy] = useState(false);
  const [edit, setEdit] = useState<{ id: string; v: string } | null>(null);
  const [limit, setLimit] = useState(150);

  const load = useCallback(async (refresh = false) => {
    setBusy(true);
    try { setList((await api.admin.getBoostServicesAdmin(server.id, refresh)).services); }
    catch (e: any) { setList([]); onFeedback({ type: 'error', message: e.message || 'Could not load services.' }); }
    finally { setBusy(false); }
  }, [server.id, onFeedback]);
  useEffect(() => { load(); }, [load]);

  const cats = useMemo(() => [...new Set((list || []).map(s => s.category))].sort(), [list]);
  const shown = useMemo(() => (list || []).filter(s => (!cat || s.category === cat) && (!q || s.name.toLowerCase().includes(q.toLowerCase()) || s.id === q)), [list, q, cat]);
  const visible = shown.slice(0, limit);
  useEffect(() => { setLimit(150); }, [q, cat, server.id]);

  const setPrice = async (ids: string[], opts: { price?: number | null; percent?: number }, ok: string) => {
    try { await api.admin.setBoostOverride(server.id, ids, opts); onFeedback({ type: 'success', message: ok }); setEdit(null); load(); reload(); }
    catch (e: any) { onFeedback({ type: 'error', message: e.message || 'Could not save the price.' }); }
  };
  const bulkPercent = async () => {
    const v = await promptDialog({ title: `Price these ${shown.length} services`, message: 'Type your profit on top of the provider cost, in percent. For example 30 means cost + 30%. Services you set by hand are replaced.', label: 'Profit (%)', placeholder: '30', required: true, confirmText: 'Set prices' });
    if (!v) return; const n = Number(v);
    if (!Number.isFinite(n)) { onFeedback({ type: 'error', message: 'Type a number.' }); return; }
    setPrice(shown.map(x => x.id), { percent: n }, `${shown.length} services priced at cost + ${n}%.`);
  };

  const setHidden = async (ids: string[], hidden: boolean) => {
    try {
      await api.admin.setBoostHidden(server.id, ids, hidden);
      setList(prev => prev && prev.map(s => ids.includes(s.id) ? { ...s, hidden } : s));
      reload();
    } catch (e: any) { onFeedback({ type: 'error', message: e.message || 'Could not update.' }); }
  };

  if (!server.keyConfigured) return <div className={card + ' text-sm text-slate-400'}>Add the API key under Settings first.</div>;
  const orderable = shown.filter(s => s.orderable);
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[200px]"><Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" /><input value={q} onChange={e => setQ(e.target.value)} placeholder="Search by name or service number" className={input + ' pl-9'} /></div>
        <div className="w-full sm:w-56"><Select value={cat} onChange={setCat} title="Category" options={[{ value: '', label: 'All categories' }, ...cats.map(c => ({ value: c, label: c }))]} /></div>
        <button onClick={() => load(true)} disabled={busy} className={ghost}><RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} /> Reload</button>
      </div>
      {list && (
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-400">
          <span>{list.length} services, {list.filter(s => s.hidden).length} hidden. Showing {shown.length}.</span>
          {orderable.length > 0 && <>
            <button onClick={() => setHidden(orderable.map(s => s.id), true)} className={ghost}><EyeOff className="w-3 h-3" /> Hide these {orderable.length}</button>
            <button onClick={() => setHidden(orderable.map(s => s.id), false)} className={ghost}><Eye className="w-3 h-3" /> Show these {orderable.length}</button>
          </>}
          {shown.length > 0 && <>
            <button onClick={bulkPercent} className={ghost}>Set price for these {shown.length}</button>
            <button onClick={() => setPrice(shown.map(x => x.id), { price: null }, 'Back to automatic prices.')} className={ghost}><Undo2 className="w-3 h-3" /> Automatic prices</button>
          </>}
        </div>
      )}
      {list === null ? <div className="skeleton h-40 rounded-2xl" /> : (
        <div className={card + ' !p-0 overflow-hidden'}>
          <div className="divide-y divide-slate-800 max-h-[32rem] overflow-y-auto">
            {visible.map(s => (
              <div key={s.id} className={`px-4 py-3 flex items-center gap-3 text-xs ${s.hidden || !s.orderable ? 'opacity-55' : ''}`}>
                <div className="min-w-0 flex-1">
                  <div className="font-semibold text-slate-50 leading-snug">#{s.id} {s.name}</div>
                  <div className="text-[10px] text-slate-500 mt-0.5">{s.category} • Min {s.min.toLocaleString()} • Max {s.max.toLocaleString()} • provider ${s.rate}/1000 • sells {money(s.per1000)}/1000{s.refill ? ' • refill' : ''}{s.cancel ? ' • cancel' : ''}</div>
                  {!s.orderable && <div className="text-[10px] text-amber-700 font-bold mt-0.5">Type “{s.type}” needs extra details, so customers cannot order it</div>}
                </div>
                {s.orderable && (edit?.id === s.id ? (
                  <form onSubmit={e => { e.preventDefault(); setPrice([s.id], { price: edit.v.trim() ? Number(edit.v) : null }, edit.v.trim() ? 'Price saved.' : 'Back to automatic price.'); }} className="flex gap-1.5 shrink-0"><input autoFocus className={input + ' !w-24 !py-1.5'} inputMode="decimal" placeholder="auto" value={edit.v} onChange={e => setEdit({ id: s.id, v: e.target.value })} /><button className={primary + ' !py-1.5'}>Save</button></form>
                ) : (
                  <button onClick={() => setEdit({ id: s.id, v: s.override ? String(s.override) : '' })} className="text-[11px] font-mono font-bold text-emerald-700 hover:underline shrink-0">{money(s.per1000)}/1000{s.override ? ' (set)' : ''}</button>
                ))}
                {s.orderable && <button onClick={() => setHidden([s.id], !s.hidden)} className={ghost}>{s.hidden ? <><Eye className="w-3 h-3" /> Show</> : <><EyeOff className="w-3 h-3" /> Hide</>}</button>}
              </div>
            ))}
            {shown.length === 0 && <div className="p-8 text-center text-xs text-slate-500">No services match.</div>}
            {shown.length > limit && <button onClick={() => setLimit(l => l + 150)} className="w-full p-3 text-xs font-bold text-emerald-700 hover:bg-slate-800">Show more ({shown.length - limit} left)</button>}
          </div>
        </div>
      )}
    </div>
  );
};

const Orders: React.FC<{ onFeedback: Feedback }> = ({ onFeedback }) => {
  const [orders, setOrders] = useState<AdminBoostOrder[] | null>(null);
  const [names, setNames] = useState<Record<string, string>>({});
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [syncing, setSyncing] = useState(false);

  const load = useCallback(async () => {
    try { const r = await api.admin.getBoostOrdersAdmin(search, status); setOrders(r.orders); setNames(r.serverNames); }
    catch (e: any) { setOrders([]); onFeedback({ type: 'error', message: e.message || 'Could not load orders.' }); }
  }, [search, status, onFeedback]);
  useEffect(() => { const t = setTimeout(load, search ? 300 : 0); return () => clearTimeout(t); }, [load, search]);

  const sync = async () => {
    setSyncing(true);
    try { const r = await api.admin.syncBoostOrders(); onFeedback({ type: 'success', message: r.changed ? `${r.changed} order(s) updated.` : 'Everything is up to date.' }); load(); }
    catch (e: any) { onFeedback({ type: 'error', message: e.message || 'Sync failed.' }); }
    finally { setSyncing(false); }
  };
  const refund = async (o: AdminBoostOrder) => {
    const reason = await promptDialog({ title: `Refund ${money(o.charge)}?`, message: `Returned to ${o.customerEmail}. Order ${o.orderNo} will be closed.`, label: 'Reason', placeholder: 'e.g. Provider could not deliver', required: true, confirmText: 'Refund', tone: 'danger' });
    if (!reason) return;
    try { await api.admin.refundBoostOrder(o.id, reason.trim()); onFeedback({ type: 'success', message: `Refunded ${money(o.charge)}.` }); load(); }
    catch (e: any) { onFeedback({ type: 'error', message: e.message || 'Refund failed.' }); }
  };

  const review = (orders || []).filter(o => o.status === 'REVIEW').length;
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative flex-1 min-w-[200px]"><Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" /><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Order number, customer, link or service" className={input + ' pl-9'} /></div>
        <div className="w-full sm:w-48"><Select value={status} onChange={setStatus} title="Status" options={[{ value: '', label: 'All statuses' }, ...['REVIEW', 'PENDING', 'IN_PROGRESS', 'COMPLETED', 'PARTIAL', 'CANCELED'].map(s => ({ value: s, label: s.replace('_', ' ') }))]} /></div>
        <button onClick={sync} disabled={syncing} className={ghost}><RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} /> Check with provider</button>
      </div>
      {review > 0 && <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-xs text-rose-700">{review} order(s) could not be confirmed with the provider. Check the provider's own order list, then refund the customer if it was not placed.</div>}
      {orders === null ? <div className="skeleton h-40 rounded-2xl" /> : orders.length === 0 ? <div className={card + ' text-center text-xs text-slate-500 py-10'}>No boost orders found.</div> : (
        <div className="space-y-2">
          {orders.map(o => (
            <div key={o.id} className={card + ' !p-4 space-y-2'}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-sm font-bold text-slate-50 leading-snug"><span className="font-mono">{o.orderNo}</span> {o.serviceName}</div>
                  <div className="text-[10px] text-slate-500">{names[o.serverId] || o.serverId} • {o.customerName} ({o.customerEmail}) • {new Date(o.createdAt).toLocaleString()}</div>
                </div>
                <span className={`text-[10px] font-bold px-2.5 py-1 rounded-full ${STATUS_CLS[o.status] || ''}`}>{o.status.replace('_', ' ')}</span>
              </div>
              <div className="text-[11px] text-slate-400 break-all">{o.link}</div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                <span>Qty <b className="font-mono text-slate-50">{o.quantity.toLocaleString()}</b> • Paid <b className="font-mono text-slate-50">{money(o.charge)}</b> • Cost <b className="font-mono text-slate-50">{money(o.cost)}</b> • Provider order <b className="font-mono text-slate-50">{o.providerOrderId || 'none'}</b>{o.remains !== null && <> • Remains <b className="font-mono text-slate-50">{o.remains}</b></>}{o.refunded && <b className="text-sky-700"> • Refunded {money(o.refundAmount)}</b>}</span>
                {!o.refunded && o.status !== 'COMPLETED' && <button onClick={() => refund(o)} className={ghost}><Undo2 className="w-3 h-3" /> Refund</button>}
              </div>
              {o.note && <div className="text-[10px] text-amber-700">{o.note}</div>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
