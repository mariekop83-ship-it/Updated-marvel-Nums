import React, { useState, useEffect } from 'react';
import {
  PhoneCall,
  Copy,
  Check,
  Clock,
  AlertTriangle,
  RotateCcw,
  Sparkles,
  ShieldCheck,
  RefreshCw,
  Zap,
  ArrowRight,
  Lock
} from 'lucide-react';
import { PageHeader } from './ui/PageKit';
import { Order } from '../types';
import { api } from '../api/client';
import { resolveCountryFlag } from '../utils/countryData';

/** Used only for older orders saved before cancelAvailableAt existed; the server decides the real time. */
const CANCEL_LOCK_FALLBACK_MS = 5 * 60 * 1000;

interface ActiveNumbersViewProps {
  orders: Order[];
  onRefresh: () => void;
  onNavigateBuy: () => void;
  onBalanceUpdated?: (newBalance: number) => void;
}

export const ActiveNumbersView: React.FC<ActiveNumbersViewProps> = ({
  orders,
  onRefresh,
  onNavigateBuy,
  onBalanceUpdated
}) => {
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [orderToCancel, setOrderToCancel] = useState<Order | null>(null);
  const [actionMsg, setActionMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(null);
  const [now, setNow] = useState<number>(Date.now());

  // Ticking timer for real-time countdown updates
  useEffect(() => {
    const timer = setInterval(() => {
      setNow(Date.now());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // A number stays here while it waits AND after its code arrives, until its 20 minutes end or the customer taps "Done".
  const [dismissed, setDismissed] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem('dismissedNumbers') || '[]'); } catch { return []; } });
  const dismiss = (id: string) => {
    const next = [...dismissed, id].slice(-100);
    setDismissed(next);
    try { localStorage.setItem('dismissedNumbers', JSON.stringify(next)); } catch { /* private mode */ }
  };
  const activeOrders = orders
    .filter(o => o.status === 'WAITING_SMS' || (o.status === 'COMPLETED' && !!o.otpCode && o.expiresAt > now && !dismissed.includes(o.id)))
    .sort((a, b) => b.createdAt - a.createdAt);

  const copyToClipboard = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handlePromptCancel = (order: Order) => {
    if (order.otpCode) {
      setActionMsg({
        type: 'error',
        text: 'Cannot cancel order: Your verification SMS code has already been received!'
      });
      return;
    }
    const opensAt = order.cancelAvailableAt || order.createdAt + CANCEL_LOCK_FALLBACK_MS;
    if (Date.now() < opensAt) {
      setActionMsg({ type: 'error', text: 'Cancel & Refund unlocks a few minutes after purchase. Please wait for the timer.' });
      return;
    }
    setOrderToCancel(order);
  };

  const handleExecuteCancel = async () => {
    if (!orderToCancel) return;
    const target = orderToCancel;
    setOrderToCancel(null);

    try {
      setCancellingId(target.id);
      setActionMsg(null);
      const res = await api.cancelOrder(target.id);
      if (res.success) {
        setActionMsg({
          type: 'success',
          text: `Line cancelled! ₦${target.customerPrice.toLocaleString()} has been refunded to your wallet.`
        });
        if (onBalanceUpdated && res.newBalance !== undefined) {
          onBalanceUpdated(res.newBalance);
        }
        onRefresh();
      } else {
        setActionMsg({
          type: 'error',
          text: res.message || 'Failed to cancel line. Please try again.'
        });
      }
    } catch (err: any) {
      setActionMsg({
        type: 'error',
        text: err.message || 'Failed to cancel line. Please try again or wait for timeout.'
      });
    } finally {
      setCancellingId(null);
    }
  };

  return (
    <div className="space-y-5 sm:space-y-6 mx-auto w-full max-w-5xl">
      <PageHeader live title="Active numbers" subtitle="Live codes appear here. 20 minutes per number, with an automatic refund if no SMS arrives."
        actions={<>
          <button onClick={onRefresh} className="px-3.5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-slate-50 text-xs font-bold inline-flex items-center gap-1.5"><RefreshCw className="w-3.5 h-3.5" /> Sync</button>
          <button onClick={onNavigateBuy} className="px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-bold shadow-md shadow-emerald-500/20">+ Buy another</button>
        </>} />

      {/* Action Notification */}
      {actionMsg && (
        <div
          className={`p-4 rounded-2xl text-xs flex items-center justify-between animate-in fade-in ${
            actionMsg.type === 'success'
              ? 'bg-emerald-50/40 border border-emerald-500/30 text-emerald-700'
              : 'bg-rose-50/40 border border-rose-500/30 text-rose-700'
          }`}
        >
          <span>{actionMsg.text}</span>
          <button onClick={() => setActionMsg(null)} className="font-bold text-sm">×</button>
        </div>
      )}

      {/* Active Orders List */}
      {activeOrders.length === 0 ? (
        <div className="p-12 text-center rounded-3xl bg-slate-950/60 border border-slate-800/80 space-y-4">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-slate-900 border border-slate-800 flex items-center justify-center text-slate-500">
            <PhoneCall className="w-7 h-7" />
          </div>
          <div className="max-w-md mx-auto space-y-1">
            <h3 className="text-sm font-bold text-slate-50">No Active Phone Lines Right Now</h3>
            <p className="text-xs text-slate-400 leading-relaxed">
              When you purchase a virtual number, it appears here instantly with a 20-minute countdown and live OTP capture. If no code arrives, you are refunded automatically.
            </p>
          </div>
          <button
            onClick={onNavigateBuy}
            className="px-5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-bold transition-all shadow-md shadow-emerald-500/20 inline-flex items-center gap-2"
          >
            <span>Browse Services & Buy Number</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4">
          {activeOrders.map(order => {
            // Calculate remaining countdown
            const timeLeftMs = Math.max(0, order.expiresAt - now);
            const totalDurationMs = 20 * 60 * 1000;
            // Cancel & Refund stays locked for the first few minutes after purchase
            const cancelOpensAt = order.cancelAvailableAt || order.createdAt + CANCEL_LOCK_FALLBACK_MS;
            const lockLeftMs = Math.max(0, cancelOpensAt - now);
            const lockLeftText = `${Math.floor(lockLeftMs / 60000)}:${String(Math.floor((lockLeftMs % 60000) / 1000)).padStart(2, '0')}`;
            const lockTotalMs = Math.max(1, cancelOpensAt - order.createdAt);
            const progressPercent = Math.max(0, Math.min(100, (timeLeftMs / totalDurationMs) * 100));

            const minutes = Math.floor(timeLeftMs / 60000);
            const seconds = Math.floor((timeLeftMs % 60000) / 1000);
            const formattedTime = `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;

            const isExpired = timeLeftMs <= 0;
            const hasOtp = Boolean(order.otpCode);

            return (
              <div
                key={order.id}
                id={`active-order-${order.id}`}
                className={`p-6 rounded-3xl transition-all border relative overflow-hidden shadow-xl ${
                  hasOtp
                    ? 'bg-gradient-to-r from-slate-900 via-slate-900 to-emerald-950/40 border-emerald-500'
                    : 'bg-slate-900/90 border-slate-800 hover:border-slate-700'
                }`}
              >
                {/* Progress bar along top */}
                <div className="absolute top-0 left-0 right-0 h-1 bg-slate-800">
                  <div
                    className={`h-full transition-all duration-1000 ${
                      hasOtp ? 'bg-emerald-400' : isExpired ? 'bg-rose-500' : 'bg-emerald-500'
                    }`}
                    style={{ width: `${progressPercent}%` }}
                  />
                </div>

                <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
                  
                  {/* Left info: Service & Country */}
                  <div className="lg:col-span-4 space-y-2">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-extrabold uppercase tracking-wider px-2.5 py-0.5 rounded-full bg-slate-800 text-slate-50 border border-slate-700">
                        {order.serviceName}
                      </span>
                      <div className="flex items-center gap-1 text-xs text-slate-300 font-semibold">
                        <span className="text-base">{resolveCountryFlag(order.countryName, order.countryId)}</span>
                        <span>{order.countryName}</span>
                      </div>
                    </div>

                    {/* Phone Number Display with Copy */}
                    <div className="flex items-center gap-2.5">
                      <span className="text-2xl sm:text-3xl font-black font-mono text-slate-50 tracking-wider select-all">
                        {order.phoneNumber}
                      </span>
                      <button
                        id={`copy-number-${order.id}`}
                        onClick={() => copyToClipboard(order.phoneNumber, `num-${order.id}`)}
                        className="p-2.5 rounded-xl bg-slate-800 hover:bg-emerald-500 hover:text-white text-slate-300 transition-all shadow-md"
                        title="Copy phone number"
                      >
                        {copiedId === `num-${order.id}` ? (
                          <div className="flex items-center gap-1 text-emerald-700 font-bold text-xs">
                            <Check className="w-4 h-4" />
                          </div>
                        ) : (
                          <Copy className="w-4 h-4" />
                        )}
                      </button>
                    </div>

                    <div className="text-[11px] text-slate-400 flex items-center gap-2">
                      <span className="font-mono">Ref: #{order.providerOrderId}</span>
                      <span>•</span>
                      <span className="font-bold text-emerald-700">₦{order.customerPrice.toLocaleString()}</span>
                    </div>
                  </div>

                  {/* Middle: Live Status & OTP / Countdown */}
                  <div className="lg:col-span-5 space-y-3">
                    {hasOtp ? (
                      /* OTP RECEIVED HERO */
                      <div className="p-4 rounded-2xl bg-emerald-50/60 border border-emerald-500/50 shadow-lg shadow-emerald-500/10 space-y-2 animate-in zoom-in-95">
                        <div className="flex items-center justify-between text-xs text-emerald-700 font-bold uppercase tracking-wider">
                          <span className="flex items-center gap-1.5">
                            <Sparkles className="w-4 h-4" />
                            Verification Code Received!
                          </span>
                          <span className="text-[10px] text-emerald-700/80">
                            {order.receivedAt ? new Date(order.receivedAt).toLocaleTimeString() : 'Just now'}
                          </span>
                        </div>

                        <div className="flex items-center justify-between bg-slate-950/90 p-3.5 rounded-xl border border-emerald-500/40 gap-3">
                          <span className="text-3xl sm:text-4xl font-black font-mono text-emerald-700 tracking-widest select-all">
                            {order.otpCode}
                          </span>
                          <button
                            id={`copy-otp-${order.id}`}
                            onClick={() => copyToClipboard(order.otpCode!, `otp-${order.id}`)}
                            className="px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white font-black text-xs flex items-center gap-1.5 shadow-md shadow-emerald-500/20 transition-all hover:scale-105 active:scale-95 shrink-0"
                          >
                            {copiedId === `otp-${order.id}` ? (
                              <>
                                <Check className="w-4 h-4 text-slate-50" />
                                <span>Copied!</span>
                              </>
                            ) : (
                              <>
                                <Copy className="w-4 h-4 text-slate-50" />
                                <span>Copy OTP</span>
                              </>
                            )}
                          </button>
                        </div>
                      </div>
                    ) : isExpired ? (
                      /* EXPIRED NOTIFICATION */
                      <div className="p-4 rounded-2xl bg-slate-950/90 border border-slate-800 space-y-1">
                        <div className="text-xs font-bold text-amber-700 flex items-center gap-1.5">
                          <AlertTriangle className="w-4 h-4" />
                          <span>No code in 20 minutes</span>
                        </div>
                        <p className="text-[11px] text-slate-400 leading-relaxed">
                          This number has been released. ₦{order.customerPrice.toLocaleString()} is being returned to your wallet automatically.
                        </p>
                      </div>
                    ) : (
                      /* WAITING FOR SMS */
                      <div className="p-4 rounded-2xl bg-slate-950/80 border border-slate-800 space-y-2">
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-2">
                            <span className="w-2.5 h-2.5 rounded-full bg-amber-400 animate-ping" />
                            <span className="text-xs font-bold text-amber-700">Waiting for SMS code...</span>
                          </div>
                          <div className="flex items-center gap-1.5 text-xs font-mono font-bold text-slate-50 bg-slate-900 px-2.5 py-1 rounded-lg border border-slate-800">
                            <Clock className="w-3.5 h-3.5 text-emerald-700" />
                            <span>{formattedTime}</span>
                          </div>
                        </div>
                        <p className="text-[11px] text-slate-400">
                          Listening for incoming SMS. Code will appear here instantly.
                        </p>
                      </div>
                    )}
                  </div>

                  {/* Right: Actions */}
                  <div className="lg:col-span-3 flex flex-col items-end justify-center space-y-2">
                    {hasOtp ? (
                      <div className="text-right space-y-1 w-full bg-emerald-500/10 p-3 rounded-2xl border border-emerald-500/20">
                        <span className="text-xs font-bold text-emerald-700 flex items-center justify-end gap-1.5">
                          <Lock className="w-4 h-4 text-emerald-700" />
                          <span>Code Detected • Line Locked</span>
                        </span>
                        <p className="text-[10px] text-slate-400">
                          As per policy, once SMS code is detected, the number cannot be cancelled.
                        </p>
                        <p className="text-[10px] text-slate-400">This number stays here for <b className="font-mono text-slate-50">{formattedTime}</b> more.</p>
                        <button onClick={() => dismiss(order.id)} className="mt-1 px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[11px] font-bold">Done, remove</button>
                      </div>
                    ) : isExpired ? (
                      <div className="text-right space-y-1 w-full p-3 rounded-2xl bg-slate-950 border border-slate-800">
                        <span className="text-xs font-bold text-slate-400">Refunding…</span>
                        <p className="text-[10px] text-slate-500">No code arrived, money goes back to your wallet</p>
                      </div>
                    ) : (
                      lockLeftMs > 0 ? (
                      <div className="w-full space-y-1.5 text-right">
                        <button
                          id={`cancel-order-btn-${order.id}`}
                          disabled
                          className="w-full px-4 py-2.5 rounded-xl bg-slate-900 text-slate-500 border border-slate-800 text-xs font-bold flex items-center justify-center gap-2 cursor-not-allowed"
                        >
                          <Lock className="w-3.5 h-3.5" />
                          <span>Cancel available in <span className="font-mono text-slate-300">{lockLeftText}</span></span>
                        </button>
                        <div className="h-1 w-full rounded-full bg-slate-800 overflow-hidden">
                          <div className="h-full bg-amber-500 transition-all duration-1000" style={{ width: `${100 - Math.min(100, (lockLeftMs / lockTotalMs) * 100)}%` }} />
                        </div>
                        <p className="text-[10px] text-slate-500 text-center">
                          Not cancelling? If no code arrives in 20 minutes, you're refunded automatically.
                        </p>
                      </div>
                      ) : (
                      <div className="w-full space-y-1.5 text-right">
                        <button
                          id={`cancel-order-btn-${order.id}`}
                          onClick={() => handlePromptCancel(order)}
                          disabled={cancellingId === order.id}
                          className="w-full px-4 py-2.5 rounded-xl bg-slate-800 hover:bg-rose-50/50 hover:border-rose-500/50 text-slate-300 hover:text-rose-700 border border-slate-700 text-xs font-bold transition-all disabled:opacity-50 flex items-center justify-center gap-2"
                        >
                          {cancellingId === order.id ? (
                            <>
                              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                              <span>Cancelling line & refunding...</span>
                            </>
                          ) : (
                            <>
                              <RotateCcw className="w-3.5 h-3.5" />
                              <span>Cancel & Refund</span>
                            </>
                          )}
                        </button>
                        <p className="text-[10px] text-slate-500 text-center">
                          Full ₦{order.customerPrice.toLocaleString()} returned to your wallet immediately
                        </p>
                      </div>
                      )
                    )}
                  </div>

                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* CANCELLATION & REFUND CONFIRMATION MODAL */}
      {orderToCancel && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in">
          <div className="w-full max-w-md bg-slate-900 border border-slate-700 rounded-3xl p-6 sm:p-7 shadow-2xl space-y-5">
            <div className="flex items-center gap-3">
              <div className="w-12 h-12 rounded-2xl bg-rose-500/10 border border-rose-500/30 flex items-center justify-center text-rose-600 shrink-0">
                <RotateCcw className="w-6 h-6" />
              </div>
              <div>
                <h3 className="text-base sm:text-lg font-bold text-slate-50">Cancel & Refund Line</h3>
                <p className="text-xs text-slate-400">Immediate wallet refund guarantee</p>
              </div>
            </div>

            <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-2.5 text-xs">
              <div className="flex justify-between items-center text-slate-400">
                <span>Number:</span>
                <span className="font-mono font-bold text-slate-50 text-sm">{orderToCancel.phoneNumber}</span>
              </div>
              <div className="flex justify-between items-center text-slate-400">
                <span>Service / Country:</span>
                <span className="text-emerald-700 font-semibold">{orderToCancel.serviceName} ({orderToCancel.countryName})</span>
              </div>
              <div className="h-px bg-slate-800 my-1" />
              <div className="flex justify-between items-center">
                <span className="text-slate-300 font-medium">Refund Amount:</span>
                <span className="text-base font-extrabold text-emerald-700 font-mono">
                  +₦{orderToCancel.customerPrice.toLocaleString('en-NG')}
                </span>
              </div>
            </div>

            <p className="text-[11px] text-slate-400 leading-relaxed">
              Are you sure you want to cancel? The line will be released immediately and ₦{orderToCancel.customerPrice.toLocaleString()} will be credited back to your wallet.
            </p>

            <div className="flex items-center gap-3 pt-1">
              <button
                type="button"
                onClick={() => setOrderToCancel(null)}
                className="flex-1 py-3 px-4 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 font-bold text-xs transition-all"
              >
                Keep Line
              </button>
              <button
                id="confirm-modal-cancel-refund-btn"
                type="button"
                onClick={handleExecuteCancel}
                className="flex-1 py-3 px-4 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-extrabold text-xs transition-all shadow-lg shadow-rose-600/30 flex items-center justify-center gap-2"
              >
                <RotateCcw className="w-4 h-4" />
                <span>Confirm Refund</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
