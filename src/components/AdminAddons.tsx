import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Loader2, Trash2, Plus, RefreshCw, Send, Lock, Unlock } from 'lucide-react';
import { confirmDialog, noticeDialog, promptDialog } from './ui/Dialogs';
import { Select } from './ui/Select';
import { x } from '../api/addons';
import { money, inputCls, labelCls, primaryBtn, ghostBtn, card, Pill, Skel } from './ui/AddonBits';

const btn = primaryBtn.replace('w-full ', '');
const fail = (e: any) => noticeDialog({ title: 'Could not save', message: e?.message || 'Something went wrong.', tone: 'danger' });
const when = (t: number) => new Date(t).toLocaleString();

const Toggle: React.FC<{ label: string; hint?: string; value: boolean; onChange: (v: boolean) => void }> = ({ label, hint, value, onChange }) => (
  <button type="button" onClick={() => onChange(!value)} className="w-full flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-950 border border-slate-800 text-left">
    <span><span className="text-sm font-bold text-slate-50 block">{label}</span>{hint && <span className="text-[11px] text-slate-500">{hint}</span>}</span>
    <span className={`w-10 h-6 rounded-full p-0.5 transition-colors shrink-0 ${value ? 'bg-emerald-500' : 'bg-slate-700'}`}><span className={`block w-5 h-5 rounded-full bg-white transition-transform ${value ? 'translate-x-4' : ''}`} /></span>
  </button>
);
const Field: React.FC<{ label: string; children: React.ReactNode; hint?: string }> = ({ label, children, hint }) => <div><label className={labelCls}>{label}</label>{children}{hint && <p className="text-[11px] text-slate-500 mt-1">{hint}</p>}</div>;
const Num: React.FC<{ value: any; onChange: (v: string) => void; placeholder?: string }> = ({ value, onChange, placeholder }) => <input value={value ?? ''} inputMode="decimal" placeholder={placeholder} onChange={e => onChange(e.target.value.replace(/[^\d.]/g, ''))} className={inputCls} />;
const Title: React.FC<{ title: string; sub?: string; right?: React.ReactNode }> = ({ title, sub, right }) => <div className="flex items-start justify-between gap-3"><div><h2 className="text-lg font-extrabold text-slate-50">{title}</h2>{sub && <p className="text-xs text-slate-400 mt-0.5">{sub}</p>}</div>{right}</div>;
function useLoad<T>(url: string) { const [d, setD] = useState<T | null>(null); const load = useCallback(() => x.get<T>(url).then(setD).catch(e => { setD(v => v); fail(e); }), [url]); useEffect(() => { load(); }, [load]); return [d, load, setD] as const; }

