import { promptDialog } from '../components/ui/Dialogs';
import { myPerks } from '../myPerks';
import { MarketSourceInfo, MarketCategoryView, MarketOrderView, AdminMarketSource, AdminMarketProviderItem, AdminManualProduct, AdminManualStockItem, AdminMarketOrder, BoostServerInfo, BoostCategory, BoostOrderView, AdminBoostServer, AdminBoostService, AdminBoostOrder, ShopCategory, ShopProduct, ShopPurchase, AdminProduct, AdminProductPurchase, AdminReport, OrderLookup, User, CustomerDetails, AuditEntry, AdminGateway, AdminGatewayPayment, ServerOption, Country, ServiceItem, Order, Transaction, FundingRequest, PaymentMethod, UserNotification, AdminStats, AdminSettings, DiagnosticsLog } from '../types';

export interface DatabaseStatus {
  main: { type: 'upstash' | 'file'; label: string };
  records: number;
  mongo: { configured: boolean; connected: boolean; lastSyncAt: number | null; lastError: string; mirroredRecords: number };
}

const API_BASE = '/api';

function getAuthToken(): string | null {
  return localStorage.getItem('marvelnums_token');
}

function getAdminToken(): string | null {
  return localStorage.getItem('marvelnums_admin_token');
}

const PURCHASE = /^\/(orders\/buy|products\/[^/]+\/buy|market\/buy|boost\/[^/]+\/order|sms\/(numbers\/buy|email\/buy|rental\/(buy|ps-buy|renew\/[^/]+))|vtu\/(data|cable)|telegram-tick\/(order|orders|buy)|activation-codes\/[^/]+\/purchase)(\?|$)/;

export async function request<T>(endpoint: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers || {});
  if (options.method === 'POST' && myPerks().hasPromos && PURCHASE.test(endpoint)) {
    const code = await promptDialog({ title: 'Have a promo code?', message: 'Type it here, or leave empty and continue.', label: 'Promo code (optional)', confirmText: 'Continue', cancelText: 'Cancel purchase' });
    if (code === null) throw new Error('Purchase cancelled. You were not charged.');
    if (code) headers.set('x-promo-code', code.toUpperCase());
  }
  const token = getAuthToken();
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const adminToken = getAdminToken();
  if (adminToken) {
    headers.set('x-admin-token', adminToken);
  }

  if (!(options.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const isRead = !options.method || options.method.toUpperCase() === 'GET';
  const attempt = async () => {
    // Never let a request hang forever: give up after 25 seconds.
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 25_000);
    try {
      return await fetch(`${API_BASE}${endpoint}`, { ...options, headers, signal: ctrl.signal });
    } finally {
      clearTimeout(timer);
    }
  };
  let response: Response;
  try {
    response = await attempt();
    // Render can briefly answer 502/503/504 while the server wakes or restarts.
    if (isRead && [502, 503, 504].includes(response.status)) {
      await new Promise(r => setTimeout(r, 1200));
      response = await attempt();
    }
  } catch (err: any) {
    if (!isRead) throw new Error(err?.name === 'AbortError' ? 'The request took too long. Please check your connection and try again.' : 'Network problem. Please check your connection and try again.');
    // One quiet retry for reads on a network blip
    await new Promise(r => setTimeout(r, 1200));
    try {
      response = await attempt();
    } catch {
      throw new Error('Network problem. Please check your connection and try again.');
    }
  }

  const contentType = response.headers.get('content-type') || '';
  const responseText = await response.text();
  let data: unknown = null;

  if (responseText && contentType.includes('application/json')) {
    try {
      data = JSON.parse(responseText);
    } catch {
      data = null;
    }
  }

  if (!response.ok) {
    const errorData = data as { error?: string; message?: string } | null;
    const textFallback = responseText.trim().replace(/<[^>]+>/g, '').slice(0, 240);
    const fallback = response.status === 404
      ? 'The authentication service is unavailable. Please try again after the latest deployment finishes.'
      : textFallback || `Request failed (${response.status})`;
    throw new Error(errorData?.error || errorData?.message || fallback);
  }

  if (!data) {
    throw new Error('The server returned an invalid response. Please try again.');
  }

  return data as T;
}

export interface LegacyCatalogResult { manualProducts: number; manualStock: number; pictures: number; tools: number; soldOut: number; alreadyHere: number; needsDetails: number; at: number; skipped: { title: string; category: string; reason: string }[]; routes: { category: string; to: string; count: number }[] }

