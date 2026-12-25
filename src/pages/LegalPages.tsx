import React, { useEffect, useState } from 'react';
import { CheckCircle2, AlertTriangle, RefreshCw } from 'lucide-react';
import { useConfig } from '../config';
import { Link } from '../router';

const UPDATED = 'December 2026';

const LegalShell: React.FC<{ title: string; intro: string; children: React.ReactNode }> = ({ title, intro, children }) => (
  <div>
    <div className="border-b border-slate-800/70 bg-slate-900/40">
      <div className="max-w-3xl mx-auto px-5 py-14 text-center">
        <div className="text-xs font-bold uppercase tracking-[0.18em] text-emerald-700">Legal</div>
        <h1 className="mt-3 text-3xl sm:text-4xl font-extrabold text-slate-50">{title}</h1>
        <p className="mt-3 text-slate-400 leading-relaxed">{intro}</p>
        <p className="mt-2 text-xs text-slate-500">Last updated: {UPDATED}</p>
      </div>
    </div>
    <article className="max-w-3xl mx-auto px-5 py-12 space-y-8 text-sm leading-relaxed text-slate-300">{children}</article>
  </div>
);

const Sec: React.FC<{ n: number; title: string; children: React.ReactNode }> = ({ n, title, children }) => (
  <section className="space-y-2">
    <h2 className="text-lg font-bold text-slate-50">{n}. {title}</h2>
    <div className="space-y-2 text-slate-400">{children}</div>
  </section>
);

const Ul: React.FC<{ items: string[] }> = ({ items }) => (
  <ul className="list-disc pl-5 space-y-1">{items.map(i => <li key={i}>{i}</li>)}</ul>
);

export const TermsPage: React.FC = () => {
  const { brandName: b } = useConfig();
  return (
    <LegalShell title="Terms of Service" intro={`The rules for using ${b}. Please read them before you create an account or buy a number.`}>
      <Sec n={1} title="About the service">
        <p>{b} sells temporary virtual phone numbers so you can receive verification codes (OTPs) by SMS. A number is rented for a short time, usually 20 minutes, and is not a permanent phone line. You cannot make calls with it.</p>
      </Sec>
      <Sec n={2} title="Your account">
        <Ul items={[
          'You must be at least 18 years old, or have the permission of a parent or guardian.',
          'Give accurate information and keep your password private. You are responsible for activity on your account.',
          'One person, one account. Do not create several accounts to avoid a restriction or a ban.',
          'Tell us straight away if you think someone else has accessed your account.'
        ]} />
      </Sec>
      <Sec n={3} title="Wallet and payments">
        <Ul items={[
          'You fund your wallet by bank transfer and upload your payment receipt. Your balance is credited after we confirm the payment.',
          'Prices are shown in naira before you confirm an order and can change over time.',
          'Wallet balance is used only to buy numbers on this service. It is not a bank account, earns no interest, and is not a deposit.',
          'Deposits that cannot be verified may be declined. Sending false or edited receipts will lead to a ban.'
        ]} />
      </Sec>
      <Sec n={4} title="Orders and refunds">
        <p>You are charged when you order a number. If no code arrives before the number expires, or you cancel before a code arrives, the full price is returned to your wallet automatically. Full details are in our <Link to="/refund-policy" className="text-emerald-700 underline">Refund Policy</Link>.</p>
        <p>We cannot guarantee that every website or app will send a code to a virtual number. Some services block them.</p>
      </Sec>
      <Sec n={5} title="Acceptable use">
        <p>You agree not to use {b} to:</p>
        <Ul items={[
          'break the law, or take part in fraud, scams, harassment, spam or any form of abuse;',
          'create accounts using stolen identities, stolen payment details or false information;',
          'attack, overload, scrape, reverse engineer or interfere with the service;',
          'resell access to the service or its numbers without our written permission.'
        ]} />
      </Sec>
      <Sec n={6} title="Restrictions, suspension and bans">
        <p>To protect customers and the service, we may restrict (pause buying and deposits), suspend or ban an account, with or without notice, if we suspect a breach of these terms, fraud, chargebacks or abuse. When we ban an account, any remaining balance may be held while we review the case, and may be refused if the account was used for fraud or abuse.</p>
      </Sec>
      <Sec n={7} title="Service availability">
        <p>Numbers come from third-party providers, so availability, speed and prices can change without notice. We work to keep the service running, but we do not promise it will always be available or error free. We may update or stop features at any time.</p>
      </Sec>
      <Sec n={8} title="Limits of our responsibility">
        <p>The service is provided "as is". To the extent the law allows, {b} is not responsible for losses caused by third-party websites that block or delay codes, by your use of a number for a purpose that breaks another service's rules, or by events outside our control. Our total responsibility for any order is limited to the amount you paid for that order.</p>
      </Sec>
      <Sec n={9} title="Changes to these terms">
        <p>We may update these terms. The date at the top shows the latest version. If you keep using the service after a change, you accept the new terms.</p>
      </Sec>
      <Sec n={10} title="Contact">
        <p>Questions about these terms? Use the support button on any page to chat with us on Telegram.</p>
      </Sec>
    </LegalShell>
  );
};

