import React, { useState } from 'react';
import {
  Zap, ShieldCheck, Globe2, Wallet, RotateCcw, Headphones, ArrowRight, ChevronDown,
  UserPlus, Landmark, Smartphone, KeyRound, Server
} from 'lucide-react';
import { Link } from '../router';
import { Reveal } from '../components/ui/PageTransition';
import { useConfig } from '../config';

const PageHeading: React.FC<{ eyebrow: string; title: string; sub: string }> = ({ eyebrow, title, sub }) => (
  <div className="border-b border-slate-800/70 bg-slate-900/40">
    <div className="relative max-w-3xl mx-auto px-5 py-16 text-center">
      <div className="text-xs font-bold tracking-[0.18em] uppercase text-emerald-700 mb-3">{eyebrow}</div>
      <h1 className="text-3xl sm:text-4xl font-extrabold text-slate-50">{title}</h1>
      <p className="mt-4 text-slate-400 leading-relaxed">{sub}</p>
    </div>
  </div>
);

const Cta: React.FC = () => (
  <section className="max-w-6xl mx-auto px-5 pb-20">
    <div className="rounded-3xl border border-slate-800 bg-slate-900 p-10 sm:p-14 text-center">
      <h2 className="text-2xl sm:text-3xl font-extrabold text-slate-50">Ready to get your first number?</h2>
      <p className="mt-3 text-slate-400">Create a free account, fund your wallet and receive your first code in minutes.</p>
      <Link to="/signup" className="mt-7 inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white font-semibold transition-colors">
        Create free account <ArrowRight className="w-4 h-4" />
      </Link>
    </div>
  </section>
);

// ---------------------------------------------------------------- Home
export const HomePage: React.FC = () => {
  const { brandName } = useConfig();
  const features = [
    { icon: Zap, title: 'Codes in seconds', text: 'Your number is live the moment you order, and the code appears on screen as soon as it arrives.' },
    { icon: RotateCcw, title: 'Automatic refunds', text: 'No code, or you cancel in time? The full amount returns to your wallet automatically.' },
    { icon: Globe2, title: 'USA and worldwide', text: 'Pick a dedicated USA server or browse numbers from many other countries.' },
    { icon: Wallet, title: 'One simple wallet', text: 'Fund once by bank transfer, then buy as many numbers as you like. Every transaction is recorded.' },
    { icon: ShieldCheck, title: 'Private and secure', text: 'Encrypted passwords, signed sessions and optional Google sign-in keep your account safe.' },
    { icon: Headphones, title: 'Real human support', text: 'Chat with our support bot on Telegram from any page when you need a hand.' }
  ];

  return (
    <div>
      <section className="border-b border-slate-800/70">
        <div className="relative max-w-6xl mx-auto px-5 pt-20 pb-24 grid lg:grid-cols-[1.15fr_1fr] gap-14 items-center">
          <Reveal>
            <span className="inline-flex items-center gap-2 px-3 py-1.5 rounded-full border border-slate-700 bg-slate-900/70 text-xs font-medium text-slate-300">
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400" /> Virtual numbers with instant OTP
            </span>
            <h1 className="mt-6 text-4xl sm:text-5xl leading-tight font-extrabold text-slate-50">
              Verification codes,<br />
              <span className="text-emerald-700">without the wait.</span>
            </h1>
            <p className="mt-6 text-lg text-slate-400 max-w-xl leading-relaxed">
              {brandName} gives you temporary phone numbers for account verification. Choose a service, get a number, see your code live, and only pay when it works.
            </p>
            <div className="mt-9 flex flex-wrap gap-3">
              <Link to="/signup" className="inline-flex items-center gap-2 px-6 py-3.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white font-semibold transition-colors">
                Get started free <ArrowRight className="w-4 h-4" />
              </Link>
              <Link to="/how-it-works" className="px-6 py-3.5 rounded-xl border border-slate-700 hover:border-slate-500 text-slate-200 font-semibold transition-colors">
                See how it works
              </Link>
            </div>
          </Reveal>

          <Reveal delay={0.12}>
            <div className="rounded-2xl border border-slate-800 bg-slate-900/80 backdrop-blur p-6 shadow-2xl shadow-slate-900/10">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span className="font-semibold text-slate-300">Live order</span>
                <span className="inline-flex items-center gap-1.5 text-emerald-700"><span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />Waiting for SMS</span>
              </div>
              <div className="mt-5 text-[11px] uppercase tracking-wider text-slate-500">Your number</div>
              <div className="mt-1 font-mono text-2xl text-slate-50 tracking-wide">+1 (555) 014-2290</div>
              <div className="mt-6 rounded-xl bg-slate-950 border border-slate-800 p-4">
                <div className="text-[11px] uppercase tracking-wider text-slate-500">Verification code</div>
                <div className="mt-1 font-mono text-3xl font-bold text-emerald-700 tracking-[0.3em]">482 910</div>
              </div>
              <div className="mt-4 flex items-center justify-between text-xs text-slate-500">
                <span>Sample screen, for illustration</span>
                <span>Refund if no code</span>
              </div>
            </div>
          </Reveal>
        </div>
      </section>

      <section className="max-w-6xl mx-auto px-5 py-20">
        <Reveal className="max-w-2xl">
          <h2 className="text-3xl font-extrabold text-slate-50">Built for people who verify a lot of accounts</h2>
          <p className="mt-3 text-slate-400">Everything you need to order, track and pay for numbers in one clean dashboard.</p>
        </Reveal>
        <div className="mt-10 grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {features.map((f, i) => (
            <Reveal key={f.title} delay={i * 0.05}>
              <div className="h-full rounded-2xl border border-slate-800 bg-slate-900/60 p-6 hover:border-slate-700 transition-colors">
                <div className="w-11 h-11 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center">
                  <f.icon className="w-5 h-5 text-emerald-700" />
                </div>
                <h3 className="mt-5 text-lg font-bold text-slate-50">{f.title}</h3>
                <p className="mt-2 text-sm text-slate-400 leading-relaxed">{f.text}</p>
              </div>
            </Reveal>
          ))}
        </div>
      </section>
      <Cta />
    </div>
  );
};