export const api = {
  // Auth
  async signup(data: { name: string; email: string; phone?: string; password: string; acceptedTerms?: boolean }) {
    const res = await request<{ token: string; user: User }>('/auth/signup', {
      method: 'POST',
      body: JSON.stringify(data)
    });
    localStorage.setItem('marvelnums_token', res.token);
    return res;
  },

  async login(data: { email: string; password: string }) {
    const res = await request<{ token: string; user: User }>('/auth/login', {
      method: 'POST',
      body: JSON.stringify(data)
    });
    localStorage.setItem('marvelnums_token', res.token);
    return res;
  },

  async getMe(): Promise<{ user: User | null }> {
    const token = getAuthToken();
    if (!token) {
      return { user: null };
    }
    try {
      return await request<{ user: User }>('/auth/me');
    } catch {
      return { user: null };
    }
  },

  async updateProfile(data: { name?: string; phone?: string; password?: string; currentPassword?: string }) {
    return request<{ user: User }>('/auth/profile', {
      method: 'PUT',
      body: JSON.stringify(data)
    });
  },

  async googleLogin(credential: string) {
    const res = await request<{ token: string; user: User }>('/auth/google', {
      method: 'POST',
      body: JSON.stringify({ credential })
    });
    localStorage.setItem('marvelnums_token', res.token);
    return res;
  },

  async forgotPassword(email: string) {
    return request<{ success: boolean; message: string }>('/auth/forgot-password', {
      method: 'POST',
      body: JSON.stringify({ email })
    });
  },

  async resetPassword(token: string, password: string) {
    return request<{ success: boolean }>('/auth/reset-password', {
      method: 'POST',
      body: JSON.stringify({ token, password })
    });
  },

  async verifyEmail(token: string) {
    return request<{ success: boolean }>('/auth/verify-email', {
      method: 'POST',
      body: JSON.stringify({ token })
    });
  },

  async resendVerification() {
    return request<{ success: boolean; sent?: boolean }>('/auth/resend-verification', { method: 'POST' });
  },

  async getConfig() {
    return request<{
      brandName: string;
      googleClientId: string;
      adminPath: string;
      emailEnabled: boolean;
      uploadsEnabled: boolean;
    }>('/config');
  },

  logout() {
    localStorage.removeItem('marvelnums_token');
  },

  // Notifications
  async getNotifications() {
    return request<{ notifications: UserNotification[] }>('/notifications');
  },

  async markNotificationsRead() {
    return request<{ success: boolean }>('/notifications/read', { method: 'POST' });
  },

  // Services & Catalog
  async getServers() {
    return request<{ servers: ServerOption[] }>('/services/servers');
  },

  async getCountries(server: 'grizzly') {
    return request<{ countries: Country[] }>(`/services/countries?server=${server}`);
  },

  async getServices(server: 'grizzly', countryId: string) {
    return request<{ services: ServiceItem[] }>(`/services/list?server=${server}&country=${encodeURIComponent(countryId)}`);
  },

  async getPools(server: 'grizzly', countryId: string, service: string) {
    return request<{ pools: { poolCost: number; count: number; providerPrice: number; customerPrice: number }[] }>(
      `/services/pools?server=${server}&country=${encodeURIComponent(countryId)}&service=${encodeURIComponent(service)}`
    );
  },

  async getPrice(server: 'grizzly', countryId: string, service: string) {
    return request<{ providerPrice: number; customerPrice: number; available: boolean }>(
      `/services/price?server=${server}&country=${encodeURIComponent(countryId)}&service=${encodeURIComponent(service)}`
    );
  },

  // Orders
  async buyNumber(data: {
    serverId: 'grizzly';
    countryId: string;
    countryName: string;
    serviceCode: string;
    serviceName: string;
    expectedPrice?: number;
    poolCost?: number;
  }) {
    return request<{ success: boolean; order: Order; newBalance: number }>('/orders/buy', {
      method: 'POST',
      body: JSON.stringify(data)
    });
  },

  async getMyOrders() {
    return request<{ orders: Order[] }>('/orders/my');
  },

  async getActiveOrders() {
    return request<{ orders: Order[] }>('/orders/active');
  },

  async cancelOrder(orderId: string) {
    return request<{ success: boolean; message: string; order: Order; newBalance: number }>(`/orders/${orderId}/cancel`, {
      method: 'POST'
    });
  },

  // Wallet
  async getWalletSummary() {
    return request<{
      balance: number;
      activeNumbersCount: number;
      waitingOtpsCount: number;
      completedOrdersCount: number;
      totalOrdersCount: number;
      totalSpent: number;
      totalDeposited: number;
      recentTransactions: Transaction[];
    }>('/wallet/summary');
  },

  async getTransactions() {
    return request<{ transactions: Transaction[] }>('/wallet/transactions');
  },

  async submitFundRequest(data: {
    amount: number;
    paymentMethodId: string;
    receiptUrl: string;
    referenceNote?: string;
  }) {
    return request<{ success: boolean; request: FundingRequest }>('/wallet/fund-request', {
      method: 'POST',
      body: JSON.stringify(data)
    });
  },

  async getMyFundRequests() {
    return request<{ requests: FundingRequest[] }>('/wallet/fund-requests');
  },

  // Payment Methods
  async getPaymentGateways() {
    return request<{ gateways: { id: string; label: string; minAmount: number }[]; maxAmount: number }>('/payments/gateways');
  },

  async initPayment(provider: string, amount: number) {
    return request<{ reference: string; checkoutUrl: string }>('/payments/initialize', { method: 'POST', body: JSON.stringify({ provider, amount }) });
  },

  async verifyPayment(reference: string) {
    return request<{ status: 'PENDING' | 'SUCCESS' | 'FAILED'; credited: boolean; amount: number; balance?: number; provider: string; error?: string }>(`/payments/verify?reference=${encodeURIComponent(reference)}`);
  },

  async syncPayments() {
    return request<{ checked: number; credited: number }>('/payments/sync', { method: 'POST' });
  },

  async getPaymentMethods() {
    return request<{ paymentMethods: PaymentMethod[] }>('/payment-methods');
  },

  // Marketplace
  async getMarketHome() { return request<{ sources: { id: string; label: string; categories: MarketCategoryView[]; error: string }[] }>('/market/home'); },
  async getMarketSources() { return request<{ sources: MarketSourceInfo[] }>('/market/sources'); },
  async getMarketProducts(source: string) { return request<{ categories: MarketCategoryView[] }>(`/market/${source}/products`); },
  async buyMarketProduct(data: { sourceId: string; productId: string; quantity: number }) { return request<{ success: boolean; newBalance: number; order: MarketOrderView }>('/market/buy', { method: 'POST', body: JSON.stringify(data) }); },
  async getMarketOrders() { return request<{ orders: MarketOrderView[] }>('/market/orders'); },

  // Activation Code marketplace
  async getActivationPackages() { return request<any>('/activation-codes/packages'); },
  async getMyActivationPurchases() { return request<any>('/activation-codes/mine'); },
  async buyActivationPackage(packageId: string, requestId: string) { return request<any>(`/activation-codes/${packageId}/purchase`, { method: 'POST', body: JSON.stringify({ requestId }) }); },

  // Boosting
  async getBoostServers() { return request<{ servers: BoostServerInfo[] }>('/boost/servers'); },
  async getBoostServices(server: string) { return request<{ categories: BoostCategory[] }>(`/boost/${server}/services`); },
  async placeBoostOrder(server: string, data: { serviceId: string; link: string; quantity: number }) {
    return request<{ success: boolean; newBalance: number; order: BoostOrderView }>(`/boost/${server}/order`, { method: 'POST', body: JSON.stringify(data) });
  },
  async getBoostOrders() { return request<{ orders: BoostOrderView[] }>('/boost/orders'); },
  async refillBoostOrder(id: string) { return request<{ success: boolean; message: string }>(`/boost/orders/${id}/refill`, { method: 'POST' }); },
  async cancelBoostOrder(id: string) { return request<{ success: boolean; message: string }>(`/boost/orders/${id}/cancel`, { method: 'POST' }); },

  // Shop: working pictures and tools
  async getProducts(category: ShopCategory) {
    return request<{ products: ShopProduct[] }>(`/products?category=${category}`);
  },
  async getMyPurchases() {
    return request<{ purchases: ShopPurchase[] }>('/products/mine');
  },
  async buyProduct(id: string) {
    return request<{ success: boolean; newBalance: number; purchase: ShopPurchase }>(`/products/${id}/buy`, { method: 'POST' });
  },

  // SMS-Cool services (Buy Number 2, Temp Email, Rentals)
  otp: {
    get<T = any>(path: string) { return request<T>('/otp' + path); },
    post<T = any>(path: string) { return request<T>('/otp' + path, { method: 'POST' }); },
    buy<T = any>(body: unknown) { return request<T>('/otp/buy', { method: 'POST', body: JSON.stringify(body) }); },
    rent<T = any>(body: unknown) { return request<T>('/otp/rent', { method: 'POST', body: JSON.stringify(body) }); }
  },
  sms: {
    get<T = any>(path: string) { return request<T>('/sms' + path); },
    post<T = any>(path: string, body?: unknown) { return request<T>('/sms' + path, { method: 'POST', body: JSON.stringify(body ?? {}) }); }
  },

  /** Generic call for the newer services (Telegram Tick, Websites). */
  async raw<T = any>(path: string, method = 'GET', body?: unknown) { return request<T>(path, { method, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) }); },

  // Airtime, data and cable TV
  vtu: {
    get<T = any>(path: string) { return request<T>('/vtu' + path); },
    post<T = any>(path: string, body?: unknown) { return request<T>('/vtu' + path, { method: 'POST', body: JSON.stringify(body ?? {}) }); }
  },

  // Brand logos (public list)
  async getBrandLogos() { return request<{ logos: { id: string; keyword: string; url: string; exact?: boolean }[] }>('/brand-logos'); },

  // Support
  async getSupportSettings() {
    return request<{
      supportTelegramBot: string;
      supportTelegramEnabled: boolean;
      supportWhatsappEnabled: boolean;
      whatsappNumber: string;
      whatsappSupportName: string;
      whatsappDefaultMessage: string;
    }>('/support-settings');
  },

  // Admin API
  admin: {
    async verifyPassword(password: string, code?: string) {
      const res = await request<{ success: boolean; message?: string; adminToken?: string; requires2fa?: boolean }>('/admin/verify', {
        method: 'POST',
        body: JSON.stringify({ password, code })
      });
      if (res.adminToken) localStorage.setItem('marvelnums_admin_token', res.adminToken);
      return res;
    },

    async getSecurity() {
      return request<{ totpEnabled: boolean; lockedUntil: number }>('/admin/security');
    },
    async start2fa() {
      return request<{ secret: string; uri: string }>('/admin/security/2fa/setup', { method: 'POST' });
    },
    async enable2fa(code: string) {
      return request<{ success: boolean }>('/admin/security/2fa/enable', { method: 'POST', body: JSON.stringify({ code }) });
    },
    async disable2fa(password: string, code: string) {
      return request<{ success: boolean }>('/admin/security/2fa/disable', { method: 'POST', body: JSON.stringify({ password, code }) });
    },
    async getAuditLog(search = '') {
      return request<{ logs: AuditEntry[] }>(`/admin/audit-log?search=${encodeURIComponent(search)}`);
    },
    /** Downloads the full backup file through the browser, with the admin token attached. */
    async downloadBackup() {
      const res = await fetch(`${API_BASE}/admin/backup`, { headers: { 'x-admin-token': getAdminToken() || '' } });
      if (!res.ok) throw new Error('Could not create the backup. Please sign in again.');
      const blob = await res.blob();
      const name = /filename="([^"]+)"/.exec(res.headers.get('Content-Disposition') || '')?.[1] || 'backup.json';
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = name;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    },

    async saveBrandLogo(keyword: string, image: string, exact = false) { return request<{ success: boolean; logos: { id: string; keyword: string; url: string; exact?: boolean }[] }>('/admin/brand-logos', { method: 'POST', body: JSON.stringify({ keyword, image, exact }) }); },
    async deleteBrandLogo(id: string) { return request<{ success: boolean; logos: { id: string; keyword: string; url: string }[] }>(`/admin/brand-logos/${id}`, { method: 'DELETE' }); },
    async vtuConfig() { return request<any>('/admin/vtu/config'); },
    async vtuSaveConfig(body: Record<string, unknown>) { return request<any>('/admin/vtu/config', { method: 'POST', body: JSON.stringify(body) }); },
    async vtuServices(type: 'data' | 'tv') { return request<{ services: { id: string; name: string }[] }>(`/admin/vtu/services?type=${type}`); },
    async vtuPlans(kind: 'data' | 'cable', serviceId: string) { return request<{ plans: any[] }>(`/admin/vtu/plans?kind=${kind}&service_id=${encodeURIComponent(serviceId)}`); },
    async vtuOverride(body: Record<string, unknown>) { return request<{ ok: boolean }>('/admin/vtu/override', { method: 'POST', body: JSON.stringify(body) }); },
    async vtuOrders(reviewOnly = false) { return request<any[]>(`/admin/vtu/orders${reviewOnly ? '?status=review' : ''}`); },
    async vtuResolve(id: string, action: 'success' | 'refund') { return request<{ ok: boolean }>(`/admin/vtu/orders/${id}/resolve`, { method: 'POST', body: JSON.stringify({ action }) }); },
    async smsStatus() { return request<any>('/admin/sms/status'); },
    async smsOrders() { return request<any[]>('/admin/sms/orders'); },
    async smsSaveConfig(body: Record<string, unknown>) { return request<any>('/admin/sms/config', { method: 'PUT', body: JSON.stringify(body) }); },
    async smsBalance() { return request<{ balance: number; balanceUsd: number }>('/admin/sms/balance'); },
    async smsBrowse(server?: number, country?: string) { return request<any>(`/admin/sms/browse?${new URLSearchParams({ ...(server ? { server: String(server) } : {}), ...(country ? { country } : {}) }).toString()}`); },
    async smsRefund(id: string) { return request<{ ok: boolean; refunded: number }>(`/admin/sms/orders/${id}/refund`, { method: 'POST' }); },
    async getDatabaseStatus() { return request<DatabaseStatus>('/admin/database'); },
    async getLegacyStatus() { return request<{ configured: boolean; waiting: number; last: { users: number; usersSkipped: number; transactions: number; purchases: number; at: number } | null }>('/admin/database/legacy'); },
    async getLegacyCatalogStatus() { return request<{ configured: boolean; waiting: number; last: LegacyCatalogResult | null; categories: { name: string; count: number }[]; pictureCategories: string[] | null }>('/admin/database/legacy-catalog'); },
    async importLegacyCatalog(pictureCategories?: string[]) { return request<{ success: boolean; result: LegacyCatalogResult }>('/admin/database/import-legacy-catalog', { method: 'POST', body: JSON.stringify({ pictureCategories }) }); },
    async importLegacy() { return request<{ success: boolean; result: { users: number; usersSkipped: number; transactions: number; purchases: number; at: number } }>('/admin/database/import-legacy', { method: 'POST' }); },
    async syncDatabase() { return request<DatabaseStatus & { success: boolean }>('/admin/database/sync', { method: 'POST' }); },
    async getMarketSourcesAdmin() { return request<{ sources: AdminMarketSource[] }>('/admin/market/sources'); },
    async saveMarketSettings(source: string, data: Record<string, unknown>) { return request<{ success: boolean }>(`/admin/market/${source}/settings`, { method: 'PUT', body: JSON.stringify(data) }); },
    async testMarketSource(source: string) { return request<{ ok: boolean; error?: string; status?: number; balance?: string | number | null; currency?: string; products?: number; sample?: string; rawBalance?: string }>(`/admin/market/${source}/test`, { method: 'POST' }); },
    async getMarketProviderProducts(source: string, refresh = false, category = '') { return request<{ products: AdminMarketProviderItem[] }>(`/admin/market/${source}/products?${new URLSearchParams({ category, ...(refresh ? { refresh: '1' } : {}) })}`); },
    async getMarketCategories(source: string) { return request<{ categories: { name: string; products: number; markup: number | null }[]; sync?: { running: boolean; found: number; note: string; error: string } | null }>(`/admin/market/${source}/categories`); },
    async setMarketCategoryMarkup(source: string, category: string, amount: number | null) { return request<{ success: boolean }>(`/admin/market/${source}/category-markup`, { method: 'POST', body: JSON.stringify({ category, amount }) }); },
    async setMarketHidden(source: string, ids: string[], hidden: boolean) { return request<{ success: boolean }>(`/admin/market/${source}/hidden`, { method: 'POST', body: JSON.stringify({ ids, hidden }) }); },
    async setMarketOverride(source: string, productId: string, price: number | null) { return request<{ success: boolean }>(`/admin/market/${source}/override`, { method: 'POST', body: JSON.stringify({ productId, price }) }); },
    async getManualProducts() { return request<{ products: AdminManualProduct[] }>('/admin/market/manual/products'); },
    async saveManualProduct(id: string | null, data: Record<string, unknown>) { return request<{ success: boolean }>(id ? `/admin/market/manual/products/${id}` : '/admin/market/manual/products', { method: id ? 'PUT' : 'POST', body: JSON.stringify(data) }); },
    async deleteManualProduct(id: string) { return request<{ success: boolean; hidden: boolean }>(`/admin/market/manual/products/${id}`, { method: 'DELETE' }); },
    async getManualStock(id: string) { return request<{ items: AdminManualStockItem[] }>(`/admin/market/manual/products/${id}/stock`); },
    async addManualStock(id: string, text: string, mode: 'line' | 'blank') { return request<{ success: boolean; added: number }>(`/admin/market/manual/products/${id}/stock`, { method: 'POST', body: JSON.stringify({ text, mode }) }); },
    async deleteManualStockItem(itemId: string) { return request<{ success: boolean }>(`/admin/market/manual/stock/${itemId}`, { method: 'DELETE' }); },
    async getMarketOrdersAdmin(search = '', source = '', status = '') { return request<{ orders: AdminMarketOrder[] }>(`/admin/market/orders?search=${encodeURIComponent(search)}&source=${source}&status=${status}`); },
    async refundMarketOrder(id: string, reason: string) { return request<{ success: boolean }>(`/admin/market/orders/${id}/refund`, { method: 'POST', body: JSON.stringify({ reason }) }); },
    async deliverMarketOrder(id: string, keys: string) { return request<{ success: boolean }>(`/admin/market/orders/${id}/deliver`, { method: 'POST', body: JSON.stringify({ keys }) }); },
    async getBoostServersAdmin() { return request<{ servers: AdminBoostServer[] }>('/admin/boost/servers'); },
    async saveBoostSettings(server: string, data: Record<string, unknown>) { return request<{ success: boolean }>(`/admin/boost/${server}/settings`, { method: 'PUT', body: JSON.stringify(data) }); },
    async getBoostBalance(server: string) { return request<{ balance: string; currency: string }>(`/admin/boost/${server}/balance`); },
    async getBoostServicesAdmin(server: string, refresh = false) { return request<{ services: AdminBoostService[] }>(`/admin/boost/${server}/services${refresh ? '?refresh=1' : ''}`); },
    async setBoostOverride(server: string, ids: string[], opts: { price?: number | null; percent?: number }) { return request<{ success: boolean }>(`/admin/boost/${server}/override`, { method: 'POST', body: JSON.stringify({ ids, ...opts }) }); },
    async setMarketOverrideBulk(source: string, ids: string[], opts: { price?: number; percent?: number; reset?: boolean }) { return request<{ success: boolean }>(`/admin/market/${source}/override-bulk`, { method: 'POST', body: JSON.stringify({ ids, ...opts }) }); },
    async getManualCategories() { return request<{ categories: { name: string; products: number }[] }>('/admin/market/manual/categories'); },
    async addManualCategory(name: string) { return request<{ success: boolean }>('/admin/market/manual/categories', { method: 'POST', body: JSON.stringify({ name }) }); },
    async renameManualCategory(from: string, to: string) { return request<{ success: boolean }>('/admin/market/manual/categories', { method: 'PUT', body: JSON.stringify({ from, to }) }); },
    async deleteManualCategory(name: string) { return request<{ success: boolean }>(`/admin/market/manual/categories?name=${encodeURIComponent(name)}`, { method: 'DELETE' }); },
    async importManualProducts(category: string, rows: { name: string; price: number; costPrice?: number; description?: string; items: string[] }[]) { return request<{ success: boolean; products: number; items: number }>('/admin/market/manual/import', { method: 'POST', body: JSON.stringify({ category, rows }) }); },
    async setBoostHidden(server: string, ids: string[], hidden: boolean) { return request<{ success: boolean; hiddenCount: number }>(`/admin/boost/${server}/hidden`, { method: 'POST', body: JSON.stringify({ ids, hidden }) }); },
    async getBoostOrdersAdmin(search = '', status = '') { return request<{ orders: AdminBoostOrder[]; serverNames: Record<string, string> }>(`/admin/boost/orders?search=${encodeURIComponent(search)}&status=${status}`); },
    async syncBoostOrders() { return request<{ success: boolean; changed: number }>('/admin/boost/sync', { method: 'POST' }); },
    async refundBoostOrder(id: string, reason: string) { return request<{ success: boolean }>(`/admin/boost/orders/${id}/refund`, { method: 'POST', body: JSON.stringify({ reason }) }); },
    async getShopProducts(category: ShopCategory) {
      return request<{ products: AdminProduct[]; cloudinary: boolean }>(`/admin/products?category=${category}`);
    },
    async saveShopProduct(id: string | null, data: Partial<AdminProduct>) {
      return request<{ success: boolean; product: AdminProduct }>(id ? `/admin/products/${id}` : '/admin/products', { method: id ? 'PUT' : 'POST', body: JSON.stringify(data) });
    },
    async deleteShopProduct(id: string, permanent = false) {
      return request<{ success: boolean; hidden: boolean }>(`/admin/products/${id}${permanent ? '?permanent=1' : ''}`, { method: 'DELETE' });
    },
    async uploadProductLogo(dataUrl: string) {
      return request<{ url: string }>('/admin/products/logo', { method: 'POST', body: JSON.stringify({ dataUrl }) });
    },
    async getShopPurchases(category: ShopCategory, search = '') {
      return request<{ purchases: AdminProductPurchase[] }>(`/admin/product-purchases?category=${category}&search=${encodeURIComponent(search)}`);
    },
    async refundShopPurchase(id: string, reason: string) {
      return request<{ success: boolean; newBalance: number }>(`/admin/product-purchases/${id}/refund`, { method: 'POST', body: JSON.stringify({ reason }) });
    },
    async getReport(from: string, to: string) {
      return request<AdminReport>(`/admin/reports?from=${from}&to=${to}`);
    },
    /** Downloads every order in the date range as a spreadsheet (CSV). */
    async downloadReportCsv(from: string, to: string) {
      const res = await fetch(`${API_BASE}/admin/reports/export?from=${from}&to=${to}`, { headers: { 'x-admin-token': getAdminToken() || '' } });
      if (!res.ok) throw new Error('Could not create the file. Please sign in again.');
      const blob = await res.blob();
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = `orders-${from}-to-${to}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    },
    async lookupOrder(q: string) {
      return request<OrderLookup>(`/admin/orders/lookup?q=${encodeURIComponent(q)}`);
    },
    async refundOrder(id: string, reason: string) {
      return request<{ success: boolean; newBalance: number; order: Order }>(`/admin/orders/${encodeURIComponent(id)}/refund`, { method: 'POST', body: JSON.stringify({ reason }) });
    },
    async toggleServer(id: string, enabled?: boolean) {
      return request<{ success: boolean; server: string; enabled: boolean }>(`/admin/servers/${id}/toggle`, { method: 'POST', body: JSON.stringify(enabled === undefined ? {} : { enabled }) });
    },
    async getBotAccess() {
      return request<{ enabled: boolean; createdAt: number; lastUsedAt: number }>('/admin/bot');
    },
    async createBotKey() {
      return request<{ key: string }>('/admin/bot/key', { method: 'POST' });
    },
    async revokeBotKey() {
      return request<{ success: boolean }>('/admin/bot/key', { method: 'DELETE' });
    },

    hasSession(): boolean {
      return Boolean(getAdminToken());
    },

    logout() {
      localStorage.removeItem('marvelnums_admin_token');
    },

    async getDashboard() {
      return request<AdminStats>('/admin/dashboard');
    },

    async getUsers(params: { search?: string; status?: string } = {}) {
      const q = new URLSearchParams();
      if (params.search) q.set('search', params.search);
      if (params.status) q.set('status', params.status);
      return request<{ users: (User & { ordersCount: number; fundingCount: number })[] }>(`/admin/users?${q.toString()}`);
    },

    async getGateways() {
      return request<{ gateways: AdminGateway[] }>('/admin/gateways');
    },
    async saveGateway(id: string, data: Record<string, unknown>) {
      return request<{ success: boolean }>(`/admin/gateways/${id}`, { method: 'PUT', body: JSON.stringify(data) });
    },
    async getGatewayPayments() {
      return request<{ payments: AdminGatewayPayment[] }>('/admin/gateway-payments');
    },
    async recheckGatewayPayment(id: string) {
      return request<{ status: string; credited: boolean; error?: string }>(`/admin/gateway-payments/${id}/recheck`, { method: 'POST' });
    },

    async getUserDetails(userId: string) {
      return request<CustomerDetails>(`/admin/users/${userId}/details`);
    },

    async banUser(userId: string, ban: boolean, reason = '') {
      return request<{ user: User }>(`/admin/users/${userId}/ban`, { method: 'POST', body: JSON.stringify({ ban, reason }) });
    },

    async restrictUser(userId: string, restrict: boolean, reason = '') {
      return request<{ user: User }>(`/admin/users/${userId}/restrict`, { method: 'POST', body: JSON.stringify({ restrict, reason }) });
    },

    async saveUserNote(userId: string, note: string) {
      return request<{ user: User }>(`/admin/users/${userId}/note`, { method: 'POST', body: JSON.stringify({ note }) });
    },

    async setTempPassword(userId: string, opts: { password?: string; hours?: number; clear?: boolean }) {
      return request<{ success: boolean; password?: string; expiresAt?: number; email?: string; cleared?: boolean }>(
        `/admin/users/${userId}/temp-password`, { method: 'POST', body: JSON.stringify(opts) });
    },

    async impersonateUser(userId: string) {
      return request<{ token: string; user: User }>(`/admin/users/${userId}/impersonate`, { method: 'POST' });
    },

    async toggleSuspendUser(userId: string) {
      return request<{ user: User }>(`/admin/users/${userId}/toggle-suspend`, { method: 'POST' });
    },

    async adjustUserWallet(userId: string, amount: number, reason: string) {
      return request<{ success: boolean; newBalance: number }>(`/admin/users/${userId}/adjust-wallet`, {
        method: 'POST',
        body: JSON.stringify({ amount, reason })
      });
    },

    async getOrders(params: { server?: string; status?: string; search?: string } = {}) {
      const query = new URLSearchParams();
      if (params.server) query.set('server', params.server);
      if (params.status) query.set('status', params.status);
      if (params.search) query.set('search', params.search);
      return request<{ orders: Order[] }>(`/admin/orders?${query.toString()}`);
    },

    async getFundingRequests() {
      return request<{ requests: FundingRequest[] }>('/admin/funding-requests');
    },

    async approveFunding(requestId: string) {
      return request<{ success: boolean; message: string }>(`/admin/funding-requests/${requestId}/approve`, {
        method: 'POST'
      });
    },

    async rejectFunding(requestId: string, reason: string) {
      return request<{ success: boolean; message: string }>(`/admin/funding-requests/${requestId}/reject`, {
        method: 'POST',
        body: JSON.stringify({ reason })
      });
    },

    async getPaymentMethods() {
      return request<{ paymentMethods: PaymentMethod[] }>('/admin/payment-methods');
    },

    async savePaymentMethod(pm: Partial<PaymentMethod> & { id?: string }) {
      if (pm.id) {
        return request<{ success: boolean; paymentMethod: PaymentMethod }>(`/admin/payment-methods/${pm.id}`, {
          method: 'PUT',
          body: JSON.stringify(pm)
        });
      }
      return request<{ success: boolean; paymentMethod: PaymentMethod }>('/admin/payment-methods', {
        method: 'POST',
        body: JSON.stringify(pm)
      });
    },

    async deletePaymentMethod(id: string) {
      return request<{ success: boolean }>(`/admin/payment-methods/${id}`, { method: 'DELETE' });
    },

    async getSettings() {
      return request<{ settings: AdminSettings }>('/admin/settings');
    },

    async updateSettings(settings: Partial<AdminSettings>) {
      return request<{ success: boolean; settings: AdminSettings }>('/admin/settings', {
        method: 'PUT',
        body: JSON.stringify(settings)
      });
    },

    async changePassword(newPassword: string) {
      const res = await request<{ success: boolean; message: string }>('/admin/settings/password', {
        method: 'POST',
        body: JSON.stringify({ newPassword })
      });
      return res;
    },

    async testTelegram(botToken: string, chatId: string) {
      return request<{ success: boolean; message: string }>('/admin/settings/test-telegram', {
        method: 'POST',
        body: JSON.stringify({ botToken, chatId })
      });
    },

    async getDiagnostics() {
      return request<{
        apiKeyConfigured: boolean;
        apiKeyMasked: string;
        balance: number;
        connectionStatus: 'CONNECTED' | 'DISCONNECTED';
        lastSyncTime: number;
        lastSyncStatus: 'OK' | 'ERROR' | 'NEVER';
        lastProviderError: string;
        servers: { id: string; name: string; url: string; enabled: boolean }[];
        logs: DiagnosticsLog[];
      }>('/admin/diagnostics');
    },

    async syncNow() {
      return request<{ success: boolean; balance: number; error?: string }>('/admin/diagnostics/sync-now', {
        method: 'POST'
      });
    }
  }
};
