import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ArrowRight, BadgeCheck, Check, ChevronDown, Code2, ExternalLink, KeyRound, Loader2, MessageCircle, Palette, Share2, Sparkles, Store, Users, Wallet as WalletIcon, Zap } from 'lucide-react';
import { Link, navigate } from '../router';
import { useConfig } from '../config';
import { x } from '../api/addons';
import { money, inputCls, labelCls, primaryBtn, ghostBtn, card, Pill, CopyButton, Skel } from './ui/AddonBits';
import { noticeDialog, confirmDialog } from './ui/Dialogs';

// ------------------------------------------------------------------ shared types
export interface PartnerSettings { resellerEnabled: boolean; apiEnabled: boolean; commissionPct: number; holdHours: number; minPayout: number; payoutDays: string; baseDomain: string }
interface ResellerInfo {
  id: string; status: 'pending' | 'approved' | 'rejected' | 'suspended'; username: string; brandName: string; color: string; whatsapp: string; telegram: string; pitch: string;
  rejectReason: string; commissionPct: number; bankName: string; accountName: string; accountNumber: string; storeUrl: string | null; createdAt: number; approvedAt: number | null;
}
interface Totals { held: number; available: number; inPayout: number; paid: number; reversed: number; lifetime: number }
interface MeResponse {
  settings: PartnerSettings; reseller: ResellerInfo | null; totals?: Totals; customerCount?: number;
  customers?: { name: string; joinedAt: number; spent: number }[];
  earnings?: { id: string; customerName: string; description: string; saleAmount: number; amount: number; pct: number; status: 'held' | 'available' | 'in_payout' | 'paid' | 'reversed'; unlockAt: number; createdAt: number }[];
  payouts?: { id: string; amount: number; status: 'requested' | 'paid' | 'rejected'; bankName: string; accountNumber: string; note: string; createdAt: number }[];
}

const hasToken = () => { try { return !!localStorage.getItem('marvelnums_token'); } catch { return false; } };
const fail = (e: any) => noticeDialog({ title: 'Could not do that', message: e?.message || 'Something went wrong. Please try again.', tone: 'danger' });
const when = (t: number) => new Date(t).toLocaleDateString('en-NG', { day: 'numeric', month: 'short', year: 'numeric' });
const SWATCHES = [['#2563eb', 'Blue'], ['#16a34a', 'Green'], ['#7c3aed', 'Purple'], ['#db2777', 'Pink'], ['#ea580c', 'Orange'], ['#0891b2', 'Cyan'], ['#dc2626', 'Red'], ['#0f766e', 'Teal']];
const loadSettings = () => x.get<{ settings: PartnerSettings }>('/api/partner/public').then(r => r.settings);

/** Shown when the admin has switched a program off. */
export const OffNotice: React.FC<{ title: string; text: string }> = ({ title, text }) => (
  <div className="max-w-md mx-auto px-5 py-20 text-center space-y-3">
    <div className="w-14 h-14 rounded-2xl bg-slate-950 border border-slate-800 inline-flex items-center justify-center"><Zap className="w-7 h-7 text-slate-500" /></div>
    <h1 className="text-xl font-extrabold text-slate-50">{title}</h1>
    <p className="text-sm text-slate-400">{text}</p>
    <Link to="/" className={ghostBtn + ' mx-auto'}>Back to home</Link>
  </div>
);

// ------------------------------------------------------------------ phone preview
const DEMO_STORES = [
  { name: 'Lagos Deals Hub', color: '#2563eb', user: 'lagosdeals' },
  { name: 'Tola Digital', color: '#7c3aed', user: 'toladigital' },
  { name: 'Kemi Accounts', color: '#ea580c', user: 'kemiaccounts' },
  { name: 'Zara Online', color: '#0f766e', user: 'zaraonline' }
];

const PhoneStore: React.FC<{ username: string; brand: string; color: string; domain: string }> = ({ username, brand, color, domain }) => (
  <div className="mx-auto w-[250px] rounded-[2rem] border-[6px] border-slate-50 bg-slate-900 shadow-2xl overflow-hidden">
    <div className="h-5 flex justify-center bg-slate-900"><span className="w-14 h-1.5 rounded-full bg-slate-800 mt-1.5" /></div>
    <div className="mx-3 mb-2 px-3 py-1.5 rounded-full bg-slate-950 text-[10px] text-slate-500 truncate text-center">{(username || 'yourshop') + '.' + domain}</div>
    <div className="px-3 pb-4 space-y-3">
      <div className="flex items-center justify-between">
        <span className="inline-flex items-center gap-2 font-extrabold text-[13px] text-slate-50 min-w-0">
          <span className="w-7 h-7 rounded-lg text-white inline-flex items-center justify-center text-xs shrink-0 transition-colors duration-700" style={{ background: color }}>{(brand.trim()[0] || 'Y').toUpperCase()}</span>
          <span className="truncate">{brand.trim() || 'Your brand'}</span>
        </span>
      </div>
      <div className="rounded-2xl p-3 text-white transition-colors duration-700" style={{ background: color }}>
        <div className="text-[10px] opacity-80">Wallet balance</div>
        <div className="text-lg font-extrabold">₦12,500</div>
        <span className="inline-block mt-1 text-[10px] font-bold bg-white/20 rounded-full px-2.5 py-1">+ Add money</span>
      </div>
      {[['Instagram account', 1500], ['WhatsApp number', 900], ['Facebook page', 2200]].map(([n, p]) => (
        <div key={n as string} className="flex items-center justify-between p-2.5 rounded-xl bg-slate-950 border border-slate-800">
          <div><div className="text-[11px] font-bold text-slate-50">{n}</div><div className="text-[10px] text-slate-500">{money(p as number)}</div></div>
          <span className="text-[10px] font-bold text-white px-2.5 py-1 rounded-lg transition-colors duration-700" style={{ background: color }}>Buy</span>
        </div>
      ))}
    </div>
  </div>
);

