import type { GatewayConfig, GatewayId } from './db';

/**
 * Connectors for the four payment gateways.
 * Each one can (1) start a hosted checkout and (2) check, server to server, whether a payment really succeeded.
 * The verify step is the only thing that ever decides to credit a wallet. Redirects and webhooks just trigger it.
 */

export const GATEWAY_IDS: GatewayId[] = ['paystack', 'flutterwave', 'kora', 'monnify'];
export const GATEWAY_LABELS: Record<GatewayId, string> = {
  paystack: 'Paystack', flutterwave: 'Flutterwave', kora: 'Kora', monnify: 'Monnify'
};

export type VerifyResult =
  | { state: 'success'; amount: number }
  | { state: 'failed'; reason: string }
  | { state: 'pending' };

export interface InitInput {
  reference: string;
  amount: number; // naira
  email: string;
  name: string;
  phone?: string;
  callbackUrl: string;
  webhookUrl: string;
  brand: string;
}
export interface InitResult { checkoutUrl: string; providerRef?: string }

const TIMEOUT = 20_000;

async function call(url: string, init: RequestInit = {}): Promise<{ ok: boolean; status: number; json: any }> {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT) });
  let json: any = null;
  try { json = await res.json(); } catch { /* not JSON */ }
  return { ok: res.ok, status: res.status, json };
}

