import React, { useEffect, useState } from 'react';
import { Select } from './ui/Select';
import { Loader2, Save, RefreshCw, Smartphone } from 'lucide-react';
import { api } from '../api/client';
import { confirmDialog } from './ui/Dialogs';

type Feedback = (f: { type: 'success' | 'error'; message: string }) => void;
const card = 'p-5 rounded-2xl bg-slate-900 border border-slate-800';
const input = 'w-full rounded-xl bg-slate-950 border border-slate-700 focus:border-emerald-500 outline-none px-3 py-2.5 text-sm text-slate-50 placeholder:text-slate-500';
const label = 'block text-[10px] uppercase tracking-wider font-bold text-slate-500 mb-1';
const money = (n: number) => `₦${Math.round(n).toLocaleString()}`;

/** Admin: SMS-Cool settings (Buy Number 2, Temp Email, Rentals): key, switches, profit, fixed prices, orders. */
export const AdminSms: React.FC<{ onFeedback: Feedback }> = ({ onFeedback }) => {
  const [c, setC] = useState<any>(null);
  const [orders, setOrders] = useState<any[] | null>(null);
  const [balance, setBalance] = useState<string>('');
  const [apiKey, setApiKey] = useState('');
  const [saving, setSaving] = useState(false);
  const [ov, setOv] = useState({ kind: 'num', name: '', country: '', price: '' });
  const [domains, setDomains] = useState(''); const [sites, setSites] = useState('');
  // Browse the provider's catalogue: server -> country -> every service with its price
  const [br, setBr] = useState<{ servers: { server_number: number; name: string }[] | null; server: string; countries: { id: string; name: string }[] | null; country: string; services: any[] | null; q: string; loading: boolean; edit: { id: string; v: string } | null; limit: number }>({ servers: null, server: '', countries: null, country: '', services: null, q: '', loading: false, edit: null, limit: 100 });
  const browse = async (patch: Partial<typeof br>) => {
    const next = { ...br, ...patch }; setBr({ ...next, loading: true });
    try {
      if (!next.server) { const r = await api.admin.smsBrowse(); setBr({ ...next, servers: r.servers || [], loading: false }); }
      else if (!next.country) { const r = await api.admin.smsBrowse(Number(next.server)); setBr({ ...next, countries: r.countries || [], services: null, loading: false }); }
      else { const r = await api.admin.smsBrowse(Number(next.server), next.country); setBr({ ...next, services: r.services || [], limit: 100, loading: false }); }
    } catch (e: any) { onFeedback({ type: 'error', message: e.message || 'Could not load the provider list.' }); setBr({ ...next, loading: false }); }
  };

  const load = async () => {
    try {
      const s = await api.admin.smsStatus(); setC(s); setDomains((s.emailDomains1 || []).join(', ')); setSites((s.emailSites || []).join(', '));
      api.admin.smsOrders().then(setOrders).catch(() => setOrders([]));
    } catch (e: any) { onFeedback({ type: 'error', message: e.message }); }
  };
  useEffect(() => { load(); /* eslint-disable-next-line */ }, []);

  const save = async (patch: Record<string, unknown>, ok = 'Saved.') => {
    setSaving(true);
    try { const r = await api.admin.smsSaveConfig(patch); setC(r); onFeedback({ type: 'success', message: ok }); return true; }
    catch (e: any) { onFeedback({ type: 'error', message: e.message }); return false; }
    finally { setSaving(false); }
  };
  const checkBalance = async () => { setBalance('…'); try { const b = await api.admin.smsBalance(); setBalance(`${money(b.balance)} (US$${b.balanceUsd.toFixed(2)})`); } catch (e: any) { setBalance(''); onFeedback({ type: 'error', message: e.message }); } };
  const refund = async (id: string) => {
    if (!(await confirmDialog({ title: 'Refund this order?', message: 'The customer gets the money back in their wallet.', confirmText: 'Refund' }))) return;
    try { await api.admin.smsRefund(id); onFeedback({ type: 'success', message: 'Refunded.' }); load(); } catch (e: any) { onFeedback({ type: 'error', message: e.message }); }
  };
  if (!c) return <div className="skeleton h-40 rounded-2xl" />;

  const Num = ({ k, name }: { k: string; name: string }) => (
    <div><label className={label}>{name}</label><input className={input} type="number" min={0} defaultValue={c[k]} onBlur={e => { if (String(e.target.value) !== String(c[k])) save({ [k]: e.target.value }); }} /></div>
  );
  const Toggle = ({ k, name }: { k: string; name: string }) => (
    <label className="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-950 border border-slate-800 text-sm font-bold text-slate-200 cursor-pointer">
      {name}<input type="checkbox" className="w-5 h-5 accent-emerald-500" checked={!!c[k]} onChange={e => save({ [k]: e.target.checked }, e.target.checked ? 'Switched on.' : 'Switched off.')} />
    </label>
  );

  return (
    <div className="space-y-5">
      <div><h2 className="text-lg font-extrabold text-slate-50">Server II · Temp Email · Rentals</h2><p className="text-xs text-slate-400">All three run on SMS-Cool with one key. Prices are the provider's dollar price in naira plus your profit.</p></div>

      <div className={card + ' space-y-3'}>
        <div className="flex items-center justify-between gap-2"><div className="text-sm font-bold text-slate-50 flex items-center gap-2"><Smartphone className="w-4 h-4 text-emerald-700" />Provider key</div>
          <span className={`text-xs font-bold px-2.5 py-1 rounded-full ${c.configured ? 'bg-emerald-500/15 text-emerald-700' : 'bg-rose-500/10 text-rose-600'}`}>{c.configured ? `Set ${c.keyHint}` : 'Not set'}</span></div>
        <div className="flex gap-2"><input className={input} type="password" placeholder="Paste your SMS-Cool API key" value={apiKey} onChange={e => setApiKey(e.target.value)} autoComplete="off" />
          <button disabled={saving || !apiKey.trim()} onClick={async () => { if (await save({ apiKey }, 'Key saved.')) setApiKey(''); }} className="px-4 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-bold disabled:opacity-50 inline-flex items-center gap-1.5">{saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}Save</button></div>
        <div className="flex items-center gap-3 text-xs text-slate-400"><button onClick={checkBalance} className="px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 font-bold inline-flex items-center gap-1.5"><RefreshCw className="w-3.5 h-3.5" />Provider balance</button>{balance}</div>
        <p className="text-[11px] text-slate-500">You can also set it as SMS_COOL_API_KEY in Render. A key saved here is used first.</p>
      </div>

      <div className={card + ' space-y-3'}>
        <div className="text-sm font-bold text-slate-50">Switches</div>
        <div className="grid sm:grid-cols-3 gap-2.5"><Toggle k="enabled" name="Server II (numbers)" /><Toggle k="emailEnabled" name="Temp Email" /><Toggle k="rentalEnabled" name="Rentals" /></div>
      </div>

      <div className={card + ' space-y-3'}>
        <div className="text-sm font-bold text-slate-50">Your profit (added to the provider's price)</div>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3"><Num k="markupNgn" name="Numbers: add ₦" /><Num k="markupPercent" name="Numbers: add %" /><div className="hidden sm:block" />
          <Num k="emailMarkupNgn" name="Emails: add ₦" /><Num k="emailMarkupPercent" name="Emails: add %" /><div className="hidden sm:block" />
          <Num k="rentalMarkupNgn" name="Rentals: add ₦" /><Num k="rentalMarkupPercent" name="Rentals: add %" /></div>
        <p className="text-[11px] text-slate-500">The naira rate is the same one used for your other services (Settings, US dollar rate).</p>
      </div>

      <div className={card + ' space-y-3'}>
        <div className="text-sm font-bold text-slate-50">Fixed prices</div>
        <p className="text-[11px] text-slate-500">Set an exact price for one app, email or rental period. It replaces the automatic price. For rentals use the number of hours (for example 720), or the app name and period like "telegram|oneMonth".</p>
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
          <Select value={ov.kind} onChange={v => setOv({ ...ov, kind: v })} title="Type" className="!bg-slate-950" options={[{ value: 'num', label: 'Number' }, { value: 'email', label: 'Email' }, { value: 'rental', label: 'Rental' }]} />
          <input className={input} placeholder="Name e.g. WhatsApp" value={ov.name} onChange={e => setOv({ ...ov, name: e.target.value })} />
          <input className={input} placeholder="Country id (optional)" value={ov.country} onChange={e => setOv({ ...ov, country: e.target.value })} />
          <input className={input} type="number" placeholder="Price ₦" value={ov.price} onChange={e => setOv({ ...ov, price: e.target.value })} />
          <button disabled={saving || !ov.name.trim() || !(Number(ov.price) > 0)} onClick={async () => { if (await save({ overrides: [...(c.overrides || []), { ...ov, price: Number(ov.price) }] }, 'Price added.')) setOv({ kind: 'num', name: '', country: '', price: '' }); }} className="px-3 py-2.5 rounded-xl bg-emerald-500 text-white text-xs font-bold disabled:opacity-50">Add</button>
        </div>
        {(c.overrides || []).map((o: any, i: number) => (
          <div key={i} className="flex items-center justify-between gap-2 p-3 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-200"><span className="truncate">{o.kind} · {o.name}{o.country ? ` · ${o.country}` : ''}</span><span className="flex items-center gap-3 shrink-0"><b className="font-mono text-emerald-700">{money(o.price)}</b><button onClick={() => save({ overrides: c.overrides.filter((_: any, j: number) => j !== i) }, 'Removed.')} className="text-rose-600 font-bold">Remove</button></span></div>
        ))}
      </div>

      <div className={card + ' space-y-3'}>
        <div className="text-sm font-bold text-slate-50">Browse services and set prices</div>
        <p className="text-[11px] text-slate-500">Pick a server and a country, search any app, and set an exact price for it. Prices you set here show up in the list above.</p>
        {br.servers === null ? (
          <button onClick={() => browse({})} disabled={br.loading || !c.configured} className="px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold disabled:opacity-50 inline-flex items-center gap-1.5">{br.loading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />} Load provider list</button>
        ) : (
          <div className="space-y-3">
            <div className="grid sm:grid-cols-2 gap-2">
              <Select value={br.server} onChange={v => browse({ server: v, country: '', countries: null, services: null })} title="Server" className="!bg-slate-950" options={[{ value: '', label: 'Choose a server' }, ...br.servers.map(x => ({ value: String(x.server_number), label: x.name }))]} />
              {br.countries && <Select value={br.country} onChange={v => browse({ country: v, services: null })} title="Country" className="!bg-slate-950" options={[{ value: '', label: 'Choose a country' }, ...br.countries.map(x => ({ value: String(x.id), label: x.name }))]} />}
            </div>
            {br.loading && <div className="skeleton h-16 rounded-xl" />}
            {br.services && (() => {
              const list = br.services.filter(x => !br.q.trim() || String(x.name).toLowerCase().includes(br.q.trim().toLowerCase()));
              const setFixed = async (name: string, price: number | null) => {
                const rest = (c.overrides || []).filter((o: any) => !(o.kind === 'num' && String(o.name).toLowerCase() === name.toLowerCase() && String(o.country || '') === br.country));
                const ok = await save({ overrides: price ? [...rest, { kind: 'num', name, country: br.country, price }] : rest }, price ? 'Price saved.' : 'Back to automatic price.');
                if (ok) { setBr(b => ({ ...b, edit: null })); browse({}); }
              };
              return (
                <>
                  <input className={input} placeholder="Search apps (WhatsApp, Telegram...)" value={br.q} onChange={e => setBr({ ...br, q: e.target.value })} />
                  <div className="text-[11px] text-slate-500">{list.length} services</div>
                  <div className="rounded-xl border border-slate-800 divide-y divide-slate-800 bg-slate-950 max-h-[28rem] overflow-y-auto">
                    {list.slice(0, br.limit).map(x => (
                      <div key={x.id} className="p-3 flex flex-wrap items-center gap-2 text-xs">
                        <div className="flex-1 min-w-[140px]"><div className="font-bold text-slate-50">{x.name}</div><div className="text-[10px] text-slate-500">cost {money(x.costNgn)}</div></div>
                        {br.edit?.id === x.id ? (
                          <form onSubmit={e => { e.preventDefault(); setFixed(x.name, Number(br.edit!.v) > 0 ? Number(br.edit!.v) : null); }} className="flex gap-1.5"><input autoFocus className={input + ' !w-24 !py-1.5'} inputMode="decimal" placeholder="auto" value={br.edit.v} onChange={e => setBr({ ...br, edit: { id: x.id, v: e.target.value } })} /><button className="px-3 rounded-xl bg-emerald-500 text-white text-xs font-bold">Save</button></form>
                        ) : (
                          <button onClick={() => setBr({ ...br, edit: { id: x.id, v: x.override ? String(x.sellPrice) : '' } })} className="font-mono font-bold text-emerald-700 hover:underline">sell {money(x.sellPrice)}{x.override ? ' (set)' : ''}</button>
                        )}
                      </div>
                    ))}
                    {list.length > br.limit && <button onClick={() => setBr({ ...br, limit: br.limit + 100 })} className="w-full p-3 text-xs font-bold text-emerald-700 hover:bg-slate-800">Show more ({list.length - br.limit} left)</button>}
                  </div>
                </>
              );
            })()}
          </div>
        )}
      </div>

      <div className={card + ' space-y-3'}>
        <div className="text-sm font-bold text-slate-50">Temp Email choices</div>
        <div><label className={label}>Mail domains (Server 1), separated by commas</label><input className={input} value={domains} onChange={e => setDomains(e.target.value)} /></div>
        <div><label className={label}>Websites (Server 2), separated by commas</label><input className={input} value={sites} onChange={e => setSites(e.target.value)} /></div>
        <button disabled={saving} onClick={() => save({ emailDomains1: domains.split(',').map(x => x.trim()).filter(Boolean), emailSites: sites.split(',').map(x => x.trim()).filter(Boolean) }, 'Saved.')} className="px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-bold disabled:opacity-50">Save choices</button>
      </div>

      <div className={card + ' space-y-3'}>
        <div className="flex items-center justify-between"><div className="text-sm font-bold text-slate-50">Recent orders</div><button onClick={load} className="text-xs font-bold text-slate-400 hover:text-slate-50 inline-flex items-center gap-1"><RefreshCw className="w-3.5 h-3.5" />Refresh</button></div>
        {orders === null ? <div className="skeleton h-20 rounded-xl" /> : orders.length === 0 ? <div className="text-xs text-slate-400">No orders yet.</div> : (
          <div className="space-y-2">{orders.slice(0, 40).map(o => (
            <div key={o.id} className="p-3 rounded-xl bg-slate-950 border border-slate-800 text-xs space-y-1">
              <div className="flex items-center justify-between gap-2"><span className="font-bold text-slate-50 truncate">{o.service}</span><span className="font-mono text-emerald-700 shrink-0">{money(o.price)}</span></div>
              <div className="text-slate-400 truncate">{o.customer} · {o.type} · {o.number || '-'} · <b className="text-slate-200">{o.status}</b>{o.refunded ? ' (refunded)' : ''}</div>
              {o.lastError && <div className="text-rose-600 break-words">{o.lastError}</div>}
              {o.canRefund && <button onClick={() => refund(o.id)} className="text-amber-700 font-bold">Refund customer</button>}
            </div>))}</div>
        )}
      </div>
    </div>
  );
};
