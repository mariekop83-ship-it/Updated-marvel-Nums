/** Transactional email through Resend's REST API. Env: RESEND_API_KEY, EMAIL_FROM, APP_URL, BRAND_NAME */

export const BRAND = () => process.env.BRAND_NAME || 'Marvel Nums';
export const APP_URL = () => (process.env.APP_URL || 'http://localhost:3000').replace(/\/+$/, '');

const esc = (s: string) =>
  String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function emailConfigured(): boolean {
  return Boolean(process.env.RESEND_API_KEY);
}

export async function sendEmail(to: string, subject: string, html: string): Promise<boolean> {
  if (!emailConfigured()) {
    console.warn(`[mail] RESEND_API_KEY not set. Skipped email "${subject}" to ${to}`);
    return false;
  }
  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        from: process.env.EMAIL_FROM || `${BRAND()} <onboarding@resend.dev>`,
        to: [to],
        subject,
        html
      })
    });
    if (!res.ok) {
      console.error('[mail] Resend rejected the email:', res.status, (await res.text()).slice(0, 300));
      return false;
    }
    return true;
  } catch (err) {
    console.error('[mail] Failed to send email:', err);
    return false;
  }
}

function layout(title: string, bodyHtml: string, button?: { label: string; url: string }): string {
  const brand = esc(BRAND());
  const btn = button
    ? `<p style="margin:28px 0"><a href="${esc(button.url)}" style="background:#2563eb;color:#ffffff;text-decoration:none;font-weight:600;padding:13px 26px;border-radius:10px;display:inline-block">${esc(button.label)}</a></p>
       <p style="font-size:12px;color:#64748b;word-break:break-all">If the button does not work, copy this link:<br>${esc(button.url)}</p>`
    : '';
  return `<!doctype html><html><body style="margin:0;background:#f1f5f9;font-family:Segoe UI,Helvetica,Arial,sans-serif">
  <table width="100%" cellpadding="0" cellspacing="0"><tr><td align="center" style="padding:32px 16px">
    <table width="100%" style="max-width:520px;background:#ffffff;border-radius:16px;overflow:hidden;border:1px solid #e2e8f0">
      <tr><td style="background:#0b1220;padding:22px 32px;color:#ffffff;font-size:18px;font-weight:700;letter-spacing:.2px">${brand}</td></tr>
      <tr><td style="padding:32px;color:#0f172a;font-size:15px;line-height:1.6">
        <h1 style="margin:0 0 14px;font-size:20px">${esc(title)}</h1>
        ${bodyHtml}${btn}
      </td></tr>
      <tr><td style="padding:18px 32px;background:#f8fafc;color:#94a3b8;font-size:12px">&copy; ${new Date().getFullYear()} ${brand}. This is an automated message, please do not reply.</td></tr>
    </table>
  </td></tr></table></body></html>`;
}

export const mail = {
  welcomeVerify(to: string, name: string, token: string) {
    const url = `${APP_URL()}/verify-email?token=${token}`;
    return sendEmail(to, `Confirm your email for ${BRAND()}`, layout(
      `Welcome, ${name}`,
      `<p>Your account is ready. Please confirm your email address to secure your account and receive important updates.</p>`,
      { label: 'Confirm email', url }
    ));
  },
  passwordReset(to: string, name: string, token: string) {
    const url = `${APP_URL()}/reset-password?token=${token}`;
    return sendEmail(to, `Reset your ${BRAND()} password`, layout(
      'Reset your password',
      `<p>Hi ${esc(name)}, we received a request to reset your password. This link works for 1 hour. If you did not ask for this, you can ignore this email.</p>`,
      { label: 'Choose a new password', url }
    ));
  },
  depositReceived(to: string, name: string, amount: number, ref: string) {
    return sendEmail(to, `Deposit received (${ref})`, layout(
      'We received your deposit request',
      `<p>Hi ${esc(name)}, your deposit request of <b>₦${amount.toLocaleString('en-NG')}</b> (reference <b>${esc(ref)}</b>) is being reviewed. You will get another email once it is confirmed.</p>`,
      { label: 'Open wallet', url: `${APP_URL()}/wallet` }
    ));
  },
  depositApproved(to: string, name: string, amount: number, balance: number) {
    return sendEmail(to, 'Your wallet has been funded', layout(
      'Deposit confirmed',
      `<p>Hi ${esc(name)}, <b>₦${amount.toLocaleString('en-NG')}</b> has been added to your wallet. Your new balance is <b>₦${balance.toLocaleString('en-NG')}</b>.</p>`,
      { label: 'Buy a number', url: `${APP_URL()}/buy` }
    ));
  },
  depositRejected(to: string, name: string, amount: number, reason: string) {
    return sendEmail(to, 'Your deposit could not be confirmed', layout(
      'Deposit declined',
      `<p>Hi ${esc(name)}, we could not confirm your deposit of <b>₦${amount.toLocaleString('en-NG')}</b>.</p><p><b>Reason:</b> ${esc(reason)}</p><p>If you believe this is a mistake, please contact support with your payment receipt.</p>`,
      { label: 'Open wallet', url: `${APP_URL()}/wallet` }
    ));
  },
  passwordChanged(to: string, name: string) {
    return sendEmail(to, 'Your password was changed', layout(
      'Password changed',
      `<p>Hi ${esc(name)}, the password on your account was just changed. If this was not you, reset your password immediately and contact support.</p>`
    ));
  }
};