// ============================================================ Websites + Tutorials (simple CRUD)
type FieldDef = { key: string; label: string; type?: 'text' | 'area' | 'num' | 'bool' | 'lines'; hint?: string };
const Crud: React.FC<{ title: string; sub: string; url: string; listKey: string; fields: FieldDef[]; rowTitle: (r: any) => string; rowSub: (r: any) => string; empty: any }> = ({ title, sub, url, listKey, fields, rowTitle, rowSub, empty }) => {
  const [d, load] = useLoad<any>(url); const [edit, setEdit] = useState<any | null>(null); const [saving, setSaving] = useState(false);
  const toForm = (r: any) => { const o: any = { ...r }; for (const f of fields) if (f.type === 'lines') o[f.key] = (r[f.key] || []).join('\n'); return o; };
  const save = async () => {
    setSaving(true);
    try { const b: any = { ...edit }; for (const f of fields) if (f.type === 'lines') b[f.key] = String(edit[f.key] || '').split('\n').map(s => s.trim()).filter(Boolean); if (edit.id) await x.put(`${url}/${edit.id}`, b); else await x.post(url, b); setEdit(null); load(); }
    catch (e) { await fail(e); } finally { setSaving(false); }
  };
  const del = async (r: any) => { if (!(await confirmDialog({ title: 'Delete this?', message: rowTitle(r), confirmText: 'Delete', tone: 'danger' }))) return; try { await x.del(`${url}/${r.id}`); load(); } catch (e) { fail(e); } };
  if (!d) return <Skel h="h-64" />;
  const rows: any[] = d[listKey] || [];
  return (
    <div className="space-y-5">
      <Title title={title} sub={sub} right={!edit && <button onClick={() => setEdit({ ...empty })} className={btn}><Plus className="w-4 h-4" /> Add</button>} />
      {edit ? (
        <div className={card + ' space-y-3'}>
          {fields.map(f => f.type === 'bool' ? <Toggle key={f.key} label={f.label} hint={f.hint} value={!!edit[f.key]} onChange={v => setEdit({ ...edit, [f.key]: v })} /> : (
            <Field key={f.key} label={f.label} hint={f.hint}>{f.type === 'area' || f.type === 'lines' ? <textarea value={edit[f.key] ?? ''} rows={f.type === 'lines' ? 3 : 4} onChange={e => setEdit({ ...edit, [f.key]: e.target.value })} className={inputCls} /> : f.type === 'num' ? <Num value={edit[f.key]} onChange={v => setEdit({ ...edit, [f.key]: v })} /> : <input value={edit[f.key] ?? ''} onChange={e => setEdit({ ...edit, [f.key]: e.target.value })} className={inputCls} />}</Field>))}
          <div className="flex gap-2"><button onClick={() => setEdit(null)} className={ghostBtn + ' !py-3 flex-1 justify-center'}>Cancel</button><button onClick={save} disabled={saving} className={btn + ' flex-1'}>{saving && <Loader2 className="w-4 h-4 animate-spin" />} Save</button></div>
        </div>
      ) : rows.length === 0 ? <p className="text-xs text-slate-500 text-center py-8">Nothing here yet.</p> : <div className="space-y-2">{rows.map(r => (
        <div key={r.id} className="flex items-center justify-between gap-3 p-3.5 rounded-2xl bg-slate-900 border border-slate-800"><div className="min-w-0"><div className="text-sm font-bold text-slate-50 truncate">{rowTitle(r)}</div><div className="text-[11px] text-slate-500 truncate">{rowSub(r)}</div></div><div className="flex gap-2 shrink-0">{r.published === false && <Pill tone="mute">Hidden</Pill>}<button onClick={() => setEdit(toForm(r))} className={ghostBtn}>Edit</button><button onClick={() => del(r)} aria-label="Delete" className="p-2 rounded-lg hover:bg-slate-800 text-rose-700"><Trash2 className="w-4 h-4" /></button></div></div>))}</div>}
    </div>
  );
};
export const AdminTutorials: React.FC = () => <Crud title="Tutorials" sub="Free guides. Use YouTube links or any web page; pictures are links too." url="/api/admin/tutorials" listKey="tutorials" rowTitle={r => r.title} rowSub={r => r.category}
  empty={{ title: '', description: '', category: 'General', videoUrl: '', linkUrl: '', imageUrls: '', sortOrder: '', published: true }}
  fields={[{ key: 'title', label: 'Title' }, { key: 'category', label: 'Category' }, { key: 'description', label: 'Steps or description', type: 'area' }, { key: 'videoUrl', label: 'Video link (YouTube or .mp4, optional)' }, { key: 'linkUrl', label: 'Full guide link (optional)' }, { key: 'imageUrls', label: 'Picture links (one per line, optional)', type: 'lines' }, { key: 'sortOrder', label: 'Order', type: 'num' }, { key: 'published', label: 'Visible to customers', type: 'bool' }]} />;

/** Shrinks a phone photo so the dashboard stays fast. */
const shrink = (file: File) => new Promise<string>((resolve, reject) => {
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.onerror = () => reject(new Error('Could not open that picture.'));
  img.onload = () => {
    const k = Math.min(1, 1000 / img.width, 1000 / img.height);
    const c = document.createElement('canvas'); c.width = img.width * k; c.height = img.height * k;
    const g = c.getContext('2d')!; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
    URL.revokeObjectURL(url);
    resolve(c.toDataURL('image/jpeg', 0.8));
  };
  img.src = url;
});