// ------------------------------------------------------------------ apply wizard (3 short steps)
const DRAFT_KEY = 'partner_apply_draft';
const STEPS = ['Your address', 'Your look', 'Your contacts'];

const ApplyWizard: React.FC<{ settings: PartnerSettings; signedIn: boolean; initial?: Partial<ResellerInfo>; onDone: () => void }> = ({ settings, signedIn, initial, onDone }) => {
  const blank = { username: initial?.username || '', brandName: initial?.brandName || '', color: initial?.color || '#2563eb', whatsapp: initial?.whatsapp || '', telegram: initial?.telegram || '', pitch: initial?.pitch || '' };
  const [f, setF] = useState(() => {
    try { const d = sessionStorage.getItem(DRAFT_KEY); if (d && !initial) return { ...blank, ...JSON.parse(d) }; } catch { /* ignore */ }
    return blank;
  });
  const [step, setStep] = useState(0);
  const [err, setErr] = useState('');
  const [avail, setAvail] = useState<{ ok: boolean; reason?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const set = (p: Partial<typeof f>) => { setErr(''); setF((v: typeof f) => ({ ...v, ...p })); };
  const domain = settings.baseDomain || 'yourdomain.com';

  useEffect(() => {
    const u = f.username.trim().toLowerCase();
    if (u.length < 3) { setAvail(null); return; }
    const t = setTimeout(() => { x.get<{ ok: boolean; reason?: string }>('/api/partner/check-username?u=' + encodeURIComponent(u)).then(setAvail).catch(() => setAvail(null)); }, 350);
    return () => clearTimeout(t);
  }, [f.username]);

  const check = (s: number): string => {
    if (s === 0) { if (f.username.trim().length < 3) return 'Pick an address with at least 3 characters.'; if (avail && !avail.ok) return avail.reason || 'This address is not available.'; }
    if (s === 1 && f.brandName.trim().length < 2) return 'Give your store a name (at least 2 characters).';
    if (s === 2 && !/^\+?\d{8,15}$/.test(f.whatsapp.replace(/[\s\-()]/g, ''))) return 'Add a WhatsApp number with the country code so customers can reach you.';
    return '';
  };
  const next = () => { const e = check(step); if (e) { setErr(e); return; } setErr(''); setStep(step + 1); };
  const submit = async () => {
    const e = check(0) || check(1) || check(2);
    if (e) { setErr(e); setStep(check(0) ? 0 : check(1) ? 1 : 2); return; }
    if (!signedIn) { try { sessionStorage.setItem(DRAFT_KEY, JSON.stringify(f)); sessionStorage.setItem('after_login', '/partner'); } catch { /* ignore */ } navigate('/signup'); return; }
    setBusy(true);
    try { await x.post('/api/partner/apply', f); try { sessionStorage.removeItem(DRAFT_KEY); } catch { /* ignore */ } onDone(); } catch (er) { await fail(er); } finally { setBusy(false); }
  };

  return (
    <div className="grid lg:grid-cols-[1.25fr_1fr] gap-6 items-start">
      <div className={card + ' space-y-6'}>
        <ol className="flex items-center gap-2" aria-label="Application steps">
          {STEPS.map((t, i) => (
            <li key={t} className="flex items-center gap-2 flex-1 min-w-0">
              <span className={`w-7 h-7 shrink-0 rounded-full text-xs font-extrabold inline-flex items-center justify-center ${i < step ? 'bg-emerald-500 text-white' : i === step ? 'bg-emerald-500/15 text-emerald-700 ring-2 ring-emerald-500' : 'bg-slate-950 text-slate-500 border border-slate-800'}`}>{i < step ? <Check className="w-4 h-4" /> : i + 1}</span>
              <span className={`text-[11px] font-bold truncate ${i === step ? 'text-slate-50' : 'text-slate-500'}`}>{t}</span>
              {i < STEPS.length - 1 && <span className="flex-1 h-px bg-slate-800" />}
            </li>
          ))}
        </ol>

        {step === 0 && (
          <div className="space-y-3">
            <div><h3 className="text-base font-extrabold text-slate-50">Choose your store address</h3><p className="text-xs text-slate-400 mt-0.5">This is the link you will share. It goes live after we approve you.</p></div>
            <div>
              <label className={labelCls} htmlFor="pw-user">Address</label>
              <div className="flex items-stretch">
                <input id="pw-user" autoComplete="off" value={f.username} onChange={e => set({ username: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, '').slice(0, 20) })} placeholder="lagosdeals" className={inputCls + ' !rounded-r-none'} />
                <span className="px-3 inline-flex items-center rounded-r-xl bg-slate-950 border border-l-0 border-slate-700 text-sm text-slate-400 whitespace-nowrap">.{domain}</span>
              </div>
              <p className={`text-[11px] mt-1.5 ${avail ? (avail.ok ? 'text-emerald-700' : 'text-rose-700') : 'text-slate-500'}`}>{avail ? (avail.ok ? 'Nice, this address is free.' : avail.reason) : 'Letters, numbers and hyphens, 3 to 20 characters.'}</p>
            </div>
          </div>
        )}
        {step === 1 && (
          <div className="space-y-4">
            <div><h3 className="text-base font-extrabold text-slate-50">Make it yours</h3><p className="text-xs text-slate-400 mt-0.5">Your customers see this name and colour everywhere in the store.</p></div>
            <div><label className={labelCls} htmlFor="pw-brand">Store name</label><input id="pw-brand" value={f.brandName} maxLength={30} onChange={e => set({ brandName: e.target.value })} placeholder="Lagos Deals Hub" className={inputCls} /></div>
            <div>
              <label className={labelCls}>Main colour</label>
              <div className="flex flex-wrap items-center gap-2.5">
                {SWATCHES.map(([c, n]) => (
                  <button key={c} type="button" aria-label={n} title={n} onClick={() => set({ color: c })} className={`w-9 h-9 rounded-full inline-flex items-center justify-center transition-transform hover:scale-110 ${f.color === c ? 'ring-2 ring-offset-2 ring-offset-slate-900 ring-slate-400' : ''}`} style={{ background: c }}>
                    {f.color === c && <Check className="w-4 h-4 text-white" />}
                  </button>
                ))}
                <label className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-400 pl-1 cursor-pointer"><Palette className="w-4 h-4" /> Custom<input type="color" value={f.color} onChange={e => set({ color: e.target.value })} className="w-8 h-8 p-0 border-0 bg-transparent cursor-pointer" aria-label="Pick any colour" /></label>
              </div>
            </div>
          </div>
        )}
        {step === 2 && (
          <div className="space-y-3">
            <div><h3 className="text-base font-extrabold text-slate-50">How can people reach you?</h3><p className="text-xs text-slate-400 mt-0.5">Support messages from your customers go to your WhatsApp.</p></div>
            <div className="grid sm:grid-cols-2 gap-3">
              <div><label className={labelCls} htmlFor="pw-wa">WhatsApp number</label><input id="pw-wa" value={f.whatsapp} onChange={e => set({ whatsapp: e.target.value })} placeholder="+234 802 000 0000" inputMode="tel" className={inputCls} /></div>
              <div><label className={labelCls} htmlFor="pw-tg">Telegram <span className="text-slate-500 font-normal">(optional)</span></label><input id="pw-tg" value={f.telegram} onChange={e => set({ telegram: e.target.value })} placeholder="deals_hub" className={inputCls} /></div>
            </div>
            <div><label className={labelCls} htmlFor="pw-pitch">Tell us about your audience <span className="text-slate-500 font-normal">(optional)</span></label><textarea id="pw-pitch" value={f.pitch} maxLength={500} rows={3} onChange={e => set({ pitch: e.target.value })} placeholder="Where will your buyers come from? A group, a page, a channel, friends..." className={inputCls + ' resize-none'} /></div>
          </div>
        )}

        {err && <p role="alert" className="text-xs font-semibold text-rose-700 -mb-2">{err}</p>}
        <div className="flex items-center gap-3">
          {step > 0 && <button type="button" onClick={() => { setErr(''); setStep(step - 1); }} className={ghostBtn + ' py-3'}>Back</button>}
          {step < 2
            ? <button type="button" onClick={next} className={primaryBtn + ' !w-auto flex-1 sm:flex-none'}>Continue <ArrowRight className="w-4 h-4" /></button>
            : <button type="button" disabled={busy} onClick={submit} className={primaryBtn + ' !w-auto flex-1 sm:flex-none'}>{busy && <Loader2 className="w-4 h-4 animate-spin" />}{signedIn ? 'Send my application' : 'Create account and send'}</button>}
        </div>
        {step === 2 && !signedIn && <p className="text-[11px] text-slate-500 -mt-3">You need a free account first. Your answers are kept, so you can finish right after.</p>}
      </div>
      <div className="space-y-2 lg:sticky lg:top-24">
        <div className="text-[10px] uppercase tracking-wider font-bold text-slate-500 text-center">Your store, live preview</div>
        <PhoneStore username={f.username} brand={f.brandName} color={f.color} domain={domain} />
      </div>
    </div>
  );
};

