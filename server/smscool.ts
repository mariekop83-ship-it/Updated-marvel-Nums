import { deal } from './perks.js';
import type { Express, Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import { db, User, SmsOrder } from './db.js';
import { applyAdjust } from './priceAdjust.js';
import { fixedPrice, tierPrice, featureOn } from './pricingCore.js';
import { NUMBER_LIFETIME_MS, CANCEL_LOCK_SMS_MS, cancelOpensAt, waitText } from './numberTimers.js';

/**
 * SMS-Cool: three services on one provider and one API key.
 *  - Server II (Buy Number page): temporary numbers (server -> country -> service)
 *  - Temp Email: disposable emails that receive a code
 *  - Rentals: numbers kept for days or months, and per-service rentals
 * The customer's wallet is charged first, then the provider is called. A clear failure refunds at once; an unclear
 * answer puts the order in "review" and keeps the money held, so nobody is ever charged twice or loses money silently.
 */
type Deps = {
  requireAuth: (req: Request, res: Response, next: NextFunction) => void;
  requireAdmin: (req: Request, res: Response, next: NextFunction) => void;
  audit: (req: Request, action: string, target?: { type?: string; id?: string; label?: string }, details?: string) => void;
};

// ------------------------------------------------------------------ settings
export interface SmsCoolConfig {
  enabled: boolean; emailEnabled: boolean; rentalEnabled: boolean;
  markupNgn: number; markupPercent: number; emailMarkupNgn: number; emailMarkupPercent: number; rentalMarkupNgn: number; rentalMarkupPercent: number;
  overrides: { kind: 'num' | 'email' | 'rental'; name: string; country: string; price: number }[];
  emailDomains1: string[]; emailSites: string[];
  apiKey: string; baseUrl: string;
}
const DEFAULT_BASE = 'https://sms-cool.com/api/v1';
const envNum = (k: string, d: number) => { const n = Number(process.env[k]); return Number.isFinite(n) && n >= 0 ? n : d; };

export function smsConfig(): SmsCoolConfig {
  const s = ((db.getSettings() as any).smsCool || {}) as Partial<SmsCoolConfig>;
  const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : d);
  return {
    enabled: s.enabled !== false, emailEnabled: s.emailEnabled !== false, rentalEnabled: s.rentalEnabled !== false,
    markupNgn: num(s.markupNgn, envNum('SMS_COOL_MARKUP_NGN', 300)), markupPercent: num(s.markupPercent, 0),
    emailMarkupNgn: num(s.emailMarkupNgn, envNum('SMS_COOL_EMAIL_MARKUP_NGN', 40)), emailMarkupPercent: num(s.emailMarkupPercent, 0),
    rentalMarkupNgn: num(s.rentalMarkupNgn, 0), rentalMarkupPercent: num(s.rentalMarkupPercent, envNum('SMS_COOL_RENTAL_MARKUP_PERCENT', 25)),
    overrides: Array.isArray(s.overrides) ? s.overrides : [],
    emailDomains1: Array.isArray(s.emailDomains1) && s.emailDomains1.length ? s.emailDomains1 : ['gmail.com'],
    emailSites: Array.isArray(s.emailSites) && s.emailSites.length ? s.emailSites : ['telegram.com', 'facebook.com', 'instagram.com', 'google.com', 'twitter.com', 'tiktok.com', 'whatsapp.com', 'discord.com'],
    apiKey: String(s.apiKey || process.env.SMS_COOL_API_KEY || '').trim(),
    baseUrl: String(s.baseUrl || process.env.SMS_COOL_BASE_URL || DEFAULT_BASE).replace(/\/+$/, '')
  };
}
const configured = () => !!smsConfig().apiKey;

// ------------------------------------------------------------------ provider calls
class SmsError extends Error {
  constructor(message: string, public status = 400, public ambiguous = false, public providerMessage = '') { super(message); }
}

async function call(path: string, params: Record<string, string | number> = {}, timeoutMs = 20_000): Promise<any> {
  const cfg = smsConfig();
  if (!cfg.apiKey) throw new SmsError('This service is not available right now.', 503);
  const qs = Object.keys(params).length ? '?' + new URLSearchParams(Object.entries(params).map(([k, v]) => [k, String(v)])).toString() : '';
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  let status = 0; let text = '';
  try {
    const r = await fetch(cfg.baseUrl + path + qs, { method: 'GET', signal: ctrl.signal, headers: { Authorization: 'Bearer ' + cfg.apiKey, Accept: 'application/json' } });
    status = r.status; text = await r.text();
  } catch (e: any) {
    throw new SmsError('The provider could not be reached.', 502, true, String(e?.message || ''));
  } finally { clearTimeout(timer); }
  let body: any = {};
  try { body = text ? JSON.parse(text) : {}; } catch { body = {}; }
  const msg = String(body?.message || body?.error || '');
  if (status >= 500) throw new SmsError(msg || 'Service request failed', status, true, msg);
  if (status >= 400) throw new SmsError(msg || 'Service request failed', status, false, msg);
  if (body && typeof body === 'object' && (body.status === 'error' || body.status === 'failed' || (body.error && !body.order_id))) throw new SmsError(msg || 'Service request failed', 400, false, msg);
  return body || {};
}

// stale-while-revalidate cache: customers get what was loaded last instantly; an old entry refreshes in the background
const cache = new Map<string, { at: number; v: any }>();
const inflight = new Map<string, Promise<any>>();
const STALE_MAX = 30 * 60 * 1000;
function refresh<T>(k: string, fn: () => Promise<T>): Promise<T> {
  const running = inflight.get(k); if (running) return running;
  const p = fn().then(v => { cache.set(k, { at: Date.now(), v }); return v; }).finally(() => inflight.delete(k));
  inflight.set(k, p); return p;
}
async function cached<T>(k: string, ttl: number, fn: () => Promise<T>): Promise<T> {
  const h = cache.get(k); const age = h ? Date.now() - h.at : Infinity;
  if (h && age < ttl) return h.v;
  if (h && age < STALE_MAX) { refresh(k, fn).catch(() => {}); return h.v; }
  try { return await refresh(k, fn); } catch (e) { if (h) return h.v; throw e; }
}

// ------------------------------------------------------------------ prices
const round2 = (n: number) => Math.round(n * 100) / 100;
const rate = () => { const r = Number(db.getSettings().usdToNgn); return Number.isFinite(r) && r > 0 ? r : 1600; };
type Kind = 'num' | 'email' | 'rental';
function sell(cfg: SmsCoolConfig, kind: Kind, usd: number, meta: { name?: string; country?: string }) {
  const cost = Math.ceil(usd * rate());
  const name = String(meta.name || '').toLowerCase(); const country = String(meta.country || '').toLowerCase();
  let best: { price: number } | null = null;
  for (const o of cfg.overrides) {
    if (o.kind !== kind || String(o.name).toLowerCase() !== name || !(o.price > 0)) continue;
    if (o.country) { if (String(o.country).toLowerCase() === country) { best = o; break; } } else best = best || o;
  }
  if (best) return { cost, price: Math.ceil(best.price), override: true };
  if (kind === 'num') {
    // Admin pricing: an exact price for this country + service, then the admin's price ranges.
    const fx = fixedPrice('bn2', { countryId: meta.country, serviceName: meta.name });
    if (fx !== null) return { cost, price: Math.ceil(fx), override: true };
    const tr = tierPrice('bn2', cost);
    if (tr !== null) return { cost, price: tr, override: false };
  }
  const pct = kind === 'num' ? cfg.markupPercent : kind === 'email' ? cfg.emailMarkupPercent : cfg.rentalMarkupPercent;
  const fix = kind === 'num' ? cfg.markupNgn : kind === 'email' ? cfg.emailMarkupNgn : cfg.rentalMarkupNgn;
  const price = Math.max(cost, Math.ceil(cost * (1 + pct / 100) + fix));
  // The admin's Price Manager adjustment sits on top of the markup and never goes below what the supplier charges.
  return { cost, price: Math.max(cost, applyAdjust(kind === 'num' ? 'bn2' : kind, price, { floor: cost })), override: false };
}

