import React, { useEffect, useRef, useState } from 'react';
import { ImagePlus, Loader2, Trash2, Save, Search, Package } from 'lucide-react';
import { confirmDialog } from './ui/Dialogs';
import { api } from '../api/client';
import { Logo, setBrandLogos, findLogo } from '../brandLogos';

type Feedback = (f: { type: 'success' | 'error'; message: string }) => void;

const card = 'p-5 rounded-2xl bg-slate-900 border border-slate-800';
const input = 'w-full rounded-xl bg-slate-950 border border-slate-700 focus:border-emerald-500 outline-none px-3 py-2.5 text-sm text-slate-50 placeholder:text-slate-500';
const label = 'block text-[10px] uppercase tracking-wider font-bold text-slate-500 mb-1';

/** Shrinks any picture to a small square (128px, transparent background kept) so it loads fast and stores cheaply. */
const shrink = (file: File): Promise<string> => new Promise((resolve, reject) => {
  if (!/^image\/(png|jpe?g|webp)$/.test(file.type)) return reject(new Error('Please choose a PNG, JPG or WEBP picture.'));
  if (file.size > 8 * 1024 * 1024) return reject(new Error('That picture is too big. Please choose one under 8 MB.'));
  const reader = new FileReader();
  reader.onerror = () => reject(new Error('Could not read that picture.'));
  reader.onload = () => {
    const img = new Image();
    img.onerror = () => reject(new Error('Could not open that picture.'));
    img.onload = () => {
      const S = 128;
      const canvas = document.createElement('canvas'); canvas.width = S; canvas.height = S;
      const ctx = canvas.getContext('2d');
      if (!ctx) return reject(new Error('Your browser could not prepare the picture.'));
      const scale = Math.min(S / img.width, S / img.height);
      const w = img.width * scale, h = img.height * scale;
      ctx.drawImage(img, (S - w) / 2, (S - h) / 2, w, h);
      let out = canvas.toDataURL('image/webp', 0.9);
      if (!out.startsWith('data:image/webp')) out = canvas.toDataURL('image/png');
      resolve(out);
    };
    img.src = String(reader.result);
  };
  reader.readAsDataURL(file);
});

