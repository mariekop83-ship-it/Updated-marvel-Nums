import { deal } from './perks.js';
import { usdRate } from './addons.js';
import type { Express, Request, Response, NextFunction } from 'express';
import { db, BoostOrder, BoostServerConfig, BoostStatus, User } from './db.js';
import { applyAdjust } from './priceAdjust.js';
import { fixedPrice, tierPrice, featureOn, isPriceServer } from './pricingCore.js';

/**
 * Boosting (social media growth). Every server is a standard SMM panel API: one POST address that takes
 * key + action (services, add, status, refill, cancel, balance). "Boost Server I" is reallysimplesocial.com.
 * To add Boost Server II, fill in its API address and key in the admin panel (Boosting > Server II).
 */
export const BOOST_SERVERS: { id: string; numeral: string; name: string; defaultUrl: string; envKey: string }[] = [
  { id: 'boost1', numeral: 'I', name: 'Boost Server I', defaultUrl: 'https://reallysimplesocial.com/api/v2', envKey: 'BOOST1_API_KEY' },
  { id: 'boost2', numeral: 'II', name: 'Boost Server II', defaultUrl: 'https://vinasmm.com/api/v2', envKey: 'BOOST2_API_KEY' }
];

const DEFAULT_RATE = 1500;
const DEFAULT_MARKUP = 40;
const FINAL: BoostStatus[] = ['COMPLETED', 'PARTIAL', 'CANCELED'];

export function serverConfig(id: string): BoostServerConfig {
  const meta = BOOST_SERVERS.find(s => s.id === id);
  const saved = db.getSettings().boost?.[id];
  return {
    id,
    apiUrl: saved?.apiUrl || meta?.defaultUrl || '',
    apiKey: saved?.apiKey || (meta ? process.env[meta.envKey] || '' : ''),
    enabled: saved?.enabled ?? true,
    rateToNgn: saved?.rateToNgn === 1 ? 1 : usdRate(), // 1 = a naira-priced provider; otherwise the site dollar rate
    markupPercent: saved?.markupPercent !== undefined && saved.markupPercent >= 0 ? saved.markupPercent : DEFAULT_MARKUP,
    hidden: saved?.hidden || [],
    overrides: saved?.overrides || {}
  };
}
export const isConfigured = (id: string) => { const c = serverConfig(id); return !!(c.apiKey && c.apiUrl); };
export const isAvailable = (id: string) => isConfigured(id) && serverConfig(id).enabled && featureOn(id);

export class BoostError extends Error {
  constructor(message: string, public status = 400, /** true when we do not know whether the provider accepted the request */ public ambiguous = false) { super(message); }
}

// ---------------------------------------------------------------- provider calls
async function call(serverId: string, params: Record<string, string>): Promise<any> {
  const cfg = serverConfig(serverId);
  if (!cfg.apiKey || !cfg.apiUrl) throw new BoostError('This boosting server is not set up yet.', 503);
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 25_000);
  let text = '';
  try {
    const r = await fetch(cfg.apiUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
      body: new URLSearchParams({ key: cfg.apiKey, ...params }),
      signal: ctrl.signal
    });
    text = await r.text();
    if (!r.ok && !text.trim().startsWith('{') && !text.trim().startsWith('[')) throw new BoostError(`Provider answered HTTP ${r.status}`, 502, true);
  } catch (e: any) {
    if (e instanceof BoostError) throw e;
    throw new BoostError(e?.name === 'AbortError' ? 'The provider took too long to answer.' : 'Could not reach the provider.', 502, true);
  } finally { clearTimeout(timer); }
  let data: any;
  try { data = JSON.parse(text); } catch { throw new BoostError('The provider sent an answer we could not read.', 502, true); }
  if (data && !Array.isArray(data) && typeof data.error === 'string') throw new BoostError(data.error, 400);
  return data;
}

export interface BoostService {
  id: string; name: string; category: string; type: string; rate: number; min: number; max: number; refill: boolean; cancel: boolean;
}

const cache = new Map<string, { at: number; list: BoostService[] }>();
const CACHE_MS = 5 * 60_000;

