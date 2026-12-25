import React, { useEffect, useMemo, useState, useCallback } from 'react';
import { Search, X, Key, Copy, Ban, ShieldAlert, ExternalLink, Wallet, Check, RefreshCw } from 'lucide-react';
import { api } from '../api/client';
import { CustomerDetails, Order, User } from '../types';

type Row = User & { ordersCount: number; fundingCount: number };

const naira = (n: number) => `₦${Math.abs(n).toLocaleString('en-NG')}`;
const dt = (t?: number | null) => (t ? new Date(t).toLocaleString() : 'Never');

function ago(t?: number | null): string {
  if (!t) return 'Never';
  const s = Math.max(0, Math.floor((Date.now() - t) / 1000));
  if (s < 60) return 'Just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 86400 * 30) return `${Math.floor(s / 86400)} d ago`;
  return new Date(t).toLocaleDateString();
}

const Badge: React.FC<{ tone: 'red' | 'amber' | 'blue' | 'green' | 'gray'; children: React.ReactNode }> = ({ tone, children }) => {
  const c = {
    red: 'bg-rose-500/15 text-rose-600 border-rose-500/30',
    amber: 'bg-amber-500/15 text-amber-700 border-amber-500/30',
    blue: 'bg-emerald-500/15 text-emerald-700 border-emerald-500/30',
    green: 'bg-green-500/15 text-green-700 border-green-500/30',
    gray: 'bg-slate-800 text-slate-400 border-slate-700'
  }[tone];
  return <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${c}`}>{children}</span>;
};

const statusBadges = (u: User) => (
  <>
    {u.isBanned && <Badge tone="red">Banned</Badge>}
    {u.isSuspended && <Badge tone="red">Suspended</Badge>}
    {u.isRestricted && <Badge tone="amber">Restricted</Badge>}
    {u.tempPasswordActive && <Badge tone="blue">Temp password</Badge>}
  </>
);

const orderTone = (s: Order['status']) => (s === 'COMPLETED' ? 'green' : s === 'WAITING_SMS' ? 'amber' : 'gray');

// ------------------------------------------------------------------ main list
export const AdminCustomers: React.FC<{
  onFeedback: (f: { type: 'success' | 'error'; message: string }) => void;
  onAdjust: (u: User) => void;
  refreshKey: number;
}> = ({ onFeedback, onAdjust, refreshKey }) => {
  const [rows, setRows] = useState<Row[]>([]);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [loading, setLoading] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);

  const load = useCallback(() => {
    setLoading(true);
    api.admin.getUsers({ search: search.trim(), status })
      .then(r => setRows(r.users))
      .catch(e => onFeedback({ type: 'error', message: e.message || 'Could not load customers' }))
      .finally(() => setLoading(false));
  }, [search, status, onFeedback]);

  useEffect(() => {
    const t = setTimeout(load, 250);
    return () => clearTimeout(t);
  }, [load, refreshKey]);

  const filters = [['', 'All'], ['active', 'Active'], ['restricted', 'Restricted'], ['suspended', 'Suspended'], ['banned', 'Banned']];

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <div>
          <h2 className="text-lg font-extrabold text-slate-50">Customers</h2>
          <p className="text-xs text-slate-400">Search, review full history, restrict, ban, or sign in as a customer</p>
        </div>
        <div className="flex items-center gap-2">
          <span className="text-xs text-slate-400">{rows.length} shown</span>
          <button onClick={load} className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300" aria-label="Refresh">
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      <div className="relative">
        <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
        <input
          value={search}
          onChange={e => setSearch(e.target.value)}
          placeholder="Search by name, email, phone or customer ID"
          className="w-full rounded-xl bg-slate-900 border border-slate-700 focus:border-emerald-500 outline-none pl-10 pr-4 py-2.5 text-sm text-slate-50 placeholder:text-slate-500"
        />
      </div>

      <div className="flex gap-2 overflow-x-auto pb-1">
        {filters.map(([v, l]) => (
          <button key={v} onClick={() => setStatus(v)}
            className={`shrink-0 px-3.5 py-1.5 rounded-full text-xs font-semibold border ${status === v ? 'bg-emerald-500 text-white border-emerald-500' : 'bg-slate-900 text-slate-400 border-slate-700 hover:text-slate-50'}`}>
            {l}
          </button>
        ))}
      </div>

      <div className="space-y-2">
        {rows.map(c => (
          <button key={c.id} onClick={() => setOpenId(c.id)}
            className="w-full text-left p-4 rounded-2xl bg-slate-900 border border-slate-800 hover:border-emerald-500/40 transition-colors flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="space-y-1 min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-sm font-bold text-slate-50">{c.name}</span>
                {statusBadges(c)}
              </div>
              <div className="text-xs text-slate-400 truncate">{c.email}{c.phone && ` • ${c.phone}`}</div>
              <div className="text-[11px] text-slate-500">
                Last login: <span className="text-slate-300">{ago(c.lastLoginAt)}</span> • {c.ordersCount} orders • Joined {new Date(c.createdAt).toLocaleDateString()}
              </div>
            </div>
            <div className="text-left md:text-right shrink-0">
              <div className="text-[11px] text-slate-400">Wallet Balance</div>
              <div className="text-base font-bold font-mono text-emerald-700">{naira(c.balance)}</div>
            </div>
          </button>
        ))}
        {!loading && rows.length === 0 && (
          <div className="p-8 text-center text-sm text-slate-400 rounded-2xl border border-dashed border-slate-700">No customers match your search.</div>
        )}
      </div>

      {openId && (
        <CustomerDrawer
          userId={openId}
          onClose={() => { setOpenId(null); load(); }}
          onFeedback={onFeedback}
          onAdjust={onAdjust}
        />
      )}
    </div>
  );
};

// ------------------------------------------------------------------ detail drawer
const CustomerDrawer: React.FC<{
  userId: string;
  onClose: () => void;
  onFeedback: (f: { type: 'success' | 'error'; message: string }) => void;
  onAdjust: (u: User) => void;
}> = ({ userId, onClose, onFeedback, onAdjust }) => {
  const [d, setD] = useState<CustomerDetails | null>(null);
  const [tab, setTab] = useState<'overview' | 'orders' | 'wallet' | 'deposits'>('overview');
  const [orderQ, setOrderQ] = useState('');
  const [reasonFor, setReasonFor] = useState<'ban' | 'restrict' | null>(null);
  const [reason, setReason] = useState('');
  const [note, setNote] = useState('');
  const [tpHours, setTpHours] = useState('2');
  const [tpCustom, setTpCustom] = useState('');
  const [tpResult, setTpResult] = useState<{ password: string; expiresAt: number; email: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const r = await api.admin.getUserDetails(userId);
      setD(r);
      setNote(prev => (prev === '' ? r.user.adminNote || '' : prev));
    } catch (e: any) {
      onFeedback({ type: 'error', message: e.message || 'Could not load customer' });
    }
  }, [userId, onFeedback]);

  useEffect(() => { load(); }, [load]);

  const act = async (fn: () => Promise<any>, ok: string) => {
    setBusy(true);
    try { await fn(); onFeedback({ type: 'success', message: ok }); await load(); }
    catch (e: any) { onFeedback({ type: 'error', message: e.message || 'Action failed' }); }
    finally { setBusy(false); }
  };

  const u = d?.user;
  const orders = useMemo(() => {
    if (!d) return [];
    const q = orderQ.trim().toLowerCase();
    if (!q) return d.orders;
    return d.orders.filter(o =>
      o.id.toLowerCase().includes(q) || o.providerOrderId.toLowerCase().includes(q) ||
      o.phoneNumber.toLowerCase().includes(q) || o.serviceName.toLowerCase().includes(q) ||
      (o.otpCode || '').includes(q));
  }, [d, orderQ]);

  const submitReason = async () => {
    if (!u || !reasonFor) return;
    if (!reason.trim()) return onFeedback({ type: 'error', message: 'Please enter a reason.' });
    const kind = reasonFor;
    await act(() => kind === 'ban' ? api.admin.banUser(u.id, true, reason) : api.admin.restrictUser(u.id, true, reason),
      kind === 'ban' ? 'Customer banned.' : 'Customer restricted.');
    setReasonFor(null); setReason('');
  };

  const makeTemp = () => u && act(async () => {
    const r = await api.admin.setTempPassword(u.id, { password: tpCustom.trim() || undefined, hours: Number(tpHours) || 2 });
    if (r.password) setTpResult({ password: r.password, expiresAt: r.expiresAt || 0, email: r.email || u.email });
  }, 'Temporary password created.');

  const openAsCustomer = () => u && act(async () => {
    const r = await api.admin.impersonateUser(u.id);
    localStorage.setItem('marvelnums_token', r.token);
    window.location.href = '/dashboard';
  }, 'Opening customer panel...');

  const copy = (text: string) => {
    navigator.clipboard?.writeText(text).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); });
  };

  const stat = (label: string, value: React.ReactNode) => (
    <div className="p-3 rounded-xl bg-slate-950 border border-slate-800">
      <div className="text-[10px] uppercase tracking-wider text-slate-500">{label}</div>
      <div className="text-sm font-bold text-slate-50 font-mono mt-0.5">{value}</div>
    </div>
  );

  const btn = 'px-3 py-2 rounded-xl text-xs font-semibold border transition-colors disabled:opacity-50';

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-50/40 backdrop-blur-sm" onClick={onClose}>
      <div className="w-full max-w-2xl h-full bg-slate-950 border-l border-slate-800 overflow-y-auto" onClick={e => e.stopPropagation()}>
        <div className="sticky top-0 z-10 bg-slate-950/95 backdrop-blur border-b border-slate-800 px-5 py-4 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2 flex-wrap">
              <h3 className="text-lg font-extrabold text-slate-50 truncate">{u?.name || 'Loading...'}</h3>
              {u && statusBadges(u)}
            </div>
            {u && <div className="text-xs text-slate-400 truncate">{u.email}{u.phone && ` • ${u.phone}`}</div>}
            {u && <div className="text-[10px] text-slate-500 font-mono mt-0.5">ID: {u.id}</div>}
          </div>
          <button onClick={onClose} className="p-2 rounded-lg hover:bg-slate-800 text-slate-400" aria-label="Close"><X className="w-5 h-5" /></button>
        </div>

        {!d || !u ? (
          <div className="p-10 text-center text-sm text-slate-400">Loading customer...</div>
        ) : (
          <div className="p-5 space-y-5">
            {(u.isBanned || u.isRestricted) && (
              <div className="space-y-2">
                {u.isBanned && <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-xs text-rose-700"><b>Banned</b> {u.bannedAt ? `on ${dt(u.bannedAt)}` : ''}. Reason: {u.banReason || 'none given'}</div>}
                {u.isRestricted && <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-xs text-amber-700"><b>Restricted</b> {u.restrictedAt ? `on ${dt(u.restrictedAt)}` : ''}. Cannot buy numbers or deposit. Reason: {u.restrictReason || 'none given'}</div>}
              </div>
            )}

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {stat('Balance', naira(u.balance))}
              {stat('Orders', d.summary.totalOrders)}
              {stat('Spent', naira(d.summary.totalSpent))}
              {stat('Deposited', naira(d.summary.totalDeposited))}
            </div>

            {/* Actions */}
            <div className="space-y-2">
              <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Actions</div>
              <div className="flex flex-wrap gap-2">
                <button disabled={busy} onClick={openAsCustomer} className={`${btn} bg-emerald-500 text-white border-emerald-500 hover:bg-emerald-600 inline-flex items-center gap-1.5`}>
                  <ExternalLink className="w-3.5 h-3.5" /> Open customer panel
                </button>
                <button disabled={busy} onClick={() => onAdjust(u)} className={`${btn} bg-slate-900 text-slate-300 border-slate-700 hover:bg-slate-800 inline-flex items-center gap-1.5`}>
                  <Wallet className="w-3.5 h-3.5" /> Adjust balance
                </button>
                {u.isRestricted
                  ? <button disabled={busy} onClick={() => act(() => api.admin.restrictUser(u.id, false), 'Restriction removed.')} className={`${btn} bg-green-500/10 text-green-700 border-green-500/30`}>Remove restriction</button>
                  : <button disabled={busy} onClick={() => { setReasonFor('restrict'); setReason(''); }} className={`${btn} bg-amber-500/10 text-amber-700 border-amber-500/30 inline-flex items-center gap-1.5`}><ShieldAlert className="w-3.5 h-3.5" /> Restrict</button>}
                <button disabled={busy} onClick={() => act(() => api.admin.toggleSuspendUser(u.id), u.isSuspended ? 'Account unsuspended.' : 'Account suspended.')}
                  className={`${btn} ${u.isSuspended ? 'bg-green-500/10 text-green-700 border-green-500/30' : 'bg-slate-900 text-slate-300 border-slate-700 hover:bg-slate-800'}`}>
                  {u.isSuspended ? 'Unsuspend' : 'Suspend'}
                </button>
                {u.isBanned
                  ? <button disabled={busy} onClick={() => act(() => api.admin.banUser(u.id, false), 'Ban lifted.')} className={`${btn} bg-green-500/10 text-green-700 border-green-500/30`}>Unban</button>
                  : <button disabled={busy} onClick={() => { setReasonFor('ban'); setReason(''); }} className={`${btn} bg-rose-500/10 text-rose-600 border-rose-500/30 inline-flex items-center gap-1.5`}><Ban className="w-3.5 h-3.5" /> Ban</button>}
              </div>

              {reasonFor && (
                <div className="p-3 rounded-xl bg-slate-900 border border-slate-700 space-y-2">
                  <div className="text-xs font-semibold text-slate-50">{reasonFor === 'ban' ? 'Ban this customer' : 'Restrict this customer'}</div>
                  <p className="text-[11px] text-slate-400">
                    {reasonFor === 'ban' ? 'They will be signed out and cannot log in.' : 'They can still sign in and view their account, but cannot buy numbers or submit deposits.'}
                  </p>
                  <input value={reason} onChange={e => setReason(e.target.value)} placeholder="Reason (required)" autoFocus
                    className="w-full rounded-lg bg-slate-950 border border-slate-700 focus:border-emerald-500 outline-none px-3 py-2 text-sm text-slate-50" />
                  <div className="flex gap-2 justify-end">
                    <button onClick={() => setReasonFor(null)} className={`${btn} bg-slate-900 text-slate-400 border-slate-700`}>Cancel</button>
                    <button disabled={busy} onClick={submitReason} className={`${btn} bg-rose-500 text-white border-rose-500`}>Confirm</button>
                  </div>
                </div>
              )}
            </div>

            {/* Temporary password */}
            <div className="p-4 rounded-2xl bg-slate-900 border border-slate-800 space-y-3">
              <div className="flex items-center gap-2"><Key className="w-4 h-4 text-emerald-700" /><div className="text-sm font-bold text-slate-50">Temporary password</div></div>
              <p className="text-[11px] text-slate-400 leading-relaxed">
                Creates a password you can use to sign in as this customer with their email. Their real password is not changed, and your sessions are not counted as their logins.
              </p>
              {u.tempPasswordActive && !tpResult && (
                <div className="text-xs p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-700 flex items-center justify-between gap-2">
                  <span>Active until {dt(u.tempPasswordExpires)}</span>
                  <button disabled={busy} onClick={() => act(() => api.admin.setTempPassword(u.id, { clear: true }), 'Temporary password revoked.')} className="font-bold underline">Revoke</button>
                </div>
              )}
              {tpResult ? (
                <div className="p-3 rounded-xl bg-slate-950 border border-emerald-500/40 space-y-2">
                  <div className="text-[11px] text-slate-400">Shown once. Sign in at /login with:</div>
                  <div className="text-xs text-slate-300">Email: <span className="font-mono">{tpResult.email}</span></div>
                  <div className="flex items-center gap-2">
                    <code className="flex-1 font-mono text-base font-bold tracking-wider text-emerald-700 break-all">{tpResult.password}</code>
                    <button onClick={() => copy(tpResult.password)} className="p-2 rounded-lg bg-slate-800 text-slate-300" aria-label="Copy">{copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}</button>
                  </div>
                  <div className="text-[11px] text-slate-500">Expires {dt(tpResult.expiresAt)}</div>
                  <button onClick={() => setTpResult(null)} className="text-xs text-slate-400 underline">Done</button>
                </div>
              ) : (
                <div className="grid grid-cols-[1fr_90px_auto] gap-2 items-end">
                  <label className="text-[10px] uppercase tracking-wider text-slate-500 space-y-1 block">Custom (optional)
                    <input value={tpCustom} onChange={e => setTpCustom(e.target.value)} placeholder="Auto-generate" className="w-full normal-case rounded-lg bg-slate-950 border border-slate-700 outline-none px-3 py-2 text-sm text-slate-50" />
                  </label>
                  <label className="text-[10px] uppercase tracking-wider text-slate-500 space-y-1 block">Valid hours
                    <input value={tpHours} onChange={e => setTpHours(e.target.value.replace(/\D/g, ''))} className="w-full rounded-lg bg-slate-950 border border-slate-700 outline-none px-3 py-2 text-sm text-slate-50" />
                  </label>
                  <button disabled={busy} onClick={makeTemp} className={`${btn} bg-emerald-500 text-white border-emerald-500 hover:bg-emerald-600`}>Create</button>
                </div>
              )}
            </div>

            {/* Tabs */}
            <div className="flex gap-1 border-b border-slate-800 overflow-x-auto">
              {([['overview', 'Overview'], ['orders', `Orders (${d.orders.length})`], ['wallet', `Wallet (${d.transactions.length})`], ['deposits', `Deposits (${d.funding.length})`]] as const).map(([id, l]) => (
                <button key={id} onClick={() => setTab(id)} className={`px-3.5 py-2 text-xs font-semibold whitespace-nowrap border-b-2 -mb-px ${tab === id ? 'border-emerald-500 text-emerald-700' : 'border-transparent text-slate-400 hover:text-slate-50'}`}>{l}</button>
              ))}
            </div>

            {tab === 'overview' && (
              <div className="space-y-4">
                <div className="grid grid-cols-2 gap-2">
                  {stat('Registered', new Date(u.createdAt).toLocaleDateString())}
                  {stat('Last login', ago(u.lastLoginAt))}
                  {stat('Last active', ago(u.lastActiveAt))}
                  {stat('Total logins', u.loginCount || 0)}
                  {stat('Last login time', <span className="text-xs">{dt(u.lastLoginAt)}</span>)}
                  {stat('Last IP', <span className="text-xs">{u.lastLoginIp || 'Unknown'}</span>)}
                  {stat('Email verified', u.emailVerified ? 'Yes' : 'No')}
                  {stat('Sign-in method', u.hasPassword ? 'Password' : 'Google only')}
                  {stat('Completed', d.summary.completedOrders)}
                  {stat('Cancelled / expired', d.summary.cancelledOrders)}
                  {stat('Refunded', naira(d.summary.totalRefunded))}
                  {stat('Pending deposits', d.summary.pendingDeposits)}
                </div>
                <div className="space-y-2">
                  <div className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Private admin note</div>
                  <textarea value={note} onChange={e => setNote(e.target.value)} rows={3} placeholder="Only you can see this."
                    className="w-full rounded-xl bg-slate-900 border border-slate-700 focus:border-emerald-500 outline-none px-3 py-2 text-sm text-slate-50" />
                  <button disabled={busy} onClick={() => act(() => api.admin.saveUserNote(u.id, note), 'Note saved.')} className={`${btn} bg-slate-900 text-slate-300 border-slate-700 hover:bg-slate-800`}>Save note</button>
                </div>
              </div>
            )}

            {tab === 'orders' && (
              <div className="space-y-3">
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-500 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input value={orderQ} onChange={e => setOrderQ(e.target.value)} placeholder="Search this customer's orders by ID, number, service or code"
                    className="w-full rounded-xl bg-slate-900 border border-slate-700 focus:border-emerald-500 outline-none pl-9 pr-3 py-2 text-sm text-slate-50 placeholder:text-slate-500" />
                </div>
                {orders.map(o => (
                  <div key={o.id} className="p-3 rounded-xl bg-slate-900 border border-slate-800 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className="text-sm font-bold text-slate-50">{o.serviceName}</span>
                        <span className="text-xs text-slate-400">{o.countryName}</span>
                        <Badge tone={orderTone(o.status)}>{o.status}</Badge>
                        {o.refunded && <Badge tone="blue">Refunded</Badge>}
                      </div>
                      <span className="text-sm font-mono font-bold text-slate-50">{naira(o.customerPrice)}</span>
                    </div>
                    <div className="font-mono text-xs text-slate-300">{o.phoneNumber}{o.otpCode && <span className="ml-3 text-emerald-700 font-bold">Code {o.otpCode}</span>}</div>
                    <div className="text-[10px] text-slate-500 font-mono break-all">Order {o.id} • Provider #{o.providerOrderId} • {o.serverName}</div>
                    <div className="text-[10px] text-slate-500">{dt(o.createdAt)}</div>
                  </div>
                ))}
                {orders.length === 0 && <div className="p-6 text-center text-sm text-slate-400">No orders found.</div>}
              </div>
            )}

            {tab === 'wallet' && (
              <div className="space-y-2">
                {d.transactions.map(t => (
                  <div key={t.id} className="p-3 rounded-xl bg-slate-900 border border-slate-800 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-slate-50 truncate">{t.description}</div>
                      <div className="text-[10px] text-slate-500">{t.type.replace('_', ' ')} • {dt(t.createdAt)}</div>
                    </div>
                    <div className="text-right shrink-0">
                      <div className={`text-sm font-bold font-mono ${t.amount >= 0 ? 'text-emerald-700' : 'text-slate-50'}`}>{t.amount >= 0 ? '+' : '-'}{naira(t.amount)}</div>
                      <div className="text-[10px] text-slate-500 font-mono">Bal {naira(t.balanceAfter)}</div>
                    </div>
                  </div>
                ))}
                {d.transactions.length === 0 && <div className="p-6 text-center text-sm text-slate-400">No transactions yet.</div>}
              </div>
            )}

            {tab === 'deposits' && (
              <div className="space-y-2">
                {d.funding.map(f => (
                  <div key={f.id} className="p-3 rounded-xl bg-slate-900 border border-slate-800 flex items-center justify-between gap-3">
                    <div>
                      <div className="text-sm font-semibold text-slate-50">{f.paymentMethodName}</div>
                      <div className="text-[10px] text-slate-500">{dt(f.createdAt)}{f.rejectReason && ` • ${f.rejectReason}`}</div>
                    </div>
                    <div className="text-right">
                      <div className="text-sm font-bold font-mono text-slate-50">{naira(f.amount)}</div>
                      <Badge tone={f.status === 'APPROVED' ? 'green' : f.status === 'PENDING' ? 'amber' : 'red'}>{f.status}</Badge>
                    </div>
                  </div>
                ))}
                {d.funding.length === 0 && <div className="p-6 text-center text-sm text-slate-400">No deposits yet.</div>}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
