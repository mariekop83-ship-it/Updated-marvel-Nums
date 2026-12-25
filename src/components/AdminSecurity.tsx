import React, { useCallback, useEffect, useState } from 'react';
import { ShieldCheck, Copy, Check, Download, Search, RefreshCw } from 'lucide-react';
import { api } from '../api/client';
import { AuditEntry } from '../types';

type Feedback = (f: { type: 'success' | 'error'; message: string }) => void;

const card = 'p-5 rounded-2xl bg-slate-900 border border-slate-800 space-y-4';
const input = 'w-full rounded-xl bg-slate-950 border border-slate-700 focus:border-emerald-500 outline-none px-3 py-2.5 text-sm text-slate-50';
const primary = 'px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-bold disabled:opacity-50';
const ghost = 'px-4 py-2.5 rounded-xl bg-slate-900 border border-slate-700 text-slate-300 hover:bg-slate-800 text-xs font-bold disabled:opacity-50';

/** Two-step verification with an authenticator app. */
export const AdminTwoStep: React.FC<{ onFeedback: Feedback }> = ({ onFeedback }) => {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  const [setup, setSetup] = useState<{ secret: string; uri: string } | null>(null);
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  const load = useCallback(() => {
    api.admin.getSecurity().then(r => setEnabled(r.totpEnabled)).catch(() => setEnabled(false));
  }, []);
  useEffect(() => { load(); }, [load]);

  const run = async (fn: () => Promise<any>, ok: string) => {
    setBusy(true);
    try { await fn(); onFeedback({ type: 'success', message: ok }); setCode(''); setPassword(''); setSetup(null); load(); }
    catch (e: any) { onFeedback({ type: 'error', message: e.message || 'Something went wrong' }); }
    finally { setBusy(false); }
  };

  const spaced = (s: string) => s.replace(/(.{4})/g, '$1 ').trim();

  return (
    <div className={card}>
      <div className="flex items-center gap-2.5">
        <ShieldCheck className={`w-5 h-5 ${enabled ? 'text-green-600' : 'text-slate-400'}`} />
        <div>
          <div className="text-sm font-bold text-slate-50">Two-step verification</div>
          <div className="text-[11px] text-slate-400">{enabled ? 'On. A 6-digit code from your authenticator app is needed to sign in.' : 'Off. Anyone with your admin password can sign in.'}</div>
        </div>
      </div>

      {enabled === false && !setup && (
        <button disabled={busy} className={primary} onClick={() => run(async () => setSetup(await api.admin.start2fa()), 'Setup started.')}>Turn on two-step verification</button>
      )}

      {setup && (
        <div className="space-y-3">
          <ol className="text-xs text-slate-300 space-y-1.5 list-decimal pl-4">
            <li>Install an authenticator app (Google Authenticator, Authy or Microsoft Authenticator).</li>
            <li>Add an account, choose <b>Enter a setup key</b>, and type this key:</li>
          </ol>
          <div className="flex items-center gap-2 p-3 rounded-xl bg-slate-950 border border-emerald-500/40">
            <code className="flex-1 font-mono text-sm font-bold tracking-widest text-emerald-700 break-all">{spaced(setup.secret)}</code>
            <button type="button" aria-label="Copy key" className="p-2 rounded-lg bg-slate-800 text-slate-300"
              onClick={() => navigator.clipboard?.writeText(setup.secret).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); })}>
              {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
            </button>
          </div>
          <a href={setup.uri} className="text-[11px] text-emerald-700 underline">On this phone? Tap here to open it in your authenticator app</a>
          <div className="text-xs text-slate-300">3. Enter the 6-digit code the app shows to finish:</div>
          <div className="flex gap-2">
            <input inputMode="numeric" maxLength={6} value={code} onChange={e => setCode(e.target.value.replace(/\D/g, ''))} placeholder="123456" className={`${input} font-mono tracking-widest`} />
            <button disabled={busy || code.length !== 6} className={primary} onClick={() => run(() => api.admin.enable2fa(code), 'Two-step verification is on.')}>Confirm</button>
          </div>
          <button className="text-[11px] text-slate-400 underline" onClick={() => setSetup(null)}>Cancel</button>
        </div>
      )}

      {enabled && (
        <div className="space-y-2 pt-1 border-t border-slate-800">
          <div className="text-[11px] text-slate-400">To turn it off, enter your admin password and a current code.</div>
          <div className="grid grid-cols-1 sm:grid-cols-[1fr_130px_auto] gap-2">
            <input type="password" value={password} onChange={e => setPassword(e.target.value)} placeholder="Admin password" className={input} />
            <input inputMode="numeric" maxLength={6} value={code} onChange={e => setCode(e.target.value.replace(/\D/g, ''))} placeholder="Code" className={`${input} font-mono`} />
            <button disabled={busy || !password || code.length !== 6} className={ghost} onClick={() => run(() => api.admin.disable2fa(password, code), 'Two-step verification turned off.')}>Turn off</button>
          </div>
        </div>
      )}
      <p className="text-[11px] text-slate-500">Also protects you from guessing: after 5 wrong sign-in attempts, admin login locks for 15 minutes.</p>
    </div>
  );
};

