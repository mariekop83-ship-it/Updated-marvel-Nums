import type { Express, Request, Response } from 'express';
import { db } from './db.js';
import { sendEmail, emailConfigured, BRAND } from './mailer.js';
import { Deps, newId, notify, round2, cleanText } from './addons.js';

/** Store-wide discount, promo codes, top spenders and personal banners. */
interface Promo { id: string; code: string; amount: number; maxUses: number; perUser: number; used: Record<string, number>; active: boolean; createdAt: number }
interface Perks { discount: number; promos: Promo[]; notes: Record<string, { id: string; message: string }> }
const load = (): Perks => db.getExtraConfig<Perks>('perks', { discount: 0, promos: [], notes: {} });
const save = (p: Partial<Perks>) => db.setExtraConfig('perks', p);
const uses = (p: Promo) => Object.values(p.used).reduce((s, n) => s + n, 0);
const pending: Record<string, number> = {};   // codes being used by purchases still in progress

/**
 * Returns what the customer really pays. Returns null when the promo code is bad (the error is already sent).
 * A code is only counted as used when the purchase succeeds.
 */
export function deal(req: Request, res: Response, price: number, discounted = false): number | null {
  const cfg = load();
  let pay = price - (discounted ? Number(cfg.discount) || 0 : 0); // store discount: Marketplace, Working Pictures and Tools only
  const code = String(req.headers['x-promo-code'] || '').trim().toUpperCase();
  if (code) {
    const userId = (req as any).user.id as string;
    const p = cfg.promos.find(x => x.code === code && x.active);
    const all = `${code}`, mine = `${code}:${userId}`;
    const bad = !p ? 'That promo code is not valid.'
      : uses(p) + (pending[all] || 0) >= p.maxUses ? 'That promo code has been used up.'
      : (p.used[userId] || 0) + (pending[mine] || 0) >= p.perUser ? 'You have already used this promo code the maximum number of times.' : '';
    if (bad) { res.status(400).json({ error: `${bad} You were not charged.` }); return null; }
    pay -= p!.amount;
    pending[all] = (pending[all] || 0) + 1; pending[mine] = (pending[mine] || 0) + 1;
    let done = false;
    const settle = () => {
      if (done) return; done = true;
      pending[all]--; pending[mine]--;
      if (!res.writableFinished || res.statusCode >= 300) return;
      const now = load();
      const q = now.promos.find(x => x.id === p!.id);
      if (q) { q.used[userId] = (q.used[userId] || 0) + 1; save({ promos: now.promos }); }
    };
    res.once('finish', settle); res.once('close', settle);
  }
  return Math.min(price, Math.max(1, round2(pay)));
}

