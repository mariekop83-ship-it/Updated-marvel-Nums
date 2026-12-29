import type { Express } from 'express';
import { db, ExtraDoc } from './db.js';
import { Deps, holdMoney, recordPurchase, refundOnce, notify, newId, authUser, alertAdmin, cleanText, safeLink, round2 } from './addons.js';
import { sendEmail } from './mailer.js';
import { MARKET_SOURCES, getSavedCatalog } from './market.js';

const naira = (n: number) => '₦' + Number(n || 0).toLocaleString('en-NG');
const bool = (v: any) => v === true || v === 'true' || v === '1' || v === 'on';
const monthsText = (m: number) => `${m} month${m === 1 ? '' : 's'}`;
const esc = (s: string) => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c] as string));

export function registerExtraRoutes(app: Express, { requireAuth, requireAdmin, requireAdminOrBot, audit }: Deps) {
  const sortW = (a: ExtraDoc, b: ExtraDoc) => (a.sortOrder || 0) - (b.sortOrder || 0) || b.createdAt - a.createdAt;
  // ================================================================ Tutorials (free to view, links only)
  const tutShape = (t: ExtraDoc) => ({ id: t.id, title: t.title, description: t.description || '', category: t.category || 'General', videoUrl: t.videoUrl || '', imageUrls: t.imageUrls || [], linkUrl: t.linkUrl || '', sortOrder: t.sortOrder || 0, published: t.published !== false, createdAt: t.createdAt });
  const readTut = (b: any, existing?: ExtraDoc): { error?: string; data?: Record<string, any> } => {
    const o: Record<string, any> = {};
    if (b.title !== undefined) { o.title = cleanText(b.title, 160); if (!o.title) return { error: 'Enter a title.' }; } else if (!existing) return { error: 'Enter a title.' };
    if (b.description !== undefined) o.description = cleanText(b.description, 4000);
    if (b.category !== undefined) o.category = cleanText(b.category, 60) || 'General';
    if (b.videoUrl !== undefined) o.videoUrl = safeLink(b.videoUrl, true);
    if (b.linkUrl !== undefined) o.linkUrl = safeLink(b.linkUrl);
    if (Array.isArray(b.imageUrls)) o.imageUrls = b.imageUrls.map((u: any) => safeLink(u, true)).filter(Boolean).slice(0, 20);
    if (b.sortOrder !== undefined && b.sortOrder !== '') o.sortOrder = Number(b.sortOrder) || 0;
    if (b.published !== undefined) o.published = bool(b.published);
    return { data: o };
  };
  app.get('/api/tutorials', (_req, res) => res.json({ tutorials: db.extraList('tutorial').filter(t => t.published !== false).sort(sortW).map(tutShape) }));
  app.get('/api/admin/tutorials', requireAdmin, (_req, res) => res.json({ tutorials: db.extraList('tutorial').sort(sortW).map(tutShape) }));
  app.post('/api/admin/tutorials', requireAdmin, (req, res) => {
    const r = readTut(req.body || {}); if (r.error) return res.status(400).json({ error: r.error });
    res.json({ tutorial: tutShape(db.extraAdd({ id: newId('tut'), type: 'tutorial', published: true, createdAt: Date.now(), ...r.data } as ExtraDoc)) });
  });
  app.put('/api/admin/tutorials/:id', requireAdmin, (req, res) => {
    const t = db.extraGet(String(req.params.id)); if (!t || t.type !== 'tutorial') return res.status(404).json({ error: 'Tutorial not found.' });
    const r = readTut(req.body || {}, t); if (r.error) return res.status(400).json({ error: r.error });
    res.json({ tutorial: tutShape(db.extraUpdate(t.id, r.data!)!) });
  });
  app.delete('/api/admin/tutorials/:id', requireAdmin, (req, res) => { const t = db.extraGet(String(req.params.id)); if (t?.type === 'tutorial') db.extraRemove(t.id); res.json({ ok: true }); });

  // ================================================================ Welcome pop-up (WhatsApp channel promo)
  const POPUP_DEFAULTS = {
    enabled: false, channelUrl: '', heading: 'Welcome', subtitle: "We're happy to have you here!",
    description: 'Your trusted place for numbers, social media boosting and digital products.',
    additionalMessage: 'Stay connected so you never miss new services and special offers.',
    whatsappButtonText: 'Join our WhatsApp channel', dismissButtonText: 'Maybe later', displayFrequency: 'first', displayDelay: 1000, eligiblePages: ['all'] as string[]
  };
  const FREQS = ['first', '7d', '15d', '30d', 'every'], DELAYS = [0, 1000, 3000, 5000], PAGES = ['dashboard', 'home', 'marketplace', 'all'];
  const channel = (raw: any): string | null => {
    const s = String(raw ?? '').trim(); if (!s) return '';
    try { const u = new URL(s); const host = u.hostname.toLowerCase(); const m = u.pathname.match(/^\/channel\/([A-Za-z0-9_-]{6,80})\/?$/); if (u.protocol !== 'https:' || u.username || u.password || u.port || !(host === 'whatsapp.com' || host === 'www.whatsapp.com') || !m) return null; return `https://${host}/channel/${m[1]}`; } catch { return null; }
  };
  const popup = () => db.getExtraConfig('popup', POPUP_DEFAULTS);
  app.get('/api/welcome-popup', (_req, res) => { const p = popup(); res.json({ ...p, enabled: !!p.enabled && !!p.channelUrl }); });
  app.get('/api/admin/welcome-popup', requireAdmin, (_req, res) => res.json({ settings: popup(), defaults: POPUP_DEFAULTS }));
  app.put('/api/admin/welcome-popup', requireAdmin, (req, res) => {
    const b = req.body || {};
    if (typeof b.enabled !== 'boolean') return res.status(400).json({ error: 'Enabled must be on or off.' });
    const url = channel(b.channelUrl); if (url === null) return res.status(400).json({ error: 'Use a WhatsApp channel link like https://whatsapp.com/channel/XXXX.' });
    if (b.enabled && !url) return res.status(400).json({ error: 'Add your WhatsApp channel link before switching the pop-up on.' });
    const freq = String(b.displayFrequency || 'first'); const delay = Number(b.displayDelay ?? 1000);
    if (!FREQS.includes(freq)) return res.status(400).json({ error: 'Choose how often to show the pop-up.' });
    if (!DELAYS.includes(delay)) return res.status(400).json({ error: 'Choose a delay.' });
    const pages = (Array.isArray(b.eligiblePages) ? b.eligiblePages : ['all']).map(String).filter((x: string) => PAGES.includes(x));
    const v = {
      enabled: b.enabled, channelUrl: url, heading: cleanText(b.heading, 120) || POPUP_DEFAULTS.heading, subtitle: cleanText(b.subtitle, 160), description: cleanText(b.description, 500), additionalMessage: cleanText(b.additionalMessage, 500),
      whatsappButtonText: cleanText(b.whatsappButtonText, 60) || POPUP_DEFAULTS.whatsappButtonText, dismissButtonText: cleanText(b.dismissButtonText, 60) || POPUP_DEFAULTS.dismissButtonText, displayFrequency: freq, displayDelay: delay, eligiblePages: pages.length ? pages : ['all']
    };
    db.setExtraConfig('popup', v); audit(req, 'POPUP_SAVED', { type: 'popup' }, v.enabled ? 'on' : 'off');
    res.json({ ok: true, settings: popup() });
  });
  app.post('/api/admin/welcome-popup/reset', requireAdmin, (_req, res) => { db.setExtraConfig('popup', { ...POPUP_DEFAULTS }); res.json({ ok: true, settings: popup() }); });

  // ================================================================ Announcements (also used by restock alerts)
  const annShape = (a: ExtraDoc) => ({ id: a.id, title: a.title, message: a.message, images: a.images || (a.image ? [a.image] : []), level: a.level || 'info', source: a.source || 'admin', createdAt: a.createdAt });
  app.get('/api/announcements', (_req, res) => res.json({ announcements: db.extraList('announcement').filter(a => !a.expiresAt || a.expiresAt > Date.now()).slice(0, 10).map(annShape) }));
  app.get('/api/admin/announcements', requireAdmin, (_req, res) => res.json({ announcements: db.extraList('announcement').slice(0, 100).map(annShape) }));
  app.post('/api/admin/announcements', requireAdmin, (req, res) => {
    const title = cleanText(req.body?.title, 120), message = cleanText(req.body?.message, 2000);
    const images = (Array.isArray(req.body?.images) ? req.body.images : []).filter((i: any) => typeof i === 'string' && /^data:image\/jpeg;base64,/.test(i) && i.length < 700_000).slice(0, 4);
    if (!title || !message) return res.status(400).json({ error: 'Enter a title and a message.' });
    const level = ['info', 'success', 'warning'].includes(req.body?.level) ? req.body.level : 'info';
    const days = Math.min(Math.max(Number(req.body?.days) || 7, 1), 90);
    const a = db.extraAdd({ id: newId('ann'), type: 'announcement', title, message, images, level, source: 'admin', createdAt: Date.now(), expiresAt: Date.now() + days * 86_400_000 } as ExtraDoc);
    audit(req, 'ANNOUNCEMENT_ADDED', { type: 'announcement', id: a.id, label: title });
    res.json({ announcement: annShape(a) });
  });
  app.delete('/api/admin/announcements/:id', requireAdmin, (req, res) => { const a = db.extraGet(String(req.params.id)); if (a?.type === 'announcement') db.extraRemove(a.id); res.json({ ok: true }); });

  // ================================================================ Live support chat (text)
  const convId = (userId: string) => `sc_${userId}`;
  const convStatus = (userId: string): 'open' | 'closed' => (db.extraGet(convId(userId))?.status === 'closed' ? 'closed' : 'open');
  const setStatus = (userId: string, status: 'open' | 'closed') => {
    const c = db.extraGet(convId(userId));
    if (c) db.extraUpdate(c.id, { status, closedAt: status === 'closed' ? Date.now() : null });
    else db.extraAdd({ id: convId(userId), type: 'supportConv', userId, status, closedAt: status === 'closed' ? Date.now() : null, createdAt: Date.now() } as ExtraDoc);
  };
  const msgShape = (m: ExtraDoc) => ({ id: m.id, sender: m.sender, senderName: m.senderName, text: m.text, createdAt: m.createdAt });
  const thread = (userId: string) => db.extraList('supportMsg', userId).reverse().slice(-300);
  const lastPing = new Map<string, number>();

  app.get('/api/support/live', requireAuth, (req, res) => {
    const u = authUser(req);
    for (const m of db.extraList('supportMsg', u.id)) if (m.sender === 'admin' && !m.readByUser) db.extraUpdate(m.id, { readByUser: true });
    res.json({ messages: thread(u.id).map(msgShape), status: convStatus(u.id) });
  });
  app.get('/api/support/live/unread', requireAuth, (req, res) => res.json({ unread: db.extraList('supportMsg', authUser(req).id).filter(m => m.sender === 'admin' && !m.readByUser).length }));
  app.post('/api/support/live', requireAuth, (req, res) => {
    const u = authUser(req); const text = cleanText(req.body?.text, 2000);
    if (!text) return res.status(400).json({ error: 'Type a message first.' });
    if (convStatus(u.id) === 'closed') return res.status(409).json({ error: 'This conversation is closed. Reopen it to send a new message.' });
    const recent = db.extraList('supportMsg', u.id).filter(m => m.sender === 'user' && Date.now() - m.createdAt < 3600_000).length;
    if (recent >= 40) return res.status(429).json({ error: 'You are sending messages very quickly. Please wait a little.' });
    const m = db.extraAdd({ id: newId('sm'), type: 'supportMsg', userId: u.id, sender: 'user', senderName: u.name, text, readByUser: true, readByAdmin: false, createdAt: Date.now() } as ExtraDoc);
    if (Date.now() - (lastPing.get(u.id) || 0) > 5 * 60_000) { lastPing.set(u.id, Date.now()); void alertAdmin(`New support chat message from ${u.name} (${u.email}):\n\n${text.slice(0, 300)}`); }
    res.json({ message: msgShape(m) });
  });
  app.post('/api/support/live/status', requireAuth, (req, res) => { const s = req.body?.status === 'open' ? 'open' : 'closed'; setStatus(authUser(req).id, s); res.json({ status: s }); });

  app.get('/api/admin/support/live', requireAdminOrBot, (_req, res) => {
    const byUser = new Map<string, ExtraDoc[]>();
    for (const m of db.extraList('supportMsg')) { const l = byUser.get(m.userId!) || []; l.push(m); byUser.set(m.userId!, l); }
    const rows = [...byUser.entries()].map(([userId, list]) => {
      const last = list[0]; const u = db.getUserById(userId);
      return { userId, name: u?.name || 'Customer', email: u?.email || '', lastMessage: last.text, lastAt: last.createdAt, status: convStatus(userId), unread: list.filter(m => m.sender === 'user' && !m.readByAdmin).length };
    }).sort((a, b) => b.lastAt - a.lastAt);
    res.json({ conversations: rows, unread: rows.reduce((n, r) => n + r.unread, 0) });
  });
  app.get('/api/admin/support/live/:userId', requireAdmin, (req, res) => {
    const id = String(req.params.userId);
    for (const m of db.extraList('supportMsg', id)) if (m.sender === 'user' && !m.readByAdmin) db.extraUpdate(m.id, { readByAdmin: true });
    res.json({ messages: thread(id).map(msgShape), status: convStatus(id), customer: (() => { const u = db.getUserById(id); return u ? { name: u.name, email: u.email } : null; })() });
  });
  app.post('/api/admin/support/live/:userId', requireAdmin, (req, res) => {
    const id = String(req.params.userId); const text = cleanText(req.body?.text, 2000);
    const u = db.getUserById(id); if (!u) return res.status(404).json({ error: 'Customer not found.' });
    if (!text) return res.status(400).json({ error: 'Type a reply first.' });
    if (convStatus(id) === 'closed') return res.status(409).json({ error: 'Reopen this conversation before replying.' });
    const m = db.extraAdd({ id: newId('sm'), type: 'supportMsg', userId: id, sender: 'admin', senderName: 'Support', text, readByUser: false, readByAdmin: true, createdAt: Date.now() } as ExtraDoc);
    notify(id, 'New reply from support', text.slice(0, 120), 'SYSTEM');
    res.json({ message: msgShape(m) });
  });
  app.post('/api/admin/support/live/:userId/status', requireAdmin, (req, res) => { const s = req.body?.status === 'open' ? 'open' : 'closed'; setStatus(String(req.params.userId), s); res.json({ status: s }); });
}