// ---------------------------------------------------------------- Services
const SERVICES = [
  { name: 'WhatsApp', tag: 'Messaging' }, { name: 'Telegram', tag: 'Messaging' },
  { name: 'Google / Gmail', tag: 'Email' }, { name: 'Instagram', tag: 'Social' },
  { name: 'TikTok', tag: 'Social' }, { name: 'Facebook', tag: 'Social' },
  { name: 'X (Twitter)', tag: 'Social' }, { name: 'Discord', tag: 'Gaming' },
  { name: 'Steam', tag: 'Gaming' }, { name: 'Netflix', tag: 'Streaming' },
  { name: 'OpenAI', tag: 'Tools' }, { name: 'Many more', tag: 'See the dashboard' }
];

export const ServicesPage: React.FC = () => (
  <div>
    <PageHeading eyebrow="Services" title="Numbers for the apps you use" sub="Live availability and exact prices are shown inside your dashboard, because stock and cost change throughout the day." />
    <section className="max-w-6xl mx-auto px-5 py-16">
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {SERVICES.map((s, i) => (
          <Reveal key={s.name} delay={i * 0.03}>
            <div className="rounded-xl border border-slate-800 bg-slate-900/60 p-5">
              <div className="font-semibold text-slate-50">{s.name}</div>
              <div className="text-xs text-slate-500 mt-1">{s.tag}</div>
            </div>
          </Reveal>
        ))}
      </div>

      <div className="mt-12 grid md:grid-cols-2 gap-5">
        <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-7">
          <Server className="w-6 h-6 text-emerald-700" />
          <h3 className="mt-4 text-lg font-bold text-slate-50">Multiple servers</h3>
          <p className="mt-2 text-sm text-slate-400 leading-relaxed">Choose a USA-focused server or a worldwide server. If one is busy, another often has stock.</p>
        </div>
        <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-7">
          <RotateCcw className="w-6 h-6 text-emerald-700" />
          <h3 className="mt-4 text-lg font-bold text-slate-50">Pay only for delivered codes</h3>
          <p className="mt-2 text-sm text-slate-400 leading-relaxed">Orders that expire or are cancelled before a code arrives are refunded to your wallet automatically.</p>
        </div>
      </div>
    </section>
    <Cta />
  </div>
);

