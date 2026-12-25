import React, { useCallback, useEffect, useState } from 'react';
import { Loader2, Save, Trash2 } from 'lucide-react';
import { confirmDialog, noticeDialog, promptDialog } from './ui/Dialogs';
import { x } from '../api/addons';
import { money, inputCls, labelCls, primaryBtn, ghostBtn, card, Pill, Skel } from './ui/AddonBits';
import type { PartnerSettings } from './PartnerViews';

interface Totals { held: number; available: number; inPayout: number; paid: number }
interface AdminReseller {
  id: string; status: 'pending' | 'approved' | 'rejected' | 'suspended'; username: string; brandName: string; color: string; whatsapp: string; telegram: string; pitch: string;
  rejectReason: string; commissionPct: number | null; effectivePct: number; ownerName: string; ownerEmail: string; createdAt: number; customers: number; totals: Totals;
  bankName: string; accountName: string; accountNumber: string;
}
interface AdminPayout { id: string; amount: number; status: 'requested' | 'paid' | 'rejected'; bankName: string; accountName: string; accountNumber: string; note: string; createdAt: number; brandName: string; username: string }
interface AdminKey { id: string; name: string; mode: string; preview: string; createdAt: number; lastUsedAt: number | null; ownerEmail: string }
interface Data { settings: PartnerSettings; resellers: AdminReseller[]; payouts: AdminPayout[]; keys: AdminKey[] }

const fail = (e: any) => noticeDialog({ title: 'Could not save', message: e?.message || 'Something went wrong.', tone: 'danger' });
const when = (t: number) => new Date(t).toLocaleDateString('en-NG', { day: 'numeric', month: 'short', year: 'numeric' });
const STATUS_TONE: Record<string, 'good' | 'wait' | 'bad' | 'mute'> = { approved: 'good', pending: 'wait', rejected: 'bad', suspended: 'bad' };

const Toggle: React.FC<{ label: string; hint?: string; value: boolean; onChange: (v: boolean) => void }> = ({ label, hint, value, onChange }) => (
  <button type="button" onClick={() => onChange(!value)} className="w-full flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-950 border border-slate-800 text-left">
    <span><span className="text-sm font-bold text-slate-50 block">{label}</span>{hint && <span className="text-[11px] text-slate-500">{hint}</span>}</span>
    <span className={`w-10 h-6 rounded-full p-0.5 transition-colors shrink-0 ${value ? 'bg-emerald-500' : 'bg-slate-700'}`}><span className={`block w-5 h-5 rounded-full bg-white transition-transform ${value ? 'translate-x-4' : ''}`} /></span>
  </button>
);

