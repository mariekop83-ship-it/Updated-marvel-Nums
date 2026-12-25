import { db, User, Transaction, MarketOrder } from './db.js';
import { mongoLegacyCount, mongoLegacyDocs } from './mongo.js';

/**
 * Brings the customers of your OLD site back.
 * It reads the old site's data from the same MongoDB (users, wallet history, purchased accounts) and creates the
 * matching records here. It only ADDS what is missing, so running it again never duplicates or overwrites anything.
 * Old passwords (bcrypt) keep working: each customer is moved to the new password format the first time they log in.
 */
export interface LegacyImportResult { users: number; usersSkipped: number; transactions: number; purchases: number; at: number }

const hex = (v: any): string => String(v?.toHexString ? v.toHexString() : v ?? '');
const time = (v: any, fallback: number): number => { const t = v ? new Date(v).getTime() : NaN; return Number.isFinite(t) ? t : fallback; };
const idTime = (v: any): number => { try { return v?.getTimestamp ? v.getTimestamp().getTime() : Date.now(); } catch { return Date.now(); } };
const num = (v: any): number => { const n = Number(v); return Number.isFinite(n) ? n : 0; };

const SOURCE: Record<string, { id: string; label: string }> = {
  market1: { id: 'manual', label: 'Old site' }, market2: { id: 'mk1', label: 'Old site' }, market3: { id: 'mk2', label: 'Old site' }
};

let running = false;
export const legacyImportRunning = () => running;

export async function legacyDataAvailable(): Promise<number> {
  try { return await mongoLegacyCount('users'); } catch { return 0; }
}

export async function runLegacyImport(): Promise<LegacyImportResult> {
  if (running) throw new Error('An import is already running.');
  running = true;
  try {
    const now = Date.now();
    const result: LegacyImportResult = { users: 0, usersSkipped: 0, transactions: 0, purchases: 0, at: now };
    const idMap = new Map<string, string>(); // old user id -> new user id
    const knownTx = new Set(db.getTransactions().map(t => t.id));
    const newUsers: User[] = [];

    // ---- 1) customers
    for await (const d of mongoLegacyDocs('users')) {
      const email = String(d.email || '').trim().toLowerCase();
      if (!email) { result.usersSkipped++; continue; }
      const id = 'usr_' + hex(d._id);
      idMap.set(hex(d._id), id);
      if (db.getUserById(id) || db.getUserByEmail(email)) { result.usersSkipped++; continue; }
      const created = time(d.createdAt, idTime(d._id));
      const u: User = {
        id, name: String(d.name || email.split('@')[0]).slice(0, 80), email,
        phone: String(d.contactPhone || ''),
        passwordHash: typeof d.password === 'string' ? d.password : '',
        role: 'customer', balance: Math.round(num(d.balance) * 100) / 100, isSuspended: false, createdAt: created,
        googleId: d.googleId || undefined, avatarUrl: d.profilePicture || undefined,
        emailVerified: true, termsAcceptedAt: created,
        isRestricted: !!d.restricted, restrictReason: d.restrictedReason || '', restrictedAt: d.restrictedAt ? time(d.restrictedAt, 0) : null,
        lastLoginAt: d.lastLoginAt ? time(d.lastLoginAt, 0) : null, lastLoginIp: d.lastLoginIp || '',
        lastActiveAt: d.lastActiveAt ? time(d.lastActiveAt, 0) : null,
        loginCount: Array.isArray(d.loginHistory) ? d.loginHistory.length : 0,
        adminNote: 'Imported from the old site'
      };
      db.addUser(u); newUsers.push(u); result.users++;

      // ---- 2) accounts / logs this customer bought on the old site, so "My orders" still shows them
      const list: any[] = Array.isArray(d.purchaseDetails) ? d.purchaseDetails : [];
      list.forEach((p, i) => {
        const oid = `mko_old_${hex(d._id)}_${i}`;
        const src = SOURCE[String(p.source || 'market1')] || { id: 'legacy', label: 'Old site' };
        const keys = [p.logDetails, p.toolLink].filter((x: any) => typeof x === 'string' && x.trim()).map((x: string) => x.trim());
        const o: MarketOrder = {
          id: oid, orderNo: db.newOrderNo(), sourceId: src.id, sourceLabel: src.label, providerOrderId: '',
          productId: hex(p.logId), productName: String(p.logTitle || 'Purchased item').slice(0, 160), category: String(p.logType === 'tool' ? 'Tools' : 'Accounts'),
          userId: id, customerName: u.name, customerEmail: u.email, quantity: 1, charge: num(p.pricePaid), cost: 0,
          keys, status: 'DELIVERED', refunded: false, refundAmount: 0, note: 'Imported from the old site', createdAt: time(p.purchasedAt, created)
        };
        db.addMarketOrder(o); result.purchases++;
      });
    }

    // ---- 3) wallet history (only for the customers added in this run)
    const byUser = new Map<string, Transaction[]>();
    for await (const t of mongoLegacyDocs('transactions')) {
      const uid = idMap.get(hex(t.userId));
      const user = uid ? newUsers.find(x => x.id === uid) : undefined;
      if (!uid || !user || t.status !== 'success' || t.reversed) continue;
      const id = 'tx_old_' + hex(t._id);
      if (knownTx.has(id)) continue;
      const kind = String(t.type || '');
      const amt = Math.abs(num(t.amount));
      let type: Transaction['type'] = 'DEPOSIT'; let amount = amt; let signed = amt;
      if (kind === 'purchase' || kind === 'debit') { type = 'PURCHASE'; signed = -amt; }
      else if (kind === 'refund') { type = 'REFUND'; }
      else if (kind === 'admin_debit') { type = 'ADMIN_ADJUSTMENT'; amount = -amt; signed = -amt; }
      else if (kind === 'admin_credit') { type = 'ADMIN_ADJUSTMENT'; }
      else if (kind === 'referral_commission') { type = 'DEPOSIT'; }
      const tx: Transaction = { id, userId: uid, type, amount, balanceAfter: 0, description: String(t.description || (kind === 'referral_commission' ? 'Referral commission' : kind) || 'Imported').slice(0, 200), referenceId: String(t.txRef || ''), createdAt: time(t.createdAt, idTime(t._id)) };
      (tx as any)._signed = signed;
      const arr = byUser.get(uid) || []; arr.push(tx); byUser.set(uid, arr);
    }
    for (const [uid, list] of byUser) {
      const user = newUsers.find(x => x.id === uid)!;
      list.sort((a, b) => b.createdAt - a.createdAt);
      let bal = user.balance;                       // newest entry ends at today's balance, then walk backwards
      for (const tx of list) {
        const signed = (tx as any)._signed as number; delete (tx as any)._signed;
        tx.balanceAfter = Math.round(bal * 100) / 100; bal -= signed;
        db.addTransaction(tx); result.transactions++;
      }
    }

    db.updateSettings({ legacyImport: result } as any);
    await db.flush();
    console.log(`[import] Old site: ${result.users} customers, ${result.transactions} wallet entries, ${result.purchases} purchased items added (${result.usersSkipped} already here).`);
    return result;
  } finally { running = false; }
}