/**
 * Restock alerts: when a marketplace source goes from out of stock to in stock, a short announcement appears for
 * customers. It is read-only and never touches stock; there is one alert per source every 6 hours.
 */
export function startRestockWatcher() {
  const previous = new Map<string, number>();
  const COOLDOWN = 6 * 3600_000;
  const check = async () => {
    for (const s of MARKET_SOURCES) {
      try {
        let count = 0, label = '';
        if (s.id === 'manual') { label = 'Marketplace stock'; count = db.getMarketProducts().filter(p => p.isActive).reduce((n, p) => n + db.getMarketStock(p.id).filter(i => !i.soldAt).length, 0); }
        else { const cfg = (await import('./market.js')).sourceConfig(s.id); if (!cfg.enabled || !cfg.apiKey) continue; label = cfg.label; count = (await getSavedCatalog(s.id)).filter(i => i.inStock).length; }
        const before = previous.get(s.id); previous.set(s.id, count);
        if (before === 0 && count > 0) {
          const title = `Restocked: ${label}`;
          if (db.extraList('announcement').some(a => a.title === title && Date.now() - a.createdAt < COOLDOWN)) continue;
          db.extraAdd({ id: newId('ann'), type: 'announcement', title, message: `${label} is back in stock. Order while it lasts.`, level: 'success', source: 'restock', createdAt: Date.now(), expiresAt: Date.now() + 2 * 86_400_000 } as ExtraDoc);
        }
      } catch { /* try again next time */ }
    }
  };
  setTimeout(() => { void check(); setInterval(() => void check(), 5 * 60_000).unref(); }, 20_000).unref();
}
