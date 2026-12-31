import React, { useEffect, useState } from 'react';
import { request } from '../api/client';

/** Admin settings for the OTPSuite renter. */
export const AdminOtpSuite: React.FC = () => {
  const [c, setC] = useState<any>(null);
  const [key, setKey] = useState(''); const [msg, setMsg] = useState('');
  const [country, setCountry] = useState('US'); const [rows, setRows] = useState<any[]>([]);
  useEffect(() => { request<any>('/admin/otp/config').then(setC).catch(e => setMsg(e.message)); }, []);
  if (!c) return <div className="p-4 text-xs text-slate-400">{msg || 'Loading rental settings…'}</div>;
  const save = async (next = c) => {
    try { setC(await request<any>('/admin/otp/config', { method: 'PUT', body: JSON.stringify({ ...next, apiKey: key }) })); setKey(''); setMsg('Saved. Load prices again to see changes.'); setRows([]); }
    catch (e: any) { setMsg(e.message); }
  };
  const load = () => { setMsg('Loading…'); request<any[]>(`/admin/otp/prices?country=${country}`).then(r => { setRows(r); setMsg(r.length ? '' : 'Nothing found.'); }).catch(e => setMsg(e.message)); };
  const input = 'w-full p-2.5 rounded-xl bg-slate-950 border border-slate-800 text-sm text-slate-50';
  const btn = 'px-3 py-2 rounded-xl bg-emerald-500 text-white text-xs font-bold';
  return (
    <section className="p-4 rounded-2xl bg-slate-900 border border-slate-800 space-y-3 mb-4">
      <h2 className="text-sm font-extrabold text-slate-50">OTPSuite (Server I renting)</h2>
      <label className="flex items-center gap-2 text-sm text-slate-200"><input type="checkbox" checked={c.enabled} onChange={e => save({ ...c, enabled: e.target.checked })} />OTPSuite is on</label>
      <label className="block text-xs text-slate-400">Profit in percent<input className={input} type="number" min="0" value={c.markupPercent} onChange={e => setC({ ...c, markupPercent: e.target.value })} /></label>
      <label className="block text-xs text-slate-400">Extra profit in ₦ on every rental<input className={input} type="number" min="0" value={c.markupNgn} onChange={e => setC({ ...c, markupNgn: e.target.value })} /></label>
      <label className="block text-xs text-slate-400">API key {c.keyHint ? `(saved ${c.keyHint})` : '(not set)'}<input className={input} type="password" autoComplete="new-password" value={key} onChange={e => setKey(e.target.value)} placeholder="Leave empty to keep it" /></label>
      <button className={btn} onClick={() => save()}>Save</button>
      <div className="flex gap-2"><input className={input} value={country} maxLength={3} onChange={e => setCountry(e.target.value.toUpperCase())} aria-label="Country code" /><button className={btn} onClick={load}>Load prices</button></div>
      {msg && <div className="text-xs text-slate-400">{msg}</div>}
      {rows.map(r => (
        <div key={r.id} className="p-3 rounded-xl bg-slate-950 border border-slate-800 space-y-2">
          <div className="text-sm font-bold text-slate-50">{r.name} · {r.days ? `${r.days} days` : 'one-time'}</div>
          <div className="text-xs text-slate-400">Cost ₦{r.cost} · Customer pays ₦{r.price}{r.off ? ' · OFF' : ''}</div>
          <div className="flex gap-2 items-center">
            <input className={input} type="number" min="0" placeholder="Fixed price (empty = automatic)" defaultValue={c.fixed[r.id] || ''} onChange={e => { const fixed = { ...c.fixed }; if (e.target.value) fixed[r.id] = Number(e.target.value); else delete fixed[r.id]; setC({ ...c, fixed }); }} />
            <label className="text-xs text-slate-200 flex gap-1"><input type="checkbox" checked={c.off.includes(r.id)} onChange={e => setC({ ...c, off: e.target.checked ? [...c.off, r.id] : c.off.filter((x: string) => x !== r.id) })} />Off</label>
          </div>
        </div>))}
      {rows.length > 0 && <button className={btn} onClick={() => save()}>Save prices</button>}
    </section>
  );
};
