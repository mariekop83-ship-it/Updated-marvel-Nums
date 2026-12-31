import fs from 'fs';
import crypto from 'crypto';
import path from 'path';
import { upstashConfigured, upstashPipeline } from './upstash.js';
import { mongoConfigured, mongoState, mongoNoteSync, mongoNoteError, mongoSeed, mongoSettingsHash, mongoWrite, mongoReadAll, type MongoOp } from './mongo.js';

export interface User {
  id: string;
  name: string;
  email: string;
  phone: string;
  passwordHash: string;
  role: 'customer' | 'admin';
  balance: number;
  isSuspended: boolean;
  createdAt: number;
  googleId?: string;
  avatarUrl?: string;
  emailVerified?: boolean;
  /** sha256 of the one-time token emailed to the user */
  verifyTokenHash?: string | null;
  resetTokenHash?: string | null;
  resetExpires?: number | null;
  /** When the customer accepted the Terms and Privacy Policy */
  termsAcceptedAt?: number | null;
  /** Admin controls */
  isBanned?: boolean;
  banReason?: string;
  bannedAt?: number | null;
  isRestricted?: boolean;
  restrictReason?: string;
  restrictedAt?: number | null;
  adminNote?: string;
  /** Activity tracking */
  lastLoginAt?: number | null;
  lastLoginIp?: string;
  lastActiveAt?: number | null;
  loginCount?: number;
  /** Temporary password set by an admin (works alongside the real password until it expires) */
  tempPassHash?: string | null;
  tempPassExpires?: number | null;
  /** Partner program: the reseller store this customer signed up through (they stay with that reseller for good) */
  referredBy?: string;
  referredAt?: number;
}

export interface Order {
  id: string;
  /** Short, human-friendly purchase number (e.g. MN-7K3Q9X). Customers and the admin search by this. */
  orderNo?: string;
  userId: string;
  customerName: string;
  customerEmail: string;
  serverId: 'grizzly';
  serverName: string;
  countryCode: string;
  countryName: string;
  serviceCode: string;
  serviceName: string;
  providerOrderId: string;
  phoneNumber: string;
  providerPrice: number;
  customerPrice: number;
  status: 'WAITING_SMS' | 'COMPLETED' | 'CANCELLED' | 'EXPIRED';
  otpCode: string | null;
  createdAt: number;
  expiresAt: number; // 20 minutes after purchase
  /** Cancel & Refund unlocks at this time (a few minutes after purchase). */
  cancelAvailableAt?: number;
  receivedAt: number | null;
  cancelledAt: number | null;
  refunded: boolean;
  refundAmount: number;
  refundTxId: string | null;
}

export interface FundingRequest {
  id: string;
  userId: string;
  customerName: string;
  customerEmail: string;
  amount: number;
  paymentMethodId: string;
  paymentMethodName: string;
  accountDetails: {
    bankName?: string;
    accountName?: string;
    accountNumber?: string;
    walletAddress?: string;
    network?: string;
  };
  receiptUrl: string;
  referenceNote: string;
  status: 'PENDING' | 'APPROVED' | 'REJECTED';
  rejectReason: string | null;
  createdAt: number;
  reviewedAt: number | null;
  reviewedBy: string | null;
}

export interface Transaction {
  id: string;
  userId: string;
  type: 'DEPOSIT' | 'PURCHASE' | 'REFUND' | 'ADMIN_ADJUSTMENT';
  amount: number;
  balanceAfter: number;
  description: string;
  referenceId: string;
  createdAt: number;
}

/** A digital item sold in the shop: a "working picture" or a "tool". Credentials and tutorial are only shown to buyers. */
export interface Product {
  id: string;
  category: 'picture' | 'tool';
  name: string;
  description: string;
  logoUrl: string;
  price: number;
  /** 'limited': only `stockLimit` customers can buy. 'unlimited': anyone can buy. */
  stockMode: 'limited' | 'unlimited';
  stockLimit: number;
  /** What the buyer receives: a link, or any long text (logins, steps, keys) */
  credentials: string;
  /** Tutorial for buyers only: a link or a video link */
  tutorialUrl: string;
  tutorialNote: string;
  isActive: boolean;
  sortOrder: number;
  createdAt: number;
  updatedAt: number;
}

export interface ProductPurchase {
  id: string;
  /** Short purchase number such as MN-7K3Q9X, same format as number orders */
  orderNo: string;
  userId: string;
  customerName: string;
  customerEmail: string;
  productId: string;
  productName: string;
  productLogoUrl: string;
  category: 'picture' | 'tool';
  price: number;
  refunded: boolean;
  refundAmount: number;
  refundedAt: number | null;
  createdAt: number;
  /** Saved when an item is deleted for good, so the buyer keeps their access details */
  snapshot?: { description: string; credentials: string; tutorialUrl: string; tutorialNote: string };
}

/** One boosting provider ("Boost Server I", "Boost Server II"). Providers use the standard SMM panel API. */
export interface BoostServerConfig {
  /** Set when the config is read (boost1, boost2) so the price manager knows which server it is pricing. */
  id?: string;
  apiUrl: string;
  apiKey: string;
  enabled: boolean;
  /** How many naira one unit of the provider's currency is worth (their prices are usually in USD) */
  rateToNgn: number;
  /** Your profit on top of the provider's price, in percent */
  markupPercent: number;
  /** Provider service ids you have switched off */
  hidden: string[];
  /** Exact customer price per 1,000 for single services (naira). Replaces the automatic price. */
  overrides?: Record<string, number>;
}

export type BoostStatus = 'REVIEW' | 'PENDING' | 'IN_PROGRESS' | 'COMPLETED' | 'PARTIAL' | 'CANCELED';

export interface BoostOrder {
  id: string;
  orderNo: string;
  serverId: string;
  userId: string;
  customerName: string;
  customerEmail: string;
  serviceId: string;
  serviceName: string;
  category: string;
  link: string;
  quantity: number;
  /** What the customer paid, in naira */
  charge: number;
  /** What the provider charges us for the whole order, in naira */
  cost: number;
  providerOrderId: string;
  status: BoostStatus;
  startCount: number | null;
  remains: number | null;
  refillable: boolean;
  cancelable: boolean;
  refillId: string;
  lastRefillAt: number;
  cancelRequested: boolean;
  refunded: boolean;
  refundAmount: number;
  note: string;
  createdAt: number;
  updatedAt: number;
}

/** One marketplace source: a reseller API ("mk1", "mk2", "mk3") or your own stock ("manual"). */
export interface MarketSourceConfig {
  /** Set when the config is read (mk1, mk2, mk3) so the price manager knows which source it is pricing. */
  id?: string;
  /** Shown to customers, for example "Marketplace 1" */
  label: string;
  apiUrl: string;
  apiKey: string;
  enabled: boolean;
  /** Your profit: price x (1 + percent/100) + fixed naira */
  markupPercent: number;
  markupFixed: number;
  /** Provider product ids you have switched off */
  hidden: string[];
  /** Your own selling price for single products, by provider product id */
  overrides: Record<string, number>;
  /** Flat naira markup per category; replaces the normal profit for that category */
  categoryMarkup?: Record<string, number>;
}