export function registerPerkRoutes(app: Express, { requireAuth, requireAdmin, audit }: Deps) {
  app.get('/api/perks', requireAuth, (req, res) => {
    const cfg = load(); const id = (req as any).user.id;
    const open = cfg.promos.filter(p => p.active && uses(p) < p.maxUses && (p.used[id] || 0) < p.perUser);
    res.set('Cache-Control', 'no-store');
    res.json({ discount: cfg.discount || 0, hasPromos: open.length > 0, maxOff: (cfg.discount || 0) + Math.max(0, ...open.map(p => p.amount)), note: cfg.notes[id] || null });
  });

  const view = () => {
    const cfg = load();
    const spent: Record<string, number> = {};
    for (const t of db.getTransactions()) {
      if (t.type === 'PURCHASE') spent[t.userId] = (spent[t.userId] || 0) + Math.abs(t.amount);
      if (t.type === 'REFUND') spent[t.userId] = (spent[t.userId] || 0) - Math.abs(t.amount);
    }
    const top = Object.entries(spent).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).slice(0, 50)
      .map(([id, v]) => { const u = db.getUserById(id); return u && { id, name: u.name, email: u.email, spent: round2(v), note: cfg.notes[id]?.message || '' }; }).filter(Boolean);
    return { discount: cfg.discount || 0, promos: cfg.promos.map(p => ({ ...p, used: uses(p) })), top };
  };
  app.get('/api/admin/perks', requireAdmin, (_req, res) => res.json(view()));

  app.post('/api/admin/perks/discount', requireAdmin, (req, res) => {
    const n = Number(req.body?.amount);
    if (!Number.isFinite(n) || n < 0 || n > 1_000_000) return res.status(400).json({ error: 'Enter 0 or more.' });
    save({ discount: round2(n) }); audit(req, 'DISCOUNT_SET', { type: 'prices' }, `₦${n}`); res.json(view());
  });

  app.post('/api/admin/perks/promos', requireAdmin, (req, res) => {
    const code = String(req.body?.code || '').trim().toUpperCase();
    const amount = Number(req.body?.amount), maxUses = Math.floor(Number(req.body?.maxUses)), perUser = Math.floor(Number(req.body?.perUser));
    if (!/^[A-Z0-9_-]{3,20}$/.test(code)) return res.status(400).json({ error: 'Code: 3 to 20 letters or numbers.' });
    if (!(amount > 0) || !(maxUses >= 1) || !(perUser >= 1)) return res.status(400).json({ error: 'Fill in the amount, total uses and limit per person.' });
    const cfg = load();
    if (cfg.promos.some(p => p.code === code)) return res.status(400).json({ error: 'That code already exists.' });
    save({ promos: [{ id: newId('promo'), code, amount: round2(amount), maxUses, perUser, used: {}, active: true, createdAt: Date.now() }, ...cfg.promos] });
    audit(req, 'PROMO_CREATED', { type: 'prices', label: code }, `₦${amount}, ${maxUses} uses, ${perUser} each`); res.json(view());
  });
  app.delete('/api/admin/perks/promos/:id', requireAdmin, (req, res) => {
    save({ promos: load().promos.filter(p => p.id !== req.params.id) }); audit(req, 'PROMO_DELETED', { type: 'prices', label: req.params.id }); res.json(view());
  });

  // Email only (nothing shows in the app). Line breaks are kept as typed.
  app.post('/api/admin/perks/email', requireAdmin, async (req, res) => {
    const message = cleanText(req.body?.message, 3000), subject = cleanText(req.body?.subject, 120) || `A message from ${BRAND()}`;
    const typed = String(req.body?.email || '').toLowerCase().split(/[\s,;]+/).filter(Boolean);
    const chosen: string[] = (req.body?.ids || []).map(String);
    const to = [...new Set(typed.length ? typed : chosen.map(id => db.getUserById(id)?.email || '').filter(Boolean))].slice(0, 100);
    if (!message || !to.length) return res.status(400).json({ error: 'Write a message and choose at least one customer.' });
    if (!emailConfigured()) return res.status(400).json({ error: 'Email is not set up. Add RESEND_API_KEY on Render.' });
    const html = `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.6;white-space:pre-wrap">${message.replace(/&/g, '&amp;').replace(/</g, '&lt;')}</div>`;
    let sent = 0;
    for (const address of to) {
      if (await sendEmail(address, subject, html)) sent++;
      await new Promise(r => setTimeout(r, 600)); // stay under the mail service's speed limit
    }
    audit(req, 'CUSTOMER_EMAIL', { type: 'user' }, `${sent} of ${to.length}`);
    res.json({ ...view(), sent, failed: to.length - sent });
  });

  // Send (or clear, with an empty message) the banner for chosen customers, by id or email.
  app.post('/api/admin/perks/notify', requireAdmin, (req, res) => {
    const message = cleanText(req.body?.message, 500);
    const emails = String(req.body?.email || '').toLowerCase().split(/[\s,;]+/).filter(Boolean);
    const ids: string[] = emails.length ? db.getUsers().filter(u => emails.includes(u.email.toLowerCase())).map(u => u.id) : (req.body?.ids || []).map(String);
    if (!ids.length) return res.status(400).json({ error: emails.length ? 'No customer has that email.' : 'Choose at least one customer.' });
    const notes = { ...load().notes };
    for (const id of ids) {
      if (!message) { delete notes[id]; continue; }
      notes[id] = { id: newId('note'), message }; notify(id, 'A message for you', message);
    }
    save({ notes }); audit(req, 'CUSTOMER_BANNER', { type: 'user' }, `${ids.length} customer(s)`); res.json(view());
  });
}
