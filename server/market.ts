import { deal } from './perks.js';
import { usdRate } from './addons.js';
import { groupOf, byPopularity, PINNED, uuidFrom, accountText } from './accszone.js';
import { applyAdjust } from './priceAdjust.js';
import { featureOn, hideOutOfStock } from './pricingCore.js';
import type { Express, Request, Response, NextFunction } from 'express';
import { db, MarketOrder, MarketSourceConfig, MarketProduct, User } from './db.js';
import { registerLogoRoutes } from './logos.js';

/**
 * Marketplace: accounts and logs sold from several sources on one page.
 *  - mk1 and mk3 are reseller APIs with the "/categories, /products, /buy, /balance" layout.
 *  - mk2 is a reseller API with the "/reseller/v1/products, /reseller/v1/orders" layout.
 *  - manual is your own stock, filled from the admin panel.
 * Every order remembers its source, so a problem with an account can be traced to where it was bought.
 */
type Style = 'v1' | 'reseller' | 'accszone' | 'manual';
export const MARKET_SOURCES: { id: string; style: Style; defaultLabel: string; defaultUrl: string; envKey: string }[] = [
  { id: 'mk1', style: 'v1', defaultLabel: 'Marketplace 1', defaultUrl: 'https://rakibsocials.com/api/v1', envKey: 'MARKET1_API_KEY' },
  { id: 'mk2', style: 'reseller', defaultLabel: 'Marketplace 2', defaultUrl: 'https://api.sujandepartment.com', envKey: 'MARKET2_API_KEY' },
  { id: 'mk3', style: 'v1', defaultLabel: 'Marketplace 3', defaultUrl: 'https://lucylynxsocials.com/api/v1', envKey: 'MARKET3_API_KEY' },
  { id: 'mk4', style: 'accszone', defaultLabel: 'Marketplace 4', defaultUrl: 'https://accszone.com/api/v1', envKey: 'MARKET4_API_KEY' },
  { id: 'manual', style: 'manual', defaultLabel: 'Our Stock', defaultUrl: '', envKey: '' }
];
const meta = (id: string) => MARKET_SOURCES.find(s => s.id === id);
const round2 = (n: number) => Math.round(n * 100) / 100;
const MAX_QTY = 20;

export function sourceConfig(id: string): MarketSourceConfig {
  const m = meta(id);
  const saved = db.getSettings().market?.[id];
  return {
    id,
    label: (saved?.label || m?.defaultLabel || id).slice(0, 40),
    apiUrl: saved?.apiUrl || m?.defaultUrl || '',
    apiKey: saved?.apiKey || (m?.envKey ? process.env[m.envKey] || '' : ''),
    enabled: saved?.enabled ?? true,
    markupPercent: saved?.markupPercent !== undefined && saved.markupPercent >= 0 ? saved.markupPercent : 20,
    markupFixed: saved?.markupFixed !== undefined && saved.markupFixed >= 0 ? saved.markupFixed : 0,
    hidden: saved?.hidden || [],
    overrides: saved?.overrides || {},
    categoryMarkup: saved?.categoryMarkup || {}
  };
}
const isManual = (id: string) => meta(id)?.style === 'manual';
const isConfigured = (id: string) => isManual(id) || (() => { const c = sourceConfig(id); return !!(c.apiKey && c.apiUrl); })();

export class MarketError extends Error {
  constructor(message: string, public status = 400, /** true when we cannot tell whether the provider accepted the request */ public ambiguous = false, public code = '', public retryAfter = 0) { super(message); }
}

// ------------------------------------------------------------------ provider HTTP
function baseUrl(id: string): string {
  const m = meta(id)!;
  const url = sourceConfig(id).apiUrl.replace(/\/+$/, '');
  return m.style === 'reseller' && !/\/reseller\/v1$/i.test(url) ? `${url}/reseller/v1` : url;
}

/** AccsZone told us to stop until this time. Nothing (sync, test, poller) may call the catalogue before it: every call made while blocked extends the block. */
const blockedMem = new Map<string, number>();
const blockedUntil = {
  get: (id: string) => Math.max(blockedMem.get(id) || 0, db.getMarketCatalog(id + '-block')?.at || 0),
  set: (id: string, until: number) => { if (until > blockedUntil.get(id) - 1000) { blockedMem.set(id, until); try { db.saveMarketCatalog({ id: id + '-block', at: until, items: [] }); } catch { /* best effort */ } } },
  delete: (id: string) => { blockedMem.delete(id); try { if (db.getMarketCatalog(id + '-block')) db.saveMarketCatalog({ id: id + '-block', at: 0, items: [] }); } catch { /* best effort */ } }
};
const isCatalogue = (id: string, path: string) => meta(id)?.style === 'accszone' && !path.startsWith('/user') && !path.startsWith('/purchase');

async function http(id: string, method: 'GET' | 'POST', path: string, opts: { query?: Record<string, string>; body?: unknown; wait?: number } = {}): Promise<any> {
  const cfg = sourceConfig(id);
  if (!cfg.apiKey || !cfg.apiUrl) throw new MarketError('This source is not set up yet.', 503);
  if (method === 'GET' && isCatalogue(id, path)) {
    const left = (blockedUntil.get(id) || 0) - Date.now();
    if (left > 0) { setSync(id, { note: `Paused ${Math.ceil(left / 1000)}s: AccsZone is blocking this account (limit shared with other sites). Not sending anything until then.` }); await new Promise(r => setTimeout(r, Math.min(left, 335_000))); }
  }
  const qs = opts.query ? '?' + new URLSearchParams(opts.query).toString() : '';
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 25_000);
  let status = 0; let text = ''; let retryAfter = 0;
  try {
    const r = await fetch(baseUrl(id) + path + qs, {
      method,
      headers: { ...(meta(id)!.style === 'accszone' ? { 'X-API-Key': cfg.apiKey } : { Authorization: `Bearer ${cfg.apiKey}` }), Accept: 'application/json', ...(opts.body ? { 'Content-Type': 'application/json' } : {}) },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
      signal: ctrl.signal
    });
    status = r.status; text = await r.text(); retryAfter = Number(r.headers.get('retry-after')) || 0;
    const rem = r.headers.get('x-ratelimit-remaining');
    if (status !== 429 && rem !== null && isCatalogue(id, path) && Number(rem) <= 1) blockedUntil.set(id, Date.now() + 62_000);
  } catch (e: any) {
    throw new MarketError(e?.name === 'AbortError' ? 'The provider took too long to answer.' : 'Could not reach the provider.', 502, true);
  } finally { clearTimeout(timer); }
  let data: any = null;
  try { data = text ? JSON.parse(text) : null; } catch { /* handled below */ }
  if (status >= 200 && status < 300) {
    if (data === null) throw new MarketError('The provider sent an answer we could not read.', 502, true);
    return data;
  }
  const code = data && typeof data.error_code === 'string' ? data.error_code : data && typeof data.error === 'string' ? data.error : '';
  const detail = data && (typeof data.detail === 'string' ? data.detail : typeof data.message === 'string' ? data.message : '') || code || `HTTP ${status}`;
  if (status === 429 && isCatalogue(id, path)) blockedUntil.set(id, Date.now() + Math.min(330, Math.max(5, retryAfter || 30)) * 1000 + 1000);
  if (status === 429 && method === 'GET' && meta(id)!.style === 'accszone' && (opts as any).wait) {
    // AccsZone says how long to wait (Retry-After). Waiting exactly that long is never penalised.
    setSync(id, { note: `AccsZone rate limit: waiting ${Math.min(330, Math.max(5, retryAfter || 30))}s. This limit is shared with every other site using the same AccsZone account.` });
    await new Promise(r => setTimeout(r, Math.min(330, Math.max(5, retryAfter || 30)) * 1000 + 1000));
    blockedUntil.delete(id);
    return http(id, method, path, { ...opts, wait: (opts as any).wait - 1 } as any);
  }
  // A 4xx means the provider refused. A 5xx may or may not have gone through.
  throw new MarketError(detail, status, status >= 500, code, retryAfter);
}

