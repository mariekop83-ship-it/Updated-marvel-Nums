import { deal } from './perks.js';
import type { Express, Request, Response, NextFunction } from 'express';
import { applyAdjust } from './priceAdjust.js';
import { featureOn } from './pricingCore.js';
import crypto from 'crypto';
import { db, User, VtuOrder } from './db.js';

/**
 * Airtime, Data and Cable TV through VTUGATE.
 *
 * Safety rules:
 *  - Prices always come from VTUGATE on the server. The app can only pick a plan, never set a price.
 *  - The wallet is charged BEFORE the provider is called.
 *  - A clear failure refunds at once.
 *  - An unclear result (timeout) keeps the order in "review" with the money held; the admin decides. Nothing is refunded blindly,
 *    and the same purchase reference is sent to the provider so it can never be bought twice.
 */
type Deps = {
  requireAuth: (req: Request, res: Response, next: NextFunction) => void;
  requireAdmin: (req: Request, res: Response, next: NextFunction) => void;
  audit: (req: Request, action: string, target?: { type?: string; id?: string; label?: string }, details?: string) => void;
};

export interface VtuConfig {
  enabled: boolean; maintenanceMessage: string;
  dataPct: number; cablePct: number; airtimePct: number; airtimeMin: number; airtimeMax: number;
  overrides: { kind: 'data' | 'cable'; serviceId: string; code: string; price: number }[];
  apiKey: string; baseUrl: string;
}
const envPct = (k: string, d: number) => { const n = Number(process.env[k]); return Number.isFinite(n) && n >= 0 ? n : d; };

export function vtuConfig(): VtuConfig {
  const s = ((db.getSettings() as any).vtu || {}) as Partial<VtuConfig>;
  const pct = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : d);
  return {
    enabled: s.enabled !== false,
    maintenanceMessage: s.maintenanceMessage || 'Airtime & Data is under maintenance. Please check back shortly.',
    dataPct: pct(s.dataPct, envPct('VTU_MARKUP_PERCENT', 3)), cablePct: pct(s.cablePct, envPct('VTU_MARKUP_PERCENT', 3)), airtimePct: pct(s.airtimePct, envPct('VTU_AIRTIME_MARKUP_PERCENT', 0)),
    airtimeMin: typeof s.airtimeMin === 'number' && s.airtimeMin >= 50 ? s.airtimeMin : 50,
    airtimeMax: Math.min(typeof s.airtimeMax === 'number' && s.airtimeMax >= 50 ? s.airtimeMax : 5000, 5000),
    overrides: Array.isArray(s.overrides) ? s.overrides : [],
    apiKey: String(s.apiKey || process.env.VTUGATE_API_KEY || '').trim(),
    baseUrl: String(s.baseUrl || process.env.VTUGATE_BASE_URL || 'https://api.vtugate.com').replace(/\/+$/, '')
  };
}

// Endpoint paths from the VTUGATE documentation.
const P = {
  services: () => process.env.VTU_FETCH_SERVICES_PATH || '/api/v1/fetchservices',
  dataPlans: () => process.env.VTU_FETCH_DATA_PLANS_PATH || '/api/v1/fetchdataplans',
  cablePlans: '/api/v1/fetchcableplans', verifyCable: '/api/v1/verifycabletv',
  airtime: '/api/v1/buyairtime', data: '/api/v1/buydata', cable: '/api/v1/buycabletv', account: '/api/v1/accountdetails'
};