export const PrivacyPage: React.FC = () => {
  const { brandName: b } = useConfig();
  return (
    <LegalShell title="Privacy Policy" intro={`What ${b} collects about you, why, and the choices you have.`}>
      <Sec n={1} title="What we collect">
        <Ul items={[
          'Account details: your name, email address, phone number (optional) and a securely hashed password. If you sign in with Google, we receive your name and email from Google.',
          'Order details: the services and numbers you buy, the codes received, prices, and timestamps.',
          'Wallet details: deposits, refunds, purchases and the payment receipts you upload.',
          'Technical details: your IP address, the time of your last sign-in and how many times you have signed in. We use these to keep accounts safe.'
        ]} />
      </Sec>
      <Sec n={2} title="Why we use it">
        <Ul items={[
          'To create your account, sell you numbers, deliver codes and process refunds.',
          'To confirm deposits, prevent fraud and protect the service.',
          'To send you important emails, such as email verification and password reset.',
          'To give you support, and to meet legal obligations.'
        ]} />
      </Sec>
      <Sec n={3} title="Who we share it with">
        <p>We do not sell your personal data. We share only what is needed with the services that help us run {b}: our number providers (they receive the service and country you order, not your identity), our hosting and database providers, our email provider, and our image host for uploaded receipts. We may disclose information when the law requires it or to protect against fraud.</p>
      </Sec>
      <Sec n={4} title="How we protect it">
        <p>Passwords are hashed and never stored in readable form. Connections to the site are encrypted. Access to administrative tools is restricted, protected by a password and optional two-step verification, and administrative actions on customer accounts are logged. No system is perfectly secure, so please use a strong, unique password.</p>
      </Sec>
      <Sec n={5} title="How long we keep it">
        <p>We keep account, order and wallet records for as long as your account is open and for a reasonable period afterwards, so we can handle disputes, prevent fraud and meet record-keeping duties.</p>
      </Sec>
      <Sec n={6} title="Your choices and rights">
        <p>You can view and update your name, phone number and password on your Account page. You may ask us to correct your data, to give you a copy of it, or to delete your account, subject to records we must keep by law or to prevent fraud. We handle personal data in line with applicable data protection laws, including the Nigeria Data Protection Act 2023. To make a request, contact support from any page.</p>
      </Sec>
      <Sec n={7} title="Cookies and storage">
        <p>We use your browser's local storage to keep you signed in and to remember small preferences. We do not use advertising trackers.</p>
      </Sec>
      <Sec n={8} title="Children">
        <p>{b} is not meant for anyone under 18, and we do not knowingly collect their data.</p>
      </Sec>
      <Sec n={9} title="Changes">
        <p>If we change this policy we will update the date above. Your use of the service after a change means you accept it.</p>
      </Sec>
    </LegalShell>
  );
};

