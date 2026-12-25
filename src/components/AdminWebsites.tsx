import React, { useEffect, useState } from 'react';
import { api } from '../api/client';
import { confirmDialog } from './ui/Dialogs';

type Feedback = (f: { type: 'success' | 'error'; message: string }) => void;
const card = 'p-5 rounded-2xl bg-slate-900 border border-slate-800';
const input = 'w-full rounded-xl bg-slate-950 border border-slate-700 focus:border-emerald-500 outline-none px-3 py-2.5 text-sm text-slate-50 placeholder:text-slate-500';
const label = 'block text-[10px] uppercase tracking-wider font-bold text-slate-500 mb-1';
const money = (n: number) => `₦${Math.round(Number(n) || 0).toLocaleString()}`;
const EMPTY = { title: '', price: '', description: '', customerPanelUrl: '', adminPanelUrl: '', demoNote: '', imageUrl: '' };

/** Admin: Websites for sale. Add a website with its demo links, then mark it sold or hide it. */
export const AdminWebsites: React.FC<{ onFeedback: Feedback }> = ({ onFeedback }) => {
  const [list, setList] = useState<any[] | null>(null);
  const [form, setForm] = useState<any>(EMPTY); const [editing, setEditing] = useState('');
  const fail = (e: any) => onFeedback({ type: 'error', message: e.message || 'Something went wrong.' });
  const load = () => api.raw<any[]>('/admin/websites').then(setList).catch(e => { fail(e); setList([]); });
  useEffect(() => { load(); /* eslint-disable-next-line */ }, []);

  const save = async () => {
    try {
      if (editing) await api.raw(`/admin/websites/${editing}`, 'PUT', form); else await api.raw('/admin/websites', 'POST', form);
      setForm(EMPTY); setEditing(''); onFeedback({ type: 'success', message: 'Saved.' }); load();
    } catch (e) { fail(e); }
  };
  const flag = async (w: any, patch: Record<string, unknown>) => { try { await api.raw(`/admin/websites/${w.id}`, 'PUT', patch); load(); } catch (e) { fail(e); } };
  const del = async (w: any) => { if (!(await confirmDialog({ title: `Delete "${w.title}"?`, tone: 'danger', confirmText: 'Delete' }))) return; try { await api.raw(`/admin/websites/${w.id}`, 'DELETE'); load(); } catch (e) { fail(e); } };
  const F = (k: string, name: string, ph = '', area = false) => (
    <div><label className={label}>{name}</label>{area
      ? <textarea className={input} rows={3} placeholder={ph} value={form[k]} onChange={e => setForm({ ...form, [k]: e.target.value })} />
      : <input className={input} placeholder={ph} value={form[k]} onChange={e => setForm({ ...form, [k]: e.target.value })} />}</div>
  );

  return (
    <div className="space-y-5">
      <div><h2 className="text-lg font-extrabold text-slate-50">Websites for sale</h2><p className="text-xs text-slate-400">List ready-made websites with demo links. Customers see them under More services and contact you on WhatsApp to buy.</p></div>
      <div className={card + ' space-y-3'}>
        <div className="text-sm font-bold text-slate-50">{editing ? 'Edit website' : 'Add a website'}</div>
        <div className="grid sm:grid-cols-2 gap-3">{F('title', 'Website name', 'e.g. VTU website')}{F('price', 'Price ₦', '50000')}</div>
        {F('customerPanelUrl', 'Customer demo link', 'https://…')}{F('adminPanelUrl', 'Admin demo link (optional)', 'https://…')}{F('imageUrl', 'Picture link (optional)', 'https://…')}
        {F('description', 'Description', 'What the buyer gets', true)}{F('demoNote', 'Demo login details (optional)', 'e.g. demo@site.com / password', true)}
        <div className="flex gap-2"><button onClick={save} className="px-4 py-2.5 rounded-xl bg-emerald-500 text-white text-xs font-bold">{editing ? 'Save changes' : 'Add website'}</button>{editing && <button onClick={() => { setForm(EMPTY); setEditing(''); }} className="px-4 py-2.5 rounded-xl bg-slate-800 text-slate-300 text-xs font-bold">Cancel</button>}</div>
      </div>
      {list === null ? <div className="skeleton h-24 rounded-2xl" /> : list.map(w => (
        <div key={w.id} className="p-4 rounded-2xl bg-slate-900 border border-slate-800 text-xs space-y-2">
          <div className="flex items-center justify-between gap-2"><span className="text-sm font-extrabold text-slate-50 truncate">{w.title}</span><span className="font-mono text-emerald-700">{money(w.price)}</span></div>
          <div className="text-slate-400 truncate">{w.customerPanelUrl}</div>
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-bold">
            <button onClick={() => { setEditing(w.id); setForm({ title: w.title, price: String(w.price), description: w.description, customerPanelUrl: w.customerPanelUrl, adminPanelUrl: w.adminPanelUrl, demoNote: w.demoNote, imageUrl: w.imageUrl }); window.scrollTo({ top: 0, behavior: 'smooth' }); }} className="text-slate-200">Edit</button>
            <button onClick={() => flag(w, { sold: !w.sold })} className="text-amber-700">{w.sold ? 'Mark available' : 'Mark sold'}</button>
            <button onClick={() => flag(w, { published: !w.published })} className="text-amber-700">{w.published ? 'Hide' : 'Show'}</button>
            <button onClick={() => del(w)} className="text-rose-600">Delete</button>
            {w.sold && <span className="text-slate-500">Sold</span>}{!w.published && <span className="text-slate-500">Hidden</span>}
          </div>
        </div>))}
    </div>
  );
};
