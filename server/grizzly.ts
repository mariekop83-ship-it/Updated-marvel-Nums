import { db, DiagnosticsLog } from './db.js';
import { applyAdjust } from './priceAdjust.js';
import { fixedPrice, tierPrice, featureOn } from './pricingCore.js';

/**
 * Grizzly SMS (customer API, "sms-activate" style): one address, an `action` and our api_key.
 * Prices come in US dollars, so every price is converted to naira with the admin's rate and the profit markup is added.
 * The key lives in Admin > Provider & Diagnostics (or the GRIZZLY_API_KEY setting), never in the code.
 */
export function resolveFlagForCountry(name: string, code: string): string {
  const cleanName = (name || '').toLowerCase().trim();
  const cleanCode = (code || '').toUpperCase().trim();

  const map: Record<string, string> = {
    'us': '🇺🇸', 'usa': '🇺🇸', 'united states': '🇺🇸',
    'gb': '🇬🇧', 'uk': '🇬🇧', 'united kingdom': '🇬🇧',
    'ca': '🇨🇦', 'canada': '🇨🇦',
    'ng': '🇳🇬', 'nigeria': '🇳🇬',
    'gh': '🇬🇭', 'ghana': '🇬🇭',
    'ke': '🇰🇪', 'kenya': '🇰🇪',
    'za': '🇿🇦', 'south africa': '🇿🇦',
    'de': '🇩🇪', 'germany': '🇩🇪',
    'fr': '🇫🇷', 'france': '🇫🇷',
    'nl': '🇳🇱', 'netherlands': '🇳🇱',
    'in': '🇮🇳', 'india': '🇮🇳',
    'br': '🇧🇷', 'brazil': '🇧🇷',
    'ph': '🇵🇭', 'philippines': '🇵🇭',
    'id': '🇮🇩', 'indonesia': '🇮🇩',
    'ru': '🇷🇺', 'russia': '🇷🇺',
    'ua': '🇺🇦', 'ukraine': '🇺🇦',
    'tr': '🇹🇷', 'turkey': '🇹🇷',
    'vn': '🇻🇳', 'vietnam': '🇻🇳',
    'es': '🇪🇸', 'spain': '🇪🇸',
    'it': '🇮🇹', 'italy': '🇮🇹',
    'pl': '🇵🇱', 'poland': '🇵🇱',
    'se': '🇸🇪', 'sweden': '🇸🇪',
    'ch': '🇨🇭', 'switzerland': '🇨🇭',
    'pt': '🇵🇹', 'portugal': '🇵🇹',
    'ro': '🇷🇴', 'romania': '🇷🇴',
    'cz': '🇨🇿', 'czech republic': '🇨🇿',
    'at': '🇦🇹', 'austria': '🇦🇹',
    'be': '🇧🇪', 'belgium': '🇧🇪',
    'ie': '🇮🇪', 'ireland': '🇮🇪',
    'fi': '🇫🇮', 'finland': '🇫🇮',
    'no': '🇳🇴', 'norway': '🇳🇴',
    'dk': '🇩🇰', 'denmark': '🇩🇰',
    'gr': '🇬🇷', 'greece': '🇬🇷',
    'eg': '🇪🇬', 'egypt': '🇪🇬',
    'ug': '🇺🇬', 'uganda': '🇺🇬',
    'tz': '🇹🇿', 'tanzania': '🇹🇿',
    'cm': '🇨🇲', 'cameroon': '🇨🇲',
    'ci': '🇨🇮', 'ivory coast': '🇨🇮',
    'sn': '🇸🇳', 'senegal': '🇸🇳',
    'rw': '🇷🇼', 'rwanda': '🇷🇼',
    'my': '🇲🇾', 'malaysia': '🇲🇾',
    'th': '🇹🇭', 'thailand': '🇹🇭',
    'sg': '🇸🇬', 'singapore': '🇸🇬',
    'pk': '🇵🇰', 'pakistan': '🇵🇰',
    'bd': '🇧🇩', 'bangladesh': '🇧🇩',
    'cn': '🇨🇳', 'china': '🇨🇳',
    'jp': '🇯🇵', 'japan': '🇯🇵',
    'kr': '🇰🇷', 'south korea': '🇰🇷',
    'au': '🇦🇺', 'australia': '🇦🇺',
    'nz': '🇳🇿', 'new zealand': '🇳🇿',
    'il': '🇮🇱', 'israel': '🇮🇱',
    'ae': '🇦🇪', 'uae': '🇦🇪', 'united arab emirates': '🇦🇪',
    'sa': '🇸🇦', 'saudi arabia': '🇸🇦',
    'mx': '🇲🇽', 'mexico': '🇲🇽',
    'ar': '🇦🇷', 'argentina': '🇦🇷',
    'co': '🇨🇴', 'colombia': '🇨🇴',
    'cl': '🇨🇱', 'chile': '🇨🇱',
    'pe': '🇵🇪', 'peru': '🇵🇪'
  };

  if (cleanCode && map[cleanCode.toLowerCase()]) return map[cleanCode.toLowerCase()];
  if (cleanName && map[cleanName]) return map[cleanName];

  for (const [key, flag] of Object.entries(map)) {
    if (key.length > 3 && cleanName.includes(key)) return flag;
  }

  if (cleanCode && cleanCode.length === 2 && /^[A-Z]{2}$/.test(cleanCode)) {
    const first = cleanCode.charCodeAt(0) - 65 + 0x1F1E6;
    const second = cleanCode.charCodeAt(1) - 65 + 0x1F1E6;
    return String.fromCodePoint(first, second);
  }

  return '🌐';
}

