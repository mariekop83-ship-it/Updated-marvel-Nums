import React, { useEffect, useState } from 'react';
import { api } from '../api/client';

const box = 'rounded-2xl border border-slate-800 bg-slate-900 p-4 space-y-3';
const input = 'w-full rounded-xl bg-slate-950 border border-slate-700 px-3 py-2.5 text-slate-50';
const btn = 'px-4 py-2.5 rounded-xl bg-emerald-500 text-white text-sm font-bold';
const plain = 'px-4 py-2.5 rounded-xl bg-slate-800 text-slate-200 text-sm font-bold';
const money = (n: number) => `₦${Number(n).toLocaleString()}`;

export const AdminPerks: React.FC = () => {
  const [d, setD] = useState<any>(null);
  const [msg, setMsg] = useState('');
  const [off, setOff] = useState('');
  const [p, setP] = useState({ code: '', amount: '', maxUses: '', perUser: '1' });
  const [picked, setPicked] = useState<string[]>([]);
  const [email, setEmail] = useState('');
  const [note, setNote] = useState('');
  const [subject, setSubject] = useState('');
  const run = (path: string, method = 'GET', body?: unknown, ok = 'Saved') =>
    api.raw('/admin/perks' + path, method, body).then(r => { setD(r); setMsg(method === 'GET' ? '' : r.sent !== undefined ? `Emails sent: ${r.sent}. Failed: ${r.failed}.` : ok); }).catch(e => setMsg(e.message));
  useEffect(() => { run(''); }, []);
  if (!d) return <p className="text-slate-400">{msg || 'Loading…'}</p>;
  const labels = { code: 'Code (e.g. MARVEL200)', amount: 'Amount off (₦)', maxUses: 'Total uses allowed', perUser: 'Limit per person' };

  return (
    <div className="space-y-4 max-w-2xl">
      {msg && <div className="rounded-xl bg-emerald-500/10 px-4 py-3 text-sm text-emerald-700">{msg}</div>}
      <div className={box}>
        <h3 className="font-bold text-slate-50">Discount on Marketplace, Pictures and Tools</h3>
        <p className="text-sm text-slate-400">{d.discount ? `${money(d.discount)} off is ON` : 'No discount running'}. It can take a price below your cost, so check your margin.</p>
        <input className={input} inputMode="decimal" placeholder="e.g. 100" value={off} onChange={e => setOff(e.target.value)} />
        <div className="flex gap-2">
          <button className={btn} onClick={() => off && run('/discount', 'POST', { amount: off })}>Apply</button>
          <button className={plain} onClick={() => run('/discount', 'POST', { amount: 0 }, 'Discount cancelled')}>Cancel discount</button>
        </div>
      </div>
      <div className={box}>
        <h3 className="font-bold text-slate-50">Promo codes</h3>
        {(Object.keys(labels) as (keyof typeof labels)[]).map(k => (
          <label key={k} className="block text-xs text-slate-400">{labels[k]}
            <input className={input} value={p[k]} onChange={e => setP({ ...p, [k]: e.target.value })} />
          </label>
        ))}
        <button className={btn} onClick={() => run('/promos', 'POST', p, 'Promo code created')}>Create code</button>
        {d.promos.map((x: any) => (
          <div key={x.id} className="flex items-center justify-between gap-2 border-t border-slate-800 pt-3 text-sm">
            <span className="text-slate-200"><b>{x.code}</b> · {money(x.amount)} off · used {x.used}/{x.maxUses} · {x.perUser} per person</span>
            <button className={plain} onClick={() => run('/promos/' + x.id, 'DELETE', undefined, 'Deleted')}>Delete</button>
          </div>
        ))}
      </div>
      <div className={box}>
        <h3 className="font-bold text-slate-50">Top spenders and messages</h3>
        {d.top.map((u: any, i: number) => (
          <label key={u.id} className="flex items-start gap-3 text-sm border-t border-slate-800 pt-2">
            <input type="checkbox" className="mt-1" checked={picked.includes(u.id)} onChange={() => setPicked(v => v.includes(u.id) ? v.filter(i => i !== u.id) : [...v, u.id])} />
            <span className="flex-1 min-w-0 break-words text-slate-200"><b>{i + 1}. {u.name}</b> · {money(u.spent)}<br />{u.email}{u.note && <em className="block text-slate-500">Showing: {u.note}</em>}</span>
          </label>
        ))}
        {!d.top.length && <p className="text-sm text-slate-500">No purchases yet.</p>}
        <input className={input} placeholder="Or type customer emails, separated by commas" value={email} onChange={e => setEmail(e.target.value)} />
        <input className={input} placeholder="Email subject (for email only)" value={subject} onChange={e => setSubject(e.target.value)} />
        <textarea className={input} rows={6} placeholder="Your message" value={note} onChange={e => setNote(e.target.value)} />
        <div className="flex flex-wrap gap-2">
          <button className={btn} onClick={() => note.trim() && run('/notify', 'POST', { ids: picked, email, message: note }, 'Message sent')}>Send in app</button>
          <button className={plain} onClick={() => note.trim() && run('/email', 'POST', { ids: picked, email, subject, message: note }, 'Email sent')}>Send by email only</button>
          <button className={plain} onClick={() => run('/notify', 'POST', { ids: picked, email, message: '' }, 'Message removed')}>Remove message</button>
        </div>
      </div>
    </div>
  );
};