// ------------------------------------------------------------------ catalog
export interface MarketItem { id: string; name: string; category: string; price: number; stock: number | null; inStock: boolean }

const arrayIn = (d: any): any[] => {
  if (Array.isArray(d)) return d;
  if (d && typeof d === 'object') for (const k of ['results', 'data', 'products', 'items']) { if (Array.isArray(d[k])) return d[k]; if (d[k] && Array.isArray(d[k].results)) return d[k].results; }
  return [];
};
const num = (v: any): number | null => { if (v === null || v === undefined || v === '' || typeof v === 'boolean') return null; const n = Number(v); return Number.isFinite(n) ? n : null; };

function normalize(raw: any, catNames: Map<string, string>): MarketItem | null {
  const id = raw?.id ?? raw?.product_id;
  const name = raw?.name ?? raw?.title;
  const price = num(raw?.price ?? raw?.rate ?? raw?.amount);
  if (id === undefined || !name || price === null || price < 0) return null;
  let stock: number | null = null;
  for (const k of ['stock', 'stock_count', 'available', 'quantity', 'in_stock']) { const n = typeof raw[k] === 'boolean' ? null : num(raw[k]); if (n !== null) { stock = n; break; } }
  let category = 'Other';
  if (raw.category_id !== undefined && catNames.has(String(raw.category_id))) category = catNames.get(String(raw.category_id))!;
  else if (typeof raw.category === 'string' && raw.category.trim()) category = raw.category.trim();
  else if (raw.category && typeof raw.category.name === 'string') category = raw.category.name;
  else if (typeof raw.category_name === 'string' && raw.category_name.trim()) category = raw.category_name.trim();
  const flag = typeof raw.in_stock === 'boolean' ? raw.in_stock : undefined;
  return { id: String(id), name: String(name).trim().slice(0, 200), category: category.slice(0, 80), price, stock, inStock: stock !== null ? stock > 0 && flag !== false : flag !== false };
}

const cache = new Map<string, { at: number; list: MarketItem[] }>();
/** What the last provider download did, shown by the admin Test button. */
export const syncInfo = new Map<string, { running: boolean; found: number; error: string; at: number; note: string; lastError?: string; failedAt?: number; finishedAt?: number }>();
const setSync = (id: string, patch: Partial<{ running: boolean; found: number; error: string; at: number; note: string; lastError: string; failedAt: number; finishedAt: number }>) => syncInfo.set(id, { running: false, found: 0, error: '', at: Date.now(), note: '', ...(syncInfo.get(id) || {}), ...patch });
const CACHE_MS = 60_000;

export async function fetchCatalog(id: string, force = false): Promise<MarketItem[]> {
  const hit = cache.get(id);
  if (hit && !force && Date.now() - hit.at < CACHE_MS) return hit.list;
  try {
    const style = meta(id)!.style;
    const catNames = new Map<string, string>();
    const items: MarketItem[] = [];
    if (style === 'v1') {
      try { for (const c of arrayIn(await http(id, 'GET', '/categories'))) if (c?.id !== undefined && c?.name) catNames.set(String(c.id), String(c.name)); } catch { /* categories are optional */ }
      let total = Infinity; let firstId = '';
      for (let page = 1; page <= 60 && items.length < total; page++) {
        const d = await http(id, 'GET', '/products', { query: { page: String(page) } });
        const rows = arrayIn(d);
        if (rows.length === 0) break;
        const key = String(rows[0]?.id ?? '');
        if (page > 1 && key === firstId) break; // provider ignores paging: do not loop
        if (page === 1) { firstId = key; total = num(d?.count) ?? Infinity; }
        for (const r of rows) { const n = normalize(r, catNames); if (n) items.push(n); }
        if (!d?.count && rows.length < 2) break;
      }
    } else if (style === 'accszone') {
      // Only the wanted platforms are asked for (by search word and by category), never the provider's whole catalog.
      // Results are saved after every step, so products show on the site within a minute instead of after everything.
      const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
      const wanted = new Map<string, MarketItem>();
      const started = Date.now();
      let lastError: any = null;
      let complete = true; // false when anything stopped the download early: then nothing already saved is thrown away
      const prevItems = ((db.getMarketCatalog(id)?.items || []) as MarketItem[]);
      const merged = () => { const m = new Map(prevItems.map(i => [i.id, i])); for (const [k, v] of wanted) m.set(k, v); return [...m.values()]; };
      const savePartial = () => { setSync(id, { found: wanted.size }); if (wanted.size) db.saveMarketCatalog({ id, at: Date.now(), items: merged() }); };
      let baseTotal: number | null = null;
      const pull = async (query: Record<string, string>, maxPages: number) => {
        for (let page = 1; page <= maxPages; page++) {
          if (Date.now() - started > 25 * 60_000) { complete = false; return; }
          setSync(id, { note: `Loading products${query.category_id ? ' of category ' + query.category_id : query.search ? ' for "' + query.search + '"' : ''}, page ${page}` });
          const d = await http(id, 'GET', '/listings', { query: { ...query, per_page: '100', page: String(page) }, wait: 6 });
          setSync(id, { error: '' });
          const rows = arrayIn(d);
          if (page === 1 && baseTotal !== null && num(d?.meta?.total) === baseTotal) return; // the provider ignored the filter: skip it
          for (const r of rows) {
            const group = groupOf(String(r?.title || ''), String(r?.category?.title || ''));
            const price = num(r?.price);
            if (!group || r?.id === undefined || price === null || price <= 0) continue;
            const stock = Math.max(0, num(r.available_stock) ?? 0);
            wanted.set(String(r.id), { id: String(r.id), name: String(r.title || 'Account').slice(0, 200), category: group, price, stock, inStock: stock > 0 }); // price is in USD
          }
          savePartial();
          if (!rows.length || !(Number(d?.meta?.current_page) < Number(d?.meta?.last_page))) return;
          await sleep(4600);
        }
      };
      const attempt = async (query: Record<string, string>, maxPages: number) => {
        try { await pull(query, maxPages); } catch (e: any) { if (e?.status === 401) throw e; lastError = e; complete = false; setSync(id, { error: String(e?.message || e).slice(0, 200) }); }
        savePartial(); await sleep(4600);
      };
      // 1) the provider's main categories (paged, 100 at a time), keeping only the ones named like a wanted platform
      const catIds: string[] = [];
      try {
        for (let pg = 1; pg <= 20; pg++) {
          setSync(id, { note: `Reading categories, page ${pg}` });
          if (pg > 1) await sleep(4600); // AccsZone allows about 15 catalogue requests a minute
          const d = await http(id, 'GET', '/categories', { query: { per_page: '100', page: String(pg) }, wait: 6 });
          const rows = arrayIn(d);
          for (const c of rows) if (c?.id !== undefined && groupOf('', String(c.title || c.name || ''))) catIds.push(String(c.id));
          if (!rows.length || !(Number(d?.meta?.current_page) < Number(d?.meta?.last_page))) break;
        }
      } catch (e: any) { if (e?.status === 401) throw e; lastError = e; complete = false; setSync(id, { error: `Categories: HTTP ${e?.status || '?'} ${String(e?.message || e)}`.slice(0, 240) }); }
      setSync(id, { note: `${new Set(catIds).size} matching categories found` });
      for (const cid of [...new Set(catIds)]) await attempt({ category_id: cid }, 30);
      // 2) no category matched by name: search for each wanted platform instead
      if (!wanted.size) {
        const WORDS = ['facebook', 'tiktok', 'instagram', 'twitter', 'gmail', 'google voice', 'whatsapp', 'telegram', 'threads', 'hotmail', 'outlook', 'yahoo', 'pinterest', 'esim', 'grindr', 'snapchat', 'discord', 'twitch', 'reddit'];
        for (const w of WORDS) await attempt({ search: w }, 10);
      }
      // 3) last resort, like the other site: walk the whole list (the name filter still applies)
      if (!wanted.size) await attempt({}, 100);
      if (!wanted.size && lastError) throw lastError;
      items.push(...(complete && wanted.size ? wanted.values() : merged()));
      if (complete && wanted.size) db.saveMarketCatalog({ id: id + '-done', at: Date.now(), items: [] }); // a full download finished: no new one is needed for 30 minutes
    } else {
      for (const r of arrayIn(await http(id, 'GET', '/products'))) { const n = normalize(r, catNames); if (n) items.push(n); }
    }
    const uniq = [...new Map(items.map(i => [i.id, i])).values()].slice(0, style === 'accszone' ? 20000 : 4000);
    cache.set(id, { at: Date.now(), list: uniq });
    return uniq;
  } catch (e) {
    if (hit) return hit.list;
    throw e;
  }
}

