import React, { useCallback, useEffect, useState } from 'react';
import { Copy, Check, RefreshCw, Eye, EyeOff } from 'lucide-react';
import { api } from '../api/client';
import { AdminGateway, AdminGatewayPayment } from '../types';

type Feedback = (f: { type: 'success' | 'error'; message: string }) => void;

const input = 'w-full rounded-xl bg-slate-950 border border-slate-700 focus:border-emerald-500 outline-none px-3 py-2.5 text-sm text-slate-50 font-mono';
const lbl = 'text-[10px] font-bold uppercase tracking-wider text-slate-500 block mb-1';

const HELP: Record<string, { keys: string; webhook: string }> = {
  paystack: {
    keys: 'Paystack Dashboard → Settings → API Keys & Webhooks. Use the Secret key (sk_live_...).',
    webhook: 'Paste the webhook URL below into Paystack Dashboard → Settings → API Keys & Webhooks → Live Webhook URL.'
  },
  flutterwave: {
    keys: 'Flutterwave Dashboard → Settings → API Keys. Use the Secret key (FLWSECK-...).',
    webhook: 'Flutterwave Dashboard → Settings → Webhooks: paste the URL below, and enter the same "Secret hash" you choose there into the Secret hash box here.'
  },
  kora: {
    keys: 'Kora Dashboard → Settings → API Configuration. Use the Secret key (sk_live_...).',
    webhook: 'Kora Dashboard → Settings → API Configuration → Webhook URL: paste the URL below.'
  },
  monnify: {
    keys: 'Monnify Dashboard → Developers → API Keys & Contracts: you need the API key, Secret key and Contract code.',
    webhook: 'Monnify Dashboard → Developers → Webhook URLs → Transaction Completion: paste the URL below.'
  }
};