// ---------------------------------------------------------------- How it works
export const HowItWorksPage: React.FC = () => {
  const steps = [
    { icon: UserPlus, title: 'Create your account', text: 'Sign up with your email or continue with Google. It takes less than a minute.' },
    { icon: Landmark, title: 'Fund your wallet', text: 'Pick a payment method, transfer the amount and upload your receipt. Approved deposits are credited to your wallet.' },
    { icon: Smartphone, title: 'Choose a service', text: 'Select a server, country and service, then confirm the price. The number is yours right away.' },
    { icon: KeyRound, title: 'Receive your code', text: 'Use the number on the app you are verifying. The code appears on your screen the moment it arrives.' }
  ];
  return (
    <div>
      <PageHeading eyebrow="How it works" title="From sign-up to code in four steps" sub="No contracts, no monthly fees. You only spend what you use." />
      <section className="max-w-4xl mx-auto px-5 py-16">
        <div className="space-y-5">
          {steps.map((s, i) => (
            <Reveal key={s.title} delay={i * 0.05}>
              <div className="flex gap-5 rounded-2xl border border-slate-800 bg-slate-900/60 p-6">
                <div className="shrink-0 w-12 h-12 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center">
                  <s.icon className="w-6 h-6 text-emerald-700" />
                </div>
                <div>
                  <div className="text-xs font-bold text-emerald-700 tracking-wider">STEP {i + 1}</div>
                  <h3 className="mt-1 text-lg font-bold text-slate-50">{s.title}</h3>
                  <p className="mt-1.5 text-sm text-slate-400 leading-relaxed">{s.text}</p>
                </div>
              </div>
            </Reveal>
          ))}
        </div>
      </section>
      <Cta />
    </div>
  );
};

// ---------------------------------------------------------------- FAQ
const FAQS = [
  { q: 'How long does a code take to arrive?', a: 'Most codes arrive within seconds, but it depends on the service sending it. Your number stays active for 20 minutes.' },
  { q: 'What if I never receive a code?', a: 'If the order expires with no code, or you cancel before one arrives, the full price is refunded to your wallet automatically.' },
  { q: 'How do I fund my wallet?', a: 'Open Wallet, choose a payment method, transfer the amount and upload your receipt. Once the payment is confirmed your balance is updated and you get an email.' },
  { q: 'Can I sign in with Google?', a: 'Yes. Use the Continue with Google button on the sign-in page. If you already have an account with the same email, it will be linked.' },
  { q: 'I forgot my password. What now?', a: 'Use the Forgot password page. We will email you a secure link that is valid for one hour.' },
  { q: 'How do I contact support?', a: 'Use the support button at the bottom right of any page to chat with our Telegram support bot.' }
];

export const FaqPage: React.FC = () => {
  const [open, setOpen] = useState<number | null>(0);
  return (
    <div>
      <PageHeading eyebrow="FAQ" title="Questions, answered" sub="Quick answers to the things people ask most." />
      <section className="max-w-3xl mx-auto px-5 py-16 space-y-3">
        {FAQS.map((f, i) => (
          <div key={f.q} className="rounded-xl border border-slate-800 bg-slate-900/60">
            <button onClick={() => setOpen(open === i ? null : i)} className="w-full flex items-center justify-between gap-4 text-left px-5 py-4">
              <span className="font-semibold text-slate-50">{f.q}</span>
              <ChevronDown className={`w-5 h-5 text-slate-400 shrink-0 transition-transform ${open === i ? 'rotate-180' : ''}`} />
            </button>
            {open === i && <p className="px-5 pb-5 text-sm text-slate-400 leading-relaxed">{f.a}</p>}
          </div>
        ))}
      </section>
      <Cta />
    </div>
  );
};
