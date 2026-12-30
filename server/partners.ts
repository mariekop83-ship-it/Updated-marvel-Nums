/**
 * Partner program
 *  1. Reseller program: approved resellers get a branded store on their own subdomain (name.yourdomain.com).
 *     Customers who sign up on that store stay with the reseller for good, and the reseller earns a commission on
 *     everything those customers buy. Earnings unlock after a hold period (so refunds can be reversed) and are paid out
 *     by the admin on payout days.
 *  2. API program: any signed-in customer can create live and sandbox API keys and buy through /api/v1.
 *
 * Everything is stored in the generic "extras" collection (types partner_reseller, partner_earning, partner_payout,
 * partner_apikey) and in the extras config "partner", so there are no database changes.
 */
import type { Express, Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import { db, ExtraDoc, Transaction, User } from './db.js';
import { Deps, newId, round2, cleanText, notify, alertAdmin, authUser } from './addons.js';
import { signToken, hashOneTimeToken, rateLimit } from './security.js';
import { sendEmail, BRAND } from './mailer.js';
import { registerApiV1 } from './apiV1.js';

// ------------------------------------------------------------------ settings
export const PARTNER_DEFAULTS = {
  resellerEnabled: true,
  apiEnabled: true,
  /** Default commission in percent on everything a reseller's customers buy */
  commissionPct: 10,
  /** Earnings stay locked this long after a sale so a refund can still reverse them */
  holdHours: 24,
  /** Smallest payout a reseller can request (naira) */
  minPayout: 2000,
  /** Text shown to resellers, for example "Monday and Friday" */
  payoutDays: 'Monday and Friday',
  /** Your main domain, for example klslogs.org. Stores live at name.<baseDomain>. */
  baseDomain: ''
};
export type PartnerSettings = typeof PARTNER_DEFAULTS;

export function partnerSettings(): PartnerSettings {
  const c = db.getExtraConfig<PartnerSettings>('partner', PARTNER_DEFAULTS);
  if (!c.baseDomain) c.baseDomain = cleanDomain(process.env.PARTNER_BASE_DOMAIN || '');
  return c;
}
/** What the website should show. Off means hidden everywhere and refused by the server. */
export const partnerFlags = () => { const c = partnerSettings(); return { reseller: !!c.resellerEnabled, api: !!c.apiEnabled }; };
const publicSettings = () => { const c = partnerSettings(); return { resellerEnabled: c.resellerEnabled, apiEnabled: c.apiEnabled, commissionPct: c.commissionPct, holdHours: c.holdHours, minPayout: c.minPayout, payoutDays: c.payoutDays, baseDomain: c.baseDomain }; };

function cleanDomain(raw: string): string {
  const v = String(raw || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/^www\./, '').split(/[/?#:]/)[0];
  return /^(localhost|[a-z0-9-]+(\.[a-z0-9-]+)+)$/.test(v) ? v : '';
}

// ------------------------------------------------------------------ records
export type ResellerStatus = 'pending' | 'approved' | 'rejected' | 'suspended';
export interface Reseller extends ExtraDoc {
  type: 'partner_reseller';
  userId: string;
  username: string;
  brandName: string;
  color: string;
  whatsapp: string;
  telegram: string;
  pitch: string;
  status: ResellerStatus;
  rejectReason: string;
  /** Overrides the default commission for this reseller (percent). null/undefined = use the default. */
  commissionPct?: number | null;
  bankName: string;
  accountName: string;
  accountNumber: string;
  approvedAt: number | null;
}
export interface Earning extends ExtraDoc {
  type: 'partner_earning';
  /** The reseller's owner (so extraList can filter by it) */
  userId: string;
  resellerId: string;
  customerId: string;
  customerName: string;
  txId: string;
  refId: string;
  saleAmount: number;
  amount: number;
  pct: number;
  description: string;
  /** held: waiting out the hold period. in_payout: part of a payout request. paid. reversed: the sale was refunded. */
  status: 'held' | 'in_payout' | 'paid' | 'reversed';
  unlockAt: number;
  payoutId?: string;
  note?: string;
}
export interface Payout extends ExtraDoc {
  type: 'partner_payout';
  userId: string;
  resellerId: string;
  amount: number;
  bankName: string;
  accountName: string;
  accountNumber: string;
  status: 'requested' | 'paid' | 'rejected';
  earningIds: string[];
  note: string;
  decidedAt: number | null;
}
export interface ApiKey extends ExtraDoc {
  type: 'partner_apikey';
  userId: string;
  name: string;
  mode: 'live' | 'sandbox';
  hash: string;
  prefix: string;
  last4: string;
  lastUsedAt: number | null;
  revoked: boolean;
}

const resellers = () => db.extraList<Reseller>('partner_reseller');
const resellerById = (id?: string) => { const r = id ? db.extraGet<Reseller>(id) : undefined; return r && r.type === 'partner_reseller' ? r : undefined; };
const resellerOf = (userId: string) => resellers().find(r => r.userId === userId);
const resellerByName = (u: string) => resellers().find(r => r.username === u && r.status !== 'rejected');

const RESERVED = new Set(['www', 'app', 'api', 'admin', 'administrator', 'mail', 'email', 'smtp', 'ftp', 'support', 'help', 'staff', 'staff-portal', 'panel', 'static', 'cdn', 'assets', 'status', 'docs', 'dashboard', 'login', 'signup', 'store', 'shop', 'partner', 'partners', 'reseller', 'resellers', 'test', 'dev', 'demo', 'billing', 'pay', 'payments', 'root', 'ns1', 'ns2', 'webmail']);
const USERNAME_RE = /^[a-z0-9](?:[a-z0-9-]{1,18}[a-z0-9])$/;
const COLOR_RE = /^#[0-9a-fA-F]{6}$/;

const commissionFor = (r: Reseller) => {
  const own = Number(r.commissionPct);
  return r.commissionPct !== null && r.commissionPct !== undefined && Number.isFinite(own) && own >= 0 ? own : partnerSettings().commissionPct;
};

/** What the browser is allowed to know about a store. */
const storePublic = (r: Reseller) => ({ username: r.username, brandName: r.brandName, color: r.color, whatsapp: r.whatsapp, telegram: r.telegram });

function storeUrl(r: Reseller, req?: Request): string | null {
  const base = partnerSettings().baseDomain;
  if (!base) return null;
  const proto = base === 'localhost' ? 'http' : 'https';
  const port = base === 'localhost' && req ? (req.get('host') || '').match(/:\d+$/)?.[0] || '' : '';
  return `${proto}://${r.username}.${base}${port}`;
}

// ------------------------------------------------------------------ money
function totalsFor(userId: string) {
  const now = Date.now();
  let held = 0, available = 0, inPayout = 0, paid = 0, reversed = 0;
  for (const e of db.extraList<Earning>('partner_earning', userId)) {
    if (e.status === 'held') { if (e.unlockAt <= now) available += e.amount; else held += e.amount; }
    else if (e.status === 'in_payout') inPayout += e.amount;
    else if (e.status === 'paid') paid += e.amount;
    else if (e.status === 'reversed') reversed += e.amount;
  }
  return { held: round2(held), available: round2(available), inPayout: round2(inPayout), paid: round2(paid), reversed: round2(reversed), lifetime: round2(held + available + inPayout + paid) };
}

const maskName = (name: string) => {
  const parts = String(name || 'Customer').trim().split(/\s+/);
  return parts[0].slice(0, 20) + (parts[1] ? ' ' + parts[1][0].toUpperCase() + '.' : '');
};

/** Called for every wallet transaction: pays commission on purchases and takes it back on refunds. */
function onTransaction(tx: Transaction) {
  if (tx.type !== 'PURCHASE' && tx.type !== 'REFUND') return;
  const amount = Number(tx.amount);
  if (!(amount > 0)) return;
  const customer = db.getUserById(tx.userId);
  if (!customer?.referredBy) return;
  const reseller = resellerById(customer.referredBy);
  if (!reseller) return;
  const now = Date.now();

  if (tx.type === 'PURCHASE') {
    if (!partnerSettings().resellerEnabled || reseller.status !== 'approved' || reseller.userId === customer.id) return;
    if (db.extraList<Earning>('partner_earning', reseller.userId).some(e => e.txId === tx.id)) return;
    const pct = commissionFor(reseller);
    const earn = round2(amount * pct / 100);
    if (earn <= 0) return;
    db.extraAdd<Earning>({
      id: newId('pe'), type: 'partner_earning', userId: reseller.userId, resellerId: reseller.id, customerId: customer.id, customerName: maskName(customer.name),
      txId: tx.id, refId: String(tx.referenceId || ''), saleAmount: amount, amount: earn, pct, description: String(tx.description || '').slice(0, 160),
      status: 'held', unlockAt: now + partnerSettings().holdHours * 3_600_000, createdAt: now
    });
    return;
  }

  // REFUND: find the earning that belongs to the refunded sale
  const mine = db.extraList<Earning>('partner_earning', reseller.userId).filter(e => e.customerId === customer.id && e.amount > 0 && e.status !== 'reversed' && !e.note?.startsWith('refunded'));
  const ref = String(tx.referenceId || '');
  const match = (ref && mine.find(e => e.refId === ref)) || mine.find(e => Math.abs(e.saleAmount - amount) < 0.01);
  if (!match) return;
  const portion = Math.min(1, amount / match.saleAmount);
  const back = round2(match.amount * portion);
  if (match.status === 'held') {
    if (portion >= 0.999) db.extraUpdate<Earning>(match.id, { status: 'reversed', note: 'refunded' });
    else db.extraUpdate<Earning>(match.id, { amount: round2(match.amount - back), note: 'refunded partly' });
  } else {
    // Already in a payout or paid: take it back from future earnings instead
    db.extraAdd<Earning>({
      id: newId('pe'), type: 'partner_earning', userId: reseller.userId, resellerId: reseller.id, customerId: customer.id, customerName: match.customerName,
      txId: tx.id, refId: ref, saleAmount: -amount, amount: -back, pct: match.pct, description: 'Refund taken back: ' + match.description.slice(0, 120),
      status: 'held', unlockAt: now, createdAt: now
    });
    db.extraUpdate<Earning>(match.id, { note: 'refunded' });
  }
}

// ------------------------------------------------------------------ stores (subdomains)
/** Returns the subdomain label when the request is for name.<baseDomain>, otherwise null. */
function storeLabel(req: Request): string | null {
  const base = partnerSettings().baseDomain;
  if (!base) return null;
  const host = String(req.hostname || '').toLowerCase();
  if (!host.endsWith('.' + base)) return null;
  const label = host.slice(0, -(base.length + 1));
  if (!label || label.includes('.') || label === 'www') return null;
  return label;
}

const inactivePage = (label: string, base: string, paused = false) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>Store not active</title>
<style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#f3f5f9;font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;color:#0b1426;padding:24px}main{max-width:460px;background:#fff;border-radius:20px;padding:32px;box-shadow:0 10px 40px rgba(15,23,42,.08);text-align:center}h1{font-size:20px;margin:0 0 10px}p{color:#55627a;line-height:1.55;margin:0 0 20px;font-size:15px}a{display:inline-block;background:#2563eb;color:#fff;text-decoration:none;padding:12px 22px;border-radius:12px;font-weight:700;font-size:14px}</style></head>
<body><main><h1>${label.replace(/[^a-z0-9.-]/g, '')}.${base} is ${paused ? 'not available right now' : 'not an active store'}</h1><p>${paused ? 'This store is paused. Please check back later.' : 'Stores only go live after an application is approved. Want your own? Apply for free.'}</p>${paused ? '' : `<a href="https://${base}/partner">Become a reseller</a>`}</main></body></html>`;

/** Put this early in the server. It recognises reseller subdomains and shows a friendly page for unknown ones. */
export function partnerStoreMiddleware(req: Request, res: Response, next: NextFunction) {
  const label = storeLabel(req);
  if (!label) return next();
  const on = partnerSettings().resellerEnabled;
  const r = on ? resellerByName(label) : undefined;
  if (r && r.status === 'approved') { (req as any).store = r; return next(); }
  if (req.path.startsWith('/api/')) return res.status(404).json({ error: 'This store is not active.' });
  return res.status(404).type('html').send(inactivePage(label, partnerSettings().baseDomain, !on));
}

/** For /api/config: the branding of the store this visitor is on (null on the main site). */
export function storeInfo(req: Request) {
  const r = (req as any).store as Reseller | undefined;
  return r ? storePublic(r) : null;
}

/** Used at sign-up: customers who join through a store stay with that reseller. */
export function referralFields(req: Request): { referredBy?: string; referredAt?: number } {
  const r = (req as any).store as Reseller | undefined;
  return r ? { referredBy: r.id, referredAt: Date.now() } : {};
}

// ------------------------------------------------------------------ API keys
const keyShape = (k: ApiKey) => ({ id: k.id, name: k.name, mode: k.mode, preview: `${k.prefix}…${k.last4}`, createdAt: k.createdAt, lastUsedAt: k.lastUsedAt });
const activeKeys = (userId: string) => db.extraList<ApiKey>('partner_apikey', userId).filter(k => !k.revoked);
const MAX_KEYS = 5;

function findKey(raw: string): ApiKey | undefined {
  if (!/^mnk_(live|sandbox)_[A-Za-z0-9_-]{20,}$/.test(raw)) return undefined;
  const h = hashOneTimeToken(raw);
  return db.extraList<ApiKey>('partner_apikey').find(k => !k.revoked && k.hash === h);
}

const apiError = (res: Response, status: number, code: string, message: string) => res.status(status).json({ ok: false, error: { code, message } });

function requireApiKey(req: Request, res: Response, next: NextFunction) {
  if (!partnerSettings().apiEnabled) return apiError(res, 503, 'api_disabled', 'The API is switched off right now.');
  const auth = String(req.headers.authorization || '');
  const raw = (auth.startsWith('Bearer ') ? auth.slice(7) : String(req.headers['x-api-key'] || '')).trim();
  if (!raw) return apiError(res, 401, 'missing_key', 'Send your API key as "Authorization: Bearer YOUR_KEY".');
  const key = findKey(raw);
  if (!key) return apiError(res, 401, 'invalid_key', 'This API key is not valid or was revoked.');
  const user = db.getUserById(key.userId);
  if (!user || user.isBanned || user.isSuspended) return apiError(res, 403, 'account_blocked', 'This account cannot use the API.');
  if (Date.now() - (key.lastUsedAt || 0) > 60_000) db.extraUpdate<ApiKey>(key.id, { lastUsedAt: Date.now() });
  (req as any).apiKey = key; (req as any).user = user;
  next();
}

/** Calls the normal customer routes as the key's owner, so the API behaves exactly like the website (same stock, balance and refund rules). */
async function asUser(req: Request, method: 'GET' | 'POST', path: string, body?: unknown): Promise<{ status: number; json: any }> {
  const user = (req as any).user as User;
  const token = signToken(user.id, 'user', 90);
  const r = await fetch(`http://127.0.0.1:${Number(process.env.PORT) || 3000}${path}`, {
    method,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', 'X-Forwarded-For': String(req.ip || '127.0.0.1') },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(90_000)
  });
  const json = await r.json().catch(() => ({}));
  return { status: r.status, json };
}