const GatewayCard: React.FC<{ g: AdminGateway; onSaved: () => void; onFeedback: Feedback }> = ({ g, onSaved, onFeedback }) => {
  const [enabled, setEnabled] = useState(g.enabled);
  const [secretKey, setSecretKey] = useState('');
  const [publicKey, setPublicKey] = useState(g.publicKey);
  const [apiKey, setApiKey] = useState(g.apiKey);
  const [contractCode, setContractCode] = useState(g.contractCode);
  const [webhookSecret, setWebhookSecret] = useState('');
  const [sandbox, setSandbox] = useState(g.sandbox);
  const [minAmount, setMinAmount] = useState(String(g.minAmount));
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const isMonnify = g.id === 'monnify';
  const type = show ? 'text' : 'password';

  const save = async () => {
    setBusy(true);
    try {
      await api.admin.saveGateway(g.id, {
        enabled, secretKey, publicKey, apiKey, contractCode, webhookSecret, sandbox, minAmount: Number(minAmount) || undefined
      });
      onFeedback({ type: 'success', message: `${g.label} saved${enabled ? ' and switched on' : ''}.` });
      setSecretKey(''); setWebhookSecret('');
      onSaved();
    } catch (e: any) {
      onFeedback({ type: 'error', message: e.message || 'Could not save' });
    } finally { setBusy(false); }
  };

  return (
    <div className="p-5 rounded-2xl bg-slate-900 border border-slate-800 space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h3 className="text-base font-extrabold text-slate-50">{g.label}</h3>
            <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${g.enabled && g.configured ? 'bg-green-500/15 text-green-700 border-green-500/30' : g.configured ? 'bg-slate-800 text-slate-400 border-slate-700' : 'bg-amber-500/15 text-amber-700 border-amber-500/30'}`}>
              {g.enabled && g.configured ? 'Live' : g.configured ? 'Off' : 'Needs keys'}
            </span>
          </div>
          <p className="text-[11px] text-slate-400 mt-0.5">{HELP[g.id].keys}</p>
        </div>
        <button type="button" role="switch" aria-checked={enabled} aria-label={`Turn ${g.label} on or off`} onClick={() => setEnabled(v => !v)}
          className={`relative shrink-0 w-12 h-7 rounded-full transition-colors ${enabled ? 'bg-emerald-500' : 'bg-slate-700'}`}>
          <span className={`absolute top-0.5 w-6 h-6 rounded-full bg-white shadow transition-all ${enabled ? 'left-[22px]' : 'left-0.5'}`} />
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
        {isMonnify && (
          <div>
            <label className={lbl}>API key</label>
            <input value={apiKey} onChange={e => setApiKey(e.target.value)} placeholder="MK_PROD_..." className={input} />
          </div>
        )}
        <div>
          <label className={lbl}>Secret key {g.secretKeyMask && <span className="normal-case text-slate-500">(saved: {g.secretKeyMask})</span>}</label>
          <div className="relative">
            <input type={type} value={secretKey} onChange={e => setSecretKey(e.target.value)} placeholder={g.secretKeyMask ? 'Leave blank to keep' : 'Paste secret key'} autoComplete="off" className={`${input} pr-10`} />
            <button type="button" onClick={() => setShow(v => !v)} aria-label="Show or hide" className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-500">
              {show ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
        </div>
        {isMonnify && (
          <div>
            <label className={lbl}>Contract code</label>
            <input value={contractCode} onChange={e => setContractCode(e.target.value)} placeholder="e.g. 2957982769" className={input} />
          </div>
        )}
        {!isMonnify && (
          <div>
            <label className={lbl}>Public key {g.id === 'kora' ? '(optional backup)' : '(optional)'}</label>
            <input value={publicKey} onChange={e => setPublicKey(e.target.value)} placeholder="pk_live_..." className={input} />
          </div>
        )}
        {g.id === 'flutterwave' && (
          <div>
            <label className={lbl}>Secret hash {g.webhookSecretMask && <span className="normal-case text-slate-500">(saved: {g.webhookSecretMask})</span>}</label>
            <input type={type} value={webhookSecret} onChange={e => setWebhookSecret(e.target.value)} placeholder={g.webhookSecretMask ? 'Leave blank to keep' : 'Same hash as in the dashboard'} autoComplete="off" className={input} />
          </div>
        )}
        <div>
          <label className={lbl}>Minimum deposit (₦)</label>
          <input inputMode="numeric" value={minAmount} onChange={e => setMinAmount(e.target.value.replace(/\D/g, ''))} className={input} />
        </div>
      </div>

      {isMonnify && (
        <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
          <input type="checkbox" checked={sandbox} onChange={e => setSandbox(e.target.checked)} className="w-4 h-4 accent-emerald-600" />
          Test mode (sandbox). Turn this off when you go live.
        </label>
      )}

      <div className="p-3 rounded-xl bg-slate-950 border border-slate-800 space-y-1.5">
        <div className={lbl}>Webhook URL</div>
        <div className="flex items-center gap-2">
          <code className="flex-1 text-[11px] font-mono text-emerald-700 break-all">{g.webhookUrl}</code>
          <button type="button" aria-label="Copy webhook URL" className="p-2 rounded-lg bg-slate-800 text-slate-300"
            onClick={() => navigator.clipboard?.writeText(g.webhookUrl).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); })}>
            {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
          </button>
        </div>
        <p className="text-[11px] text-slate-500">{HELP[g.id].webhook}</p>
      </div>

      <button disabled={busy} onClick={save} className="px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-bold disabled:opacity-50">
        {busy ? 'Saving...' : 'Save'}
      </button>
    </div>
  );
};

export const AdminGateways: React.FC<{ onFeedback: Feedback }> = ({ onFeedback }) => {
  const [gateways, setGateways] = useState<AdminGateway[]>([]);
  const [payments, setPayments] = useState<AdminGatewayPayment[]>([]);
  const [checking, setChecking] = useState<string | null>(null);

  const load = useCallback(() => {
    api.admin.getGateways().then(r => setGateways(r.gateways)).catch(e => onFeedback({ type: 'error', message: e.message }));
    api.admin.getGatewayPayments().then(r => setPayments(r.payments)).catch(() => {});
  }, [onFeedback]);
  useEffect(() => { load(); }, [load]);

  const recheck = async (id: string) => {
    setChecking(id);
    try {
      const r = await api.admin.recheckGatewayPayment(id);
      onFeedback({ type: r.status === 'SUCCESS' ? 'success' : 'error', message: r.credited ? 'Payment confirmed and wallet credited.' : r.status === 'SUCCESS' ? 'Already credited.' : r.error || `Provider says: ${r.status.toLowerCase()}.` });
      load();
    } catch (e: any) { onFeedback({ type: 'error', message: e.message }); }
    finally { setChecking(null); }
  };

  const tone = (s: string) => s === 'SUCCESS' ? 'bg-green-500/15 text-green-700 border-green-500/30' : s === 'PENDING' ? 'bg-amber-500/15 text-amber-700 border-amber-500/30' : 'bg-rose-500/15 text-rose-600 border-rose-500/30';

  return (
    <div className="space-y-6">
      <div>
        <h2 className="text-lg font-extrabold text-slate-50">Online payments</h2>
        <p className="text-xs text-slate-400">Let customers fund their wallet instantly by card or bank transfer. A wallet is only credited after the provider confirms the payment to your server.</p>
      </div>
      {gateways.map(g => <GatewayCard key={g.id + g.enabled + g.configured} g={g} onSaved={load} onFeedback={onFeedback} />)}

      <div className="space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-slate-50">Recent online payments</h3>
          <button onClick={load} aria-label="Refresh" className="p-2 rounded-lg bg-slate-800 text-slate-300"><RefreshCw className="w-4 h-4" /></button>
        </div>
        {payments.map(p => (
          <div key={p.id} className="p-3.5 rounded-xl bg-slate-900 border border-slate-800 flex items-center justify-between gap-3">
            <div className="min-w-0 space-y-0.5">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-sm font-bold text-slate-50">₦{p.amount.toLocaleString()}</span>
                <span className="text-xs text-slate-400">{p.providerLabel}</span>
                <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${tone(p.status)}`}>{p.status}</span>
              </div>
              <div className="text-xs text-slate-400 truncate">{p.customerEmail || p.userId}</div>
              <div className="text-[10px] text-slate-600 font-mono break-all">{p.id} • {new Date(p.createdAt).toLocaleString()}{p.failureReason ? ` • ${p.failureReason}` : ''}</div>
            </div>
            {p.status === 'PENDING' && (
              <button disabled={checking === p.id} onClick={() => recheck(p.id)} className="shrink-0 px-3 py-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold disabled:opacity-50">
                {checking === p.id ? 'Checking...' : 'Check now'}
              </button>
            )}
          </div>
        ))}
        {payments.length === 0 && <div className="p-6 text-center text-sm text-slate-400 rounded-2xl border border-dashed border-slate-700">No online payments yet.</div>}
      </div>
    </div>
  );
};
