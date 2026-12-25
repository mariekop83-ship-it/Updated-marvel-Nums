import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Plus, Pencil, Trash2, Eye, EyeOff, Upload, Search, Undo2, X, Package, Loader2 } from 'lucide-react';
import { confirmDialog, promptDialog } from './ui/Dialogs';
import { Select } from './ui/Select';
import { api } from '../api/client';
import { AdminProduct, AdminProductPurchase, ShopCategory } from '../types';

type Feedback = (f: { type: 'success' | 'error'; message: string }) => void;

const card = 'p-5 rounded-2xl bg-slate-900 border border-slate-800';
const input = 'w-full rounded-xl bg-slate-950 border border-slate-700 focus:border-emerald-500 outline-none px-3 py-2.5 text-sm text-slate-50 placeholder:text-slate-500';
const label = 'block text-[10px] uppercase tracking-wider font-bold text-slate-500 mb-1';
const primary = 'px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-bold disabled:opacity-50 inline-flex items-center gap-1.5';
const ghost = 'px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-slate-300 hover:bg-slate-800 text-xs font-bold disabled:opacity-50 inline-flex items-center gap-1.5';
const money = (n: number) => `₦${n.toLocaleString('en-NG', { maximumFractionDigits: 2 })}`;

const NAMES: Record<ShopCategory, { title: string; one: string }> = {
  picture: { title: 'Working Pictures', one: 'working picture' },
  tool: { title: 'Tools', one: 'tool' }
};

interface Form {
  name: string; description: string; logoUrl: string; price: string;
  stockMode: 'limited' | 'unlimited'; stockLimit: string;
  credentials: string; tutorialUrl: string; tutorialNote: string; isActive: boolean; sortOrder: string;
}
const blank: Form = { name: '', description: '', logoUrl: '', price: '', stockMode: 'unlimited', stockLimit: '10', credentials: '', tutorialUrl: '', tutorialNote: '', isActive: true, sortOrder: '0' };

const fileToDataUrl = (f: File) => new Promise<string>((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(String(r.result));
  r.onerror = () => reject(new Error('Could not read that file.'));
  r.readAsDataURL(f);
});

