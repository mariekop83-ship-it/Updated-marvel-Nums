import type { Express } from 'express';
import crypto from 'crypto';
import { Deps } from './addons.js';
import { db } from './db.js';
import { sendEmail, emailConfigured, BRAND } from './mailer.js';
import { hashOneTimeToken, safeEqual } from './security.js';

/**
 * Email code check for the Telegram support bot.
 *
 *   POST /api/admin/bot/verify/send   { userId }        emails a 6-digit code to the address ON THE ACCOUNT
 *   POST /api/admin/bot/verify/check  { userId, code }  { ok: true } when the customer typed the right code
 *
 * Safety: the bot never sees the code and cannot choose the email address. Codes last 10 minutes, a customer can
 * ask for at most 3 codes an hour, and a code is locked after 5 wrong tries. Pending codes are kept in memory
 * (the site runs as one instance), so a restart simply means the customer asks for a new code.
 */
interface Pending { hash: string; expires: number; tries: number }
const pending = new Map<string, Pending>();
const sends = new Map<string, number[]>();

const CODE_TTL_MS = 10 * 60_000;
const MAX_SENDS_PER_HOUR = 3;
const MAX_TRIES = 5;

const esc = (s: string) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function maskEmail(email: string): string {
  const [name, domain] = email.split('@');
  if (!domain) return '***';
  return `${name.slice(0, 1)}${'*'.repeat(Math.max(2, Math.min(6, name.length - 1)))}@${domain}`;
}

function codeEmail(name: string, code: string): string {
  const brand = esc(BRAND());
  return `<!doctype html><html><body style="margin:0;background:#f1f5f9;font-family:Segoe UI,Helvetica,Arial,sans-serif">
  <table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
    <table width="100%" style="max-width:520px;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e2e8f0">
      <tr><td style="background:#0b1220;padding:22px 32px;color:#ffffff;font-size:18px;font-weight:700">${brand}</td></tr>
      <tr><td style="padding:32px;color:#0f172a;font-size:15px;line-height:1.6">
        <h1 style="margin:0 0 14px;font-size:20px">Your support verification code</h1>
        <p>Hi ${esc(name || 'there')}, someone is chatting with ${brand} Support on Telegram and asked to verify this account. Type this code in that chat:</p>
        <p style="margin:24px 0;text-align:center;font-size:34px;font-weight:700;letter-spacing:8px">${code}</p>
        <p>The code works for 10 minutes. If this was not you, ignore this email and never share the code with anyone. ${brand} staff will never ask you for it.</p>
      </td></tr>
      <tr><td style="padding:18px 32px;background:#f8fafc;color:#94a3b8;font-size:12px">&copy; ${new Date().getFullYear()} ${brand}. This is an automated message, please do not reply.</td></tr>
    </table>
  </td></tr></table></body></html>`;
}

export function registerBotVerifyRoutes(app: Express, { requireAdminOrBot, audit }: Deps) {
  app.post('/api/admin/bot/verify/send', requireAdminOrBot, async (req, res) => {
    const userId = String(req.body?.userId || '');
    const user = db.getUserById(userId);
    if (!user || !user.email) return res.status(404).json({ error: 'Account not found.' });
    if (!emailConfigured()) return res.status(503).json({ error: 'Email is not set up on the website (RESEND_API_KEY).' });

    const now = Date.now();
    const recent = (sends.get(user.id) || []).filter(t => now - t < 3_600_000);
    if (recent.length >= MAX_SENDS_PER_HOUR) {
      return res.status(429).json({ error: 'Too many codes were requested for this account. Try again in an hour.' });
    }
    const code = String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');
    const ok = await sendEmail(user.email, `${BRAND()} support verification code`, codeEmail(user.name, code));
    if (!ok) return res.status(502).json({ error: 'The email could not be sent.' });

    pending.set(user.id, { hash: hashOneTimeToken(code), expires: now + CODE_TTL_MS, tries: 0 });
    sends.set(user.id, [...recent, now]);
    audit(req, 'BOT_VERIFY_CODE_SENT', { type: 'user', id: user.id, label: user.email });
    res.json({ sent: true, emailHint: maskEmail(user.email) });
  });

  app.post('/api/admin/bot/verify/check', requireAdminOrBot, (req, res) => {
    const userId = String(req.body?.userId || '');
    const code = String(req.body?.code || '').replace(/\D/g, '');
    const p = pending.get(userId);
    if (!p || p.expires < Date.now()) {
      pending.delete(userId);
      return res.json({ ok: false, reason: 'expired' });
    }
    if (p.tries >= MAX_TRIES) {
      pending.delete(userId);
      return res.json({ ok: false, reason: 'locked' });
    }
    p.tries += 1;
    if (code.length === 6 && safeEqual(hashOneTimeToken(code), p.hash)) {
      pending.delete(userId);
      audit(req, 'BOT_VERIFY_CODE_OK', { type: 'user', id: userId });
      return res.json({ ok: true });
    }
    res.json({ ok: false, reason: 'wrong', triesLeft: Math.max(0, MAX_TRIES - p.tries) });
  });
}