// ============================================================ Welcome pop-up + announcements
export const AdminPopup: React.FC = () => {
  const [d, load] = useLoad<{ settings: any; defaults: any }>('/api/admin/welcome-popup');
  const [f, setF] = useState<any>(null); const [anns, loadA] = useLoad<{ announcements: any[] }>('/api/admin/announcements'); const [a, setA] = useState({ title: '', message: '', level: 'info', days: '7', images: [] as string[] });
  useEffect(() => { if (d) setF(d.settings); }, [d]);
  const save = async () => { try { await x.put('/api/admin/welcome-popup', f); await load(); await noticeDialog({ title: 'Saved', message: 'The welcome pop-up is updated.' }); } catch (e) { fail(e); } };
  const reset = async () => { if (!(await confirmDialog({ title: 'Restore default texts?', message: 'Your channel link is kept.', confirmText: 'Restore' }))) return; try { await x.post('/api/admin/welcome-popup/reset', {}); load(); } catch (e) { fail(e); } };
  const post = async () => { try { await x.post('/api/admin/announcements', a); setA({ title: '', message: '', level: 'info', days: '7', images: [] as string[] }); loadA(); } catch (e) { fail(e); } };
  const rm = async (id: string) => { try { await x.del(`/api/admin/announcements/${id}`); loadA(); } catch (e) { fail(e); } };
  if (!f) return <Skel h="h-96" />;
  const t = (k: string, l: string, area?: boolean) => <Field label={l}>{area ? <textarea rows={2} value={f[k] || ''} onChange={e => setF({ ...f, [k]: e.target.value })} className={inputCls} /> : <input value={f[k] || ''} onChange={e => setF({ ...f, [k]: e.target.value })} className={inputCls} />}</Field>;
  const pages = ['all', 'dashboard', 'home', 'marketplace'];
  return (
    <div className="space-y-5">
      <Title title="Welcome pop-up" sub="A friendly message that invites customers to your WhatsApp channel." right={<button onClick={reset} className={ghostBtn}>Restore texts</button>} />
      <div className={card + ' space-y-3'}>
        <Toggle label="Show the pop-up" value={!!f.enabled} onChange={v => setF({ ...f, enabled: v })} />
        <Field label="WhatsApp channel link" hint="Looks like https://whatsapp.com/channel/..."><input value={f.channelUrl || ''} onChange={e => setF({ ...f, channelUrl: e.target.value })} className={inputCls} /></Field>
        {t('heading', 'Heading')}{t('subtitle', 'Sub heading')}{t('description', 'Description', true)}{t('additionalMessage', 'Extra message', true)}{t('whatsappButtonText', 'Join button text')}{t('dismissButtonText', 'Dismiss button text')}
        <div className="grid grid-cols-2 gap-3">
          <Field label="How often"><Select value={f.displayFrequency} onChange={v => setF({ ...f, displayFrequency: v })} className="!bg-slate-950" options={[{ value: 'first', label: 'Once only' }, { value: '7d', label: 'Every 7 days' }, { value: '15d', label: 'Every 15 days' }, { value: '30d', label: 'Every 30 days' }, { value: 'every', label: 'Every visit' }]} /></Field>
          <Field label="Delay"><Select value={String(f.displayDelay)} onChange={v => setF({ ...f, displayDelay: Number(v) })} className="!bg-slate-950" options={[{ value: '0', label: 'Right away' }, { value: '1000', label: '1 second' }, { value: '3000', label: '3 seconds' }, { value: '5000', label: '5 seconds' }]} /></Field>
        </div>
        <Field label="Show on"><div className="flex flex-wrap gap-2">{pages.map(p => { const on = (f.eligiblePages || []).includes(p); return <button key={p} type="button" onClick={() => setF({ ...f, eligiblePages: on ? (f.eligiblePages || []).filter((x: string) => x !== p) : [...(f.eligiblePages || []).filter((x: string) => p === 'all' ? false : x !== 'all'), p] })} className={`px-3 py-1.5 rounded-lg text-xs font-bold border ${on ? 'bg-emerald-500/15 border-emerald-500 text-emerald-700' : 'bg-slate-950 border-slate-700 text-slate-400'}`}>{p === 'all' ? 'All pages' : p}</button>; })}</div></Field>
        <button onClick={save} className={primaryBtn}>Save pop-up</button>
      </div>
      <Title title="Announcements" sub="Shown on customers' dashboards. Stock alerts also appear here automatically." />
      <div className={card + ' space-y-3'}>
        <input value={a.title} onChange={e => setA({ ...a, title: e.target.value })} placeholder="Title" maxLength={120} className={inputCls} />
        <textarea value={a.message} onChange={e => setA({ ...a, message: e.target.value })} placeholder="Message" rows={6} maxLength={2000} className={inputCls} />
        <Field label={`Pictures (${a.images.length} of 4)`}><input type="file" accept="image/*" multiple disabled={a.images.length >= 4} className="text-xs text-slate-400" onChange={e => { const files = Array.from(e.target.files || []).slice(0, 4 - a.images.length); e.target.value = ''; Promise.all(files.map(shrink)).then(added => setA(v => ({ ...v, images: [...v.images, ...added].slice(0, 4) }))).catch(fail); }} /></Field>
        {a.images.length > 0 && <div className="grid grid-cols-2 gap-2">{a.images.map((src, i) => <div key={i}><img src={src} alt={`Picture ${i + 1}`} className="w-full aspect-square object-contain rounded-xl bg-slate-950" /><button type="button" onClick={() => setA(v => ({ ...v, images: v.images.filter((_, n) => n !== i) }))} className="text-xs font-bold text-rose-700 pt-1">Remove picture {i + 1}</button></div>)}</div>}
        <div className="grid grid-cols-2 gap-3"><Select value={a.level} onChange={v => setA({ ...a, level: v })} className="!bg-slate-950" options={[{ value: 'info', label: 'Information' }, { value: 'success', label: 'Good news' }, { value: 'warning', label: 'Warning' }]} /><Select value={a.days} onChange={v => setA({ ...a, days: v })} className="!bg-slate-950" options={[{ value: '1', label: 'For 1 day' }, { value: '3', label: 'For 3 days' }, { value: '7', label: 'For 7 days' }, { value: '30', label: 'For 30 days' }]} /></div>
        <button onClick={post} className={primaryBtn}><Send className="w-4 h-4" /> Post announcement</button>
        {(anns?.announcements || []).map(n => (<div key={n.id} className="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-950 border border-slate-800 text-xs"><div className="min-w-0"><div className="font-bold text-slate-50 truncate">{n.title}</div><div className="text-slate-500 truncate">{n.message}</div></div><button onClick={() => rm(n.id)} aria-label="Delete" className="p-2 rounded-lg hover:bg-slate-800 text-rose-700 shrink-0"><Trash2 className="w-4 h-4" /></button></div>))}
      </div>
    </div>
  );
};