/** One plain request for the category list, so the admin can see exactly what AccsZone answers (or that nothing answers). */
async function diagnoseCatalogue(id: string): Promise<string> {
  const cfg = sourceConfig(id); const t0 = Date.now();
  const left = (blockedUntil.get(id) || 0) - t0;
  if (left > 0) return `Category test skipped: AccsZone is blocking this account for about ${Math.ceil(left / 1000)} more seconds. Do not press anything until then.`;
  const ctrl = new AbortController(); const timer = setTimeout(() => ctrl.abort(), 15_000);
  try {
    const r = await fetch(baseUrl(id) + '/categories?per_page=100&page=1', { headers: { 'X-API-Key': cfg.apiKey, Accept: 'application/json' }, signal: ctrl.signal });
    const text = await r.text(); const ms = Date.now() - t0;
    if (r.status === 429) blockedUntil.set(id, Date.now() + Math.min(330, Math.max(5, Number(r.headers.get('retry-after')) || 30)) * 1000 + 1000);
    let d: any = null; try { d = JSON.parse(text); } catch { /* shown below */ }
    const rows = arrayIn(d); const matched = rows.filter((c: any) => groupOf('', String(c?.title || ''))).map((c: any) => String(c.title));
    return `Category test: HTTP ${r.status} in ${ms}ms, requests left ${r.headers.get('x-ratelimit-remaining') ?? '?'}, retry-after ${r.headers.get('retry-after') ?? 'none'}, ${rows.length} categories, ${matched.length} match (${matched.slice(0, 6).join(', ')})${d ? '' : ' | not JSON: ' + text.slice(0, 120)}${d && d.success === false ? ' | message: ' + String(d.message).slice(0, 120) : ''}`;
  } catch (e: any) { return `Category test failed after ${Date.now() - t0}ms: ${e?.name === 'AbortError' ? 'no answer from AccsZone in 15 seconds' : (e?.cause?.code || e?.message || e)}`; }
  finally { clearTimeout(timer); }
}

// ---- saved catalog: customers are served from the database at once; the provider is refreshed in the background
const REFRESH_MS = 60_000;
const inflight = new Map<string, Promise<MarketItem[]>>();
function refreshInBackground(id: string): Promise<MarketItem[]> {
  const cur = inflight.get(id); if (cur) return cur;
  setSync(id, { running: true, error: '', at: Date.now() });
  const p = fetchCatalog(id, true).then(list => {
    setSync(id, { running: false, found: list.length, finishedAt: Date.now() });
    const prev = db.getMarketCatalog(id);
    if (!prev || meta(id)?.style === 'accszone' || JSON.stringify(prev.items) !== JSON.stringify(list)) db.saveMarketCatalog({ id, at: Date.now(), items: list });
    return list;
  }).finally(() => inflight.delete(id));
  p.catch(e => { const m = `${e?.status ? 'HTTP ' + e.status + ': ' : ''}${String(e?.message || e)}`.slice(0, 240); setSync(id, { running: false, error: m, lastError: m, failedAt: Date.now(), finishedAt: Date.now() }); console.error(`[market] refresh of ${id} failed: ${e?.message}`); });
  return p;
}
/** Instant: memory, then the saved copy. Only waits for the provider the very first time, when nothing is saved yet. */
/** Dollar-priced sources are saved in USD and converted on every read, so a new rate applies at once. */
const inNaira = (id: string, list: MarketItem[]) => meta(id)?.style === 'accszone' ? list.map(i => ({ ...i, price: round2(i.price * usdRate()) })) : list;
export async function getSavedCatalog(id: string): Promise<MarketItem[]> {
  if (id.endsWith('-block') || id.endsWith('-done')) return [];
  const mem = cache.get(id);
  const snap = db.getMarketCatalog(id);
  const best = mem && (!snap || mem.at >= snap.at) ? { at: mem.at, items: mem.list } : snap ? { at: snap.at, items: snap.items as MarketItem[] } : null;
  const slow = meta(id)?.style === 'accszone'; // rate limited: never make a page wait for it
  if (!best) { const f = syncInfo.get(id)?.failedAt; if (slow && f && Date.now() - f < 120_000) return []; const p = refreshInBackground(id); if (slow) { p.catch(() => {}); return []; } return inNaira(id, await p); }
  if (slow) {
    const done = db.getMarketCatalog(id + '-done')?.at || 0; const fin = syncInfo.get(id)?.finishedAt || 0;
    if (Date.now() - done > 30 * 60_000 && Date.now() - fin > 5 * 60_000) refreshInBackground(id).catch(() => {});
  } else if (Date.now() - best.at > REFRESH_MS) refreshInBackground(id).catch(() => {});
  return inNaira(id, best.items);
}
export function startMarketPoller() {
  const tick = () => { for (const s of MARKET_SOURCES) if (!isManual(s.id) && sourceConfig(s.id).enabled && isConfigured(s.id)) (s.style === 'accszone' ? getSavedCatalog(s.id) : refreshInBackground(s.id)).catch(() => {}); };
  setTimeout(tick, 3000);
  setInterval(tick, 5 * 60_000).unref?.();
}

export const sellPrice = (cfg: MarketSourceConfig, it: MarketItem) => {
  const o = cfg.overrides[it.id];
  if (typeof o === 'number' && o > 0) return round2(cfg.id === 'mk4' ? Math.max(o, it.price + 1) : o); // never below dollar cost
  const flat = cfg.categoryMarkup?.[it.category];
  if (typeof flat === 'number') { const p = round2(it.price + flat); return cfg.id ? applyAdjust(cfg.id, p, { decimals: true, floor: it.price }) : p; }
  const raw = Math.max(1, round2(it.price * (1 + cfg.markupPercent / 100) + cfg.markupFixed));
  return cfg.id ? applyAdjust(cfg.id, raw, { decimals: true, floor: it.price }) : raw;
};