export async function fetchServices(serverId: string, force = false): Promise<BoostService[]> {
  const hit = cache.get(serverId);
  if (hit && !force && Date.now() - hit.at < CACHE_MS) return hit.list;
  try {
    const raw = await call(serverId, { action: 'services' });
    if (!Array.isArray(raw)) throw new BoostError('Unexpected service list from the provider.', 502);
    const list: BoostService[] = raw.map((s: any) => ({
      id: String(s.service), name: String(s.name || '').trim(), category: String(s.category || 'Other').trim() || 'Other',
      type: String(s.type || 'Default'), rate: Number(s.rate) || 0, min: Number(s.min) || 0, max: Number(s.max) || 0,
      refill: s.refill === true || s.refill === 'true' || s.refill === 1, cancel: s.cancel === true || s.cancel === 'true' || s.cancel === 1
    })).filter(s => s.id && s.name && s.rate > 0 && s.max >= s.min && s.max > 0);
    cache.set(serverId, { at: Date.now(), list });
    return list;
  } catch (e) {
    if (hit) return hit.list; // keep selling from the last good list if the provider blinks
    throw e;
  }
}

/** Only plain "Default" services can be ordered with just a link and a quantity. */
const orderable = (s: BoostService) => /^default$/i.test(s.type);

const round2 = (n: number) => Math.round(n * 100) / 100;
/** Price order: exact override > admin fixed price > admin price range (on the supplier cost per 1,000) > normal markup. */
function adminPer1000(s: BoostService, c: BoostServerConfig): number | null {
  if (!isPriceServer(c.id)) return null;
  const fx = fixedPrice(c.id, { countryId: '', serviceId: s.id });
  if (fx !== null) return round2(fx);
  const tr = tierPrice(c.id, s.rate * c.rateToNgn, true);
  return tr !== null ? round2(tr) : null;
}
export const per1000 = (s: BoostService, c: BoostServerConfig) => c.overrides?.[s.id] > 0 ? round2(c.overrides[s.id]) : adminPer1000(s, c) ?? round2(applyAdjust(c.id || '', s.rate * c.rateToNgn * (1 + c.markupPercent / 100), { perUnits: 1, decimals: true }));
export const chargeFor = (s: BoostService, c: BoostServerConfig, qty: number) => Math.max(1, Math.ceil(per1000(s, c) * qty / 1000 * 100) / 100);
export const costFor = (s: BoostService, c: BoostServerConfig, qty: number) => round2(s.rate * c.rateToNgn * qty / 1000);

// ---------------------------------------------------------------- status mapping and settling
function mapStatus(s: string): BoostStatus | null {
  const v = s.trim().toLowerCase();
  if (v === 'pending') return 'PENDING';
  if (v === 'in progress' || v === 'processing' || v === 'in_progress') return 'IN_PROGRESS';
  if (v === 'completed') return 'COMPLETED';
  if (v === 'partial') return 'PARTIAL';
  if (['canceled', 'cancelled', 'refunded', 'fail', 'failed'].includes(v)) return 'CANCELED';
  return null;
}

function refundCustomer(order: BoostOrder, amount: number, why: string) {
  const user = db.getUserById(order.userId);
  amount = round2(amount);
  if (!user || amount <= 0) { db.updateBoostOrder(order.id, { refunded: true, refundAmount: 0 }); return 0; }
  const now = Date.now();
  const bal = user.balance + amount;
  db.updateBoostOrder(order.id, { refunded: true, refundAmount: amount });
  db.updateUser(user.id, { balance: bal });
  db.addTransaction({
    id: 'tx_ref_' + now + '_' + Math.random().toString(36).substring(2, 6), userId: user.id, type: 'REFUND', amount, balanceAfter: bal,
    description: `${why} (boost order ${order.orderNo})`, referenceId: order.id, createdAt: now
  });
  db.addNotification({
    id: 'notif_' + now + '_' + Math.random().toString(36).substring(2, 5), userId: user.id, title: 'Boost refund',
    message: `₦${amount.toLocaleString()} for boost order ${order.orderNo} was returned to your wallet.`, type: 'REFUND_COMPLETED', read: false, createdAt: now
  });
  return amount;
}

