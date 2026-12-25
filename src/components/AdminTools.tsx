import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Download, Search, RefreshCw, Copy, Check, Bot, KeyRound, Trash2, TrendingUp, Undo2, Wallet, Users, ShoppingBag } from 'lucide-react';
import { confirmDialog, promptDialog } from './ui/Dialogs';
import { DatePicker } from './ui/DatePicker';
import { api } from '../api/client';
import { AdminReport, OrderLookup, ReportRow } from '../types';

type Feedback = (f: { type: 'success' | 'error'; message: string }) => void;

const card = 'p-5 rounded-2xl bg-slate-900 border border-slate-800';
const input = 'rounded-xl bg-slate-950 border border-slate-700 focus:border-emerald-500 outline-none px-3 py-2.5 text-sm text-slate-50';
const primary = 'px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-bold disabled:opacity-50 inline-flex items-center gap-1.5';
const ghost = 'px-3 py-2 rounded-xl bg-slate-900 border border-slate-700 text-slate-300 hover:bg-slate-800 text-xs font-bold disabled:opacity-50 inline-flex items-center gap-1.5';

const money = (n: number) => `₦${(Math.round(n * 100) / 100).toLocaleString('en-NG', { maximumFractionDigits: 2 })}`;

// Dates are calendar days in Nigerian time (UTC+1)
const lagosDate = (offsetDays = 0) => new Date(Date.now() + 3600_000 + offsetDays * 86_400_000).toISOString().slice(0, 10);
const monthStart = (d: string) => d.slice(0, 8) + '01';
const lastMonth = () => {
  const t = lagosDate();
  const first = new Date(t.slice(0, 8) + '01T00:00:00Z');
  const lastEnd = new Date(first.getTime() - 86_400_000);
  const lastStart = new Date(Date.UTC(lastEnd.getUTCFullYear(), lastEnd.getUTCMonth(), 1));
  return [lastStart.toISOString().slice(0, 10), lastEnd.toISOString().slice(0, 10)] as const;
};

const PRESETS: { label: string; range: () => [string, string] }[] = [
  { label: 'Today', range: () => [lagosDate(), lagosDate()] },
  { label: 'Yesterday', range: () => [lagosDate(-1), lagosDate(-1)] },
  { label: 'Last 7 days', range: () => [lagosDate(-6), lagosDate()] },
  { label: 'Last 30 days', range: () => [lagosDate(-29), lagosDate()] },
  { label: 'This month', range: () => [monthStart(lagosDate()), lagosDate()] },
  { label: 'Last month', range: () => [...lastMonth()] as [string, string] }
];

const Stat: React.FC<{ label: string; value: string; hint?: string; tone?: 'good' | 'bad' | 'warn' | 'plain'; icon?: React.ReactNode }> = ({ label, value, hint, tone = 'plain', icon }) => (
  <div className={card + ' !p-4'}>
    <div className="flex items-center justify-between text-[10px] uppercase tracking-wider font-bold text-slate-500">
      <span>{label}</span>{icon}
    </div>
    <div className={`mt-1.5 text-xl font-extrabold font-mono ${tone === 'good' ? 'text-emerald-700' : tone === 'bad' ? 'text-rose-700' : tone === 'warn' ? 'text-amber-700' : 'text-slate-50'}`}>{value}</div>
    {hint && <div className="mt-1 text-[11px] text-slate-500 leading-snug">{hint}</div>}
  </div>
);

const Line: React.FC<{ label: string; value: string; strong?: boolean; tone?: 'good' | 'bad' }> = ({ label, value, strong, tone }) => (
  <div className={`flex items-center justify-between gap-3 py-1.5 text-xs ${strong ? 'font-bold text-slate-50 border-t border-slate-800 mt-1 pt-2.5' : 'text-slate-400'}`}>
    <span>{label}</span>
    <span className={`font-mono ${tone === 'good' ? 'text-emerald-700' : tone === 'bad' ? 'text-rose-700' : 'text-slate-50'}`}>{value}</span>
  </div>
);