const BASE_URL = () => process.env.GRIZZLY_BASE_URL || 'https://api.grizzlysms.com/stubs/handler_api.php';

const ERRORS: Record<string, string> = {
  BAD_KEY: 'The number provider rejected our key. Please contact support.',
  BAD_ACTION: 'The number provider could not understand the request.',
  NO_BALANCE: 'Numbers are temporarily unavailable. Please try again later or contact support.',
  NO_NUMBERS: 'No numbers are available for this country and service right now. Try another country.',
  WRONG_SERVICE: 'This service is not available for sale. Please pick another one.',
  SERVICE_UNAVAILABLE_REGION: 'This service is blocked in this country right now. Try another country.',
  NO_ACTIVATION: 'This order no longer exists at the provider.',
  EARLY_CANCEL_DENIED: 'You can cancel a number 2 minutes after buying it. Please try again shortly.',
  WRONG_MAX_PRICE: 'The price just changed. Please try again.',
  BANNED: 'Numbers are temporarily unavailable. Please contact support.'
};

class GrizzlyError extends Error {
  constructor(message: string, public code = '', public network = false) { super(message); }
}

const POPULAR = ['wa', 'tg', 'go', 'ig', 'fb', 'tw', 'lf', 'ds', 'dr', 'ub', 'am', 'nf', 'pm', 'sn', 'mm', 'wx', 'ot'];
const ICONS: Record<string, string> = { wa: 'MessageCircle', tg: 'Send', go: 'Mail', ig: 'Camera', fb: 'Share2' };

const pretty = (s: string) => String(s || '').replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim().replace(/\b\w/g, c => c.toUpperCase());
const cleanName = (s: string) => (/[a-z]/.test(s) && /[A-Z]/.test(s) ? s.trim() : pretty(s));

export class GrizzlyService {
  private key(): string { return db.getSettings().grizzlyApiKey || process.env.GRIZZLY_API_KEY || ''; }
  public rate(): number { const r = Number(db.getSettings().usdToNgn); return Number.isFinite(r) && r > 0 ? r : 1600; }
  public isConfigured(): boolean { return !!this.key(); }

