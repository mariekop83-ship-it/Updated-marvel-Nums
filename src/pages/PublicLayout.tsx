import React, { useRef, useState } from 'react';
import { Menu, X } from 'lucide-react';
import { Link, navigate, usePath } from '../router';
import { Logo } from '../components/ui/Logo';
import { useConfig } from '../config';
import { InstallButton } from '../pwa/install';
import { SupportButton } from '../components/SupportButton';

const BASE_NAV = [
  { to: '/', label: 'Home' },
  { to: '/services', label: 'Services' },
  { to: '/how-it-works', label: 'How it works' },
  { to: '/faq', label: 'FAQ' }
];
const PARTNER_NAV = { to: '/partner', label: 'Partners' };

export const PublicLayout: React.FC<{ children: React.ReactNode; loggedIn?: boolean }> = ({ children, loggedIn }) => {
  const { brandName, adminPath, partner } = useConfig();
  const path = usePath();
  // Shown only while the admin has the partner program or the API switched on
  const NAV = partner.reseller || partner.api ? [...BASE_NAV, PARTNER_NAV] : BASE_NAV;
  const [open, setOpen] = useState(false);
  const clicks = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Hidden shortcut for the owner: click the copyright line 6 times.
  const secretClick = () => {
    clicks.current += 1;
    if (timer.current) clearTimeout(timer.current);
    if (clicks.current >= 6) {
      clicks.current = 0;
      navigate(adminPath);
      return;
    }
    timer.current = setTimeout(() => { clicks.current = 0; }, 4000);
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-950 text-slate-100">
      <header className="sticky top-0 z-40 backdrop-blur-xl bg-slate-950/75 border-b border-slate-800/70">
        <div className="max-w-6xl mx-auto px-5 h-16 flex items-center justify-between">
          <Link to="/" aria-label={`${brandName} home`}><Logo name={brandName} /></Link>

          <nav className="hidden md:flex items-center gap-1">
            {NAV.map(n => (
              <Link
                key={n.to}
                to={n.to}
                className={`px-3.5 py-2 rounded-lg text-sm font-medium transition-colors ${
                  path === n.to ? 'text-slate-50 bg-slate-800/80' : 'text-slate-400 hover:text-slate-50'
                }`}
              >
                {n.label}
              </Link>
            ))}
          </nav>

          <div className="hidden md:flex items-center gap-2">
            {loggedIn ? (
              <Link to="/dashboard" className="px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-600 text-white text-sm font-semibold transition-colors">
                Open dashboard
              </Link>
            ) : (
              <>
                <InstallButton brand={brandName} label="Install app" className="inline-flex items-center gap-2 px-3 py-2 text-sm font-semibold text-emerald-700 hover:bg-emerald-500/10 rounded-lg" />
                <Link to="/login" className="px-4 py-2 text-sm font-semibold text-slate-300 hover:text-slate-50">Sign in</Link>
                <Link to="/signup" className="px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-600 text-white text-sm font-semibold transition-colors">
                  Create account
                </Link>
              </>
            )}
          </div>

          <button className="md:hidden p-2 text-slate-300" onClick={() => setOpen(o => !o)} aria-label="Menu">
            {open ? <X className="w-6 h-6" /> : <Menu className="w-6 h-6" />}
          </button>
        </div>

        {open && (
          <div className="md:hidden border-t border-slate-800 bg-slate-950 px-5 py-4 space-y-1">
            {NAV.map(n => (
              <Link key={n.to} to={n.to} onClick={() => setOpen(false)} className="block px-3 py-2.5 rounded-lg text-slate-200 hover:bg-slate-900">
                {n.label}
              </Link>
            ))}
            <InstallButton brand={brandName} label="Install app" className="w-full flex items-center justify-center gap-2 mt-3 px-4 py-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-700 text-sm font-semibold" />
            <div className="grid grid-cols-2 gap-2 pt-3">
              {loggedIn ? (
                <Link to="/dashboard" onClick={() => setOpen(false)} className="col-span-2 text-center px-4 py-2.5 rounded-lg bg-emerald-500 text-white text-sm font-semibold">Open dashboard</Link>
              ) : (
                <>
                  <Link to="/login" onClick={() => setOpen(false)} className="text-center px-4 py-2.5 rounded-lg border border-slate-700 text-sm font-semibold">Sign in</Link>
                  <Link to="/signup" onClick={() => setOpen(false)} className="text-center px-4 py-2.5 rounded-lg bg-emerald-500 text-white text-sm font-semibold">Get started</Link>
                </>
              )}
            </div>
          </div>
        )}
      </header>

      <main className="flex-1">{children}</main>

      <footer className="border-t border-slate-800/70 bg-slate-950">
        <div className="max-w-6xl mx-auto px-5 py-10 grid gap-8 md:grid-cols-[1.4fr_1fr_1fr]">
          <div className="space-y-3">
            <Logo name={brandName} size={30} />
            <p className="text-sm text-slate-400 max-w-xs leading-relaxed">
              Virtual phone numbers with instant OTP delivery. Pay from your wallet, get your code, and automatic refunds when nothing arrives.
            </p>
          </div>
          <div className="space-y-2 text-sm">
            <div className="font-semibold text-slate-200">Company</div>
            {NAV.slice(1).map(n => (
              <Link key={n.to} to={n.to} className="block text-slate-400 hover:text-slate-50">{n.label}</Link>
            ))}
          </div>
          <div className="space-y-2 text-sm">
            <div className="font-semibold text-slate-200">Account</div>
            <Link to="/login" className="block text-slate-400 hover:text-slate-50">Sign in</Link>
            <Link to="/signup" className="block text-slate-400 hover:text-slate-50">Create account</Link>
            <Link to="/forgot-password" className="block text-slate-400 hover:text-slate-50">Forgot password</Link>
          </div>
        </div>
        <div className="border-t border-slate-800/70">
          <div className="max-w-6xl mx-auto px-5 py-4 flex flex-wrap gap-x-6 gap-y-2 text-xs text-slate-400">
            <Link to="/terms" className="hover:text-slate-50">Terms of Service</Link>
            <Link to="/privacy" className="hover:text-slate-50">Privacy Policy</Link>
            <Link to="/refund-policy" className="hover:text-slate-50">Refund Policy</Link>
            <Link to="/status" className="hover:text-slate-50">System status</Link>
          </div>
        </div>
        <div className="border-t border-slate-800/70">
          <div className="max-w-6xl mx-auto px-5 py-5 text-xs text-slate-500">
            <span onClick={secretClick} className="select-none cursor-default">
              © {new Date().getFullYear()} {brandName}.
            </span>{' '}
            All rights reserved.
          </div>
        </div>
      </footer>

      <SupportButton />
    </div>
  );
};
