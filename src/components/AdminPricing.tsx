import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Loader2, Plus, Trash2, Save, Search } from 'lucide-react';
import { confirmDialog, noticeDialog } from './ui/Dialogs';
import { Select } from './ui/Select';
import { x, q } from '../api/addons';
import { money, inputCls, labelCls, primaryBtn, ghostBtn, card, Pill, Skel } from './ui/AddonBits';

const fail = (e: any) => noticeDialog({ title: 'Could not save', message: e?.message || 'Something went wrong.', tone: 'danger' });
const Title: React.FC<{ title: string; sub?: string }> = ({ title, sub }) => (
  <div><h2 className="text-lg font-extrabold text-slate-50">{title}</h2>{sub && <p className="text-xs text-slate-400 mt-0.5">{sub}</p>}</div>
);
const Toggle: React.FC<{ label: string; hint?: string; value: boolean; onChange: (v: boolean) => void; disabled?: boolean }> = ({ label, hint, value, onChange, disabled }) => (
  <button type="button" disabled={disabled} onClick={() => onChange(!value)} className="w-full flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-950 border border-slate-800 text-left disabled:opacity-60">
    <span><span className="text-sm font-bold text-slate-50 block">{label}</span>{hint && <span className="text-[11px] text-slate-500">{hint}</span>}</span>
    <span className={`w-10 h-6 rounded-full p-0.5 transition-colors shrink-0 ${value ? 'bg-emerald-500' : 'bg-slate-700'}`}><span className={`block w-5 h-5 rounded-full bg-white transition-transform ${value ? 'translate-x-4' : ''}`} /></span>
  </button>
);
const NumIn: React.FC<{ value: any; onChange: (v: string) => void; placeholder?: string }> = ({ value, onChange, placeholder }) => (
  <input value={value ?? ''} inputMode="decimal" placeholder={placeholder} onChange={e => onChange(e.target.value.replace(/[^0-9.]/g, ''))} className={inputCls} />
);

// ============================================================ Pricing: price ranges + fixed prices
interface Tier { id?: string; from: string; to: string; type: 'amount' | 'percent'; profit: string }
interface Fixed { id: string; server: string; countryId: string; countryName: string; serviceId: string; serviceName: string; price: number }
interface Rules { servers: { key: string; scope: string; label: string; unit: string }[]; tiers: Record<string, any[]>; fixed: Fixed[] }
interface Opt { id: string; name: string; cost?: number; price?: number; category?: string }

export const AdminPricing: React.FC = () => {
  const [rules, setRules] = useState<Rules | null>(null);
  const [server, setServer] = useState('bn1');
  const load = useCallback(() => x.get<Rules>('/api/admin/pricing').then(setRules).catch(fail), []);
  useEffect(() => { load(); }, [load]);
  if (!rules) return <Skel h="h-96" />;
  const meta = rules.servers.find(s => s.key === server)!;
  return (
    <div className="space-y-5">
      <Title title="Pricing rules" sub="Set an exact price for a country and service, or decide your profit by price range. Works for numbers and boosting. Delete a rule and the normal markup comes back." />
      <div className="grid grid-cols-2 gap-2">
        {rules.servers.map(s => (
          <button key={s.key} onClick={() => setServer(s.key)} className={`p-3 rounded-xl border text-xs font-bold text-left ${server === s.key ? 'border-emerald-500 bg-emerald-500/10 text-slate-50' : 'border-slate-800 bg-slate-900 text-slate-300'}`}>
            {s.label}
            <span className="block text-[10px] font-normal text-slate-500 mt-0.5">{(rules.tiers[s.key] || []).length} range(s) • {rules.fixed.filter(f => f.server === s.key).length} fixed</span>
          </button>
        ))}
      </div>
      <TierEditor key={'t' + server} server={server} label={meta.label} unit={meta.unit} initial={rules.tiers[server] || []} onSaved={setRules} />
      <FixedEditor key={'f' + server} server={server} scope={meta.scope} unit={meta.unit} fixed={rules.fixed.filter(f => f.server === server)} onChanged={setRules} />
    </div>
  );
};

