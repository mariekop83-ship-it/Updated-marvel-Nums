import React, { useEffect, useState } from 'react';
import { Select } from './ui/Select';
import { Loader2, Save, Zap } from 'lucide-react';
import { api } from '../api/client';

type Feedback = (f: { type: 'success' | 'error'; message: string }) => void;
const card = 'p-5 rounded-2xl bg-slate-900 border border-slate-800';
const input = 'w-full rounded-xl bg-slate-950 border border-slate-700 focus:border-emerald-500 outline-none px-3 py-2.5 text-sm text-slate-50 placeholder:text-slate-500';
const label = 'block text-[10px] uppercase tracking-wider font-bold text-slate-500 mb-1';
const money = (n: number) => `₦${Math.round(Number(n) || 0).toLocaleString()}`;

/** Admin: Airtime, Data & Cable (VTUGATE): key, switch, profit, fixed plan prices, and orders to check. */
export const AdminVtu: React.FC<{ onFeedback: Feedback }> = ({ onFeedback }) => {
  const [d, setD] = useState<any>(null);
  const [apiKey, setApiKey] = useState('');
  const [saving, setSaving] = useState(false);
  const [orders, setOrders] = useState<any[] | null>(null);
  const [kind, setKind] = useState<'data' | 'cable'>('data');
  const [nets, setNets] = useState<{ id: string; name: string }[]>([]);
  const [net, setNet] = useState('');
  const [plans, setPlans] = useState<any[] | null>(null);
  const [fixed, setFixed] = useState<Record<string, string>>({});

  const load = async () => {
    try { setD(await api.admin.vtuConfig()); } catch (e: any) { onFeedback({ type: 'error', message: e.message }); }
    api.admin.vtuOrders().then(setOrders).catch(() => setOrders([]));
  };
  useEffect(() => { load(); /* eslint-disable-next-line */ }, []);
  useEffect(() => {
    setNets([]); setNet(''); setPlans(null);
    api.admin.vtuServices(kind === 'data' ? 'data' : 'tv').then(r => { setNets(r.services); if (r.services[0]) setNet(r.services[0].id); }).catch(() => {});
  }, [kind]);
  useEffect(() => {
    setPlans(null); setFixed({});
    if (!net) return;
    api.admin.vtuPlans(kind, net).then(r => setPlans(r.plans)).catch(e => { onFeedback({ type: 'error', message: e.message }); setPlans([]); });
    // eslint-disable-next-line
  }, [net, kind]);

  const save = async (patch: Record<string, unknown>, ok = 'Saved.') => {
    setSaving(true);
    try { const r = await api.admin.vtuSaveConfig(patch); setD((x: any) => ({ ...x, config: r.config })); onFeedback({ type: 'success', message: ok }); return true; }
    catch (e: any) { onFeedback({ type: 'error', message: e.message }); return false; }
    finally { setSaving(false); }
  };
  const setPrice = async (p: any, value: string) => {
    try { await api.admin.vtuOverride({ kind, service_id: p.service_id, code: p.code, price: value }); onFeedback({ type: 'success', message: value ? 'Fixed price saved.' : 'Back to automatic price.' }); const r = await api.admin.vtuPlans(kind, net); setPlans(r.plans); }
    catch (e: any) { onFeedback({ type: 'error', message: e.message }); }
  };
  const resolve = async (id: string, action: 'success' | 'refund') => {
    try { await api.admin.vtuResolve(id, action); onFeedback({ type: 'success', message: action === 'refund' ? 'Customer refunded.' : 'Marked as delivered.' }); load(); }
    catch (e: any) { onFeedback({ type: 'error', message: e.message }); }
  };
  if (!d) return <div className="skeleton h-40 rounded-2xl" />;
  const c = d.config;
  const Num = ({ k, name }: { k: string; name: string }) => (
    <div><label className={label}>{name}</label><input className={input} type="number" min={0} defaultValue={c[k]} onBlur={e => { if (String(e.target.value) !== String(c[k])) save({ [k]: e.target.value }); }} /></div>
  );
  const review = (orders || []).filter(o => o.status === 'review');

  return (
    <div className="space-y-5">
      <div><h2 className="text-lg font-extrabold text-slate-50">Airtime, Data & Cable</h2><p className="text-xs text-slate-400">Runs on VTUGATE. Customers pay your price; VTUGATE is paid from your VTUGATE balance.</p></div>

      <div className={card + ' space-y-3'}>
        <div className="flex items-center justify-between gap-2"><div className="text-sm font-bold text-slate-50 flex items-center gap-2"><Zap className="w-4 h-4 text-emerald-700" />VTUGATE key</div>
          <span className={`text-xs font-bold px-2.5 py-1 rounded-full ${c.keySet ? 'bg-emerald-500/15 text-emerald-700' : 'bg-rose-500/10 text-rose-600'}`}>{c.keySet ? `Set ${c.keyHint}` : 'Not set'}</span></div>
        <div className="flex gap-2"><input className={input} type="password" placeholder="Paste your VTUGATE API key" value={apiKey} onChange={e => setApiKey(e.target.value)} autoComplete="off" />
          <button disabled={saving || !apiKey.trim()} onClick={async () => { if (await save({ apiKey }, 'Key saved.')) { setApiKey(''); load(); } }} className="px-4 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-bold disabled:opacity-50 inline-flex items-center gap-1.5">{saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}Save</button></div>
        <div className="text-xs text-slate-300">VTUGATE balance: {d.balance !== null && d.balance !== undefined ? <b className="text-emerald-700">{money(d.balance)}</b> : <span className="text-rose-600">{d.balanceError || 'unknown'}</span>}</div>
        <p className="text-[11px] text-slate-500">You can also set it as VTUGATE_API_KEY in Render. A key saved here is used first.</p>
      </div>

      <div className={card + ' space-y-3'}>
        <label className="flex items-center justify-between gap-3 text-sm font-bold text-slate-200 cursor-pointer">Service is on<input type="checkbox" className="w-5 h-5 accent-emerald-500" checked={!!c.enabled} onChange={e => save({ enabled: e.target.checked }, e.target.checked ? 'Switched on.' : 'Switched off.')} /></label>
        <div><label className={label}>Message customers see when it is off</label><input className={input} defaultValue={c.maintenanceMessage} onBlur={e => { if (e.target.value !== c.maintenanceMessage) save({ maintenanceMessage: e.target.value }); }} /></div>
      </div>

      <div className={card + ' space-y-3'}>
        <div className="text-sm font-bold text-slate-50">Your profit (percent added to VTUGATE's price)</div>
        <div className="grid grid-cols-3 gap-3"><Num k="airtimePct" name="Airtime %" /><Num k="dataPct" name="Data %" /><Num k="cablePct" name="Cable TV %" /></div>
        <div className="grid grid-cols-2 gap-3"><Num k="airtimeMin" name="Smallest airtime ₦" /><Num k="airtimeMax" name="Biggest airtime ₦ (max 5000)" /></div>
      </div>

      <div className={card + ' space-y-3'}>
        <div className="text-sm font-bold text-slate-50">Plan prices</div>
        <p className="text-[11px] text-slate-500">Leave a plan empty to use the automatic price. Type your own price to fix it (it can never be lower than VTUGATE's price).</p>
        <div className="flex gap-2"><button onClick={() => setKind('data')} className={`px-3 py-2 rounded-xl text-xs font-bold ${kind === 'data' ? 'bg-emerald-500 text-white' : 'bg-slate-800 text-slate-300'}`}>Data</button><button onClick={() => setKind('cable')} className={`px-3 py-2 rounded-xl text-xs font-bold ${kind === 'cable' ? 'bg-emerald-500 text-white' : 'bg-slate-800 text-slate-300'}`}>Cable TV</button></div>
        <Select value={net} onChange={setNet} title="Network or provider" className="!bg-slate-950" options={nets.map(n => ({ value: n.id, label: n.name }))} />
        {plans === null ? <div className="skeleton h-24 rounded-xl" /> : plans.length === 0 ? <div className="text-xs text-slate-400">No plans loaded.</div> : (
          <div className="space-y-2">{plans.map(p => (
            <div key={p.code + p.service_id} className="p-3 rounded-xl bg-slate-950 border border-slate-800 text-xs space-y-2">
              <div className="font-bold text-slate-50 break-words">{p.name}</div>
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-slate-400">Cost {money(p.cost)} · Automatic {money(p.markupPrice)} · <b className="text-emerald-700">Selling {money(p.price)}</b>{p.fixed ? ' (fixed)' : ''}</div>
              <div className="flex gap-2"><input className={input} type="number" min={0} placeholder={p.fixed ? String(p.fixed) : 'Fixed price ₦'} value={fixed[p.code] ?? ''} onChange={e => setFixed({ ...fixed, [p.code]: e.target.value })} />
                <button onClick={() => setPrice(p, fixed[p.code] ?? '')} className="px-3 rounded-xl bg-emerald-500 text-white font-bold shrink-0">Set</button>
                {p.fixed && <button onClick={() => setPrice(p, '')} className="px-3 rounded-xl bg-slate-800 text-slate-300 font-bold shrink-0">Reset</button>}</div>
            </div>))}</div>
        )}
      </div>

      <div className={card + ' space-y-3'}>
        <div className="text-sm font-bold text-slate-50">Orders to check {review.length > 0 && <span className="ml-2 px-2 py-0.5 rounded-full bg-amber-500 text-white text-[10px]">{review.length}</span>}</div>
        <p className="text-[11px] text-slate-500">When VTUGATE does not answer, the customer's money is held. Check on VTUGATE, then mark it delivered or refund the customer.</p>
        {orders === null ? <div className="skeleton h-16 rounded-xl" /> : orders.length === 0 ? <div className="text-xs text-slate-400">No orders yet.</div> : (
          <div className="space-y-2">{orders.slice(0, 40).map(o => (
            <div key={o.id} className="p-3 rounded-xl bg-slate-950 border border-slate-800 text-xs space-y-1">
              <div className="flex items-center justify-between gap-2"><span className="font-bold text-slate-50 truncate">{o.label}</span><span className="font-mono text-emerald-700 shrink-0">{money(o.charged)}</span></div>
              <div className="text-slate-400 truncate">{o.user} · {new Date(o.createdAt).toLocaleString()} · <b className={o.status === 'review' ? 'text-amber-700' : 'text-slate-200'}>{o.status}</b></div>
              {o.status === 'review' && <div className="flex gap-3 pt-1"><button onClick={() => resolve(o.id, 'success')} className="text-emerald-700 font-bold">Mark delivered</button><button onClick={() => resolve(o.id, 'refund')} className="text-amber-700 font-bold">Refund customer</button></div>}
            </div>))}</div>
        )}
      </div>
    </div>
  );
};
