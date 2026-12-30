import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, BookOpen, KeyRound, Loader2, Plus, Trash2 } from 'lucide-react';
import { Link, navigate } from '../router';
import { useConfig } from '../config';
import { x } from '../api/addons';
import { inputCls, labelCls, primaryBtn, ghostBtn, card, Pill, CopyButton, Skel } from './ui/AddonBits';
import { confirmDialog, noticeDialog } from './ui/Dialogs';
import { OffNotice } from './PartnerViews';

interface KeyInfo { id: string; name: string; mode: 'live' | 'sandbox'; preview: string; createdAt: number; lastUsedAt: number | null }
const fail = (e: any) => noticeDialog({ title: 'Could not do that', message: e?.message || 'Something went wrong. Please try again.', tone: 'danger' });
const ago = (t: number | null) => { if (!t) return 'never used'; const m = Math.floor((Date.now() - t) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.floor(m / 60)} h ago` : `${Math.floor(m / 1440)} d ago`; };

const Code: React.FC<{ children: string; label?: string }> = ({ children, label }) => (
  <div className="rounded-xl bg-slate-950 border border-slate-800 overflow-hidden">
    <div className="flex items-center justify-between px-3 py-1.5 border-b border-slate-800 bg-slate-900"><span className="text-[10px] uppercase tracking-wider font-bold text-slate-500">{label || 'Example'}</span><CopyButton text={children} /></div>
    <pre className="p-3 text-[12px] leading-relaxed text-slate-100 overflow-x-auto whitespace-pre"><code>{children}</code></pre>
  </div>
);

const origin = () => (typeof window !== 'undefined' ? window.location.origin : '');

// ------------------------------------------------------------------ API keys (signed-in area)
export const PartnerApiView: React.FC = () => {
  const { partner } = useConfig();
  const [d, setD] = useState<{ keys: KeyInfo[]; max: number; apiEnabled: boolean } | null>(null);
  const [name, setName] = useState('');
  const [mode, setMode] = useState<'live' | 'sandbox'>('sandbox');
  const [fresh, setFresh] = useState<{ key: string; mode: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => x.get<{ keys: KeyInfo[]; max: number; apiEnabled: boolean }>('/api/partner/keys').then(setD).catch(fail), []);
  useEffect(() => { if (partner.api) load(); }, [load, partner.api]);

  const create = async () => {
    setBusy(true);
    try { const r = await x.post<{ key: string; info: KeyInfo }>('/api/partner/keys', { name, mode }); setFresh({ key: r.key, mode: r.info.mode }); setName(''); await load(); }
    catch (e) { await fail(e); } finally { setBusy(false); }
  };
  const revoke = async (k: KeyInfo) => {
    if (!(await confirmDialog({ title: 'Delete this key?', message: `Anything using "${k.name}" will stop working straight away.`, confirmText: 'Delete', tone: 'danger' }))) return;
    try { await x.del('/api/partner/keys/' + k.id); await load(); } catch (e) { await fail(e); }
  };

  if (!partner.api) return <OffNotice title="The API is switched off" text="API keys and requests are paused for now. Your keys are safe and will work again when it is back on." />;
  if (!d) return <div className="space-y-4"><Skel h="h-24" /><Skel h="h-48" /></div>;
  const live = fresh?.key || 'YOUR_KEY';
  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div><h1 className="text-xl font-extrabold text-slate-50">API keys</h1><p className="text-sm text-slate-400">Connect your own app, bot or website to our products.</p></div>
        <Link to="/partner/docs" className={ghostBtn}><BookOpen className="w-3.5 h-3.5" /> Read the docs</Link>
      </div>
      {!d.apiEnabled && <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-sm text-amber-700">The API is switched off right now. Your keys will work again when it is back on.</div>}

      {fresh && (
        <div className={card + ' space-y-3 !border-emerald-500/40'}>
          <div className="flex items-center gap-2 text-sm font-extrabold text-slate-50"><AlertTriangle className="w-4 h-4 text-amber-700" /> Copy your {fresh.mode} key now. We will not show it again.</div>
          <div className="flex flex-wrap items-center gap-2"><code className="flex-1 min-w-0 break-all px-3 py-2.5 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-100">{fresh.key}</code><CopyButton text={fresh.key} label="Copy key" /></div>
          <Code label="Try it">{`curl ${origin()}/api/v1/balance \\\n  -H "Authorization: Bearer ${live}"`}</Code>
          <button onClick={() => setFresh(null)} className={ghostBtn}>I have saved it</button>
        </div>
      )}

      <div className={card + ' space-y-3'}>
        <h2 className="text-sm font-extrabold text-slate-50">Create a key</h2>
        <div className="grid sm:grid-cols-[1fr_auto_auto] gap-3 items-end">
          <div><label className={labelCls}>Name</label><input value={name} maxLength={40} onChange={e => setName(e.target.value)} placeholder="e.g. Order bot for my shop" className={inputCls} /></div>
          <div><label className={labelCls}>Type</label>
            <div className="flex rounded-xl border border-slate-700 overflow-hidden">{(['sandbox', 'live'] as const).map(m => <button key={m} type="button" onClick={() => setMode(m)} className={`px-4 py-3 text-xs font-bold capitalize ${mode === m ? 'bg-emerald-500 text-white' : 'bg-slate-950 text-slate-300'}`}>{m}</button>)}</div></div>
          <button disabled={busy || d.keys.length >= d.max} onClick={create} className={primaryBtn + ' !w-auto'}>{busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}Create</button>
        </div>
        <p className="text-[11px] text-slate-500">{mode === 'sandbox' ? 'Sandbox keys use pretend products and never touch your wallet. Use them to build and test.' : 'Live keys buy real products and spend your real wallet balance. Keep them secret.'} You can have up to {d.max} keys.</p>
      </div>

      <div className="rounded-2xl border border-slate-800 bg-slate-900 divide-y divide-slate-800">
        {d.keys.length === 0 && <div className="p-8 text-center text-sm text-slate-500"><KeyRound className="w-6 h-6 mx-auto mb-2 text-slate-600" />No keys yet. Create a sandbox key to start testing.</div>}
        {d.keys.map(k => (
          <div key={k.id} className="p-4 flex items-center justify-between gap-3">
            <div className="min-w-0"><div className="flex items-center gap-2"><span className="text-sm font-bold text-slate-50 truncate">{k.name}</span><Pill tone={k.mode === 'live' ? 'good' : 'info'}>{k.mode}</Pill></div><div className="text-[11px] text-slate-500 mt-0.5"><code>{k.preview}</code> · {ago(k.lastUsedAt)}</div></div>
            <button onClick={() => revoke(k)} className={ghostBtn + ' !text-rose-700'} aria-label={`Delete ${k.name}`}><Trash2 className="w-3.5 h-3.5" /> Delete</button>
          </div>
        ))}
      </div>
      <p className="text-xs text-slate-500">Live keys spend the wallet balance of this account. <button onClick={() => navigate('/wallet')} className="text-emerald-700 font-semibold">Fund your wallet</button></p>
    </div>
  );
};

// ------------------------------------------------------------------ public docs
const Endpoint: React.FC<{ method: 'GET' | 'POST'; path: string; children: React.ReactNode }> = ({ method, path, children }) => (
  <section className="space-y-3 scroll-mt-24" id={path.replace(/[^a-z]+/gi, '-')}>
    <div className="flex items-center gap-2 flex-wrap"><span className={`text-[11px] font-extrabold px-2 py-1 rounded-md ${method === 'GET' ? 'bg-sky-500/15 text-sky-700' : 'bg-emerald-500/15 text-emerald-700'}`}>{method}</span><code className="text-sm font-bold text-slate-50">{path}</code></div>
    {children}
  </section>
);

export const PartnerDocsPage: React.FC = () => {
  const { brandName, partner } = useConfig();
  const base = `${origin()}/api/v1`;
  if (!partner.api) return <OffNotice title="The API docs are closed for now" text="Please check back later." />;
  return (
    <div className="max-w-3xl mx-auto px-5 py-12 space-y-10">
      <header className="space-y-2">
        <Pill tone="info">API docs · v1</Pill>
        <h1 className="font-display text-3xl sm:text-4xl font-extrabold text-slate-50 tracking-tight">{brandName} API</h1>
        <p className="text-slate-400">Sell numbers, boosting, accounts, tools and more from your own app, bot or website. Everything is JSON over HTTPS, and every purchase uses your wallet balance, just like the website.</p>
        <div className="flex flex-wrap gap-2 pt-2"><Link to="/partner/api" className={primaryBtn + ' !w-auto'}><KeyRound className="w-4 h-4" /> Get API keys</Link><Link to="/partner" className={ghostBtn + ' py-3'}>Partner program</Link></div>
      </header>

      <section className="space-y-3">
        <h2 className="text-lg font-extrabold text-slate-50">Getting started</h2>
        <ol className="text-sm text-slate-300 space-y-1.5 list-decimal pl-5">
          <li>Create a <b>sandbox</b> key on the API keys page and try the examples below.</li>
          <li>When it works, create a <b>live</b> key and fund your wallet.</li>
          <li>Send the key in every request. Keep live keys on your server, never in a public web page or app.</li>
        </ol>
        <Code label="Base URL">{base}</Code>
        <Code label="Authentication">{`Authorization: Bearer mnk_live_xxxxxxxxxxxxxxxx\n# or\nx-api-key: mnk_live_xxxxxxxxxxxxxxxx`}</Code>
        <p className="text-sm text-slate-400"><b className="text-slate-200">Sandbox keys</b> (start with <code>mnk_sandbox_</code>) use a pretend catalog with the source <code>sandbox</code>. Nothing is charged and nothing is saved. <b className="text-slate-200">Live keys</b> (start with <code>mnk_live_</code>) buy real products.</p>
      </section>

      <Endpoint method="GET" path="/balance">
        <p className="text-sm text-slate-400">Your wallet balance in naira.</p>
        <Code label="Request">{`curl ${base}/balance \\\n  -H "Authorization: Bearer YOUR_KEY"`}</Code>
        <Code label="Response">{`{ "ok": true, "mode": "live", "balance": 12500, "currency": "NGN" }`}</Code>
      </Endpoint>

      <Endpoint method="GET" path="/products">
        <p className="text-sm text-slate-400">What you can buy, grouped by source and category. Add <code>?source=ID</code> to see one source only. Prices are what you pay.</p>
        <Code label="Request">{`curl "${base}/products?source=mk1" \\\n  -H "Authorization: Bearer YOUR_KEY"`}</Code>
        <Code label="Response">{`{
  "ok": true,
  "mode": "live",
  "sources": [{
    "source": "mk1",
    "label": "Marketplace 1",
    "categories": [{
      "category": "Instagram",
      "products": [
        { "id": "123", "name": "Instagram aged account", "price": 1500, "stock": 40, "in_stock": true }
      ]
    }]
  }]
}`}</Code>
      </Endpoint>

      <Endpoint method="POST" path="/orders">
        <p className="text-sm text-slate-400">Buy a product. The price is taken from your wallet, and the items come back in the response. If the item cannot be delivered, you are not charged.</p>
        <div className="text-sm text-slate-300 space-y-1"><div><code>source</code> (text) the source id from <code>/products</code></div><div><code>product_id</code> (text) the product id</div><div><code>quantity</code> (number, optional) defaults to 1</div></div>
        <Code label="Request">{`curl -X POST ${base}/orders \\\n  -H "Authorization: Bearer YOUR_KEY" \\\n  -H "Content-Type: application/json" \\\n  -H "Idempotency-Key: order-2024-0001" \\\n  -d '{ "source": "mk1", "product_id": "123", "quantity": 1 }'`}</Code>
        <Code label="Response">{`{
  "ok": true,
  "mode": "live",
  "order": {
    "id": "mkt_1718000000000_ab12",
    "order_no": "MN-7K3Q9X",
    "source": "Marketplace 1",
    "product": "Instagram aged account",
    "quantity": 1,
    "charge": 1500,
    "status": "delivered",
    "items": ["username:password"],
    "refunded": false,
    "created_at": "2025-01-01T10:00:00.000Z"
  },
  "balance": 11000
}`}</Code>
        <p className="text-sm text-slate-400"><b className="text-slate-200">Idempotency-Key</b> (optional but recommended): if your connection drops and you send the same request again with the same key within 10 minutes, you get the original answer back instead of buying twice.</p>
        <p className="text-sm text-slate-400">An order with <code>"status": "review"</code> is being confirmed. Its <code>items</code> are empty until it is delivered. Check it with <code>GET /orders/ORDER_NO</code>. If it cannot be delivered, your money is returned.</p>
      </Endpoint>

      <Endpoint method="GET" path="/orders">
        <p className="text-sm text-slate-400">Your latest orders (newest first). Add <code>?limit=50</code> for more (up to 100).</p>
        <Code label="Request">{`curl ${base}/orders?limit=10 \\\n  -H "Authorization: Bearer YOUR_KEY"`}</Code>
      </Endpoint>

      <Endpoint method="GET" path="/orders/{order_no}">
        <p className="text-sm text-slate-400">One order, including its items once delivered.</p>
        <Code label="Request">{`curl ${base}/orders/MN-7K3Q9X \\\n  -H "Authorization: Bearer YOUR_KEY"`}</Code>
      </Endpoint>

      <section className="space-y-3">
        <h2 className="text-lg font-extrabold text-slate-50">All other services</h2>
        <p className="text-sm text-slate-400">Paths are added to the base URL. Every POST needs an <code>Idempotency-Key</code> header (use a new one for each new purchase). Replies look like <code>{'{ "ok": true, "mode": "live", "data": ... }'}</code>. Sandbox keys return sample data and never charge.</p>
        <Code label={"Buy number: Server I"}>{"GET /numbers/server1/countries\nGET /numbers/server1/services?country=ID\nGET /numbers/server1/price?country=ID&service=CODE\nPOST /numbers/server1/buy  { countryId, countryName, serviceCode, serviceName, expectedPrice }\nGET /numbers/server1/orders\nPOST /numbers/server1/orders/{id}/cancel"}</Code>
        <Code label={"Buy number: Server II"}>{"GET /numbers/server2/servers\nGET /numbers/server2/countries?server=ID\nGET /numbers/server2/services?server=ID&country=ID\nPOST /numbers/server2/buy  { server, country, service }\nGET /numbers/server2/orders\nGET /numbers/server2/orders/{id}/sms\nPOST /numbers/server2/orders/{id}/cancel"}</Code>
        <Code label={"Boosting (both servers)"}>{"GET /boosting/servers\nGET /boosting/{server}/services\nPOST /boosting/{server}/order  { serviceId, link, quantity }\nGET /boosting/orders\nPOST /boosting/orders/{id}/refill\nPOST /boosting/orders/{id}/cancel"}</Code>
        <Code label={"Tools and Working Pictures (logoUrl is the picture)"}>{"GET /tools\nGET /pictures\nPOST /tools/{id}/buy\nPOST /pictures/{id}/buy\nGET /my-items"}</Code>
        <Code label={"Temp email"}>{"GET /temp-email/options\nGET /temp-email/services?server=1&domain=DOMAIN&site=telegram.com\nPOST /temp-email/buy  { server, serviceId, domain, site }\nGET /temp-email/orders\nGET /temp-email/orders/{id}/code\nPOST /temp-email/orders/{id}/cancel"}</Code>
        <Code label={"Number rental"}>{"GET /rentals/countries\nGET /rentals/pricing?country=ID\nPOST /rentals/buy  { country, provider, hours }\nGET /rentals/orders\nGET /rentals/orders/{id}/sms\nPOST /rentals/orders/{id}/cancel"}</Code>
        <Code label={"Websites for sale (listing)"}>{"GET /websites"}</Code>
        <Code label={"Telegram Tick"}>{"GET /telegram-tick/packages\nPOST /telegram-tick/order  { username, packageId }\nGET /telegram-tick/orders"}</Code>
      </section>

      <section className="space-y-3">
        <h2 className="text-lg font-extrabold text-slate-50">Errors</h2>
        <p className="text-sm text-slate-400">Failed requests return an HTTP status and a body like this:</p>
        <Code label="Error">{`{ "ok": false, "error": { "code": "insufficient_balance", "message": "Insufficient wallet balance. ..." } }`}</Code>
        <div className="rounded-2xl border border-slate-800 bg-slate-900 divide-y divide-slate-800 text-sm">
          {[['400', 'invalid_request', 'A field is missing or wrong.'], ['400', 'insufficient_balance', 'Fund your wallet and try again.'], ['401', 'missing_key / invalid_key', 'No key, or the key was deleted.'], ['403', 'account_blocked', 'This account cannot use the API.'], ['404', 'not_found', 'The product, source or order does not exist.'], ['409', 'out_of_stock', 'Not enough left. Try a smaller quantity.'], ['429', 'rate_limited', 'Too many requests. Slow down.'], ['502', 'unavailable', 'Try again shortly. Check GET /orders before retrying a purchase.'], ['503', 'api_disabled', 'The API is switched off for now.']].map(([c, k, m]) => (
            <div key={k} className="px-4 py-3 grid grid-cols-[48px_1fr] gap-3"><span className="font-bold text-slate-50">{c}</span><span><code className="text-slate-100">{k}</code><span className="block text-xs text-slate-400">{m}</span></span></div>
          ))}
        </div>
      </section>

      <section className="space-y-2">
        <h2 className="text-lg font-extrabold text-slate-50">Limits</h2>
        <p className="text-sm text-slate-400">Around 100 requests a minute per IP address. Product lists change often, so cache them for a minute or two rather than asking before every order.</p>
      </section>
    </div>
  );
};
