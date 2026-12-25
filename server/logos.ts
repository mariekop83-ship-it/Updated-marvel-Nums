import type { Express, Request, Response, NextFunction } from 'express';
import crypto from 'crypto';
import { db } from './db.js';
import { cloudinaryConfigured, uploadReceipt } from './cloudinary.js';

/**
 * Brand logos: the admin types a name (Facebook, TikTok...) and adds a logo.
 * Anywhere on the site, an item whose name contains that word shows the logo.
 * The list is small, so it is kept with the other settings. When Cloudinary is set up the picture is hosted there
 * and only its link is kept; otherwise the (already small) picture is kept inside the settings.
 */
export interface BrandLogo { id: string; keyword: string; url: string; createdAt: number; /** true = only for the one product with exactly this name */ exact?: boolean }

const maxLogos = () => (cloudinaryConfigured() ? 400 : 80);
const MAX_INLINE = 60_000; // characters of a data URL kept inside the settings when Cloudinary is not available

const read = (): BrandLogo[] => (((db.getSettings() as any).brandLogos as BrandLogo[] | undefined) || []).filter(l => l && l.id && l.keyword && l.url);
const write = (list: BrandLogo[]) => { db.updateSettings({ brandLogos: list } as any); };
const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();

type Deps = {
  requireAdmin: (req: Request, res: Response, next: NextFunction) => void;
  audit: (req: Request, action: string, target?: { type?: string; id?: string; label?: string }, details?: string) => void;
};

export function registerLogoRoutes(app: Express, deps: Deps) {
  const { requireAdmin, audit } = deps;
  const view = () => read().map(l => ({ id: l.id, keyword: l.keyword, url: l.url, exact: !!l.exact })).sort((a, b) => a.keyword.localeCompare(b.keyword));

  // Public: logos are not secret, and the login pages may use them too.
  app.get('/api/brand-logos', (_req, res) => {
    res.set('Cache-Control', 'public, max-age=30');
    res.json({ logos: view() });
  });

  app.get('/api/admin/brand-logos', requireAdmin, (_req, res) => { res.json({ logos: view() }); });

  /** Adds a logo, or replaces the logo of a name that already exists. */
  app.post('/api/admin/brand-logos', requireAdmin, async (req, res) => {
    const exact = !!req.body?.exact;
    const keyword = String(req.body?.keyword ?? '').replace(/\s+/g, ' ').trim().slice(0, exact ? 160 : 40);
    const image = String(req.body?.image ?? '');
    if (norm(keyword).length < 2) return res.status(400).json({ error: 'Type the name first, for example Facebook or TikTok (at least 2 letters).' });
    if (!/^data:image\/(png|jpe?g|webp);base64,[A-Za-z0-9+/=]+$/.test(image)) return res.status(400).json({ error: 'Please choose a PNG, JPG or WEBP picture.' });

    const list = read();
    const existing = list.find(l => norm(l.keyword) === norm(keyword) && !!l.exact === exact);
    if (!existing && list.length >= maxLogos()) return res.status(400).json({ error: `You can keep up to ${maxLogos()} logos. Delete one you no longer need.` });

    let url = '';
    if (cloudinaryConfigured()) { try { url = await uploadReceipt(image, 'brand-logos'); } catch { url = ''; } }
    if (!url) {
      if (image.length > MAX_INLINE) return res.status(400).json({ error: 'That picture is too big. Please choose a smaller one.' });
      url = image;
    }

    const entry: BrandLogo = { id: existing?.id || 'lg_' + crypto.randomBytes(5).toString('hex'), keyword, url, createdAt: Date.now(), exact };
    write(existing ? list.map(l => (l.id === existing.id ? entry : l)) : [...list, entry]);
    audit(req, 'BRAND_LOGO_SAVED', { type: 'brand-logo', id: entry.id, label: keyword }, existing ? 'Logo replaced' : 'Logo added');
    res.json({ success: true, logos: view() });
  });

  app.delete('/api/admin/brand-logos/:id', requireAdmin, (req, res) => {
    const list = read();
    const found = list.find(l => l.id === req.params.id);
    if (!found) return res.status(404).json({ error: 'That logo was not found.' });
    write(list.filter(l => l.id !== found.id));
    audit(req, 'BRAND_LOGO_DELETED', { type: 'brand-logo', id: found.id, label: found.keyword });
    res.json({ success: true, logos: view() });
  });
}
