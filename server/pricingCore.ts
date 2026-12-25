import { db } from './db.js';

/**
 * Admin pricing rules + feature switches (pure helpers, no imports from the providers, so nothing loops).
 *
 *  1. Fixed price      - one exact price for a country + service (numbers) or a service (boosting).
 *  2. Price ranges     - "supplier cost 0-499 gets +N profit, 500-1000 gets +M profit ..." per server.
 *  3. Feature switches - turn any customer feature off, and optionally hide out-of-stock items.
 *
 * Order used everywhere a price is worked out:  fixed price  >  price range  >  the normal markup.
 * Nothing is overwritten: delete a rule and the old pricing comes straight back.
 */

export const PRICE_SERVERS = [
  { key: 'bn1', scope: 'numbers', label: 'Numbers - Server I', unit: 'per number' },
  { key: 'bn2', scope: 'numbers', label: 'Numbers - Server II', unit: 'per number' },
  { key: 'boost1', scope: 'boosting', label: 'Boost Server I', unit: 'per 1,000' },
  { key: 'boost2', scope: 'boosting', label: 'Boost Server II', unit: 'per 1,000' }
] as const;
export type PriceServer = typeof PRICE_SERVERS[number]['key'];
export const isPriceServer = (k: unknown): k is PriceServer => PRICE_SERVERS.some(s => s.key === k);

export interface Tier { id: string; from: number; to: number | null; type: 'amount' | 'percent'; profit: number }
export interface FixedPrice {
  id: string; server: PriceServer; countryId: string; countryName: string; serviceId: string; serviceName: string;
  price: number; createdAt: number;
}
interface Rules { tiers: Partial<Record<PriceServer, Tier[]>>; fixed: FixedPrice[] }

const rules = (): Rules => {
  const r = db.getExtraConfig<Rules>('pricingRules', { tiers: {}, fixed: [] });
  return { tiers: r.tiers || {}, fixed: Array.isArray(r.fixed) ? r.fixed : [] };
};
export const getRules = rules;
export const saveRules = (next: Rules) => db.setExtraConfig('pricingRules', { tiers: next.tiers, fixed: next.fixed });

const lc = (v: unknown) => String(v ?? '').trim().toLowerCase();

/** The exact price the admin set for this country + service, or null. */
export function fixedPrice(server: PriceServer, ctx: { countryId?: string; serviceId?: string; serviceName?: string }): number | null {
  for (const f of rules().fixed) {
    if (f.server !== server || !(f.price > 0)) continue;
    if (lc(f.countryId) !== lc(ctx.countryId)) continue;
    const byId = ctx.serviceId !== undefined && lc(f.serviceId) === lc(ctx.serviceId);
    const byName = !!ctx.serviceName && !!f.serviceName && lc(f.serviceName) === lc(ctx.serviceName);
    if (byId || byName) return f.price;
  }
  return null;
}

/** Cost + the profit of the range the cost falls in, or null when no range matches (the normal markup then applies). */
export function tierPrice(server: PriceServer, cost: number, decimals = false): number | null {
  const list = rules().tiers[server];
  if (!list || !list.length || !Number.isFinite(cost) || cost <= 0) return null;
  const t = [...list].sort((a, b) => a.from - b.from).filter(x => cost >= x.from).pop();
  // "0 to 499" must also catch 499.5, so compare the whole-naira part against the upper end.
  if (!t || (t.to !== null && Math.floor(cost) > t.to)) return null;
  const p = t.type === 'percent' ? cost * (1 + t.profit / 100) : cost + t.profit;
  return decimals ? Math.round(p * 100) / 100 : Math.ceil(p);
}