interface Reply { http: number; body: any; unknown: boolean; error?: string }
async function vtugate(path: string, fields: Record<string, unknown> = {}, timeoutMs = 30_000): Promise<Reply> {
  const cfg = vtuConfig();
  const form = new URLSearchParams();
  for (const [k, v] of Object.entries(fields)) if (v !== undefined && v !== null && v !== '') form.append(k, String(v));
  const ctrl = new AbortController(); const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const r = await fetch(cfg.baseUrl + path, { method: 'POST', body: form.toString(), signal: ctrl.signal, headers: { 'Content-Type': 'application/x-www-form-urlencoded', Authorization: 'Bearer ' + cfg.apiKey } });
    const text = await r.text(); let body: any = {};
    try { body = text ? JSON.parse(text) : {}; } catch { body = {}; }
    return { http: r.status, body: body || {}, unknown: r.status >= 500 || r.status === 409 };
  } catch (e: any) {
    return { http: 0, body: {}, unknown: true, error: String(e?.message || 'network error') }; // we cannot know whether the provider processed it
  } finally { clearTimeout(timer); }
}
const arr = (d: any): any[] => {
  if (Array.isArray(d)) return d;
  if (!d || typeof d !== 'object') return [];
  for (const k of ['cable_plans', 'data_plans', 'plans', 'services', 'data']) if (Array.isArray(d[k])) return d[k];
  for (const k of Object.keys(d)) if (Array.isArray(d[k])) return d[k];
  return [];
};
// whole-number maths first so float noise (1500 * 1.1 = 1650.0000000000002) never adds a naira
const withMarkup = (base: number, pct: number) => Math.ceil(Math.round(Number(base) * (100 + Number(pct))) / 100);
const round2 = (n: number) => Math.round(n * 100) / 100;
const newId = (p: string) => `${p}_${Date.now().toString(36)}${crypto.randomBytes(3).toString('hex')}`;

function priceFor(cfg: VtuConfig, kind: 'data' | 'cable', base: number, serviceId: string, code: string) {
  const o = cfg.overrides.find(x => x.kind === kind && String(x.serviceId) === String(serviceId) && String(x.code) === String(code));
  if (o && Number(o.price) >= Math.ceil(base)) return Math.ceil(Number(o.price)); // a fixed price below our cost is ignored
  return applyAdjust('vtu', withMarkup(base, kind === 'cable' ? cfg.cablePct : cfg.dataPct), { floor: Math.ceil(base) });
}

interface DataPlan { code: string; service_id: string; name: string; category: string; base: number; size: number }
async function loadDataPlans(serviceId: string): Promise<DataPlan[] | null> {
  const r = await vtugate(P.dataPlans(), { service_id: serviceId });
  if (r.http !== 200 || r.body.status === false) return null;
  return arr(r.body.data).map((p: any) => ({
    code: String(p.code ?? p.plan_code ?? p.id), service_id: String(p.service_id ?? serviceId), name: String(p.name || p.plan_name || p.title || p.code),
    category: String(p.category || p.type || ''), base: Number(p.price ?? p.amount), size: Number(p.size_mb) || 0
  })).filter(p => p.code && Number.isFinite(p.base) && p.base > 0).sort((x, y) => (x.size - y.size) || (x.base - y.base));
}
interface CablePlan { code: string; name: string; base: number }
async function loadCablePlans(serviceId: string): Promise<CablePlan[] | null> {
  const r = await vtugate(P.cablePlans, { service_id: serviceId });
  if (r.http !== 200 || r.body.status === false) return null;
  return arr(r.body.data).map((p: any) => ({ code: String(p.code), name: String(p.name), base: Number(p.price) })).filter(p => p.code && p.base > 0);
}