/** Applies a status from the provider. Safe to run many times: a refund is only ever paid once. */
export function applyProviderStatus(order: BoostOrder, info: { status: string; start_count?: any; remains?: any }) {
  const st = mapStatus(String(info.status || ''));
  if (!st) return;
  const start = info.start_count !== undefined && info.start_count !== '' ? Number(info.start_count) : order.startCount;
  const remains = info.remains !== undefined && info.remains !== '' ? Number(info.remains) : order.remains;
  db.updateBoostOrder(order.id, { status: st, startCount: Number.isFinite(start as number) ? start : null, remains: Number.isFinite(remains as number) ? remains : null });
  const fresh = db.getBoostOrderById(order.id)!;
  if (fresh.refunded) return;
  if (st === 'CANCELED') {
    refundCustomer(fresh, fresh.charge, 'Boost order cancelled');
  } else if (st === 'PARTIAL') {
    const left = Math.min(Math.max(Number(remains) || 0, 0), fresh.quantity);
    refundCustomer(fresh, fresh.charge * (left / fresh.quantity), `Boost order only partly delivered (${left} of ${fresh.quantity} not delivered)`);
  }
}

let syncing = false;
let lastSync = 0;
/** Asks each provider about every order that is still running (up to 100 at a time). */
export async function syncBoostOrders(): Promise<number> {
  if (syncing) return 0;
  syncing = true;
  lastSync = Date.now();
  let changed = 0;
  try {
    for (const server of BOOST_SERVERS) {
      if (!isConfigured(server.id)) continue;
      const open = db.getBoostOrders().filter(o => o.serverId === server.id && o.providerOrderId && (o.status === 'PENDING' || o.status === 'IN_PROGRESS'));
      for (let i = 0; i < open.length; i += 100) {
        const batch = open.slice(i, i + 100);
        try {
          const data = await call(server.id, { action: 'status', orders: batch.map(o => o.providerOrderId).join(',') });
          const map = batch.length === 1 && data && data.status !== undefined ? { [batch[0].providerOrderId]: data } : (data || {});
          for (const o of batch) {
            const info = map[o.providerOrderId];
            if (!info || info.error) continue;
            const before = o.status + '|' + o.remains;
            applyProviderStatus(o, info);
            const after = db.getBoostOrderById(o.id)!;
            if (before !== after.status + '|' + after.remains) changed++;
          }
        } catch (e: any) { console.error(`[boost] status check failed for ${server.id}: ${e.message}`); }
      }
    }
  } finally { syncing = false; }
  return changed;
}
const syncSoon = () => { if (Date.now() - lastSync > 15_000) void syncBoostOrders(); };

let timer: NodeJS.Timeout | null = null;
export function startBoostPoller() {
  if (timer) return;
  timer = setInterval(() => { void syncBoostOrders(); }, 60_000);
  timer.unref?.();
}

// ---------------------------------------------------------------- routes
interface Deps {
  requireAuth: (req: Request, res: Response, next: NextFunction) => any;
  requireAdmin: (req: Request, res: Response, next: NextFunction) => any;
  requireAdminOrBot: (req: Request, res: Response, next: NextFunction) => any;
  audit: (req: Request, action: string, target?: { type?: string; id?: string; label?: string }, details?: string) => void;
}

const validServer = (id: string) => BOOST_SERVERS.some(s => s.id === id);
const LINK_RE = /^(https?:\/\/\S{3,480}|@?[A-Za-z0-9._]{2,60})$/;

function publicOrder(o: BoostOrder) {
  return {
    id: o.id, orderNo: o.orderNo, serverId: o.serverId, serviceId: o.serviceId, serviceName: o.serviceName, category: o.category, link: o.link,
    quantity: o.quantity, charge: o.charge, status: o.status, startCount: o.startCount, remains: o.remains, refillable: o.refillable,
    cancelable: o.cancelable, canRefill: o.refillable && o.status === 'COMPLETED' && !o.refunded && Date.now() - o.lastRefillAt > 24 * 3600_000,
    canCancel: o.cancelable && (o.status === 'PENDING' || o.status === 'IN_PROGRESS') && !o.cancelRequested,
    refunded: o.refunded, refundAmount: o.refundAmount, createdAt: o.createdAt, updatedAt: o.updatedAt
  };
}

/** Provider messages can mention their own balance or account, so customers only see the harmless ones. */
function customerMessage(e: BoostError): string {
  if (/link|url|quantity|minimum|maximum|min\b|max\b|username|private|already/i.test(e.message) && !/balance|fund|credit|key|account/i.test(e.message)) return `The provider could not accept this order: ${e.message}`;
  return 'This service cannot take orders right now. You were not charged. Please try again later or choose another service.';
}