const TierEditor: React.FC<{ server: string; label: string; unit: string; initial: any[]; onSaved: (r: Rules) => void }> = ({ server, label, unit, initial, onSaved }) => {
  const toRow = (t: any): Tier => ({ id: t.id, from: String(t.from), to: t.to === null || t.to === undefined ? '' : String(t.to), type: t.type === 'percent' ? 'percent' : 'amount', profit: String(t.profit) });
  const [rows, setRows] = useState<Tier[]>(initial.map(toRow));
  const [busy, setBusy] = useState(false);
  const dirty = JSON.stringify(rows.map(r => [r.from, r.to, r.type, r.profit])) !== JSON.stringify(initial.map(toRow).map(r => [r.from, r.to, r.type, r.profit]));
  const set = (i: number, p: Partial<Tier>) => setRows(rows.map((r, j) => (j === i ? { ...r, ...p } : r)));
  const add = () => {
    const last = rows[rows.length - 1];
    const from = last ? (last.to !== '' ? String(Number(last.to) + 1) : '') : '0';
    if (last && last.to === '') return;
    setRows([...rows, { from, to: '', type: 'amount', profit: '' }]);
  };
  const save = async () => {
    setBusy(true);
    try {
      const tiers = rows.map(r => ({ id: r.id, from: Number(r.from), to: r.to === '' ? null : Number(r.to), type: r.type, profit: Number(r.profit) }));
      if (tiers.some(t => !Number.isFinite(t.from) || !Number.isFinite(t.profit))) throw new Error('Fill in "From" and "Profit" for every range.');
      onSaved(await x.put<Rules>(`/api/admin/pricing/tiers/${server}`, { tiers }));
    } catch (e) { await fail(e); } finally { setBusy(false); }
  };
  const example = (() => {
    const t = rows.find(r => r.from !== '' && r.profit !== '');
    if (!t) return '';
    const cost = Number(t.from) || 0;
    const price = t.type === 'percent' ? Math.ceil(cost * (1 + Number(t.profit) / 100)) : Math.ceil(cost + Number(t.profit));
    return `Example: when the supplier charges you ${money(cost)} ${unit}, the customer pays ${money(price)}.`;
  })();
  return (
    <div className={card + ' space-y-3'}>
      <div>
        <h3 className="text-sm font-extrabold text-slate-50">Profit by price range - {label}</h3>
        <p className="text-[11px] text-slate-400 mt-0.5">Ranges are matched against what the supplier charges you ({unit}). Customer price = supplier cost + profit. Leave "To" empty for "and above". Costs outside every range use the normal markup.</p>
      </div>
      {rows.length === 0 && <p className="text-xs text-slate-500 py-2">No ranges yet. Add one, for example 0 to 499 with ₦100 profit, then 500 to 1000 with ₦200 profit.</p>}
      {rows.map((r, i) => (
        <div key={i} className="grid grid-cols-[1fr_1fr] sm:grid-cols-[1fr_1fr_110px_1fr_auto] gap-2 items-end p-3 rounded-xl bg-slate-950 border border-slate-800">
          <div><label className={labelCls}>From (₦)</label><NumIn value={r.from} onChange={v => set(i, { from: v })} placeholder="0" /></div>
          <div><label className={labelCls}>To (₦)</label><NumIn value={r.to} onChange={v => set(i, { to: v })} placeholder="and above" /></div>
          <div><label className={labelCls}>Profit in</label><Select value={r.type} onChange={v => set(i, { type: v as 'amount' | 'percent' })} className="!bg-slate-900" options={[{ value: 'amount', label: 'Naira ₦' }, { value: 'percent', label: 'Percent %' }]} /></div>
          <div><label className={labelCls}>Profit</label><NumIn value={r.profit} onChange={v => set(i, { profit: v })} placeholder="e.g. 100" /></div>
          <button onClick={() => setRows(rows.filter((_, j) => j !== i))} aria-label="Remove range" className="p-3 rounded-xl hover:bg-slate-800 text-rose-700 justify-self-end"><Trash2 className="w-4 h-4" /></button>
        </div>
      ))}
      {example && <p className="text-[11px] text-emerald-700">{example}</p>}
      <div className="flex gap-2">
        <button onClick={add} className={ghostBtn + ' !py-3'}><Plus className="w-4 h-4" /> Add range</button>
        <button onClick={save} disabled={busy || !dirty} className={primaryBtn + ' flex-1'}>{busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} Save ranges</button>
      </div>
    </div>
  );
};

