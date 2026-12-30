/** Extra /api/v1 endpoints. Each live call runs the normal website route as the key owner, so stock, balance and refund rules match the site. */
import type { Express, Request, Response, RequestHandler } from 'express';
import crypto from 'crypto';

type Call = (req: Request, method: 'GET' | 'POST', path: string, body?: unknown) => Promise<{ status: number; json: any }>;
/** [method, public path, website path, sandbox sample] */
type Row = ['GET' | 'POST', string, string, unknown];

const order = { id: 'sbx-order-1', status: 'waiting' };
const bought = { ok: true, order };
const cancelled = { ok: true, order: { ...order, status: 'cancelled' } };
const item = [{ id: 'sbx-item', name: 'Sandbox item', price: 1000, logoUrl: '' }];

const ROWS: Row[] = [
  ['GET', '/numbers/server1/countries', '/api/services/countries?server=grizzly', [{ id: '0', name: 'Sandbox country' }]],
  ['GET', '/numbers/server1/services', '/api/services/list?server=grizzly', [{ code: 'wa', name: 'WhatsApp' }]],
  ['GET', '/numbers/server1/price', '/api/services/price?server=grizzly', { price: 1000 }],
  ['POST', '/numbers/server1/buy', '/api/orders/buy', bought],
  ['GET', '/numbers/server1/orders', '/api/orders/my', [order]],
  ['POST', '/numbers/server1/orders/:id/cancel', '/api/orders/:id/cancel', cancelled],
  ['GET', '/numbers/server2/servers', '/api/sms/numbers/servers', [{ id: 'sbx' }]],
  ['GET', '/numbers/server2/countries', '/api/sms/numbers/countries', [{ id: '1', name: 'Sandbox country' }]],
  ['GET', '/numbers/server2/services', '/api/sms/numbers/services', [{ id: '1', name: 'WhatsApp', price: 1000 }]],
  ['POST', '/numbers/server2/buy', '/api/sms/numbers/buy', bought],
  ['GET', '/numbers/server2/orders', '/api/sms/numbers/orders', [order]],
  ['GET', '/numbers/server2/orders/:id/sms', '/api/sms/numbers/sms/:id', { order }],
  ['POST', '/numbers/server2/orders/:id/cancel', '/api/sms/numbers/cancel/:id', cancelled],
  ['GET', '/boosting/servers', '/api/boost/servers', [{ id: 'sbx' }]],
  ['GET', '/boosting/:server/services', '/api/boost/:server/services', [{ id: '1', name: 'Sandbox followers', rate: 1000 }]],
  ['POST', '/boosting/:server/order', '/api/boost/:server/order', bought],
  ['GET', '/boosting/orders', '/api/boost/orders', { orders: [order] }],
  ['POST', '/boosting/orders/:id/refill', '/api/boost/orders/:id/refill', { ok: true }],
  ['POST', '/boosting/orders/:id/cancel', '/api/boost/orders/:id/cancel', { ok: true }],
  ['GET', '/tools', '/api/products?category=tool', { products: item }],
  ['GET', '/pictures', '/api/products?category=picture', { products: item }],
  ['POST', '/tools/:id/buy', '/api/products/:id/buy', { ok: true }],
  ['POST', '/pictures/:id/buy', '/api/products/:id/buy', { ok: true }],
  ['GET', '/my-items', '/api/products/mine', { purchases: [] }],
  ['GET', '/temp-email/options', '/api/sms/email/options', { domains1: ['example.com'], sites: ['telegram.com'] }],
  ['GET', '/temp-email/services', '/api/sms/email/services', [{ id: 'sbx', price: 500 }]],
  ['POST', '/temp-email/buy', '/api/sms/email/buy', bought],
  ['GET', '/temp-email/orders', '/api/sms/email/orders', [order]],
  ['GET', '/temp-email/orders/:id/code', '/api/sms/email/code/:id', { order }],
  ['POST', '/temp-email/orders/:id/cancel', '/api/sms/email/cancel/:id', cancelled],
  ['GET', '/rentals/countries', '/api/sms/rental/countries', [{ id: 'sbx' }]],
  ['GET', '/rentals/pricing', '/api/sms/rental/pricing', [{ provider: 1, hours: 24, price: 2000 }]],
  ['POST', '/rentals/buy', '/api/sms/rental/buy', bought],
  ['GET', '/rentals/orders', '/api/sms/rental/orders', [order]],
  ['GET', '/rentals/orders/:id/sms', '/api/sms/rental/sms/:id', { messages: [], order }],
  ['POST', '/rentals/orders/:id/cancel', '/api/sms/rental/cancel/:id', cancelled],
  ['GET', '/websites', '/api/websites', [{ id: 'sbx-site', title: 'Sandbox website', price: 50000, imageUrl: '' }]],
  ['GET', '/telegram-tick/packages', '/api/telegram-tick/packages', { packages: [{ id: 'sbx', months: 1, price: 3000 }] }],
  ['POST', '/telegram-tick/order', '/api/telegram-tick/order', bought],
  ['GET', '/telegram-tick/orders', '/api/telegram-tick/orders', [order]]
];

