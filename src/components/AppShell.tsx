import { usePerks, MyPerks } from '../myPerks';
import React, { useEffect, useRef, useState } from 'react';
import {
  LayoutDashboard, PhoneCall, MessageSquareText, Clock, Wallet, UserRound, Bell, Plus,
  LogOut, Headphones, MailWarning, CheckCheck, Image as ImageIcon, Wrench, Rocket, Store, LayoutGrid, GraduationCap, MessageCircle, Handshake, Code2
} from 'lucide-react';
import { Link, usePath } from '../router';
import { AnimatedNumber } from './ui/AnimatedNumber';
import { FloatingMenu } from './FloatingMenu';
import { Logo } from './ui/Logo';
import { InstallBanner, InstallButton } from '../pwa/install';
import { useConfig } from '../config';
import { useFeatures } from '../features';
import { api } from '../api/client';
import { supportUrl } from '../support';
import { User, UserNotification } from '../types';

export const NAV_ITEMS = [
  { to: '/dashboard', label: 'Overview', icon: LayoutDashboard },
  { to: '/buy', label: 'Buy number', icon: PhoneCall },
  { to: '/numbers', label: 'Active numbers', icon: MessageSquareText },
  { to: '/orders', label: 'Order history', icon: Clock },
  { to: '/marketplace', label: 'Marketplace', icon: Store },
  { to: '/pictures', label: 'Working pictures', icon: ImageIcon },
  { to: '/tools', label: 'Tools', icon: Wrench },
  { to: '/boosting', label: 'Boosting', icon: Rocket },
  { to: '/more', label: 'More services', icon: LayoutGrid },
  { to: '/tutorials', label: 'Tutorials', icon: GraduationCap },
  { to: '/support-chat', label: 'Live support', icon: MessageCircle },
  { to: '/partner/dashboard', label: 'Partner program', icon: Handshake },
  { to: '/partner/api', label: 'API & docs', icon: Code2 },
  { to: '/wallet', label: 'Wallet', icon: Wallet },
  { to: '/profile', label: 'Account', icon: UserRound }
];

interface AppShellProps {
  user: User;
  walletBalance: number;
  activeOrdersCount: number;
  notifications: UserNotification[];
  onOpenFundWallet: () => void;
  onLogout: () => void;
  onMarkNotificationsRead: () => void;
  children: React.ReactNode;
}

const fmt = (n: number) => `₦${n.toLocaleString('en-NG', { maximumFractionDigits: 2 })}`;

