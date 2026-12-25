import type { Express } from 'express';
import { db } from './db.js';
import { Deps, newId } from './addons.js';

/**
 * Price manager: one admin control that raises or lowers every customer price of a provider.
 * It is applied in the same place that both shows and charges the price, so what customers see is what they pay.
 * "Restore default" sets it back to zero; the original pricing is never overwritten.
 */
export const PRICE_PROVIDERS = [
  { key: 'bn1', label: 'Server I (Grizzly SMS)', unit: 'per number' },
  { key: 'bn2', label: 'Server II (SMS-COOL)', unit: 'per number' },
  { key: 'email', label: 'Temp Email (SMS-COOL)', unit: 'per email' },
  { key: 'rental', label: 'Rentals (SMS-COOL)', unit: 'per rental' },
  { key: 'boost1', label: 'Boost Server I', unit: 'per 1,000 units' },
  { key: 'boost2', label: 'Boost Server II', unit: 'per 1,000 units' },
  { key: 'mk1', label: 'Marketplace Provider 1', unit: 'per item' },
  { key: 'mk2', label: 'Marketplace Provider 2', unit: 'per item' },
  { key: 'mk3', label: 'Marketplace Provider 3', unit: 'per item' },
  { key: 'mk4', label: 'Marketplace Provider 4', unit: 'per item' },
  { key: 'vtu', label: 'Airtime & Data (VTU)', unit: 'per purchase' }
];
const KEYS = new Set(PRICE_PROVIDERS.map(p => p.key));
const MAX_AMOUNT = 1_000_000, MIN_PCT = -90, MAX_PCT = 500;

type Adj = { amountNgn: number; percent: number };
const all = (): Record<string, Adj> => (db.getSettings().extras?.priceAdjust as Record<string, Adj>) || {};
export function getAdjust(key: string): Adj { const a = all()[key]; return { amountNgn: Number(a?.amountNgn) || 0, percent: Number(a?.percent) || 0 }; }

/**
 * Applies the provider's adjustment to a price. `perUnits` multiplies the naira amount (boosting: quantity / 1000).
 * `floor` is the supplier cost: a reduction never takes the price below it. The result is never below ₦1.
 */
export function applyAdjust(key: string, price: number, opts: { perUnits?: number; floor?: number; decimals?: boolean } = {}): number {
  const base = Number(price);
  if (!Number.isFinite(base) || base <= 0) return price;
  const a = getAdjust(key);
  if (!a.amountNgn && !a.percent) return price;
  const scale = Number.isFinite(Number(opts.perUnits)) && Number(opts.perUnits) >= 0 ? Number(opts.perUnits) : 1;
  let p = Math.round((base * (1 + a.percent / 100) + a.amountNgn * scale) * 100) / 100;
  if (opts.floor !== undefined && Number.isFinite(Number(opts.floor))) p = Math.max(p, Math.min(Number(opts.floor), base));
  return opts.decimals ? Math.max(0.01, p) : Math.max(1, Math.ceil(p));
}

export function registerPriceAdjustRoutes(app: Express, { requireAdmin, audit }: Deps) {
  const view = () => PRICE_PROVIDERS.map(p => ({ ...p, ...getAdjust(p.key) }));
  app.get('/api/admin/price-adjust', requireAdmin, (_req, res) => {
    res.json({ providers: view(), log: db.extraList('priceLog').slice(0, 25), limits: { maxAmount: MAX_AMOUNT, minPercent: MIN_PCT, maxPercent: MAX_PCT } });
  });
  // body: { keys: ['bn1', ...], action: 'add' | 'subtract' | 'set' | 'reset', type: 'amount' | 'percent', value }
  app.post('/api/admin/price-adjust', requireAdmin, (req, res) => {
    const b = req.body || {};
    const keys = [...new Set((Array.isArray(b.keys) ? b.keys : [b.key]).map(String))].filter(k => KEYS.has(k));
    if (!keys.length) return res.status(400).json({ error: 'Select at least one provider.' });
    const action = String(b.action || '');
    if (!['add', 'subtract', 'set', 'reset'].includes(action)) return res.status(400).json({ error: 'Choose add, subtract, set or restore default.' });
    const type = b.type === 'percent' ? 'percent' : 'amount';
    let value = 0;
    if (action !== 'reset') {
      value = Number(b.value);
      if (!Number.isFinite(value)) return res.status(400).json({ error: 'Enter a number.' });
      if ((action === 'add' || action === 'subtract') && value <= 0) return res.status(400).json({ error: 'Enter an amount greater than 0 (use Subtract to lower prices).' });
      if (Math.abs(value) > (type === 'percent' ? MAX_PCT : MAX_AMOUNT)) return res.status(400).json({ error: 'That value is too large.' });
    }
    const next: Record<string, Adj> = { ...all() };
    const changes: { key: string; before: Adj; after: Adj }[] = [];
    for (const key of keys) {
      const before = getAdjust(key);
      const after = { ...before };
      const f = type === 'percent' ? 'percent' : 'amountNgn';
      if (action === 'reset') { after.amountNgn = 0; after.percent = 0; }
      else if (action === 'add') after[f] = before[f] + value;
      else if (action === 'subtract') after[f] = before[f] - value;
      else after[f] = value;
      after.amountNgn = Math.round(after.amountNgn * 100) / 100;
      after.percent = Math.round(after.percent * 100) / 100;
      if (Math.abs(after.amountNgn) > MAX_AMOUNT) return res.status(400).json({ error: 'The total adjustment would be too large.' });
      if (after.percent < MIN_PCT || after.percent > MAX_PCT) return res.status(400).json({ error: `Percent must stay between ${MIN_PCT}% and ${MAX_PCT}%.` });
      changes.push({ key, before, after });
    }
    for (const c of changes) {
      next[c.key] = c.after;
      const label = PRICE_PROVIDERS.find(p => p.key === c.key)?.label || c.key;
      db.extraAdd({ id: newId('plog'), type: 'priceLog', createdAt: Date.now(), label, action, kind: type, value, before: c.before, after: c.after });
    }
    db.setExtraConfig('priceAdjust', next);
    // Keep the history short.
    const logs = db.extraList('priceLog'); for (const old of logs.slice(200)) db.extraRemove(old.id);
    audit(req, 'PRICE_ADJUSTED', { type: 'prices', label: keys.join(', ') }, `${action} ${type} ${value}`);
    res.json({ ok: true, providers: view() });
  });
}
