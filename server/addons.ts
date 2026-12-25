import type { Request, Response, NextFunction } from 'express';
import { db, ExtraDoc, User } from './db.js';

/** What every add-on module needs from the main server. */
export interface Deps {
  requireAuth: (req: Request, res: Response, next: NextFunction) => any;
  requireAdmin: (req: Request, res: Response, next: NextFunction) => any;
  requireAdminOrBot: (req: Request, res: Response, next: NextFunction) => any;
  audit: (req: Request, action: string, target?: { type?: string; id?: string; label?: string }, details?: string) => void;
}

export const round2 = (n: number) => Math.round((Number(n) || 0) * 100) / 100;
export const newId = (prefix: string) => `${prefix}_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`;
export const usdRate = () => { const r = Number(db.getSettings().usdToNgn); return Number.isFinite(r) && r > 0 ? r : 1600; };

export function notify(userId: string, title: string, message: string, type: 'PURCHASE_SUCCESS' | 'REFUND_COMPLETED' | 'OTP_RECEIVED' | 'SYSTEM' = 'SYSTEM') {
  db.addNotification({ id: newId('notif'), userId, title, message, type, read: false, createdAt: Date.now() } as any);
}

/**
 * Takes the money out of the wallet right now (nothing waits between the balance check and the deduction, so two quick
 * purchases can never spend the same money). Call release() if the provider definitely did not do the job.
 */
export function holdMoney(userId: string, amount: number): { ok: true; release: () => void } | { ok: false; error: string; balance: number } {
  const u = db.getUserById(userId);
  if (!u) return { ok: false, error: 'Account not found.', balance: 0 };
  if (u.isRestricted) return { ok: false, error: 'Your account is restricted and cannot buy right now. Please contact support.', balance: u.balance };
  if (u.balance < amount) return { ok: false, error: `Insufficient wallet balance. This costs ₦${amount.toLocaleString()} but you have ₦${u.balance.toLocaleString()}. Please fund your wallet.`, balance: u.balance };
  db.updateUser(userId, { balance: round2(u.balance - amount) });
  let released = false;
  return { ok: true, release: () => { if (released) return; released = true; const x = db.getUserById(userId); if (x) db.updateUser(userId, { balance: round2(x.balance + amount) }); } };
}

export function recordPurchase(userId: string, amount: number, description: string, referenceId: string) {
  const u = db.getUserById(userId);
  db.addTransaction({ id: newId('tx_pur'), userId, type: 'PURCHASE', amount, balanceAfter: u ? u.balance : 0, description, referenceId, createdAt: Date.now() });
}

/**
 * Returns the customer's money for an order, at most once. The "refunded" flag is set in the same instant it is checked,
 * so a double click, the background checker and an admin can never refund the same order twice.
 */
export function refundOnce(doc: ExtraDoc, description: string, status?: string, extra: Record<string, any> = {}): boolean {
  const fresh = db.extraGet(doc.id);
  if (!fresh || fresh.refunded) return false;
  const amount = Number(fresh.price || fresh.charge || 0);
  db.extraUpdate(doc.id, { refunded: true, refundAmount: amount, ...(status ? { status } : {}), ...extra });
  const u = db.getUserById(fresh.userId as string);
  if (u && amount > 0) {
    const nb = round2(u.balance + amount);
    db.updateUser(u.id, { balance: nb });
    db.addTransaction({ id: newId('tx_ref'), userId: u.id, type: 'REFUND', amount, balanceAfter: nb, description, referenceId: fresh.id, createdAt: Date.now() });
    notify(u.id, 'Money returned', `₦${amount.toLocaleString()} was returned to your wallet. ${description}`, 'REFUND_COMPLETED');
  }
  return true;
}

export const authUser = (req: Request) => (req as any).user as User;

/** Sends a short message to the admin's Telegram chat (the same bot used for deposit alerts). Never throws. */
export async function alertAdmin(text: string) {
  try {
    const s = db.getSettings();
    if (!s.telegramEnabled || !s.telegramBotToken || !s.telegramChatId) return;
    await fetch(`https://api.telegram.org/bot${s.telegramBotToken.trim()}/sendMessage`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: s.telegramChatId.trim(), text: text.slice(0, 3500) }), signal: AbortSignal.timeout(10_000)
    });
  } catch (e: any) { console.error('[alert] Telegram alert failed:', e?.message); }
}

/** Plain text only: strips tags and control characters. */
export const cleanText = (v: any, max: number) => String(v ?? '').replace(/<[^>]*>/g, '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/g, '').trim().slice(0, max);

/** Only real web links (no javascript:, data: ...). Returns '' when not valid. */
export function safeLink(u: any, https = false): string {
  let t = String(u ?? '').trim(); if (!t) return '';
  if (!/^https?:\/\//i.test(t)) t = 'https://' + t.replace(/^\/+/, '');
  try { const x = new URL(t); return (https ? x.protocol === 'https:' : /^https?:$/.test(x.protocol)) ? x.toString() : ''; } catch { return ''; }
}
