import type { Express, Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import { db, User, SmsOrder } from './db.js';
import { deal } from './perks.js';

/** OTPSuite rentals. Stored as SMS orders with provider = OTPSUITE so admin refunds keep working. */
export const OTPSUITE = 99;
const BASE = 'https://otpsuite.com/api/v1';
export function otpConfig() {
  const s: any = (db.getSettings() as any).otpSuite || {};
  return { enabled: s.enabled !== false, markupPercent: Number(s.markupPercent ?? process.env.OTPSUITE_MARKUP_PERCENT ?? 25) || 0, markupNgn: Number(s.markupNgn) || 0,
    fixed: (s.fixed || {}) as Record<string, number>, off: (s.off || []) as string[], apiKey: String(s.apiKey || process.env.OTPSUITE_API_KEY || '').trim() };
}
const rowId = (country: string, x: any) => `${country}:${x.service_id}:${x.days}`;
const sell = (country: string, x: any) => { const c = otpConfig(); return c.fixed[rowId(country, x)] || Math.ceil(x.price * (1 + c.markupPercent / 100) + c.markupNgn); };
const onceList = async (c: string) => { if (!/^[A-Z]{2,3}$/.test(c)) throw new Fail('Choose a country.'); return ((await call('/services?country=' + c)).services as any[]).map(s => ({ ...s, days: 0, price: Number(s.your_price) })).filter(s => s.price > 0); };
const open = () => { if (!otpConfig().enabled) throw new Fail('Renting is turned off for now.'); };

class Fail extends Error { constructor(msg: string, public unclear = false) { super(msg); } }
async function call(path: string, body?: Record<string, string>): Promise<any> {
  const key = otpConfig().apiKey;
  if (!key) throw new Fail('Rentals are not available right now.');
  let j: any;
  try {
    const r = await fetch(BASE + path, { method: body ? 'POST' : 'GET', headers: { 'X-API-KEY': key }, body: body && new URLSearchParams(body), signal: AbortSignal.timeout(25_000) });
    if (r.status >= 500) throw new Error('HTTP ' + r.status);
    j = await r.json();
  } catch { throw new Fail('No clear answer from the number server.', true); }
  if (j?.success !== true) { console.error('[otpsuite]', path, JSON.stringify(j)); throw new Fail('This number is not available right now.'); }
  return j.data;
}

const view = (o: any) => {
  const live = o.status === 'active' && o.expiresAt > Date.now();
  return { id: o.id, service: o.serviceName, country: o.countryCode, number: o.phone || '', price: o.price,
    status: o.status === 'active' && !live ? 'expired' : o.status, expiresAt: o.expiresAt || null,
    codes: o.codes || [], canCancel: live && !o.codes?.length && (!!o.oneTime || Date.now() - o.createdAt >= 5 * 60_000) };
};
function tx(userId: string, type: 'PURCHASE' | 'REFUND', amount: number, description: string, ref: string) {
  db.addTransaction({ id: 'tx_' + crypto.randomUUID(), userId, type, amount, balanceAfter: db.getUserById(userId)!.balance, description, referenceId: ref, createdAt: Date.now() });
}
function refund(id: string) {
  const o = db.getSmsOrderById(id); if (!o || o.refunded || !o.debited) return;
  const u = db.getUserById(o.userId); if (!u) return;
  db.updateUser(u.id, { balance: u.balance + o.price });
  db.updateSmsOrder(id, { status: 'cancelled', refunded: true });
  tx(u.id, 'REFUND', o.price, 'Rental refund: ' + o.serviceName, id);
}

type Guard = (q: Request, s: Response, n: NextFunction) => void;
export function registerOtpSuiteRoutes(app: Express, requireAuth: Guard, requireAdmin: Guard, audit: (req: Request, action: string) => void) {
  const me = (req: Request) => (req as any).user as User;
  const route = (fn: (req: Request, res: Response) => Promise<unknown>) => async (req: Request, res: Response) => {
    try { await fn(req, res); } catch (e: any) { console.error('[otpsuite]', e?.message); if (!res.headersSent) res.status(400).json({ error: e instanceof Fail ? e.message : 'Something went wrong.' }); }
  };
  const mine = (req: Request) => { const o: any = db.getSmsOrderById(String(req.params.id)); if (!o || o.userId !== me(req).id || o.provider !== OTPSUITE) throw new Fail('Rental not found.'); return o; };
  const services = async (c: string) => { if (!/^[A-Z]{2,3}$/.test(c)) throw new Fail('Choose a country.'); return (await call('/rental-services?country=' + c)).services as any[]; };

  app.get('/api/otp/countries', requireAuth, route(async (_q, res) => res.json((await call('/countries')).countries.map((c: any) => ({ code: c.country_code, name: c.country_name })))));
  app.get('/api/otp/services', requireAuth, route(async (req, res) => { open(); const c = String(req.query.country); res.json((await services(c)).filter(s => s.available > 0 && s.price > 0 && !otpConfig().off.includes(rowId(c, s))).map(s => ({ service: s.service_id, name: s.service_name, days: s.days, price: sell(c, s) }))); }));
  app.get('/api/otp/rentals', requireAuth, route(async (req, res) => res.json(db.getSmsOrdersByUser(me(req).id).filter((o: any) => o.provider === OTPSUITE && !o.oneTime).slice(0, 60).map(view))));

  const purchase = (once: boolean) => route(async (req, res) => {
    const { country, service, days, clientRef } = req.body || {}; const ref = String(clientRef || '').slice(0, 80);
    if (!ref) throw new Fail('Please try again.');
    open();
    const list = once ? await onceList(String(country)) : (await services(String(country))).filter(s => s.available > 0 && s.price > 0);
    const row = list.find(s => s.service_id === service && (once || s.days === Number(days)) && !otpConfig().off.includes(rowId(String(country), s)));
    if (!row) throw new Fail('That option is no longer available.');
    // no awaits between these checks and the charge, so a double tap cannot buy twice
    if (db.getSmsOrderByRef(ref)) return res.status(409).json({ error: 'This rental was already sent. Check My rentals.' });
    const user = db.getUserById(me(req).id)!;
    if (user.isRestricted) return res.status(403).json({ error: 'Your account is restricted and cannot buy right now.' });
    const price = deal(req, res, sell(String(country), row)); if (price === null) return;
    if (user.balance < price) return res.status(400).json({ error: 'Insufficient wallet balance.' });
    const now = Date.now(); const id = 'otp_' + crypto.randomUUID();
    db.updateUser(user.id, { balance: user.balance - price });
    db.addSmsOrder({ id, kind: 'rental', provider: OTPSUITE, userId: user.id, ref, price, providerCost: 0, status: 'review', debited: true, refunded: false, lastError: '', createdAt: now, updatedAt: now, countryCode: country, oneTime: once, serviceName: once ? row.service_name : `${row.service_name} (${row.days} days)` } as SmsOrder);
    tx(user.id, 'PURCHASE', price, 'Rental: ' + row.service_name, id);
    try {
      const d = once ? await call('/buy-number', { country: String(country), service: String(service) }) : await call('/rent-number', { country: String(country), service: String(service), days: String(row.days) });
      db.updateSmsOrder(id, { supplierId: String(d.order_id), phone: String(d.number), expiresAt: Date.parse(d.expires_at) || Date.now() + 20 * 60_000, status: 'active' } as any);
    } catch (e: any) {
      if (e.unclear) { db.updateSmsOrder(id, { lastError: 'Unclear OTPSuite answer: check OTPSuite before refunding' }); return res.json({ pending: true, message: 'We are checking this rental. Please do not buy again; contact support.', balance: db.getUserById(user.id)!.balance }); }
      refund(id); throw e;
    }
    res.json({ balance: db.getUserById(user.id)!.balance });
  });
  app.post('/api/otp/rent', requireAuth, purchase(false));

  app.get('/api/otp/sms/:id', requireAuth, route(async (req, res) => {
    let o = mine(req);
    if (o.supplierId && o.status === 'active') {
      const d = await call('/get-sms?order_id=' + encodeURIComponent(o.supplierId));
      const codes = (d.codes || []).map((c: any) => ({ code: String(c.code || ''), text: String(c.text || ''), at: c.received_at }));
      if (!codes.length && d.sms) codes.push({ code: '', text: String(d.sms), at: null });
      if (codes.length) db.updateSmsOrder(o.id, { codes, smsCount: codes.length } as any);
      if (d.status === 'cancelled') refund(o.id);
      o = mine(req);
    }
    res.json({ order: view(o), balance: db.getUserById(o.userId)!.balance });
  }));

  app.post('/api/otp/cancel/:id', requireAuth, route(async (req, res) => {
    const o = mine(req);
    if (!view(o).canCancel) throw new Fail('This rental cannot be cancelled.');
    await call('/cancel-number', { order_id: o.supplierId });
    refund(o.id);
    res.json({ order: view(mine(req)), balance: db.getUserById(o.userId)!.balance });
  }));

  const out = () => { const { apiKey, ...c } = otpConfig(); return { ...c, keyHint: apiKey ? '••••' + apiKey.slice(-4) : '' }; };
  app.get('/api/admin/otp/config', requireAdmin, (_q, res) => { res.json(out()); });
  app.put('/api/admin/otp/config', requireAdmin, (req, res) => {
    const b = req.body || {}; const percent = Number(b.markupPercent); const ngn = Number(b.markupNgn);
    if (!(percent >= 0 && percent <= 1000 && ngn >= 0 && ngn <= 1e6)) return res.status(400).json({ error: 'Check the profit numbers.' });
    const fixed = Object.fromEntries(Object.entries(b.fixed || {}).map(([k, v]) => [k, Number(v)]).filter(([, v]) => (v as number) > 0 && (v as number) <= 1e7));
    const cur: any = (db.getSettings() as any).otpSuite || {};
    db.updateSettings({ otpSuite: { ...cur, enabled: b.enabled !== false, markupPercent: percent, markupNgn: ngn, fixed, off: (Array.isArray(b.off) ? b.off : []).map(String), ...(String(b.apiKey || '').trim() ? { apiKey: String(b.apiKey).trim() } : {}) } } as any);
    audit(req, 'OTPSUITE_CONFIG');
    res.json(out());
  });
  app.get('/api/admin/otp/prices', requireAdmin, route(async (req, res) => {
    const c = String(req.query.country);
    res.json((await services(c)).map(s => ({ id: rowId(c, s), name: s.service_name, days: s.days, cost: s.price, price: sell(c, s), off: otpConfig().off.includes(rowId(c, s)) })));
  }));

  let busy = false;
  setInterval(async () => {
    if (busy) return; busy = true;
    try {
      for (const o of db.getSmsOrders().filter((x: any) => x.provider === OTPSUITE && x.oneTime && x.status === 'active' && x.expiresAt <= Date.now()) as any[]) {
        try {
          const d = await call('/get-sms?order_id=' + encodeURIComponent(o.supplierId));
          if (d.sms) { db.updateSmsOrder(o.id, { codes: [{ code: '', text: String(d.sms), at: null }], smsCount: 1, status: 'expired' } as any); continue; }
          if (d.status !== 'cancelled') await call('/cancel-number', { order_id: o.supplierId });
          refund(o.id);
        } catch (e: any) { console.error('[otpsuite] expiry', o.id, e?.message); }
      }
    } finally { busy = false; }
  }, 30_000).unref?.();
}