// ------------------------------------------------------------------ public landing page
const apiSamples = (base: string) => ({
  curl: `curl -X POST ${base}/orders \\\n  -H "Authorization: Bearer YOUR_KEY" \\\n  -H "Content-Type: application/json" \\\n  -d '{ "source": "mk1", "product_id": "123", "quantity": 1 }'`,
  node: `const res = await fetch("${base}/orders", {\n  method: "POST",\n  headers: {\n    "Authorization": "Bearer YOUR_KEY",\n    "Content-Type": "application/json"\n  },\n  body: JSON.stringify({ source: "mk1", product_id: "123", quantity: 1 })\n});\nconsole.log(await res.json());`,
  python: `import requests\n\nr = requests.post(\n    "${base}/orders",\n    headers={"Authorization": "Bearer YOUR_KEY"},\n    json={"source": "mk1", "product_id": "123", "quantity": 1},\n)\nprint(r.json())`
});

export const PartnerPage: React.FC = () => {
  const { brandName, partner } = useConfig();
  const [settings, setSettings] = useState<PartnerSettings | null>(null);
  const [me, setMe] = useState<MeResponse | null>(null);
  const [mode, setMode] = useState<'reseller' | 'api'>('reseller');
  const [spend, setSpend] = useState(200000);
  const [open, setOpen] = useState<number | null>(0);
  const [demo, setDemo] = useState(0);
  const [lang, setLang] = useState<'curl' | 'node' | 'python'>('curl');
  const signedIn = hasToken() && !!me;

  // Which programs are on (decided by the admin)
  const resellerOn = partner.reseller, apiOn = partner.api;
  const active: 'reseller' | 'api' = resellerOn && apiOn ? mode : resellerOn ? 'reseller' : 'api';

  useEffect(() => { loadSettings().then(setSettings).catch(() => {}); }, []);
  useEffect(() => { if (hasToken() && resellerOn) x.get<MeResponse>('/api/partner/me').then(setMe).catch(() => setMe(null)); }, [resellerOn]);
  useEffect(() => { const t = setInterval(() => setDemo(d => (d + 1) % DEMO_STORES.length), 2800); return () => clearInterval(t); }, []);

  if (!resellerOn && !apiOn) return <OffNotice title="The partner program is closed for now" text="Please check back later. Nothing is wrong with your account." />;
  if (!settings) return <div className="max-w-6xl mx-auto px-5 py-16"><Skel h="h-96" /></div>;
  const s = settings;
  const reseller = me?.reseller;
  const domain = s.baseDomain || 'yourdomain.com';
  const base = `${typeof window !== 'undefined' ? window.location.origin : ''}/api/v1`;
  const demoStore = DEMO_STORES[demo];
  const samples = apiSamples(base);
  const faqs: [string, string, boolean][] = [
    ['Is there a fee to start?', `No. It costs ₦0. You only need a free ${brandName} account.`, resellerOn],
    ['How long until my store is live?', 'We read every application by hand. Once you are approved, your link appears on your dashboard and we send you an email.', resellerOn],
    ['Will my customers know it is not my own site?', 'They see your store name, your colour and your WhatsApp. Support messages go straight to you.', resellerOn],
    ['Do I get paid when I buy something myself?', 'No. You earn from what your customers buy, not from your own orders.', resellerOn],
    ['What happens if a customer gets a refund?', `That sale's commission is taken back. This is why new earnings stay locked for ${s.holdHours} hour${s.holdHours === 1 ? '' : 's'} before you can withdraw them.`, resellerOn],
    ['Can I change my name or colour later?', 'Yes, any time from your dashboard. Only your store address stays fixed.', resellerOn],
    ['Do I need to be a developer to join?', 'No. Reselling needs no coding. The API is only for people who want to connect their own app, bot or website.', resellerOn && apiOn],
    ['Can I use the API without a store?', 'Yes. They are two separate programs. Use one or both with the same account.', resellerOn && apiOn],
    ['What can I do with a sandbox key?', 'Try every request with pretend products. Nothing is charged and nothing is bought, so you can build safely.', apiOn],
    ['Where does the API money come from?', 'Live keys spend your wallet balance, exactly like buying on the website.', apiOn]
  ].filter(f => f[2]) as [string, string, boolean][];

  return (
    <div className="pb-20">
      {/* hero */}
      <header className="relative overflow-hidden bg-gradient-to-br from-emerald-500 via-emerald-600 to-emerald-800 text-white">
        <div aria-hidden="true" className="absolute -top-24 -right-24 w-96 h-96 rounded-full bg-white/10 blur-3xl" />
        <div aria-hidden="true" className="absolute -bottom-32 -left-16 w-80 h-80 rounded-full bg-black/10 blur-3xl" />
        <div className="relative max-w-6xl mx-auto px-5 pt-14 pb-24 grid lg:grid-cols-[1.1fr_0.9fr] gap-10 items-center">
          <div className="space-y-5">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider bg-white/15 rounded-full px-3 py-1.5"><Sparkles className="w-3.5 h-3.5" /> Partner program</span>
            <h1 className="font-display text-4xl sm:text-5xl font-extrabold tracking-tight leading-[1.05]">{active === 'reseller' ? <>Your store.<br />Your name.<br />Our stock.</> : <>Plug our shelves<br />into your own app.</>}</h1>
            <p className="text-white/85 text-lg max-w-lg">{active === 'reseller' ? `Launch a store under your own brand in minutes and keep ${s.commissionPct}% of everything your customers buy. We handle the products and delivery.` : 'Get API keys, test safely in the sandbox, then sell our products inside your own bot, website or app.'}</p>
            {resellerOn && apiOn && (
              <div role="tablist" aria-label="Choose a program" className="inline-flex p-1 rounded-2xl bg-black/20">
                {([['reseller', 'Open a store', Store], ['api', 'Use the API', Code2]] as const).map(([k, l, Ic]) => (
                  <button key={k} role="tab" aria-selected={mode === k} onClick={() => setMode(k)} className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm font-bold transition-colors ${mode === k ? 'bg-white text-slate-50' : 'text-white/80 hover:text-white'}`}><Ic className="w-4 h-4" />{l}</button>
                ))}
              </div>
            )}
            <div className="flex flex-wrap gap-3 pt-1">
              {active === 'reseller'
                ? <a href="#apply" className="inline-flex items-center gap-2 bg-white text-slate-50 font-extrabold text-sm px-6 py-3.5 rounded-2xl shadow-lg hover:scale-[1.02] transition-transform">Start my application <ArrowRight className="w-4 h-4" /></a>
                : <button onClick={() => { if (signedIn || hasToken()) navigate('/partner/api'); else { try { sessionStorage.setItem('after_login', '/partner/api'); } catch { /* ignore */ } navigate('/signup'); } }} className="inline-flex items-center gap-2 bg-white text-slate-50 font-extrabold text-sm px-6 py-3.5 rounded-2xl shadow-lg hover:scale-[1.02] transition-transform"><KeyRound className="w-4 h-4" /> Get my API keys</button>}
              {apiOn && <Link to="/partner/docs" className="inline-flex items-center gap-2 border border-white/40 text-white font-bold text-sm px-6 py-3.5 rounded-2xl hover:bg-white/10">Read the docs</Link>}
            </div>
          </div>
          <div className="hidden sm:block"><PhoneStore username={demoStore.user} brand={demoStore.name} color={demoStore.color} domain={domain} /></div>
        </div>
      </header>

      <div className="max-w-6xl mx-auto px-5 space-y-20">
        {/* quick facts */}
        <section className="-mt-10 relative grid grid-cols-2 lg:grid-cols-4 gap-3" aria-label="At a glance">
          {(active === 'reseller'
            ? [[`${s.commissionPct}%`, 'commission on every sale'], ['₦0', 'to join'], [s.payoutDays, 'bank payouts'], ['For good', 'your customers stay yours']]
            : [['2 modes', 'sandbox and live keys'], ['4 calls', 'balance, products, orders, status'], ['Same stock', 'as the website'], ['JSON', 'simple REST over HTTPS']]
          ).map(([a, b]) => <div key={b} className="rounded-2xl bg-slate-900 border border-slate-800 shadow-md p-4 text-center"><div className="text-xl font-extrabold text-emerald-700 leading-tight">{a}</div><div className="text-[11px] text-slate-500 mt-1">{b}</div></div>)}
        </section>

        {active === 'reseller' && (
          <>
            {/* journey */}
            <section className="grid lg:grid-cols-[0.8fr_1.2fr] gap-10 items-start">
              <div className="space-y-3 lg:sticky lg:top-24"><Pill tone="info">The journey</Pill><h2 className="text-3xl font-extrabold text-slate-50 leading-tight">From zero to your first payout</h2><p className="text-slate-400">No stock to buy, no website to build and no code to write. Four steps and you are in business.</p></div>
              <ol className="relative space-y-6 pl-12 before:absolute before:left-[19px] before:top-2 before:bottom-2 before:w-px before:bg-slate-800">
                {[
                  ['Apply in 3 quick steps', 'Pick your address, name and colour, then add your WhatsApp. It takes about two minutes.'],
                  ['We review you', 'Every application is checked by a person. Your store link is only created after approval.'],
                  ['Share your link', 'Post it in your groups, on your page or to friends. People who sign up there stay yours forever.'],
                  ['Earn and withdraw', `You earn ${s.commissionPct}% on each sale. Earnings unlock after ${s.holdHours} hours, and you can withdraw from ${money(s.minPayout)} on ${s.payoutDays}.`]
                ].map(([t, d], i) => (
                  <li key={t} className="relative">
                    <span className="absolute -left-12 top-0 w-10 h-10 rounded-full bg-emerald-500 text-white font-extrabold inline-flex items-center justify-center ring-4 ring-slate-950">{i + 1}</span>
                    <div className={card}><div className="font-extrabold text-slate-50">{t}</div><p className="text-sm text-slate-400 mt-1 leading-relaxed">{d}</p></div>
                  </li>
                ))}
              </ol>
            </section>

            {/* earnings calculator */}
            <section className="rounded-3xl bg-slate-50 text-white p-6 sm:p-10 grid md:grid-cols-2 gap-8 items-center">
              <div className="space-y-4">
                <h2 className="text-2xl font-extrabold">What could you earn?</h2>
                <p className="text-sm text-white/70">Drag the slider to the amount your customers might spend in a month.</p>
                <div className="flex flex-wrap gap-2">{[50000, 200000, 500000, 1000000].map(v => <button key={v} onClick={() => setSpend(v)} className={`px-3 py-1.5 rounded-full text-xs font-bold border ${spend === v ? 'bg-white text-slate-50 border-white' : 'border-white/30 text-white/80'}`}>{money(v)}</button>)}</div>
                <input type="range" min={10000} max={2000000} step={10000} value={spend} onChange={e => setSpend(Number(e.target.value))} className="w-full accent-white" aria-label="Customer spend per month" />
                <div className="text-sm text-white/70">Customers spend <b className="text-white">{money(spend)}</b> a month</div>
              </div>
              <div className="rounded-2xl bg-white text-slate-50 p-6 space-y-3 shadow-xl">
                <div className="text-[11px] uppercase tracking-wider font-bold text-slate-500">You keep ({s.commissionPct}%)</div>
                <div className="text-4xl font-extrabold text-emerald-700">{money(Math.round(spend * s.commissionPct) / 100)}<span className="text-sm font-semibold text-slate-500"> / month</span></div>
                <div className="h-px bg-slate-800" />
                <div className="flex justify-between text-sm"><span className="text-slate-400">In a year</span><b>{money(Math.round(spend * s.commissionPct * 12) / 100)}</b></div>
                <div className="flex justify-between text-sm"><span className="text-slate-400">About</span><b>{Math.round(spend / 1500).toLocaleString()} sales of ₦1,500</b></div>
                <p className="text-[11px] text-slate-500">An example only. Real earnings depend on your sales.</p>
              </div>
            </section>

            {/* apply */}
            <section id="apply" className="space-y-6 scroll-mt-24">
              <div className="text-center max-w-xl mx-auto"><h2 className="text-3xl font-extrabold text-slate-50">Ready? Let us set up your store</h2><p className="text-sm text-slate-400 mt-2">Three short steps. Free to join.</p></div>
              {reseller && reseller.status !== 'rejected' ? (
                <div className={card + ' max-w-xl mx-auto text-center space-y-3'}>
                  <BadgeCheck className="w-10 h-10 text-emerald-700 mx-auto" />
                  <div className="font-extrabold text-slate-50">{reseller.status === 'pending' ? 'We are reviewing your application' : 'You already have a store'}</div>
                  <Link to="/partner/dashboard" className={primaryBtn}>Open my dashboard</Link>
                </div>
              ) : (
                <ApplyWizard settings={s} signedIn={signedIn} initial={reseller || undefined} onDone={() => navigate('/partner/dashboard')} />
              )}
            </section>
          </>
        )}

        {active === 'api' && (
          <>
            <section className="grid lg:grid-cols-[0.9fr_1.1fr] gap-10 items-center">
              <div className="space-y-4">
                <Pill tone="info">For developers</Pill>
                <h2 className="text-3xl font-extrabold text-slate-50 leading-tight">Place an order with one request</h2>
                <ul className="space-y-3 text-sm text-slate-300">
                  {[['Test first', 'Sandbox keys use pretend products. Nothing is charged.'], ['Go live when ready', 'Live keys spend your wallet and deliver real items.'], ['Safe retries', 'Send an Idempotency-Key and a repeated request will never buy twice.'], ['Same stock as the site', 'Prices, stock and refunds behave exactly as they do on the website.']].map(([t, d]) => (
                    <li key={t} className="flex gap-3"><span className="w-6 h-6 rounded-full bg-emerald-500/15 text-emerald-700 inline-flex items-center justify-center shrink-0 mt-0.5"><Check className="w-3.5 h-3.5" /></span><span><b className="text-slate-50">{t}.</b> {d}</span></li>
                  ))}
                </ul>
              </div>
              <div className="rounded-2xl bg-slate-950 border border-slate-800 overflow-hidden shadow-lg">
                <div className="flex items-center justify-between px-3 pt-2 border-b border-slate-800 bg-slate-900">
                  <div role="tablist" className="flex gap-1">{(['curl', 'node', 'python'] as const).map(l => <button key={l} role="tab" aria-selected={lang === l} onClick={() => setLang(l)} className={`px-3 py-2 text-xs font-bold rounded-t-lg ${lang === l ? 'bg-slate-950 text-emerald-700' : 'text-slate-500'}`}>{l === 'node' ? 'Node.js' : l === 'curl' ? 'cURL' : 'Python'}</button>)}</div>
                  <CopyButton text={samples[lang]} />
                </div>
                <pre className="p-4 text-[12px] leading-relaxed text-slate-100 overflow-x-auto"><code>{samples[lang]}</code></pre>
              </div>
            </section>
            <section className="grid sm:grid-cols-3 gap-4">
              {[['Check your balance', 'GET /balance', 'See how much is in your wallet before you sell.', WalletIcon], ['Browse products', 'GET /products', 'Every source, category and price, with live stock.', Store], ['Place and track orders', 'POST /orders', 'Buy items and read them back any time.', Zap]].map(([t, c, d, Ic]: any) => (
                <div key={t} className={card + ' space-y-2'}><div className="w-10 h-10 rounded-xl bg-emerald-500/10 inline-flex items-center justify-center"><Ic className="w-5 h-5 text-emerald-700" /></div><div className="font-extrabold text-slate-50">{t}</div><code className="text-[11px] text-emerald-700 font-bold">{c}</code><p className="text-xs text-slate-400">{d}</p></div>
              ))}
            </section>
            <section className="text-center space-y-4">
              <h2 className="text-2xl font-extrabold text-slate-50">Start with a free sandbox key</h2>
              <div className="flex flex-wrap justify-center gap-3">
                <button onClick={() => { if (hasToken()) navigate('/partner/api'); else { try { sessionStorage.setItem('after_login', '/partner/api'); } catch { /* ignore */ } navigate('/signup'); } }} className={primaryBtn + ' !w-auto'}><KeyRound className="w-4 h-4" /> Get my API keys</button>
                <Link to="/partner/docs" className={ghostBtn + ' py-3'}>Open the docs</Link>
              </div>
            </section>
          </>
        )}

        {/* questions */}
        <section className="grid lg:grid-cols-[0.7fr_1.3fr] gap-8">
          <div><h2 className="text-3xl font-extrabold text-slate-50">Good to know</h2><p className="text-slate-400 text-sm mt-2">Still unsure? Open any question.</p></div>
          <div className="space-y-2.5">
            {faqs.map(([q, a], i) => (
              <div key={q} className="rounded-2xl border border-slate-800 bg-slate-900">
                <button onClick={() => setOpen(open === i ? null : i)} className="w-full flex items-center justify-between gap-3 text-left px-5 py-4 text-sm font-bold text-slate-50" aria-expanded={open === i}>{q}<ChevronDown className={`w-4 h-4 text-slate-500 shrink-0 transition-transform ${open === i ? 'rotate-180' : ''}`} /></button>
                {open === i && <p className="px-5 pb-4 text-sm text-slate-400 leading-relaxed">{a}</p>}
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
};

// ------------------------------------------------------------------ reseller dashboard (signed-in area)
const Stat: React.FC<{ label: string; value: string; hint?: string; tone?: string; icon: React.ReactNode }> = ({ label, value, hint, tone = 'text-slate-50', icon }) => (
  <div className={card + ' space-y-1'}><div className="flex items-center justify-between text-slate-500"><span className="text-[10px] uppercase tracking-wider font-bold">{label}</span>{icon}</div><div className={`text-2xl font-extrabold ${tone}`}>{value}</div>{hint && <div className="text-[11px] text-slate-500">{hint}</div>}</div>
);
const EARN_TONE: Record<string, 'good' | 'wait' | 'info' | 'bad' | 'mute'> = { available: 'good', held: 'wait', in_payout: 'info', paid: 'mute', reversed: 'bad' };
const EARN_LABEL: Record<string, string> = { available: 'Ready', held: 'Locked', in_payout: 'In payout', paid: 'Paid', reversed: 'Refunded' };

export const PartnerDashboardView: React.FC = () => {
  const { partner } = useConfig();
  const [d, setD] = useState<MeResponse | null>(null);
  const [tab, setTab] = useState<'earnings' | 'customers' | 'payouts'>('earnings');
  const [bank, setBank] = useState({ bankName: '', accountName: '', accountNumber: '' });
  const [edit, setEdit] = useState({ brandName: '', color: '#2563eb', whatsapp: '', telegram: '' });
  const [busy, setBusy] = useState('');
  const seeded = useRef(false);

  const load = useCallback(() => x.get<MeResponse>('/api/partner/me').then(r => {
    setD(r);
    if (r.reseller && !seeded.current) {
      seeded.current = true;
      setBank({ bankName: r.reseller.bankName, accountName: r.reseller.accountName, accountNumber: r.reseller.accountNumber });
      setEdit({ brandName: r.reseller.brandName, color: r.reseller.color, whatsapp: r.reseller.whatsapp, telegram: r.reseller.telegram });
    }
  }).catch(fail), []);
  useEffect(() => { if (partner.reseller) load(); }, [load, partner.reseller]);

  if (!partner.reseller) return <OffNotice title="The partner program is closed" text="Stores and earnings are paused for now. Your earnings are safe and will be here when it opens again." />;
  if (!d) return <div className="space-y-4"><Skel h="h-24" /><Skel h="h-64" /></div>;
  const r = d.reseller;

  if (!r || r.status === 'rejected') {
    return (
      <div className="space-y-5">
        <div><h1 className="text-xl font-extrabold text-slate-50">Open your own store</h1><p className="text-sm text-slate-400">Earn {d.settings.commissionPct}% on what your customers buy.</p></div>
        {r?.status === 'rejected' && <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-sm text-rose-700">Your last application was not approved{r.rejectReason ? `: ${r.rejectReason}` : '.'} You can change your details and apply again.</div>}
        <ApplyWizard settings={d.settings} signedIn initial={r || undefined} onDone={() => { seeded.current = false; load(); }} />
      </div>
    );
  }

  const t = d.totals!;
  const s = d.settings;
  const doPayout = async () => {
    setBusy('payout');
    try { await x.post('/api/partner/payout', bank); await noticeDialog({ title: 'Payout requested', message: `We pay on ${s.payoutDays}. You will get a message when it is sent.` }); await load(); }
    catch (e) { await fail(e); } finally { setBusy(''); }
  };
  const saveStore = async () => {
    setBusy('store');
    try { await x.put('/api/partner/store', edit); await noticeDialog({ title: 'Saved', message: 'Your store will show the new details within a minute.' }); await load(); }
    catch (e) { await fail(e); } finally { setBusy(''); }
  };
  const share = () => r.storeUrl && window.open(`https://wa.me/?text=${encodeURIComponent(`Buy here: ${r.storeUrl}`)}`, '_blank', 'noopener');

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div><h1 className="text-xl font-extrabold text-slate-50">{r.brandName}</h1><p className="text-sm text-slate-400">Partner dashboard · {r.commissionPct}% commission</p></div>
        <Pill tone={r.status === 'approved' ? 'good' : r.status === 'pending' ? 'wait' : 'bad'}>{r.status === 'approved' ? 'Approved' : r.status === 'pending' ? 'Waiting for approval' : 'Paused'}</Pill>
      </div>

      {r.status === 'pending' && <div className={card + ' space-y-1'}><div className="font-extrabold text-slate-50">We are reviewing your application</div><p className="text-sm text-slate-400">Your store link is created after approval. You will see it here and get an email. Your chosen address: <b className="text-slate-200">{r.username}.{s.baseDomain || 'yourdomain.com'}</b></p></div>}
      {r.status === 'suspended' && <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/30 text-sm text-rose-700">Your store is paused{r.rejectReason ? `: ${r.rejectReason}` : '.'} Contact support to find out why.</div>}

      {r.status === 'approved' && r.storeUrl && (
        <div className={card + ' flex flex-wrap items-center justify-between gap-3'}>
          <div className="min-w-0"><div className={labelCls}>Your store link</div><a href={r.storeUrl} target="_blank" rel="noopener noreferrer" className="text-base font-extrabold text-emerald-700 break-all">{r.storeUrl}</a></div>
          <div className="flex flex-wrap gap-2"><CopyButton text={r.storeUrl} label="Copy link" /><button onClick={share} className={ghostBtn}><Share2 className="w-3.5 h-3.5" /> WhatsApp</button><a href={r.storeUrl} target="_blank" rel="noopener noreferrer" className={ghostBtn}><ExternalLink className="w-3.5 h-3.5" /> Open</a></div>
        </div>
      )}

      {r.status === 'approved' && (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Stat label="Ready to withdraw" value={money(t.available)} tone="text-emerald-700" icon={<WalletIcon className="w-4 h-4" />} hint="Unlocked earnings" />
            <Stat label="Locked" value={money(t.held)} icon={<BadgeCheck className="w-4 h-4" />} hint={`Unlocks after ${s.holdHours}h`} />
            <Stat label="Paid out" value={money(t.paid)} icon={<Check className="w-4 h-4" />} hint={t.inPayout ? `${money(t.inPayout)} on the way` : undefined} />
            <Stat label="Customers" value={String(d.customerCount || 0)} icon={<Users className="w-4 h-4" />} hint="Yours for good" />
          </div>

          <div className="grid lg:grid-cols-2 gap-5">
            <div className={card + ' space-y-3'}>
              <h2 className="text-sm font-extrabold text-slate-50">Withdraw your earnings</h2>
              <p className="text-[11px] text-slate-400">From {money(s.minPayout)}. We pay on {s.payoutDays}. You withdraw everything that is ready ({money(t.available)}).</p>
              <div><label className={labelCls}>Bank</label><input className={inputCls} value={bank.bankName} onChange={e => setBank({ ...bank, bankName: e.target.value })} placeholder="e.g. Zenith Bank" /></div>
              <div className="grid sm:grid-cols-2 gap-3">
                <div><label className={labelCls}>Name on the account</label><input className={inputCls} value={bank.accountName} onChange={e => setBank({ ...bank, accountName: e.target.value })} placeholder="Full name as the bank has it" /></div>
                <div><label className={labelCls}>Account number</label><input className={inputCls} inputMode="numeric" maxLength={10} value={bank.accountNumber} onChange={e => setBank({ ...bank, accountNumber: e.target.value.replace(/\D/g, '') })} placeholder="10 digits" /></div>
              </div>
              <button disabled={busy === 'payout' || t.available < s.minPayout} onClick={async () => { if (await confirmDialog({ title: 'Request payout', message: `Request ${money(t.available)} to ${bank.bankName} ${bank.accountNumber}?`, confirmText: 'Request' })) doPayout(); }} className={primaryBtn}>
                {busy === 'payout' && <Loader2 className="w-4 h-4 animate-spin" />}{t.available < s.minPayout ? `Opens at ${money(s.minPayout)}` : `Withdraw ${money(t.available)}`}
              </button>
            </div>

            <div className={card + ' space-y-3'}>
              <h2 className="text-sm font-extrabold text-slate-50">Your store look</h2>
              <div><label className={labelCls}>Store name</label><input className={inputCls} value={edit.brandName} maxLength={30} onChange={e => setEdit({ ...edit, brandName: e.target.value })} placeholder="What customers see at the top" /></div>
              <div><label className={labelCls}>Colour</label>
                <div className="flex flex-wrap items-center gap-2">{SWATCHES.map(([c, n]) => <button key={c} type="button" aria-label={n} onClick={() => setEdit({ ...edit, color: c })} className={`w-7 h-7 rounded-full inline-flex items-center justify-center ${edit.color === c ? 'ring-2 ring-slate-400 ring-offset-2 ring-offset-slate-900' : ''}`} style={{ background: c }}>{edit.color === c && <Check className="w-3.5 h-3.5 text-white" />}</button>)}
                  <input type="color" value={edit.color} onChange={e => setEdit({ ...edit, color: e.target.value })} className="w-8 h-8 p-0 border-0 bg-transparent cursor-pointer" aria-label="Pick any colour" /></div></div>
              <div className="grid sm:grid-cols-2 gap-3">
                <div><label className={labelCls}>WhatsApp</label><input className={inputCls} value={edit.whatsapp} onChange={e => setEdit({ ...edit, whatsapp: e.target.value })} placeholder="+234 802 000 0000" /></div>
                <div><label className={labelCls}>Telegram</label><input className={inputCls} value={edit.telegram} onChange={e => setEdit({ ...edit, telegram: e.target.value })} placeholder="deals_hub" /></div>
              </div>
              <button disabled={busy === 'store'} onClick={saveStore} className={primaryBtn}>{busy === 'store' && <Loader2 className="w-4 h-4 animate-spin" />}Save changes</button>
            </div>
          </div>

          <div className="space-y-3">
            <div className="flex gap-2">{(['earnings', 'customers', 'payouts'] as const).map(k => <button key={k} onClick={() => setTab(k)} className={`px-4 py-2 rounded-xl text-xs font-bold capitalize border ${tab === k ? 'border-emerald-500 bg-emerald-500/10 text-slate-50' : 'border-slate-800 bg-slate-900 text-slate-400'}`}>{k}</button>)}</div>
            <div className="rounded-2xl border border-slate-800 bg-slate-900 divide-y divide-slate-800">
              {tab === 'earnings' && ((d.earnings || []).length === 0 ? <Empty text="No sales yet. Share your store link to get your first one." /> : d.earnings!.map(e => (
                <div key={e.id} className="p-4 flex items-center justify-between gap-3">
                  <div className="min-w-0"><div className="text-sm font-bold text-slate-50 truncate">{e.description || 'Sale'}</div><div className="text-[11px] text-slate-500">{e.customerName} · {when(e.createdAt)} · sale {money(Math.abs(e.saleAmount))}</div></div>
                  <div className="text-right shrink-0"><div className={`text-sm font-extrabold ${e.amount < 0 ? 'text-rose-700' : 'text-slate-50'}`}>{e.amount < 0 ? '-' : '+'}{money(Math.abs(e.amount))}</div><Pill tone={EARN_TONE[e.status]}>{EARN_LABEL[e.status]}</Pill></div>
                </div>
              )))}
              {tab === 'customers' && ((d.customers || []).length === 0 ? <Empty text="No customers yet." /> : d.customers!.map((c, i) => (
                <div key={i} className="p-4 flex items-center justify-between"><div><div className="text-sm font-bold text-slate-50">{c.name}</div><div className="text-[11px] text-slate-500">Joined {when(c.joinedAt)}</div></div><div className="text-sm font-extrabold text-slate-50">{money(c.spent)}</div></div>
              )))}
              {tab === 'payouts' && ((d.payouts || []).length === 0 ? <Empty text="No withdrawals yet." /> : d.payouts!.map(p => (
                <div key={p.id} className="p-4 flex items-center justify-between gap-3"><div><div className="text-sm font-bold text-slate-50">{money(p.amount)}</div><div className="text-[11px] text-slate-500">{p.bankName} {p.accountNumber} · {when(p.createdAt)}{p.note ? ` · ${p.note}` : ''}</div></div><Pill tone={p.status === 'paid' ? 'good' : p.status === 'requested' ? 'wait' : 'bad'}>{p.status === 'requested' ? 'Waiting' : p.status === 'paid' ? 'Paid' : 'Declined'}</Pill></div>
              )))}
            </div>
          </div>
          <div className="flex flex-wrap gap-3 text-xs text-slate-500">
            <span className="inline-flex items-center gap-1.5"><Store className="w-3.5 h-3.5" /> Customers who join on your store stay with you.</span>
            {partner.api && <Link to="/partner/api" className="inline-flex items-center gap-1.5 text-emerald-700 font-semibold"><KeyRound className="w-3.5 h-3.5" /> API keys</Link>}
            <span className="inline-flex items-center gap-1.5"><MessageCircle className="w-3.5 h-3.5" /> Need help? Open Live support.</span>
          </div>
        </>
      )}
    </div>
  );
};

const Empty: React.FC<{ text: string }> = ({ text }) => <div className="p-8 text-center text-sm text-slate-500">{text}</div>;
