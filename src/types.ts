export interface User {
  id: string;
  name: string;
  email: string;
  phone: string;
  role: 'customer' | 'admin';
  balance: number;
  isSuspended: boolean;
  createdAt: number;
  emailVerified?: boolean;
  avatarUrl?: string;
  hasPassword?: boolean;
  termsAcceptedAt?: number | null;
  isBanned?: boolean;
  banReason?: string;
  bannedAt?: number | null;
  isRestricted?: boolean;
  restrictReason?: string;
  restrictedAt?: number | null;
  adminNote?: string;
  lastLoginAt?: number | null;
  lastLoginIp?: string;
  lastActiveAt?: number | null;
  loginCount?: number;
  tempPasswordActive?: boolean;
  tempPasswordExpires?: number | null;
}

export interface CustomerDetails {
  user: User;
  summary: {
    totalOrders: number; completedOrders: number; cancelledOrders: number;
    totalSpent: number; totalRefunded: number; totalDeposited: number; pendingDeposits: number;
  };
  orders: Order[];
  transactions: Transaction[];
  funding: FundingRequest[];
}

export interface ServerOption {
  id: 'grizzly';
  name: string;
  type: 'USA_ONLY' | 'WORLDWIDE';
  description: string;
  enabled: boolean;
  badge: string;
}

export interface Country {
  id: string;
  code: string;
  name: string;
  flag: string;
  dialCode: string;
}

export interface ServiceItem {
  code: string;
  shortCode?: string;
  name: string;
  icon?: string;
  providerPrice: number;
  customerPrice: number;
  available: boolean;
  count: number;
}