export const AppShell: React.FC<AppShellProps> = ({
  user, walletBalance, activeOrdersCount, notifications,
  onOpenFundWallet, onLogout, onMarkNotificationsRead, children
}) => {
  const { brandName, partner } = useConfig();
  const feats = useFeatures();
  const path = usePath();
  const perks = usePerks(() => api.raw<MyPerks>('/perks'));
  const [seen, setSeen] = useState('');
  const [bellOpen, setBellOpen] = useState(false);
  const [resent, setResent] = useState(false);
  const bellRef = useRef<HTMLDivElement>(null);
  const unread = notifications.filter(n => !n.read).length;

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (bellRef.current && !bellRef.current.contains(e.target as Node)) setBellOpen(false);
    };
    document.addEventListener('mousedown', close);
    return () => document.removeEventListener('mousedown', close);
  }, []);

  const openSupport = () => {
    api.getSupportSettings().then(res => {
      const url = supportUrl(res, 'support');
      if (url) window.open(url, '_blank', 'noopener');
    }).catch(() => {});
  };

  const isActive = (to: string) => path === to || (to === '/buy' && path === '/buy2') || (to === '/more' && ['/temp-email', '/rental', '/airtime', '/telegram-tick', '/websites', '/activation-code'].includes(path));

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 lg:grid lg:grid-cols-[250px_1fr]">
      {/* Desktop sidebar */}
      <aside className="hidden lg:flex sticky top-0 h-screen flex-col border-r border-slate-800/80 bg-slate-950 px-4 py-5">
        <Link to="/dashboard" className="px-2 mb-8"><Logo name={brandName} /></Link>
        <nav className="space-y-1 flex-1 overflow-y-auto -mr-2 pr-2">
          {NAV_ITEMS.filter(item => feats.pageOn(item.to) && (item.to === '/partner/dashboard' ? partner.reseller : item.to === '/partner/api' ? partner.api : true)).map(item => (
            <Link
              key={item.to}
              to={item.to}
              className={`flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-colors ${
                isActive(item.to)
                  ? 'bg-emerald-500/12 text-slate-50 ring-1 ring-emerald-500/30'
                  : 'text-slate-400 hover:text-slate-50 hover:bg-slate-900'
              }`}
            >
              <item.icon className={`w-[18px] h-[18px] ${isActive(item.to) ? 'text-emerald-700' : ''}`} />
              <span className="flex-1">{item.label}</span>
              {item.to === '/numbers' && activeOrdersCount > 0 && (
                <span className="min-w-5 h-5 px-1.5 rounded-full bg-amber-400 text-slate-50 text-[11px] font-bold flex items-center justify-center">{activeOrdersCount}</span>
              )}
            </Link>
          ))}
        </nav>
        <InstallButton brand={brandName} className="flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm text-emerald-700 font-semibold hover:bg-emerald-500/10 w-full" />
        <button onClick={openSupport} className="flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm text-slate-400 hover:text-slate-50 hover:bg-slate-900">
          <Headphones className="w-[18px] h-[18px]" /> Support
        </button>
        <button onClick={onLogout} className="flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm text-slate-400 hover:text-rose-700 hover:bg-slate-900">
          <LogOut className="w-[18px] h-[18px]" /> Sign out
        </button>
      </aside>

      <div className="min-w-0 flex flex-col min-h-screen pb-20 lg:pb-0">
        {/* Top bar */}
        <header className="sticky top-0 z-30 h-16 flex items-center justify-between gap-3 px-4 sm:px-8 border-b border-slate-800/80 bg-slate-950/85 backdrop-blur-xl">
          <div className="lg:hidden"><Link to="/dashboard"><Logo name={brandName} size={30} /></Link></div>
          <div className="hidden lg:block text-sm text-slate-400">
            Hi, <span className="text-slate-50 font-semibold">{user.name.split(' ')[0]}</span>
          </div>

          <div className="flex items-center gap-2 sm:gap-3">
            <Link to="/wallet" className="hidden sm:flex flex-col items-end leading-tight pr-1">
              <span className="text-[10px] uppercase tracking-wider text-slate-500">Balance</span>
              <span className="text-sm font-bold text-slate-50">₦<AnimatedNumber value={walletBalance} /></span>
            </Link>
            <button onClick={onOpenFundWallet} className="flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-600 text-white text-sm font-semibold transition-colors">
              <Plus className="w-4 h-4" /> <span>Fund</span>
            </button>

            <div ref={bellRef} className="relative">
              <button
                onClick={() => { setBellOpen(o => !o); if (!bellOpen && unread) onMarkNotificationsRead(); }}
                className="relative p-2.5 rounded-lg text-slate-300 hover:bg-slate-900"
                aria-label="Notifications"
              >
                <Bell className="w-5 h-5" />
                {unread > 0 && <span className="absolute top-1.5 right-1.5 w-2.5 h-2.5 rounded-full bg-rose-500 ring-2 ring-slate-950" />}
              </button>
              {bellOpen && (
                <div className="absolute right-0 mt-2 w-[min(360px,calc(100vw-2rem))] rounded-2xl border border-slate-800 bg-slate-900 shadow-2xl shadow-slate-900/10 overflow-hidden">
                  <div className="flex items-center justify-between px-4 py-3 border-b border-slate-800">
                    <span className="text-sm font-semibold text-slate-50">Notifications</span>
                    <CheckCheck className="w-4 h-4 text-slate-500" />
                  </div>
                  <div className="max-h-96 overflow-y-auto divide-y divide-slate-800">
                    {notifications.length === 0 ? (
                      <div className="py-10 text-center text-sm text-slate-500">Nothing yet</div>
                    ) : notifications.slice(0, 10).map(n => (
                      <div key={n.id} className="px-4 py-3">
                        <div className="text-sm font-semibold text-slate-50">{n.title}</div>
                        <div className="text-xs text-slate-400 mt-0.5 leading-relaxed whitespace-pre-wrap">{n.message}</div>
                        <div className="text-[11px] text-slate-600 mt-1">{new Date(n.createdAt).toLocaleString()}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        {user.emailVerified === false && (
          <div className="flex flex-wrap items-center gap-3 px-4 sm:px-8 py-2.5 bg-amber-400/10 border-b border-amber-400/20 text-sm text-amber-700">
            <MailWarning className="w-4 h-4 shrink-0" />
            <span className="flex-1 min-w-[200px]">Please confirm your email address. We sent a link to {user.email}.</span>
            <button
              disabled={resent}
              onClick={() => api.resendVerification().then(() => setResent(true)).catch(() => {})}
              className="font-semibold underline underline-offset-2 disabled:no-underline disabled:opacity-70"
            >
              {resent ? 'Sent' : 'Resend email'}
            </button>
          </div>
        )}

        {perks.note && seen !== perks.note.id && localStorage.getItem('note') !== perks.note.id && (
          <div className="flex items-start gap-3 px-4 sm:px-8 py-3 bg-emerald-500 text-white text-sm font-semibold">
            <span className="flex-1 whitespace-pre-wrap">{perks.note.message}</span>
            <button aria-label="Close message" onClick={() => { localStorage.setItem('note', perks.note!.id); setSeen(perks.note!.id); }}>✕</button>
          </div>
        )}
        {perks.discount > 0 && <div className="px-4 py-2 text-center text-sm font-semibold bg-amber-400/15 text-amber-700">₦{perks.discount.toLocaleString()} off Marketplace, Working Pictures and Tools</div>}

        <InstallBanner brand={brandName} />
        {user.isRestricted && (
          <div className="px-4 sm:px-8 pt-4 max-w-6xl w-full mx-auto">
            <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 text-sm text-amber-700">
              <b>Your account is restricted.</b> You can view your account, but buying numbers and new deposits are paused.
              {user.restrictReason ? ` Reason: ${user.restrictReason}.` : ''} Please contact support.
            </div>
          </div>
        )}
        <main className="flex-1 px-4 sm:px-8 py-6 lg:py-8 max-w-6xl w-full mx-auto">{children}</main>
      </div>

      <FloatingMenu onOpenFundWallet={onOpenFundWallet} activeOrdersCount={activeOrdersCount} />

      {/* Mobile tab bar */}
      <nav className="lg:hidden fixed bottom-0 inset-x-0 z-40 grid grid-cols-6 border-t border-slate-800 bg-slate-950/95 backdrop-blur-xl pb-[env(safe-area-inset-bottom)]">
        {['/dashboard', '/buy', '/numbers', feats.pageOn('/marketplace') ? '/marketplace' : '/orders', '/wallet', '/profile'].map(to => NAV_ITEMS.find(n => n.to === to)!).map(item => (
          <Link key={item.to} to={item.to} className={`relative flex flex-col items-center gap-1 pt-3 pb-3 text-[11px] font-semibold transition-colors ${isActive(item.to) ? 'text-emerald-700' : 'text-slate-500'}`}>
            {isActive(item.to) && <span className="absolute top-0 inset-x-[28%] h-0.5 rounded-b-full bg-emerald-500" />}
            <item.icon className="w-6 h-6" />
            {item.to === '/marketplace' ? 'Market' : item.to === '/dashboard' ? 'Home' : item.label.split(' ')[0]}
            {item.to === '/numbers' && activeOrdersCount > 0 && <span className="absolute top-1.5 right-[30%] w-2 h-2 rounded-full bg-amber-400" />}
          </Link>
        ))}
      </nav>
    </div>
  );
};
