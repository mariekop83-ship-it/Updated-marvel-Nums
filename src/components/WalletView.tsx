import React, { useState, useEffect } from 'react';
import {
  Wallet,
  ArrowDownLeft,
  ArrowUpRight,
  RotateCcw,
  Clock,
  CheckCircle2,
  XCircle,
  AlertCircle,
  RefreshCw,
  PlusCircle,
  Receipt
} from 'lucide-react';
import { Transaction, FundingRequest } from '../types';
import { api } from '../api/client';

interface WalletViewProps {
  balance: number;
  onOpenFundWallet: () => void;
}

export const WalletView: React.FC<WalletViewProps> = ({
  balance,
  onOpenFundWallet
}) => {
  const [activeSubTab, setActiveSubTab] = useState<'transactions' | 'deposits'>('transactions');
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [fundRequests, setFundRequests] = useState<FundingRequest[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    loadData();
  }, [activeSubTab]);

  const loadData = async () => {
    try {
      setLoading(true);
      if (activeSubTab === 'transactions') {
        const res = await api.getTransactions();
        setTransactions(res.transactions);
      } else {
        const res = await api.getMyFundRequests();
        setFundRequests(res.requests);
      }
    } catch (err) {
      console.error('Failed to load wallet data:', err);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      {/* Wallet Balance Hero Card */}
      <div className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-emerald-700 via-emerald-600 to-emerald-500 text-white shadow-lg shadow-emerald-700/25 ring-1 ring-inset ring-white/10 p-5 sm:p-7">
        <div className="pointer-events-none absolute inset-0" style={{ backgroundImage: 'linear-gradient(to right, rgba(255,255,255,0.06) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.06) 1px, transparent 1px)', backgroundSize: '32px 32px', maskImage: 'linear-gradient(to bottom left, #000 0%, transparent 70%)', WebkitMaskImage: 'linear-gradient(to bottom left, #000 0%, transparent 70%)' }} />
        <div className="pointer-events-none absolute -top-24 -right-24 w-72 h-72 rounded-full bg-[radial-gradient(circle,rgba(255,255,255,0.18),transparent_65%)]" />
        <div className="relative flex flex-col sm:flex-row sm:items-center justify-between gap-6">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-widest text-white/70">
              <Wallet className="w-4 h-4" />
              <span>Available Wallet Balance</span>
            </div>
            <div className="text-4xl sm:text-5xl font-bold font-mono tabular-nums tracking-tight">
              ₦{balance.toLocaleString('en-NG')}
            </div>
            <p className="text-xs text-white/75">
              Use your balance for numbers, boosting, marketplace and more
            </p>
          </div>

          <div>
            <button
              id="wallet-view-fund-btn"
              onClick={onOpenFundWallet}
              className="w-full sm:w-auto px-6 py-3 rounded-xl bg-white hover:bg-emerald-50 text-emerald-700 font-bold text-sm shadow-sm flex items-center justify-center gap-2 active:scale-[0.98] transition-all"
            >
              <PlusCircle className="w-4 h-4" />
              <span>Deposit / Fund Wallet</span>
            </button>
          </div>
        </div>
      </div>

      {/* Tabs Switcher */}
      <div className="flex items-center justify-between border-b border-slate-800 pb-2">
        <div className="flex items-center gap-2">
          <button
            onClick={() => setActiveSubTab('transactions')}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition-all ${
              activeSubTab === 'transactions'
                ? 'bg-slate-800 text-slate-50'
                : 'text-slate-400 hover:text-slate-50'
            }`}
          >
            Transaction Ledger
          </button>
          <button
            onClick={() => setActiveSubTab('deposits')}
            className={`px-4 py-2 rounded-xl text-xs font-bold transition-all ${
              activeSubTab === 'deposits'
                ? 'bg-slate-800 text-slate-50'
                : 'text-slate-400 hover:text-slate-50'
            }`}
          >
            Deposit Requests History
          </button>
        </div>

        <button
          onClick={loadData}
          className="p-2 rounded-xl text-slate-400 hover:text-slate-50 hover:bg-slate-800 transition-colors"
          title="Refresh"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
        </button>
      </div>

      {/* Content Table / Cards */}
      {loading ? (
        <div className="py-12 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
          <RefreshCw className="w-4 h-4 animate-spin text-emerald-700" />
          <span>Loading your records...</span>
        </div>
      ) : activeSubTab === 'transactions' ? (
        transactions.length === 0 ? (
          <div className="py-12 text-center rounded-3xl bg-slate-950/60 border border-slate-800 text-xs text-slate-500">
            No transactions found yet. Fund your wallet or purchase a number.
          </div>
        ) : (
          <div className="space-y-2">
            {transactions.map(tx => {
              const isCredit = tx.type === 'DEPOSIT' || tx.type === 'REFUND' || (tx.type === 'ADMIN_ADJUSTMENT' && tx.amount > 0);
              return (
                <div
                  key={tx.id}
                  className="p-4 rounded-2xl bg-slate-900 border border-slate-800/80 flex items-center justify-between gap-4"
                >
                  <div className="flex items-center gap-3">
                    <div
                      className={`w-9 h-9 rounded-xl flex items-center justify-center ${
                        tx.type === 'DEPOSIT'
                          ? 'bg-emerald-500/20 text-emerald-700'
                          : tx.type === 'REFUND'
                          ? 'bg-teal-500/20 text-teal-700'
                          : tx.type === 'PURCHASE'
                          ? 'bg-rose-500/20 text-rose-600'
                          : 'bg-amber-500/20 text-amber-700'
                      }`}
                    >
                      {tx.type === 'DEPOSIT' && <ArrowDownLeft className="w-5 h-5" />}
                      {tx.type === 'REFUND' && <RotateCcw className="w-4 h-4" />}
                      {tx.type === 'PURCHASE' && <ArrowUpRight className="w-5 h-5" />}
                      {tx.type === 'ADMIN_ADJUSTMENT' && <Wallet className="w-4 h-4" />}
                    </div>

                    <div>
                      <div className="text-xs font-bold text-slate-50">{tx.description}</div>
                      <div className="text-[10px] text-slate-400">
                        {new Date(tx.createdAt).toLocaleString()} • ID: {tx.id}
                      </div>
                    </div>
                  </div>

                  <div className="text-right">
                    <div
                      className={`text-sm font-black font-mono ${
                        isCredit ? 'text-emerald-700' : 'text-slate-300'
                      }`}
                    >
                      {isCredit ? '+' : '-'}₦{Math.abs(tx.amount).toLocaleString('en-NG')}
                    </div>
                    <div className="text-[10px] text-slate-500 font-mono">
                      Bal: ₦{tx.balanceAfter.toLocaleString('en-NG')}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )
      ) : (
        /* DEPOSIT REQUESTS */
        fundRequests.length === 0 ? (
          <div className="py-12 text-center rounded-3xl bg-slate-950/60 border border-slate-800 text-xs text-slate-500">
            No deposit requests submitted yet.
          </div>
        ) : (
          <div className="space-y-3">
            {fundRequests.map(fr => (
              <div
                key={fr.id}
                className="p-4 rounded-2xl bg-slate-900 border border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs font-bold text-slate-50">{fr.id}</span>
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                        fr.status === 'APPROVED'
                          ? 'bg-emerald-500/20 text-emerald-700 border border-emerald-500/30'
                          : fr.status === 'REJECTED'
                          ? 'bg-rose-500/20 text-rose-600 border border-rose-500/30'
                          : 'bg-amber-500/20 text-amber-700 border border-amber-500/30 animate-pulse'
                      }`}
                    >
                      {fr.status}
                    </span>
                  </div>
                  <div className="text-xs text-slate-300">
                    Channel: {fr.paymentMethodName}
                  </div>
                  <div className="text-[10px] text-slate-400">
                    Submitted: {new Date(fr.createdAt).toLocaleString()}
                  </div>
                  {fr.rejectReason && (
                    <div className="text-[11px] text-rose-700 font-medium">
                      Reason: {fr.rejectReason}
                    </div>
                  )}
                </div>

                <div className="text-left sm:text-right">
                  <div className="text-base font-extrabold font-mono text-slate-50">
                    ₦{fr.amount.toLocaleString('en-NG')}
                  </div>
                  {fr.status === 'APPROVED' ? (
                    <div className="text-[10px] text-emerald-700 font-semibold flex items-center sm:justify-end gap-1">
                      <CheckCircle2 className="w-3 h-3" />
                      <span>Credited to Wallet</span>
                    </div>
                  ) : fr.status === 'PENDING' ? (
                    <div className="text-[10px] text-amber-700 font-medium flex items-center sm:justify-end gap-1">
                      <Clock className="w-3 h-3" />
                      <span>Under Verification</span>
                    </div>
                  ) : (
                    <div className="text-[10px] text-rose-600 font-medium flex items-center sm:justify-end gap-1">
                      <XCircle className="w-3 h-3" />
                      <span>Declined</span>
                    </div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )
      )}
    </div>
  );
};