/** A product you stock yourself and fill from the admin panel. */
export interface MarketProduct {
  id: string;
  name: string;
  description: string;
  category: string;
  price: number;
  /** What one item costs you (optional, used for profit reports) */
  costPrice: number;
  isActive: boolean;
  createdAt: number;
}
export interface MarketStockItem {
  id: string;
  productId: string;
  content: string;
  createdAt: number;
  soldAt: number | null;
  orderId: string;
}

/** Saved copy of one provider's catalog, so the Marketplace opens instantly without waiting for the provider. */
export interface MarketCatalogSnapshot { id: string; at: number; items: { id: string; name: string; category: string; price: number; stock: number | null; inStock: boolean }[]; }

/** One record type for everything bought through SMS-Cool: temporary numbers, temp emails and rentals. */
export interface SmsOrder {
  id: string;
  kind: 'number' | 'email' | 'rental' | 'perservice';
  userId: string;
  ref: string;                 // the customer's purchase reference, so a double tap can never buy twice
  price: number;               // what the customer paid (₦)
  providerCost: number;        // what the provider charged (US$)
  status: string;
  debited: boolean;
  refunded: boolean;
  lastError: string;
  createdAt: number;
  updatedAt: number;
  // numbers
  server?: number; supplierOrderId?: string; countryCode?: string; countryName?: string; serviceId?: string; serviceName?: string;
  phone?: string; sms?: string | null; resends?: number; expiresAt?: number | null; cancelAvailableAt?: number | null;
  // emails
  emailId?: string; email?: string; code?: string | null; domain?: string; site?: string;
  // rentals
  provider?: number; supplierId?: string; durationHours?: number; durationPreset?: string; smsCount?: number;
  renewals?: { price: number; hours: number; at: number }[];
}

/** Airtime, data and cable TV bought through VTUGATE. */
export interface VtuOrder {
  id: string;
  userId: string;
  kind: 'airtime' | 'data' | 'cable';
  target: string;              // phone number or smartcard number
  label: string;
  charged: number;             // what the customer paid (₦)
  cost: number;                // what the provider charges us (₦)
  status: 'pending' | 'success' | 'failed' | 'review';
  ref: string;                 // purchase reference; also sent to the provider so it never buys twice
  providerRef: string;
  providerMessage: string;
  createdAt: number;
}

/** Telegram Tick: packages the admin sells, and the orders the admin completes by hand. */
export interface TickPackage { id: string; months: number; label: string; price: number; active: boolean; sortOrder: number; createdAt: number }
export interface TickOrder {
  id: string; ref: string; userId: string; userName: string; userEmail: string;
  username: string;            // the Telegram username to verify (no @)
  packageId: string; months: number; price: number;
  status: 'processing' | 'completed' | 'cancelled';
  adminNote: string; refunded: boolean; completedAt: number | null; createdAt: number; updatedAt: number;
}
/** A ready-made website the admin lists for sale. */
export interface WebsiteListing {
  id: string; title: string; description: string; price: number;
  customerPanelUrl: string; adminPanelUrl: string; demoNote: string; imageUrl: string;
  sold: boolean; published: boolean; sortOrder: number; createdAt: number; updatedAt: number;
}

export type MarketOrderStatus = 'DELIVERED' | 'REVIEW' | 'REFUNDED';
export interface MarketOrder {
  id: string;
  orderNo: string;
  /** mk1, mk2, mk3 or manual: tells you where the goods came from */
  sourceId: string;
  /** The source name as customers saw it on the day */
  sourceLabel: string;
  providerOrderId: string;
  productId: string;
  productName: string;
  category: string;
  userId: string;
  customerName: string;
  customerEmail: string;
  quantity: number;
  charge: number;
  cost: number;
  /** The accounts / keys the customer received */
  keys: string[];
  status: MarketOrderStatus;
  refunded: boolean;
  refundAmount: number;
  note: string;
  createdAt: number;
}

export type GatewayId = 'paystack' | 'flutterwave' | 'kora' | 'monnify';

export interface GatewayConfig {
  enabled?: boolean;
  /** Paystack / Flutterwave / Kora secret key, or Monnify secret key */
  secretKey?: string;
  publicKey?: string;
  /** Monnify API key */
  apiKey?: string;
  /** Monnify contract code */
  contractCode?: string;
  /** Monnify: use sandbox.monnify.com instead of api.monnify.com */
  sandbox?: boolean;
  /** Flutterwave "secret hash" / Paystack webhook signing secret (optional extra) */
  webhookSecret?: string;
  minAmount?: number;
}

/** One online (card / bank transfer) payment made through a gateway. The id is also the reference sent to the gateway. */
export interface GatewayPayment {
  id: string;
  userId: string;
  provider: GatewayId;
  amount: number;
  currency: 'NGN';
  status: 'PENDING' | 'SUCCESS' | 'FAILED';
  checkoutUrl?: string;
  /** Gateway's own reference, when it has one (Monnify transactionReference) */
  providerRef?: string;
  amountPaid?: number;
  failureReason?: string;
  createdAt: number;
  updatedAt: number;
  creditedAt?: number | null;
}

export interface PaymentMethod {
  id: string;
  title: string;
  type: 'BANK' | 'CRYPTO' | 'MOBILE_MONEY';
  bankName: string;
  accountName: string;
  accountNumber: string;
  instructions: string;
  isActive: boolean;
  sortOrder: number;
}

export interface UserNotification {
  id: string;
  userId: string;
  title: string;
  message: string;
  type: 'OTP_RECEIVED' | 'PURCHASE_SUCCESS' | 'FUNDING_APPROVED' | 'FUNDING_REJECTED' | 'REFUND_COMPLETED' | 'SYSTEM';
  read: boolean;
  createdAt: number;
}

/**
 * A record of an add-on service (rentals, temp email, airtime orders, Telegram Tick packages, websites for sale,
 * tutorials, chat messages ...). `type` says what it is. Everything lives in one collection so each add-on
 * needs no database changes. Records always have a unique `id`.
 */
export interface ExtraDoc {
  id: string;
  type: string;
  userId?: string;
  orderNo?: string;
  createdAt: number;
  updatedAt?: number;
  [field: string]: any;
}