/** Makes picture links absolute, and removes what the supplier charges us. */
function fullImages(v: any, base: string): any {
  if (Array.isArray(v)) return v.map(x => fullImages(x, base));
  if (!v || typeof v !== 'object') return v;
  return Object.fromEntries(Object.entries(v).filter(([k]) => k !== 'providerPrice' && k !== 'providerCost').map(([k, x]) => [k, (k === 'logoUrl' || k === 'imageUrl') && typeof x === 'string' && /^\/(?!\/)/.test(x) ? base + x : fullImages(x, base)]));
}

export function registerApiV1(app: Express, requireApiKey: RequestHandler, asUser: Call) {
  const done = new Map<string, { at: number; status: number; body: any }>();
  const busy = new Set<string>();
  setInterval(() => { const cut = Date.now() - 10 * 60_000; done.forEach((v, k) => { if (v.at < cut) done.delete(k); }); }, 60_000).unref();

  for (const [method, path, target, sample] of ROWS) {
    const handler = async (req: Request, res: Response) => {
      const key = (req as any).apiKey;
      const fail = (status: number, code: string, message: string) => res.status(status).json({ ok: false, error: { code, message } });
      // Sandbox keys must never reach a live route.
      if (key.mode === 'sandbox') return res.json({ ok: true, mode: 'sandbox', data: sample });

      if (!Object.values(req.params).every(p => /^[A-Za-z0-9_-]{1,80}$/.test(String(p)))) return fail(400, 'invalid_request', 'That id is not valid.');

      const idem = String(req.headers['idempotency-key'] || '').slice(0, 80);
      if (method === 'POST' && !idem) return fail(400, 'invalid_request', 'Send an Idempotency-Key header so a retry cannot charge you twice.');
      const id = method === 'POST' ? `${key.id}:${path}:${req.params.id || ''}:${idem}` : '';
      const seen = id ? done.get(id) : undefined;
      if (seen) return res.status(seen.status).json(seen.body);
      if (id && busy.has(id)) return fail(409, 'in_progress', 'This request is still being processed.');

      let url = target.replace(/:(\w+)/g, (_m, p) => encodeURIComponent(String(req.params[p])));
      if (method === 'GET') {
        const q = new URLSearchParams(url.split('?')[1] || '');
        for (const [k, v] of Object.entries(req.query)) if (!q.has(k) && typeof v === 'string') q.set(k, v);
        url = url.split('?')[0] + (String(q) ? `?${q}` : '');
      }
      const body = method === 'POST' ? { ...(req.body || {}), serverId: 'grizzly', clientRef: crypto.createHash('sha256').update(id).digest('hex').slice(0, 40) } : undefined;
      if (id) busy.add(id);
      try {
        const r = await asUser(req, method, url, body);
        const ok = r.status >= 200 && r.status < 300;
        const base = String(process.env.APP_URL || `${req.protocol}://${req.get('host')}`).replace(/\/+$/, '');
        const out = ok
          ? { ok: true, mode: 'live', data: fullImages(r.json, base) }
          : { ok: false, error: { code: r.status === 429 ? 'rate_limited' : r.status === 404 ? 'not_found' : /insufficient/i.test(r.json?.error) ? 'insufficient_balance' : 'request_failed', message: String(r.json?.error || 'The request could not be completed.') } };
        if (id && r.status < 500) done.set(id, { at: Date.now(), status: r.status, body: out });
        res.status(r.status).json(out);
      } catch {
        fail(502, 'unavailable', 'We could not confirm this request. Check your orders before trying again.');
      } finally { if (id) busy.delete(id); }
    };
    app[method === 'GET' ? 'get' : 'post'](`/api/v1${path}`, requireApiKey, handler);
  }
}