const SANDBOX_CATALOG = [
  { source: 'sandbox', label: 'Sandbox', categories: [
    { category: 'Test accounts', products: [
      { id: 'sbx-1', name: 'Sandbox account (instant)', price: 1500, stock: 100, in_stock: true },
      { id: 'sbx-2', name: 'Sandbox account (aged)', price: 2500, stock: 10, in_stock: true },
      { id: 'sbx-3', name: 'Sandbox out-of-stock item', price: 900, stock: 0, in_stock: false }
    ] }
  ] }
];

// ------------------------------------------------------------------ routes
export function registerPartnerRoutes(app: Express, { requireAuth, requireAdmin, audit }: Deps) {
  db.onTransaction(onTransaction);

  const applyLimiter = rateLimit({ windowMs: 60 * 60_000, max: 12, message: 'Too many attempts. Please try again later.' });
  const keyLimiter = rateLimit({ windowMs: 60 * 60_000, max: 30, message: 'Too many attempts. Please try again later.' });

  // ---------- public
  app.get('/api/partner/public', (_req, res) => res.json({ settings: publicSettings() }));
  app.get('/api/partner/check-username', (req, res) => {
    const u = String(req.query.u || '').trim().toLowerCase();
    if (!USERNAME_RE.test(u)) return res.json({ ok: false, reason: 'Use 3 to 20 letters, numbers or hyphens. It cannot start or end with a hyphen.' });
    if (RESERVED.has(u) || resellerByName(u)) return res.json({ ok: false, reason: 'This name is taken. Try another.' });
    res.json({ ok: true });
  });

  // ---------- reseller (signed-in customer)
  // When the admin switches a program off it stops working for everyone, including people who already have access.
  const resellerOn: any = (_req: Request, res: Response, next: NextFunction) => partnerSettings().resellerEnabled ? next() : res.status(403).json({ error: 'The partner program is switched off right now.' });
  const apiOn: any = (_req: Request, res: Response, next: NextFunction) => partnerSettings().apiEnabled ? next() : res.status(403).json({ error: 'The API is switched off right now.' });
  const earningView = (e: Earning) => ({
    id: e.id, customerName: e.customerName, description: e.description, saleAmount: e.saleAmount, amount: e.amount, pct: e.pct,
    status: e.status === 'held' && e.unlockAt <= Date.now() ? 'available' : e.status, unlockAt: e.unlockAt, createdAt: e.createdAt
  });
  const payoutView = (p: Payout) => ({ id: p.id, amount: p.amount, status: p.status, bankName: p.bankName, accountName: p.accountName, accountNumber: p.accountNumber, note: p.note, createdAt: p.createdAt, decidedAt: p.decidedAt });

  app.get('/api/partner/me', requireAuth, resellerOn, (req, res) => {
    const user = authUser(req);
    const r = resellerOf(user.id);
    if (!r) return res.json({ settings: publicSettings(), reseller: null });
    const customers = db.getUsers().filter(u => u.referredBy === r.id);
    const earnings = db.extraList<Earning>('partner_earning', user.id);
    const spend = new Map<string, number>();
    for (const e of earnings) if (e.status !== 'reversed') spend.set(e.customerId, (spend.get(e.customerId) || 0) + e.saleAmount);
    res.json({
      settings: publicSettings(),
      reseller: {
        id: r.id, status: r.status, username: r.username, brandName: r.brandName, color: r.color, whatsapp: r.whatsapp, telegram: r.telegram, pitch: r.pitch,
        rejectReason: r.rejectReason, commissionPct: commissionFor(r), bankName: r.bankName, accountName: r.accountName, accountNumber: r.accountNumber,
        storeUrl: r.status === 'approved' ? storeUrl(r, req) : null, createdAt: r.createdAt, approvedAt: r.approvedAt
      },
      totals: totalsFor(user.id),
      customerCount: customers.length,
      customers: customers.sort((a, b) => b.createdAt - a.createdAt).slice(0, 100).map(c => ({ name: maskName(c.name), joinedAt: c.createdAt, spent: round2(spend.get(c.id) || 0) })),
      earnings: earnings.slice(0, 100).map(earningView),
      payouts: db.extraList<Payout>('partner_payout', user.id).slice(0, 50).map(payoutView)
    });
  });

  app.post('/api/partner/apply', requireAuth, resellerOn, applyLimiter, (req, res) => {
    if (!partnerSettings().resellerEnabled) return res.status(400).json({ error: 'The reseller program is not taking applications right now.' });
    const user = authUser(req);
    const b = req.body || {};
    const username = cleanText(b.username, 30).toLowerCase();
    const brandName = cleanText(b.brandName, 30);
    const color = COLOR_RE.test(String(b.color || '')) ? String(b.color).toLowerCase() : '#2563eb';
    const whatsapp = String(b.whatsapp || '').replace(/[\s\-()]/g, '');
    const telegram = cleanText(b.telegram, 40).replace(/^@/, '').replace(/^https?:\/\/t\.me\//i, '');
    const pitch = cleanText(b.pitch, 500);
    if (!USERNAME_RE.test(username)) return res.status(400).json({ error: 'Choose a username of 3 to 20 letters, numbers or hyphens. It cannot start or end with a hyphen.' });
    if (RESERVED.has(username)) return res.status(400).json({ error: 'This name is not available. Please choose another.' });
    if (brandName.length < 2) return res.status(400).json({ error: 'Enter the brand name your customers will see (2 to 30 characters).' });
    if (!/^\+?\d{8,15}$/.test(whatsapp)) return res.status(400).json({ error: 'Enter a valid WhatsApp number with the country code, for example +2348012345678.' });
    if (telegram && !/^[A-Za-z0-9_]{3,32}$/.test(telegram)) return res.status(400).json({ error: 'Enter your Telegram username without spaces, for example bisilogs.' });
    const existing = resellerOf(user.id);
    if (existing && existing.status !== 'rejected') return res.status(400).json({ error: 'You already have a reseller application.' });
    const clash = resellers().find(r => r.username === username && r.status !== 'rejected' && r.id !== existing?.id);
    if (clash) return res.status(400).json({ error: 'This username is already taken. Please choose another.' });
    const data = { username, brandName, color, whatsapp, telegram, pitch, status: 'pending' as ResellerStatus, rejectReason: '' };
    if (existing) db.extraUpdate<Reseller>(existing.id, data);
    else db.extraAdd<Reseller>({ id: newId('rs'), type: 'partner_reseller', userId: user.id, bankName: '', accountName: '', accountNumber: '', approvedAt: null, commissionPct: null, createdAt: Date.now(), ...data });
    void alertAdmin(`New reseller application\n${brandName} (${username}.${partnerSettings().baseDomain || 'your-domain'})\n${user.name} - ${user.email}\nWhatsApp ${whatsapp}`);
    res.json({ ok: true });
  });

  app.put('/api/partner/store', requireAuth, resellerOn, (req, res) => {
    const r = resellerOf(authUser(req).id);
    if (!r || r.status === 'rejected') return res.status(404).json({ error: 'You do not have a reseller store.' });
    const b = req.body || {};
    const patch: Partial<Reseller> = {};
    if (b.brandName !== undefined) { const v = cleanText(b.brandName, 30); if (v.length < 2) return res.status(400).json({ error: 'Enter a brand name (2 to 30 characters).' }); patch.brandName = v; }
    if (b.color !== undefined) { if (!COLOR_RE.test(String(b.color))) return res.status(400).json({ error: 'Choose a valid colour.' }); patch.color = String(b.color).toLowerCase(); }
    if (b.whatsapp !== undefined) { const v = String(b.whatsapp).replace(/[\s\-()]/g, ''); if (!/^\+?\d{8,15}$/.test(v)) return res.status(400).json({ error: 'Enter a valid WhatsApp number with the country code.' }); patch.whatsapp = v; }
    if (b.telegram !== undefined) { const v = cleanText(b.telegram, 40).replace(/^@/, ''); if (v && !/^[A-Za-z0-9_]{3,32}$/.test(v)) return res.status(400).json({ error: 'Enter your Telegram username without spaces.' }); patch.telegram = v; }
    db.extraUpdate<Reseller>(r.id, patch);
    res.json({ ok: true });
  });

  app.post('/api/partner/payout', requireAuth, resellerOn, (req, res) => {
    const user = authUser(req);
    const r = resellerOf(user.id);
    if (!r || r.status !== 'approved') return res.status(400).json({ error: 'Only approved resellers can request a payout.' });
    const b = req.body || {};
    const bankName = cleanText(b.bankName ?? r.bankName, 60), accountName = cleanText(b.accountName ?? r.accountName, 80), accountNumber = String(b.accountNumber ?? r.accountNumber).replace(/\s/g, '');
    if (!bankName || !accountName || !/^\d{10}$/.test(accountNumber)) return res.status(400).json({ error: 'Enter your bank name, the account name and your 10-digit account number.' });
    const now = Date.now();
    const ready = db.extraList<Earning>('partner_earning', user.id).filter(e => e.status === 'held' && e.unlockAt <= now);
    const total = round2(ready.reduce((s, e) => s + e.amount, 0));
    const min = partnerSettings().minPayout;
    if (total < min) return res.status(400).json({ error: `You can request a payout from ₦${min.toLocaleString()}. You have ₦${Math.max(0, total).toLocaleString()} ready.` });
    const payout: Payout = { id: newId('po'), type: 'partner_payout', userId: user.id, resellerId: r.id, amount: total, bankName, accountName, accountNumber, status: 'requested', earningIds: ready.map(e => e.id), note: '', decidedAt: null, createdAt: now };
    db.extraAdd(payout);
    for (const e of ready) db.extraUpdate<Earning>(e.id, { status: 'in_payout', payoutId: payout.id });
    db.extraUpdate<Reseller>(r.id, { bankName, accountName, accountNumber });
    void alertAdmin(`Reseller payout request\n${r.brandName} (${r.username})\n₦${total.toLocaleString()} to ${bankName} ${accountNumber} (${accountName})`);
    res.json({ ok: true, payout: payoutView(payout) });
  });

  // ---------- API keys (any signed-in customer)
  app.get('/api/partner/keys', requireAuth, apiOn, (req, res) => res.json({ keys: activeKeys(authUser(req).id).map(keyShape), max: MAX_KEYS, apiEnabled: partnerSettings().apiEnabled }));
  app.post('/api/partner/keys', requireAuth, apiOn, keyLimiter, (req, res) => {
    if (!partnerSettings().apiEnabled) return res.status(400).json({ error: 'The API is not available right now.' });
    const user = authUser(req);
    if (activeKeys(user.id).length >= MAX_KEYS) return res.status(400).json({ error: `You can have up to ${MAX_KEYS} keys. Delete one first.` });
    const mode = req.body?.mode === 'sandbox' ? 'sandbox' : 'live';
    const name = cleanText(req.body?.name, 40) || (mode === 'live' ? 'My app' : 'Testing');
    const prefix = `mnk_${mode}_`;
    const secret = crypto.randomBytes(24).toString('base64url');
    const raw = prefix + secret;
    const k: ApiKey = { id: newId('ak'), type: 'partner_apikey', userId: user.id, name, mode, hash: hashOneTimeToken(raw), prefix: prefix + secret.slice(0, 4), last4: secret.slice(-4), lastUsedAt: null, revoked: false, createdAt: Date.now() };
    db.extraAdd(k);
    res.json({ ok: true, key: raw, info: keyShape(k) }); // the full key is shown only now
  });
  app.delete('/api/partner/keys/:id', requireAuth, apiOn, (req, res) => {
    const k = db.extraGet<ApiKey>(String(req.params.id));
    if (!k || k.type !== 'partner_apikey' || k.userId !== authUser(req).id) return res.status(404).json({ error: 'Key not found.' });
    db.extraUpdate<ApiKey>(k.id, { revoked: true });
    res.json({ ok: true });
  });

  // ---------- public API v1
  const v1 = '/api/v1';
  const sandbox = (req: Request) => ((req as any).apiKey as ApiKey).mode === 'sandbox';
  const idem = new Map<string, { at: number; status: number; body: any }>();
  setInterval(() => { const cut = Date.now() - 10 * 60_000; idem.forEach((v, k) => { if (v.at < cut) idem.delete(k); }); }, 60_000).unref();

  app.get(`${v1}/balance`, requireApiKey, (req, res) => {
    const user = (req as any).user as User;
    res.json({ ok: true, mode: sandbox(req) ? 'sandbox' : 'live', balance: sandbox(req) ? 100000 : round2(user.balance), currency: 'NGN' });
  });

  app.get(`${v1}/products`, requireApiKey, async (req, res) => {
    try {
      const shape = (c: any) => ({ category: c.category, products: (c.products || []).map((p: any) => ({ id: p.id, name: p.name, price: p.price, stock: p.stock ?? null, in_stock: p.inStock ?? p.in_stock ?? true })) });
      if (sandbox(req)) return res.json({ ok: true, mode: 'sandbox', sources: SANDBOX_CATALOG });
      const wanted = String(req.query.source || '');
      const home = await asUser(req, 'GET', '/api/market/home');
      if (home.status !== 200) return apiError(res, 502, 'unavailable', 'The catalog is not available right now. Please try again shortly.');
      const sources = (home.json.sources || []).filter((s: any) => !wanted || s.id === wanted).map((s: any) => ({ source: s.id, label: s.label, categories: (s.categories || []).map(shape) }));
      if (wanted && sources.length === 0) return apiError(res, 404, 'unknown_source', 'This source does not exist.');
      res.json({ ok: true, mode: 'live', sources });
    } catch { apiError(res, 502, 'unavailable', 'The catalog is not available right now. Please try again shortly.'); }
  });

  const orderShape = (o: any) => ({ id: o.id, order_no: o.orderNo, source: o.sourceLabel, product: o.productName, category: o.category, quantity: o.quantity, charge: o.charge, status: String(o.status || '').toLowerCase(), items: o.keys || [], refunded: !!o.refunded, created_at: new Date(o.createdAt).toISOString() });

  app.post(`${v1}/orders`, requireApiKey, async (req, res) => {
    const b = req.body || {};
    const source = String(b.source || ''), productId = String(b.product_id ?? ''), quantity = Number(b.quantity ?? 1);
    if (!source || !productId) return apiError(res, 400, 'invalid_request', 'Send "source" and "product_id".');
    if (!Number.isInteger(quantity) || quantity < 1) return apiError(res, 400, 'invalid_request', '"quantity" must be a whole number of 1 or more.');
    const key = (req as any).apiKey as ApiKey;
    const idemKey = String(req.headers['idempotency-key'] || '').slice(0, 80);
    const idemId = idemKey ? `${key.id}:${idemKey}` : '';
    if (idemId && idem.has(idemId)) { const c = idem.get(idemId)!; return res.status(c.status).json(c.body); }
    const reply = (status: number, body: any) => { if (idemId && status < 500) idem.set(idemId, { at: Date.now(), status, body }); return res.status(status).json(body); };

    if (sandbox(req)) {
      const p = SANDBOX_CATALOG[0].categories[0].products.find(x => x.id === productId);
      if (source !== 'sandbox' || !p) return reply(404, { ok: false, error: { code: 'not_found', message: 'In sandbox, use source "sandbox" and a product id from GET /products.' } });
      if (!p.in_stock) return reply(409, { ok: false, error: { code: 'out_of_stock', message: 'This item is out of stock.' } });
      const items = Array.from({ length: Math.min(quantity, 50) }, (_, i) => `sandbox-account-${i + 1}:${crypto.randomBytes(4).toString('hex')}`);
      return reply(200, { ok: true, mode: 'sandbox', order: { id: 'sbx_' + newId('o'), order_no: 'SBX-' + crypto.randomBytes(3).toString('hex').toUpperCase(), source: 'Sandbox', product: p.name, category: 'Test accounts', quantity: items.length, charge: p.price * items.length, status: 'delivered', items, refunded: false, created_at: new Date().toISOString() }, balance: 100000 - p.price * items.length });
    }
    try {
      const r = await asUser(req, 'POST', '/api/market/buy', { sourceId: source, productId, quantity });
      if (r.status !== 200 || !r.json?.order) {
        const msg = String(r.json?.error || 'This order could not be placed. You were not charged.');
        const code = r.status === 400 && /insufficient/i.test(msg) ? 'insufficient_balance' : r.status === 409 ? 'out_of_stock' : r.status === 404 ? 'not_found' : r.status === 403 ? 'account_restricted' : r.status === 429 ? 'rate_limited' : 'order_failed';
        return reply(r.status >= 400 && r.status < 600 ? r.status : 400, { ok: false, error: { code, message: msg } });
      }
      reply(200, { ok: true, mode: 'live', order: orderShape(r.json.order), balance: r.json.newBalance });
    } catch { apiError(res, 502, 'unavailable', 'The order could not be confirmed. Check GET /orders before trying again.'); }
  });

  app.get(`${v1}/orders`, requireApiKey, (req, res) => {
    if (sandbox(req)) return res.json({ ok: true, mode: 'sandbox', orders: [] });
    const user = (req as any).user as User;
    const limit = Math.min(100, Math.max(1, Number(req.query.limit) || 20));
    res.json({ ok: true, mode: 'live', orders: db.getMarketOrdersByUser(user.id).slice(0, limit).map(orderShape) });
  });
  app.get(`${v1}/orders/:orderNo`, requireApiKey, (req, res) => {
    const no = String(req.params.orderNo);
    if (sandbox(req)) return no.toUpperCase().startsWith('SBX-') ? res.json({ ok: true, mode: 'sandbox', order: { id: 'sbx_' + no, order_no: no.toUpperCase(), source: 'Sandbox', product: 'Sandbox account (instant)', category: 'Test accounts', quantity: 1, charge: 1500, status: 'delivered', items: ['sandbox-account-1'], refunded: false, created_at: new Date().toISOString() } }) : apiError(res, 404, 'not_found', 'Order not found.');
    const user = (req as any).user as User;
    const o = db.getMarketOrderByNo(no);
    if (!o || o.userId !== user.id) return apiError(res, 404, 'not_found', 'Order not found.');
    res.json({ ok: true, mode: 'live', order: orderShape({ ...o, keys: o.status === 'DELIVERED' ? o.keys : [] }) });
  });
  registerApiV1(app, requireApiKey, asUser);
  app.use(v1, (_req, res) => apiError(res, 404, 'not_found', 'This endpoint does not exist. See the API docs.'));

  // ---------- admin
  const resellerAdminView = (r: Reseller) => {
    const owner = db.getUserById(r.userId);
    return {
      id: r.id, status: r.status, username: r.username, brandName: r.brandName, color: r.color, whatsapp: r.whatsapp, telegram: r.telegram, pitch: r.pitch, rejectReason: r.rejectReason,
      commissionPct: r.commissionPct ?? null, effectivePct: commissionFor(r), ownerName: owner?.name || 'Deleted user', ownerEmail: owner?.email || '', createdAt: r.createdAt, approvedAt: r.approvedAt,
      customers: db.getUsers().filter(u => u.referredBy === r.id).length, totals: totalsFor(r.userId), bankName: r.bankName, accountName: r.accountName, accountNumber: r.accountNumber
    };
  };

  app.get('/api/admin/partners', requireAdmin, (_req, res) => {
    const list = resellers();
    res.json({
      settings: partnerSettings(),
      resellers: list.map(resellerAdminView),
      payouts: db.extraList<Payout>('partner_payout').slice(0, 200).map(p => ({ ...payoutView(p), resellerId: p.resellerId, brandName: resellerById(p.resellerId)?.brandName || '', username: resellerById(p.resellerId)?.username || '' })),
      keys: db.extraList<ApiKey>('partner_apikey').filter(k => !k.revoked).slice(0, 300).map(k => ({ ...keyShape(k), ownerEmail: db.getUserById(k.userId)?.email || '' }))
    });
  });

  app.put('/api/admin/partners/settings', requireAdmin, (req, res) => {
    const b = req.body || {};
    const cur = partnerSettings();
    const num = (v: any, min: number, max: number, name: string): number | string => { const n = Number(v); return Number.isFinite(n) && n >= min && n <= max ? n : `${name} must be between ${min} and ${max}.`; };
    const commissionPct = num(b.commissionPct ?? cur.commissionPct, 0, 50, 'Commission'), holdHours = num(b.holdHours ?? cur.holdHours, 0, 720, 'Hold time'), minPayout = num(b.minPayout ?? cur.minPayout, 0, 10_000_000, 'Minimum payout');
    for (const v of [commissionPct, holdHours, minPayout]) if (typeof v === 'string') return res.status(400).json({ error: v });
    const baseRaw = b.baseDomain === undefined ? cur.baseDomain : String(b.baseDomain);
    const baseDomain = baseRaw.trim() ? cleanDomain(baseRaw) : '';
    if (baseRaw.trim() && !baseDomain) return res.status(400).json({ error: 'Enter your main domain only, for example klslogs.org.' });
    db.setExtraConfig('partner', {
      resellerEnabled: b.resellerEnabled === undefined ? cur.resellerEnabled : !!b.resellerEnabled, apiEnabled: b.apiEnabled === undefined ? cur.apiEnabled : !!b.apiEnabled,
      commissionPct, holdHours, minPayout, payoutDays: cleanText(b.payoutDays ?? cur.payoutDays, 60) || cur.payoutDays, baseDomain
    });
    audit(req, 'PARTNER_SETTINGS', { type: 'partner' });
    res.json({ ok: true, settings: partnerSettings() });
  });

  app.post('/api/admin/partners/resellers/:id/:action', requireAdmin, (req, res) => {
    const r = resellerById(String(req.params.id));
    if (!r) return res.status(404).json({ error: 'Reseller not found.' });
    const action = String(req.params.action), b = req.body || {};
    const base = partnerSettings().baseDomain;
    if (action === 'approve' || action === 'reinstate') {
      if (!base) return res.status(400).json({ error: 'Set your main domain in Partner settings first, so the store address can work.' });
      db.extraUpdate<Reseller>(r.id, { status: 'approved', rejectReason: '', approvedAt: r.approvedAt || Date.now() });
      if (action === 'approve') {
        const url = storeUrl(r, req);
        notify(r.userId, 'Your store is live', `${r.brandName} is approved. Your store link: ${url}`, 'SYSTEM');
        const owner = db.getUserById(r.userId);
        if (owner) void sendEmail(owner.email, `Your ${r.brandName} store is live`, `<p>Hi ${cleanText(owner.name, 60)},</p><p>Your reseller application was approved. Your store is live at <a href="${url}">${url}</a>.</p><p>Share the link with your customers. They stay yours for good and you earn ${commissionFor(r)}% on everything they buy.</p><p>${BRAND()}</p>`);
      }
    } else if (action === 'reject') {
      const reason = cleanText(b.reason, 200) || 'Your application was not approved.';
      db.extraUpdate<Reseller>(r.id, { status: 'rejected', rejectReason: reason });
      notify(r.userId, 'Reseller application', reason, 'SYSTEM');
    } else if (action === 'suspend') {
      db.extraUpdate<Reseller>(r.id, { status: 'suspended', rejectReason: cleanText(b.reason, 200) });
    } else if (action === 'commission') {
      const v = b.commissionPct === null || b.commissionPct === '' ? null : Number(b.commissionPct);
      if (v !== null && !(Number.isFinite(v) && v >= 0 && v <= 50)) return res.status(400).json({ error: 'Commission must be between 0 and 50.' });
      db.extraUpdate<Reseller>(r.id, { commissionPct: v });
    } else return res.status(400).json({ error: 'Unknown action.' });
    audit(req, 'PARTNER_' + action.toUpperCase(), { type: 'reseller', id: r.id, label: r.username });
    res.json({ ok: true, reseller: resellerAdminView(resellerById(r.id)!) });
  });

  app.post('/api/admin/partners/payouts/:id/:action', requireAdmin, (req, res) => {
    const p = db.extraGet<Payout>(String(req.params.id));
    if (!p || p.type !== 'partner_payout') return res.status(404).json({ error: 'Payout not found.' });
    if (p.status !== 'requested') return res.status(400).json({ error: 'This payout was already decided.' });
    const action = String(req.params.action), note = cleanText(req.body?.note, 200);
    const now = Date.now();
    if (action === 'paid') {
      for (const id of p.earningIds) db.extraUpdate<Earning>(id, { status: 'paid' });
      db.extraUpdate<Payout>(p.id, { status: 'paid', note, decidedAt: now });
      notify(p.userId, 'Payout sent', `₦${p.amount.toLocaleString()} was sent to your ${p.bankName} account.`, 'SYSTEM');
    } else if (action === 'reject') {
      for (const id of p.earningIds) db.extraUpdate<Earning>(id, { status: 'held', payoutId: undefined });
      db.extraUpdate<Payout>(p.id, { status: 'rejected', note, decidedAt: now });
      notify(p.userId, 'Payout not sent', note || 'Your payout request was declined. The money is back in your earnings.', 'SYSTEM');
    } else return res.status(400).json({ error: 'Unknown action.' });
    audit(req, 'PARTNER_PAYOUT_' + action.toUpperCase(), { type: 'payout', id: p.id, label: `₦${p.amount}` });
    res.json({ ok: true });
  });

  app.delete('/api/admin/partners/keys/:id', requireAdmin, (req, res) => {
    const k = db.extraGet<ApiKey>(String(req.params.id));
    if (!k || k.type !== 'partner_apikey') return res.status(404).json({ error: 'Key not found.' });
    db.extraUpdate<ApiKey>(k.id, { revoked: true });
    audit(req, 'PARTNER_KEY_REVOKED', { type: 'apikey', id: k.id, label: k.name });
    res.json({ ok: true });
  });
}