/** One-click download of all data. */
export const AdminBackup: React.FC<{ onFeedback: Feedback }> = ({ onFeedback }) => {
  const [busy, setBusy] = useState(false);
  return (
    <div className={card}>
      <div>
        <div className="text-sm font-bold text-slate-50">Backup</div>
        <div className="text-[11px] text-slate-400 mt-0.5">Download a copy of all customers, orders, deposits, wallet history and activity log. Do this regularly and keep the file private, because it contains customer details.</div>
      </div>
      <button disabled={busy} className={`${primary} inline-flex items-center gap-2`}
        onClick={async () => {
          setBusy(true);
          try { await api.admin.downloadBackup(); onFeedback({ type: 'success', message: 'Backup downloaded.' }); }
          catch (e: any) { onFeedback({ type: 'error', message: e.message || 'Backup failed' }); }
          finally { setBusy(false); }
        }}>
        <Download className="w-4 h-4" /> {busy ? 'Preparing...' : 'Download backup'}
      </button>
    </div>
  );
};

const LABELS: Record<string, [string, 'red' | 'amber' | 'green' | 'blue' | 'gray']> = {
  ADMIN_LOGIN: ['Admin signed in', 'gray'], ADMIN_LOGIN_FAILED: ['Failed admin sign-in', 'amber'], ADMIN_LOGIN_LOCKED: ['Admin login locked', 'red'],
  ADMIN_PASSWORD_CHANGED: ['Admin password changed', 'amber'], ADMIN_2FA_ENABLED: ['Two-step turned on', 'green'], ADMIN_2FA_DISABLED: ['Two-step turned off', 'red'],
  USER_BANNED: ['Customer banned', 'red'], USER_UNBANNED: ['Ban lifted', 'green'], USER_RESTRICTED: ['Customer restricted', 'amber'], USER_UNRESTRICTED: ['Restriction removed', 'green'],
  USER_SUSPENDED: ['Customer suspended', 'red'], USER_UNSUSPENDED: ['Customer unsuspended', 'green'], USER_NOTE_UPDATED: ['Note updated', 'gray'],
  TEMP_PASSWORD_CREATED: ['Temporary password created', 'blue'], TEMP_PASSWORD_REVOKED: ['Temporary password revoked', 'gray'], IMPERSONATED_CUSTOMER: ['Opened customer panel', 'blue'],
  WALLET_ADJUSTED: ['Wallet adjusted', 'amber'], DEPOSIT_APPROVED: ['Deposit approved', 'green'], DEPOSIT_REJECTED: ['Deposit declined', 'red'],
  PAYMENT_METHOD_ADDED: ['Payment method added', 'gray'], PAYMENT_METHOD_UPDATED: ['Payment method edited', 'gray'], PAYMENT_METHOD_DELETED: ['Payment method deleted', 'amber'],
  SETTINGS_UPDATED: ['Settings changed', 'gray'], BACKUP_DOWNLOADED: ['Backup downloaded', 'gray']
};
const TONES = {
  red: 'bg-rose-500/15 text-rose-600 border-rose-500/30', amber: 'bg-amber-500/15 text-amber-700 border-amber-500/30',
  green: 'bg-green-500/15 text-green-700 border-green-500/30', blue: 'bg-emerald-500/15 text-emerald-700 border-emerald-500/30',
  gray: 'bg-slate-800 text-slate-400 border-slate-700'
};

/** Every sensitive admin action, newest first. */
export const AdminActivityLog: React.FC<{ onFeedback: Feedback }> = ({ onFeedback }) => {
  const [logs, setLogs] = useState<AuditEntry[]>([]);
  const [q, setQ] = useState('');
  const [loading, setLoading] = useState(false);

  const load = useCallback(() => {
    setLoading(true);
    api.admin.getAuditLog(q.trim())
      .then(r => setLogs(r.logs))
      .catch(e => onFeedback({ type: 'error', message: e.message || 'Could not load the activity log' }))
      .finally(() => setLoading(false));
  }, [q, onFeedback]);

  useEffect(() => {
    const t = setTimeout(load, 250);
    return () => clearTimeout(t);
  }, [load]);

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-extrabold text-slate-50">Activity log</h2>
          <p className="text-xs text-slate-400">A record of every sensitive admin action, kept for your protection</p>
        </div>
        <button onClick={load} aria-label="Refresh" className="p-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300"><RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} /></button>
      </div>
      <div className="relative">
        <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="Search by action, customer email, customer ID or detail" className={`${input} pl-10`} />
      </div>
      <div className="space-y-2">
        {logs.map(l => {
          const [label, tone] = LABELS[l.action] || [l.action.replace(/_/g, ' ').toLowerCase(), 'gray' as const];
          return (
            <div key={l.id} className="p-3.5 rounded-xl bg-slate-900 border border-slate-800 space-y-1">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className={`text-[11px] font-bold px-2.5 py-0.5 rounded-full border ${TONES[tone]}`}>{label}</span>
                <span className="text-[11px] text-slate-500">{new Date(l.timestamp).toLocaleString()}</span>
              </div>
              {l.targetLabel && <div className="text-sm font-semibold text-slate-50">{l.targetLabel}</div>}
              {l.details && <div className="text-xs text-slate-400 break-words">{l.details}</div>}
              <div className="text-[10px] text-slate-600 font-mono">{l.targetId ? `${l.targetId} • ` : ''}{l.ip || ''}</div>
            </div>
          );
        })}
        {!loading && logs.length === 0 && <div className="p-8 text-center text-sm text-slate-400 rounded-2xl border border-dashed border-slate-700">No activity found.</div>}
      </div>
    </div>
  );
};