export interface AdminSettings {
  otpSuite?: any;
  /** scrypt hash set from the admin panel; takes priority over the ADMIN_PASSWORD env var */
  adminPasswordHash: string;
  /** Online payment gateways (Paystack, Flutterwave, Kora, Monnify) */
  gateways?: Partial<Record<GatewayId, GatewayConfig>>;
  /** Two-step login (authenticator app) */
  adminTotpSecret?: string;
  adminTotpPending?: string;
  adminTotpEnabled?: boolean;
  /** Access key for the Telegram bot / other tools (only a hash is stored) */
  botApiKeyHash?: string;
  botKeyCreatedAt?: number;
  botKeyLastUsedAt?: number;
  /** Boosting providers, keyed by server id (boost1, boost2). Managed only through the Boosting admin tab. */
  boost?: Record<string, BoostServerConfig>;
  /** Settings for the add-on services (SMS-COOL, airtime, Telegram Tick, pop-up ...), keyed by name. Contains API keys: never sent to the browser. */
  extras?: Record<string, any>;
  /** Marketplace sources, keyed by source id. Managed only through the Marketplace admin tab. */
  market?: Record<string, MarketSourceConfig>;
  /** Brute-force protection for the admin login */
  adminFailedLogins?: number;
  adminLockedUntil?: number;
  grizzlyApiKey?: string;
  grizzlyEnabled?: boolean;
  usdToNgn?: number;
  currencySymbol: string;
  currencyRateToNgn: number;
  markupType: 'FIXED' | 'PERCENTAGE';
  markupValue: number;
  telegramBotToken: string;
  telegramChatId: string;
  telegramEnabled: boolean;
  supportTelegramBot: string;
  supportTelegramEnabled: boolean;
  supportWhatsappEnabled: boolean;
  whatsappNumber: string;
  whatsappSupportName: string;
  whatsappDefaultMessage: string;
  lastSyncTime: number;
  lastSyncStatus: 'OK' | 'ERROR' | 'NEVER';
  lastProviderError: string;
}

export interface DiagnosticsLog {
  id: string;
  timestamp: number;
  server: string;
  action: string;
  params: Record<string, any>;
  status: 'SUCCESS' | 'FAILED';
  statusCode?: number;
  responsePreview?: string;
  error?: string;
}

export interface DatabaseSchema {
  users: User[];
  orders: Order[];
  fundingRequests: FundingRequest[];
  transactions: Transaction[];
  paymentMethods: PaymentMethod[];
  notifications: UserNotification[];
  adminSettings: AdminSettings;
  diagnosticsLogs: DiagnosticsLog[];
  auditLogs: AuditLog[];
  gatewayPayments: GatewayPayment[];
  products: Product[];
  productPurchases: ProductPurchase[];
  boostOrders: BoostOrder[];
  marketProducts: MarketProduct[];
  marketStock: MarketStockItem[];
  marketOrders: MarketOrder[];
  extras: ExtraDoc[];
  marketCatalog: MarketCatalogSnapshot[];
  smsOrders: SmsOrder[];
  vtuOrders: VtuOrder[];
  tickPackages: TickPackage[];
  tickOrders: TickOrder[];
  websites: WebsiteListing[];
}

const DB_DIR = path.join(process.cwd(), 'data');
const DB_FILE = path.join(DB_DIR, 'local-dev.json');

const DEFAULT_SETTINGS: AdminSettings = {
  adminPasswordHash: '',
  grizzlyApiKey: process.env.GRIZZLY_API_KEY || '',
  grizzlyEnabled: true,
  usdToNgn: 1600,
  currencySymbol: '₦',
  currencyRateToNgn: 1, // multiplier if API prices are already NGN or need conversion
  markupType: 'FIXED',
  markupValue: 50, // default +₦50 markup
  telegramBotToken: process.env.TELEGRAM_BOT_TOKEN || '',
  telegramChatId: process.env.TELEGRAM_CHAT_ID || '',
  telegramEnabled: false,
  supportTelegramBot: process.env.SUPPORT_TELEGRAM_BOT || '',
  supportTelegramEnabled: true,
  supportWhatsappEnabled: true,
  whatsappNumber: '+2348000000000',
  whatsappSupportName: 'Support Desk',
  whatsappDefaultMessage: 'Hello, I need assistance with my account.',
  lastSyncTime: 0,
  lastSyncStatus: 'NEVER',
  lastProviderError: ''
};

export interface AuditLog {
  id: string;
  timestamp: number;
  actor: string;
  action: string;
  targetType?: string;
  targetId?: string;
  targetLabel?: string;
  details?: string;
  ip?: string;
}

// No placeholder bank accounts: add real payment methods from the admin panel.
const DEFAULT_PAYMENT_METHODS: PaymentMethod[] = [];

type CollectionName =
  | 'users' | 'orders' | 'fundingRequests' | 'transactions'
  | 'paymentMethods' | 'notifications' | 'diagnosticsLogs' | 'auditLogs' | 'gatewayPayments' | 'products' | 'productPurchases' | 'boostOrders' | 'marketProducts' | 'marketStock' | 'marketOrders' | 'marketCatalog' | 'smsOrders' | 'vtuOrders' | 'tickPackages' | 'tickOrders' | 'websites' | 'extras';

const COLLECTIONS: CollectionName[] = [
  'users', 'orders', 'fundingRequests', 'transactions',
  'paymentMethods', 'notifications', 'diagnosticsLogs', 'auditLogs', 'gatewayPayments', 'products', 'productPurchases', 'boostOrders', 'marketProducts', 'marketStock', 'marketOrders', 'marketCatalog', 'smsOrders', 'vtuOrders', 'tickPackages', 'tickOrders', 'websites', 'extras'
];
const KEY_PREFIX = process.env.REDIS_KEY_PREFIX || 'mn';
const SETTINGS_KEY = `${KEY_PREFIX}:settings`;
const collKey = (name: CollectionName) => `${KEY_PREFIX}:${name}`;

/**
 * Data lives in memory for fast synchronous reads and is written through to
 * Upstash Redis (one hash per collection, one field per record). Only records
 * that changed are written. Without Upstash credentials it falls back to a local
 * JSON file, which is for development only.
 *
 * Run a single server instance, because the in-memory copy is the source of truth.
 */
class Database {
  private data: DatabaseSchema = {
    users: [],
    orders: [],
    fundingRequests: [],
    transactions: [],
    paymentMethods: [],
    notifications: [],
    adminSettings: { ...DEFAULT_SETTINGS },
    diagnosticsLogs: [],
    auditLogs: [],
    gatewayPayments: [],
    products: [],
    productPurchases: [],
    boostOrders: [],
    marketProducts: [],
    marketStock: [],
    marketCatalog: [],
    marketOrders: [],
    smsOrders: [],
    vtuOrders: [],
    tickPackages: [],
    tickOrders: [],
    websites: [],
    extras: []
  };
  private saveTimeout: NodeJS.Timeout | null = null;
  private flushing: Promise<void> | null = null;
  private dirty = false;
  private lastSaved: Record<string, Map<string, string>> = {};
  private lastSettings = '';
  public mode: 'upstash' | 'file' = upstashConfigured() ? 'upstash' : 'file';

  // ---- MongoDB live backup (Upstash stays the main database)
  private mirrored: Record<string, Map<string, string>> | null = null; // what MongoDB holds: record id -> fingerprint
  private mirroredSettings = '';
  private mirrorBusy = false;
  private mirrorAgain = false;
  private mirrorPromise: Promise<void> | null = null;