export const AdminPartners: React.FC<{ onFeedback?: (m: any) => void }> = () => {
  const [d, setD] = useState<Data | null>(null);
  const [s, setS] = useState<PartnerSettings | null>(null);
  const [busy, setBusy] = useState('');
  const [tab, setTab] = useState<'resellers' | 'payouts' | 'keys'>('resellers');
  const load = useCallback(() => x.get<Data>('/api/admin/partners').then(r => { setD(r); setS(r.settings); }).catch(fail), []);
  useEffect(() => { load(); }, [load]);

  if (!d || !s) return <Skel h="h-96" />;
  const pending = d.resellers.filter(r => r.status === 'pending').length;
  const waiting = d.payouts.filter(p => p.status === 'requested').length;

  const save = async () => {
    setBusy('settings');
    try { const r = await x.put<{ settings: PartnerSettings }>('/api/admin/partners/settings', s); setS(r.settings); await noticeDialog({ title: 'Saved', message: 'Partner settings updated.' }); await load(); }
    catch (e) { await fail(e); } finally { setBusy(''); }
  };
  // The two main switches save the moment they are tapped
  const flip = async (key: 'resellerEnabled' | 'apiEnabled', value: boolean) => {
    const label = key === 'resellerEnabled' ? 'the partner program' : 'the API and docs';
    if (!value && !(await confirmDialog({ title: `Switch off ${label}?`, message: key === 'resellerEnabled' ? 'It disappears from every menu. Reseller stores go offline, new sales earn no commission and nobody can apply or withdraw. Money already earned is kept.' : 'It disappears from every menu. Every API key stops working straight away and the docs page closes.', confirmText: 'Switch off', tone: 'danger' }))) return;
    setS({ ...s, [key]: value });
    try { await x.put('/api/admin/partners/settings', { [key]: value }); await load(); } catch (e) { setS({ ...s, [key]: !value }); await fail(e); }
  };
  const act = async (r: AdminReseller, action: string, body: any = {}) => {
    setBusy(r.id + action);
    try { await x.post(`/api/admin/partners/resellers/${r.id}/${action}`, body); await load(); } catch (e) { await fail(e); } finally { setBusy(''); }
  };
  const reject = async (r: AdminReseller) => {
    const reason = await promptDialog({ title: 'Reject application', label: 'Reason (the reseller will see this)', placeholder: 'e.g. We could not verify your WhatsApp number', required: true });
    if (reason) act(r, 'reject', { reason });
  };
  const suspend = async (r: AdminReseller) => {
    const reason = await promptDialog({ title: 'Pause this store', label: 'Reason (optional)', placeholder: 'Why is it paused?' });
    if (reason !== null) act(r, 'suspend', { reason });
  };
  const commission = async (r: AdminReseller) => {
    const v = await promptDialog({ title: `Commission for ${r.brandName}`, label: `Percent (leave empty to use the default ${s.commissionPct}%)`, defaultValue: r.commissionPct === null ? '' : String(r.commissionPct) });
    if (v === null) return;
    act(r, 'commission', { commissionPct: v.trim() === '' ? null : Number(v) });
  };
  const payout = async (p: AdminPayout, action: 'paid' | 'reject') => {
    if (action === 'paid') { if (!(await confirmDialog({ title: 'Mark as paid', message: `Confirm you sent ${money(p.amount)} to ${p.accountName}, ${p.bankName} ${p.accountNumber}.`, confirmText: 'Yes, paid' }))) return; }
    const note = action === 'reject' ? await promptDialog({ title: 'Decline payout', label: 'Reason (the reseller will see this)', required: true }) : '';
    if (action === 'reject' && !note) return;
    setBusy(p.id);
    try { await x.post(`/api/admin/partners/payouts/${p.id}/${action}`, { note }); await load(); } catch (e) { await fail(e); } finally { setBusy(''); }
  };
  const revoke = async (k: AdminKey) => {
    if (!(await confirmDialog({ title: 'Delete key', message: `Delete "${k.name}" owned by ${k.ownerEmail}? It stops working immediately.`, confirmText: 'Delete', tone: 'danger' }))) return;
    try { await x.del('/api/admin/partners/keys/' + k.id); await load(); } catch (e) { await fail(e); }
  };

  const num = (key: 'commissionPct' | 'holdHours' | 'minPayout') => (
    <input className={inputCls} inputMode="decimal" value={String(s[key])} onChange={e => setS({ ...s, [key]: e.target.value.replace(/[^0-9.]/g, '') as any })} />
  );

  return (
    <div className="space-y-6">
      <div><h2 className="text-lg font-extrabold text-slate-50">Partner program</h2><p className="text-xs text-slate-400 mt-0.5">Reseller stores with commission, and API keys for developers.</p></div>

      <div className={card + ' space-y-4'}>
        <h3 className="text-sm font-extrabold text-slate-50">Switches and settings</h3>
        <div className="grid sm:grid-cols-2 gap-2">
          <Toggle label="Partner program (reseller stores)" hint={s.resellerEnabled ? 'On. Tap to switch off for everyone.' : 'Off. Hidden from customers and not working.'} value={s.resellerEnabled} onChange={v => flip('resellerEnabled', v)} />
          <Toggle label="API and API docs" hint={s.apiEnabled ? 'On. Tap to switch off for everyone.' : 'Off. Keys do not work and docs are hidden.'} value={s.apiEnabled} onChange={v => flip('apiEnabled', v)} />
        </div>
        <div className="grid sm:grid-cols-3 gap-3">
          <div><label className={labelCls}>Default commission (%)</label>{num('commissionPct')}</div>
          <div><label className={labelCls}>Lock earnings for (hours)</label>{num('holdHours')}</div>
          <div><label className={labelCls}>Minimum payout (₦)</label>{num('minPayout')}</div>
        </div>
        <div className="grid sm:grid-cols-2 gap-3">
          <div><label className={labelCls}>Payout days (shown to resellers)</label><input className={inputCls} value={s.payoutDays} onChange={e => setS({ ...s, payoutDays: e.target.value })} /></div>
          <div><label className={labelCls}>Your main domain</label><input className={inputCls} value={s.baseDomain} placeholder="yourdomain.com" onChange={e => setS({ ...s, baseDomain: e.target.value })} /></div>
        </div>
        <div className="p-3 rounded-xl bg-sky-500/10 border border-sky-500/30 text-[11px] text-sky-700 leading-relaxed">
          <b>For store links to work</b> (name.{s.baseDomain || 'yourdomain.com'}): in your DNS add a wildcard record <code>*</code> (CNAME) pointing to your Render address, then in Render open your service, Settings, Custom Domains, and add <code>*.{s.baseDomain || 'yourdomain.com'}</code>. Your main site stays on {s.baseDomain || 'yourdomain.com'}. Changing the commission only affects new sales.
        </div>
        <button disabled={busy === 'settings'} onClick={save} className={primaryBtn + ' !w-auto'}>{busy === 'settings' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}Save settings</button>
      </div>

      <div className="flex gap-2">
        {([['resellers', `Resellers${pending ? ` (${pending} new)` : ''}`], ['payouts', `Payouts${waiting ? ` (${waiting} waiting)` : ''}`], ['keys', `API keys (${d.keys.length})`]] as const).map(([k, l]) => (
          <button key={k} onClick={() => setTab(k)} className={`px-4 py-2 rounded-xl text-xs font-bold border ${tab === k ? 'border-emerald-500 bg-emerald-500/10 text-slate-50' : 'border-slate-800 bg-slate-900 text-slate-400'}`}>{l}</button>
        ))}
      </div>

      {tab === 'resellers' && (
        <div className="space-y-3">
          {d.resellers.length === 0 && <div className={card + ' text-sm text-slate-500 text-center'}>No applications yet.</div>}
          {d.resellers.map(r => (
            <div key={r.id} className={card + ' space-y-3'}>
              <div className="flex items-start justify-between gap-3 flex-wrap">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap"><span className="w-6 h-6 rounded-md text-white text-[11px] font-extrabold inline-flex items-center justify-center" style={{ background: r.color }}>{(r.brandName[0] || '?').toUpperCase()}</span><span className="text-sm font-extrabold text-slate-50">{r.brandName}</span><Pill tone={STATUS_TONE[r.status]}>{r.status}</Pill></div>
                  <div className="text-[11px] text-slate-500 mt-1">{r.username}.{s.baseDomain || 'yourdomain.com'} · {r.ownerName} · {r.ownerEmail} · applied {when(r.createdAt)}</div>
                  <div className="text-[11px] text-slate-500">WhatsApp {r.whatsapp}{r.telegram ? ` · Telegram @${r.telegram}` : ''} · {r.effectivePct}% commission{r.commissionPct !== null ? ' (custom)' : ''}</div>
                  {r.pitch && <p className="text-xs text-slate-300 mt-2 p-2.5 rounded-lg bg-slate-950 border border-slate-800">{r.pitch}</p>}
                </div>
                {r.status === 'approved' && <div className="text-right text-[11px] text-slate-500"><div>{r.customers} customers</div><div>Ready {money(r.totals.available)} · Locked {money(r.totals.held)}</div><div>Paid {money(r.totals.paid)}</div></div>}
              </div>
              <div className="flex flex-wrap gap-2">
                {r.status === 'pending' && <><button disabled={!!busy} onClick={() => act(r, 'approve')} className={ghostBtn + ' !bg-emerald-500 !text-white !border-emerald-500'}>Approve</button><button disabled={!!busy} onClick={() => reject(r)} className={ghostBtn + ' !text-rose-700'}>Reject</button></>}
                {r.status === 'approved' && <><button disabled={!!busy} onClick={() => commission(r)} className={ghostBtn}>Set commission</button><button disabled={!!busy} onClick={() => suspend(r)} className={ghostBtn + ' !text-rose-700'}>Pause store</button></>}
                {r.status === 'suspended' && <button disabled={!!busy} onClick={() => act(r, 'reinstate')} className={ghostBtn}>Reinstate</button>}
                {r.status === 'rejected' && <span className="text-[11px] text-slate-500">Rejected: {r.rejectReason}</span>}
              </div>
            </div>
          ))}
        </div>
      )}

      {tab === 'payouts' && (
        <div className="rounded-2xl border border-slate-800 bg-slate-900 divide-y divide-slate-800">
          {d.payouts.length === 0 && <div className="p-8 text-center text-sm text-slate-500">No payout requests yet.</div>}
          {d.payouts.map(p => (
            <div key={p.id} className="p-4 flex items-center justify-between gap-3 flex-wrap">
              <div className="min-w-0"><div className="text-sm font-extrabold text-slate-50">{money(p.amount)} <span className="text-xs font-semibold text-slate-400">· {p.brandName}</span></div><div className="text-[11px] text-slate-500">{p.accountName} · {p.bankName} {p.accountNumber} · {when(p.createdAt)}{p.note ? ` · ${p.note}` : ''}</div></div>
              {p.status === 'requested' ? <div className="flex gap-2"><button disabled={busy === p.id} onClick={() => payout(p, 'paid')} className={ghostBtn + ' !bg-emerald-500 !text-white !border-emerald-500'}>Mark paid</button><button disabled={busy === p.id} onClick={() => payout(p, 'reject')} className={ghostBtn + ' !text-rose-700'}>Decline</button></div> : <Pill tone={p.status === 'paid' ? 'good' : 'bad'}>{p.status === 'paid' ? 'Paid' : 'Declined'}</Pill>}
            </div>
          ))}
        </div>
      )}

      {tab === 'keys' && (
        <div className="rounded-2xl border border-slate-800 bg-slate-900 divide-y divide-slate-800">
          {d.keys.length === 0 && <div className="p-8 text-center text-sm text-slate-500">No API keys yet.</div>}
          {d.keys.map(k => (
            <div key={k.id} className="p-4 flex items-center justify-between gap-3">
              <div className="min-w-0"><div className="flex items-center gap-2"><span className="text-sm font-bold text-slate-50 truncate">{k.name}</span><Pill tone={k.mode === 'live' ? 'good' : 'info'}>{k.mode}</Pill></div><div className="text-[11px] text-slate-500"><code>{k.preview}</code> · {k.ownerEmail} · {k.lastUsedAt ? 'used ' + when(k.lastUsedAt) : 'never used'}</div></div>
              <button onClick={() => revoke(k)} className={ghostBtn + ' !text-rose-700'}><Trash2 className="w-3.5 h-3.5" /> Delete</button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
