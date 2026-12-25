import { db, Order } from './db.js';

/**
 * Business report for a date range. Dates are calendar days in Nigerian time (UTC+1, no daylight saving).
 *
 * How the numbers are worked out:
 *  - Sales: every order placed in the range, at the price the customer paid.
 *  - Refunds: money actually returned to wallets in the range (REFUND entries), even if the order was placed earlier.
 *  - Order profit: completed orders (customer price minus provider price) plus expired orders the customer was not
 *    refunded for (the provider releases the line, so that money is kept).
 *  - Losses: orders sold below provider price, plus free credits the admin added to wallets.
 *  - Net profit: order profit minus free credits, plus money the admin removed from wallets.
 */
const OFFSET = '+01:00';
const OFFSET_MS = 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_DAYS = 366;

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function lagosToday(): string {
  return new Date(Date.now() + OFFSET_MS).toISOString().slice(0, 10);
}
const dayKey = (ts: number) => new Date(ts + OFFSET_MS).toISOString().slice(0, 10);
const round = (n: number) => Math.round(n * 100) / 100;

export function parseRange(from: unknown, to: unknown): { ok: true; from: string; to: string; start: number; end: number; days: number } | { ok: false; error: string } {
  const f = String(from || '');
  const t = String(to || f || '');
  if (!DATE_RE.test(f) || !DATE_RE.test(t)) return { ok: false, error: 'Please choose a valid start and end date.' };
  const start = Date.parse(`${f}T00:00:00.000${OFFSET}`);
  const end = Date.parse(`${t}T23:59:59.999${OFFSET}`);
  if (!Number.isFinite(start) || !Number.isFinite(end)) return { ok: false, error: 'Please choose a valid start and end date.' };
  if (end < start) return { ok: false, error: 'The end date cannot be before the start date.' };
  const days = Math.round((end - start + 1) / DAY_MS);
  if (days > MAX_DAYS) return { ok: false, error: 'Please choose a range of one year or less.' };
  return { ok: true, from: f, to: t, start, end, days };
}

export function ordersInRange(start: number, end: number): Order[] {
  return db.getOrders().filter(o => o.createdAt >= start && o.createdAt <= end);
}

