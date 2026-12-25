import React, { useEffect, useState } from 'react';
import { Select } from './ui/Select';
import { api } from '../api/client';
import { confirmDialog, promptDialog } from './ui/Dialogs';

type Feedback = (f: { type: 'success' | 'error'; message: string }) => void;
const card = 'p-5 rounded-2xl bg-slate-900 border border-slate-800';
const input = 'w-full rounded-xl bg-slate-950 border border-slate-700 focus:border-emerald-500 outline-none px-3 py-2.5 text-sm text-slate-50 placeholder:text-slate-500';
const label = 'block text-[10px] uppercase tracking-wider font-bold text-slate-500 mb-1';
const money = (n: number) => `₦${Math.round(Number(n) || 0).toLocaleString()}`;

/** Admin: Telegram Tick. The switch, the packages you sell, and the orders you complete by hand. */
export const AdminTick: React.FC<{ onFeedback: Feedback }> = ({ onFeedback }) => {
  const [s, setS] = useState<any>(null); const [pkgs, setPkgs] = useState<any[]>([]); const [orders, setOrders] = useState<any[] | null>(null);
  const [form, setForm] = useState({ months: '', price: '', label: '' }); const [filter, setFilter] = useState('processing');
  const fail = (e: any) => onFeedback({ type: 'error', message: e.message || 'Something went wrong.' });
  const load = () => {
    api.raw('/admin/telegram-tick/settings').then(setS).catch(fail);
    api.raw<any[]>('/admin/telegram-tick/packages').then(setPkgs).catch(fail);
    api.raw<any[]>(`/admin/telegram-tick/orders${filter ? '?status=' + filter : ''}`).then(setOrders).catch(fail);
  };
  useEffect(() => { load(); /* eslint-disable-next-line */ }, [filter]);

  const saveSettings = async (patch: Record<string, unknown>) => { try { await api.raw('/admin/telegram-tick/settings', 'PUT', patch); onFeedback({ type: 'success', message: 'Saved.' }); load(); } catch (e) { fail(e); } };
  const addPkg = async () => { try { await api.raw('/admin/telegram-tick/packages', 'POST', form); setForm({ months: '', price: '', label: '' }); onFeedback({ type: 'success', message: 'Package added.' }); load(); } catch (e) { fail(e); } };
  const togglePkg = async (p: any) => { try { await api.raw(`/admin/telegram-tick/packages/${p.id}`, 'PUT', { active: !p.active }); load(); } catch (e) { fail(e); } };
  const priceOf = async (p: any) => { const v = await promptDialog({ title: `New price for ${p.months} months`, defaultValue: String(p.price), required: true }); if (v === null) return; try { await api.raw(`/admin/telegram-tick/packages/${p.id}`, 'PUT', { price: v }); load(); } catch (e) { fail(e); } };
  const delPkg = async (p: any) => { if (!(await confirmDialog({ title: 'Delete this package?', tone: 'danger', confirmText: 'Delete' }))) return; try { await api.raw(`/admin/telegram-tick/packages/${p.id}`, 'DELETE'); load(); } catch (e) { fail(e); } };
  const setStatus = async (o: any, status: 'completed' | 'cancelled') => {
    const note = await promptDialog({ title: status === 'completed' ? 'Mark as completed' : 'Cancel and refund', message: status === 'completed' ? 'Add a note for the customer (optional).' : `The customer gets ${money(o.price)} back. Add the reason (optional).`, placeholder: 'Note', defaultValue: '' });
    if (note === null) return;
    try { await api.raw(`/admin/telegram-tick/orders/${o.id}`, 'PUT', { status, note }); onFeedback({ type: 'success', message: status === 'completed' ? 'Completed. The customer was told.' : 'Cancelled and refunded.' }); load(); } catch (e) { fail(e); }
  };
  if (!s) return <div className="skeleton h-40 rounded-2xl" />;

  return (
    <div className="space-y-5">
      <div><h2 className="text-lg font-extrabold text-slate-50">Telegram Tick {s.processing > 0 && <span className="ml-2 px-2 py-0.5 rounded-full bg-amber-500 text-white text-[10px] align-middle">{s.processing} waiting</span>}</h2><p className="text-xs text-slate-400">Customers order and pay from the wallet. You do the verification, then mark the order completed. Cancelling refunds them.</p></div>

      <div className={card + ' space-y-3'}>
        <label className="flex items-center justify-between gap-3 text-sm font-bold text-slate-200 cursor-pointer">Service is on<input type="checkbox" className="w-5 h-5 accent-emerald-500" checked={!!s.enabled} onChange={e => saveSettings({ enabled: e.target.checked })} /></label>
        <div><label className={label}>Notice shown to customers (optional)</label><textarea className={input} rows={2} defaultValue={s.notice} onBlur={e => { if (e.target.value !== s.notice) saveSettings({ notice: e.target.value }); }} /></div>
        <p className="text-[11px] text-slate-500">New orders are sent to your Telegram admin chat if Telegram alerts are set up in Settings.</p>
      </div>

      <div className={card + ' space-y-3'}>
        <div className="text-sm font-bold text-slate-50">Packages</div>
        <div className="grid grid-cols-3 gap-2"><input className={input} type="number" min={1} placeholder="Months" value={form.months} onChange={e => setForm({ ...form, months: e.target.value })} /><input className={input} type="number" min={1} placeholder="Price ₦" value={form.price} onChange={e => setForm({ ...form, price: e.target.value })} /><input className={input} placeholder="Tag (optional)" value={form.label} onChange={e => setForm({ ...form, label: e.target.value })} /></div>
        <button onClick={addPkg} disabled={!form.months || !form.price} className="px-4 py-2.5 rounded-xl bg-emerald-500 text-white text-xs font-bold disabled:opacity-50">Add package</button>
        {pkgs.map(p => (
          <div key={p.id} className="flex items-center justify-between gap-2 p-3 rounded-xl bg-slate-950 border border-slate-800 text-xs">
            <span className="text-slate-200 font-bold">{p.months} {p.months === 1 ? 'month' : 'months'}{p.label ? ` · ${p.label}` : ''} · <span className="font-mono text-emerald-700">{money(p.price)}</span>{!p.active && <span className="text-slate-500"> (hidden)</span>}</span>
            <span className="flex items-center gap-3 shrink-0"><button onClick={() => priceOf(p)} className="text-slate-300 font-bold">Price</button><button onClick={() => togglePkg(p)} className="text-amber-700 font-bold">{p.active ? 'Hide' : 'Show'}</button><button onClick={() => delPkg(p)} className="text-rose-600 font-bold">Delete</button></span>
          </div>))}
      </div>

      <div className={card + ' space-y-3'}>
        <div className="flex items-center justify-between gap-2"><div className="text-sm font-bold text-slate-50">Orders</div>
          <Select value={filter} onChange={setFilter} compact title="Show orders" options={[{ value: 'processing', label: 'Waiting' }, { value: 'completed', label: 'Completed' }, { value: 'cancelled', label: 'Cancelled' }, { value: '', label: 'All' }]} /></div>
        {orders === null ? <div className="skeleton h-16 rounded-xl" /> : orders.length === 0 ? <div className="text-xs text-slate-400">No orders here.</div> : orders.map(o => (
          <div key={o.id} className="p-3 rounded-xl bg-slate-950 border border-slate-800 text-xs space-y-1.5">
            <div className="flex items-center justify-between gap-2"><span className="font-extrabold text-slate-50 text-sm">@{o.username}</span><span className="font-mono text-emerald-700">{money(o.price)}</span></div>
            <div className="text-slate-400">{o.months} {o.months === 1 ? 'month' : 'months'} · {o.userName || '-'} ({o.userEmail || '-'}) · {o.ref} · <b className="text-slate-200">{o.status}</b></div>
            <div className="text-slate-500">{new Date(o.createdAt).toLocaleString()}{o.adminNote ? ` · ${o.adminNote}` : ''}</div>
            {o.status === 'processing' && <div className="flex gap-3 pt-1"><button onClick={() => setStatus(o, 'completed')} className="text-emerald-700 font-bold">Mark completed</button><button onClick={() => setStatus(o, 'cancelled')} className="text-rose-600 font-bold">Cancel and refund</button></div>}
          </div>))}
      </div>
    </div>
  );
};
