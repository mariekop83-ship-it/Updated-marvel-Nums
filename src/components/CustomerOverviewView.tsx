import React, { useState } from 'react';
import {
  Wallet,
  PhoneCall,
  Sparkles,
  ArrowRight,
  ShieldCheck,
  CheckCircle2,
  Clock,
  RotateCcw,
  Zap,
  Check,
  Copy,
  ExternalLink,
  Plus,
  Eye,
  EyeOff,
  TrendingUp
} from 'lucide-react';
import { AnimatedNumber } from './ui/AnimatedNumber';
import { AnnouncementsStrip } from './WelcomePopup';
import { User, Order, Transaction } from '../types';

interface CustomerOverviewViewProps {
  user: User;
  walletBalance: number;
  orders: Order[];
  transactions: Transaction[];
  totalDeposited?: number;
  totalSpent?: number;
  onOpenFundWallet: () => void;
  onNavigate: (tab: string) => void;
}

export const CustomerOverviewView: React.FC<CustomerOverviewViewProps> = ({
  user,
  walletBalance,
  orders,
  transactions,
  totalDeposited = 0,
  totalSpent = 0,
  onOpenFundWallet,
  onNavigate
}) => {
  const [hideBal, setHideBal] = useState(() => { try { return localStorage.getItem('mn_hide_bal') === '1'; } catch { return false; } });
  const toggleBal = () => setHideBal(h => { try { localStorage.setItem('mn_hide_bal', h ? '0' : '1'); } catch { /* ignore */ } return !h; });
  const activeOrders = orders.filter(o => o.status === 'WAITING_SMS');
  const completedOrders = orders.filter(o => o.status === 'COMPLETED');
  const usedPct = totalDeposited > 0 ? Math.min(100, Math.round((totalSpent / totalDeposited) * 100)) : 0;
  const successPct = orders.length > 0 ? Math.round((orders.filter(o => o.status === 'COMPLETED').length / orders.length) * 100) : 0;
  const refundedOrders = orders.filter(o => o.refunded || o.status === 'CANCELLED' || o.status === 'EXPIRED');

  const popularServices = [
    { name: 'WhatsApp', icon: '🟢' },
    { name: 'Telegram', icon: '✈️' },
    { name: 'Google / Gmail', icon: '🔍' },
    { name: 'OpenAI / ChatGPT', icon: '🤖' },
    { name: 'Instagram', icon: '📸' },
    { name: 'TikTok', icon: '🎵' }
  ];

  return (
    <div className="space-y-6 sm:space-y-8 max-w-5xl mx-auto pb-10">
      <AnnouncementsStrip />
      {/* 1. WALLET CARD */}
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-emerald-700 via-emerald-600 to-emerald-500 text-white shadow-lg shadow-emerald-700/25 ring-1 ring-inset ring-white/10 p-5 sm:p-7">
        <div className="pointer-events-none absolute inset-0" style={{ backgroundImage: 'linear-gradient(to right, rgba(255,255,255,0.06) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.06) 1px, transparent 1px)', backgroundSize: '32px 32px', maskImage: 'linear-gradient(to bottom left, #000 0%, transparent 70%)', WebkitMaskImage: 'linear-gradient(to bottom left, #000 0%, transparent 70%)' }} />
        <div className="pointer-events-none absolute -top-24 -right-24 w-72 h-72 rounded-full bg-[radial-gradient(circle,rgba(255,255,255,0.18),transparent_65%)]" />

        <div className="relative flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[11px] font-semibold uppercase tracking-widest text-white/70">Welcome back</div>
            <div className="mt-0.5 text-lg sm:text-xl font-bold truncate">{user.name}</div>
          </div>
          <span className="shrink-0 px-2.5 py-1 rounded-md bg-white/10 border border-white/20 text-[10px] font-mono font-semibold tracking-wider text-white/90">ID {user.id.substring(0, 8)}</span>
        </div>

        <div className="relative mt-6">
          <div className="flex items-center gap-2 text-[11px] font-semibold text-white/70 uppercase tracking-widest">
            <Wallet className="w-4 h-4" /> Wallet balance
            <button onClick={toggleBal} aria-label={hideBal ? 'Show balance' : 'Hide balance'} className="p-1 rounded-md hover:bg-white/15 transition-colors">
              {hideBal ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
          <div className="mt-1.5 text-4xl sm:text-5xl font-bold font-mono tabular-nums tracking-tight">
            {hideBal ? '₦••••••' : <>₦<AnimatedNumber value={walletBalance} /></>}
          </div>
          <div className="mt-2 inline-flex items-center gap-1.5 px-2 py-1 rounded-md bg-white/10 border border-white/15 text-[11px] font-medium text-white/90"><ShieldCheck className="w-3.5 h-3.5" /> Auto-refund active</div>
        </div>

        <div className="relative mt-6 pt-5 border-t border-white/15">
          <div className="flex items-center justify-between text-[11px] font-semibold text-white/80">
            <span className="flex items-center gap-1.5"><TrendingUp className="w-3.5 h-3.5" /> {usedPct}% of funds used</span>
            <span>{successPct}% success rate</span>
          </div>
          <div className="mt-2 h-1.5 rounded-full bg-white/20 overflow-hidden">
            <div className="h-full rounded-full bg-white transition-all duration-700" style={{ width: `${usedPct}%` }} />
          </div>
          <div className="mt-4 grid grid-cols-2 gap-3">
            <div className="rounded-xl bg-white/10 border border-white/15 px-3.5 py-2.5">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-white/60">Total funded</div>
              <div className="mt-0.5 text-sm font-bold font-mono tabular-nums">{hideBal ? '₦•••' : `₦${Math.round(totalDeposited).toLocaleString('en-NG')}`}</div>
            </div>
            <div className="rounded-xl bg-white/10 border border-white/15 px-3.5 py-2.5">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-white/60">Total spent</div>
              <div className="mt-0.5 text-sm font-bold font-mono tabular-nums">{hideBal ? '₦•••' : `₦${Math.round(totalSpent).toLocaleString('en-NG')}`}</div>
            </div>
          </div>
        </div>

        <div className="relative mt-5 grid grid-cols-2 gap-3">
          <button id="overview-fund-btn" onClick={onOpenFundWallet} className="py-3 rounded-xl bg-white hover:bg-emerald-50 text-emerald-700 text-sm font-bold flex items-center justify-center gap-1.5 shadow-sm active:scale-[0.98] transition-all">
            <Plus className="w-4 h-4" /> Fund wallet
          </button>
          <button id="overview-buy-btn" onClick={() => onNavigate('buy')} className="py-3 rounded-xl bg-white/10 hover:bg-white/20 border border-white/25 text-white text-sm font-bold flex items-center justify-center gap-1.5 active:scale-[0.98] transition-all">
            <PhoneCall className="w-4 h-4" /> Buy number
          </button>
        </div>
      </div>

      {/* 2. ACCOUNT METRICS TILES */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        {/* Active Lines */}
        <div className="p-5 rounded-2xl bg-slate-900 border border-slate-800 shadow-sm hover:border-slate-700 hover:shadow-md transition-all flex flex-col justify-between space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs text-slate-400 font-semibold uppercase tracking-wider">Active Lines</span>
            <div className="w-9 h-9 rounded-xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-amber-700">
              <Clock className="w-4 h-4" />
            </div>
          </div>
          <div>
            <div className="text-2xl sm:text-3xl font-bold text-slate-50 font-mono tabular-nums tracking-tight flex items-center gap-2">
              <span>{activeOrders.length}</span>
              {activeOrders.length > 0 && (
                <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 animate-ping" />
              )}
            </div>
            <span className="text-[10px] text-slate-400">Waiting for incoming SMS</span>
          </div>
          <button
            onClick={() => onNavigate('my-numbers')}
            className="w-full py-2 rounded-xl bg-slate-950 border border-slate-800 hover:border-emerald-500/40 hover:text-emerald-700 text-slate-200 text-xs font-bold transition-colors"
          >
            View Live Lines →
          </button>
        </div>

        {/* Delivered OTPs */}
        <div className="p-5 rounded-2xl bg-slate-900 border border-slate-800 shadow-sm hover:border-slate-700 hover:shadow-md transition-all flex flex-col justify-between space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs text-slate-400 font-semibold uppercase tracking-wider">Delivered Codes</span>
            <div className="w-9 h-9 rounded-xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-700">
              <CheckCircle2 className="w-4 h-4" />
            </div>
          </div>
          <div>
            <div className="text-2xl sm:text-3xl font-bold text-slate-50 font-mono tabular-nums tracking-tight">
              {completedOrders.length}
            </div>
            <span className="text-[10px] text-slate-400">Successfully verified</span>
          </div>
          <button
            onClick={() => onNavigate('orders')}
            className="w-full py-2 rounded-xl bg-slate-950 border border-slate-800 hover:border-emerald-500/40 hover:text-emerald-700 text-slate-200 text-xs font-bold transition-colors"
          >
            Order History →
          </button>
        </div>

        {/* Total Orders / Activity */}
        <div className="p-5 rounded-2xl bg-slate-900 border border-slate-800 shadow-sm hover:border-slate-700 hover:shadow-md transition-all flex flex-col justify-between space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs text-slate-400 font-semibold uppercase tracking-wider">Total Lines</span>
            <div className="w-9 h-9 rounded-xl bg-purple-500/10 border border-purple-500/20 flex items-center justify-center text-purple-600">
              <PhoneCall className="w-4 h-4" />
            </div>
          </div>
          <div>
            <div className="text-2xl sm:text-3xl font-bold text-slate-50 font-mono tabular-nums tracking-tight">
              {orders.length}
            </div>
            <span className="text-[10px] text-slate-400">{refundedOrders.length} refunded</span>
          </div>
          <button
            onClick={() => onNavigate('wallet')}
            className="w-full py-2 rounded-xl bg-slate-950 border border-slate-800 hover:border-emerald-500/40 hover:text-emerald-700 text-slate-200 text-xs font-bold transition-colors"
          >
            Wallet Ledger →
          </button>
        </div>
      </div>

      {/* 3. ACTIVE WAITING LINES BANNER (IF ANY) */}
      {activeOrders.length > 0 && (
        <div className="p-5 rounded-2xl bg-amber-500/10 border border-amber-500/30 space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-amber-400 animate-pulse" />
              <h3 className="text-xs font-bold text-amber-700 uppercase tracking-wider">
                {activeOrders.length} Active Phone Line(s) Waiting for Verification SMS
              </h3>
            </div>
            <button
              onClick={() => onNavigate('my-numbers')}
              className="text-xs text-amber-700 font-bold hover:underline"
            >
              Open Live Monitor →
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {activeOrders.slice(0, 2).map(order => (
              <div
                key={order.id}
                className="p-3.5 rounded-xl bg-slate-900 border border-slate-800 flex items-center justify-between"
              >
                <div>
                  <div className="text-xs text-emerald-700 font-bold">{order.serviceName}</div>
                  <div className="text-sm font-mono font-bold text-slate-50">{order.phoneNumber}</div>
                </div>
                <button
                  onClick={() => onNavigate('my-numbers')}
                  className="px-3 py-1.5 rounded-lg bg-amber-500/20 hover:bg-amber-500/30 text-amber-700 border border-amber-500/30 text-xs font-bold transition-all"
                >
                  View Code
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* 4. QUICK PURCHASE SHORTCUTS */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-extrabold text-slate-50 tracking-tight">
              Instant Number Activation
            </h2>
            <p className="text-xs text-slate-400">Select a service to provision a dedicated mobile line right away</p>
          </div>
          <button
            onClick={() => onNavigate('buy')}
            className="text-xs text-emerald-700 hover:text-emerald-700 font-bold flex items-center gap-1"
          >
            <span>Browse All 500+ Services</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
          {popularServices.map((srv, idx) => (
            <button
              key={idx}
              onClick={() => onNavigate('buy')}
              className="p-4 rounded-2xl bg-slate-900 border border-slate-800 hover:border-emerald-500/50 hover:bg-slate-850 text-left transition-all group shadow-sm flex flex-col justify-between space-y-3"
            >
              <span className="text-2xl">{srv.icon}</span>
              <div>
                <div className="text-xs font-bold text-slate-50 group-hover:text-emerald-700 transition-colors">
                  {srv.name}
                </div>
              </div>
            </button>
          ))}
        </div>
      </div>

      {/* 5. RECENT WALLET & ORDER LEDGER */}
      <div className="space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h2 className="text-base font-extrabold text-slate-50 tracking-tight">
              Recent Transactions & Activity
            </h2>
            <p className="text-xs text-slate-400">Live ledger of purchases, deposits, and automated refunds</p>
          </div>
          <button
            onClick={() => onNavigate('wallet')}
            className="text-xs text-emerald-700 hover:text-emerald-700 font-bold flex items-center gap-1"
          >
            <span>Full Ledger</span>
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {transactions.length === 0 ? (
          <div className="p-8 rounded-2xl bg-slate-900/60 border border-slate-800 text-center space-y-3">
            <div className="w-12 h-12 mx-auto rounded-xl bg-slate-800 flex items-center justify-center text-slate-500">
              <Wallet className="w-6 h-6" />
            </div>
            <div className="space-y-1">
              <h3 className="text-sm font-bold text-slate-50">No transactions recorded yet</h3>
              <p className="text-xs text-slate-400 max-w-sm mx-auto">
                Fund your wallet to begin activating virtual numbers with instant real-time SMS delivery.
              </p>
            </div>
            <button
              onClick={onOpenFundWallet}
              className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white font-bold text-xs transition-all shadow-md shadow-emerald-500/20"
            >
              + Fund Your Wallet
            </button>
          </div>
        ) : (
          <div className="rounded-2xl bg-slate-900 border border-slate-800 overflow-hidden">
            <div className="divide-y divide-slate-800/80">
              {transactions.slice(0, 5).map(tx => (
                <div
                  key={tx.id}
                  className="p-4 flex items-center justify-between gap-4 hover:bg-slate-800/40 transition-colors"
                >
                  <div className="flex items-center gap-3">
                    <div
                      className={`w-9 h-9 rounded-xl flex items-center justify-center text-xs font-bold ${
                        tx.type === 'DEPOSIT'
                          ? 'bg-emerald-500/10 text-emerald-700 border border-emerald-500/20'
                          : tx.type === 'REFUND'
                          ? 'bg-blue-500/10 text-blue-600 border border-blue-500/20'
                          : 'bg-slate-800 text-slate-300 border border-slate-700'
                      }`}
                    >
                      {tx.type === 'DEPOSIT' ? '↓' : tx.type === 'REFUND' ? '↺' : '↑'}
                    </div>
                    <div>
                      <p className="text-xs font-bold text-slate-50">{tx.description}</p>
                      <p className="text-[10px] text-slate-400">
                        {new Date(tx.createdAt).toLocaleDateString()} at{' '}
                        {new Date(tx.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </p>
                    </div>
                  </div>

                  <div className="text-right">
                    <div
                      className={`text-xs font-bold font-mono ${
                        tx.type === 'DEPOSIT' || tx.type === 'REFUND'
                          ? 'text-emerald-700'
                          : 'text-slate-300'
                      }`}
                    >
                      {tx.type === 'DEPOSIT' || tx.type === 'REFUND' ? '+' : '-'}₦{tx.amount.toLocaleString()}
                    </div>
                    <div className="text-[10px] text-slate-500 font-mono">
                      Bal: ₦{tx.balanceAfter.toLocaleString()}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>

    </div>
  );
};
