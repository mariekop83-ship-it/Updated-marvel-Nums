import { request } from './client';

/** Thin helpers for the add-on services (Buy Number 2, Temp Email, Rentals, Airtime, Telegram Tick ...). */
/** Callers write the full /api/... path; the shared request() already adds /api. */
const p = (path: string) => path.replace(/^\/api(?=\/)/, '');
const body = (b?: unknown) => (b === undefined ? undefined : JSON.stringify(b));
export const x = {
  get: <T,>(path: string) => request<T>(p(path)),
  post: <T,>(path: string, b?: unknown) => request<T>(p(path), { method: 'POST', body: body(b ?? {}) }),
  put: <T,>(path: string, b?: unknown) => request<T>(p(path), { method: 'PUT', body: body(b ?? {}) }),
  del: <T,>(path: string) => request<T>(p(path), { method: 'DELETE' })
};
export const q = (o: Record<string, string | number | undefined>) =>
  '?' + Object.entries(o).filter(([, v]) => v !== undefined && v !== '').map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(String(v))}`).join('&');

/** A fresh reference for each purchase attempt: sending the same one again can never buy twice. */
export const newRef = () => (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID().replace(/-/g, '') : Math.random().toString(36).slice(2) + Date.now().toString(36));