const bearer = (key: string) => ({ Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' });
const msg = (j: any, fallback: string) => String(j?.message || j?.responseMessage || j?.error || fallback);

/** Which settings each gateway needs before it can be switched on. */
export function isConfigured(id: GatewayId, c: GatewayConfig = {}): boolean {
  if (id === 'monnify') return !!(c.apiKey && c.secretKey && c.contractCode);
  return !!c.secretKey;
}

// ---------------------------------------------------------------- Paystack
const paystack = {
  async init(c: GatewayConfig, i: InitInput): Promise<InitResult> {
    const r = await call('https://api.paystack.co/transaction/initialize', {
      method: 'POST',
      headers: bearer(c.secretKey!),
      body: JSON.stringify({
        email: i.email,
        amount: Math.round(i.amount * 100), // kobo
        currency: 'NGN',
        reference: i.reference,
        callback_url: i.callbackUrl,
        metadata: { custom_fields: [{ display_name: 'Customer', variable_name: 'customer', value: i.name }] }
      })
    });
    const url = r.json?.data?.authorization_url;
    if (!r.ok || !r.json?.status || !url) throw new Error(msg(r.json, 'Paystack could not start the payment.'));
    return { checkoutUrl: url };
  },
  async verify(c: GatewayConfig, ref: string): Promise<VerifyResult> {
    const r = await call(`https://api.paystack.co/transaction/verify/${encodeURIComponent(ref)}`, { headers: bearer(c.secretKey!) });
    if (r.status === 404) return { state: 'pending' };
    if (!r.ok) throw new Error(msg(r.json, 'Paystack verification failed.'));
    const d = r.json?.data;
    if (d?.status === 'success') {
      if (d.currency && d.currency !== 'NGN') return { state: 'failed', reason: 'Wrong currency' };
      return { state: 'success', amount: Number(d.amount) / 100 };
    }
    if (d?.status === 'failed' || d?.status === 'reversed') return { state: 'failed', reason: d.gateway_response || 'Payment failed' };
    return { state: 'pending' }; // abandoned / ongoing / pending: the customer may still pay
  }
};

// ---------------------------------------------------------------- Flutterwave (v3)
const flutterwave = {
  async init(c: GatewayConfig, i: InitInput): Promise<InitResult> {
    const r = await call('https://api.flutterwave.com/v3/payments', {
      method: 'POST',
      headers: bearer(c.secretKey!),
      body: JSON.stringify({
        tx_ref: i.reference,
        amount: i.amount,
        currency: 'NGN',
        redirect_url: i.callbackUrl,
        customer: { email: i.email, name: i.name, ...(i.phone ? { phonenumber: i.phone } : {}) },
        customizations: { title: `${i.brand} wallet top-up`, description: 'Fund your wallet' }
      })
    });
    const link = r.json?.data?.link;
    if (!r.ok || r.json?.status !== 'success' || !link) throw new Error(msg(r.json, 'Flutterwave could not start the payment.'));
    return { checkoutUrl: link };
  },
  async verify(c: GatewayConfig, ref: string): Promise<VerifyResult> {
    const r = await call(`https://api.flutterwave.com/v3/transactions/verify_by_reference?tx_ref=${encodeURIComponent(ref)}`, { headers: bearer(c.secretKey!) });
    // Flutterwave answers "No transaction was found" (404) until the customer attempts to pay
    if (r.status === 404 || /no transaction/i.test(String(r.json?.message || ''))) return { state: 'pending' };
    if (!r.ok) throw new Error(msg(r.json, 'Flutterwave verification failed.'));
    const d = r.json?.data;
    if (r.json?.status === 'success' && d?.status === 'successful') {
      if (d.currency && d.currency !== 'NGN') return { state: 'failed', reason: 'Wrong currency' };
      return { state: 'success', amount: Number(d.amount) };
    }
    if (d?.status === 'failed') return { state: 'failed', reason: d.processor_response || 'Payment failed' };
    return { state: 'pending' };
  }
};

// ---------------------------------------------------------------- Kora (Korapay)
const KORA = 'https://api.korapay.com/merchant/api/v1';
const kora = {
  async init(c: GatewayConfig, i: InitInput): Promise<InitResult> {
    const body = JSON.stringify({
      reference: i.reference,
      amount: i.amount,
      currency: 'NGN',
      redirect_url: i.callbackUrl,
      notification_url: i.webhookUrl,
      narration: `${i.brand} wallet top-up`,
      customer: { name: i.name, email: i.email }
    });
    let r = await call(`${KORA}/charges/initialize`, { method: 'POST', headers: bearer(c.secretKey!), body });
    // Kora documents this endpoint with the public key as well; fall back to it if the secret key is refused.
    if ((r.status === 401 || r.status === 403) && c.publicKey) {
      r = await call(`${KORA}/charges/initialize`, { method: 'POST', headers: bearer(c.publicKey), body });
    }
    const url = r.json?.data?.checkout_url;
    if (!r.ok || !r.json?.status || !url) throw new Error(msg(r.json, 'Kora could not start the payment.'));
    return { checkoutUrl: url };
  },
  async verify(c: GatewayConfig, ref: string): Promise<VerifyResult> {
    const r = await call(`${KORA}/charges/${encodeURIComponent(ref)}`, { headers: bearer(c.secretKey!) });
    if (r.status === 404) return { state: 'pending' };
    if (!r.ok) throw new Error(msg(r.json, 'Kora verification failed.'));
    const d = r.json?.data;
    if (d?.status === 'success') {
      if (d.currency && d.currency !== 'NGN') return { state: 'failed', reason: 'Wrong currency' };
      return { state: 'success', amount: Number(d.amount) };
    }
    if (d?.status === 'failed') return { state: 'failed', reason: d.message || 'Payment failed' };
    return { state: 'pending' }; // processing / pending
  }
};

// ---------------------------------------------------------------- Monnify
const monnifyBase = (c: GatewayConfig) => (c.sandbox ? 'https://sandbox.monnify.com' : 'https://api.monnify.com');
let monnifyToken: { key: string; token: string; exp: number } | null = null;

async function monnifyAuth(c: GatewayConfig): Promise<string> {
  const key = `${c.apiKey}:${c.secretKey}:${c.sandbox ? 's' : 'l'}`;
  if (monnifyToken && monnifyToken.key === key && monnifyToken.exp > Date.now() + 30_000) return monnifyToken.token;
  const basic = Buffer.from(`${c.apiKey}:${c.secretKey}`).toString('base64');
  const r = await call(`${monnifyBase(c)}/api/v1/auth/login`, { method: 'POST', headers: { Authorization: `Basic ${basic}`, 'Content-Type': 'application/json' } });
  const token = r.json?.responseBody?.accessToken;
  if (!r.ok || !token) throw new Error(msg(r.json, 'Monnify sign-in failed. Check the API key and secret key.'));
  monnifyToken = { key, token, exp: Date.now() + (Number(r.json.responseBody.expiresIn) || 3000) * 1000 };
  return token;
}

const monnify = {
  async init(c: GatewayConfig, i: InitInput): Promise<InitResult> {
    const token = await monnifyAuth(c);
    const r = await call(`${monnifyBase(c)}/api/v1/merchant/transactions/init-transaction`, {
      method: 'POST',
      headers: bearer(token),
      body: JSON.stringify({
        amount: i.amount,
        customerName: i.name,
        customerEmail: i.email,
        paymentReference: i.reference,
        paymentDescription: `${i.brand} wallet top-up`,
        currencyCode: 'NGN',
        contractCode: c.contractCode,
        redirectUrl: i.callbackUrl,
        paymentMethods: ['CARD', 'ACCOUNT_TRANSFER']
      })
    });
    const b = r.json?.responseBody;
    if (!r.ok || !r.json?.requestSuccessful || !b?.checkoutUrl) throw new Error(msg(r.json, 'Monnify could not start the payment.'));
    return { checkoutUrl: b.checkoutUrl, providerRef: b.transactionReference };
  },
  async verify(c: GatewayConfig, ref: string, providerRef?: string): Promise<VerifyResult> {
    const token = await monnifyAuth(c);
    const base = monnifyBase(c);
    let r = providerRef
      ? await call(`${base}/api/v2/transactions/${encodeURIComponent(providerRef)}`, { headers: bearer(token) })
      : { ok: false, status: 0, json: null as any };
    if (!r.ok) {
      r = await call(`${base}/api/v2/merchant/transactions/query?paymentReference=${encodeURIComponent(ref)}`, { headers: bearer(token) });
    }
    if (r.status === 404 || (!r.ok && /not found/i.test(String(r.json?.responseMessage || '')))) return { state: 'pending' };
    if (!r.ok) throw new Error(msg(r.json, 'Monnify verification failed.'));
    const b = r.json?.responseBody;
    const st = String(b?.paymentStatus || '').toUpperCase();
    if (st === 'PAID' || st === 'OVERPAID') {
      if (b.currencyCode && b.currencyCode !== 'NGN') return { state: 'failed', reason: 'Wrong currency' };
      return { state: 'success', amount: Number(b.amountPaid ?? b.amount) };
    }
    if (['FAILED', 'CANCELLED', 'EXPIRED', 'REVERSED'].includes(st)) return { state: 'failed', reason: st.toLowerCase() };
    return { state: 'pending' };
  }
};

export const gateways = {
  init(id: GatewayId, c: GatewayConfig, i: InitInput): Promise<InitResult> {
    return ({ paystack, flutterwave, kora, monnify } as any)[id].init(c, i);
  },
  verify(id: GatewayId, c: GatewayConfig, ref: string, providerRef?: string): Promise<VerifyResult> {
    return ({ paystack, flutterwave, kora, monnify } as any)[id].verify(c, ref, providerRef);
  }
};