// ------------------------------------------------------------------ helpers
const DEFAULT_SERVERS = [1, 2, 3, 4, 6];
const PRESET_HOURS: Record<string, number> = { oneWeek: 168, oneMonth: 720, sixMonths: 4320, twelveMonths: 8640 };
const PRESET_LABEL: Record<string, string> = { oneWeek: '1 week', oneMonth: '1 month', sixMonths: '6 months', twelveMonths: '12 months' };
const CANCEL_WINDOW_MS: Record<number, number> = { 1: 20 * 60 * 1000, 2: 2 * 60 * 60 * 1000 };
const RENT_PROVIDERS = [1, 2];
const HOST_RE = /^[a-z0-9]([a-z0-9.-]{1,58})[a-z0-9]$/i;
const hoursLabel = (h: number) => h >= 720 && h % 720 === 0 ? `${h / 720} ${h === 720 ? 'month' : 'months'}` : h >= 24 && h % 24 === 0 ? `${h / 24} ${h === 24 ? 'day' : 'days'}` : `${h} hours`;
const cleanRef = (v: unknown) => String(v || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || crypto.randomUUID();
const newId = (p: string) => `${p}_${Date.now().toString(36)}${crypto.randomBytes(3).toString('hex')}`;
const parseDate = (s: unknown): number | null => {
  if (!s) return null; let t = String(s).trim();
  if (!/[zZ]|[+-]\d\d:?\d\d$/.test(t)) t = t.replace(' ', 'T') + 'Z';
  const d = new Date(t).getTime(); return Number.isFinite(d) ? d : null;
};
const friendly = (e: SmsError) => /stock|no numbers|not available|unavailable|no .*available/i.test(e.providerMessage || e.message) ? 'None are available for that selection right now.' : 'We could not complete this purchase. Nothing was charged.';
const fail = (res: Response, e: any) => { const st = e?.status && e.status >= 400 && e.status < 600 ? e.status : 502; res.status(st).json({ error: e?.message || 'Something went wrong.' }); };

/** Takes the money (all in one step, so two taps can never both pass the balance check). */
function charge(userId: string, amount: number): User | null {
  const u = db.getUserById(userId);
  if (!u || u.balance < amount) return null;
  db.updateUser(u.id, { balance: round2(u.balance - amount) });
  return db.getUserById(userId) || null;
}
function addTx(userId: string, type: 'PURCHASE' | 'REFUND', amount: number, description: string) {
  const u = db.getUserById(userId);
  db.addTransaction({ id: newId('tx_sms'), userId, type, amount, balanceAfter: u?.balance ?? 0, description, createdAt: Date.now() } as any);
}
/** Gives the money back exactly once. */
function claimRefund(id: string, status: string, description: string, err?: string): SmsOrder | null {
  const o = db.getSmsOrderById(id);
  if (!o || o.refunded) return null;
  db.updateSmsOrder(id, { refunded: true, status, ...(err ? { lastError: err } : {}) });
  const u = db.getUserById(o.userId);
  if (u) { db.updateUser(u.id, { balance: round2(u.balance + o.price) }); addTx(u.id, 'REFUND', o.price, description); }
  return db.getSmsOrderById(id) || null;
}

type Guard = 'enabled' | 'emailEnabled' | 'rentalEnabled';
const FLAG_FEATURE: Record<Guard, string> = { enabled: 'bn2', emailEnabled: 'email', rentalEnabled: 'rental' };
const guard = (flag: Guard, name: string) => (_req: Request, res: Response, next: NextFunction) => {
  const c = smsConfig();
  if (!c.apiKey) return res.status(503).json({ error: `${name} is not available right now.` });
  if (c[flag] === false || !featureOn(FLAG_FEATURE[flag])) return res.status(503).json({ error: `${name} is temporarily unavailable.` });
  next();
};

/** A Server II number ends 20 minutes after purchase (or earlier if the provider says so). */
const numberExpiry = (o: SmsOrder) => Math.min(o.expiresAt || Infinity, o.createdAt + NUMBER_LIFETIME_MS);

// ------------------------------------------------------------------ views (what a customer may see)
const safeNum = (o: SmsOrder) => ({
  id: o.id, server: o.server || null, country: o.countryName, service: o.serviceName, number: o.phone || '', price: o.price, status: o.status,
  sms: o.sms || null, createdAt: o.createdAt, expiresAt: o.kind === 'number' ? numberExpiry(o) : (o.expiresAt || null),
  cancelAvailableAt: cancelOpensAt(o, CANCEL_LOCK_SMS_MS),
  canCancel: ['waiting', 'pending'].includes(o.status) && !o.sms && !!o.supplierOrderId,
  canResend: o.status === 'waiting' && !o.sms && !!o.supplierOrderId
});
const safeEmail = (o: SmsOrder) => ({
  id: o.id, email: o.email || '', service: o.serviceName || o.domain || 'Email', domain: o.domain || '', site: o.site || '', price: o.price, status: o.status,
  code: o.code || null, createdAt: o.createdAt, canCancel: ['active', 'pending'].includes(o.status) && !o.code && !!o.emailId
});
const rentalStatus = (o: SmsOrder) => (o.status === 'active' && o.expiresAt && o.expiresAt < Date.now()) ? 'expired' : o.status;
const safeRental = (o: SmsOrder) => {
  const st = rentalStatus(o); const age = Date.now() - o.createdAt; const win = CANCEL_WINDOW_MS[o.provider || 0] || 0;
  return {
    id: o.id, kind: o.kind, service: o.kind === 'perservice' ? o.serviceName : 'Number rental', country: String(o.countryCode || '').toUpperCase(), number: o.phone || '',
    price: o.price, status: st, expiresAt: o.expiresAt || null, createdAt: o.createdAt, hours: o.durationHours || 0, smsCount: o.smsCount || 0,
    canCancel: o.kind === 'rental' && o.status === 'active' && !o.refunded && !((o.smsCount || 0) > 0) && age < win,
    canRenew: o.status === 'active' && st !== 'expired' && !!o.supplierId
  };
};

// ------------------------------------------------------------------ catalog loaders
const serverList = () => cached('servers', 300_000, async () => {
  try {
    const d = await call('/servers');
    const l = (d.servers || []).map((x: any) => ({ server_number: Number(x.server_number), name: String(x.name || 'Server ' + x.server_number) })).filter((x: any) => x.server_number);
    return l.length ? l : DEFAULT_SERVERS.map(n => ({ server_number: n, name: 'Server ' + n }));
  } catch (e: any) { if (e.status === 503) throw e; return DEFAULT_SERVERS.map(n => ({ server_number: n, name: 'Server ' + n })); }
});
const okServer = async (v: unknown) => { const n = Number(v); return (await serverList()).some((x: any) => x.server_number === n) ? n : 0; };
const countriesFor = (server: number) => cached('c:' + server, 300_000, async () => {
  const d = await call('/countries', { server });
  return (d.countries || []).map((c: any) => ({ id: String(c.id), name: String(c.name) })).sort((a: any, b: any) => a.name.localeCompare(b.name)) as { id: string; name: string }[];
});
async function servicesFor(server: number, country: string, fresh = false) {
  const k = `s:${server}:${country}`; if (fresh) cache.delete(k);
  return cached(k, 45_000, async () => {
    const d = await call('/services', { server, country_id: country });
    return (d.services || []).map((x: any) => ({ id: String(x.id), name: String(x.name), usd: Number(x.price) })).filter((x: any) => x.usd > 0).sort((a: any, b: any) => a.name.localeCompare(b.name)) as { id: string; name: string; usd: number }[];
  });
}
const rentalCountries = () => cached('rcountries', 600_000, async () => {
  const map = new Map<string, { code: string; name: string }>();
  const rs = await Promise.allSettled(RENT_PROVIDERS.map(p => call('/rental/countries', { provider: p })));
  let ok = 0;
  for (const r of rs) {
    if (r.status !== 'fulfilled') continue; ok++;
    for (const c of (r.value.countries || [])) { const code = String(c.country_code || '').toLowerCase(); if (code && !map.has(code)) map.set(code, { code, name: String(c.country_name || code) }); }
  }
  if (!ok) throw new SmsError('Rental service is not available right now.', 502);
  return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
});
async function rentalPricing(country: string, cfg: SmsCoolConfig) {
  const rows: { provider: number; hours: number; price: number; usd: number }[] = [];
  const rs = await Promise.allSettled(RENT_PROVIDERS.map(p => call('/rental/pricing', { provider: p, country_code: country }).then(d => ({ p, d }))));
  for (const r of rs) {
    if (r.status !== 'fulfilled') continue;
    for (const x of (r.value.d.pricing || [])) {
      const usd = Number(x.custom_price), hours = Number(x.duration_hours);
      if (!(usd > 0) || !(hours > 0)) continue;
      rows.push({ provider: r.value.p, hours, price: sell(cfg, 'rental', usd, { name: String(hours), country }).price, usd });
    }
  }
  return rows.sort((a, b) => a.hours - b.hours || a.provider - b.provider);
}
async function psServices(country: string, cfg: SmsCoolConfig) {
  const d = await call('/per-service/services', { country_code: country.toUpperCase() });
  const out: { code: string; name: string; preset: string; label: string; hours: number; price: number; usd: number }[] = [];
  for (const x of (d.services || [])) {
    const usd = Number(x.custom_price); const preset = String(x.duration_preset || '');
    if (!(usd > 0) || !PRESET_HOURS[preset]) continue;
    const name = String(x.service_name || x.service_code);
    out.push({ code: String(x.service_code), name, preset, label: PRESET_LABEL[preset], hours: PRESET_HOURS[preset], price: sell(cfg, 'rental', usd, { name: name.toLowerCase() + '|' + preset, country }).price, usd });
  }
  return out;
}
async function emailList(server: number, domain: string, site: string, cfg: SmsCoolConfig) {
  const out: { id: string; name: string; price: number; count: number; usd: number }[] = [];
  if (server === 1) {
    const d = await call('/email/services', { server: 1, domain });
    for (const x of (d.services || [])) { const usd = Number(x.price); if (!(usd > 0)) continue; out.push({ id: String(x.id), name: String(x.name), price: sell(cfg, 'email', usd, { name: String(x.name) }).price, count: Number(x.count) || 0, usd }); }
  } else {
    const d = await call('/email/services', { server: 2, site });
    for (const x of (d.domains || [])) { const usd = Number(x.price); if (!(usd > 0)) continue; out.push({ id: String(x.domain), name: String(x.name || x.domain), price: sell(cfg, 'email', usd, { name: String(x.domain) }).price, count: Number(x.count) || 0, usd }); }
  }
  return out;
}

// ------------------------------------------------------------------ syncing an order with the provider
async function syncNumber(o: SmsOrder): Promise<SmsOrder> {
  if (!o.supplierOrderId || o.sms || ['cancelled', 'received', 'refunded', 'failed', 'expired'].includes(o.status)) return o;
  const d = await call('/check/' + encodeURIComponent(o.supplierOrderId));
  const st = String(d.status || '');
  if (st === 'completed' && d.sms_code) {
    db.updateSmsOrder(o.id, { status: 'received', sms: String(d.sms_code) });
    call('/complete/' + encodeURIComponent(o.supplierOrderId)).catch(() => {});
  } else if (st === 'cancelled') claimRefund(o.id, 'expired', 'Number order refund (no code received)');
  return db.getSmsOrderById(o.id) || o;
}
/** 20 minutes passed with no code: last check, release at the provider, refund once. */
async function expireNumber(o: SmsOrder): Promise<void> {
  const checked = await syncNumber(o).catch(() => o);
  const cur = db.getSmsOrderById(o.id) || checked;
  if (cur.refunded || cur.sms || !['waiting', 'pending'].includes(cur.status)) return;
  if (cur.supplierOrderId) await call('/cancel/' + encodeURIComponent(cur.supplierOrderId)).catch(() => null);
  const again = db.getSmsOrderById(o.id);
  if (again && !again.sms && again.status !== 'received') claimRefund(o.id, 'expired', 'Auto refund (no code in 20 minutes)');
}
async function syncEmail(o: SmsOrder): Promise<SmsOrder> {
  if (!o.emailId || o.code || ['received', 'cancelled', 'refunded', 'failed'].includes(o.status)) return o;
  let d: any;
  try { d = await call('/email/code', { email_id: o.emailId }); } catch (e: any) { if (e.status === 404) return o; throw e; }
  const st = String(d.status);
  if (st === '200') { const m = (d.messages || []).find((x: any) => x && x.code); if (m) db.updateSmsOrder(o.id, { status: 'received', code: String(m.code) }); }
  else if (st === '300') claimRefund(o.id, 'cancelled', 'Temp email refund (no code received)');
  return db.getSmsOrderById(o.id) || o;
}

/** Charge first, then call the provider. Returns null after it has already answered the customer. */
async function chargeAndCall<T>(res: Response, user: User, order: SmsOrder, providerFn: () => Promise<T>): Promise<{ d: T; balance: number } | null> {
  if (user.isRestricted) { db.updateSmsOrder(order.id, { status: 'failed', lastError: 'Account restricted' }); res.status(403).json({ error: 'Your account is restricted and cannot buy right now. Please contact support.' }); return null; }
  const after = charge(user.id, order.price);
  if (!after) {
    db.updateSmsOrder(order.id, { status: 'failed', lastError: 'Insufficient wallet balance' });
    res.status(400).json({ error: `Insufficient wallet balance. This costs ₦${order.price.toLocaleString()}. Please fund your wallet.` }); return null;
  }
  db.updateSmsOrder(order.id, { debited: true });
  try { return { d: await providerFn(), balance: after.balance }; }
  catch (e: any) {
    const err = e instanceof SmsError ? e : new SmsError('Unexpected error', 500, true);
    if (err.ambiguous) {
      db.updateSmsOrder(order.id, { status: 'review', lastError: err.message });
      res.status(202).json({ ok: true, pending: true, orderId: order.id, message: 'The provider response is unclear. Your order is being checked; please do not purchase again.' }); return null;
    }
    claimRefund(order.id, 'failed', 'Purchase refund', err.message);
    res.status(err.status === 409 ? 409 : 400).json({ error: friendly(err) }); return null;
  }
}
const base = (userId: string, ref: string, kind: SmsOrder['kind'], price: number, providerCost: number): SmsOrder =>
  ({ id: newId('sms'), kind, userId, ref, price, providerCost, status: 'pending', debited: false, refunded: false, lastError: '', createdAt: Date.now(), updatedAt: Date.now() });

// ------------------------------------------------------------------ routes
/** Admin pricing screen: browse Server II (sub-server -> country -> service) with cost and current price. */
export async function adminBrowseServerII(server?: unknown, country?: string) {
  const sv = server ? await okServer(server) : 0;
  if (!sv) return { servers: (await serverList()).map((x: any) => ({ id: String(x.server_number), name: x.name })) };
  if (!country || !/^\d{1,6}$/.test(country)) return { countries: (await countriesFor(sv)).map(c => ({ id: c.id, name: c.name })) };
  const cfg = smsConfig();
  return { services: (await servicesFor(sv, country, true)).map(x => { const p = sell(cfg, 'num', x.usd, { name: x.name, country }); return { id: x.id, name: x.name, cost: p.cost, price: p.price, fixed: p.override }; }) };
}

export function registerSmsCoolRoutes(app: Express, deps: Deps) {
  const { requireAuth, requireAdmin, audit } = deps;
  const me = (req: Request) => (req as any).user as User;
  const own = (req: Request, res: Response, kinds: SmsOrder['kind'][]): SmsOrder | null => {
    const o = db.getSmsOrderById(String(req.params.id));
    if (!o || o.userId !== me(req).id || !kinds.includes(o.kind)) { res.status(404).json({ error: 'Order not found.' }); return null; }
    return o;
  };

  // which of the three are switched on (the app shows only those)
  app.get('/api/sms/enabled', requireAuth, (_req, res) => {
    const c = smsConfig(); const ok = !!c.apiKey;
    res.json({ numbers: ok && c.enabled && featureOn('bn2'), email: ok && c.emailEnabled && featureOn('email'), rental: ok && c.rentalEnabled && featureOn('rental') });
  });

  // ===== Server II
  const ng = guard('enabled', 'Server II');
  app.get('/api/sms/numbers/servers', requireAuth, ng, async (_req, res) => { try { res.json(await serverList()); } catch (e) { fail(res, e); } });
  app.get('/api/sms/numbers/countries', requireAuth, ng, async (req, res) => {
    try { const sv = await okServer(req.query.server); if (!sv) return res.status(400).json({ error: 'Choose a server first.' }); res.json((await countriesFor(sv)).map(c => ({ id: c.id, name: c.name }))); } catch (e) { fail(res, e); }
  });
  app.get('/api/sms/numbers/services', requireAuth, ng, async (req, res) => {
    const country = String(req.query.country || '').trim();
    if (!/^\d{1,6}$/.test(country)) return res.status(400).json({ error: 'Choose a country first.' });
    try {
      const sv = await okServer(req.query.server); if (!sv) return res.status(400).json({ error: 'Choose a server first.' });
      const cfg = smsConfig();
      res.json((await servicesFor(sv, country)).map(x => ({ id: x.id, name: x.name, price: sell(cfg, 'num', x.usd, { name: x.name, country }).price })));
    } catch (e) { fail(res, e); }
  });
  app.get('/api/sms/numbers/orders', requireAuth, (req, res) => {
    res.json(db.getSmsOrdersByUser(me(req).id).filter(o => o.kind === 'number' && o.supplierOrderId && ['waiting', 'received', 'expired'].includes(o.status)).slice(0, 50).map(safeNum));
  });
  app.post('/api/sms/numbers/buy', requireAuth, ng, async (req, res) => {
    if (req) return res.status(410).json({ error: 'This server has been removed.' });
    const country = String(req.body?.country || '').trim(); const service = String(req.body?.service || '').trim();
    if (!/^\d{1,6}$/.test(country) || !/^\d{1,8}$/.test(service)) return res.status(400).json({ error: 'Choose a server, country and service.' });
    const ref = cleanRef(req.body?.clientRef); const user = me(req);
    try {
      const sv = await okServer(req.body?.server); if (!sv) return res.status(400).json({ error: 'Choose a server first.' });
      const existing = db.getSmsOrderByRef(ref);
      if (existing) { if (existing.userId !== user.id) return res.status(409).json({ error: 'Invalid purchase reference.' }); return res.json({ ok: true, repeated: true, order: safeNum(existing) }); }
      const unclear = db.getSmsOrdersByUser(user.id).find(o => o.kind === 'number' && o.status === 'review' && o.countryCode === country && o.serviceId === service && o.createdAt > Date.now() - 10 * 60_000);
      if (unclear) return res.status(202).json({ ok: true, pending: true, orderId: unclear.id, message: 'A recent purchase is still being verified. Please check your list before trying again.' });
      const svc = (await servicesFor(sv, country, true)).find(x => x.id === service);
      if (!svc) return res.status(404).json({ error: 'That service is no longer available.' });
      const cName = (await countriesFor(sv)).find(c => c.id === country)?.name || country;
      const p = sell(smsConfig(), 'num', svc.usd, { name: svc.name, country });
      { const paid = deal(req, res, p.price); if (paid === null) return; p.price = paid; }
      const order = base(user.id, ref, 'number', p.price, svc.usd);
      Object.assign(order, { server: sv, countryCode: country, countryName: cName, serviceId: service, serviceName: svc.name });
      db.addSmsOrder(order);
      const r = await chargeAndCall(res, user, order, async () => {
        const d = await call('/rent', { service_id: service, country_id: country }, 30_000);
        if (String(d.status) !== 'success' || !d.order_id) throw new SmsError(d.message || 'No numbers available', 409, false, d.message || '');
        return d;
      });
      if (!r) return;
      const bought = Date.now();
      const providerEnd = parseDate(r.d.expires_at);
      db.updateSmsOrder(order.id, {
        supplierOrderId: String(r.d.order_id), phone: String(r.d.phone || ''), providerCost: Number(r.d.price) || svc.usd,
        expiresAt: Math.min(providerEnd || Infinity, bought + NUMBER_LIFETIME_MS),
        cancelAvailableAt: bought + CANCEL_LOCK_SMS_MS,
        status: 'waiting'
      });
      addTx(user.id, 'PURCHASE', p.price, 'Server II: ' + svc.name);
      res.json({ ok: true, order: safeNum(db.getSmsOrderById(order.id)!), balance: r.balance });
    } catch (e: any) { console.error('[sms-cool] number buy failed:', e?.message); fail(res, e); }
  });
  app.get('/api/sms/numbers/sms/:id', requireAuth, async (req, res) => {
    const o = own(req, res, ['number']); if (!o) return;
    try { res.json({ order: safeNum(await syncNumber(o)) }); } catch (e) { fail(res, e); }
  });
  app.post('/api/sms/numbers/resend/:id', requireAuth, async (req, res) => {
    const o = own(req, res, ['number']); if (!o) return;
    if (!safeNum(o).canResend) return res.status(400).json({ error: 'A new code cannot be requested for this order.' });
    try {
      const d = await call('/resend/' + encodeURIComponent(o.supplierOrderId!));
      db.updateSmsOrder(o.id, { resends: (o.resends || 0) + 1 });
      res.json({ ok: true, message: d.message || 'Another SMS was requested. Your code will appear here.', order: safeNum(db.getSmsOrderById(o.id)!) });
    } catch { res.status(400).json({ error: 'A new code could not be requested right now.' }); }
  });
  app.post('/api/sms/numbers/cancel/:id', requireAuth, async (req, res) => {
    const o = own(req, res, ['number']); if (!o) return;
    if (o.refunded || o.status === 'cancelled' || o.status === 'expired') return res.json({ ok: true, order: safeNum(o) });
    if (!o.supplierOrderId || o.sms || o.status === 'received') return res.status(400).json({ error: 'This order can no longer be cancelled.' });
    const opensAt = cancelOpensAt(o, CANCEL_LOCK_SMS_MS);
    if (Date.now() < opensAt) return res.status(400).json({ error: `Cancel & Refund unlocks in ${waitText(opensAt - Date.now())}. Please wait for the timer.`, order: safeNum(o) });
    try {
      let d: any;
      try { d = await call('/cancel/' + encodeURIComponent(o.supplierOrderId)); }
      catch { const f = await syncNumber(o).catch(() => null); if (f && (f.status === 'cancelled' || f.status === 'expired')) return res.json({ ok: true, order: safeNum(f) }); return res.status(400).json({ error: 'This order can no longer be cancelled.' }); }
      if (String(d.status) !== 'success') return res.status(400).json({ error: 'The provider has not confirmed the cancellation.' });
      const fresh = db.getSmsOrderById(o.id);
      if (fresh && !fresh.sms && fresh.status !== 'received') claimRefund(o.id, 'cancelled', 'Number cancellation refund');
      res.json({ ok: true, order: safeNum(db.getSmsOrderById(o.id)!) });
    } catch (e) { fail(res, e); }
  });

  // ===== Temp Email
  const eg = guard('emailEnabled', 'Temp Email');
  app.get('/api/sms/email/options', requireAuth, eg, (_req, res) => { const c = smsConfig(); res.json({ domains1: c.emailDomains1, sites: c.emailSites }); });
  app.get('/api/sms/email/services', requireAuth, eg, async (req, res) => {
    const server = Number(req.query.server) === 2 ? 2 : 1; const domain = String(req.query.domain || '').toLowerCase(); const site = String(req.query.site || 'telegram.com').toLowerCase();
    if (server === 1 && !HOST_RE.test(domain)) return res.status(400).json({ error: 'Choose a mail domain.' });
    if (server === 2 && !HOST_RE.test(site)) return res.status(400).json({ error: 'Enter a valid website.' });
    try { res.json((await emailList(server, domain, site, smsConfig())).map(({ usd, ...x }) => x)); } catch (e) { fail(res, e); }
  });
  app.get('/api/sms/email/orders', requireAuth, (req, res) => { res.json(db.getSmsOrdersByUser(me(req).id).filter(o => o.kind === 'email').slice(0, 50).map(safeEmail)); });
  app.post('/api/sms/email/buy', requireAuth, eg, async (req, res) => {
    const server = Number(req.body?.server) === 2 ? 2 : 1; const serviceId = String(req.body?.serviceId || '').trim().slice(0, 40);
    const domain = String(req.body?.domain || '').toLowerCase().trim(); const site = String(req.body?.site || 'telegram.com').toLowerCase().trim();
    if (server === 1 && (!/^[a-zA-Z0-9_-]{1,40}$/.test(serviceId) || !HOST_RE.test(domain))) return res.status(400).json({ error: 'Choose a domain and service.' });
    if (server === 2 && (!HOST_RE.test(domain) || !HOST_RE.test(site))) return res.status(400).json({ error: 'Choose a website and domain.' });
    const ref = cleanRef(req.body?.clientRef); const user = me(req);
    try {
      const existing = db.getSmsOrderByRef(ref);
      if (existing) { if (existing.userId !== user.id) return res.status(409).json({ error: 'Invalid purchase reference.' }); return res.json({ ok: true, repeated: true, order: safeEmail(existing) }); }
      const unclear = db.getSmsOrdersByUser(user.id).find(o => o.kind === 'email' && o.status === 'review' && o.createdAt > Date.now() - 10 * 60_000);
      if (unclear) return res.status(202).json({ ok: true, pending: true, orderId: unclear.id, message: 'A recent purchase is still being verified. Please check My Emails before trying again.' });
      const item = (await emailList(server, domain, site, smsConfig())).find(x => x.id === (server === 1 ? serviceId : domain));
      if (!item) return res.status(404).json({ error: 'That option is no longer available.' });
      if (!(item.count > 0)) return res.status(409).json({ error: 'Out of stock right now. Try another one.' });
      { const paid = deal(req, res, item.price); if (paid === null) return; item.price = paid; }
      const order = base(user.id, ref, 'email', item.price, item.usd);
      Object.assign(order, { server, serviceId: server === 1 ? serviceId : '', serviceName: server === 1 ? item.name : site, domain, site: server === 2 ? site : '' });
      db.addSmsOrder(order);
      const r = await chargeAndCall(res, user, order, async () => {
        const q = server === 1 ? { server: 1, service_id: serviceId, domain } : { server: 2, domain, site };
        const d = await call('/email/buy', q, 30_000);
        if (String(d.status) !== '200' || !d.email_id) throw new SmsError(d.message || 'No stock available', 409, false, d.message || '');
        return d;
      });
      if (!r) return;
      db.updateSmsOrder(order.id, { emailId: String(r.d.email_id), email: String(r.d.email || ''), providerCost: Number(r.d.price) || item.usd, status: 'active' });
      addTx(user.id, 'PURCHASE', item.price, 'Temp Email: ' + (server === 1 ? item.name : domain));
      res.json({ ok: true, order: safeEmail(db.getSmsOrderById(order.id)!), balance: r.balance });
    } catch (e: any) { console.error('[sms-cool] email buy failed:', e?.message); fail(res, e); }
  });
  app.get('/api/sms/email/code/:id', requireAuth, async (req, res) => {
    const o = own(req, res, ['email']); if (!o) return;
    try { res.json({ order: safeEmail(await syncEmail(o)) }); } catch (e) { fail(res, e); }
  });
  app.post('/api/sms/email/cancel/:id', requireAuth, async (req, res) => {
    const o = own(req, res, ['email']); if (!o) return;
    if (o.refunded || o.status === 'cancelled') return res.json({ ok: true, order: safeEmail(o) });
    if (!o.emailId || o.code || o.status === 'received') return res.status(400).json({ error: 'This email can no longer be cancelled.' });
    try {
      let d: any; try { d = await call('/email/cancel', { email_id: o.emailId }); } catch { return res.status(400).json({ error: 'This email can no longer be cancelled.' }); }
      if (String(d.status) !== '200') return res.status(400).json({ error: d.message || 'This email can no longer be cancelled.' });
      claimRefund(o.id, 'cancelled', 'Temp email cancellation refund');
      res.json({ ok: true, order: safeEmail(db.getSmsOrderById(o.id)!) });
    } catch (e) { fail(res, e); }
  });

  // ===== Rentals
  const rg = guard('rentalEnabled', 'Rental');
  const validCountry = (c: string) => /^[a-z]{2,3}$/.test(c);
  app.get('/api/sms/rental/countries', requireAuth, rg, async (_req, res) => { try { res.json(await rentalCountries()); } catch (e) { fail(res, e); } });
  app.get('/api/sms/rental/pricing', requireAuth, rg, async (req, res) => {
    const c = String(req.query.country || '').toLowerCase(); if (!validCountry(c)) return res.status(400).json({ error: 'Choose a country.' });
    try {
      res.json((await rentalPricing(c, smsConfig())).map(r => ({ provider: r.provider, hours: r.hours, label: hoursLabel(r.hours), price: r.price, cancelNote: r.provider === 2 ? 'Cancel with refund within 2 hours if no SMS arrived' : 'Cancel with refund within 20 minutes if no SMS arrived' })));
    } catch (e) { fail(res, e); }
  });
  app.get('/api/sms/rental/ps-services', requireAuth, rg, async (req, res) => {
    const c = String(req.query.country || '').toLowerCase(); if (!validCountry(c)) return res.status(400).json({ error: 'Choose a country.' });
    try { res.json((await psServices(c, smsConfig())).map(({ usd, ...x }) => x)); } catch (e) { fail(res, e); }
  });
  app.get('/api/sms/rental/orders', requireAuth, (req, res) => {
    res.json(db.getSmsOrdersByUser(me(req).id).filter(o => o.provider !== 99 && (o.kind === 'rental' || o.kind === 'perservice') && ['active', 'expired', 'cancelled', 'review', 'refunded'].includes(o.status)).slice(0, 60).map(safeRental));
  });

  async function buyRental(req: Request, res: Response, kind: 'rental' | 'perservice') {
    const b = req.body || {}; const country = String(b.country || '').toLowerCase(); const user = me(req);
    if (!validCountry(country)) return res.status(400).json({ error: 'Choose a country.' });
    const ref = cleanRef(b.clientRef);
    try {
      const cfg = smsConfig();
      const existing = db.getSmsOrderByRef(ref);
      if (existing) { if (existing.userId !== user.id) return res.status(409).json({ error: 'Invalid purchase reference.' }); return res.json({ ok: true, repeated: true, order: safeRental(existing) }); }
      const unclear = db.getSmsOrdersByUser(user.id).find(o => (o.kind === 'rental' || o.kind === 'perservice') && o.status === 'review' && o.createdAt > Date.now() - 10 * 60_000);
      if (unclear) return res.status(202).json({ ok: true, pending: true, orderId: unclear.id, message: 'A recent rental is still being verified. Please check My Rentals before trying again.' });
      let order: SmsOrder; let q: Record<string, string | number>; let path: string; let label: string;
      if (kind === 'rental') {
        const provider = Number(b.provider); const hours = Number(b.hours);
        if (!RENT_PROVIDERS.includes(provider) || !(hours > 0)) return res.status(400).json({ error: 'Choose a rental period.' });
        const row = (await rentalPricing(country, cfg)).find(r => r.provider === provider && r.hours === hours);
        if (!row) return res.status(404).json({ error: 'That rental option is no longer available.' });
        order = base(user.id, ref, 'rental', row.price, row.usd);
        Object.assign(order, { provider, countryCode: country, durationHours: hours, serviceName: 'Number rental' });
        q = { provider, country_code: country, duration_hours: hours }; path = '/rental/buy'; label = hoursLabel(hours) + ' number';
      } else {
        const code = String(b.serviceCode || ''); const preset = String(b.preset || '');
        if (!/^[a-zA-Z0-9_-]{1,30}$/.test(code) || !PRESET_HOURS[preset]) return res.status(400).json({ error: 'Choose a service and period.' });
        const row = (await psServices(country, cfg)).find(r => r.code === code && r.preset === preset);
        if (!row) return res.status(404).json({ error: 'That option is no longer available.' });
        order = base(user.id, ref, 'perservice', row.price, row.usd);
        Object.assign(order, { provider: 0, countryCode: country, serviceCode: code, serviceName: row.name, durationPreset: preset, durationHours: PRESET_HOURS[preset] });
        q = { service_code: code, country_code: country.toUpperCase(), duration_preset: preset }; path = '/per-service/buy'; label = row.name;
      }
      { const paid = deal(req, res, order.price); if (paid === null) return; order.price = paid; }
      db.addSmsOrder(order);
      const r = await chargeAndCall(res, user, order, async () => {
        const d = await call(path, q, 30_000); const id = d.id ?? d.rental_id;
        if (String(d.status) !== '200' || id === undefined) throw new SmsError(d.message || 'Not available', 409, false, d.message || '');
        return d;
      });
      if (!r) return;
      db.updateSmsOrder(order.id, { supplierId: String(r.d.id ?? r.d.rental_id), phone: String(r.d.phone_number || ''), providerCost: Number(r.d.price_paid) || order.providerCost, expiresAt: parseDate(r.d.expiry_time), status: 'active' });
      addTx(user.id, 'PURCHASE', order.price, 'Rental: ' + label);
      res.json({ ok: true, order: safeRental(db.getSmsOrderById(order.id)!), balance: r.balance });
    } catch (e: any) { console.error('[sms-cool] rental buy failed:', e?.message); fail(res, e); }
  }
  app.post('/api/sms/rental/buy', requireAuth, rg, (req, res) => buyRental(req, res, 'rental'));
  app.post('/api/sms/rental/ps-buy', requireAuth, rg, (req, res) => buyRental(req, res, 'perservice'));

  app.get('/api/sms/rental/sms/:id', requireAuth, async (req, res) => {
    const o = own(req, res, ['rental', 'perservice']); if (!o) return;
    if (!o.supplierId) return res.json({ messages: [], order: safeRental(o) });
    try {
      const d = o.kind === 'rental' ? await call('/rental/sms', { order_id: o.supplierId }) : await call('/per-service/sms', { rental_id: o.supplierId });
      const messages = (d.messages || []).map((m: any) => ({ content: String(m.content || ''), sender: m.sender ? String(m.sender) : '', at: m.received_at || null }));
      if (messages.length !== (o.smsCount || 0)) db.updateSmsOrder(o.id, { smsCount: messages.length });
      res.json({ messages, order: safeRental(db.getSmsOrderById(o.id)!) });
    } catch (e) { fail(res, e); }
  });
  app.get('/api/sms/rental/renew-options/:id', requireAuth, rg, async (req, res) => {
    const o = own(req, res, ['rental', 'perservice']); if (!o) return;
    try {
      const cfg = smsConfig();
      if (o.kind === 'rental') return res.json((await rentalPricing(o.countryCode || '', cfg)).filter(r => r.provider === o.provider).map(r => ({ value: String(r.hours), label: hoursLabel(r.hours), price: r.price })));
      res.json((await psServices(o.countryCode || '', cfg)).filter(r => r.code === (o as any).serviceCode).map(r => ({ value: r.preset, label: r.label, price: r.price })));
    } catch (e) { fail(res, e); }
  });
  app.post('/api/sms/rental/renew/:id', requireAuth, rg, async (req, res) => {
    const o = own(req, res, ['rental', 'perservice']); if (!o) return;
    if (!o.supplierId || o.status !== 'active') return res.status(400).json({ error: 'This rental cannot be renewed.' });
    const user = me(req);
    try {
      const cfg = smsConfig(); const val = String(req.body?.value || '');
      let price = 0; let hours = 0; let q: Record<string, string | number>; let path: string;
      if (o.kind === 'rental') {
        const opt = (await rentalPricing(o.countryCode || '', cfg)).find(r => r.provider === o.provider && String(r.hours) === val);
        if (!opt) return res.status(404).json({ error: 'That renewal option is no longer available.' });
        price = opt.price; hours = opt.hours; q = { rental_id: o.supplierId, duration_hours: val }; path = '/rental/renew';
      } else {
        const opt = (await psServices(o.countryCode || '', cfg)).find(r => r.code === (o as any).serviceCode && r.preset === val);
        if (!opt) return res.status(404).json({ error: 'That renewal option is no longer available.' });
        price = opt.price; hours = opt.hours; q = { rental_id: o.supplierId, duration_preset: val }; path = '/per-service/renew';
      }
      if (user.isRestricted) return res.status(403).json({ error: 'Your account is restricted and cannot buy right now.' });
      { const paid = deal(req, res, price); if (paid === null) return; price = paid; }
      const after = charge(user.id, price);
      if (!after) return res.status(400).json({ error: `Insufficient wallet balance. This costs ₦${price.toLocaleString()}.` });
      let d: any;
      try { d = await call(path, q, 30_000); if (String(d.status) !== '200') throw new SmsError(d.message || 'Renewal failed', 400); }
      catch (e: any) {
        if (e instanceof SmsError && e.ambiguous) {
          db.updateSmsOrder(o.id, { lastError: `Renewal result unclear (₦${price} charged): admin review` });
          return res.status(202).json({ ok: true, pending: true, message: 'The renewal result is unclear. Please check your rental expiry in a minute and contact support if it was not extended.' });
        }
        const u = db.getUserById(user.id); if (u) { db.updateUser(u.id, { balance: round2(u.balance + price) }); addTx(u.id, 'REFUND', price, 'Rental renewal refund'); }
        return res.status(400).json({ error: 'We could not renew this rental. Nothing was charged.' });
      }
      db.updateSmsOrder(o.id, { expiresAt: parseDate(d.new_expiry) || o.expiresAt || null, renewals: [...(o.renewals || []), { price, hours, at: Date.now() }] });
      addTx(user.id, 'PURCHASE', price, 'Rental renewal: ' + hoursLabel(hours));
      res.json({ ok: true, order: safeRental(db.getSmsOrderById(o.id)!), balance: after.balance });
    } catch (e) { fail(res, e); }
  });
  app.post('/api/sms/rental/cancel/:id', requireAuth, async (req, res) => {
    const o = own(req, res, ['rental']); if (!o) return;
    if (o.refunded || o.status === 'cancelled') return res.json({ ok: true, order: safeRental(o) });
    if (!safeRental(o).canCancel) return res.status(400).json({ error: 'This rental can no longer be cancelled.' });
    try {
      let d: any; try { d = await call('/rental/cancel', { rental_id: o.supplierId! }); } catch { return res.status(400).json({ error: 'This rental can no longer be cancelled.' }); }
      if (String(d.status) !== '200') return res.status(400).json({ error: d.message || 'This rental can no longer be cancelled.' });
      claimRefund(o.id, 'cancelled', 'Rental cancellation refund');
      res.json({ ok: true, order: safeRental(db.getSmsOrderById(o.id)!) });
    } catch (e) { fail(res, e); }
  });

  // ===== Admin
  const cfgOut = () => {
    const c = smsConfig();
    return {
      configured: !!c.apiKey, keyHint: c.apiKey ? '••••' + c.apiKey.slice(-4) : '', baseUrl: c.baseUrl,
      enabled: c.enabled, emailEnabled: c.emailEnabled, rentalEnabled: c.rentalEnabled,
      markupNgn: c.markupNgn, markupPercent: c.markupPercent, emailMarkupNgn: c.emailMarkupNgn, emailMarkupPercent: c.emailMarkupPercent,
      rentalMarkupNgn: c.rentalMarkupNgn, rentalMarkupPercent: c.rentalMarkupPercent,
      overrides: c.overrides, emailDomains1: c.emailDomains1, emailSites: c.emailSites
    };
  };
  app.get('/api/admin/sms/status', requireAdmin, (_req, res) => { res.json(cfgOut()); });
  app.get('/api/admin/sms/orders', requireAdmin, (_req, res) => {
    res.json(db.getSmsOrders().slice(0, 120).map(o => ({
      id: o.id, userId: o.userId, customer: db.getUserById(o.userId)?.email || o.userId, type: o.kind === 'perservice' ? 'rental' : o.kind,
      service: o.kind === 'email' ? 'Temp Email ' + (o.serviceName || '') : o.kind === 'number' ? o.serviceName || '' : 'Rental ' + (o.serviceName || ''),
      number: o.kind === 'email' ? o.email || '' : o.phone || '', price: o.price, status: o.status, lastError: o.lastError || '', refunded: o.refunded,
      providerCost: o.providerCost || 0, createdAt: o.createdAt,
      canRefund: o.debited && !o.refunded && !o.sms && !o.code && !((o.smsCount || 0) > 0) && o.status !== 'received'
    })));
  });
  app.put('/api/admin/sms/config', requireAdmin, (req, res) => {
    const b = req.body || {}; const cur = ((db.getSettings() as any).smsCool || {}) as Partial<SmsCoolConfig>;
    const next: Partial<SmsCoolConfig> = { ...cur };
    for (const f of ['enabled', 'emailEnabled', 'rentalEnabled'] as const) if (typeof b[f] === 'boolean') next[f] = b[f];
    for (const [f, max] of [['markupNgn', 1e6], ['emailMarkupNgn', 1e6], ['rentalMarkupNgn', 1e6], ['markupPercent', 1000], ['emailMarkupPercent', 1000], ['rentalMarkupPercent', 1000]] as const) {
      if (b[f] !== undefined && b[f] !== null && b[f] !== '') { const n = Number(b[f]); if (!Number.isFinite(n) || n < 0 || n > max) return res.status(400).json({ error: `${f} is out of range.` }); (next as any)[f] = n; }
    }
    if (Array.isArray(b.overrides)) {
      const out: SmsCoolConfig['overrides'] = [];
      for (const o of b.overrides.slice(0, 500)) {
        const kind = String(o.kind || ''); const name = String(o.name || '').trim().slice(0, 80); const price = Number(o.price);
        if (!['num', 'email', 'rental'].includes(kind) || !name || !Number.isFinite(price) || price <= 0 || price > 1e7) return res.status(400).json({ error: 'Each fixed price needs a type, a name and a price above 0.' });
        out.push({ kind: kind as Kind, name, country: String(o.country || '').trim().slice(0, 10), price: round2(price) });
      }
      next.overrides = out;
    }
    if (Array.isArray(b.emailDomains1)) next.emailDomains1 = b.emailDomains1.map((x: unknown) => String(x).toLowerCase().trim()).filter((x: string) => HOST_RE.test(x)).slice(0, 30);
    if (Array.isArray(b.emailSites)) next.emailSites = b.emailSites.map((x: unknown) => String(x).toLowerCase().trim()).filter((x: string) => HOST_RE.test(x)).slice(0, 60);
    if (typeof b.apiKey === 'string' && b.apiKey.trim()) next.apiKey = b.apiKey.trim();
    if (typeof b.baseUrl === 'string' && b.baseUrl.trim()) {
      try { const u = new URL(b.baseUrl.trim()); if (u.protocol === 'https:' && u.hostname === 'sms-cool.com') next.baseUrl = b.baseUrl.trim().replace(/\/+$/, ''); } catch { /* keep the official address */ }
    }
    db.updateSettings({ smsCool: next } as any); cache.clear();
    audit(req, 'SMS_COOL_CONFIG', undefined, 'SMS-Cool settings changed');
    res.json({ ok: true, ...cfgOut() });
  });
  app.get('/api/admin/sms/balance', requireAdmin, async (_req, res) => {
    try { const d = await call('/balance'); const usd = Number(d.balance) || 0; res.json({ balance: Math.round(usd * rate()), balanceUsd: usd }); } catch (e) { fail(res, e); }
  });
  /** Browse the provider's catalogue (servers, countries, services) so exact prices can be set. */
  app.get('/api/admin/sms/browse', requireAdmin, async (req, res) => {
    try {
      const sv = req.query.server ? await okServer(req.query.server) : 0; const country = String(req.query.country || '');
      if (!sv) return res.json({ servers: await serverList() });
      if (!/^\d{1,6}$/.test(country)) return res.json({ countries: (await countriesFor(sv)).map(c => ({ id: c.id, name: c.name })) });
      const cfg = smsConfig();
      res.json({ services: (await servicesFor(sv, country, true)).map(x => { const p = sell(cfg, 'num', x.usd, { name: x.name, country }); return { id: x.id, name: x.name, usd: x.usd, costNgn: p.cost, sellPrice: p.price, override: p.override }; }) });
    } catch (e) { fail(res, e); }
  });
  app.post('/api/admin/sms/orders/:id/refund', requireAdmin, (req, res) => {
    const o = db.getSmsOrderById(String(req.params.id));
    if (!o) return res.status(404).json({ error: 'Order not found.' });
    if (!o.debited) return res.status(400).json({ error: 'This order was not charged.' });
    if (o.refunded) return res.status(400).json({ error: 'This order has already been refunded.' });
    if (o.sms || o.code || o.status === 'received' || (o.smsCount || 0) > 0) return res.status(400).json({ error: 'A code or message was delivered for this order, so it cannot be refunded here.' });
    const r = claimRefund(o.id, 'refunded', 'Manual refund by admin', 'Refunded manually by admin after provider review.');
    if (!r) return res.status(409).json({ error: 'This order was already processed.' });
    audit(req, 'SMS_COOL_REFUND', { type: 'sms-order', id: o.id }, `₦${o.price}`);
    res.json({ ok: true, refunded: o.price });
  });

  // ===== Safety net: finish or refund orders even if the customer closes the page
  let sweeping = false;
  setInterval(async () => {
    if (sweeping || !configured()) return; sweeping = true;
    try {
      const now = Date.now(); const oldest = now - 6 * 3600_000;
      for (const o of db.getSmsOrders().filter(x => x.kind === 'number' && ['waiting', 'pending'].includes(x.status) && x.supplierOrderId && x.createdAt < now - 22 * 60_000 && x.createdAt > oldest).slice(0, 30)) await syncNumber(o).catch(() => {});
      for (const o of db.getSmsOrders().filter(x => x.kind === 'email' && x.status === 'active' && x.emailId && x.createdAt < now - 25 * 60_000 && x.createdAt > oldest).slice(0, 30)) await syncEmail(o).catch(() => {});
    } catch { /* never crash the server */ } finally { sweeping = false; }
  }, 90_000).unref?.();

  // keep the first lists warm so pages open instantly
  const prewarm = async () => {
    if (!configured()) return;
    try { const sv = await serverList(); await Promise.allSettled(sv.map((x: any) => countriesFor(x.server_number))); } catch { /* ignore */ }
    try { await rentalCountries(); } catch { /* ignore */ }
  };
  setTimeout(() => { prewarm(); setInterval(prewarm, 4 * 60_000).unref?.(); }, 5000).unref?.();
}

/**
 * Background sweep: a customer who closes the page must not keep money tied up in a number or email that never got a code.
 * Every 90 seconds, waiting numbers and active emails are checked with the provider; an unanswered order is refunded once.
 */
export function startSmsCoolPoller() {
  let running = false;
  const sweep = async () => {
    if (running || !smsConfig().apiKey) return; running = true;
    try {
      const open = db.getSmsOrders().filter(o => (o.kind === 'number' && o.status === 'waiting') || (o.kind === 'email' && o.status === 'active')).filter(o => Date.now() - o.createdAt > 20_000).slice(0, 30);
      for (const o of open) { try { await (o.kind === 'number' ? syncNumber(o) : syncEmail(o)); } catch { /* try again next sweep */ } }
    } finally { running = false; }
  };
  setInterval(() => { sweep().catch(() => {}); }, 90_000).unref?.();

  // Fast expiry loop: refund numbers within seconds of their 20 minutes running out.
  let expiring = false;
  setInterval(async () => {
    if (expiring || !smsConfig().apiKey) return; expiring = true;
    try {
      const now = Date.now();
      const due = db.getSmsOrders().filter(o => o.kind === 'number' && ['waiting', 'pending'].includes(o.status) && !!o.supplierOrderId && !o.refunded && !o.sms && numberExpiry(o) <= now).slice(0, 20);
      for (const o of due) { try { await expireNumber(o); } catch { /* next round */ } }
    } finally { expiring = false; }
  }, 5_000).unref?.();
}