  /** Must be awaited once before the server starts handling requests. */
  public async init(): Promise<void> {
    if (this.mode === 'upstash') {
      await this.loadFromUpstash();
    } else {
      console.warn('[db] UPSTASH_REDIS_REST_URL / TOKEN not set. Using local JSON file (development only, data is lost on redeploy).');
      this.loadFromFile();
    }
    if (this.data.paymentMethods.length === 0 && DEFAULT_PAYMENT_METHODS.length > 0) {
      this.data.paymentMethods = [...DEFAULT_PAYMENT_METHODS];
    }
    this.backfillOrderNumbers();
    if (mongoConfigured()) {
      if (String(process.env.MONGO_RESTORE || '').toLowerCase() === 'true') await this.restoreFromMongo();
      this.kickMirror();
      // If MongoDB was unreachable, try again every minute until it works.
      setInterval(() => { if (mongoState().lastError) this.kickMirror(); }, 60_000).unref();
    }
  }

  /** Gives every purchase a short order number. Older orders get one too, oldest first. */
  private backfillOrderNumbers() {
    const missing = this.data.orders.filter(o => !o.orderNo).sort((a, b) => a.createdAt - b.createdAt);
    if (missing.length === 0) return;
    for (const o of missing) o.orderNo = this.newOrderNo();
    this.save();
    console.log(`[db] Added order numbers to ${missing.length} existing orders`);
  }

  /** A short unique order number such as MN-7K3Q9X (no look-alike characters). */
  public newOrderNo(): string {
    const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    const taken = new Set<string | undefined>([...this.data.orders.map(o => o.orderNo), ...this.data.productPurchases.map(p => p.orderNo), ...this.data.boostOrders.map(b => b.orderNo), ...this.data.marketOrders.map(m => m.orderNo), ...this.data.extras.map(x => x.orderNo)]);
    for (;;) {
      let code = '';
      const bytes = crypto.randomBytes(6);
      for (let i = 0; i < 6; i++) code += alphabet[bytes[i] % alphabet.length];
      const no = `MN-${code}`;
      if (!taken.has(no)) return no;
    }
  }