export function registerBoostRoutes(app: Express, deps: Deps) {
  const { requireAuth, requireAdmin, requireAdminOrBot, audit } = deps;

  // ---- customers
  app.get('/api/boost/servers', requireAuth, (_req, res) => {
    res.json({ servers: BOOST_SERVERS.map(s => ({ id: s.id, numeral: s.numeral, name: s.name, available: isAvailable(s.id) })) });
  });

  app.get('/api/boost/:server/services', requireAuth, async (req, res) => {
    const id = req.params.server;
    if (!validServer(id) || !isAvailable(id)) return res.status(404).json({ error: 'This boosting server is not available yet.' });
    try {
      const cfg = serverConfig(id);
      const hidden = new Set(cfg.hidden);
      const groups = new Map<string, any[]>();
      for (const s of (await fetchServices(id)).filter(x => orderable(x) && !hidden.has(x.id))) {
        const arr = groups.get(s.category) || [];
        arr.push({ id: s.id, name: s.name, per1000: per1000(s, cfg), min: s.min, max: s.max, refill: s.refill, cancel: s.cancel });
        groups.set(s.category, arr);
      }
      res.json({ categories: [...groups.entries()].map(([category, services]) => ({ category, services })) });
    } catch (e: any) {
      res.status(e.status || 502).json({ error: 'Boosting is not available right now. Please try again shortly.' });
    }
  });

  app.post('/api/boost/:server/order', requireAuth, async (req, res) => {
    const id = req.params.server;
    if (!validServer(id) || !isAvailable(id)) return res.status(404).json({ error: 'This boosting server is not available yet.' });
    const authUser = (req as any).user as User;
    const link = String(req.body?.link ?? '').trim();
    const qty = Number(req.body?.quantity);
    const serviceId = String(req.body?.serviceId ?? '');
    if (!LINK_RE.test(link)) return res.status(400).json({ error: 'Please paste the full link (starting with https://) or the username.' });
    if (!Number.isInteger(qty) || qty <= 0) return res.status(400).json({ error: 'Please type a whole number for the quantity.' });

    let svc: BoostService | undefined;
    try { svc = (await fetchServices(id)).find(s => s.id === serviceId); }
    catch { return res.status(502).json({ error: 'Boosting is not available right now. Please try again shortly.' }); }
    const cfg = serverConfig(id);
    if (!svc || !orderable(svc) || cfg.hidden.includes(svc.id)) return res.status(404).json({ error: 'This service is no longer available. Please pick another.' });
    if (qty < svc.min || qty > svc.max) return res.status(400).json({ error: `For this service, the quantity must be between ${svc.min.toLocaleString()} and ${svc.max.toLocaleString()}.` });

    // From here until the provider is called nothing waits, so two orders can never spend the same money.
    const user = db.getUserById(authUser.id)!;
    if (user.isRestricted) return res.status(403).json({ error: 'Your account is restricted and cannot order right now. Please contact support.' });
    if (db.getBoostOrdersByUser(user.id).some(o => o.serverId === id && o.serviceId === svc!.id && o.link === link && ['REVIEW', 'PENDING', 'IN_PROGRESS'].includes(o.status))) {
      return res.status(400).json({ error: 'You already have a running order for this link and service. Please wait until it finishes.' });
    }
    const charge = deal(req, res, chargeFor(svc, cfg, qty)); if (charge === null) return;
    const cost = costFor(svc, cfg, qty);
    if (user.balance < charge) {
      return res.status(400).json({ error: `Insufficient wallet balance. This order costs ₦${charge.toLocaleString()} but you have ₦${user.balance.toLocaleString()}. Please fund your wallet.`, requiredAmount: charge, currentBalance: user.balance });
    }
    db.updateUser(user.id, { balance: round2(user.balance - charge) });
    const release = () => { const u = db.getUserById(user.id); if (u) db.updateUser(user.id, { balance: round2(u.balance + charge) }); };

    let providerOrderId = '';
    let status: BoostStatus = 'PENDING';
    let note = '';
    try {
      const r = await call(id, { action: 'add', service: svc.id, link, quantity: String(qty) });
      providerOrderId = r && r.order !== undefined ? String(r.order) : '';
      if (!providerOrderId) throw new BoostError('The provider did not return an order number.', 502, true);
    } catch (e: any) {
      const err = e instanceof BoostError ? e : new BoostError('Unexpected error', 500, true);
      console.error(`[boost] order failed on ${id} (service ${svc.id}): ${err.message}`);
      if (!err.ambiguous) {
        release();
        return res.status(err.status === 503 ? 503 : 400).json({ error: customerMessage(err) });
      }
      // We cannot tell whether the provider took the order, so the money stays held and the admin decides.
      status = 'REVIEW';
      note = `Provider did not confirm: ${err.message}`;
    }

    const now = Date.now();
    const order: BoostOrder = {
      id: 'bst_' + now + '_' + Math.random().toString(36).substring(2, 6), orderNo: db.newOrderNo(), serverId: id, userId: user.id,
      customerName: user.name, customerEmail: user.email, serviceId: svc.id, serviceName: svc.name, category: svc.category, link, quantity: qty,
      charge, cost, providerOrderId, status, startCount: null, remains: null, refillable: svc.refill, cancelable: svc.cancel, refillId: '',
      lastRefillAt: 0, cancelRequested: false, refunded: false, refundAmount: 0, note, createdAt: now, updatedAt: now
    };
    db.addBoostOrder(order);
    const balance = db.getUserById(user.id)!.balance;
    db.addTransaction({
      id: 'tx_pur_' + now + '_' + Math.random().toString(36).substring(2, 6), userId: user.id, type: 'PURCHASE', amount: charge, balanceAfter: balance,
      description: `Boost: ${qty.toLocaleString()} × ${svc.name} (order ${order.orderNo})`, referenceId: order.id, createdAt: now
    });
    db.addNotification({
      id: 'notif_' + now, userId: user.id, title: status === 'REVIEW' ? 'Boost order is being confirmed' : 'Boost order placed',
      message: status === 'REVIEW' ? `Order ${order.orderNo} is being confirmed. If it cannot start, your money will be returned.` : `Order ${order.orderNo} is on its way. Track it under Boosting > History.`,
      type: 'PURCHASE_SUCCESS', read: false, createdAt: now
    });
    res.json({ success: true, newBalance: balance, order: publicOrder(order) });
  });

  app.get('/api/boost/orders', requireAuth, (req, res) => {
    const user = (req as any).user as User;
    syncSoon();
    res.json({ orders: db.getBoostOrdersByUser(user.id).slice(0, 200).map(publicOrder) });
  });

  const mine = (req: Request, res: Response) => {
    const o = db.getBoostOrderById(req.params.id);
    if (!o || o.userId !== ((req as any).user as User).id) { res.status(404).json({ error: 'Order not found.' }); return null; }
    return o;
  };

  app.post('/api/boost/orders/:id/refill', requireAuth, async (req, res) => {
    const o = mine(req, res); if (!o) return;
    if (!o.refillable || o.status !== 'COMPLETED' || o.refunded) return res.status(400).json({ error: 'This order cannot be refilled.' });
    if (Date.now() - o.lastRefillAt < 24 * 3600_000) return res.status(400).json({ error: 'A refill was already requested in the last 24 hours.' });
    try {
      const r = await call(o.serverId, { action: 'refill', order: o.providerOrderId });
      const refillId = r && r.refill !== undefined ? String(r.refill) : '';
      db.updateBoostOrder(o.id, { lastRefillAt: Date.now(), refillId });
      res.json({ success: true, message: 'Refill requested. The provider will top it up shortly.' });
    } catch (e: any) { res.status(400).json({ error: e instanceof BoostError && /refill|day|wait|limit/i.test(e.message) ? e.message : 'The provider could not start a refill right now. Please try again later.' }); }
  });

  app.post('/api/boost/orders/:id/cancel', requireAuth, async (req, res) => {
    const o = mine(req, res); if (!o) return;
    if (!o.cancelable || !(o.status === 'PENDING' || o.status === 'IN_PROGRESS') || o.cancelRequested) return res.status(400).json({ error: 'This order cannot be cancelled.' });
    try {
      const r = await call(o.serverId, { action: 'cancel', orders: o.providerOrderId });
      const row = Array.isArray(r) ? r[0] : r;
      if (row && row.cancel && typeof row.cancel === 'object' && row.cancel.error) throw new BoostError(String(row.cancel.error));
      db.updateBoostOrder(o.id, { cancelRequested: true });
      void syncBoostOrders();
      res.json({ success: true, message: 'Cancel requested. If it goes through, your money is returned to your wallet.' });
    } catch { res.status(400).json({ error: 'The provider could not cancel this order. It may already be too far along.' }); }
  });

  // ---- admin
  const maskKey = (k: string) => (k ? `${k.slice(0, 4)}...${k.slice(-4)}` : 'Not set');
  const serverOr404 = (req: Request, res: Response) => { if (!validServer(req.params.server)) { res.status(404).json({ error: 'Unknown server.' }); return null; } return req.params.server; };

  app.get('/api/admin/boost/servers', requireAdmin, (_req, res) => {
    res.json({ servers: BOOST_SERVERS.map(s => { const c = serverConfig(s.id); return { id: s.id, numeral: s.numeral, name: s.name, apiUrl: c.apiUrl, keyConfigured: !!c.apiKey, keyMasked: maskKey(c.apiKey), enabled: c.enabled, rateToNgn: c.rateToNgn, markupPercent: c.markupPercent, hiddenCount: c.hidden.length, available: isAvailable(s.id) }; }) });
  });

  app.put('/api/admin/boost/:server/settings', requireAdmin, (req, res) => {
    const id = serverOr404(req, res); if (!id) return;
    const b = req.body || {};
    const cur = serverConfig(id);
    const next: BoostServerConfig = { ...cur };
    if (b.apiUrl !== undefined) {
      const u = String(b.apiUrl).trim();
      if (u && !/^https:\/\/[^\s]+$/i.test(u)) return res.status(400).json({ error: 'The API address must start with https://' });
      next.apiUrl = u;
    }
    if (b.apiKey !== undefined && String(b.apiKey).trim()) next.apiKey = String(b.apiKey).trim();
    if (b.enabled !== undefined) next.enabled = !!b.enabled;
    if (b.rateToNgn !== undefined) { const r = Number(b.rateToNgn); if (!Number.isFinite(r) || r <= 0 || r > 100000) return res.status(400).json({ error: 'Type how many naira equal one dollar (for example 1500).' }); next.rateToNgn = r; }
    if (b.markupPercent !== undefined) { const m = Number(b.markupPercent); if (!Number.isFinite(m) || m < 0 || m > 1000) return res.status(400).json({ error: 'Profit percent must be between 0 and 1000.' }); next.markupPercent = m; }
    db.updateSettings({ boost: { ...(db.getSettings().boost || {}), [id]: next } });
    cache.delete(id);
    audit(req, 'BOOST_SETTINGS', { type: 'boost-server', id }, `Changed: ${Object.keys(b).filter(k => k !== 'apiKey').join(', ')}${b.apiKey ? ', apiKey' : ''}`);
    res.json({ success: true });
  });

  app.get('/api/admin/boost/:server/balance', requireAdminOrBot, async (req, res) => {
    const id = serverOr404(req, res); if (!id) return;
    try { const r = await call(id, { action: 'balance' }); res.json({ balance: r.balance, currency: r.currency }); }
    catch (e: any) { res.status(e.status || 502).json({ error: e.message || 'Could not reach the provider.' }); }
  });

  app.get('/api/admin/boost/:server/services', requireAdmin, async (req, res) => {
    const id = serverOr404(req, res); if (!id) return;
    try {
      const cfg = serverConfig(id);
      const hidden = new Set(cfg.hidden);
      const list = await fetchServices(id, req.query.refresh === '1');
      res.json({ services: list.map(s => ({ ...s, per1000: per1000(s, cfg), orderable: orderable(s), hidden: hidden.has(s.id), override: cfg.overrides?.[s.id] ?? null, cost1000: round2(s.rate * cfg.rateToNgn) })) });
    } catch (e: any) { res.status(e.status || 502).json({ error: e.message || 'Could not load services.' }); }
  });

  /** Exact customer price per 1,000 for services. body: { ids, price } (price empty = back to automatic) or { ids, percent } (cost + percent) */
  app.post('/api/admin/boost/:server/override', requireAdmin, async (req, res) => {
    const id = serverOr404(req, res); if (!id) return;
    const ids: string[] = Array.isArray(req.body?.ids) ? req.body.ids.map(String).slice(0, 5000) : [];
    if (!ids.length) return res.status(400).json({ error: 'Choose at least one service.' });
    try {
      const cfg = serverConfig(id); const overrides = { ...(cfg.overrides || {}) };
      const price = req.body?.price; const pct = req.body?.percent;
      if (pct !== undefined && pct !== null && pct !== '') {
        const n = Number(pct); if (!Number.isFinite(n) || n < -50 || n > 1000) return res.status(400).json({ error: 'Percent must be between -50 and 1000.' });
        const list = await fetchServices(id, false); const byId = new Map(list.map(x => [x.id, x]));
        for (const sid of ids) { const sv = byId.get(sid); if (sv) overrides[sid] = Math.max(0.01, round2(sv.rate * cfg.rateToNgn * (1 + n / 100))); }
      } else if (price === null || price === '' || price === undefined) {
        for (const sid of ids) delete overrides[sid];
      } else {
        const n = Number(price); if (!Number.isFinite(n) || n <= 0 || n > 10_000_000) return res.status(400).json({ error: 'Type a price above zero.' });
        for (const sid of ids) overrides[sid] = round2(n);
      }
      db.updateSettings({ boost: { ...(db.getSettings().boost || {}), [id]: { ...cfg, overrides } } });
      audit(req, 'BOOST_PRICE_OVERRIDE', { type: 'boost-server', id }, `${ids.length} service(s)`);
      res.json({ success: true });
    } catch (e: any) { res.status(e.status || 502).json({ error: e.message || 'Could not save the price.' }); }
  });

  app.post('/api/admin/boost/:server/hidden', requireAdmin, (req, res) => {
    const id = serverOr404(req, res); if (!id) return;
    const ids: string[] = Array.isArray(req.body?.ids) ? req.body.ids.map(String).slice(0, 5000) : [];
    const cfg = serverConfig(id);
    const set = new Set(cfg.hidden);
    for (const x of ids) req.body.hidden ? set.add(x) : set.delete(x);
    db.updateSettings({ boost: { ...(db.getSettings().boost || {}), [id]: { ...cfg, hidden: [...set] } } });
    audit(req, 'BOOST_SERVICES_VISIBILITY', { type: 'boost-server', id }, `${req.body.hidden ? 'Hid' : 'Showed'} ${ids.length} services`);
    res.json({ success: true, hiddenCount: set.size });
  });

  app.get('/api/admin/boost/orders', requireAdminOrBot, (req, res) => {
    const q = String(req.query.search || '').trim().toLowerCase().replace(/^#/, '');
    const status = String(req.query.status || '');
    let list = db.getBoostOrders();
    if (status) list = list.filter(o => o.status === status);
    if (q) list = list.filter(o => o.orderNo.toLowerCase().includes(q) || o.serviceName.toLowerCase().includes(q) || o.customerEmail.toLowerCase().includes(q) || o.customerName.toLowerCase().includes(q) || o.link.toLowerCase().includes(q) || o.providerOrderId === q);
    res.json({ orders: list.slice(0, 300), serverNames: Object.fromEntries(BOOST_SERVERS.map(s => [s.id, s.name])) });
  });

  app.post('/api/admin/boost/sync', requireAdmin, async (_req, res) => {
    const changed = await syncBoostOrders();
    res.json({ success: true, changed });
  });

  /** Returns what is left of an order to the customer, for example an order stuck in "being confirmed". */
  app.post('/api/admin/boost/orders/:id/refund', requireAdmin, (req, res) => {
    const o = db.getBoostOrderById(req.params.id);
    if (!o) return res.status(404).json({ error: 'Order not found.' });
    if (o.refunded) return res.status(400).json({ error: 'This order has already been refunded.' });
    if (o.status === 'COMPLETED') return res.status(400).json({ error: 'A completed order cannot be refunded here. Use a wallet adjustment if you really need to.' });
    const reason = String(req.body?.reason || '').trim().slice(0, 200);
    if (!reason) return res.status(400).json({ error: 'Please type a short reason for the refund.' });
    const paid = refundCustomer(o, o.charge, `Admin refund: ${reason}`);
    db.updateBoostOrder(o.id, { status: 'CANCELED', note: `Refunded by admin: ${reason}` });
    audit(req, 'BOOST_REFUNDED', { type: 'boost-order', id: o.id, label: o.orderNo }, `₦${paid} to ${o.customerEmail}. Reason: ${reason}`);
    res.json({ success: true });
  });
}