/** Add, edit and track the items sold in one shop section (working pictures or tools). */
export const AdminProducts: React.FC<{ category: ShopCategory; onFeedback: Feedback }> = ({ category, onFeedback }) => {
  const names = NAMES[category];
  const [products, setProducts] = useState<AdminProduct[] | null>(null);
  const [purchases, setPurchases] = useState<AdminProductPurchase[]>([]);
  const [cloudinary, setCloudinary] = useState(true);
  const [editing, setEditing] = useState<{ id: string | null; form: Form } | null>(null);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [search, setSearch] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    try {
      const [p, pu] = await Promise.all([api.admin.getShopProducts(category), api.admin.getShopPurchases(category, search)]);
      setProducts(p.products); setCloudinary(p.cloudinary); setPurchases(pu.purchases);
    } catch (e: any) { onFeedback({ type: 'error', message: e.message || 'Could not load.' }); setProducts(prev => prev ?? []); }
  }, [category, search, onFeedback]);

  useEffect(() => { setProducts(null); }, [category]);
  useEffect(() => { const t = setTimeout(load, search ? 300 : 0); return () => clearTimeout(t); }, [load, search]);

  const openNew = () => setEditing({ id: null, form: { ...blank } });
  const openEdit = (p: AdminProduct) => setEditing({
    id: p.id,
    form: { name: p.name, description: p.description, logoUrl: p.logoUrl, price: String(p.price), stockMode: p.stockMode, stockLimit: String(p.stockLimit || 10), credentials: p.credentials, tutorialUrl: p.tutorialUrl, tutorialNote: p.tutorialNote, isActive: p.isActive, sortOrder: String(p.sortOrder) }
  });
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setEditing(e => e ? { ...e, form: { ...e.form, [k]: v } } : e);

  const upload = async (file: File | undefined) => {
    if (!file) return;
    setUploading(true);
    try {
      const r = await api.admin.uploadProductLogo(await fileToDataUrl(file));
      set('logoUrl', r.url);
    } catch (e: any) { onFeedback({ type: 'error', message: e.message || 'Upload failed.' }); }
    finally { setUploading(false); if (fileRef.current) fileRef.current.value = ''; }
  };

  const save = async () => {
    if (!editing) return;
    const f = editing.form;
    setBusy(true);
    try {
      await api.admin.saveShopProduct(editing.id, {
        category, name: f.name, description: f.description, logoUrl: f.logoUrl, price: Number(f.price) as any,
        stockMode: f.stockMode, stockLimit: Number(f.stockLimit) as any, credentials: f.credentials,
        tutorialUrl: f.tutorialUrl, tutorialNote: f.tutorialNote, isActive: f.isActive, sortOrder: Number(f.sortOrder) as any
      });
      onFeedback({ type: 'success', message: `Saved "${f.name}".` });
      setEditing(null);
      load();
    } catch (e: any) { onFeedback({ type: 'error', message: e.message || 'Could not save.' }); }
    finally { setBusy(false); }
  };

  const toggle = async (p: AdminProduct) => {
    try { await api.admin.saveShopProduct(p.id, { isActive: !p.isActive }); load(); }
    catch (e: any) { onFeedback({ type: 'error', message: e.message }); }
  };

  const remove = async (p: AdminProduct) => {
    const hasBuyers = p.sold > 0;
    if (!(await confirmDialog({
      title: `Delete "${p.name}" for good?`,
      message: hasBuyers ? `It will be removed completely. The ${p.sold} customer(s) who bought it keep their access details and order history.` : 'It will be removed completely. This cannot be undone.',
      confirmText: 'Delete', tone: 'danger'
    }))) return;
    try {
      await api.admin.deleteShopProduct(p.id, true);
      onFeedback({ type: 'success', message: `"${p.name}" deleted.` });
      load();
    } catch (e: any) { onFeedback({ type: 'error', message: e.message }); }
  };

  const refund = async (pu: AdminProductPurchase) => {
    const reason = await promptDialog({ title: `Refund ${money(pu.price)}?`, message: `Returned to ${pu.customerEmail}. The customer loses access to this item.`, label: 'Reason', placeholder: 'e.g. Access link stopped working', required: true, confirmText: 'Refund', tone: 'danger' });
    if (!reason) return;
    try { await api.admin.refundShopPurchase(pu.id, reason.trim()); onFeedback({ type: 'success', message: `Refunded ${money(pu.price)}.` }); load(); }
    catch (e: any) { onFeedback({ type: 'error', message: e.message || 'Refund failed.' }); }
  };

  const f = editing?.form;
  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-extrabold text-slate-50">{names.title}</h2>
          <p className="text-xs text-slate-400">Add what you sell here. Customers only see the access details and tutorial after they buy.</p>
        </div>
        <button onClick={openNew} className={primary}><Plus className="w-3.5 h-3.5" /> Add {names.one}</button>
      </div>

      {products === null ? <div className="skeleton h-32 rounded-2xl" /> : products.length === 0 ? (
        <div className={card + ' text-center py-12 text-sm text-slate-500'}><Package className="w-9 h-9 mx-auto mb-2 text-slate-700" />Nothing here yet. Click “Add {names.one}” to create the first one.</div>
      ) : (
        <div className="grid md:grid-cols-2 gap-3">
          {products.map(p => (
            <div key={p.id} className={`${card} !p-4 flex gap-3.5 ${p.isActive ? '' : 'opacity-60'}`}>
              {p.logoUrl ? <img src={p.logoUrl} alt="" className="w-14 h-14 rounded-2xl object-cover bg-slate-800 border border-slate-700 shrink-0" />
                : <div className="w-14 h-14 rounded-2xl bg-emerald-500/12 ring-1 ring-emerald-500/25 flex items-center justify-center font-extrabold text-emerald-700 shrink-0">{p.name.charAt(0).toUpperCase()}</div>}
              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="text-sm font-extrabold text-slate-50 break-words">{p.name}</span>
                  {!p.isActive && <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-800 text-slate-400">Hidden</span>}
                </div>
                <div className="text-xs font-mono text-slate-300">{money(p.price)} • {p.stockMode === 'limited' ? `${p.sold}/${p.stockLimit} sold (${p.remaining} left)` : `Unlimited • ${p.sold} sold`}</div>
                <div className="text-[10px] text-slate-500">{p.credentials ? 'Access details added' : <span className="text-amber-700 font-bold">No access details yet</span>}{p.tutorialUrl || p.tutorialNote ? ' • Tutorial added' : ''}</div>
                <div className="flex gap-1.5 pt-1.5">
                  <button onClick={() => openEdit(p)} className={ghost}><Pencil className="w-3 h-3" /> Edit</button>
                  <button onClick={() => toggle(p)} className={ghost}>{p.isActive ? <><EyeOff className="w-3 h-3" /> Hide</> : <><Eye className="w-3 h-3" /> Show</>}</button>
                  <button onClick={() => remove(p)} className={ghost}><Trash2 className="w-3 h-3" /></button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      <div className={card + ' space-y-3'}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-sm font-extrabold text-slate-50">Purchases</h3>
          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
            <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Order number, name or email" className={input + ' pl-9 !py-2'} />
          </div>
        </div>
        {purchases.length === 0 ? <p className="text-xs text-slate-500">No purchases yet.</p> : (
          <div className="divide-y divide-slate-800">
            {purchases.map(pu => (
              <div key={pu.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="min-w-0">
                  <div><b className="font-mono text-slate-50">{pu.orderNo}</b> <span className="text-slate-300">{pu.productName}</span> {pu.refunded && <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-sky-500/15 text-sky-700">REFUNDED</span>}</div>
                  <div className="text-[10px] text-slate-500">{pu.customerName} • {pu.customerEmail} • {new Date(pu.createdAt).toLocaleString()}</div>
                </div>
                <div className="flex items-center gap-2">
                  <span className="font-mono text-slate-50">{money(pu.price)}</span>
                  {!pu.refunded && <button onClick={() => refund(pu)} className={ghost}><Undo2 className="w-3 h-3" /> Refund</button>}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {editing && f && (
        <div className="fixed inset-0 z-50 flex items-start sm:items-center justify-center p-3 sm:p-6 bg-slate-950/70 backdrop-blur-sm overflow-y-auto" onClick={() => !busy && setEditing(null)}>
          <div className="w-full max-w-2xl rounded-3xl bg-slate-900 border border-slate-800 shadow-2xl p-5 sm:p-6 my-auto" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-extrabold text-slate-50">{editing.id ? 'Edit' : 'Add'} {names.one}</h3>
              <button onClick={() => setEditing(null)} aria-label="Close" className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-800"><X className="w-4 h-4" /></button>
            </div>

            <div className="space-y-4">
              <div>
                <span className={label}>Logo</span>
                <div className="flex items-center gap-3">
                  {f.logoUrl ? <img src={f.logoUrl} alt="" className="w-16 h-16 rounded-2xl object-cover border border-slate-700 bg-slate-800" /> : <div className="w-16 h-16 rounded-2xl border border-dashed border-slate-700 flex items-center justify-center text-slate-600"><Upload className="w-5 h-5" /></div>}
                  <div className="flex-1 space-y-2">
                    <div className="flex gap-2">
                      <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={e => upload(e.target.files?.[0])} />
                      <button type="button" disabled={uploading || !cloudinary} onClick={() => fileRef.current?.click()} className={ghost} title={cloudinary ? '' : 'Needs Cloudinary to be set up'}>
                        {uploading ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Upload className="w-3.5 h-3.5" />} Upload image
                      </button>
                      {f.logoUrl && <button type="button" onClick={() => set('logoUrl', '')} className={ghost}>Remove</button>}
                    </div>
                    <input value={f.logoUrl} onChange={e => set('logoUrl', e.target.value)} placeholder="or paste an image link (https://...)" className={input} />
                  </div>
                </div>
                {!cloudinary && <p className="text-[10px] text-amber-700 mt-1">Image upload needs Cloudinary. You can still paste an image link.</p>}
              </div>

              <div className="grid sm:grid-cols-2 gap-3">
                <div><label className={label}>Name</label><input value={f.name} maxLength={80} onChange={e => set('name', e.target.value)} className={input} /></div>
                <div><label className={label}>Price (₦)</label><input type="number" min="1" inputMode="decimal" value={f.price} onChange={e => set('price', e.target.value)} className={input} /></div>
              </div>
              <div><label className={label}>Description</label><textarea rows={3} value={f.description} maxLength={1500} onChange={e => set('description', e.target.value)} className={input} placeholder="What the customer gets" /></div>

              <div className="grid sm:grid-cols-2 gap-3">
                <div>
                  <label className={label}>Stock</label>
                  <Select value={f.stockMode} onChange={v => set('stockMode', v as Form['stockMode'])} className="!bg-slate-950" options={[{ value: 'unlimited', label: 'Unlimited: anyone can buy' }, { value: 'limited', label: 'Limited: only some people can buy' }]} />
                </div>
                {f.stockMode === 'limited' && (
                  <div><label className={label}>How many people can buy it</label><input type="number" min="1" value={f.stockLimit} onChange={e => set('stockLimit', e.target.value)} className={input} /></div>
                )}
              </div>

              <div>
                <label className={label}>What the customer receives (link, or any long text)</label>
                <textarea rows={5} value={f.credentials} maxLength={8000} onChange={e => set('credentials', e.target.value)} className={input + ' font-mono'} placeholder={'Paste a link, or type logins, steps and keys.\nOnly people who bought it can see this.'} />
              </div>

              <div className="rounded-2xl border border-slate-800 p-3.5 space-y-3">
                <div className="text-[11px] font-bold text-slate-300">Tutorial (shown only after purchase)</div>
                <div><label className={label}>Tutorial link or video link</label><input value={f.tutorialUrl} onChange={e => set('tutorialUrl', e.target.value)} className={input} placeholder="YouTube, Vimeo, a video file (.mp4) or any page" /></div>
                <div><label className={label}>Written steps (optional)</label><textarea rows={3} value={f.tutorialNote} maxLength={3000} onChange={e => set('tutorialNote', e.target.value)} className={input} /></div>
              </div>

              <div className="grid sm:grid-cols-2 gap-3 items-end">
                <div><label className={label}>Order on page (small number shows first)</label><input type="number" min="0" value={f.sortOrder} onChange={e => set('sortOrder', e.target.value)} className={input} /></div>
                <label className="flex items-center gap-2 text-xs text-slate-300 pb-2.5"><input type="checkbox" checked={f.isActive} onChange={e => set('isActive', e.target.checked)} className="w-4 h-4 accent-emerald-500" /> Visible to customers</label>
              </div>
            </div>

            <div className="mt-5 flex gap-2 justify-end">
              <button onClick={() => setEditing(null)} disabled={busy} className={ghost}>Cancel</button>
              <button onClick={save} disabled={busy || uploading || !f.name.trim() || !Number(f.price)} className={primary}>{busy && <Loader2 className="w-3.5 h-3.5 animate-spin" />} Save</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