export function buildReport(from: string, to: string, start: number, end: number, days: number) {
  const inRange = (ts?: number | null) => typeof ts === 'number' && ts >= start && ts <= end;
  const orders = ordersInRange(start, end);
  const txs = db.getTransactions().filter(t => inRange(t.createdAt));
  const users = db.getUsers();

  const grossSales = orders.reduce((s, o) => s + o.customerPrice, 0);
  const completed = orders.filter(o => o.status === 'COMPLETED');
  const expiredKept = orders.filter(o => o.status === 'EXPIRED' && !o.refunded);
  const waiting = orders.filter(o => o.status === 'WAITING_SMS');
  const cancelled = orders.filter(o => o.status === 'CANCELLED');

  const completedRevenue = completed.reduce((s, o) => s + o.customerPrice, 0);
  const providerCost = completed.reduce((s, o) => s + o.providerPrice, 0);
  const markupProfit = completedRevenue - providerCost;
  const expiredIncome = expiredKept.reduce((s, o) => s + o.customerPrice, 0);
  // Shop (working pictures and tools): no provider cost, so the price is the profit
  const shopAll = db.getProductPurchases().filter(p => inRange(p.createdAt));
  const shopKept = shopAll.filter(p => !p.refunded);
  const shopSales = shopAll.reduce((s, p) => s + p.price, 0);
  const shopProfit = shopKept.reduce((s, p) => s + p.price, 0);
  // Boosting: profit is what the customer kept paying minus the provider's share of what was delivered
  const boostAll = db.getBoostOrders().filter(b => inRange(b.createdAt));
  const boostProfitOf = (b: { charge: number; cost: number; refundAmount: number; status: string }) => {
    if (b.status === 'CANCELED' || b.status === 'REVIEW') return 0;
    const kept = b.charge - b.refundAmount;
    return kept - (b.charge ? b.cost * (kept / b.charge) : 0);
  };
  const boostSales = boostAll.reduce((s, b) => s + b.charge, 0);
  const boostProfit = boostAll.reduce((s, b) => s + boostProfitOf(b), 0);
  // Marketplace (all sources): profit is the charge minus what the provider cost, only when delivered
  const marketAll = db.getMarketOrders().filter(m => inRange(m.createdAt));
  const marketProfitOf = (m: { charge: number; cost: number; status: string }) => (m.status === 'DELIVERED' ? m.charge - m.cost : 0);
  const marketSales = marketAll.reduce((s, m) => s + m.charge, 0);
  const marketProfit = marketAll.reduce((s, m) => s + marketProfitOf(m), 0);
  const orderProfit = markupProfit + expiredIncome + shopProfit + boostProfit + marketProfit;

  const refundTxs = txs.filter(t => t.type === 'REFUND');
  const refunds = refundTxs.reduce((s, t) => s + t.amount, 0);


  const belowCost = completed.filter(o => o.customerPrice < o.providerPrice);
  const belowCostLoss = belowCost.reduce((s, o) => s + (o.providerPrice - o.customerPrice), 0);
  const adjustments = txs.filter(t => t.type === 'ADMIN_ADJUSTMENT');
  const freeCredits = adjustments.filter(t => t.amount > 0).reduce((s, t) => s + t.amount, 0);
  const debitsRecovered = adjustments.filter(t => t.amount < 0).reduce((s, t) => s - t.amount, 0);
  const losses = belowCostLoss + freeCredits;
  const netProfit = orderProfit - freeCredits + debitsRecovered;
  const totalSales = grossSales + shopSales + boostSales + marketSales;

  const manual = db.getFundingRequests().filter(f => f.status === 'APPROVED' && inRange(f.reviewedAt));
  const online = db.getAllGatewayPayments(Number.MAX_SAFE_INTEGER).filter(p => p.status === 'SUCCESS' && inRange(p.creditedAt));
  const manualTotal = manual.reduce((s, f) => s + f.amount, 0);
  const onlineTotal = online.reduce((s, p) => s + (p.amountPaid ?? p.amount), 0);

  // ---- per-day series
  const series = new Map<string, { date: string; orders: number; sales: number; refunds: number; profit: number; deposits: number }>();
  for (let i = 0; i < days; i++) {
    const d = dayKey(start + i * DAY_MS);
    series.set(d, { date: d, orders: 0, sales: 0, refunds: 0, profit: 0, deposits: 0 });
  }
  const bucket = (ts: number) => series.get(dayKey(ts));
  for (const o of orders) {
    const b = bucket(o.createdAt); if (!b) continue;
    b.orders += 1; b.sales += o.customerPrice;
    if (o.status === 'COMPLETED') b.profit += o.customerPrice - o.providerPrice;
    else if (o.status === 'EXPIRED' && !o.refunded) b.profit += o.customerPrice;
  }
  for (const sp of shopAll) {
    const b = bucket(sp.createdAt); if (!b) continue;
    b.orders += 1; b.sales += sp.price;
    if (!sp.refunded) b.profit += sp.price;
  }
  for (const bo of boostAll) {
    const b = bucket(bo.createdAt); if (!b) continue;
    b.orders += 1; b.sales += bo.charge; b.profit += boostProfitOf(bo);
  }
  for (const mo of marketAll) {
    const b = bucket(mo.createdAt); if (!b) continue;
    b.orders += 1; b.sales += mo.charge; b.profit += marketProfitOf(mo);
  }
  for (const t of refundTxs) { const b = bucket(t.createdAt); if (b) b.refunds += t.amount; }
  for (const f of manual) { const b = bucket(f.reviewedAt as number); if (b) b.deposits += f.amount; }
  for (const p of online) { const b = bucket(p.creditedAt as number); if (b) b.deposits += p.amountPaid ?? p.amount; }

  // ---- breakdowns
  const group = <T extends string>(keyOf: (o: Order) => T, labelOf: (o: Order) => string) => {
    const m = new Map<T, { key: T; label: string; orders: number; sales: number; profit: number }>();
    for (const o of orders) {
      const k = keyOf(o);
      const row = m.get(k) || { key: k, label: labelOf(o), orders: 0, sales: 0, profit: 0 };
      row.orders += 1; row.sales += o.customerPrice;
      if (o.status === 'COMPLETED') row.profit += o.customerPrice - o.providerPrice;
      else if (o.status === 'EXPIRED' && !o.refunded) row.profit += o.customerPrice;
      m.set(k, row);
    }
    return [...m.values()].sort((a, b) => b.sales - a.sales);
  };

  const byCustomer = new Map<string, { userId: string; name: string; email: string; orders: number; spent: number }>();
  for (const o of orders) {
    if (o.status === 'CANCELLED' && o.refunded) continue;
    const row = byCustomer.get(o.userId) || { userId: o.userId, name: o.customerName, email: o.customerEmail, orders: 0, spent: 0 };
    row.orders += 1; row.spent += o.customerPrice;
    byCustomer.set(o.userId, row);
  }

  const orderCount = orders.length;
  const decided = completed.length + cancelled.length + expiredKept.length;

  return {
    period: { from, to, days },
    totals: {
      orders: orderCount + shopAll.length + boostAll.length + marketAll.length,
      grossSales: round(totalSales),
      refunds: round(refunds),
      refundCount: refundTxs.length,
      netSales: round(totalSales - refunds),
      orderProfit: round(orderProfit),
      netProfit: round(netProfit),
      losses: round(losses),
      avgOrderValue: orderCount + shopAll.length + boostAll.length + marketAll.length ? round(totalSales / (orderCount + shopAll.length + boostAll.length + marketAll.length)) : 0,
      successRate: decided ? Math.round((completed.length / decided) * 1000) / 10 : 0
    },
    orders: {
      completed: { count: completed.length, revenue: round(completedRevenue), providerCost: round(providerCost), profit: round(markupProfit) },
      expiredKept: { count: expiredKept.length, income: round(expiredIncome) },
      cancelled: { count: cancelled.length },
      shop: { count: shopAll.length, sales: round(shopSales), profit: round(shopProfit), refundedCount: shopAll.length - shopKept.length },
      boost: { count: boostAll.length, sales: round(boostSales), profit: round(boostProfit) },
      market: {
        count: marketAll.length, sales: round(marketSales), profit: round(marketProfit),
        bySource: Object.values(marketAll.reduce((a: Record<string, any>, m) => { const x = a[m.sourceId] || (a[m.sourceId] = { sourceId: m.sourceId, label: m.sourceLabel, count: 0, sales: 0, profit: 0 }); x.count++; x.sales += m.charge; x.profit += marketProfitOf(m); return a; }, {})).map((x: any) => ({ ...x, sales: round(x.sales), profit: round(x.profit) }))
      },
      waiting: { count: waiting.length, amount: round(waiting.reduce((s, o) => s + o.customerPrice, 0)) }
    },
    losses: {
      belowCost: { count: belowCost.length, amount: round(belowCostLoss) },
      freeCredits: round(freeCredits),
      debitsRecovered: round(debitsRecovered)
    },
    deposits: {
      total: round(manualTotal + onlineTotal),
      manual: { count: manual.length, amount: round(manualTotal) },
      online: { count: online.length, amount: round(onlineTotal) },
      pendingRequests: db.getFundingRequests().filter(f => f.status === 'PENDING').length
    },
    customers: {
      newSignups: users.filter(u => u.role !== 'admin' && inRange(u.createdAt)).length,
      buyers: new Set([...orders.map(o => o.userId), ...shopAll.map(p => p.userId), ...boostAll.map(b => b.userId), ...marketAll.map(m => m.userId)]).size
    },
    daily: [...series.values()].map(d => ({ ...d, sales: round(d.sales), refunds: round(d.refunds), profit: round(d.profit), deposits: round(d.deposits) })),
    byService: group(o => o.serviceCode, o => o.serviceName).slice(0, 10),
    byServer: group(o => o.serverId, o => o.serverName),
    byCountry: group(o => o.countryName, o => o.countryName).slice(0, 10),
    topCustomers: [...byCustomer.values()].sort((a, b) => b.spent - a.spent).slice(0, 10)
  };
}

const csvCell = (v: unknown) => {
  let s = String(v ?? '');
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s; // stop spreadsheet formulas in exported text
  return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function ordersCsv(orders: Order[]): string {
  const head = ['Order No', 'Order ID', 'Date (Lagos)', 'Customer', 'Email', 'Service', 'Country', 'Server', 'Phone number', 'Status', 'Customer price', 'Provider price', 'Profit', 'Refunded', 'Refund amount'];
  const rows = orders.sort((a, b) => a.createdAt - b.createdAt).map(o => {
    const profit = o.status === 'COMPLETED' ? o.customerPrice - o.providerPrice : o.status === 'EXPIRED' && !o.refunded ? o.customerPrice : 0;
    return [
      o.orderNo || '', o.id, new Date(o.createdAt + OFFSET_MS).toISOString().replace('T', ' ').slice(0, 19), o.customerName, o.customerEmail,
      o.serviceName, o.countryName, o.serverName, o.phoneNumber, o.status, o.customerPrice, o.providerPrice, round(profit), o.refunded ? 'yes' : 'no', o.refundAmount
    ].map(csvCell).join(',');
  });
  return [head.join(','), ...rows].join('\n');
}
