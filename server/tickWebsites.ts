import { deal } from './perks.js';
import type { Express, Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import { db, User, TickPackage, TickOrder, WebsiteListing } from './db.js';
import { sendTelegramText } from './telegramService.js';
import { featureOn } from './pricingCore.js';

/**
 * Telegram Tick: the admin sells packages (for example 3 months). A customer enters a Telegram username, picks a package and pays
 * from the wallet. The admin does the verification by hand and marks the order completed. Cancelling refunds the customer, exactly once.
 * Websites: ready-made websites the admin lists for sale, with demo links.
 */
type Deps = {
  requireAuth: (req: Request, res: Response, next: NextFunction) => void;
  requireAdmin: (req: Request, res: Response, next: NextFunction) => void;
  audit: (req: Request, action: string, target?: { type?: string; id?: string; label?: string }, details?: string) => void;
};

const round2 = (n: number) => Math.round(n * 100) / 100;
const naira = (n: number) => '₦' + Number(n || 0).toLocaleString('en-NG');
const monthsText = (m: number) => `${m} month${m === 1 ? '' : 's'}`;
const newId = (p: string) => `${p}_${Date.now().toString(36)}${crypto.randomBytes(3).toString('hex')}`;
const bool = (v: unknown) => v === true || v === 'true' || v === '1' || v === 'on';

const tickSettings = () => {
  const s = ((db.getSettings() as any).telegramTick || {}) as { enabled?: boolean; notice?: string };
  return { enabled: s.enabled !== false, notice: String(s.notice || '') };
};
/** Telegram usernames: 5 to 32 letters, digits or underscore, starting with a letter. */
function cleanUsername(raw: unknown): string {
  let u = String(raw || '').trim();
  u = u.replace(/^https?:\/\/(t\.me|telegram\.me)\//i, '').replace(/^@+/, '').split(/[/?#\s]/)[0];
  return /^[A-Za-z][A-Za-z0-9_]{4,31}$/.test(u) ? u : '';
}
/** Only real web links (never javascript: or data:). */
const safeLink = (u: unknown): string => {
  let v = String(u || '').trim(); if (!v) return '';
  if (!/^https?:\/\//i.test(v)) v = 'https://' + v.replace(/^\/+/, '');
  try { const x = new URL(v); return /^https?:$/.test(x.protocol) ? x.toString() : ''; } catch { return ''; }
};

const shapeOrder = (o: TickOrder) => ({ id: o.id, ref: o.ref, username: o.username, months: o.months, price: o.price, status: o.status, adminNote: o.adminNote || '', createdAt: o.createdAt, completedAt: o.completedAt });
const shapePkg = (p: TickPackage) => ({ id: p.id, months: p.months, label: p.label || '', price: p.price, active: p.active !== false, sortOrder: p.sortOrder || 0 });
const shapeSite = (w: WebsiteListing) => ({ id: w.id, title: w.title, description: w.description, price: w.price, customerPanelUrl: w.customerPanelUrl, adminPanelUrl: w.adminPanelUrl || '', demoNote: w.demoNote || '', imageUrl: w.imageUrl || '', sold: !!w.sold, published: w.published !== false, sortOrder: w.sortOrder || 0 });

export function registerTickWebsiteRoutes(app: Express, deps: Deps) {
  const { requireAuth, requireAdmin, audit } = deps;
  const me = (req: Request) => (req as any).user as User;

  // which of the two are available (the More services page shows only those)
  app.get('/api/extras/enabled', requireAuth, (_req, res) => {
    res.json({
      tick: featureOn('tick') && tickSettings().enabled && db.getTickPackages().some(p => p.active !== false),
      websites: featureOn('websites') && db.getWebsites().some(w => w.published !== false)
    });
  });

  // ================= Telegram Tick: customer
  app.get('/api/telegram-tick/packages', requireAuth, (req, res) => {
    const s = tickSettings();
    res.set('Cache-Control', 'no-store');
    res.json({ enabled: s.enabled && featureOn('tick'), notice: s.notice, balance: db.getUserById(me(req).id)?.balance ?? 0, packages: db.getTickPackages().filter(p => p.active !== false).map(shapePkg) });
  });

  app.post('/api/telegram-tick/order', requireAuth, (req, res) => {
    const user = me(req);
    if (!tickSettings().enabled || !featureOn('tick')) return res.status(403).json({ error: 'Telegram Tick is not available right now. Please check back later.' });
    if (user.isRestricted) return res.status(403).json({ error: 'Your account is restricted and cannot buy right now. Please contact support.' });
    const username = cleanUsername(req.body?.username);
    if (!username) return res.status(400).json({ error: 'Enter a valid Telegram username (5 to 32 letters, numbers or underscore).' });
    const pkg = db.getTickPackageById(String(req.body?.packageId || ''));
    if (!pkg || pkg.active === false) return res.status(400).json({ error: 'Please select a package.' });

    // the same customer, username and package within 15 seconds is a double tap
    const dup = db.getTickOrdersByUser(user.id).find(o => o.username.toLowerCase() === username.toLowerCase() && o.months === pkg.months && o.createdAt > Date.now() - 15_000);
    if (dup) return res.json({ ok: true, repeated: true, order: shapeOrder(dup) });

    const price = deal(req, res, round2(pkg.price)); if (price === null) return;
    const fresh = db.getUserById(user.id);
    if (!fresh || fresh.balance < price) {
      const bal = fresh?.balance ?? 0;
      return res.status(400).json({ error: `Insufficient balance. This package costs ${naira(price)} and your balance is ${naira(bal)}. Please deposit ${naira(price - bal)} or more.`, insufficient: true, needed: price, balance: bal });
    }
    db.updateUser(fresh.id, { balance: round2(fresh.balance - price) });
    const after = db.getUserById(user.id)!;
    const now = Date.now();
    const order: TickOrder = {
      id: newId('tick'), ref: 'TT-' + crypto.randomBytes(4).toString('hex').toUpperCase(), userId: user.id, userName: user.name || '', userEmail: user.email || '', username,
      packageId: pkg.id, months: pkg.months, price, status: 'processing', adminNote: '', refunded: false, completedAt: null, createdAt: now, updatedAt: now
    };
    db.addTickOrder(order);
    db.addTransaction({ id: newId('tx_tick'), userId: user.id, type: 'PURCHASE', amount: price, balanceAfter: after.balance, description: `Telegram Tick (${monthsText(pkg.months)}) for @${username}`, createdAt: now } as any);
    sendTelegramText(`NEW TELEGRAM TICK ORDER\n\nTelegram username: @${username}\nPackage: ${monthsText(pkg.months)} - ${naira(price)}\nCustomer: ${order.userName || '-'} (${order.userEmail || '-'})\nOrder: ${order.ref}\n\nOpen the admin panel > Telegram Tick, do the verification, then mark it Completed.`).catch(() => {});
    res.json({ ok: true, order: shapeOrder(order), balance: after.balance });
  });

  app.get('/api/telegram-tick/orders', requireAuth, (req, res) => {
    res.set('Cache-Control', 'no-store');
    res.json(db.getTickOrdersByUser(me(req).id).slice(0, 50).map(shapeOrder));
  });

  // ================= Telegram Tick: admin
  app.get('/api/admin/telegram-tick/settings', requireAdmin, (_req, res) => {
    res.json({ ...tickSettings(), processing: db.getTickOrders().filter(o => o.status === 'processing').length });
  });
  app.put('/api/admin/telegram-tick/settings', requireAdmin, (req, res) => {
    const cur = ((db.getSettings() as any).telegramTick || {}) as Record<string, unknown>; const next = { ...cur } as Record<string, unknown>;
    if (req.body?.enabled !== undefined) next.enabled = bool(req.body.enabled);
    if (req.body?.notice !== undefined) next.notice = String(req.body.notice).trim().slice(0, 600);
    db.updateSettings({ telegramTick: next } as any);
    res.json({ ok: true });
  });
  app.get('/api/admin/telegram-tick/packages', requireAdmin, (_req, res) => { res.json(db.getTickPackages().map(shapePkg)); });

  const readPkg = (b: any): { data?: Partial<TickPackage>; error?: string } => {
    const out: Partial<TickPackage> = {};
    if (b.months !== undefined) { const m = Math.round(Number(b.months)); if (!Number.isFinite(m) || m < 1 || m > 120) return { error: 'Enter the number of months (1 or more).' }; out.months = m; }
    if (b.price !== undefined) { const p = Number(String(b.price).replace(/,/g, '')); if (!Number.isFinite(p) || p < 1) return { error: 'Enter a valid amount.' }; out.price = round2(p); }
    if (b.label !== undefined) out.label = String(b.label).trim().slice(0, 60);
    if (b.active !== undefined) out.active = bool(b.active);
    if (b.sortOrder !== undefined && b.sortOrder !== '') out.sortOrder = Number(b.sortOrder) || 0;
    return { data: out };
  };
  app.post('/api/admin/telegram-tick/packages', requireAdmin, (req, res) => {
    const r = readPkg(req.body || {}); if (r.error) return res.status(400).json({ error: r.error });
    if (r.data!.months === undefined || r.data!.price === undefined) return res.status(400).json({ error: 'Months and amount are required.' });
    const p: TickPackage = { id: newId('tpk'), months: r.data!.months!, label: r.data!.label || '', price: r.data!.price!, active: r.data!.active !== false, sortOrder: r.data!.sortOrder || 0, createdAt: Date.now() };
    db.addTickPackage(p); res.json(shapePkg(p));
  });
  app.put('/api/admin/telegram-tick/packages/:id', requireAdmin, (req, res) => {
    const r = readPkg(req.body || {}); if (r.error) return res.status(400).json({ error: r.error });
    const p = db.updateTickPackage(String(req.params.id), r.data!); if (!p) return res.status(404).json({ error: 'Package not found' });
    res.json(shapePkg(p));
  });
  app.delete('/api/admin/telegram-tick/packages/:id', requireAdmin, (req, res) => { db.deleteTickPackage(String(req.params.id)); res.json({ ok: true }); });

  app.get('/api/admin/telegram-tick/orders', requireAdmin, (req, res) => {
    const st = String(req.query.status || '');
    res.json(db.getTickOrders().filter(o => !st || o.status === st).slice(0, 200).map(o => ({ ...shapeOrder(o), userName: o.userName, userEmail: o.userEmail, refunded: o.refunded })));
  });
  /** Mark an order completed, or cancel it (the customer is refunded once). */
  app.put('/api/admin/telegram-tick/orders/:id', requireAdmin, (req, res) => {
    const o = db.getTickOrderById(String(req.params.id)); if (!o) return res.status(404).json({ error: 'Order not found' });
    const status = String(req.body?.status || ''); const note = String(req.body?.note || '').trim().slice(0, 500);
    if (!['completed', 'cancelled'].includes(status)) return res.status(400).json({ error: 'Choose completed or cancelled.' });
    if (o.status !== 'processing') return res.status(409).json({ error: 'This order was already ' + o.status + '.' });
    const now = Date.now();
    if (status === 'completed') {
      db.updateTickOrder(o.id, { status: 'completed', adminNote: note, completedAt: now });
      db.addNotification({ id: newId('ntf'), userId: o.userId, title: 'Telegram Tick completed', message: `Your Telegram Tick for @${o.username} (${monthsText(o.months)}) is done.${note ? ' ' + note : ''}`, type: 'SYSTEM', read: false, createdAt: now });
    } else {
      db.updateTickOrder(o.id, { status: 'cancelled', adminNote: note, refunded: true });
      const u = db.getUserById(o.userId);
      if (u) {
        db.updateUser(u.id, { balance: round2(u.balance + o.price) });
        db.addTransaction({ id: newId('tx_tickr'), userId: u.id, type: 'REFUND', amount: o.price, balanceAfter: round2(u.balance + o.price), description: `Telegram Tick refund (@${o.username})`, createdAt: now } as any);
        db.addNotification({ id: newId('ntf'), userId: u.id, title: 'Telegram Tick cancelled', message: `Your Telegram Tick order for @${o.username} was cancelled and ${naira(o.price)} was returned to your wallet.${note ? ' ' + note : ''}`, type: 'REFUND_COMPLETED', read: false, createdAt: now });
      }
    }
    audit(req, 'TELEGRAM_TICK_' + status.toUpperCase(), { type: 'tick-order', id: o.id }, o.ref);
    res.json({ ok: true });
  });

  // ================= Websites for sale
  app.get('/api/websites', requireAuth, (_req, res) => {
    res.set('Cache-Control', 'no-store');
    if (!featureOn('websites')) return res.json([]);
    res.json(db.getWebsites().filter(w => w.published !== false).map(shapeSite));
  });
  app.get('/api/admin/websites', requireAdmin, (_req, res) => { res.json(db.getWebsites().map(shapeSite)); });

  const readSite = (b: any, create: boolean): { data?: Partial<WebsiteListing>; error?: string } => {
    const out: Partial<WebsiteListing> = {};
    if (b.title !== undefined) out.title = String(b.title).trim().slice(0, 120);
    if (b.description !== undefined) out.description = String(b.description).trim().slice(0, 2000);
    if (b.price !== undefined && b.price !== '') { const p = Number(String(b.price).replace(/,/g, '')); if (!Number.isFinite(p) || p < 0) return { error: 'Enter a valid price' }; out.price = round2(p); }
    if (b.customerPanelUrl !== undefined) { out.customerPanelUrl = safeLink(b.customerPanelUrl); if (!out.customerPanelUrl) return { error: 'Enter a valid customer panel link (https://…)' }; }
    if (b.adminPanelUrl !== undefined) { const raw = String(b.adminPanelUrl).trim(); out.adminPanelUrl = raw ? safeLink(raw) : ''; if (raw && !out.adminPanelUrl) return { error: 'The admin panel link is not a valid link' }; }
    if (b.imageUrl !== undefined) { const raw = String(b.imageUrl).trim(); out.imageUrl = raw ? safeLink(raw) : ''; if (raw && !out.imageUrl) return { error: 'The picture link is not a valid link' }; }
    if (b.demoNote !== undefined) out.demoNote = String(b.demoNote).trim().slice(0, 500);
    if (b.sortOrder !== undefined && b.sortOrder !== '') out.sortOrder = Number(b.sortOrder) || 0;
    if (b.sold !== undefined) out.sold = bool(b.sold);
    if (b.published !== undefined) out.published = bool(b.published);
    if (create) {
      if (!out.title) return { error: 'Please enter the website name' };
      if (out.price === undefined) return { error: 'Please enter the price' };
      if (!out.customerPanelUrl) return { error: 'Please enter the customer panel link' };
    } else if (out.title === '') return { error: 'The website name cannot be empty' };
    return { data: out };
  };
  app.post('/api/admin/websites', requireAdmin, (req, res) => {
    const r = readSite(req.body || {}, true); if (r.error) return res.status(400).json({ error: r.error });
    const d = r.data!; const now = Date.now();
    const w: WebsiteListing = { id: newId('web'), title: d.title!, description: d.description || '', price: d.price!, customerPanelUrl: d.customerPanelUrl!, adminPanelUrl: d.adminPanelUrl || '', demoNote: d.demoNote || '', imageUrl: d.imageUrl || '', sold: !!d.sold, published: d.published !== false, sortOrder: d.sortOrder || 0, createdAt: now, updatedAt: now };
    db.addWebsite(w); res.json(shapeSite(w));
  });
  app.put('/api/admin/websites/:id', requireAdmin, (req, res) => {
    const r = readSite(req.body || {}, false); if (r.error) return res.status(400).json({ error: r.error });
    const w = db.updateWebsite(String(req.params.id), r.data!); if (!w) return res.status(404).json({ error: 'Website not found' });
    res.json(shapeSite(w));
  });
  app.delete('/api/admin/websites/:id', requireAdmin, (req, res) => { db.deleteWebsite(String(req.params.id)); res.json({ message: 'Website deleted' }); });
}