const manualStockCount = (productId: string) => db.getMarketStock(productId).filter(i => !i.soldAt).length;
function manualItems(): { p: MarketProduct; stock: number }[] { return db.getMarketProducts().filter(p => p.isActive).map(p => ({ p, stock: manualStockCount(p.id) })); }

// ------------------------------------------------------------------ reading what a provider sent back after a purchase
function flatten(v: any, depth = 0): string[] {
  if (v === null || v === undefined || depth > 4) return [];
  if (typeof v === 'string') return v.trim() ? [v.trim()] : [];
  if (typeof v === 'number') return [String(v)];
  if (Array.isArray(v)) return v.flatMap(x => flatten(x, depth + 1));
  if (typeof v === 'object') {
    for (const k of ['key', 'credentials', 'credential', 'account', 'content', 'value', 'data', 'login', 'details']) if (v[k] !== undefined) { const r = flatten(v[k], depth + 1); if (r.length) return r; }
    return [JSON.stringify(v)];
  }
  return [];
}
function extractKeys(resp: any): string[] {
  for (const k of ['keys', 'credentials', 'accounts', 'items', 'logs', 'delivery', 'data', 'details']) if (resp?.[k] !== undefined) { const r = flatten(resp[k]); if (r.length) return r.flatMap(x => (typeof resp[k] === 'string' ? x.split(/\r?\n/).filter(Boolean) : [x])); }
  return [];
}
const pickOrderId = (r: any) => String(r?.order_id ?? r?.id ?? r?.data?.order_id ?? r?.data?.id ?? '');
const pickCharge = (r: any): number | null => num(r?.charge ?? r?.total ?? r?.total_price ?? r?.price ?? r?.amount ?? r?.data?.charge ?? r?.data?.total);

function refundCustomer(o: MarketOrder, why: string) {
  const user = db.getUserById(o.userId);
  const now = Date.now();
  db.updateMarketOrder(o.id, { refunded: true, refundAmount: o.charge, status: 'REFUNDED' });
  if (!user) return;
  const bal = round2(user.balance + o.charge);
  db.updateUser(user.id, { balance: bal });
  db.addTransaction({ id: 'tx_ref_' + now + '_' + Math.random().toString(36).substring(2, 6), userId: user.id, type: 'REFUND', amount: o.charge, balanceAfter: bal, description: `${why} (marketplace order ${o.orderNo})`, referenceId: o.id, createdAt: now });
  db.addNotification({ id: 'notif_' + now + '_r', userId: user.id, title: 'Marketplace refund', message: `₦${o.charge.toLocaleString()} for order ${o.orderNo} was returned to your wallet.`, type: 'REFUND_COMPLETED', read: false, createdAt: now });
}

// ------------------------------------------------------------------ routes
interface Deps {
  requireAuth: (req: Request, res: Response, next: NextFunction) => any;
  requireAdmin: (req: Request, res: Response, next: NextFunction) => any;
  requireAdminOrBot: (req: Request, res: Response, next: NextFunction) => any;
  audit: (req: Request, action: string, target?: { type?: string; id?: string; label?: string }, details?: string) => void;
}

const clean = (v: unknown, max: number) => String(v ?? '').replace(/\r\n/g, '\n').trim().slice(0, max);

function customerMessage(e: MarketError): string {
  if (e.status === 409 || /stock|not enough/i.test(e.code + e.message)) return 'Sorry, this item just sold out or does not have enough left. Please try a smaller quantity or another item.';
  if (e.status === 429) return 'Too many requests right now. Please wait a moment and try again.';
  if (e.status === 404) return 'This item is no longer available.';
  return 'This item cannot be bought right now. You were not charged. Please try again later or choose another.';
}