const FixedEditor: React.FC<{ server: string; scope: string; unit: string; fixed: Fixed[]; onChanged: (r: Rules) => void }> = ({ server, scope, unit, fixed, onChanged }) => {
  const isNum = scope === 'numbers';
  const [subs, setSubs] = useState<Opt[] | null>(null);
  const [sub, setSub] = useState('');
  const [countries, setCountries] = useState<Opt[] | null>(null);
  const [country, setCountry] = useState('');
  const [services, setServices] = useState<Opt[] | null>(null);
  const [search, setSearch] = useState('');
  const [pick, setPick] = useState<Opt | null>(null);
  const [price, setPrice] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);

  const fetchCat = useCallback(async (params: Record<string, string>) => {
    setLoading(true);
    try { return await x.get<any>('/api/admin/pricing/catalog' + q({ server, ...params })); }
    catch (e) { await fail(e); return null; } finally { setLoading(false); }
  }, [server]);

  // step 1: Server II first needs its sub-server; Server I goes straight to countries; boosting straight to services
  useEffect(() => {
    (async () => {
      if (server === 'bn2') { const d = await fetchCat({}); setSubs(d?.servers || []); }
      else if (server === 'bn1') { const d = await fetchCat({}); setCountries(d?.countries || []); }
      else { const d = await fetchCat({}); setServices(d?.services || []); }
    })();
  }, [server, fetchCat]);
  useEffect(() => { if (server === 'bn2' && sub) { setCountry(''); setServices(null); setCountries(null); fetchCat({ sub }).then(d => setCountries(d?.countries || [])); } }, [sub, server, fetchCat]);
  useEffect(() => { if (isNum && country) { setPick(null); setServices(null); fetchCat({ country, ...(server === 'bn2' ? { sub } : {}) }).then(d => setServices(d?.services || [])); } }, [country, isNum, server, sub, fetchCat]);

  const countryName = countries?.find(c => c.id === country)?.name || '';
  const shown = useMemo(() => (services || []).filter(s => !search || (s.name + ' ' + (s.category || '')).toLowerCase().includes(search.toLowerCase())).slice(0, 80), [services, search]);
  const existing = (s: Opt) => fixed.find(f => f.serviceId === s.id && (!isNum || f.countryId === country));

  const save = async () => {
    if (!pick) return;
    const n = Number(price);
    if (!(n > 0)) { await noticeDialog({ title: 'Enter a price', message: 'Type the exact price customers will pay.' }); return; }
    if (pick.cost && n < pick.cost && !(await confirmDialog({ title: 'Below your cost', message: `The supplier charges you ${money(pick.cost)} but you are selling at ${money(n)}. You will lose money on every sale. Continue?`, confirmText: 'Save anyway', tone: 'danger' }))) return;
    setBusy(true);
    try {
      onChanged(await x.post<Rules>('/api/admin/pricing/fixed', { server, countryId: isNum ? country : '', countryName: isNum ? countryName : '', serviceId: pick.id, serviceName: pick.name, price: n }));
      setPick(null); setPrice('');
    } catch (e) { await fail(e); } finally { setBusy(false); }
  };
  const remove = async (f: Fixed) => {
    if (!(await confirmDialog({ title: 'Remove this price?', message: `${f.countryName ? f.countryName + ' • ' : ''}${f.serviceName} goes back to the normal price.`, confirmText: 'Remove' }))) return;
    try { onChanged(await x.del<Rules>(`/api/admin/pricing/fixed/${f.id}`)); } catch (e) { await fail(e); }
  };

  const needCountry = isNum && !country;
  return (
    <div className={card + ' space-y-3'}>
      <div>
        <h3 className="text-sm font-extrabold text-slate-50">Exact price for one {isNum ? 'country + service' : 'service'}</h3>
        <p className="text-[11px] text-slate-400 mt-0.5">{isNum ? 'Choose a country, then a service, then type the price customers pay.' : `Choose a service and type the price customers pay ${unit}.`} An exact price beats the profit ranges.</p>
      </div>

      {server === 'bn2' && (
        <div><label className={labelCls}>Server</label>
          {subs === null ? <Skel h="h-11" /> : <Select value={sub} onChange={setSub} searchable placeholder="Choose a server" className="!bg-slate-950" options={subs.map(s => ({ value: s.id, label: s.name }))} />}
        </div>
      )}
      {isNum && (server === 'bn1' || sub) && (
        <div><label className={labelCls}>Country</label>
          {countries === null ? <Skel h="h-11" /> : <Select value={country} onChange={setCountry} searchable placeholder="Choose a country" className="!bg-slate-950" options={countries.map(c => ({ value: c.id, label: c.name }))} />}
        </div>
      )}

      {!needCountry && (server !== 'bn2' || sub) && (
        <div className="space-y-2">
          <div className="relative"><Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" /><input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search services" className={inputCls + ' !pl-9'} /></div>
          {services === null || loading ? <Skel h="h-40" /> : shown.length === 0 ? <p className="text-xs text-slate-500 text-center py-4">No services found.</p> : (
            <div className="max-h-72 overflow-y-auto space-y-1.5 pr-1">
              {shown.map(s => { const ex = existing(s); const on = pick?.id === s.id; return (
                <button key={s.id} type="button" onClick={() => { setPick(s); setPrice(String(ex?.price ?? s.price ?? '')); }} className={`w-full flex items-center justify-between gap-3 p-3 rounded-xl border text-left text-xs ${on ? 'border-emerald-500 bg-emerald-500/10' : 'border-slate-800 bg-slate-950'}`}>
                  <span className="min-w-0"><span className="font-bold text-slate-50 block truncate">{s.name}</span>{s.category && <span className="text-slate-500 block truncate">{s.category}</span>}</span>
                  <span className="text-right shrink-0">{s.cost !== undefined && <span className="block text-slate-500">cost {money(s.cost)}</span>}<span className="font-mono text-slate-200">{s.price !== undefined ? money(s.price) : ''}</span>{ex && <Pill tone="good">fixed {money(ex.price)}</Pill>}</span>
                </button>); })}
            </div>
          )}
        </div>
      )}

      {pick && (
        <div className="p-3 rounded-xl bg-slate-950 border border-emerald-500/40 space-y-2">
          <div className="text-xs text-slate-300"><span className="font-bold text-slate-50">{pick.name}</span>{isNum && countryName ? ` • ${countryName}` : ''}{pick.cost !== undefined ? ` • your cost ${money(pick.cost)}` : ''}</div>
          <div className="flex gap-2 items-end"><div className="flex-1"><label className={labelCls}>Customer price (₦ {unit})</label><NumIn value={price} onChange={setPrice} placeholder="e.g. 1500" /></div>
            <button onClick={save} disabled={busy || !price} className={primaryBtn.replace('w-full ', '') + ' !py-3'}>{busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} Save</button></div>
        </div>
      )}

      <div className="pt-1">
        <h4 className="text-[10px] uppercase tracking-wider font-bold text-slate-500 mb-1.5">Exact prices set ({fixed.length})</h4>
        {fixed.length === 0 ? <p className="text-xs text-slate-500">None yet.</p> : (
          <div className="space-y-1.5">{fixed.map(f => (
            <div key={f.id} className="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-950 border border-slate-800 text-xs">
              <div className="min-w-0"><div className="font-bold text-slate-50 truncate">{f.serviceName || f.serviceId}</div><div className="text-slate-500 truncate">{f.countryName || (isNum ? f.countryId : '')}</div></div>
              <div className="flex items-center gap-2 shrink-0"><span className="font-mono text-slate-200">{money(f.price)}</span><button onClick={() => remove(f)} aria-label="Remove" className="p-2 rounded-lg hover:bg-slate-800 text-rose-700"><Trash2 className="w-4 h-4" /></button></div>
            </div>))}</div>
        )}
      </div>
    </div>
  );
};