const Breakdown: React.FC<{ title: string; rows: ReportRow[] }> = ({ title, rows }) => (
  <div className={card}>
    <h3 className="text-sm font-extrabold text-slate-50 mb-3">{title}</h3>
    {rows.length === 0 ? <p className="text-xs text-slate-500">No orders in this period.</p> : (
      <div className="overflow-x-auto">
        <table className="w-full text-xs">
          <thead><tr className="text-left text-[10px] uppercase tracking-wider text-slate-500">
            <th className="pb-2 font-bold">Name</th><th className="pb-2 font-bold text-right">Orders</th><th className="pb-2 font-bold text-right">Sales</th><th className="pb-2 font-bold text-right">Profit</th>
          </tr></thead>
          <tbody className="divide-y divide-slate-800">
            {rows.map(r => (
              <tr key={r.key} className="text-slate-300">
                <td className="py-2 pr-2 max-w-[180px] truncate">{r.label}</td>
                <td className="py-2 text-right font-mono">{r.orders}</td>
                <td className="py-2 text-right font-mono">{money(r.sales)}</td>
                <td className={`py-2 text-right font-mono ${r.profit < 0 ? 'text-rose-700' : 'text-emerald-700'}`}>{money(r.profit)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    )}
  </div>
);

/** Pick any dates and see sales, profit, refunds, losses and deposits for exactly that period. */
export const AdminReports: React.FC<{ onFeedback: Feedback }> = ({ onFeedback }) => {
  const [from, setFrom] = useState(lagosDate());
  const [to, setTo] = useState(lagosDate());
  const [report, setReport] = useState<AdminReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [exporting, setExporting] = useState(false);

  const load = useCallback(async (f: string, t: string) => {
    if (!f || !t) return;
    if (t < f) { onFeedback({ type: 'error', message: 'The end date cannot be before the start date.' }); return; }
    setBusy(true);
    try { setReport(await api.admin.getReport(f, t)); }
    catch (e: any) { onFeedback({ type: 'error', message: e.message || 'Could not load the report.' }); }
    finally { setBusy(false); }
  }, [onFeedback]);

  useEffect(() => { load(from, to); /* first load only */ // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const apply = (f: string, t: string) => { setFrom(f); setTo(t); load(f, t); };
  const maxSales = useMemo(() => Math.max(1, ...(report?.daily.map(d => Math.max(d.sales, d.deposits)) || [1])), [report]);
  const single = report && report.period.from === report.period.to;
  const pretty = (d: string) => new Date(d + 'T12:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });

  const exportCsv = async () => {
    setExporting(true);
    try { await api.admin.downloadReportCsv(from, to); }
    catch (e: any) { onFeedback({ type: 'error', message: e.message || 'Export failed.' }); }
    finally { setExporting(false); }
  };

  const t = report?.totals;
  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-lg font-extrabold text-slate-50">Sales & Profit Reports</h2>
        <p className="text-xs text-slate-400">Choose a date or a range to see exactly what happened in that time (Nigerian time).</p>
      </div>

      <div className={card + ' space-y-3'}>
        <div className="flex flex-wrap items-end gap-3">
          <div className="w-full sm:w-44 space-y-1"><span className="block text-[10px] uppercase tracking-wider font-bold text-slate-500">From</span><DatePicker value={from} max={to || undefined} onChange={setFrom} placeholder="Start date" /></div>
          <div className="w-full sm:w-44 space-y-1"><span className="block text-[10px] uppercase tracking-wider font-bold text-slate-500">To</span><DatePicker value={to} min={from || undefined} onChange={setTo} placeholder="End date" /></div>
          <button onClick={() => load(from, to)} disabled={busy} className={primary}>
            <RefreshCw className={`w-3.5 h-3.5 ${busy ? 'animate-spin' : ''}`} /> Show report
          </button>
          <button onClick={exportCsv} disabled={exporting || !report} className={ghost}>
            <Download className="w-3.5 h-3.5" /> Download orders (CSV)
          </button>
        </div>
        <div className="flex flex-wrap gap-2">
          {PRESETS.map(p => (
            <button key={p.label} onClick={() => { const [f, e] = p.range(); apply(f, e); }} className={ghost}>{p.label}</button>
          ))}
        </div>
      </div>

      {report && t && (
        <>
          <div className="text-xs text-slate-400">
            Showing <b className="text-slate-50">{single ? pretty(report.period.from) : `${pretty(report.period.from)} to ${pretty(report.period.to)}`}</b>
            {!single && <> ({report.period.days} days)</>}
          </div>

          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            <Stat label="Total sales" value={money(t.grossSales)} hint={`${t.orders} orders placed`} icon={<ShoppingBag className="w-3.5 h-3.5" />} />
            <Stat label="Net profit" value={money(t.netProfit)} tone={t.netProfit < 0 ? 'bad' : 'good'} hint="After free credits given" icon={<TrendingUp className="w-3.5 h-3.5" />} />
            <Stat label="Refunds" value={money(t.refunds)} tone={t.refunds > 0 ? 'warn' : 'plain'} hint={`${t.refundCount} refund${t.refundCount === 1 ? '' : 's'} paid out`} icon={<Undo2 className="w-3.5 h-3.5" />} />
            <Stat label="Losses" value={money(t.losses)} tone={t.losses > 0 ? 'bad' : 'plain'} hint="Below-cost sales + free credits" />
            <Stat label="Net sales" value={money(t.netSales)} hint="Sales minus refunds" />
            <Stat label="Deposits" value={money(report.deposits.total)} hint={`${report.deposits.manual.count} manual, ${report.deposits.online.count} online`} icon={<Wallet className="w-3.5 h-3.5" />} />
            <Stat label="Success rate" value={`${t.successRate}%`} hint="Completed out of finished orders" />
            <Stat label="Customers" value={`${report.customers.buyers} bought`} hint={`${report.customers.newSignups} new sign-ups`} icon={<Users className="w-3.5 h-3.5" />} />
          </div>

          <div className="grid lg:grid-cols-3 gap-4">
            <div className={card}>
              <h3 className="text-sm font-extrabold text-slate-50 mb-2">Profit breakdown</h3>
              <Line label={`Completed orders (${report.orders.completed.count}) revenue`} value={money(report.orders.completed.revenue)} />
              <Line label="Provider cost" value={`- ${money(report.orders.completed.providerCost)}`} />
              <Line label="Profit on completed orders" value={money(report.orders.completed.profit)} tone={report.orders.completed.profit < 0 ? 'bad' : 'good'} />
              <Line label={`Expired, not refunded (${report.orders.expiredKept.count})`} value={`+ ${money(report.orders.expiredKept.income)}`} />
              <Line label={`Working pictures & tools (${report.orders.shop.count} sold)`} value={`+ ${money(report.orders.shop.profit)}`} />
              <Line label={`Boosting (${report.orders.boost.count} orders)`} value={`+ ${money(report.orders.boost.profit)}`} />
              <Line label="Free credits given" value={`- ${money(report.losses.freeCredits)}`} />
              <Line label="Money removed from wallets" value={`+ ${money(report.losses.debitsRecovered)}`} />
              <Line label="Net profit" value={money(t.netProfit)} strong tone={t.netProfit < 0 ? 'bad' : 'good'} />
            </div>
            <div className={card}>
              <h3 className="text-sm font-extrabold text-slate-50 mb-2">Orders</h3>
              <Line label="Completed" value={String(report.orders.completed.count)} />
              <Line label="Cancelled (refunded)" value={String(report.orders.cancelled.count)} />
              <Line label="Expired (no refund)" value={String(report.orders.expiredKept.count)} />
              <Line label="Still waiting for a code" value={`${report.orders.waiting.count} (${money(report.orders.waiting.amount)})`} />
              <Line label="Average order value" value={money(t.avgOrderValue)} strong />
            </div>
            <div className={card}>
              <h3 className="text-sm font-extrabold text-slate-50 mb-2">Losses & deposits</h3>
              <Line label={`Sold below cost (${report.losses.belowCost.count} orders)`} value={money(report.losses.belowCost.amount)} tone={report.losses.belowCost.amount > 0 ? 'bad' : undefined} />
              <Line label="Free credits given" value={money(report.losses.freeCredits)} />
              <Line label="Manual deposits approved" value={money(report.deposits.manual.amount)} />
              <Line label="Online deposits (paid)" value={money(report.deposits.online.amount)} />
              <Line label="Deposit requests waiting now" value={String(report.deposits.pendingRequests)} strong />
            </div>
          </div>

          {report.daily.length > 1 && (
            <div className={card}>
              <div className="flex items-center justify-between mb-3">
                <h3 className="text-sm font-extrabold text-slate-50">Day by day</h3>
                <div className="flex items-center gap-3 text-[10px] text-slate-500">
                  <span className="inline-flex items-center gap-1"><i className="w-2.5 h-2.5 rounded-sm bg-emerald-500 inline-block" /> Sales</span>
                  <span className="inline-flex items-center gap-1"><i className="w-2.5 h-2.5 rounded-sm bg-sky-500 inline-block" /> Deposits</span>
                </div>
              </div>
              <div className="overflow-x-auto">
                <div className="flex items-end gap-1.5 h-44 min-w-full" style={{ minWidth: report.daily.length * 26 }}>
                  {report.daily.map(d => (
                    <div key={d.date} className="flex-1 min-w-[18px] h-full flex flex-col justify-end items-center gap-1 group relative">
                      <div className="w-full flex items-end justify-center gap-0.5 flex-1">
                        <div className="w-1/2 rounded-t bg-emerald-500" style={{ height: `${(d.sales / maxSales) * 100}%`, minHeight: d.sales ? 2 : 0 }} />
                        <div className="w-1/2 rounded-t bg-sky-500" style={{ height: `${(d.deposits / maxSales) * 100}%`, minHeight: d.deposits ? 2 : 0 }} />
                      </div>
                      <span className="text-[9px] text-slate-500">{d.date.slice(8)}</span>
                      <div className="hidden group-hover:block absolute bottom-full mb-1 z-10 whitespace-nowrap rounded-lg bg-slate-950 border border-slate-700 px-2.5 py-1.5 text-[10px] text-slate-300 shadow-xl">
                        <b className="text-slate-50">{pretty(d.date)}</b><br />
                        {d.orders} orders • sales {money(d.sales)}<br />profit {money(d.profit)} • refunds {money(d.refunds)}<br />deposits {money(d.deposits)}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}

          <div className="grid lg:grid-cols-2 gap-4">
            <Breakdown title="Top services" rows={report.byService} />
            <Breakdown title="By server" rows={report.byServer} />
            <Breakdown title="Top countries" rows={report.byCountry} />
            <div className={card}>
              <h3 className="text-sm font-extrabold text-slate-50 mb-3">Top customers</h3>
              {report.topCustomers.length === 0 ? <p className="text-xs text-slate-500">No purchases in this period.</p> : (
                <div className="divide-y divide-slate-800">
                  {report.topCustomers.map(c => (
                    <div key={c.userId} className="py-2 flex items-center justify-between gap-3 text-xs">
                      <div className="min-w-0"><div className="font-semibold text-slate-50 truncate">{c.name}</div><div className="text-[10px] text-slate-500 truncate">{c.email}</div></div>
                      <div className="text-right shrink-0"><div className="font-mono text-slate-50">{money(c.spent)}</div><div className="text-[10px] text-slate-500">{c.orders} orders</div></div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
};

const STATUS_TONE: Record<string, string> = {
  COMPLETED: 'bg-emerald-500/20 text-emerald-700',
  WAITING_SMS: 'bg-amber-500/20 text-amber-700',
  CANCELLED: 'bg-slate-800 text-slate-400',
  EXPIRED: 'bg-rose-500/15 text-rose-700'
};

/** Look up one purchase by its order number (or phone number / email) and see the whole story, with a refund button. */
export const AdminOrderLookup: React.FC<{ onFeedback: Feedback; initialQuery?: string }> = ({ onFeedback, initialQuery }) => {
  const [q, setQ] = useState(initialQuery || '');
  const [result, setResult] = useState<OrderLookup | null>(null);
  const [busy, setBusy] = useState(false);
  const [reason, setReason] = useState('');
  const [copied, setCopied] = useState(false);

  const search = async (query = q) => {
    if (!query.trim()) return;
    setBusy(true);
    try { setResult(await api.admin.lookupOrder(query.trim())); setReason(''); }
    catch (e: any) { onFeedback({ type: 'error', message: e.message || 'Search failed.' }); }
    finally { setBusy(false); }
  };

  const refund = async () => {
    if (!result?.order) return;
    if (!(await confirmDialog({ title: 'Refund this order?', message: `${money(result.order.customerPrice)} will be returned to ${result.customer?.email || 'the customer'}'s wallet.`, confirmText: 'Refund', tone: 'danger' }))) return;
    setBusy(true);
    try {
      const r = await api.admin.refundOrder(result.order.id, reason);
      onFeedback({ type: 'success', message: `Refunded. New wallet balance: ${money(r.newBalance)}.` });
      await search(result.order.orderNo || result.order.id);
    } catch (e: any) { onFeedback({ type: 'error', message: e.message || 'Refund failed.' }); }
    finally { setBusy(false); }
  };

  useEffect(() => { if (initialQuery) search(initialQuery); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const o = result?.order;
  const copy = (text: string) => { navigator.clipboard?.writeText(text); setCopied(true); setTimeout(() => setCopied(false), 1500); };

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-lg font-extrabold text-slate-50">Order Lookup</h2>
        <p className="text-xs text-slate-400">Every purchase has an order number like <span className="font-mono">MN-7K3Q9X</span>. Search it here, or paste a phone number or customer email.</p>
      </div>
      <form onSubmit={e => { e.preventDefault(); search(); }} className="flex gap-2">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input value={q} onChange={e => setQ(e.target.value)} placeholder="Order number, phone number or customer email" className={input + ' w-full pl-10 font-mono'} autoFocus />
        </div>
        <button type="submit" disabled={busy || !q.trim()} className={primary}>Find</button>
      </form>

      {result?.boostOrder && (
        <div className="grid lg:grid-cols-3 gap-4">
          <div className={card + ' lg:col-span-2 space-y-3'}>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-base font-black font-mono text-slate-50">{result.boostOrder.orderNo}</span>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-700">BOOST • {result.boostOrder.status}</span>
              {result.boostOrder.refunded && <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-sky-500/15 text-sky-700">REFUNDED {money(result.boostOrder.refundAmount)}</span>}
            </div>
            <div className="grid sm:grid-cols-2 gap-x-6 text-xs">
              <Line label="Service" value={result.boostOrder.serviceName} />
              <Line label="Quantity" value={result.boostOrder.quantity.toLocaleString()} />
              <Line label="Link" value={result.boostOrder.link.slice(0, 40)} />
              <Line label="Provider order" value={result.boostOrder.providerOrderId || 'None'} />
              <Line label="Customer paid" value={money(result.boostOrder.charge)} />
              <Line label="Provider cost" value={money(result.boostOrder.cost)} />
              <Line label="Profit" value={money(result.profit || 0)} tone={(result.profit || 0) < 0 ? 'bad' : 'good'} />
            </div>
            <p className="text-[11px] text-slate-500">To refund a boost order, open it in the Boosting tab.</p>
          </div>
          <div className={card + ' space-y-1.5'}>
            <h4 className="text-[10px] uppercase tracking-wider font-bold text-slate-500">Customer</h4>
            {result.customer ? (<><div className="text-sm font-bold text-slate-50">{result.customer.name}</div><div className="text-xs text-slate-400 break-all">{result.customer.email}</div><div className="text-xs text-slate-400">Wallet: <b className="font-mono text-slate-50">{money(result.customer.balance)}</b></div></>) : <div className="text-xs text-slate-500">Customer account was deleted.</div>}
          </div>
        </div>
      )}

      {result?.marketOrder && (
        <div className="grid lg:grid-cols-3 gap-4">
          <div className={card + ' lg:col-span-2 space-y-3'}>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-base font-black font-mono text-slate-50">{result.marketOrder.orderNo}</span>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-700">MARKETPLACE • {result.marketOrder.status}</span>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-violet-500/15 text-violet-700">SOURCE: {result.marketOrder.sourceLabel}</span>
            </div>
            <div className="grid sm:grid-cols-2 gap-x-6 text-xs">
              <Line label="Product" value={result.marketOrder.productName} />
              <Line label="Bought from" value={result.marketOrder.sourceLabel} />
              <Line label="Quantity" value={String(result.marketOrder.quantity)} />
              <Line label="Provider order" value={result.marketOrder.providerOrderId || 'None'} />
              <Line label="Customer paid" value={money(result.marketOrder.charge)} />
              <Line label="Our cost" value={money(result.marketOrder.cost)} />
              <Line label="Profit" value={money(result.profit || 0)} tone={(result.profit || 0) < 0 ? 'bad' : 'good'} />
            </div>
            {result.marketOrder.keys.length > 0 && <pre className="text-[11px] font-mono bg-slate-950 border border-slate-800 rounded-xl p-3 whitespace-pre-wrap break-all max-h-48 overflow-auto text-slate-300">{result.marketOrder.keys.join('\n')}</pre>}
            <p className="text-[11px] text-slate-500">To refund or fix this order, open it in the Marketplace tab.</p>
          </div>
          <div className={card + ' space-y-1.5'}>
            <h4 className="text-[10px] uppercase tracking-wider font-bold text-slate-500">Customer</h4>
            {result.customer ? (<><div className="text-sm font-bold text-slate-50">{result.customer.name}</div><div className="text-xs text-slate-400 break-all">{result.customer.email}</div><div className="text-xs text-slate-400">Wallet: <b className="font-mono text-slate-50">{money(result.customer.balance)}</b></div></>) : <div className="text-xs text-slate-500">Customer account was deleted.</div>}
          </div>
        </div>
      )}

      {result && !o && !result.purchase && !result.boostOrder && !result.marketOrder && (
        <div className={card}>
          {result.matches && result.matches.length > 0 ? (
            <>
              <p className="text-xs text-slate-400 mb-3">No exact order found. These are the latest orders for that email:</p>
              <div className="divide-y divide-slate-800">
                {result.matches.map(m => (
                  <button key={m.id} onClick={() => { setQ(m.orderNo || m.id); search(m.orderNo || m.id); }} className="w-full py-2.5 flex items-center justify-between gap-3 text-left text-xs hover:bg-slate-800/40 px-2 rounded-lg">
                    <span><b className="font-mono text-slate-50">{m.orderNo}</b> <span className="text-slate-400">{m.serviceName} • {m.phoneNumber}</span></span>
                    <span className="font-mono text-slate-300">{money(m.customerPrice)}</span>
                  </button>
                ))}
              </div>
            </>
          ) : <p className="text-sm text-slate-400">Nothing found for “{q}”. Check the order number and try again.</p>}
        </div>
      )}

      {result?.purchase && (
        <div className="grid lg:grid-cols-3 gap-4">
          <div className={card + ' lg:col-span-2 space-y-3'}>
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-base font-black font-mono text-slate-50">{result.purchase.orderNo}</span>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-700">{result.purchase.category === 'picture' ? 'WORKING PICTURE' : 'TOOL'}</span>
              {result.purchase.refunded && <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-sky-500/15 text-sky-700">REFUNDED {money(result.purchase.refundAmount)}</span>}
            </div>
            <div className="grid sm:grid-cols-2 gap-x-6 text-xs">
              <Line label="Item" value={result.purchase.productName} />
              <Line label="Customer paid" value={money(result.purchase.price)} />
              <Line label="Placed" value={new Date(result.purchase.createdAt).toLocaleString()} />
              <Line label="Profit" value={money(result.profit || 0)} tone="good" />
            </div>
            <p className="text-[11px] text-slate-500">To refund a shop purchase, open it in the Working Pictures or Tools tab.</p>
          </div>
          <div className={card + ' space-y-1.5'}>
            <h4 className="text-[10px] uppercase tracking-wider font-bold text-slate-500">Customer</h4>
            {result.customer ? (<><div className="text-sm font-bold text-slate-50">{result.customer.name}</div><div className="text-xs text-slate-400 break-all">{result.customer.email}</div><div className="text-xs text-slate-400">Wallet: <b className="font-mono text-slate-50">{money(result.customer.balance)}</b></div></>) : <div className="text-xs text-slate-500">Customer account was deleted.</div>}
          </div>
        </div>
      )}

      {o && (
        <div className="grid lg:grid-cols-3 gap-4">
          <div className={card + ' lg:col-span-2 space-y-3'}>
            <div className="flex flex-wrap items-center gap-2">
              <button onClick={() => copy(o.orderNo || o.id)} className="inline-flex items-center gap-1.5 text-base font-black font-mono text-slate-50" title="Copy order number">
                {o.orderNo || o.id} {copied ? <Check className="w-4 h-4 text-emerald-700" /> : <Copy className="w-3.5 h-3.5 text-slate-500" />}
              </button>
              <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${STATUS_TONE[o.status] || ''}`}>{o.status}</span>
              {o.refunded && <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-sky-500/15 text-sky-700">REFUNDED {money(o.refundAmount)}</span>}
            </div>
            <div className="grid sm:grid-cols-2 gap-x-6 text-xs">
              <Line label="Service" value={o.serviceName} />
              <Line label="Country" value={o.countryName} />
              <Line label="Server" value={o.serverName} />
              <Line label="Phone number" value={o.phoneNumber} />
              <Line label="SMS code" value={o.otpCode || 'None yet'} />
              <Line label="Provider order" value={o.providerOrderId} />
              <Line label="Placed" value={new Date(o.createdAt).toLocaleString()} />
              <Line label="Customer paid" value={money(o.customerPrice)} />
              <Line label="Provider price" value={money(o.providerPrice)} />
              <Line label="Profit on this order" value={money(result.profit || 0)} tone={(result.profit || 0) < 0 ? 'bad' : 'good'} />
            </div>
            {result.transactions && result.transactions.length > 0 && (
              <div>
                <h4 className="text-[10px] uppercase tracking-wider font-bold text-slate-500 mb-1">Money trail</h4>
                {result.transactions.map(tx => (
                  <div key={tx.id} className="text-xs text-slate-400 py-1.5 border-t border-slate-800 flex items-start justify-between gap-3">
                    <span><b className="text-slate-300">{tx.type}</b> • {tx.description}<br /><span className="text-[10px] text-slate-500">{new Date(tx.createdAt).toLocaleString()}</span></span>
                    <span className="font-mono text-slate-50 shrink-0">{money(tx.amount)}</span>
                  </div>
                ))}
              </div>
            )}
          </div>

          <div className="space-y-4">
            <div className={card + ' space-y-1.5'}>
              <h4 className="text-[10px] uppercase tracking-wider font-bold text-slate-500">Customer</h4>
              {result.customer ? (
                <>
                  <div className="text-sm font-bold text-slate-50">{result.customer.name}</div>
                  <div className="text-xs text-slate-400 break-all">{result.customer.email}</div>
                  <div className="text-xs text-slate-400">Wallet: <b className="font-mono text-slate-50">{money(result.customer.balance)}</b></div>
                  {(result.customer.isBanned || result.customer.isSuspended) && <div className="text-[11px] font-bold text-rose-700">{result.customer.isBanned ? 'Banned' : 'Suspended'}</div>}
                </>
              ) : <div className="text-xs text-slate-500">Customer account was deleted.</div>}
            </div>
            <div className={card + ' space-y-2'}>
              <h4 className="text-[10px] uppercase tracking-wider font-bold text-slate-500">Refund this order</h4>
              {o.refunded ? <p className="text-xs text-slate-400">Already refunded.</p>
                : o.status === 'WAITING_SMS' ? <p className="text-xs text-slate-400">Still waiting for its code. You can refund once it finishes.</p>
                : (
                  <>
                    <input value={reason} onChange={e => setReason(e.target.value)} maxLength={200} placeholder="Reason (required)" className={input + ' w-full'} />
                    <button onClick={refund} disabled={busy || !reason.trim() || !result.customer} className={primary + ' w-full justify-center'}><Undo2 className="w-3.5 h-3.5" /> Refund {money(o.customerPrice)}</button>
                  </>
                )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

/** Create or revoke the key your Telegram bot uses to talk to this admin panel. */
export const AdminBotAccess: React.FC<{ onFeedback: Feedback }> = ({ onFeedback }) => {
  const [info, setInfo] = useState<{ enabled: boolean; createdAt: number; lastUsedAt: number } | null>(null);
  const [newKey, setNewKey] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);

  const load = useCallback(() => { api.admin.getBotAccess().then(setInfo).catch(() => setInfo({ enabled: false, createdAt: 0, lastUsedAt: 0 })); }, []);
  useEffect(() => { load(); }, [load]);

  const create = async () => {
    if (info?.enabled && !(await confirmDialog({ title: 'Replace the bot key?', message: 'The bot will stop working until you give it the new key.', confirmText: 'Replace key', tone: 'danger' }))) return;
    setBusy(true);
    try { const r = await api.admin.createBotKey(); setNewKey(r.key); load(); }
    catch (e: any) { onFeedback({ type: 'error', message: e.message || 'Could not create the key.' }); }
    finally { setBusy(false); }
  };
  const revoke = async () => {
    if (!(await confirmDialog({ title: 'Turn off bot access?', message: 'The bot will stop working immediately.', confirmText: 'Turn off', tone: 'danger' }))) return;
    setBusy(true);
    try { await api.admin.revokeBotKey(); setNewKey(null); onFeedback({ type: 'success', message: 'Bot access turned off.' }); load(); }
    catch (e: any) { onFeedback({ type: 'error', message: e.message || 'Could not turn it off.' }); }
    finally { setBusy(false); }
  };

  const origin = window.location.origin;
  const examples = [
    ['Dashboard totals', 'GET /api/admin/dashboard'],
    ['Report for dates', 'GET /api/admin/reports?from=2026-12-01&to=2026-12-03'],
    ['Find an order', 'GET /api/admin/orders/lookup?q=MN-7K3Q9X'],
    ['Search orders', 'GET /api/admin/orders?search=whatsapp&status=COMPLETED'],
    ['Customers', 'GET /api/admin/users?search=john'],
    ['Waiting deposits', 'GET /api/admin/funding-requests'],
    ['Approve / reject deposit', 'POST /api/admin/funding-requests/{id}/approve  or  /reject'],
    ['Server on/off', 'POST /api/admin/servers/grizzly/toggle'],
    ['Online payments', 'GET /api/admin/gateway-payments'],
    ['Orders as spreadsheet', 'GET /api/admin/reports/export?from=…&to=…']
  ];

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-lg font-extrabold text-slate-50 flex items-center gap-2"><Bot className="w-5 h-5 text-emerald-700" /> Telegram Bot Access</h2>
        <p className="text-xs text-slate-400">Give your Telegram bot a private key so it can read reports, find orders and handle deposits for you, without opening this panel.</p>
      </div>

      <div className={card + ' space-y-3'}>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-slate-400">
            Status: <b className={info?.enabled ? 'text-emerald-700' : 'text-slate-300'}>{info?.enabled ? 'Key active' : 'No key yet'}</b>
            {info?.enabled && <> • created {new Date(info.createdAt).toLocaleDateString()} • {info.lastUsedAt ? `last used ${new Date(info.lastUsedAt).toLocaleString()}` : 'not used yet'}</>}
          </div>
          <div className="flex gap-2">
            <button onClick={create} disabled={busy} className={primary}><KeyRound className="w-3.5 h-3.5" /> {info?.enabled ? 'Make a new key' : 'Create bot key'}</button>
            {info?.enabled && <button onClick={revoke} disabled={busy} className={ghost}><Trash2 className="w-3.5 h-3.5" /> Turn off</button>}
          </div>
        </div>
        {newKey && (
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 space-y-2">
            <div className="text-xs font-bold text-amber-700">Copy this key now. It is shown only once.</div>
            <div className="flex items-center gap-2">
              <code className="flex-1 break-all text-xs font-mono text-slate-50 bg-slate-950 border border-slate-700 rounded-lg px-3 py-2">{newKey}</code>
              <button onClick={() => { navigator.clipboard?.writeText(newKey); setCopied(true); setTimeout(() => setCopied(false), 1500); }} className={ghost}>{copied ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}</button>
            </div>
          </div>
        )}
        <p className="text-[11px] text-slate-500 leading-relaxed">
          The bot sends the key in a header named <span className="font-mono">x-bot-key</span> to <span className="font-mono">{origin}</span>. It can view reports, orders, customers and deposits, approve or reject deposits, and switch servers on or off. It can never change passwords, 2-step login, payment keys or wallets, or download backups. Everything it does shows in the Activity Log as “telegram-bot”.
        </p>
      </div>

      <div className={card}>
        <h3 className="text-sm font-extrabold text-slate-50 mb-2">What the bot can call</h3>
        <div className="divide-y divide-slate-800">
          {examples.map(([label, route]) => (
            <div key={label} className="py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-1 text-xs">
              <span className="text-slate-300 font-semibold">{label}</span>
              <code className="font-mono text-[11px] text-slate-400 break-all">{route}</code>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
};
