import type { Express } from 'express';
import { Deps, newId } from './addons.js';
import { grizzlyService } from './grizzly.js';
import { adminBrowseServerII } from './smscool.js';
import { fetchServices, serverConfig, per1000 } from './boost.js';
import {
  PRICE_SERVERS, isPriceServer, getRules, saveRules, validateTiers, FixedPrice,
  FEATURES, isFeature, featureState, saveFeatures
} from './pricingCore.js';

/** Admin routes for the price ranges, fixed prices and feature switches (see pricingCore.ts for the rules). */
export function registerPricingAdminRoutes(app: Express, { requireAuth, requireAdmin, audit }: Deps) {
  const view = () => { const r = getRules(); return { servers: PRICE_SERVERS, tiers: r.tiers, fixed: r.fixed }; };

  app.get('/api/admin/pricing', requireAdmin, (_req, res) => res.json(view()));

  app.put('/api/admin/pricing/tiers/:server', requireAdmin, (req, res) => {
    const server = req.params.server;
    if (!isPriceServer(server)) return res.status(400).json({ error: 'Unknown server.' });
    const v = validateTiers(req.body?.tiers);
    if (!v.ok) return res.status(400).json({ error: v.error });
    const r = getRules();
    saveRules({ ...r, tiers: { ...r.tiers, [server]: v.tiers } });
    audit(req, 'PRICE_RANGES_SAVED', { type: 'prices', label: server }, `${v.tiers.length} range(s)`);
    res.json(view());
  });

  app.post('/api/admin/pricing/fixed', requireAdmin, (req, res) => {
    const b = req.body || {};
    if (!isPriceServer(b.server)) return res.status(400).json({ error: 'Choose a server.' });
    const isNum = PRICE_SERVERS.find(s => s.key === b.server)?.scope === 'numbers';
    const countryId = isNum ? String(b.countryId ?? '').trim() : '';
    const serviceId = String(b.serviceId ?? '').trim();
    const price = Number(b.price);
    if (isNum && !countryId) return res.status(400).json({ error: 'Choose a country.' });
    if (!serviceId) return res.status(400).json({ error: 'Choose a service.' });
    if (!Number.isFinite(price) || price <= 0 || price > 10_000_000) return res.status(400).json({ error: 'Enter a price greater than 0.' });
    const r = getRules();
    const same = (f: FixedPrice) => f.server === b.server && f.countryId === countryId && f.serviceId === serviceId;
    const old = r.fixed.find(same);
    const row: FixedPrice = {
      id: old?.id || newId('fp'), server: b.server, countryId, countryName: String(b.countryName || '').slice(0, 80),
      serviceId, serviceName: String(b.serviceName || '').slice(0, 120), price: Math.round(price * 100) / 100, createdAt: Date.now()
    };
    saveRules({ ...r, fixed: [...r.fixed.filter(f => !same(f)), row].slice(-1000) });
    audit(req, 'FIXED_PRICE_SET', { type: 'prices', label: `${b.server} ${row.countryName} ${row.serviceName}` }, `₦${row.price}`);
    res.json(view());
  });

  app.delete('/api/admin/pricing/fixed/:id', requireAdmin, (req, res) => {
    const r = getRules();
    const gone = r.fixed.find(f => f.id === req.params.id);
    if (!gone) return res.status(404).json({ error: 'Not found.' });
    saveRules({ ...r, fixed: r.fixed.filter(f => f.id !== gone.id) });
    audit(req, 'FIXED_PRICE_REMOVED', { type: 'prices', label: `${gone.server} ${gone.countryName} ${gone.serviceName}` });
    res.json(view());
  });

  /**
   * Lists to pick from. bn1: ?server=bn1[&country=ID]  bn2: ?server=bn2[&sub=N][&country=ID]  boost: ?server=boost1
   * Always returns { countries } or { services } (bn2 may also return { servers }), with cost and the price customers pay now.
   */
  app.get('/api/admin/pricing/catalog', requireAdmin, async (req, res) => {
    const server = String(req.query.server || '');
    if (!isPriceServer(server)) return res.status(400).json({ error: 'Unknown server.' });
    try {
      if (server === 'bn1') {
        const country = String(req.query.country || '');
        if (!country) return res.json({ countries: (await grizzlyService.getCountries()).map((c: any) => ({ id: c.id, name: c.name })) });
        return res.json({ services: (await grizzlyService.getServices(country)).map((s: any) => ({ id: s.code, name: s.name, cost: s.providerPrice, price: s.customerPrice })) });
      }
      if (server === 'bn2') return res.json(await adminBrowseServerII(req.query.sub, String(req.query.country || '')));
      const cfg = serverConfig(server);
      const list = await fetchServices(server, req.query.refresh === '1');
      return res.json({ services: list.filter(s => /^default$/i.test(s.type)).map(s => ({ id: s.id, name: `${s.name}`, category: s.category, cost: Math.round(s.rate * cfg.rateToNgn * 100) / 100, price: per1000(s, cfg) })) });
    } catch (e: any) {
      res.status(502).json({ error: e?.message || 'Could not load the list from the provider.' });
    }
  });

  // ---------------------------------------------------------------- features
  app.get('/api/admin/features', requireAdmin, (_req, res) => res.json({ features: FEATURES, ...featureState() }));

  app.put('/api/admin/features', requireAdmin, (req, res) => {
    const b = req.body || {};
    const cur = featureState();
    const off = Array.isArray(b.off) ? [...new Set(b.off.map(String))].filter(isFeature) : cur.off;
    const hide = b.hideOutOfStock === undefined ? cur.hideOutOfStock : !!b.hideOutOfStock;
    saveFeatures({ off, hideOutOfStock: hide });
    audit(req, 'FEATURES_CHANGED', { type: 'features' }, `Off: ${off.join(', ') || 'none'}. Hide out of stock: ${hide ? 'yes' : 'no'}`);
    res.json({ features: FEATURES, off, hideOutOfStock: hide });
  });

  /** What the customer app needs to hide menus: only the switched-off keys and the out-of-stock setting. */
  app.get('/api/features', (_req, res) => { const s = featureState(); res.set('Cache-Control', 'no-store'); res.json({ off: s.off, hideOutOfStock: s.hideOutOfStock }); });
}