export interface Order {
  id: string;
  /** Short purchase number such as MN-7K3Q9X */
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

export interface AdminStats {
  totalCustomers: number;
  activeCustomers: number;
  walletFundingTotal: number;
  pendingFundingCount: number;
  totalOrders: number;
  activeOrders: number;
  completedOrders: number;
  cancelledOrders: number;
  refundsTotal: number;
  grossRevenue: number;
  estimatedMarkupProfit: number;
  providerBalance: number;
  providerBalanceCurrency: string;
  providerStatus: 'CONNECTED' | 'DISCONNECTED';
}

export interface AdminSettings {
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
  supportTelegramEnabled?: boolean;
  supportWhatsappEnabled?: boolean;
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

export interface AuditEntry {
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

export interface AdminGateway {
  id: 'paystack' | 'flutterwave' | 'kora' | 'monnify';
  label: string;
  enabled: boolean;
  configured: boolean;
  secretKeyMask: string;
  publicKey: string;
  apiKey: string;
  contractCode: string;
  sandbox: boolean;
  webhookSecretMask: string;
  minAmount: number;
  webhookUrl: string;
}

export interface AdminGatewayPayment {
  id: string;
  userId: string;
  provider: string;
  providerLabel: string;
  amount: number;
  amountPaid?: number;
  status: 'PENDING' | 'SUCCESS' | 'FAILED';
  failureReason?: string;
  customerEmail: string;
  customerName: string;
  createdAt: number;
  creditedAt?: number | null;
}

export interface ReportRow { key: string; label: string; orders: number; sales: number; profit: number }
export interface AdminReport {
  period: { from: string; to: string; days: number };
  totals: { orders: number; grossSales: number; refunds: number; refundCount: number; netSales: number; orderProfit: number; netProfit: number; losses: number; avgOrderValue: number; successRate: number };
  orders: {
    completed: { count: number; revenue: number; providerCost: number; profit: number };
    expiredKept: { count: number; income: number };
    cancelled: { count: number };
    shop: { count: number; sales: number; profit: number; refundedCount: number };
    boost: { count: number; sales: number; profit: number };
    waiting: { count: number; amount: number };
  };
  losses: { belowCost: { count: number; amount: number }; freeCredits: number; debitsRecovered: number };
  deposits: { total: number; manual: { count: number; amount: number }; online: { count: number; amount: number }; pendingRequests: number };
  customers: { newSignups: number; buyers: number };
  daily: { date: string; orders: number; sales: number; refunds: number; profit: number; deposits: number }[];
  byService: ReportRow[];
  byServer: ReportRow[];
  byCountry: ReportRow[];
  topCustomers: { userId: string; name: string; email: string; orders: number; spent: number }[];
}
export interface OrderLookup {
  order: Order | null;
  purchase?: AdminProductPurchase;
  boostOrder?: AdminBoostOrder;
  marketOrder?: AdminMarketOrder;
  matches?: Order[];
  customer?: { id: string; name: string; email: string; balance: number; isSuspended: boolean; isBanned: boolean } | null;
  transactions?: Transaction[];
  profit?: number;
}

export type ShopCategory = 'picture' | 'tool';
/** What every customer can see about an item (no access details). */
export interface ShopProduct {
  id: string; category: ShopCategory; name: string; description: string; logoUrl: string; price: number;
  stockMode: 'limited' | 'unlimited'; remaining: number | null; soldOut: boolean; owned: boolean;
}
/** A bought item, including the access details and tutorial that only buyers get. */
export interface ShopPurchase {
  id: string; orderNo: string; productId: string; category: ShopCategory; name: string; logoUrl: string; description: string;
  price: number; createdAt: number; credentials: string; tutorialUrl: string; tutorialNote: string;
}
export interface AdminProduct {
  id: string; category: ShopCategory; name: string; description: string; logoUrl: string; price: number;
  stockMode: 'limited' | 'unlimited'; stockLimit: number; credentials: string; tutorialUrl: string; tutorialNote: string;
  isActive: boolean; sortOrder: number; createdAt: number; sold: number; remaining: number | null;
}
export interface AdminProductPurchase {
  id: string; orderNo: string; userId: string; customerName: string; customerEmail: string; productId: string; productName: string;
  productLogoUrl: string; category: ShopCategory; price: number; refunded: boolean; refundAmount: number; refundedAt: number | null; createdAt: number;
}

export type BoostStatus = 'REVIEW' | 'PENDING' | 'IN_PROGRESS' | 'COMPLETED' | 'PARTIAL' | 'CANCELED';
export interface BoostServerInfo { id: string; numeral: string; name: string; available: boolean }
export interface BoostService { id: string; name: string; per1000: number; min: number; max: number; refill: boolean; cancel: boolean }
export interface BoostCategory { category: string; services: BoostService[] }
export interface BoostOrderView {
  id: string; orderNo: string; serverId: string; serviceId: string; serviceName: string; category: string; link: string; quantity: number;
  charge: number; status: BoostStatus; startCount: number | null; remains: number | null; refillable: boolean; cancelable: boolean;
  canRefill: boolean; canCancel: boolean; refunded: boolean; refundAmount: number; createdAt: number; updatedAt: number;
}
export interface AdminBoostServer {
  id: string; numeral: string; name: string; apiUrl: string; keyConfigured: boolean; keyMasked: string; enabled: boolean;
  rateToNgn: number; markupPercent: number; hiddenCount: number; available: boolean;
}
export interface AdminBoostService {
  id: string; name: string; category: string; type: string; rate: number; min: number; max: number; refill: boolean; cancel: boolean;
  per1000: number; orderable: boolean; hidden: boolean; override?: number | null; cost1000?: number;
}
export interface AdminBoostOrder {
  id: string; orderNo: string; serverId: string; userId: string; customerName: string; customerEmail: string; serviceId: string; serviceName: string;
  category: string; link: string; quantity: number; charge: number; cost: number; providerOrderId: string; status: BoostStatus;
  startCount: number | null; remains: number | null; refunded: boolean; refundAmount: number; note: string; createdAt: number;
}

// ---- Marketplace
export interface MarketSourceInfo { id: string; label: string }
export interface MarketItemView { id: string; name: string; category: string; price: number; stock: number | null; inStock: boolean; description?: string }
export interface MarketCategoryView { category: string; products: MarketItemView[] }
export interface MarketOrderView { id: string; orderNo: string; sourceLabel: string; productName: string; category: string; quantity: number; charge: number; status: 'DELIVERED' | 'REVIEW' | 'REFUNDED'; keys: string[]; refunded: boolean; refundAmount: number; createdAt: number }
export interface AdminMarketSource { id: string; manual: boolean; defaultLabel: string; label: string; apiUrl: string; keyConfigured: boolean; keyMasked: string; enabled: boolean; markupPercent: number; markupFixed: number; hiddenCount: number; overrideCount: number; available: boolean }
export interface AdminMarketProviderItem { id: string; name: string; category: string; price: number; stock: number | null; inStock: boolean; sellPrice: number; hidden: boolean; override: number | null }
export interface AdminManualProduct { id: string; name: string; description: string; category: string; price: number; costPrice: number; isActive: boolean; createdAt: number; stock: number; sold: number }
export interface AdminManualStockItem { id: string; productId: string; content: string; createdAt: number; soldAt: number | null; orderId: string }
export interface AdminMarketOrder { id: string; orderNo: string; sourceId: string; sourceLabel: string; providerOrderId: string; productId: string; productName: string; category: string; userId: string; customerName: string; customerEmail: string; quantity: number; charge: number; cost: number; keys: string[]; status: 'DELIVERED' | 'REVIEW' | 'REFUNDED'; refunded: boolean; refundAmount: number; note: string; createdAt: number }