export function validateTiers(input: unknown): { ok: true; tiers: Tier[] } | { ok: false; error: string } {
  if (!Array.isArray(input)) return { ok: false, error: 'Send a list of ranges.' };
  if (input.length > 30) return { ok: false, error: 'Too many ranges (30 at most).' };
  const out: Tier[] = [];
  for (const [i, raw] of input.entries()) {
    const from = Number(raw?.from);
    const toRaw = raw?.to;
    const to = toRaw === null || toRaw === undefined || toRaw === '' ? null : Number(toRaw);
    const profit = Number(raw?.profit);
    const type = raw?.type === 'percent' ? 'percent' : 'amount';
    const n = `Range ${i + 1}`;
    if (!Number.isFinite(from) || from < 0) return { ok: false, error: `${n}: "From" must be 0 or more.` };
    if (to !== null && (!Number.isFinite(to) || to < from)) return { ok: false, error: `${n}: "To" must be at least "From" (or leave it empty for "and above").` };
    if (!Number.isFinite(profit) || profit < 0) return { ok: false, error: `${n}: profit must be 0 or more.` };
    if (profit > (type === 'percent' ? 1000 : 10_000_000)) return { ok: false, error: `${n}: that profit is too large.` };
    out.push({ id: String(raw?.id || `t_${Date.now().toString(36)}${i}`), from, to, type, profit: Math.round(profit * 100) / 100 });
  }
  out.sort((a, b) => a.from - b.from);
  for (let i = 1; i < out.length; i++) {
    const prev = out[i - 1];
    if (prev.to === null) return { ok: false, error: 'Only the last range can be left open ("and above").' };
    if (out[i].from <= prev.to) return { ok: false, error: `Ranges overlap: ${prev.from}-${prev.to} and ${out[i].from}-${out[i].to ?? 'above'}.` };
  }
  return { ok: true, tiers: out };
}

// ---------------------------------------------------------------- feature switches
export const FEATURES = [
  { key: 'bn1', group: 'Numbers', label: 'Numbers - Server I' },
  { key: 'bn2', group: 'Numbers', label: 'Numbers - Server II' },
  { key: 'email', group: 'Numbers', label: 'Temp Email' },
  { key: 'rental', group: 'Numbers', label: 'Number Rentals' },
  { key: 'boost1', group: 'Boosting', label: 'Boost Server I' },
  { key: 'boost2', group: 'Boosting', label: 'Boost Server II' },
  { key: 'mk1', group: 'Marketplace', label: 'Marketplace 1' },
  { key: 'mk2', group: 'Marketplace', label: 'Marketplace 2' },
  { key: 'mk3', group: 'Marketplace', label: 'Marketplace 3' },
  { key: 'mk4', group: 'Marketplace', label: 'Marketplace 4' },
  { key: 'manual', group: 'Marketplace', label: 'Our Stock (manual)' },
  { key: 'picture', group: 'Shop', label: 'Working Pictures' },
  { key: 'tool', group: 'Shop', label: 'Tools' },
  { key: 'vtu', group: 'More services', label: 'Airtime, Data & Cable' },
  { key: 'tick', group: 'More services', label: 'Telegram Tick' },
  { key: 'websites', group: 'More services', label: 'Websites for Sale' }
] as const;
export type FeatureKey = typeof FEATURES[number]['key'];
export const isFeature = (k: unknown): k is FeatureKey => FEATURES.some(f => f.key === k);

interface FeatureCfg { off: string[]; hideOutOfStock: boolean }
const featureCfg = (): FeatureCfg => {
  const c = db.getExtraConfig<FeatureCfg>('features', { off: [], hideOutOfStock: false });
  return { off: Array.isArray(c.off) ? c.off.map(String) : [], hideOutOfStock: !!c.hideOutOfStock };
};
export const featureOn = (key: string) => !featureCfg().off.includes(key);
export const hideOutOfStock = () => featureCfg().hideOutOfStock;
export const featureState = () => featureCfg();
export const saveFeatures = (c: FeatureCfg) => db.setExtraConfig('features', { off: c.off, hideOutOfStock: c.hideOutOfStock });
