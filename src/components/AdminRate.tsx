import React, { useEffect, useState } from 'react';
import { api } from '../api/client';

/** One dollar rate for every dollar-priced provider. */
export const AdminRate: React.FC = () => {
  const [rate, setRate] = useState('');
  const [msg, setMsg] = useState('');
  useEffect(() => { api.admin.getSettings().then(r => setRate(String(r.settings.usdToNgn ?? 1600))).catch(e => setMsg(e.message)); }, []);
  const save = async () => {
    try { await api.admin.updateSettings({ usdToNgn: Number(rate) }); setMsg(`Saved: $1 = ₦${Number(rate).toLocaleString()}`); }
    catch (e: any) { setMsg(e.message); }
  };
  return (
    <div className="max-w-md rounded-2xl bg-slate-900 border border-slate-800 p-5 space-y-3">
      <h2 className="text-lg font-extrabold text-slate-50">Dollar Rate</h2>
      <p className="text-xs text-slate-400">Used by Grizzly SMS, SMS-COOL, Boosting and Marketplace 4. Prices you typed by hand in naira do not change.</p>
      <label className="block text-xs font-bold text-slate-300">₦ for $1
        <input type="number" min="1" value={rate} onChange={e => setRate(e.target.value)} className="mt-1 w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-3 text-base text-slate-50 font-mono" />
      </label>
      <button onClick={save} disabled={!(Number(rate) >= 1)} className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold disabled:opacity-50">Save rate</button>
      {msg && <p role="status" className="text-xs text-slate-300">{msg}</p>}
    </div>
  );
};