// ============================================================ Features: on/off switches + hide out of stock
interface FeatureData { features: { key: string; group: string; label: string }[]; off: string[]; hideOutOfStock: boolean }

export const AdminFeatures: React.FC = () => {
  const [d, setD] = useState<FeatureData | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { x.get<FeatureData>('/api/admin/features').then(setD).catch(fail); }, []);
  if (!d) return <Skel h="h-96" />;

  const save = async (patch: Partial<Pick<FeatureData, 'off' | 'hideOutOfStock'>>) => {
    const prev = d; setD({ ...d, ...patch }); setBusy(true);
    try { setD(await x.put<FeatureData>('/api/admin/features', patch)); }
    catch (e) { setD(prev); await fail(e); } finally { setBusy(false); }
  };
  const flip = (key: string, on: boolean) => save({ off: on ? d.off.filter(k => k !== key) : [...d.off, key] });
  const setGroup = (keys: string[], on: boolean) => save({ off: on ? d.off.filter(k => !keys.includes(k)) : [...new Set([...d.off, ...keys])] });
  const groups = [...new Set(d.features.map(f => f.group))];

  return (
    <div className="space-y-5">
      <Title title="Features on / off" sub="Switch any feature off and customers stop seeing it. It also stops working behind the scenes. Switch it back on any time; nothing is deleted." />
      <div className={card + ' space-y-2'}>
        <Toggle label="Hide everything that is out of stock" hint="Sold-out products in the Marketplace and Shop disappear for customers until you restock. Switch off to show them again." value={d.hideOutOfStock} onChange={v => save({ hideOutOfStock: v })} disabled={busy} />
      </div>
      {groups.map(g => {
        const list = d.features.filter(f => f.group === g); const keys = list.map(f => f.key);
        const allOn = keys.every(k => !d.off.includes(k));
        return (
          <div key={g} className={card + ' space-y-2'}>
            <div className="flex items-center justify-between gap-3"><h3 className="text-sm font-extrabold text-slate-50">{g}</h3>
              <button disabled={busy} onClick={() => setGroup(keys, !allOn)} className="text-xs font-bold text-emerald-700 disabled:opacity-50">{allOn ? 'Turn all off' : 'Turn all on'}</button></div>
            {list.map(f => <Toggle key={f.key} label={f.label} hint={d.off.includes(f.key) ? 'Off - hidden from customers' : 'On'} value={!d.off.includes(f.key)} onChange={v => flip(f.key, v)} disabled={busy} />)}
          </div>
        );
      })}
    </div>
  );
};