  public getOrderByNo(no: string): Order | undefined {
    const q = no.trim().toUpperCase().replace(/^#/, '');
    return this.data.orders.find(o => (o.orderNo || '').toUpperCase() === q || (o.orderNo || '').toUpperCase() === `MN-${q}`);
  }

  // ---- Marketplace
  public getMarketProducts(): MarketProduct[] { return [...this.data.marketProducts].sort((a, b) => b.createdAt - a.createdAt); }
  public getMarketProductById(id: string): MarketProduct | undefined { return this.data.marketProducts.find(p => p.id === id); }
  public addMarketProduct(p: MarketProduct) { this.data.marketProducts.push(p); this.save(); }
  public updateMarketProduct(id: string, u: Partial<MarketProduct>): MarketProduct | undefined {
    const p = this.getMarketProductById(id); if (!p) return undefined; Object.assign(p, u); this.save(); return p;
  }
  public deleteMarketProduct(id: string) {
    this.data.marketProducts = this.data.marketProducts.filter(p => p.id !== id);
    this.data.marketStock = this.data.marketStock.filter(i => i.productId !== id || i.soldAt);
    this.save();
  }
  public getMarketCatalog(id: string): MarketCatalogSnapshot | undefined { return (this.data.marketCatalog || []).find(c => c.id === id); }
  public saveMarketCatalog(snap: MarketCatalogSnapshot) {
    const list = this.data.marketCatalog || (this.data.marketCatalog = []);
    const i = list.findIndex(c => c.id === snap.id);
    if (i >= 0) list[i] = snap; else list.push(snap);
    this.save();
  }
  public getMarketStock(productId: string): MarketStockItem[] { return this.data.marketStock.filter(i => i.productId === productId); }
  public addMarketStock(items: MarketStockItem[]) { this.data.marketStock.push(...items); this.save(); }
  public deleteMarketStockItem(id: string): boolean {
    const i = this.data.marketStock.findIndex(x => x.id === id && !x.soldAt);
    if (i === -1) return false;
    this.data.marketStock.splice(i, 1); this.save(); return true;
  }
  /** Takes the oldest unsold items for an order. Nothing waits in here, so one item can never be sold twice. */
  public takeMarketStock(productId: string, qty: number, orderId: string): MarketStockItem[] | null {
    const free = this.data.marketStock.filter(i => i.productId === productId && !i.soldAt).sort((a, b) => a.createdAt - b.createdAt).slice(0, qty);
    if (free.length < qty) return null;
    const now = Date.now();
    for (const i of free) { i.soldAt = now; i.orderId = orderId; }
    this.save();
    return free;
  }
  public getMarketOrders(): MarketOrder[] { return [...this.data.marketOrders].sort((a, b) => b.createdAt - a.createdAt); }
  public getMarketOrderById(id: string): MarketOrder | undefined { return this.data.marketOrders.find(o => o.id === id); }
  public getMarketOrderByNo(no: string): MarketOrder | undefined {
    const q = no.trim().toUpperCase().replace(/^#/, '');
    return this.data.marketOrders.find(o => o.orderNo.toUpperCase() === q || o.orderNo.toUpperCase() === `MN-${q}`);
  }
  public getMarketOrdersByUser(userId: string): MarketOrder[] { return this.data.marketOrders.filter(o => o.userId === userId).sort((a, b) => b.createdAt - a.createdAt); }
  public addMarketOrder(o: MarketOrder) { this.data.marketOrders.push(o); this.save(); }

  // ---- Telegram Tick
  public getTickPackages(): TickPackage[] { return [...this.data.tickPackages].sort((a, b) => a.sortOrder - b.sortOrder || a.months - b.months); }
  public getTickPackageById(id: string) { return this.data.tickPackages.find(p => p.id === id); }
  public addTickPackage(p: TickPackage) { this.data.tickPackages.push(p); this.save(); }
  public updateTickPackage(id: string, patch: Partial<TickPackage>) { const p = this.data.tickPackages.find(x => x.id === id); if (!p) return undefined; Object.assign(p, patch); this.save(); return p; }
  public deleteTickPackage(id: string) { const n = this.data.tickPackages.length; this.data.tickPackages = this.data.tickPackages.filter(p => p.id !== id); if (this.data.tickPackages.length !== n) this.save(); return this.data.tickPackages.length !== n; }
  public getTickOrders(): TickOrder[] { return [...this.data.tickOrders].sort((a, b) => b.createdAt - a.createdAt); }
  public getTickOrderById(id: string) { return this.data.tickOrders.find(o => o.id === id); }
  public getTickOrdersByUser(userId: string) { return this.data.tickOrders.filter(o => o.userId === userId).sort((a, b) => b.createdAt - a.createdAt); }
  public addTickOrder(o: TickOrder) { this.data.tickOrders.push(o); this.save(); }
  public updateTickOrder(id: string, patch: Partial<TickOrder>) { const o = this.data.tickOrders.find(x => x.id === id); if (!o) return undefined; Object.assign(o, patch, { updatedAt: Date.now() }); this.save(); return o; }

  // ---- Websites for sale
  public getWebsites(): WebsiteListing[] { return [...this.data.websites].sort((a, b) => a.sortOrder - b.sortOrder || b.createdAt - a.createdAt); }
  public getWebsiteById(id: string) { return this.data.websites.find(w => w.id === id); }
  public addWebsite(w: WebsiteListing) { this.data.websites.push(w); this.save(); }
  public updateWebsite(id: string, patch: Partial<WebsiteListing>) { const w = this.data.websites.find(x => x.id === id); if (!w) return undefined; Object.assign(w, patch, { updatedAt: Date.now() }); this.save(); return w; }
  public deleteWebsite(id: string) { const n = this.data.websites.length; this.data.websites = this.data.websites.filter(w => w.id !== id); if (this.data.websites.length !== n) this.save(); return this.data.websites.length !== n; }

  // ---- VTU orders (airtime, data, cable TV)
  public getVtuOrders(): VtuOrder[] { return [...this.data.vtuOrders].sort((a, b) => b.createdAt - a.createdAt); }
  public getVtuOrderById(id: string): VtuOrder | undefined { return this.data.vtuOrders.find(o => o.id === id); }
  public getVtuOrderByRef(ref: string): VtuOrder | undefined { return this.data.vtuOrders.find(o => o.ref === ref); }
  public getVtuOrdersByUser(userId: string): VtuOrder[] { return this.data.vtuOrders.filter(o => o.userId === userId).sort((a, b) => b.createdAt - a.createdAt); }
  public addVtuOrder(o: VtuOrder) { this.data.vtuOrders.push(o); this.save(); }
  public updateVtuOrder(id: string, patch: Partial<VtuOrder>) { const o = this.data.vtuOrders.find(x => x.id === id); if (!o) return; Object.assign(o, patch); this.save(); }

  // ---- SMS-Cool orders (numbers, emails, rentals)
  public getSmsOrders(): SmsOrder[] { return [...this.data.smsOrders].sort((a, b) => b.createdAt - a.createdAt); }
  public getSmsOrderById(id: string): SmsOrder | undefined { return this.data.smsOrders.find(o => o.id === id); }
  public getSmsOrderByRef(ref: string): SmsOrder | undefined { return this.data.smsOrders.find(o => o.ref === ref); }
  public getSmsOrdersByUser(userId: string): SmsOrder[] { return this.data.smsOrders.filter(o => o.userId === userId).sort((a, b) => b.createdAt - a.createdAt); }
  public addSmsOrder(o: SmsOrder) { this.data.smsOrders.push(o); this.save(); }
  public updateSmsOrder(id: string, patch: Partial<SmsOrder>) {
    const o = this.data.smsOrders.find(x => x.id === id); if (!o) return;
    Object.assign(o, patch, { updatedAt: Date.now() }); this.save();
  }
  public updateMarketOrder(id: string, u: Partial<MarketOrder>): MarketOrder | undefined {
    const o = this.getMarketOrderById(id); if (!o) return undefined; Object.assign(o, u); this.save(); return o;
  }

  // ---- Boosting
  public getBoostOrders(): BoostOrder[] { return [...this.data.boostOrders].sort((a, b) => b.createdAt - a.createdAt); }
  public getBoostOrderById(id: string): BoostOrder | undefined { return this.data.boostOrders.find(o => o.id === id); }
  public getBoostOrderByNo(no: string): BoostOrder | undefined {
    const q = no.trim().toUpperCase().replace(/^#/, '');
    return this.data.boostOrders.find(o => o.orderNo.toUpperCase() === q || o.orderNo.toUpperCase() === `MN-${q}`);
  }
  public getBoostOrdersByUser(userId: string): BoostOrder[] { return this.data.boostOrders.filter(o => o.userId === userId).sort((a, b) => b.createdAt - a.createdAt); }
  public addBoostOrder(o: BoostOrder) { this.data.boostOrders.push(o); this.save(); }
  public updateBoostOrder(id: string, updates: Partial<BoostOrder>): BoostOrder | undefined {
    const o = this.getBoostOrderById(id);
    if (!o) return undefined;
    Object.assign(o, updates, { updatedAt: Date.now() });
    this.save();
    return o;
  }

  // ---- Add-on records (see ExtraDoc)
  public extraList<T extends ExtraDoc = ExtraDoc>(type: string, userId?: string): T[] {
    // Newest first. Records made in the same millisecond keep the order they were added in (latest added = first).
    return this.data.extras.map((x, i) => ({ x, i })).filter(({ x }) => x.type === type && (userId === undefined || x.userId === userId)).sort((a, b) => b.x.createdAt - a.x.createdAt || b.i - a.i).map(({ x }) => x) as T[];
  }
  public extraGet<T extends ExtraDoc = ExtraDoc>(id: string): T | undefined { return this.data.extras.find(x => x.id === id) as T | undefined; }
  public extraAdd<T extends ExtraDoc>(doc: T): T { this.data.extras.push(doc); this.save(); return doc; }
  public extraUpdate<T extends ExtraDoc = ExtraDoc>(id: string, updates: Partial<T>): T | undefined {
    const d = this.extraGet<T>(id);
    if (!d) return undefined;
    Object.assign(d, updates, { updatedAt: Date.now() });
    this.save();
    return d;
  }
  /** Atomically claims one activation code and debits the wallet in the single-process database writer. */
  public activationPurchaseAtomic(input: { userId: string; packageId: string; codeId: string; purchase: ExtraDoc; transaction: Transaction }): { ok: boolean; error?: string; balance?: number } {
    const user = this.data.users.find(u => u.id === input.userId);
    const pkg = this.data.extras.find(x => x.id === input.packageId && x.type === 'activation_package' && x.status === 'active');
    const code = this.data.extras.find(x => x.id === input.codeId && x.type === 'activation_code' && x.packageId === input.packageId && x.status === 'available');
    if (!user || !pkg || !code) return { ok: false, error: 'This package is no longer available. Please refresh and try again.' };
    if (user.isRestricted) return { ok: false, error: 'Your account is restricted and cannot buy right now.' };
    if (Number(user.balance) < Number(input.transaction.amount)) return { ok: false, error: 'Insufficient wallet balance.' };
    const now = Date.now();
    user.balance = Number(user.balance) - Number(input.transaction.amount);
    code.status = 'sold'; code.soldAt = now; code.soldTo = user.id; code.purchaseId = input.purchase.id;
    code.updatedAt = now;
    this.data.extras.push(input.purchase);
    this.data.transactions.push(input.transaction);
    this.emitTransaction(input.transaction);
    this.save();
    return { ok: true, balance: user.balance };
  }

  public extraRemove(id: string): boolean {
    const n = this.data.extras.length;
    this.data.extras = this.data.extras.filter(x => x.id !== id);
    if (this.data.extras.length !== n) { this.save(); return true; }
    return false;
  }
  public getExtraConfig<T = any>(name: string, defaults: T): T { return { ...defaults, ...((this.data.adminSettings.extras || {})[name] || {}) }; }
  public setExtraConfig(name: string, patch: Record<string, any>) {
    const all = this.data.adminSettings.extras || (this.data.adminSettings.extras = {});
    all[name] = { ...(all[name] || {}), ...patch };
    this.save();
    return all[name];
  }

  // ---- Shop: working pictures and tools
  public getProducts(category?: Product['category']): Product[] {
    return this.data.products.filter(p => !category || p.category === category).sort((a, b) => a.sortOrder - b.sortOrder || b.createdAt - a.createdAt);
  }
  public getProductById(id: string): Product | undefined { return this.data.products.find(p => p.id === id); }
  public addProduct(p: Product) { this.data.products.push(p); this.save(); }
  public updateProduct(id: string, updates: Partial<Product>): Product | undefined {
    const p = this.getProductById(id);
    if (!p) return undefined;
    Object.assign(p, updates, { updatedAt: Date.now() });
    this.save();
    return p;
  }
  public deleteProduct(id: string): boolean {
    const i = this.data.products.findIndex(p => p.id === id);
    if (i === -1) return false;
    this.data.products.splice(i, 1);
    this.save();
    return true;
  }
  public getProductPurchases(): ProductPurchase[] { return [...this.data.productPurchases].sort((a, b) => b.createdAt - a.createdAt); }
  public getProductPurchaseById(id: string): ProductPurchase | undefined { return this.data.productPurchases.find(p => p.id === id); }
  public getProductPurchaseByNo(no: string): ProductPurchase | undefined {
    const q = no.trim().toUpperCase().replace(/^#/, '');
    return this.data.productPurchases.find(p => p.orderNo.toUpperCase() === q || p.orderNo.toUpperCase() === `MN-${q}`);
  }
  public getProductPurchasesByUser(userId: string): ProductPurchase[] {
    return this.data.productPurchases.filter(p => p.userId === userId).sort((a, b) => b.createdAt - a.createdAt);
  }
  /** Purchases that still count against the stock limit (refunded ones free their place) */
  public countActivePurchases(productId: string): number {
    return this.data.productPurchases.filter(p => p.productId === productId && !p.refunded).length;
  }
  public addProductPurchase(p: ProductPurchase) { this.data.productPurchases.push(p); this.save(); }
  public updateProductPurchase(id: string, updates: Partial<ProductPurchase>): ProductPurchase | undefined {
    const p = this.getProductPurchaseById(id);
    if (!p) return undefined;
    Object.assign(p, updates);
    this.save();
    return p;
  }

  private async loadFromUpstash() {
    const cmds: (string | number)[][] = COLLECTIONS.map(c => ['HGETALL', collKey(c)]);
    cmds.push(['GET', SETTINGS_KEY]);
    const results = await upstashPipeline(cmds);

    COLLECTIONS.forEach((name, i) => {
      const flat: string[] = results[i] || [];
      const map = new Map<string, string>();
      const list: any[] = [];
      for (let k = 0; k + 1 < flat.length; k += 2) {
        map.set(flat[k], flat[k + 1]);
        try { list.push(JSON.parse(flat[k + 1])); } catch { /* skip corrupt record */ }
      }
      this.lastSaved[name] = map;
      (this.data as any)[name] = list;
    });

    const rawSettings = results[COLLECTIONS.length];
    if (rawSettings) {
      try { this.data.adminSettings = { ...DEFAULT_SETTINGS, ...JSON.parse(rawSettings) }; } catch { /* keep defaults */ }
      this.lastSettings = rawSettings;
    }
    console.log(`[db] Loaded from Upstash: ${this.data.users.length} users, ${this.data.orders.length} orders`);
  }

  private loadFromFile() {
    try {
      if (fs.existsSync(DB_FILE)) {
        const parsed = JSON.parse(fs.readFileSync(DB_FILE, 'utf-8'));
        for (const c of COLLECTIONS) (this.data as any)[c] = parsed[c] || [];
        this.data.adminSettings = { ...DEFAULT_SETTINGS, ...(parsed.adminSettings || {}) };
      }
    } catch (e) {
      console.error('[db] Failed to read local db file, starting empty:', e);
    }
  }

  private async persist() {
    await this.persistPrimary();
    this.kickMirror();
  }

  private async persistPrimary() {
    if (this.mode === 'file') {
      try {
        if (!fs.existsSync(DB_DIR)) fs.mkdirSync(DB_DIR, { recursive: true });
        fs.writeFileSync(DB_FILE, JSON.stringify(this.data, null, 2), 'utf-8');
      } catch (e) {
        console.error('[db] Failed to write local db file:', e);
      }
      return;
    }

    const cmds: (string | number)[][] = [];
    const commit: Array<() => void> = [];

    for (const name of COLLECTIONS) {
      const prev = this.lastSaved[name] || new Map<string, string>();
      const next = new Map<string, string>();
      for (const rec of (this.data as any)[name] as Array<{ id: string }>) {
        next.set(rec.id, JSON.stringify(rec));
      }
      const changed: string[] = [];
      next.forEach((json, id) => {
        if (prev.get(id) !== json) changed.push(id, json);
      });
      const removed: string[] = [];
      prev.forEach((_json, id) => { if (!next.has(id)) removed.push(id); });

      for (let i = 0; i < changed.length; i += 200) {
        cmds.push(['HSET', collKey(name), ...changed.slice(i, i + 200)]);
      }
      for (let i = 0; i < removed.length; i += 200) {
        cmds.push(['HDEL', collKey(name), ...removed.slice(i, i + 200)]);
      }
      commit.push(() => { this.lastSaved[name] = next; });
    }

    const settingsJson = JSON.stringify(this.data.adminSettings);
    if (settingsJson !== this.lastSettings) {
      cmds.push(['SET', SETTINGS_KEY, settingsJson]);
      commit.push(() => { this.lastSettings = settingsJson; });
    }

    if (cmds.length === 0) return;
    for (let i = 0; i < cmds.length; i += 400) {
      await upstashPipeline(cmds.slice(i, i + 400));
    }
    commit.forEach(fn => fn());
  }

  // ---------------------------------------------------------------- MongoDB live backup
  private fingerprint(json: string): string { return crypto.createHash('sha1').update(json).digest('hex'); }

  /** Copies whatever changed since the last copy to MongoDB. Runs in the background and never blocks or breaks a save. */
  private kickMirror() {
    if (!mongoConfigured()) return;
    if (this.mirrorBusy) { this.mirrorAgain = true; return; }
    this.mirrorBusy = true;
    this.mirrorPromise = this.mirrorNow()
      .catch(e => mongoNoteError(e))
      .finally(() => {
        this.mirrorBusy = false;
        if (this.mirrorAgain) { this.mirrorAgain = false; this.kickMirror(); }
      });
  }

  private async mirrorNow(): Promise<void> {
    if (!this.mirrored) {
      this.mirrored = await mongoSeed(COLLECTIONS);
      this.mirroredSettings = await mongoSettingsHash();
    }
    const ops: MongoOp[] = [];
    const next: Record<string, Map<string, string>> = {};
    let total = 0;
    for (const name of COLLECTIONS) {
      const prev = this.mirrored[name] || new Map<string, string>();
      const cur = new Map<string, string>();
      const upserts: MongoOp['upserts'] = [];
      for (const rec of (this.data as any)[name] as Array<{ id: string }>) {
        if (!rec || !rec.id) continue;
        const json = JSON.stringify(rec);
        const hash = this.fingerprint(json);
        cur.set(rec.id, hash);
        if (prev.get(rec.id) !== hash) upserts.push({ id: rec.id, hash, json });
      }
      const deletes: string[] = [];
      prev.forEach((_h, id) => { if (!cur.has(id)) deletes.push(id); });
      if (upserts.length || deletes.length) ops.push({ name, upserts, deletes });
      next[name] = cur; total += cur.size;
    }
    const sJson = JSON.stringify(this.data.adminSettings);
    const sHash = this.fingerprint(sJson);
    await mongoWrite(ops, sHash !== this.mirroredSettings ? { hash: sHash, json: sJson } : undefined);
    this.mirrored = next; this.mirroredSettings = sHash;
    mongoNoteSync(total);
  }

  /** Admin button: copy everything again and wait until it is done (throws if MongoDB cannot be reached). */
  public async syncMongoNow(): Promise<void> {
    if (!mongoConfigured()) throw new Error('MongoDB is not set up.');
    await this.flush();
    if (this.mirrorPromise) await this.mirrorPromise.catch(() => {});
    this.mirrored = null; // forget what we think MongoDB has, then compare for real
    this.mirrorBusy = true;
    try { await this.mirrorNow(); } catch (e) { mongoNoteError(e); throw e; } finally { this.mirrorBusy = false; }
    if (this.mirrorAgain) { this.mirrorAgain = false; this.kickMirror(); }
  }

  /** One-time recovery: make the main database match the MongoDB copy. Switch on with MONGO_RESTORE=true, then remove it. */
  private async restoreFromMongo(): Promise<void> {
    try {
      const back = await mongoReadAll(COLLECTIONS);
      const records = COLLECTIONS.reduce((n, c) => n + (back.collections[c]?.length || 0), 0);
      if (records === 0) { console.warn('[mongo] MONGO_RESTORE is on, but MongoDB has no records. Nothing was restored.'); return; }
      for (const c of COLLECTIONS) (this.data as any)[c] = back.collections[c] || [];
      if (back.settings) this.data.adminSettings = { ...DEFAULT_SETTINGS, ...back.settings };
      console.warn(`[mongo] RESTORED ${records} records from MongoDB into the main database. Remove MONGO_RESTORE from your environment now.`);
      this.save();
    } catch (e) {
      mongoNoteError(e);
      console.error('[mongo] Restore failed. The site keeps using the main database as it is.');
    }
  }

  public databaseStatus() {
    const m = mongoState();
    return {
      main: { type: this.mode, label: this.mode === 'upstash' ? 'Upstash Redis' : 'Local file (testing only)' },
      records: COLLECTIONS.reduce((n, c) => n + (((this.data as any)[c] as unknown[]) || []).length, 0),
      mongo: { configured: mongoConfigured(), connected: m.connected, lastSyncAt: m.lastSyncAt, lastError: m.lastError, mirroredRecords: m.mirroredRecords }
    };
  }

  /** Writes any pending changes now. Safe to call repeatedly. */
  public async flush(): Promise<void> {
    if (this.saveTimeout) {
      clearTimeout(this.saveTimeout);
      this.saveTimeout = null;
    }
    if (this.flushing) {
      this.dirty = true;
      await this.flushing;
      if (!this.dirty) return;
    }
    this.dirty = false;
    this.flushing = this.persist()
      .catch(e => {
        console.error('[db] Save failed, retrying shortly:', e);
        this.save();
      })
      .finally(() => { this.flushing = null; });
    await this.flushing;
  }

  public save() {
    if (this.saveTimeout) clearTimeout(this.saveTimeout);
    this.saveTimeout = setTimeout(() => {
      this.saveTimeout = null;
      void this.flush();
    }, 250);
  }

  // Users
  public getUsers(): User[] {
    return this.data.users;
  }

  public getUserById(id: string): User | undefined {
    return this.data.users.find(u => u.id === id);
  }

  public getUserByEmail(email: string): User | undefined {
    const normalized = email.trim().toLowerCase();
    return this.data.users.find(u => u.email.trim().toLowerCase() === normalized);
  }

  public getUserByPhone(phone: string): User | undefined {
    const clean = phone.replace(/[\s\-\+\(\)]/g, '');
    return this.data.users.find(u => u.phone.replace(/[\s\-\+\(\)]/g, '') === clean);
  }

  public addUser(user: User) {
    this.data.users.push(user);
    this.save();
  }

  public updateUser(id: string, updates: Partial<User>): User | undefined {
    const user = this.getUserById(id);
    if (!user) return undefined;
    Object.assign(user, updates);
    this.save();
    return user;
  }

  // Orders
  public getOrders(): Order[] {
    return this.data.orders;
  }

  public getOrderById(id: string): Order | undefined {
    return this.data.orders.find(o => o.id === id);
  }

  public getOrdersByUserId(userId: string): Order[] {
    return this.data.orders.filter(o => o.userId === userId).sort((a, b) => b.createdAt - a.createdAt);
  }

  public getActiveOrders(): Order[] {
    return this.data.orders.filter(o => o.status === 'WAITING_SMS');
  }

  public addOrder(order: Order) {
    this.data.orders.push(order);
    this.save();
  }

  public updateOrder(id: string, updates: Partial<Order>): Order | undefined {
    const order = this.getOrderById(id);
    if (!order) return undefined;
    Object.assign(order, updates);
    this.save();
    return order;
  }

  // Funding Requests
  public getFundingRequests(): FundingRequest[] {
    return this.data.fundingRequests.sort((a, b) => b.createdAt - a.createdAt);
  }

  public getFundingRequestById(id: string): FundingRequest | undefined {
    return this.data.fundingRequests.find(f => f.id === id);
  }

  public getFundingRequestsByUserId(userId: string): FundingRequest[] {
    return this.data.fundingRequests.filter(f => f.userId === userId).sort((a, b) => b.createdAt - a.createdAt);
  }

  public addFundingRequest(request: FundingRequest) {
    while (this.data.fundingRequests.some(f => f.id === request.id)) {
      request.id = `FUND-${Math.floor(10000 + Math.random() * 90000)}`;
    }
    this.data.fundingRequests.push(request);
    this.save();
  }

  public updateFundingRequest(id: string, updates: Partial<FundingRequest>): FundingRequest | undefined {
    const req = this.getFundingRequestById(id);
    if (!req) return undefined;
    Object.assign(req, updates);
    this.save();
    return req;
  }

  // Transactions
  public getTransactions(): Transaction[] {
    return this.data.transactions.sort((a, b) => b.createdAt - a.createdAt);
  }

  public getTransactionsByUserId(userId: string): Transaction[] {
    return this.data.transactions.filter(t => t.userId === userId).sort((a, b) => b.createdAt - a.createdAt);
  }

  public addTransaction(tx: Transaction) {
    this.data.transactions.push(tx);
    this.emitTransaction(tx);
    this.save();
  }

  /** Lets other modules (the partner program) react to every wallet transaction without touching each purchase flow. */
  private txListeners: Array<(tx: Transaction) => void> = [];
  public onTransaction(fn: (tx: Transaction) => void) { this.txListeners.push(fn); }
  private emitTransaction(tx: Transaction) {
    for (const fn of this.txListeners) { try { fn(tx); } catch (e) { console.error('[db] transaction listener failed:', e); } }
  }

  // Payment Methods
  public getPaymentMethods(activeOnly = false): PaymentMethod[] {
    let list = this.data.paymentMethods;
    if (activeOnly) {
      list = list.filter(pm => pm.isActive);
    }
    return [...list].sort((a, b) => a.sortOrder - b.sortOrder);
  }

  public getPaymentMethodById(id: string): PaymentMethod | undefined {
    return this.data.paymentMethods.find(pm => pm.id === id);
  }

  public addPaymentMethod(pm: PaymentMethod) {
    this.data.paymentMethods.push(pm);
    this.save();
  }

  public updatePaymentMethod(id: string, updates: Partial<PaymentMethod>): PaymentMethod | undefined {
    const pm = this.getPaymentMethodById(id);
    if (!pm) return undefined;
    Object.assign(pm, updates);
    this.save();
    return pm;
  }

  public deletePaymentMethod(id: string): boolean {
    const idx = this.data.paymentMethods.findIndex(pm => pm.id === id);
    if (idx !== -1) {
      this.data.paymentMethods.splice(idx, 1);
      this.save();
      return true;
    }
    return false;
  }

  // Notifications
  public getNotifications(userId: string): UserNotification[] {
    return this.data.notifications.filter(n => n.userId === userId).sort((a, b) => b.createdAt - a.createdAt);
  }

  public addNotification(notification: UserNotification) {
    if (this.data.notifications.some(n => n.id === notification.id)) {
      notification.id = `${notification.id}_${Math.random().toString(36).substring(2, 7)}`;
    }
    this.data.notifications.push(notification);
    // Keep max 500 notifications in db
    if (this.data.notifications.length > 500) {
      this.data.notifications = this.data.notifications.slice(-500);
    }
    this.save();
  }

  public markNotificationsRead(userId: string) {
    for (const n of this.data.notifications) {
      if (n.userId === userId) {
        n.read = true;
      }
    }
    this.save();
  }

  // Settings
  public getSettings(): AdminSettings {
    return this.data.adminSettings;
  }

  public updateSettings(updates: Partial<AdminSettings>): AdminSettings {
    Object.assign(this.data.adminSettings, updates);
    this.save();
    return this.data.adminSettings;
  }

  // Diagnostics logs
  public addGatewayPayment(p: GatewayPayment) {
    this.data.gatewayPayments.unshift(p);
    this.save();
  }
  public getGatewayPayment(id: string): GatewayPayment | undefined {
    return this.data.gatewayPayments.find(p => p.id === id);
  }
  public updateGatewayPayment(id: string, updates: Partial<GatewayPayment>): GatewayPayment | undefined {
    const p = this.getGatewayPayment(id);
    if (!p) return undefined;
    Object.assign(p, updates, { updatedAt: Date.now() });
    this.save();
    return p;
  }
  public getGatewayPaymentsByUser(userId: string): GatewayPayment[] {
    return this.data.gatewayPayments.filter(p => p.userId === userId).sort((a, b) => b.createdAt - a.createdAt);
  }
  public getAllGatewayPayments(limit = 100): GatewayPayment[] {
    return [...this.data.gatewayPayments].sort((a, b) => b.createdAt - a.createdAt).slice(0, limit);
  }

  public addAuditLog(log: Omit<AuditLog, 'id' | 'timestamp'>) {
    this.data.auditLogs.unshift({
      ...log,
      id: 'aud_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7),
      timestamp: Date.now()
    });
    if (this.data.auditLogs.length > 3000) this.data.auditLogs = this.data.auditLogs.slice(0, 3000);
    this.save();
  }

  public getAuditLogs(opts: { search?: string; limit?: number } = {}): AuditLog[] {
    const q = (opts.search || '').trim().toLowerCase();
    let list = [...this.data.auditLogs].sort((a, b) => b.timestamp - a.timestamp);
    if (q) {
      list = list.filter(l =>
        l.action.toLowerCase().includes(q) ||
        (l.targetLabel || '').toLowerCase().includes(q) ||
        (l.targetId || '').toLowerCase().includes(q) ||
        (l.details || '').toLowerCase().includes(q));
    }
    return list.slice(0, opts.limit || 200);
  }

  /** Everything needed to restore the site, for the admin "download backup" button. */
  public exportBackup() {
    const { adminPasswordHash: _a, adminTotpSecret: _t, adminTotpPending: _p, botApiKeyHash: _bk, boost: _bo, market: _mk, grizzlyApiKey: _gz, extras: _ex, smsCool: _smsc, vtu: _vtu, telegramBotToken: _tg, gateways: _g, ...settings } = this.data.adminSettings as any;
    return {
      exportedAt: Date.now(),
      users: this.data.users,
      orders: this.data.orders,
      fundingRequests: this.data.fundingRequests,
      transactions: this.data.transactions,
      paymentMethods: this.data.paymentMethods,
      notifications: this.data.notifications,
      auditLogs: this.data.auditLogs,
      gatewayPayments: this.data.gatewayPayments,
      products: this.data.products,
      productPurchases: this.data.productPurchases,
      boostOrders: this.data.boostOrders,
      marketProducts: this.data.marketProducts,
      marketStock: this.data.marketStock,
      marketOrders: this.data.marketOrders,
      smsOrders: this.data.smsOrders,
      vtuOrders: this.data.vtuOrders,
      tickPackages: this.data.tickPackages,
      tickOrders: this.data.tickOrders,
      websites: this.data.websites,
      extras: this.data.extras,
      settings
    };
  }

  public getDiagnosticsLogs(): DiagnosticsLog[] {
    return [...this.data.diagnosticsLogs].sort((a, b) => b.timestamp - a.timestamp).slice(0, 50);
  }

  public addDiagnosticsLog(log: DiagnosticsLog) {
    this.data.diagnosticsLogs.unshift(log);
    if (this.data.diagnosticsLogs.length > 100) {
      this.data.diagnosticsLogs = this.data.diagnosticsLogs.slice(0, 100);
    }
    this.save();
  }
}

export const db = new Database();