// ============================================================ Price manager
export const AdminPrices: React.FC = () => {
  const [d, load] = useLoad<{ providers: any[]; log: any[]; limits: any }>('/api/admin/price-adjust');
  const [sel, setSel] = useState<string[]>([]); const [action, setAction] = useState('add'); const [type, setType] = useState('amount'); const [value, setValue] = useState(''); const [busy, setBusy] = useState(false);
  if (!d) return <Skel h="h-96" />;
  const apply = async () => {
    if (!sel.length) { await noticeDialog({ title: 'Choose providers', message: 'Select at least one provider first.' }); return; }
    const txt = action === 'reset' ? 'Restore the original prices' : `${action === 'add' ? 'Add' : action === 'subtract' ? 'Subtract' : 'Set to'} ${type === 'percent' ? value + '%' : money(Number(value))}`;
    if (!(await confirmDialog({ title: 'Change prices?', message: `${txt} on ${sel.length} provider${sel.length === 1 ? '' : 's'}.\nPrices never go below what the supplier charges you.`, confirmText: 'Apply' }))) return;
    setBusy(true);
    try { await x.post('/api/admin/price-adjust', { keys: sel, action, type, value }); setValue(''); load(); } catch (e) { await fail(e); } finally { setBusy(false); }
  };
  return (
    <div className="space-y-5">
      <Title title="Price manager" sub="Raise or lower prices for a whole provider at once. It adds on top of your existing markups." />
      <div className={card + ' space-y-4'}>
        <div className="space-y-1.5">{d.providers.map(p => { const on = sel.includes(p.key); return (
          <button key={p.key} type="button" onClick={() => setSel(on ? sel.filter(k => k !== p.key) : [...sel, p.key])} className={`w-full flex items-center justify-between gap-3 p-3 rounded-xl border text-left text-xs ${on ? 'border-emerald-500 bg-emerald-500/10' : 'border-slate-800 bg-slate-950'}`}><span className="font-bold text-slate-50">{p.label} <span className="text-slate-500 font-normal">{p.unit}</span></span><span className="font-mono text-slate-300 shrink-0">{p.amountNgn || p.percent ? `${p.amountNgn ? (p.amountNgn > 0 ? '+' : '') + money(p.amountNgn) + ' ' : ''}${p.percent ? (p.percent > 0 ? '+' : '') + p.percent + '%' : ''}` : 'default'}</span></button>); })}</div>
        <button onClick={() => setSel(sel.length === d.providers.length ? [] : d.providers.map(p => p.key))} className="text-xs font-bold text-emerald-700">{sel.length === d.providers.length ? 'Clear selection' : 'Select all'}</button>
        <div className="grid grid-cols-3 gap-3"><Select value={action} onChange={setAction} className="!bg-slate-950" options={[{ value: 'add', label: 'Add' }, { value: 'subtract', label: 'Subtract' }, { value: 'set', label: 'Set to' }, { value: 'reset', label: 'Restore' }]} /><Select value={type} onChange={setType} className="!bg-slate-950" options={[{ value: 'amount', label: 'Naira' }, { value: 'percent', label: 'Percent' }]} /><Num value={value} onChange={setValue} placeholder="Value" /></div>
        <button onClick={apply} disabled={busy || (action !== 'reset' && !value)} className={primaryBtn}>{busy && <Loader2 className="w-4 h-4 animate-spin" />} Apply</button>
      </div>
      {d.log.length > 0 && <div className={card + ' space-y-1.5'}><h3 className="text-sm font-extrabold text-slate-50">Recent changes</h3>{d.log.map((l: any) => <div key={l.id} className="text-[11px] text-slate-400">{when(l.createdAt)} • {l.label}</div>)}</div>}
    </div>
  );
};