export function registerVtuRoutes(app: Express, deps: Deps) {
  const { requireAuth, requireAdmin, audit } = deps;
  const me = (req: Request) => (req as any).user as User;
  const sid = (v: unknown) => String(v || '').replace(/[^\w-]/g, '');

  const ready = (_req: Request, res: Response, next: NextFunction) => {
    const c = vtuConfig();
    if (!c.apiKey) return res.status(503).json({ error: 'Airtime & Data is not available right now.' });
    if (!c.enabled || !featureOn('vtu')) return res.status(503).json({ error: c.maintenanceMessage });
    next();
  };

  app.get('/api/vtu/status', requireAuth, (_req, res) => {
    const c = vtuConfig();
    res.json({ enabled: !!c.apiKey && c.enabled && featureOn('vtu'), airtimePct: c.airtimePct, airtimeMin: c.airtimeMin, airtimeMax: c.airtimeMax, message: c.maintenanceMessage });
  });

  // networks / cable providers
  app.get('/api/vtu/services', requireAuth, ready, async (req, res) => {
    const type = ({ airtime: 'airtime', data: 'data', tv: 'tv' } as Record<string, string>)[String(req.query.type || '')];
    if (!type) return res.status(400).json({ error: 'Invalid type.' });
    const r = await vtugate(P.services(), { service_type: type });
    if (r.http !== 200 || r.body.status === false) return res.status(502).json({ error: 'Could not load providers. Try again shortly.' });
    res.json({ services: arr(r.body.data).map((s: any) => ({ id: String(s.service_id ?? s.id), name: String(s.name || s.service_name || s.network_name || s.title || s.service_id || s.id) })) });
  });
  app.get('/api/vtu/data-plans', requireAuth, ready, async (req, res) => {
    const id = sid(req.query.service_id); if (!id) return res.status(400).json({ error: 'Choose a network first.' });
    const plans = await loadDataPlans(id); if (!plans) return res.status(502).json({ error: 'Could not load plans. Try again shortly.' });
    const cfg = vtuConfig();
    res.json({ plans: plans.map(p => ({ code: p.code, service_id: p.service_id, name: p.name, category: p.category, price: priceFor(cfg, 'data', p.base, p.service_id, p.code) })) });
  });
  app.get('/api/vtu/cable-plans', requireAuth, ready, async (req, res) => {
    const id = sid(req.query.service_id); if (!id) return res.status(400).json({ error: 'Choose a provider first.' });
    const plans = await loadCablePlans(id); if (!plans) return res.status(502).json({ error: 'Could not load packages. Try again shortly.' });
    const cfg = vtuConfig();
    res.json({ plans: plans.map(p => ({ code: p.code, name: p.name, price: priceFor(cfg, 'cable', p.base, id, p.code) })) });
  });
  app.post('/api/vtu/verify-cable', requireAuth, ready, async (req, res) => {
    const { service_id, smartcard_number, phone } = req.body || {};
    if (!service_id || !/^\d{6,20}$/.test(String(smartcard_number || ''))) return res.status(400).json({ error: 'Enter a valid smartcard number.' });
    const r = await vtugate(P.verifyCable, { service_id, phone: phone || '08000000000', smartcard_number });
    if (r.http !== 200 || r.body.status === false) return res.status(400).json({ error: (r.body && r.body.message) || 'Could not verify this smartcard.' });
    res.json({ name: r.body.data?.smartcard_name || '' });
  });

  // ---- shared purchase engine
  async function purchase(req: Request, res: Response, o: { kind: VtuOrder['kind']; target: string; label: string; cost: number; charge: number; path: string; fields: Record<string, unknown> }) {
    const user = me(req);
    const clientRef = String(req.body?.clientRef || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 40) || crypto.randomBytes(8).toString('hex');
    const ref = `vtu_${user.id}_${clientRef}`.slice(0, 64);
    const existing = db.getVtuOrderByRef(ref);
    if (existing) {   // the same tap arriving twice: report what happened, never buy again
      if (existing.userId !== user.id) return res.status(409).json({ error: 'Invalid purchase reference.' });
      if (existing.status === 'success') return res.json({ ok: true, repeated: true, message: 'Successful', balance: db.getUserById(user.id)?.balance });
      if (existing.status === 'review') return res.status(202).json({ ok: true, pending: true, message: 'Your order is being confirmed. Please do not order again.' });
      return res.status(400).json({ error: 'The purchase could not be completed and you were not charged.' });
    }
    if (user.isRestricted) return res.status(403).json({ error: 'Your account is restricted and cannot buy right now. Please contact support.' });

    if (o.kind !== 'airtime') { const paid = deal(req, res, o.charge); if (paid === null) return; o.charge = paid; }

    const order: VtuOrder = { id: newId('vtu'), userId: user.id, kind: o.kind, target: o.target, label: o.label, charged: o.charge, cost: o.cost, status: 'pending', ref, providerRef: '', providerMessage: '', createdAt: Date.now() };
    db.addVtuOrder(order);
    const fresh = db.getUserById(user.id);
    if (!fresh || fresh.balance < o.charge) {
      db.updateVtuOrder(order.id, { status: 'failed', providerMessage: 'Insufficient balance' });
      return res.status(400).json({ error: `Insufficient wallet balance. This costs ₦${o.charge.toLocaleString()}. Please fund your wallet.` });
    }
    db.updateUser(fresh.id, { balance: round2(fresh.balance - o.charge) });   // hold the money before calling the provider
    const after = db.getUserById(user.id)!;

    const r = await vtugate(o.path, { ...o.fields, client_reference: ref });
    if (r.http === 200 && r.body.status === true) {
      db.updateVtuOrder(order.id, { status: 'success', providerRef: String(r.body.data?.external_reference || r.body.data?.transaction_id || ''), providerMessage: String(r.body.message || '') });
      db.addTransaction({ id: newId('tx_vtu'), userId: user.id, type: 'PURCHASE', amount: o.charge, balanceAfter: after.balance, description: o.label, createdAt: Date.now() } as any);
      return res.json({ ok: true, message: r.body.message || 'Successful', balance: after.balance, orderId: order.id });
    }
    if (r.unknown) {
      db.updateVtuOrder(order.id, { status: 'review', providerMessage: r.error || `HTTP ${r.http}` });   // outcome unknown: hold the money, do not refund blindly
      console.error('[vtu] unknown outcome, held for review:', order.id, r.error || r.http);
      return res.status(202).json({ ok: true, pending: true, message: 'Your order is being confirmed. Your balance is on hold. Please do not order again. Check your history shortly.' });
    }
    // clear failure: refund once
    db.updateVtuOrder(order.id, { status: 'failed', providerMessage: String(r.body.message || 'Rejected') });
    const u = db.getUserById(user.id);
    if (u) {
      db.updateUser(u.id, { balance: round2(u.balance + o.charge) });
      db.addTransaction({ id: newId('tx_vtur'), userId: u.id, type: 'REFUND', amount: o.charge, balanceAfter: round2(u.balance + o.charge), description: 'Refund: ' + o.label, createdAt: Date.now() } as any);
    }
    return res.status(400).json({ error: 'The purchase could not be completed and you were not charged.' });
  }

  app.post('/api/vtu/airtime', requireAuth, ready, async (req, res) => {
    try {
      const { service_id, phone } = req.body || {}; const amount = Math.floor(Number(req.body?.amount));
      if (!service_id || !/^0\d{10}$/.test(String(phone || ''))) return res.status(400).json({ error: 'Enter a valid 11-digit phone number.' });
      const cfg = vtuConfig();
      if (!(amount >= cfg.airtimeMin && amount <= cfg.airtimeMax)) return res.status(400).json({ error: `Airtime must be between ₦${cfg.airtimeMin} and ₦${cfg.airtimeMax.toLocaleString()}.` });
      await purchase(req, res, { kind: 'airtime', target: phone, label: `Airtime ₦${amount} to ${phone}`, cost: amount, charge: withMarkup(amount, cfg.airtimePct), path: P.airtime, fields: { service_id, phone_number: phone, amount } });
    } catch (e: any) { console.error('[vtu] airtime', e?.message); res.status(500).json({ error: 'Something went wrong. Please try again.' }); }
  });
  app.post('/api/vtu/data', requireAuth, ready, async (req, res) => {
    try {
      const { service_id, network_service_id, phone, plan_code } = req.body || {};
      if (!service_id || !plan_code || !/^0\d{10}$/.test(String(phone || ''))) return res.status(400).json({ error: 'Choose a plan and enter a valid phone number.' });
      // plans are loaded again with the NETWORK id the customer used, and matched on the plan code and the plan's own service id
      const plans = await loadDataPlans(String(network_service_id || service_id));
      const plan = plans?.find(p => p.code === String(plan_code) && p.service_id === String(service_id));
      if (!plan) return res.status(400).json({ error: 'That plan is no longer available. Refresh and pick again.' });
      const cfg = vtuConfig();
      await purchase(req, res, { kind: 'data', target: phone, label: `${plan.name} to ${phone}`, cost: plan.base, charge: priceFor(cfg, 'data', plan.base, plan.service_id, plan.code), path: P.data, fields: { service_id: plan.service_id, phone_number: phone, amount: plan.base, plan_code: plan.code } });
    } catch (e: any) { console.error('[vtu] data', e?.message); res.status(500).json({ error: 'Something went wrong. Please try again.' }); }
  });
  app.post('/api/vtu/cable', requireAuth, ready, async (req, res) => {
    try {
      const { service_id, phone, smartcard_number, plan_code } = req.body || {};
      if (!service_id || !plan_code || !/^\d{6,20}$/.test(String(smartcard_number || ''))) return res.status(400).json({ error: 'Choose a package and enter a valid smartcard number.' });
      const plans = await loadCablePlans(String(service_id));
      const plan = plans?.find(p => p.code === String(plan_code));
      if (!plan) return res.status(400).json({ error: 'That package is no longer available. Refresh and pick again.' });
      const cfg = vtuConfig();
      await purchase(req, res, { kind: 'cable', target: smartcard_number, label: `${plan.name} to ${smartcard_number}`, cost: plan.base, charge: priceFor(cfg, 'cable', plan.base, String(service_id), plan.code), path: P.cable, fields: { service_id, phone: phone || '08000000000', smartcard_number, amount: plan.base, plan_code: plan.code, plan_name: plan.name } });
    } catch (e: any) { console.error('[vtu] cable', e?.message); res.status(500).json({ error: 'Something went wrong. Please try again.' }); }
  });
  app.get('/api/vtu/orders', requireAuth, (req, res) => {
    res.json(db.getVtuOrdersByUser(me(req).id).slice(0, 30).map(o => ({ id: o.id, label: o.label, kind: o.kind, amount: o.charged, createdAt: o.createdAt, status: o.status === 'review' ? 'processing' : o.status })));
  });

  // ---- admin
  const cfgOut = () => {
    const c = vtuConfig();
    return { keySet: !!c.apiKey, keyHint: c.apiKey ? '••••' + c.apiKey.slice(-4) : '', enabled: c.enabled, maintenanceMessage: c.maintenanceMessage, dataPct: c.dataPct, cablePct: c.cablePct, airtimePct: c.airtimePct, airtimeMin: c.airtimeMin, airtimeMax: c.airtimeMax, overrides: c.overrides };
  };
  app.get('/api/admin/vtu/config', requireAdmin, async (_req, res) => {
    let balance: number | null = null; let balanceError = '';
    if (vtuConfig().apiKey) {
      const r = await vtugate(P.account, {}, 15_000);
      if (r.http === 200 && r.body.status !== false) balance = r.body.data?.wallet_balance ?? null; else balanceError = (r.body && r.body.message) || 'Could not reach VTUGATE';
    } else balanceError = 'The VTUGATE key is not set yet.';
    res.json({ config: cfgOut(), balance, balanceError });
  });
  app.post('/api/admin/vtu/config', requireAdmin, (req, res) => {
    const b = req.body || {}; const cur = ((db.getSettings() as any).vtu || {}) as Partial<VtuConfig>; const next: Partial<VtuConfig> = { ...cur };
    if (b.enabled !== undefined) next.enabled = !!b.enabled;
    if (typeof b.maintenanceMessage === 'string') next.maintenanceMessage = b.maintenanceMessage.slice(0, 300);
    for (const k of ['dataPct', 'cablePct', 'airtimePct'] as const) if (b[k] !== undefined && b[k] !== '') { const n = Number(b[k]); if (!(Number.isFinite(n) && n >= 0 && n <= 200)) return res.status(400).json({ error: 'Percentages must be between 0 and 200.' }); next[k] = n; }
    if (b.airtimeMin !== undefined && b.airtimeMin !== '') { const n = Math.floor(Number(b.airtimeMin)); if (!(n >= 50)) return res.status(400).json({ error: 'Minimum airtime must be at least ₦50.' }); next.airtimeMin = n; }
    if (b.airtimeMax !== undefined && b.airtimeMax !== '') { const n = Math.floor(Number(b.airtimeMax)); if (!(n >= 50 && n <= 5000)) return res.status(400).json({ error: 'Maximum airtime must be between ₦50 and ₦5,000.' }); next.airtimeMax = n; }
    if (typeof b.apiKey === 'string' && b.apiKey.trim()) next.apiKey = b.apiKey.trim();
    db.updateSettings({ vtu: next } as any);
    audit(req, 'VTU_CONFIG', undefined, 'Airtime & Data settings changed');
    res.json({ ok: true, config: cfgOut() });
  });
  app.get('/api/admin/vtu/services', requireAdmin, async (req, res) => {
    const type = ({ data: 'data', tv: 'tv' } as Record<string, string>)[String(req.query.type || '')]; if (!type) return res.status(400).json({ error: 'Invalid type.' });
    const r = await vtugate(P.services(), { service_type: type });
    if (r.http !== 200 || r.body.status === false) return res.status(502).json({ error: 'Could not load providers from VTUGATE.' });
    res.json({ services: arr(r.body.data).map((x: any) => ({ id: String(x.service_id ?? x.id), name: String(x.network_name || x.name || x.service_name || x.service_id || x.id) })) });
  });
  /** Plans with our cost, the automatic price and any fixed price, so the admin can edit them. */
  app.get('/api/admin/vtu/plans', requireAdmin, async (req, res) => {
    const kind = req.query.kind === 'cable' ? 'cable' : 'data'; const id = sid(req.query.service_id);
    if (!id) return res.status(400).json({ error: 'Choose a network first.' });
    const plans: { code: string; service_id: string; name: string; base: number }[] | null = kind === 'data' ? await loadDataPlans(id) : ((await loadCablePlans(id)) || []).map(p => ({ ...p, service_id: id }));
    if (!plans) return res.status(502).json({ error: 'Could not load plans from VTUGATE.' });
    const cfg = vtuConfig();
    res.json({ plans: plans.map(p => {
      const o = cfg.overrides.find(x => x.kind === kind && String(x.serviceId) === String(p.service_id) && String(x.code) === String(p.code));
      return { code: p.code, service_id: p.service_id, name: p.name, cost: p.base, markupPrice: withMarkup(p.base, kind === 'cable' ? cfg.cablePct : cfg.dataPct), fixed: o ? o.price : null, price: priceFor(cfg, kind, p.base, p.service_id, p.code) };
    }) });
  });
  /** Set (price above 0) or clear (empty) a fixed selling price for one plan. */
  app.post('/api/admin/vtu/override', requireAdmin, (req, res) => {
    const { kind, service_id, code } = req.body || {};
    if (!['data', 'cable'].includes(kind) || !service_id || !code) return res.status(400).json({ error: 'Invalid request.' });
    const price = Number(req.body.price); const cfg = vtuConfig();
    const rest = cfg.overrides.filter(x => !(x.kind === kind && String(x.serviceId) === String(service_id) && String(x.code) === String(code)));
    if (Number.isFinite(price) && price > 0) rest.push({ kind, serviceId: String(service_id), code: String(code), price: Math.ceil(price) });
    const cur = ((db.getSettings() as any).vtu || {}) as Partial<VtuConfig>;
    db.updateSettings({ vtu: { ...cur, overrides: rest } } as any);
    res.json({ ok: true });
  });
  app.get('/api/admin/vtu/orders', requireAdmin, (req, res) => {
    const list = db.getVtuOrders().filter(o => req.query.status !== 'review' || o.status === 'review').slice(0, 100);
    res.json(list.map(o => ({ id: o.id, user: db.getUserById(o.userId)?.email || o.userId, kind: o.kind, label: o.label, charged: o.charged, cost: o.cost, status: o.status, note: o.providerMessage, createdAt: o.createdAt })));
  });
  /** Settle an order held in "review" (the provider's answer was unclear). */
  app.post('/api/admin/vtu/orders/:id/resolve', requireAdmin, (req, res) => {
    const action = req.body?.action; if (!['success', 'refund'].includes(action)) return res.status(400).json({ error: 'Invalid action.' });
    const o = db.getVtuOrderById(String(req.params.id));
    if (!o || o.status !== 'review') return res.status(409).json({ error: 'Order is not in review (already resolved?).' });
    db.updateVtuOrder(o.id, { status: action === 'success' ? 'success' : 'failed', providerMessage: 'Resolved by admin: ' + action });
    const u = db.getUserById(o.userId);
    if (action === 'success') { db.addTransaction({ id: newId('tx_vtu'), userId: o.userId, type: 'PURCHASE', amount: o.charged, balanceAfter: u?.balance ?? 0, description: o.label, createdAt: Date.now() } as any); }
    else if (u) { db.updateUser(u.id, { balance: round2(u.balance + o.charged) }); db.addTransaction({ id: newId('tx_vtur'), userId: u.id, type: 'REFUND', amount: o.charged, balanceAfter: round2(u.balance + o.charged), description: 'Refund: ' + o.label, createdAt: Date.now() } as any); }
    audit(req, 'VTU_RESOLVE', { type: 'vtu-order', id: o.id }, action);
    res.json({ ok: true });
  });
}