export function registerMarketRoutes(app: Express, deps: Deps) {
  const { requireAuth, requireAdmin, requireAdminOrBot, audit } = deps;
  registerLogoRoutes(app, { requireAdmin, audit });

  const available = (id: string) => meta(id) && sourceConfig(id).enabled && isConfigured(id) && featureOn(id);

  // ---- customers
  app.get('/api/market/sources', requireAuth, (_req, res) => {
    res.json({ sources: MARKET_SOURCES.filter(s => available(s.id) && (!isManual(s.id) || manualItems().length > 0)).map(s => ({ id: s.id, label: sourceConfig(s.id).label })) });
  });

  type Row = { id: string; name: string; category: string; price: number; stock: number | null; inStock: boolean; description?: string };
  const listFor = async (id: string) => {
    const cfg = sourceConfig(id);
    let rows: Row[];
    if (isManual(id)) rows = manualItems().map(({ p, stock }) => ({ id: p.id, name: p.name, category: p.category || 'Other', price: p.price, stock, inStock: stock > 0, description: p.description }));
    else {
      const hidden = new Set(cfg.hidden);
      rows = (await getSavedCatalog(id)).filter(i => !hidden.has(i.id)).map(i => ({ id: i.id, name: i.name, category: i.category, price: sellPrice(cfg, i), stock: i.stock, inStock: i.inStock }));
    }
    if (hideOutOfStock()) rows = rows.filter(r => r.inStock);
    const groups = new Map<string, Row[]>();
    for (const r of rows) { const a = groups.get(r.category) || []; a.push(r); groups.set(r.category, a); }
    return [...groups.entries()].sort((a, b) => byPopularity(a[0], b[0])).map(([category, products]) => ({ category, products }));
  };
  const visibleSources = () => MARKET_SOURCES.filter(s => available(s.id) && (!isManual(s.id) || manualItems().length > 0));

  app.get('/api/market/:source/products', requireAuth, async (req, res) => {
    const id = req.params.source;
    if (!meta(id) || !available(id)) return res.status(404).json({ error: 'This marketplace is not available yet.' });
    try { res.json({ categories: await listFor(id) }); }
    catch { res.status(502).json({ error: 'The marketplace is not available right now. Please try again shortly.' }); }
  });

  /** Everything for the Marketplace page in one request, served from the saved catalog so it opens instantly. */
  app.get('/api/market/home', requireAuth, async (_req, res) => {
    const out = await Promise.all(visibleSources().map(async s => {
      try { return { id: s.id, label: sourceConfig(s.id).label, categories: await listFor(s.id), error: '' }; }
      catch { return { id: s.id, label: sourceConfig(s.id).label, categories: [], error: 'Not available right now. Please try again shortly.' }; }
    }));
    res.json({ sources: out });
  });

  app.post('/api/market/buy', requireAuth, async (req, res) => {
    const authUser = (req as any).user as User;
    const sourceId = String(req.body?.sourceId || '');
    const productId = String(req.body?.productId || '');
    const qty = Number(req.body?.quantity ?? 1);
    if (!meta(sourceId) || !available(sourceId)) return res.status(404).json({ error: 'This marketplace is not available.' });
    if (!Number.isInteger(qty) || qty < 1 || qty > MAX_QTY) return res.status(400).json({ error: `You can buy between 1 and ${MAX_QTY} at a time.` });
    const cfg = sourceConfig(sourceId);
    const now = Date.now();
    const orderId = 'mkt_' + now + '_' + Math.random().toString(36).substring(2, 6);
    const base = { id: orderId, sourceId, sourceLabel: cfg.label, quantity: qty, refunded: false, refundAmount: 0, createdAt: now };

    const finish = (o: MarketOrder, balance: number) => {
      db.addMarketOrder(o);
      db.addTransaction({ id: 'tx_pur_' + now + '_' + Math.random().toString(36).substring(2, 6), userId: o.userId, type: 'PURCHASE', amount: o.charge, balanceAfter: balance, description: `Marketplace: ${qty} × ${o.productName} (order ${o.orderNo})`, referenceId: o.id, createdAt: now });
      db.addNotification({ id: 'notif_' + now, userId: o.userId, title: o.status === 'REVIEW' ? 'Order is being confirmed' : 'Purchase complete', message: o.status === 'REVIEW' ? `Order ${o.orderNo} is being confirmed. If it cannot be delivered your money is returned.` : `Your order ${o.orderNo} is ready. Open Marketplace > My orders.`, type: 'PURCHASE_SUCCESS', read: false, createdAt: now });
      return { success: true, newBalance: balance, order: customerOrder(o) };
    };

    // ---- your own stock: everything happens without waiting, so one account can never be sold twice
    if (isManual(sourceId)) {
      const p = db.getMarketProductById(productId);
      if (!p || !p.isActive) return res.status(404).json({ error: 'This item is not available.' });
      const user = db.getUserById(authUser.id)!;
      if (user.isRestricted) return res.status(403).json({ error: 'Your account is restricted and cannot buy right now. Please contact support.' });
      const charge = deal(req, res, round2(p.price * qty), true); if (charge === null) return;
      if (manualStockCount(p.id) < qty) return res.status(409).json({ error: 'Sorry, there is not enough left of this item.' });
      if (user.balance < charge) return res.status(400).json({ error: `Insufficient wallet balance. This costs ₦${charge.toLocaleString()} but you have ₦${user.balance.toLocaleString()}. Please fund your wallet.`, requiredAmount: charge, currentBalance: user.balance });
      const items = db.takeMarketStock(p.id, qty, orderId)!;
      const balance = round2(user.balance - charge);
      db.updateUser(user.id, { balance });
      return res.json(finish({ ...base, orderNo: db.newOrderNo(), providerOrderId: '', productId: p.id, productName: p.name, category: p.category || 'Other', userId: user.id, customerName: user.name, customerEmail: user.email, charge, cost: round2(p.costPrice * qty), keys: items.map(i => i.content), status: 'DELIVERED', note: '' }, balance));
    }

    // ---- provider sources
    let item: MarketItem | undefined;
    try {
      const stale = (cache.get(sourceId)?.at || 0) < now - 20_000;
      item = (meta(sourceId)!.style === 'accszone' ? await getSavedCatalog(sourceId) : await fetchCatalog(sourceId, stale)).find(i => i.id === productId);
    } catch { return res.status(502).json({ error: 'The marketplace is not available right now. Please try again shortly.' }); }
    if (!item || cfg.hidden.includes(item.id)) return res.status(404).json({ error: 'This item is no longer available.' });
    if (!item.inStock || (item.stock !== null && item.stock < qty)) return res.status(409).json({ error: 'Sorry, there is not enough left of this item.' });

    const unit = sellPrice(cfg, item);
    const charge = deal(req, res, round2(unit * qty), true); if (charge === null) return;
    const user = db.getUserById(authUser.id)!;
    if (user.isRestricted) return res.status(403).json({ error: 'Your account is restricted and cannot buy right now. Please contact support.' });
    if (user.balance < charge) return res.status(400).json({ error: `Insufficient wallet balance. This costs ₦${charge.toLocaleString()} but you have ₦${user.balance.toLocaleString()}. Please fund your wallet.`, requiredAmount: charge, currentBalance: user.balance });
    db.updateUser(user.id, { balance: round2(user.balance - charge) }); // hold the money before calling the provider
    const release = () => { const u = db.getUserById(user.id); if (u) db.updateUser(user.id, { balance: round2(u.balance + charge) }); };

    let providerOrderId = ''; let keys: string[] = []; let cost = round2(item.price * qty); let status: MarketOrder['status'] = 'DELIVERED'; let note = '';
    try {
      const style = meta(sourceId)!.style;
      const r = style === 'accszone'
        ? await http(sourceId, 'POST', '/purchase', { body: { ad_id: Number(item.id), quantity: qty, client_reference: uuidFrom(orderId) } }).then(d => {
            const x = d?.data || {}; const usd = Number(x.amount);
            return { order_id: x.order_id, charge: usd > 0 ? round2(usd * usdRate()) : undefined, keys: (Array.isArray(x.accounts) ? x.accounts : []).map(accountText) };
          })
        : style === 'v1'
        ? await http(sourceId, 'POST', '/buy', { body: { product: Number.isNaN(Number(item.id)) ? item.id : Number(item.id), quantity: qty } })
        : await http(sourceId, 'POST', '/orders', { body: { product_id: Number.isNaN(Number(item.id)) ? item.id : Number(item.id), quantity: qty } });
      providerOrderId = pickOrderId(r);
      const c = pickCharge(r); if (c !== null) cost = round2(c);
      keys = extractKeys(r);
      if (keys.length === 0) { status = 'REVIEW'; note = `The provider accepted the order but no accounts could be read from its answer. Raw answer: ${JSON.stringify(r).slice(0, 1500)}`; }
      if (style !== 'accszone') { cache.delete(sourceId); refreshInBackground(sourceId).catch(() => {}); }
    } catch (e: any) {
      const err = e instanceof MarketError ? e : new MarketError('Unexpected error', 500, true);
      console.error(`[market] buy failed on ${sourceId} (product ${item.id}): ${err.status} ${err.message}`);
      if (err.status === 409) { cache.delete(sourceId); refreshInBackground(sourceId).catch(() => {}); }
      if (!err.ambiguous) { release(); return res.status(err.status === 409 ? 409 : 400).json({ error: customerMessage(err) }); }
      status = 'REVIEW'; note = `Provider did not confirm: ${err.message}`; // might have gone through: keep the money held for the admin to decide
    }
    const balance = db.getUserById(user.id)!.balance;
    res.json(finish({ ...base, orderNo: db.newOrderNo(), providerOrderId, productId: item.id, productName: item.name, category: item.category, userId: user.id, customerName: user.name, customerEmail: user.email, charge, cost, keys, status, note }, balance));
  });

  const customerOrder = (o: MarketOrder) => ({
    id: o.id, orderNo: o.orderNo, sourceLabel: o.sourceLabel, productName: o.productName, category: o.category, quantity: o.quantity, charge: o.charge,
    status: o.status, keys: o.status === 'DELIVERED' ? o.keys : [], refunded: o.refunded, refundAmount: o.refundAmount, createdAt: o.createdAt
  });
  app.get('/api/market/orders', requireAuth, (req, res) => {
    const user = (req as any).user as User;
    res.json({ orders: db.getMarketOrdersByUser(user.id).slice(0, 200).map(customerOrder) });
  });

  // ---- admin: sources
  const mask = (k: string) => (!k ? 'Not set' : k.length >= 16 ? `${k.slice(0, 4)}...${k.slice(-4)}` : 'Saved');
  const sourceOr404 = (req: Request, res: Response) => { if (!meta(req.params.source)) { res.status(404).json({ error: 'Unknown source.' }); return null; } return req.params.source; };

  app.get('/api/admin/market/sources', requireAdmin, (_req, res) => {
    res.json({ sources: MARKET_SOURCES.map(s => { const c = sourceConfig(s.id); return { id: s.id, manual: s.style === 'manual', defaultLabel: s.defaultLabel, label: c.label, apiUrl: c.apiUrl, keyConfigured: !!c.apiKey, keyMasked: mask(c.apiKey), enabled: c.enabled, markupPercent: c.markupPercent, markupFixed: c.markupFixed, hiddenCount: c.hidden.length, overrideCount: Object.keys(c.overrides).length, available: !!available(s.id) }; }) });
  });

  app.put('/api/admin/market/:source/settings', requireAdmin, (req, res) => {
    const id = sourceOr404(req, res); if (!id) return;
    const b = req.body || {}; const cur = sourceConfig(id); const next: MarketSourceConfig = { ...cur };
    if (b.label !== undefined) { const l = clean(b.label, 40); if (!l) return res.status(400).json({ error: 'The name cannot be empty.' }); next.label = l; }
    if (b.enabled !== undefined) next.enabled = !!b.enabled;
    if (b.markupPercent !== undefined) { const m = Number(b.markupPercent); if (!Number.isFinite(m) || m < 0 || m > 1000) return res.status(400).json({ error: 'Profit percent must be between 0 and 1000.' }); next.markupPercent = m; }
    if (b.markupFixed !== undefined) { const m = Number(b.markupFixed); if (!Number.isFinite(m) || m < 0 || m > 1_000_000) return res.status(400).json({ error: 'Fixed profit must be 0 or more.' }); next.markupFixed = m; }
    if (!isManual(id)) {
      if (b.apiUrl !== undefined) { const u = String(b.apiUrl).trim(); if (u && !/^https:\/\/\S+$/i.test(u)) return res.status(400).json({ error: 'The API address must start with https://' }); next.apiUrl = u; }
      if (b.apiKey !== undefined && String(b.apiKey).trim()) next.apiKey = String(b.apiKey).trim();
    }
    db.updateSettings({ market: { ...(db.getSettings().market || {}), [id]: next } });
    cache.delete(id);
    if (!isManual(id) && next.enabled && next.apiKey) refreshInBackground(id).catch(() => {});
    audit(req, 'MARKET_SETTINGS', { type: 'market-source', id }, `Changed: ${Object.keys(b).filter(k => k !== 'apiKey').join(', ')}${b.apiKey ? ', apiKey' : ''}`);
    res.json({ success: true });
  });

  /** Checks the key works and shows what the provider really sends, so a wrong address or layout is easy to spot. */
  app.post('/api/admin/market/:source/test', requireAdmin, async (req, res) => {
    const id = sourceOr404(req, res); if (!id || isManual(id)) return res.status(400).json({ error: 'Nothing to test here.' });
    try {
      if (meta(id)!.style === 'accszone') {
        const d = await http(id, 'GET', '/user/balance');
        const diag = await diagnoseCatalogue(id);
        if (!syncInfo.get(id)?.running) refreshInBackground(id).catch(() => {});
        const n = (await getSavedCatalog(id)).length;
        return res.json({ ok: true, balance: d?.data?.balance ?? null, currency: 'USD', products: n, sample: (() => { const si = syncInfo.get(id); const st = si ? `${si.running ? 'Download running' : 'Download finished'}, ${si.found} products found${si.note ? `. Now: ${si.note}` : ''}${(si.error || si.lastError) ? `. Last problem: ${si.error || si.lastError}` : ''}.` : 'No download has run yet.'; return `Key works. ${n} saved products. ${st} ${diag}`; })(), rawBalance: '' });
      }
      const bal = await http(id, 'GET', '/balance');
      const list = await refreshInBackground(id);
      const sample = list[0];
      res.json({ ok: true, balance: bal?.balance ?? bal?.data?.balance ?? null, currency: bal?.currency ?? bal?.data?.currency ?? '', products: list.length, sample: sample ? `${sample.name} • ${sample.category} • ₦${sample.price} • stock ${sample.stock ?? 'unknown'}` : 'No products were returned.', rawBalance: JSON.stringify(bal).slice(0, 300) });
    } catch (e: any) { res.json({ ok: false, error: e.message || 'Failed', status: e.status || 0 }); }
  });

  app.get('/api/admin/market/:source/categories', requireAdmin, async (req, res, next) => {
    if (isManual(String(req.params.source))) return next();
    const id = sourceOr404(req, res); if (!id) return;
    try {
      const cfg = sourceConfig(id);
      const counts = new Map<string, number>();
      for (const i of await getSavedCatalog(id)) counts.set(i.category, (counts.get(i.category) || 0) + 1);
      const si = syncInfo.get(id);
      res.json({ categories: [...counts.keys()].sort(byPopularity).map(name => ({ name, products: counts.get(name)!, markup: cfg.categoryMarkup?.[name] ?? null })), sync: si ? { running: si.running, found: si.found, note: si.note, error: si.error || si.lastError || '' } : null });
    } catch (e: any) { res.status(502).json({ error: e.message || 'Could not load categories.' }); }
  });

  /** body: { category, amount } adds that many naira to cost; amount null resets. */
  app.post('/api/admin/market/:source/category-markup', requireAdmin, (req, res) => {
    const id = sourceOr404(req, res); if (!id || isManual(id)) return;
    const category = clean(req.body?.category, 80); const amount = req.body?.amount;
    if (!category) return res.status(400).json({ error: 'Choose a category.' });
    const cfg = sourceConfig(id); const map = { ...(cfg.categoryMarkup || {}) };
    if (amount === null || amount === '' || amount === undefined) delete map[category];
    else { const n = Number(amount); if (!Number.isFinite(n) || n < 0 || n > 1_000_000) return res.status(400).json({ error: 'Type 0 or more.' }); map[category] = n; }
    db.updateSettings({ market: { ...(db.getSettings().market || {}), [id]: { ...cfg, categoryMarkup: map } } });
    audit(req, 'MARKET_SETTINGS', { type: 'market-source', id, label: category }, `Category markup: ${map[category] ?? 'reset'}`);
    res.json({ success: true });
  });

  app.get('/api/admin/market/:source/products', requireAdmin, async (req, res, next) => {
    // Your own stock ("manual") has its own list further down: let that route answer instead of this provider one.
    if (isManual(String(req.params.source))) return next();
    const id = sourceOr404(req, res); if (!id) return;
    try {
      const cfg = sourceConfig(id); const hidden = new Set(cfg.hidden);
      if (req.query.refresh === '1') { const p = refreshInBackground(id); if (id !== 'mk4') await p; else p.catch(() => {}); }
      const only = String(req.query.category || '');
      const list = (await getSavedCatalog(id)).filter(i => !only || i.category === only);
      res.json({ products: list.map(i => ({ ...i, sellPrice: sellPrice(cfg, i), hidden: hidden.has(i.id), override: cfg.overrides[i.id] ?? null })) });
    } catch (e: any) { res.status(e.status && e.status < 600 ? 502 : 502).json({ error: e.message || 'Could not load products.' }); }
  });

  app.post('/api/admin/market/:source/hidden', requireAdmin, (req, res) => {
    const id = sourceOr404(req, res); if (!id) return;
    const ids: string[] = Array.isArray(req.body?.ids) ? req.body.ids.map(String).slice(0, 5000) : [];
    const cfg = sourceConfig(id); const set = new Set(cfg.hidden);
    for (const x of ids) req.body.hidden ? set.add(x) : set.delete(x);
    db.updateSettings({ market: { ...(db.getSettings().market || {}), [id]: { ...cfg, hidden: [...set] } } });
    audit(req, 'MARKET_VISIBILITY', { type: 'market-source', id }, `${req.body.hidden ? 'Hid' : 'Showed'} ${ids.length} products`);
    res.json({ success: true });
  });

  app.post('/api/admin/market/:source/override', requireAdmin, (req, res) => {
    const id = sourceOr404(req, res); if (!id) return;
    const pid = String(req.body?.productId || ''); const price = req.body?.price;
    if (!pid) return res.status(400).json({ error: 'Missing product.' });
    const cfg = sourceConfig(id); const overrides = { ...cfg.overrides };
    if (price === null || price === '' || price === undefined) delete overrides[pid];
    else { const n = Number(price); if (!Number.isFinite(n) || n <= 0 || n > 10_000_000) return res.status(400).json({ error: 'Type a price above zero.' }); overrides[pid] = round2(n); }
    db.updateSettings({ market: { ...(db.getSettings().market || {}), [id]: { ...cfg, overrides } } });
    audit(req, 'MARKET_PRICE_OVERRIDE', { type: 'market-source', id, label: pid }, price ? `₦${price}` : 'Removed');
    res.json({ success: true });
  });

  /** Price many provider items at once. body: { ids, percent } sets cost + percent; { ids, price } an exact price; { ids, reset: true } back to automatic. */
  app.post('/api/admin/market/:source/override-bulk', requireAdmin, async (req, res) => {
    const id = sourceOr404(req, res); if (!id || isManual(id)) return res.status(400).json({ error: 'Not for your own stock.' });
    const ids: string[] = Array.isArray(req.body?.ids) ? req.body.ids.map(String).slice(0, 5000) : [];
    if (!ids.length) return res.status(400).json({ error: 'Choose at least one item.' });
    try {
      const cfg = sourceConfig(id); const overrides = { ...cfg.overrides };
      if (req.body?.reset) { for (const x of ids) delete overrides[x]; }
      else if (req.body?.percent !== undefined && req.body?.percent !== '') {
        const n = Number(req.body.percent); if (!Number.isFinite(n) || n < -50 || n > 1000) return res.status(400).json({ error: 'Percent must be between -50 and 1000.' });
        const list = await getSavedCatalog(id); const byId = new Map(list.map((i: any) => [i.id, i]));
        for (const x of ids) { const it: any = byId.get(x); if (it && it.price > 0) overrides[x] = Math.max(1, round2(it.price * (1 + n / 100))); }
      } else {
        const n = Number(req.body?.price); if (!Number.isFinite(n) || n <= 0 || n > 10_000_000) return res.status(400).json({ error: 'Type a price above zero.' });
        for (const x of ids) overrides[x] = round2(n);
      }
      db.updateSettings({ market: { ...(db.getSettings().market || {}), [id]: { ...cfg, overrides } } });
      audit(req, 'MARKET_PRICE_OVERRIDE', { type: 'market-source', id }, `${ids.length} items`);
      res.json({ success: true });
    } catch (e: any) { res.status(502).json({ error: e.message || 'Could not save the prices.' }); }
  });

  // ---- admin: your own stock
  const manualView = (p: MarketProduct) => { const items = db.getMarketStock(p.id); return { ...p, stock: items.filter(i => !i.soldAt).length, sold: items.filter(i => i.soldAt).length }; };
  // Categories: a saved list (so an empty category can exist) plus every category a product already uses.
  const savedCats = (): string[] => { const v = (db.getSettings() as any).manualCategories; return Array.isArray(v) ? v.map(String) : []; };
  const catList = () => {
    const counts = new Map<string, number>(); for (const c of savedCats()) counts.set(c, 0);
    for (const p of db.getMarketProducts()) counts.set(p.category, (counts.get(p.category) || 0) + 1);
    return [...counts].map(([name, products]) => ({ name, products })).sort((a, b) => a.name.localeCompare(b.name));
  };
  app.get('/api/admin/market/manual/categories', requireAdmin, (_req, res) => { res.json({ categories: catList() }); });
  app.post('/api/admin/market/manual/categories', requireAdmin, (req, res) => {
    const name = clean(req.body?.name, 60); if (!name) return res.status(400).json({ error: 'Type the category name.' });
    if (catList().some(c => c.name.toLowerCase() === name.toLowerCase())) return res.status(400).json({ error: 'That category already exists.' });
    db.updateSettings({ manualCategories: [...savedCats(), name] } as any);
    audit(req, 'MARKET_CATEGORY_CREATED', { type: 'market-category', id: name, label: name });
    res.json({ success: true, categories: catList() });
  });
  app.put('/api/admin/market/manual/categories', requireAdmin, (req, res) => {
    const from = clean(req.body?.from, 60), to = clean(req.body?.to, 60);
    if (!from || !to) return res.status(400).json({ error: 'Type the new name.' });
    if (from !== to && catList().some(c => c.name.toLowerCase() === to.toLowerCase())) return res.status(400).json({ error: 'A category with that name already exists.' });
    for (const p of db.getMarketProducts().filter(x => x.category === from)) db.updateMarketProduct(p.id, { category: to });
    db.updateSettings({ manualCategories: [...new Set(savedCats().map(c => c === from ? to : c))] } as any);
    audit(req, 'MARKET_CATEGORY_RENAMED', { type: 'market-category', id: to, label: `${from} -> ${to}` });
    res.json({ success: true, categories: catList() });
  });
  app.delete('/api/admin/market/manual/categories', requireAdmin, (req, res) => {
    const name = clean(req.query.name as string, 60);
    if (db.getMarketProducts().some(p => p.category === name)) return res.status(400).json({ error: 'Move or delete the products in this category first.' });
    db.updateSettings({ manualCategories: savedCats().filter(c => c !== name) } as any);
    audit(req, 'MARKET_CATEGORY_DELETED', { type: 'market-category', id: name, label: name });
    res.json({ success: true, categories: catList() });
  });

  /**
   * Add products WITH their accounts in one go. body: { category, rows: [{ name, price, costPrice?, description?, items: string[] }] }
   * A product with the same name and category is reused, so pasting more later just adds stock.
   */
  app.post('/api/admin/market/manual/import', requireAdmin, (req, res) => {
    const category = clean(req.body?.category, 60) || 'Other';
    const rows: any[] = Array.isArray(req.body?.rows) ? req.body.rows.slice(0, 500) : [];
    if (!rows.length) return res.status(400).json({ error: 'Add at least one product.' });
    let products = 0, items = 0; const now = Date.now(); let n = 0;
    for (const r of rows) {
      const name = clean(r?.name, 120); const price = Number(r?.price);
      const list: string[] = (Array.isArray(r?.items) ? r.items : []).map((x: any) => String(x).trim()).filter(Boolean);
      if (!name) return res.status(400).json({ error: 'Every product needs a name.' });
      if (!Number.isFinite(price) || price <= 0 || price > 10_000_000) return res.status(400).json({ error: `Type a price above zero for "${name}".` });
      if (list.some(x => x.length > 4000)) return res.status(400).json({ error: `An account for "${name}" is too long (4000 characters at most).` });
      let p = db.getMarketProducts().find(x => x.category === category && x.name.toLowerCase() === name.toLowerCase());
      if (!p) {
        p = { id: 'mkp_' + now + '_' + (n++) + '_' + Math.random().toString(36).substring(2, 5), name, description: clean(r?.description, 1000), category, price: round2(price), costPrice: round2(Math.max(0, Number(r?.costPrice) || 0)), isActive: true, createdAt: now };
        db.addMarketProduct(p); products++;
      }
      if (list.length) { db.addMarketStock(list.map((content, i) => ({ id: 'mks_' + now + '_' + (n++) + '_' + i + '_' + Math.random().toString(36).substring(2, 5), productId: p!.id, content, createdAt: now + i, soldAt: null, orderId: '' }))); items += list.length; }
    }
    if (!savedCats().includes(category)) db.updateSettings({ manualCategories: [...savedCats(), category] } as any);
    audit(req, 'MARKET_BULK_IMPORT', { type: 'market-category', id: category, label: category }, `${products} products, ${items} accounts`);
    res.json({ success: true, products, items });
  });

  app.get('/api/admin/market/manual/products', requireAdminOrBot, (_req, res) => { res.json({ products: db.getMarketProducts().map(manualView) }); });

  const readManual = (b: any, cur?: MarketProduct) => {
    const d: Partial<MarketProduct> = {};
    if (b.name !== undefined || !cur) { d.name = clean(b.name, 120); if (!d.name) return { error: 'Please type a name.' }; }
    if (b.description !== undefined) d.description = clean(b.description, 1000);
    if (b.category !== undefined || !cur) d.category = clean(b.category, 60) || 'Other';
    if (b.price !== undefined || !cur) { const n = Number(b.price); if (!Number.isFinite(n) || n <= 0 || n > 10_000_000) return { error: 'Please type a price above zero.' }; d.price = round2(n); }
    if (b.costPrice !== undefined) { const n = Number(b.costPrice || 0); if (!Number.isFinite(n) || n < 0) return { error: 'Cost must be 0 or more.' }; d.costPrice = round2(n); }
    if (b.isActive !== undefined) d.isActive = !!b.isActive;
    return { data: d };
  };
  app.post('/api/admin/market/manual/products', requireAdmin, (req, res) => {
    const r = readManual(req.body || {}); if (r.error) return res.status(400).json({ error: r.error });
    const p: MarketProduct = { id: 'mkp_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6), name: '', description: '', category: 'Other', price: 0, costPrice: 0, isActive: true, createdAt: Date.now(), ...r.data };
    db.addMarketProduct(p); audit(req, 'MARKET_PRODUCT_CREATED', { type: 'market-product', id: p.id, label: p.name });
    res.json({ success: true, product: manualView(p) });
  });
  app.put('/api/admin/market/manual/products/:id', requireAdmin, (req, res) => {
    const cur = db.getMarketProductById(req.params.id); if (!cur) return res.status(404).json({ error: 'Product not found.' });
    const r = readManual(req.body || {}, cur); if (r.error) return res.status(400).json({ error: r.error });
    const p = db.updateMarketProduct(cur.id, r.data!)!; audit(req, 'MARKET_PRODUCT_UPDATED', { type: 'market-product', id: p.id, label: p.name });
    res.json({ success: true, product: manualView(p) });
  });
  app.delete('/api/admin/market/manual/products/:id', requireAdmin, (req, res) => {
    const p = db.getMarketProductById(req.params.id); if (!p) return res.status(404).json({ error: 'Product not found.' });
    if (db.getMarketStock(p.id).some(i => i.soldAt)) { db.updateMarketProduct(p.id, { isActive: false }); audit(req, 'MARKET_PRODUCT_HIDDEN', { type: 'market-product', id: p.id, label: p.name }); return res.json({ success: true, hidden: true }); }
    db.deleteMarketProduct(p.id); audit(req, 'MARKET_PRODUCT_DELETED', { type: 'market-product', id: p.id, label: p.name });
    res.json({ success: true, hidden: false });
  });
  app.get('/api/admin/market/manual/products/:id/stock', requireAdmin, (req, res) => {
    res.json({ items: db.getMarketStock(req.params.id).sort((a, b) => b.createdAt - a.createdAt).slice(0, 500) });
  });
  /** Paste many accounts at once: one per line, or separated by blank lines when each account has several lines. */
  app.post('/api/admin/market/manual/products/:id/stock', requireAdmin, (req, res) => {
    const p = db.getMarketProductById(req.params.id); if (!p) return res.status(404).json({ error: 'Product not found.' });
    const text = String(req.body?.text || '').replace(/\r\n/g, '\n');
    const parts = (req.body?.mode === 'blank' ? text.split(/\n\s*\n/) : text.split('\n')).map(s => s.trim()).filter(Boolean);
    if (parts.length === 0) return res.status(400).json({ error: 'Paste at least one account.' });
    if (parts.length > 5000) return res.status(400).json({ error: 'Add up to 5000 at a time.' });
    if (parts.some(s => s.length > 4000)) return res.status(400).json({ error: 'One item is too long (4000 characters at most).' });
    const now = Date.now();
    db.addMarketStock(parts.map((content, i) => ({ id: 'mks_' + now + '_' + i + '_' + Math.random().toString(36).substring(2, 5), productId: p.id, content, createdAt: now + i, soldAt: null, orderId: '' })));
    audit(req, 'MARKET_STOCK_ADDED', { type: 'market-product', id: p.id, label: p.name }, `${parts.length} items`);
    res.json({ success: true, added: parts.length });
  });
  app.delete('/api/admin/market/manual/stock/:itemId', requireAdmin, (req, res) => {
    if (!db.deleteMarketStockItem(req.params.itemId)) return res.status(404).json({ error: 'Item not found or already sold.' });
    res.json({ success: true });
  });

  // ---- admin: orders (every one shows where it came from)
  app.get('/api/admin/market/orders', requireAdminOrBot, (req, res) => {
    const q = String(req.query.search || '').trim().toLowerCase().replace(/^#/, ''); const source = String(req.query.source || ''); const status = String(req.query.status || '');
    let list = db.getMarketOrders();
    if (source) list = list.filter(o => o.sourceId === source);
    if (status) list = list.filter(o => o.status === status);
    if (q) list = list.filter(o => o.orderNo.toLowerCase().includes(q) || o.productName.toLowerCase().includes(q) || o.customerEmail.toLowerCase().includes(q) || o.customerName.toLowerCase().includes(q) || o.providerOrderId === q || o.keys.some(k => k.toLowerCase().includes(q)));
    res.json({ orders: list.slice(0, 300) });
  });

  app.post('/api/admin/market/orders/:id/refund', requireAdmin, (req, res) => {
    const o = db.getMarketOrderById(req.params.id); if (!o) return res.status(404).json({ error: 'Order not found.' });
    if (o.refunded) return res.status(400).json({ error: 'This order has already been refunded.' });
    const reason = clean(req.body?.reason, 200); if (!reason) return res.status(400).json({ error: 'Please type a short reason for the refund.' });
    refundCustomer(o, `Admin refund: ${reason}`);
    db.updateMarketOrder(o.id, { note: `Refunded by admin: ${reason}` });
    audit(req, 'MARKET_REFUNDED', { type: 'market-order', id: o.id, label: o.orderNo }, `₦${o.charge} to ${o.customerEmail} (${o.sourceLabel}). Reason: ${reason}`);
    res.json({ success: true });
  });

  /** For an order stuck in "being confirmed": paste the accounts you got from the provider and deliver them. */
  app.post('/api/admin/market/orders/:id/deliver', requireAdmin, (req, res) => {
    const o = db.getMarketOrderById(req.params.id); if (!o) return res.status(404).json({ error: 'Order not found.' });
    if (o.status !== 'REVIEW') return res.status(400).json({ error: 'Only orders that are being confirmed can be delivered by hand.' });
    const keys = String(req.body?.keys || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean).slice(0, 200);
    if (keys.length === 0) return res.status(400).json({ error: 'Paste the accounts to deliver, one per line.' });
    db.updateMarketOrder(o.id, { keys, status: 'DELIVERED', note: `Delivered by admin. ${o.note}`.slice(0, 1800) });
    db.addNotification({ id: 'notif_' + Date.now(), userId: o.userId, title: 'Your order is ready', message: `Order ${o.orderNo} is ready. Open Marketplace > My orders.`, type: 'PURCHASE_SUCCESS', read: false, createdAt: Date.now() });
    audit(req, 'MARKET_DELIVERED_MANUALLY', { type: 'market-order', id: o.id, label: o.orderNo }, `${keys.length} items`);
    res.json({ success: true });
  });
}