// ============================================================ Live chat inbox
export const AdminLiveChat: React.FC<{ onUnread?: (n: number) => void }> = ({ onUnread }) => {
  const [rows, setRows] = useState<any[] | null>(null); const [cur, setCur] = useState<any | null>(null); const [thread, setThread] = useState<any>(null); const [text, setText] = useState(''); const [sending, setSending] = useState(false);
  const curId = useRef<string>(''); const end = useRef<HTMLDivElement>(null);
  const loadList = useCallback(() => x.get<{ conversations: any[]; unread: number }>('/api/admin/support/live').then(r => { setRows(r.conversations); onUnread?.(r.unread); }).catch(() => setRows(v => v || [])), [onUnread]);
  const loadThread = useCallback(() => curId.current ? x.get<any>(`/api/admin/support/live/${curId.current}`).then(setThread).catch(() => {}) : Promise.resolve(), []);
  useEffect(() => { loadList(); const t = setInterval(() => { if (!document.hidden) { loadList(); loadThread(); } }, 5000); return () => clearInterval(t); }, [loadList, loadThread]);
  useEffect(() => { end.current?.scrollIntoView({ behavior: 'smooth' }); }, [thread?.messages?.length]);
  const open = (r: any) => { curId.current = r.userId; setCur(r); setThread(null); loadThread().then(loadList); };
  const send = async () => { const t = text.trim(); if (!t || !cur) return; setSending(true); try { await x.post(`/api/admin/support/live/${cur.userId}`, { text: t }); setText(''); await loadThread(); } catch (e) { await fail(e); } finally { setSending(false); } };
  const setSt = async (s: 'open' | 'closed') => { try { await x.post(`/api/admin/support/live/${cur.userId}/status`, { status: s }); await loadThread(); loadList(); } catch (e) { fail(e); } };
  if (cur) return (
    <div className="space-y-3">
      <div className="flex items-center justify-between gap-3"><button onClick={() => { curId.current = ''; setCur(null); setThread(null); loadList(); }} className={ghostBtn}>Back</button><div className="text-sm font-bold text-slate-50 truncate">{thread?.customer?.name || cur.name} <span className="text-slate-500 font-normal">{thread?.customer?.email || cur.email}</span></div>{thread && <button onClick={() => setSt(thread.status === 'open' ? 'closed' : 'open')} className={ghostBtn}>{thread.status === 'open' ? <><Lock className="w-3.5 h-3.5" /> Close</> : <><Unlock className="w-3.5 h-3.5" /> Reopen</>}</button>}</div>
      <div className="rounded-2xl bg-slate-900 border border-slate-800 flex flex-col h-[65vh] min-h-[380px]">
        <div className="flex-1 overflow-y-auto p-4 space-y-2.5">{!thread ? <Skel h="h-24" /> : thread.messages.map((m: any) => (<div key={m.id} className={`flex ${m.sender === 'admin' ? 'justify-end' : 'justify-start'}`}><div className={`max-w-[82%] rounded-2xl px-3.5 py-2.5 text-sm whitespace-pre-wrap break-words ${m.sender === 'admin' ? 'bg-emerald-500 text-white' : 'bg-slate-950 border border-slate-800 text-slate-100'}`}>{m.text}<div className="text-[10px] mt-1 opacity-70">{when(m.createdAt)}</div></div></div>))}<div ref={end} /></div>
        {thread?.status === 'closed' ? <p className="p-3 border-t border-slate-800 text-xs text-slate-400">Closed. Reopen it to reply.</p> : <div className="p-3 border-t border-slate-800 flex gap-2"><input value={text} onChange={e => setText(e.target.value)} onKeyDown={e => { if (e.key === 'Enter') send(); }} placeholder="Reply" maxLength={2000} className={inputCls} /><button onClick={send} disabled={sending || !text.trim()} aria-label="Send" className="px-4 rounded-xl bg-emerald-500 hover:bg-emerald-600 disabled:opacity-50 text-white shrink-0"><Send className="w-4 h-4" /></button></div>}
      </div>
    </div>
  );
  return (
    <div className="space-y-4"><Title title="Live chat" sub="Customer messages. This list refreshes by itself." />
      {rows === null ? <Skel h="h-48" /> : rows.length === 0 ? <p className="text-xs text-slate-500 text-center py-10">No conversations yet.</p> : <div className="space-y-2">{rows.map(r => (
        <button key={r.userId} onClick={() => open(r)} className="w-full flex items-center justify-between gap-3 p-3.5 rounded-2xl bg-slate-900 border border-slate-800 hover:border-slate-700 text-left"><div className="min-w-0"><div className="text-sm font-bold text-slate-50 truncate">{r.name} <span className="text-slate-500 font-normal text-xs">{r.email}</span></div><div className="text-xs text-slate-400 truncate">{r.lastMessage}</div></div><div className="text-right shrink-0 space-y-1"><div className="text-[10px] text-slate-500">{when(r.lastAt)}</div>{r.unread > 0 ? <span className="inline-block min-w-5 px-1.5 py-0.5 rounded-full bg-emerald-500 text-white text-[10px] font-bold">{r.unread}</span> : r.status === 'closed' ? <Pill tone="mute">Closed</Pill> : null}</div></button>))}</div>}
    </div>
  );
};