  private log(action: string, params: Record<string, any>, ok: boolean, preview?: string, error?: string) {
    const p = { ...params }; delete (p as any).api_key;
    const l: DiagnosticsLog = { id: 'diag_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7), timestamp: Date.now(), server: 'Grizzly SMS', action, params: p, status: ok ? 'SUCCESS' : 'FAILED', responsePreview: preview?.substring(0, 300), error };
    db.addDiagnosticsLog(l);
  }

  /** Every call goes through here. Returns parsed JSON or the plain text answer; plain-text error codes become errors. */
  private async request(action: string, params: Record<string, string | number> = {}, timeout = 15000): Promise<any> {
    const key = this.key();
    if (!key) throw new GrizzlyError('Numbers are not set up yet. Please contact support.', 'NO_KEY');
    const qs = new URLSearchParams({ api_key: key, action, ...Object.fromEntries(Object.entries(params).map(([k, v]) => [k, String(v)])) });
    let text = '';
    try {
      const r = await fetch(`${BASE_URL()}?${qs.toString()}`, { signal: AbortSignal.timeout(timeout), headers: { Accept: 'application/json, text/plain' } });
      text = (await r.text()).trim();
    } catch (e: any) {
      this.log(action, params, false, undefined, e?.message);
      throw new GrizzlyError('Could not reach the number provider. Please try again shortly.', 'NETWORK', true);
    }
    let body: any = text;
    try { body = JSON.parse(text); } catch { /* plain text answer */ }
    this.log(action, params, true, text);
    if (typeof body === 'string' && /^[A-Z_]+$/.test(body) && !body.startsWith('STATUS_') && !body.startsWith('ACCESS_')) {
      throw new GrizzlyError(ERRORS[body] || `The number provider said: ${body}`, body);
    }
    if (body && typeof body === 'object' && !Array.isArray(body) && typeof body.status === 'string' && /^[A-Z_]+$/.test(body.status) && ERRORS[body.status]) {
      throw new GrizzlyError(ERRORS[body.status], body.status);
    }
    return body;
  }

  private toNgn(usd: number) { return Math.ceil(Number(usd || 0) * this.rate()); }
  /** Price order: admin fixed price (country + service) > admin price range > normal markup. */
  private price(usd: number, ctx?: { countryId: string; service: string; name?: string }) {
    const providerPrice = this.toNgn(usd);
    const fixed = ctx ? fixedPrice('bn1', { countryId: ctx.countryId, serviceId: ctx.service, serviceName: ctx.name }) : null;
    const tier = fixed === null ? tierPrice('bn1', providerPrice) : null;
    return { providerPrice, customerPrice: fixed !== null ? Math.ceil(fixed) : tier !== null ? tier : db.getSettings() ? this.markup(providerPrice) : providerPrice };
  }
  private markup(providerPrice: number): number {
    const s = db.getSettings(); const base = Math.max(Number(providerPrice) || 0, 10);
    const v = Math.max(Number(s.markupValue) || 0, 0);
    const raw = Math.round(s.markupType === 'PERCENTAGE' ? base * (1 + v / 100) : base + v);
    return applyAdjust('bn1', raw, { floor: providerPrice });
  }

  // ---- balance
  public async getBalance(): Promise<{ success: boolean; balance: number; balanceUsd: number; currency: string; error?: string }> {
    try {
      const t = String(await this.request('getBalance', {}, 10000));
      const usd = parseFloat(t.replace(/^ACCESS_BALANCE:/, ''));
      if (!Number.isFinite(usd)) throw new GrizzlyError('The provider sent a balance we could not read.');
      db.updateSettings({ lastSyncTime: Date.now(), lastSyncStatus: 'OK', lastProviderError: '' });
      return { success: true, balanceUsd: usd, balance: Math.round(usd * this.rate()), currency: 'NGN' };
    } catch (e: any) {
      db.updateSettings({ lastSyncStatus: 'ERROR', lastProviderError: e.message });
      return { success: false, balanceUsd: 0, balance: 0, currency: 'NGN', error: e.message };
    }
  }

  // ---- server list (customers see one server with every country and service)
  public getServers() {
    return [{ id: 'grizzly', name: 'Server 1 — All Countries & Services', type: 'WORLDWIDE', description: 'Hundreds of services in many countries, with live stock and live prices.', enabled: db.getSettings().grizzlyEnabled !== false && featureOn('bn1') && this.isConfigured(), badge: 'Worldwide' }];
  }

  // ---- catalogue (cached one hour; the names rarely change)
  private countriesCache: { at: number; list: any[] } | null = null;
  private servicesCache: { at: number; map: Map<string, string> } | null = null;

  public async getCountries() {
    if (this.countriesCache && Date.now() - this.countriesCache.at < 3_600_000) return this.countriesCache.list;
    const r = await this.request('getCountries');
    const rows: any[] = Array.isArray(r) ? r : Object.values(r || {});
    const list = rows.filter(c => c && c.visible !== 0).map(c => {
      const name = String(c.eng || c.rus || c.id);
      return { id: String(c.id), code: '', name, flag: resolveFlagForCountry(name, ''), dialCode: '' };
    }).sort((a, b) => a.name.localeCompare(b.name));
    if (list.length) this.countriesCache = { at: Date.now(), list };
    return list;
  }

  private async serviceNames(): Promise<Map<string, string>> {
    if (this.servicesCache && Date.now() - this.servicesCache.at < 3_600_000) return this.servicesCache.map;
    const r = await this.request('getServicesList');
    const rows: any[] = Array.isArray(r?.services) ? r.services : Array.isArray(r) ? r : [];
    const map = new Map<string, string>(rows.filter(s => s?.code).map(s => [String(s.code), cleanName(String(s.name || s.code))]));
    if (map.size) this.servicesCache = { at: Date.now(), map };
    return map;
  }

  /** Services with stock in one country, each with our naira price. */
  public async getServices(countryId: string) {
    const [prices, names] = await Promise.all([this.request('getPrices', { country: countryId }), this.serviceNames().catch(() => new Map<string, string>())]);
    const byService = (prices && prices[countryId]) || {};
    const out: any[] = [];
    for (const [code, info] of Object.entries<any>(byService)) {
      const count = Number(info?.count ?? 0); const cost = Number(info?.cost ?? 0);
      if (!(count > 0) || !(cost > 0)) continue;
      const p = this.price(cost, { countryId, service: code, name: names.get(code) || pretty(code) });
      out.push({ code, shortCode: code, name: names.get(code) || pretty(code), icon: ICONS[code] || 'Smartphone', providerPrice: p.providerPrice, customerPrice: p.customerPrice, available: true, count });
    }
    out.sort((a, b) => {
      const ia = POPULAR.indexOf(a.code), ib = POPULAR.indexOf(b.code);
      return (ia < 0 ? 999 : ia) - (ib < 0 ? 999 : ib) || a.name.localeCompare(b.name);
    });
    return out;
  }

  /** The cheapest pool that still has numbers for this service and country. */
  /** Every pool (price level) that still has numbers, cheapest first. */
  private async openPools(countryId: string, service: string): Promise<{ costUsd: number; count: number }[]> {
    const d = await this.request('getPricesV2', { service, country: countryId });
    const tiers = d?.[countryId]?.[service] || {};
    return Object.entries<any>(tiers).filter(([, c]) => Number(c) > 0).map(([k, c]) => ({ costUsd: Number(k), count: Number(c) })).filter(t => t.costUsd > 0).sort((a, b) => a.costUsd - b.costUsd);
  }

  /** Pools for the customer screen: each with our naira price and how many numbers are left. */
  public async getPools(countryId: string, service: string) {
    let open: { costUsd: number; count: number }[] = [];
    try { open = await this.openPools(countryId, service); } catch (e: any) { if (e.network) throw e; }
    if (!open.length) { const q = await this.quote(countryId, service); if (q) open = [q]; }
    return open.map(t => { const p = this.price(t.costUsd, { countryId, service }); return { poolCost: t.costUsd, count: t.count, providerPrice: p.providerPrice, customerPrice: p.customerPrice }; });
  }

  private async quote(countryId: string, service: string, poolCost?: number): Promise<{ costUsd: number; count: number } | null> {
    try {
      const open = await this.openPools(countryId, service);
      if (poolCost && poolCost > 0) {
        // The customer chose a specific pool: use exactly that one (or fail if it just sold out).
        const hit = open.find(t => Math.abs(t.costUsd - poolCost) < 1e-9);
        return hit || null;
      }
      if (open.length) return open[0];
    } catch (e: any) { if (e.network) throw e; /* fall back below */ }
    if (poolCost && poolCost > 0) return null;
    const p = await this.request('getPrices', { country: countryId, service });
    const info = p?.[countryId]?.[service];
    return info && Number(info.count) > 0 && Number(info.cost) > 0 ? { costUsd: Number(info.cost), count: Number(info.count) } : null;
  }

  public async getRealtimePrice(countryId: string, service: string, poolCost?: number) {
    const q = await this.quote(countryId, service, poolCost);
    if (!q) return { providerPrice: 0, customerPrice: 0, available: false };
    const p = this.price(q.costUsd, { countryId, service });
    return { providerPrice: p.providerPrice, customerPrice: p.customerPrice, available: true };
  }

  // ---- buying
  public async purchaseNumber(countryId: string, service: string, quotedProviderPriceNgn?: number, poolCost?: number): Promise<{ success: boolean; providerOrderId?: string; phoneNumber?: string; providerPrice?: number; customerPrice?: number; error?: string; rawResponse?: string }> {
    let q: { costUsd: number; count: number } | null;
    try { q = await this.quote(countryId, service, poolCost); } catch (e: any) { return { success: false, error: e.message }; }
    if (!q) return { success: false, error: ERRORS.NO_NUMBERS };
    // Never pay more than the price the customer was shown.
    if (quotedProviderPriceNgn && this.toNgn(q.costUsd) > quotedProviderPriceNgn + 1) return { success: false, error: ERRORS.WRONG_MAX_PRICE };
    try {
      const r = await this.request('getNumberV2', { service, country: countryId, maxPrice: q.costUsd }, 25000);
      const phone = r?.phoneNumber ?? r?.number;
      const id = r?.activationId ?? r?.id;
      if (!phone || !id) return { success: false, error: 'The provider did not return a number. You were not charged.', rawResponse: JSON.stringify(r).slice(0, 300) };
      const usd = Number(r.activationCost ?? q.costUsd);
      const p = this.price(usd, { countryId, service });
      return { success: true, providerOrderId: String(id), phoneNumber: String(phone), providerPrice: p.providerPrice, customerPrice: p.customerPrice, rawResponse: JSON.stringify(r).slice(0, 300) };
    } catch (e: any) { return { success: false, error: e.message }; }
  }

  // ---- code and cancel
  public async checkOtpStatus(id: string): Promise<{ status: 'WAITING' | 'RECEIVED' | 'CANCELLED' | 'UNKNOWN'; code?: string; raw?: string }> {
    try {
      const t = String(await this.request('getStatus', { id }, 8000)).trim();
      if (t.startsWith('STATUS_OK:')) return { status: 'RECEIVED', code: t.slice('STATUS_OK:'.length).trim(), raw: t };
      if (t === 'STATUS_CANCEL') return { status: 'CANCELLED', raw: t };
      if (t.startsWith('STATUS_WAIT')) return { status: 'WAITING', raw: t };
      return { status: 'WAITING', raw: t };
    } catch (e: any) {
      return { status: e.code === 'NO_ACTIVATION' ? 'UNKNOWN' : 'WAITING' };
    }
  }

  /** success = the provider confirmed the number is released (so the customer can safely be refunded). */
  public async cancelOrder(id: string): Promise<{ success: boolean; message: string; raw?: string }> {
    try {
      const t = String(await this.request('setStatus', { id, status: 8 }, 10000)).trim();
      if (/ACCESS_CANCEL|ACCESS_READY/i.test(t)) return { success: true, message: 'Number released', raw: t };
      return { success: false, message: 'The provider could not cancel this number right now. Please try again in a moment.', raw: t };
    } catch (e: any) {
      if (e.code === 'NO_ACTIVATION') return { success: true, message: 'Number already released', raw: e.code };
      return { success: false, message: e.message || 'Could not cancel right now. Please try again.' };
    }
  }

  /** Tell Grizzly the code was received so the activation closes cleanly. */
  public finishOrder(id: string) { this.request('setStatus', { id, status: 6 }, 8000).catch(() => {}); }
}

export const grizzlyService = new GrizzlyService();