/** Search every marketplace product, copy its exact name into the logo form, and set its own price. */
const ProductFinder: React.FC<{ onPick: (name: string) => void; onFeedback: Feedback }> = ({ onPick, onFeedback }) => {
  const [rows, setRows] = useState<{ source: string; sourceLabel: string; id: string; name: string; category: string; sellPrice: number; override: number | null; manual: boolean }[] | null>(null);
  const [q, setQ] = useState('');
  const [edit, setEdit] = useState<{ key: string; v: string } | null>(null);
  const money = (n: number) => `₦${n.toLocaleString('en-NG', { maximumFractionDigits: 2 })}`;

  const load = async () => {
    try {
      const { sources } = await api.admin.getMarketSourcesAdmin();
      const all: NonNullable<typeof rows> = [];
      for (const src of sources) {
        try {
          if (src.manual) { for (const p of (await api.admin.getManualProducts()).products) all.push({ source: src.id, sourceLabel: src.label, id: p.id, name: p.name, category: p.category, sellPrice: p.price, override: null, manual: true }); }
          else if (src.available) { for (const p of (await api.admin.getMarketProviderProducts(src.id)).products) all.push({ source: src.id, sourceLabel: src.label, id: p.id, name: p.name, category: p.category, sellPrice: p.sellPrice, override: p.override, manual: false }); }
        } catch { /* one provider being down must not hide the others */ }
      }
      setRows(all);
    } catch (e: any) { onFeedback({ type: 'error', message: e.message || 'Could not load the products.' }); setRows([]); }
  };
  useEffect(() => { load(); /* eslint-disable-next-line */ }, []);

  const savePrice = async (r: NonNullable<typeof rows>[number], v: string) => {
    try {
      await api.admin.setMarketOverride(r.source, r.id, v.trim() ? Number(v) : null);
      onFeedback({ type: 'success', message: v.trim() ? 'Price saved for that product.' : 'Back to the automatic price.' });
      setEdit(null); load();
    } catch (e: any) { onFeedback({ type: 'error', message: e.message || 'Could not save the price.' }); }
  };

  const found = (rows || []).filter(r => q.trim().length >= 2 && (r.name + ' ' + r.category).toLowerCase().includes(q.trim().toLowerCase())).slice(0, 40);
  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-950 p-3 space-y-2">
      <input className={input} placeholder="Search a product name (at least 2 letters)" value={q} onChange={e => setQ(e.target.value)} />
      {rows === null ? <div className="skeleton h-16 rounded-xl" /> : q.trim().length < 2 ? <div className="text-[11px] text-slate-500">{rows.length} products loaded. Type to search.</div> : found.length === 0 ? <div className="text-[11px] text-slate-500">Nothing found.</div> : (
        <div className="divide-y divide-slate-800 max-h-80 overflow-y-auto">
          {found.map(r => {
            const key = r.source + '|' + r.id;
            return (
              <div key={key} className="py-2.5 flex flex-wrap items-center gap-2 text-xs">
                <div className="flex-1 min-w-[160px]"><div className="font-bold text-slate-50 break-words">{r.name}</div><div className="text-[10px] text-slate-500">{r.sourceLabel} • {r.category}</div></div>
                {edit?.key === key ? (
                  <form onSubmit={e => { e.preventDefault(); savePrice(r, edit.v); }} className="flex gap-1.5"><input autoFocus className={input + ' !w-24 !py-1.5'} inputMode="decimal" placeholder="auto" value={edit.v} onChange={e => setEdit({ key, v: e.target.value })} /><button className="px-3 rounded-xl bg-emerald-500 text-white text-xs font-bold">Save</button></form>
                ) : r.manual ? (
                  <span className="font-mono text-slate-400">{money(r.sellPrice)}</span>
                ) : (
                  <button type="button" onClick={() => setEdit({ key, v: r.override ? String(r.override) : '' })} className="font-mono font-bold text-emerald-700 hover:underline">sell {money(r.sellPrice)}{r.override ? ' (set)' : ''}</button>
                )}
                <button type="button" onClick={() => onPick(r.name)} className="px-3 py-1.5 rounded-lg bg-emerald-500/15 text-emerald-700 font-bold">Use this name</button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

export const AdminLogos: React.FC<{ onFeedback: Feedback }> = ({ onFeedback }) => {
  const [list, setList] = useState<Logo[] | null>(null);
  const [keyword, setKeyword] = useState('');
  const [preview, setPreview] = useState('');
  const [busy, setBusy] = useState(false);
  const [filter, setFilter] = useState('');
  const [test, setTest] = useState('');
  const [exact, setExact] = useState(false);
  const [finder, setFinder] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const apply = (l: Logo[]) => { setList(l); setBrandLogos(l); };
  useEffect(() => { api.getBrandLogos().then(r => apply(r.logos)).catch(e => { onFeedback({ type: 'error', message: e.message || 'Could not load logos.' }); setList([]); }); /* eslint-disable-next-line */ }, []);

  const pick = async (f?: File | null) => {
    if (!f) return;
    try { setPreview(await shrink(f)); } catch (e: any) { onFeedback({ type: 'error', message: e.message }); }
    if (fileRef.current) fileRef.current.value = '';
  };

  const save = async () => {
    if (keyword.trim().length < 2) return onFeedback({ type: 'error', message: 'Type the name first, for example Facebook or TikTok.' });
    if (!preview) return onFeedback({ type: 'error', message: 'Choose a logo picture first.' });
    setBusy(true);
    try {
      const r = await api.admin.saveBrandLogo(keyword.trim(), preview, exact);
      apply(r.logos); setKeyword(''); setPreview('');
      onFeedback({ type: 'success', message: exact ? 'Logo saved for that one product.' : 'Logo saved. It now shows everywhere that name appears.' });
    } catch (e: any) { onFeedback({ type: 'error', message: e.message || 'Could not save the logo.' }); }
    setBusy(false);
  };

  const remove = async (l: Logo) => {
    if (!(await confirmDialog({ title: `Delete the ${l.keyword} logo?`, message: 'Items with this name will go back to the plain icon.', confirmText: 'Delete', tone: 'danger' }))) return;
    try { apply((await api.admin.deleteBrandLogo(l.id)).logos); onFeedback({ type: 'success', message: 'Logo deleted.' }); }
    catch (e: any) { onFeedback({ type: 'error', message: e.message || 'Could not delete.' }); }
  };

  const shown = (list || []).filter(l => !filter.trim() || l.keyword.toLowerCase().includes(filter.trim().toLowerCase()));
  const tested = test.trim() && list ? findLogo(list, test) : null;

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-lg font-extrabold text-slate-50">Brand Logos</h2>
        <p className="text-xs text-slate-400">Type a name like Facebook or TikTok and add its logo. Any item on the site with that name in it will show the logo, such as in the Marketplace and Boosting.</p>
      </div>

      <div className={card + ' space-y-4'}>
        <div className="grid sm:grid-cols-[1fr_auto] gap-4 items-end">
          <div>
            <label className={label}>Name to look for</label>
            <input className={input} value={keyword} onChange={e => setKeyword(e.target.value)} placeholder={exact ? 'Exact product name' : 'e.g. Facebook'} maxLength={exact ? 160 : 40} />
          </div>
          <div>
            <label className={label}>Logo</label>
            <div className="flex items-center gap-3">
              <div className="w-14 h-14 rounded-2xl bg-slate-950 border border-dashed border-slate-700 flex items-center justify-center overflow-hidden">
                {preview ? <img src={preview} alt="" className="w-full h-full object-cover" /> : <ImagePlus className="w-5 h-5 text-slate-500" />}
              </div>
              <button type="button" onClick={() => fileRef.current?.click()} className="px-3 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-slate-300 hover:bg-slate-800 text-xs font-bold">{preview ? 'Change' : 'Choose picture'}</button>
              <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={e => pick(e.target.files?.[0])} />
            </div>
          </div>
        </div>
        <div>
          <label className={label}>Where should this logo show?</label>
          <div className="grid grid-cols-2 gap-2">
            <button type="button" onClick={() => setExact(false)} className={`p-3 rounded-xl border text-left text-xs ${!exact ? 'border-emerald-500 bg-emerald-500/10' : 'border-slate-700 bg-slate-950'}`}><div className="font-bold text-slate-50">Every item with this word</div><div className="text-slate-400 mt-0.5">e.g. every item with "TikTok" in the name</div></button>
            <button type="button" onClick={() => setExact(true)} className={`p-3 rounded-xl border text-left text-xs ${exact ? 'border-emerald-500 bg-emerald-500/10' : 'border-slate-700 bg-slate-950'}`}><div className="font-bold text-slate-50">One product only</div><div className="text-slate-400 mt-0.5">Only the product with exactly this name</div></button>
          </div>
          {exact && (
            <div className="mt-2 space-y-2">
              <p className="text-[11px] text-slate-500">Type the product name exactly, or pick it from the marketplace so the name is copied for you. This logo then beats any word-based logo for that product.</p>
              <button type="button" onClick={() => setFinder(f => !f)} className="px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-slate-300 hover:bg-slate-800 text-xs font-bold inline-flex items-center gap-1.5"><Package className="w-3.5 h-3.5" /> {finder ? 'Close product list' : 'Pick a product from the marketplace'}</button>
            </div>
          )}
        </div>
        {exact && finder && <ProductFinder onPick={name => { setKeyword(name); setFinder(false); }} onFeedback={onFeedback} />}
        <p className="text-[11px] text-slate-500">If you add a name that already exists, its logo is replaced. A longer name wins, so “Facebook Pro” can have its own logo different from “Facebook”.</p>
        <button onClick={save} disabled={busy} className="px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-bold disabled:opacity-50 inline-flex items-center gap-1.5">
          {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />} Save logo
        </button>
      </div>

      <div className={card + ' space-y-3'}>
        <label className={label}>Try it: type a product name to see which logo it will get</label>
        <div className="flex items-center gap-3">
          <input className={input} value={test} onChange={e => setTest(e.target.value)} placeholder="e.g. Facebook aged account 2019" />
          <div className="w-12 h-12 shrink-0 rounded-xl bg-slate-950 border border-slate-700 flex items-center justify-center overflow-hidden">
            {tested ? <img src={tested.url} alt="" className="w-full h-full object-cover" /> : <span className="text-[10px] text-slate-500">none</span>}
          </div>
        </div>
      </div>

      <div className="space-y-3">
        <div className="relative">
          <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input className={input + ' pl-9'} value={filter} onChange={e => setFilter(e.target.value)} placeholder={`Search your ${list?.length ?? 0} logos`} />
        </div>
        {list === null ? <div className="skeleton h-24 rounded-2xl" /> : shown.length === 0 ? (
          <div className={card + ' text-center text-xs text-slate-400'}>{list.length === 0 ? 'No logos yet. Add your first one above.' : 'No logo matches your search.'}</div>
        ) : (
          <div className="grid sm:grid-cols-2 gap-2.5">
            {shown.map(l => (
              <div key={l.id} className="flex items-center gap-3 p-3 rounded-2xl bg-slate-900 border border-slate-800">
                <img src={l.url} alt="" className="w-12 h-12 rounded-xl object-cover bg-slate-950 border border-slate-700" />
                <div className="flex-1 min-w-0"><div className="text-sm font-bold text-slate-50 truncate">{l.keyword}</div>{l.exact && <div className="text-[10px] font-bold text-emerald-700">One product only</div>}</div>
                <button onClick={() => remove(l)} aria-label={`Delete ${l.keyword}`} className="w-9 h-9 rounded-xl text-rose-600 hover:bg-rose-500/10 flex items-center justify-center"><Trash2 className="w-4 h-4" /></button>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};