export const RefundPage: React.FC = () => {
  const { brandName: b } = useConfig();
  return (
    <LegalShell title="Refund Policy" intro={`When ${b} returns your money, and how long it takes.`}>
      <Sec n={1} title="Automatic refunds for numbers">
        <p>Refunds for numbers are automatic and go straight back to your wallet.</p>
        <Ul items={[
          'No code arrived before the number expired: full refund.',
          'You cancelled the number before any code arrived: full refund.',
          'The provider could not supply the number: you are not charged, or the charge is returned.'
        ]} />
      </Sec>
      <Sec n={2} title="When we do not refund">
        <Ul items={[
          'A code was delivered to your number, even if the website later rejected it or you did not use it.',
          'You entered the wrong number or chose the wrong service.',
          'The website or app you were verifying blocks virtual numbers, but only after a code was delivered.',
          'The account was banned or restricted for fraud or abuse.'
        ]} />
      </Sec>
      <Sec n={3} title="Refunds go to your wallet">
        <p>Refunds are returned as wallet balance that you can use on any future order. Wallet deposits are not paid out as cash, except where the law requires it or where we decide to as a goodwill gesture.</p>
      </Sec>
      <Sec n={4} title="Declined or wrong deposits">
        <p>If a deposit is declined, the money was not credited to your wallet. If you paid and your deposit is still pending, or was declined by mistake, contact support with your payment receipt and we will review it.</p>
      </Sec>
      <Sec n={5} title="If something looks wrong">
        <p>Check your Order history and Wallet ledger first, since every refund is recorded there. If a refund is missing, contact support with your order ID and we will look into it.</p>
      </Sec>
    </LegalShell>
  );
};

export const StatusPage: React.FC = () => {
  const { brandName: b } = useConfig();
  const [state, setState] = useState<'loading' | 'ok' | 'down'>('loading');
  const [info, setInfo] = useState<{ uptimeSeconds?: number; ms?: number; checked?: number }>({});

  const check = async () => {
    const t0 = performance.now();
    try {
      const r = await fetch('/api/health', { cache: 'no-store' });
      const j = await r.json();
      setState(r.ok && j.status === 'ok' ? 'ok' : 'down');
      setInfo({ uptimeSeconds: j.uptimeSeconds, ms: Math.round(performance.now() - t0), checked: Date.now() });
    } catch {
      setState('down');
      setInfo({ checked: Date.now() });
    }
  };

  useEffect(() => {
    check();
    const id = setInterval(check, 30_000);
    return () => clearInterval(id);
  }, []);

  const uptime = (s?: number) => {
    if (s === undefined) return 'Unknown';
    const d = Math.floor(s / 86400), h = Math.floor((s % 86400) / 3600), m = Math.floor((s % 3600) / 60);
    return d ? `${d}d ${h}h` : h ? `${h}h ${m}m` : `${m}m`;
  };

  return (
    <div>
      <div className="border-b border-slate-800/70 bg-slate-900/40">
        <div className="max-w-3xl mx-auto px-5 py-14 text-center">
          <div className="text-xs font-bold uppercase tracking-[0.18em] text-emerald-700">Status</div>
          <h1 className="mt-3 text-3xl sm:text-4xl font-extrabold text-slate-50">{b} system status</h1>
        </div>
      </div>
      <div className="max-w-3xl mx-auto px-5 py-12 space-y-4">
        <div className={`rounded-2xl border p-6 flex items-center gap-4 ${state === 'ok' ? 'border-emerald-500/30 bg-emerald-500/10' : state === 'down' ? 'border-rose-500/30 bg-rose-500/10' : 'border-slate-800 bg-slate-900'}`}>
          {state === 'ok' ? <CheckCircle2 className="w-8 h-8 text-emerald-600" /> : state === 'down' ? <AlertTriangle className="w-8 h-8 text-rose-600" /> : <RefreshCw className="w-8 h-8 text-slate-400 animate-spin" />}
          <div>
            <div className="text-lg font-bold text-slate-50">
              {state === 'ok' ? 'All systems operational' : state === 'down' ? 'We are having trouble connecting' : 'Checking...'}
            </div>
            <div className="text-sm text-slate-400">
              {state === 'down' ? 'If this page keeps showing this, the service may be restarting. Please try again in a minute.' : 'Orders, wallet and sign-in are working normally.'}
            </div>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3">
          <div className="rounded-xl border border-slate-800 bg-slate-900 p-4"><div className="text-xs text-slate-500">Response time</div><div className="font-mono font-bold text-slate-50">{info.ms !== undefined ? `${info.ms} ms` : '-'}</div></div>
          <div className="rounded-xl border border-slate-800 bg-slate-900 p-4"><div className="text-xs text-slate-500">Server running for</div><div className="font-mono font-bold text-slate-50">{uptime(info.uptimeSeconds)}</div></div>
        </div>
        <p className="text-xs text-slate-500 text-center">
          {info.checked ? `Last checked ${new Date(info.checked).toLocaleTimeString()}. ` : ''}Updates every 30 seconds. If a number is not arriving, the cause is usually the website sending the code, not {b}. Contact support from any page.
        </p>
      </div>
    </div>
  );
};
