import { deal, registerPerkRoutes } from './server/perks.js';
import express, { Request, Response, NextFunction } from 'express';
import compression from 'compression';
import { generateTotpSecret, verifyTotp, totpUri } from './server/totp.js';
import path from 'path';
import fs from 'fs';
import { db, Product, ProductPurchase, User, Order, FundingRequest, GatewayId, GatewayConfig, GatewayPayment } from './server/db.js';
import { gateways, GATEWAY_IDS, GATEWAY_LABELS, isConfigured } from './server/gateways.js';
import crypto from 'crypto';
import { numberProvider } from './server/numbers.js';
import { grizzlyService } from './server/grizzly.js';
import { startOtpPoller } from './server/otpPoller.js';
import { NUMBER_LIFETIME_MS, CANCEL_LOCK_MS, cancelOpensAt, waitText } from './server/numberTimers.js';
import { refundNumberOrder } from './server/orderRefund.js';
import { sendTelegramFundingAlert, testTelegramConnection } from './server/telegramService.js';
import {
  signToken, verifyToken, hashPassword, verifyPassword, safeEqual,
  newOneTimeToken, hashOneTimeToken, validatePassword, isValidEmail,
  rateLimit, securityHeaders, isLegacyHash
} from './server/security.js';
import { mail, emailConfigured, BRAND } from './server/mailer.js';
import { uploadReceipt, UploadError, cloudinaryConfigured } from './server/cloudinary.js';
import { verifyGoogleIdToken } from './server/google.js';
import { registerBoostRoutes, startBoostPoller } from './server/boost.js';
import { registerMarketRoutes, startMarketPoller } from './server/market.js';
import { registerPriceAdjustRoutes } from './server/priceAdjust.js';
import { registerPricingAdminRoutes } from './server/pricingAdmin.js';
import { featureOn, hideOutOfStock } from './server/pricingCore.js';
import { registerExtraRoutes, startRestockWatcher } from './server/extras.js';
import { registerDatabaseRoutes } from './server/databaseRoutes.js';
import { registerBotVerifyRoutes } from './server/botVerify.js';
import { registerSmsCoolRoutes, startSmsCoolPoller } from './server/smscool.js';
import { registerOtpSuiteRoutes } from './server/otpsuite.js';
import { registerVtuRoutes } from './server/vtu.js';
import { registerTickWebsiteRoutes } from './server/tickWebsites.js';
import { registerPartnerRoutes, partnerStoreMiddleware, storeInfo, referralFields, partnerFlags } from './server/partners.js';
import { runLegacyImport, legacyDataAvailable } from './server/legacyImport.js';
import { runLegacyCatalogImport, legacyCatalogAvailable } from './server/legacyCatalog.js';
import { mongoConfigured } from './server/mongo.js';
import { parseRange, buildReport, ordersInRange, ordersCsv, lagosToday } from './server/reports.js';

const app = express();
const PORT = Number(process.env.PORT) || 3000;

app.set('trust proxy', 1); // Render sits behind a proxy; needed for correct client IPs
app.disable('x-powered-by');
app.use(compression()); // smaller pages and API responses, faster on slow phone data
app.use(securityHeaders);
// Receipts arrive as base64 images (max 5 MB each), so allow a little over 7 MB of JSON.
app.use(express.json({
  limit: '8mb',
  // Webhook signatures are computed over the exact bytes received, so keep them for /api/webhooks/*
  verify: (req, _res, buf) => {
    if ((req as any).url?.startsWith('/api/webhooks/')) (req as any).rawBody = buf;
  }
}));
app.use(express.urlencoded({ extended: true, limit: '1mb' }));
// Reseller stores live on name.yourdomain.com: recognise them before any route runs.
app.use(partnerStoreMiddleware);

const USER_TOKEN_TTL = 60 * 60 * 24 * 14; // 14 days
const ADMIN_TOKEN_TTL = 60 * 60 * 12; // 12 hours

const authLimiter = rateLimit({ windowMs: 15 * 60_000, max: 20, message: 'Too many attempts. Please try again in a few minutes.' });
const mailLimiter = rateLimit({ windowMs: 15 * 60_000, max: 6, message: 'Too many requests. Please try again later.' });
const adminLimiter = rateLimit({ windowMs: 15 * 60_000, max: 10, message: 'Too many attempts. Please try again later.' });
const apiLimiter = rateLimit({ windowMs: 60_000, max: 240 });
app.use('/api', apiLimiter);

// ----------------------------------------------------
// Authentication Helpers & Middleware
// ----------------------------------------------------
function publicUser(u: User) {
  const { passwordHash: _p, verifyTokenHash: _v, resetTokenHash: _r, resetExpires: _e, googleId: _g, tempPassHash: _t, tempPassExpires: _te, ...safe } = u;
  return { ...safe, hasPassword: Boolean(u.passwordHash) };
}

function parseUserFromToken(req: Request): User | null {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith('Bearer ')) return null;
  const payload = verifyToken(auth.substring(7).trim(), 'user');
  if (!payload) return null;
  return db.getUserById(payload.sub) || null;
}

function requireAuth(req: Request, res: Response, next: NextFunction) {
  const user = parseUserFromToken(req);
  if (!user) {
    return res.status(401).json({ error: 'Unauthorized. Please sign in.' });
  }
  if (user.isBanned) {
    return res.status(403).json({ error: 'Your account has been banned. Please contact support.' });
  }
  if (user.isSuspended) {
    return res.status(403).json({ error: 'Your account has been suspended. Please contact support.' });
  }
  // Remember when the customer was last active (saved at most every 5 minutes)
  if (!(req as any).viaAdminSession && Date.now() - (user.lastActiveAt || 0) > 5 * 60_000) {
    db.updateUser(user.id, { lastActiveAt: Date.now() });
  }
  (req as any).user = user;
  next();
}

function requireAdmin(req: Request, res: Response, next: NextFunction) {
  const header = req.headers['x-admin-token'];
  const token = Array.isArray(header) ? header[0] : header;
  if (verifyToken(token, 'admin')) return next();
  return res.status(401).json({ error: 'Admin session expired. Please sign in again.' });
}

/**
 * Same as requireAdmin, but also accepts the bot access key (header x-bot-key) so a Telegram bot can use the routes it is
 * allowed to. Only routes that opt in with this middleware are reachable by the bot; passwords, 2-step login,
 * backups, gateway keys and wallet adjustments are never open to it.
 */
function requireAdminOrBot(req: Request, res: Response, next: NextFunction) {
  const botHeader = req.headers['x-bot-key'];
  const botKey = Array.isArray(botHeader) ? botHeader[0] : botHeader;
  if (botKey) {
    const st = db.getSettings();
    if (st.botApiKeyHash && safeEqual(hashOneTimeToken(botKey), st.botApiKeyHash)) {
      (req as any).viaBot = true;
      if (Date.now() - (st.botKeyLastUsedAt || 0) > 60_000) db.updateSettings({ botKeyLastUsedAt: Date.now() });
      return next();
    }
    return res.status(401).json({ error: 'Invalid bot key.' });
  }
  return requireAdmin(req, res, next);
}

/** Writes an entry to the admin activity log. Never put passwords or secrets in `details`. */
function audit(req: Request, action: string, target?: { type?: string; id?: string; label?: string }, details?: string) {
  try {
    db.addAuditLog({
      actor: (req as any).viaBot ? 'telegram-bot' : 'admin',
      action,
      targetType: target?.type,
      targetId: target?.id,
      targetLabel: target?.label,
      details: details?.slice(0, 500),
      ip: String(req.ip || req.socket.remoteAddress || '').slice(0, 64)
    });
  } catch (e) {
    console.error('audit log failed:', e);
  }
}

/** Checks the admin password: panel-set hash first, then the ADMIN_PASSWORD env var. */
async function checkAdminPassword(password: string): Promise<boolean> {
  const settings = db.getSettings();
  if (settings.adminPasswordHash) return verifyPassword(password, settings.adminPasswordHash);
  const envPw = process.env.ADMIN_PASSWORD || '';
  if (!envPw) return false;
  return safeEqual(password, envPw);
}

// ----------------------------------------------------
// Health Check & Public Config
// ----------------------------------------------------
app.get('/api/health', (req, res) => {
  res.json({
    status: 'ok',
    name: `${BRAND()} API`,
    database: db.mode,
    uptimeSeconds: Math.round(process.uptime()),
    timestamp: Date.now()
  });
});

// Search engines: what to index, and where the sitemap is. Private areas are excluded.
const PUBLIC_PAGES = ['/', '/services', '/how-it-works', '/faq', '/partner', '/partner/docs', '/terms', '/privacy', '/refund-policy', '/login', '/signup'];
const siteOrigin = (req: Request) => `${(req.headers['x-forwarded-proto'] as string) || req.protocol}://${req.get('host')}`;

app.get('/robots.txt', (req, res) => {
  const adminPath = process.env.ADMIN_PATH || '/staff-portal';
  res.type('text/plain').send(
    `User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /dashboard\nDisallow: /buy\nDisallow: /numbers\nDisallow: /orders\nDisallow: /wallet\nDisallow: /profile\nDisallow: ${adminPath}\n\nSitemap: ${siteOrigin(req)}/sitemap.xml\n`
  );
});

app.get('/sitemap.xml', (req, res) => {
  const origin = siteOrigin(req);
  const urls = PUBLIC_PAGES.map(p => `  <url><loc>${origin}${p === '/' ? '' : p}</loc></url>`).join('\n');
  res.type('application/xml').send(`<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls}\n</urlset>\n`);
});

app.get('/api/config', (req, res) => {
  const store = storeInfo(req); // set when the visitor is on a reseller's store
  res.json({
    brandName: store ? store.brandName : BRAND(),
    store,
    // Partner program / API switches from the admin panel (always off on a reseller's store)
    partner: store ? { reseller: false, api: false } : partnerFlags(),
    googleClientId: process.env.GOOGLE_CLIENT_ID || '',
    // The admin panel is never reachable from a reseller's store
    adminPath: store ? '/__not-here__' : (process.env.ADMIN_PATH || '/staff-portal'),
    emailEnabled: emailConfigured(),
    uploadsEnabled: cloudinaryConfigured()
  });
});

// ----------------------------------------------------
// Auth Routes
// ----------------------------------------------------
function newId() {
  return 'usr_' + Date.now() + '_' + Math.random().toString(36).substring(2, 7);
}

function recordLogin(user: User, req: Request) {
  return db.updateUser(user.id, {
    lastLoginAt: Date.now(),
    lastActiveAt: Date.now(),
    lastLoginIp: String(req.ip || req.socket.remoteAddress || '').slice(0, 64),
    loginCount: (user.loginCount || 0) + 1
  }) || user;
}

function randomTempPassword() {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789';
  let out = '';
  for (let i = 0; i < 10; i++) out += chars[Math.floor(Math.random() * chars.length)];
  return out;
}

function welcomeNotification(userId: string) {
  db.addNotification({
    id: 'notif_' + Date.now(),
    userId,
    title: `Welcome to ${BRAND()}`,
    message: 'Your account is ready. Fund your wallet to start ordering virtual numbers.',
    type: 'SYSTEM',
    read: false,
    createdAt: Date.now()
  });
}

app.post('/api/auth/signup', authLimiter, async (req, res) => {
  try {
    const { name, email, phone, password, acceptedTerms } = req.body || {};
    if (!name || !email || !password) {
      return res.status(400).json({ error: 'Name, email, and password are required.' });
    }
    if (acceptedTerms !== true) {
      return res.status(400).json({ error: 'Please accept the Terms of Service and Privacy Policy to create an account.' });
    }
    const cleanEmail = String(email).trim().toLowerCase();
    if (!isValidEmail(cleanEmail)) return res.status(400).json({ error: 'Please enter a valid email address.' });
    const pwError = validatePassword(password);
    if (pwError) return res.status(400).json({ error: pwError });
    if (db.getUserByEmail(cleanEmail)) {
      return res.status(400).json({ error: 'An account with this email already exists. Please sign in.' });
    }

    const verify = newOneTimeToken();
    const userId = newId();
    const newUser: User = {
      termsAcceptedAt: Date.now(),
      id: userId,
      name: String(name).trim().slice(0, 80),
      email: cleanEmail,
      phone: String(phone || '').trim().slice(0, 30),
      passwordHash: await hashPassword(String(password)),
      role: 'customer',
      balance: 0,
      isSuspended: false,
      createdAt: Date.now(),
      emailVerified: false,
      verifyTokenHash: verify.hash,
      ...referralFields(req)
    };

    db.addUser(newUser);
    welcomeNotification(userId);
    void mail.welcomeVerify(cleanEmail, newUser.name, verify.token);

    return res.json({ token: signToken(userId, 'user', USER_TOKEN_TTL), user: publicUser(newUser) });
  } catch (err: any) {
    console.error('signup error:', err);
    return res.status(500).json({ error: 'Signup failed. Please try again.' });
  }
});

app.post('/api/auth/login', authLimiter, async (req, res) => {
  try {
    const { email, password } = req.body || {};
    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required.' });
    }
    const user = db.getUserByEmail(String(email).trim().toLowerCase());
    const pw = String(password);
    const realOk = !!user && (await verifyPassword(pw, user.passwordHash));
    // A temporary password set by an admin also works until it expires. It leaves the real password untouched.
    const tempOk = !!user && !realOk && !!user.tempPassHash && (user.tempPassExpires || 0) > Date.now() &&
      (await verifyPassword(pw, user.tempPassHash));
    // Same message for unknown email and wrong password, and Google-only accounts have no password.
    if (!user || (!realOk && !tempOk)) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }
    if (user.isBanned) {
      return res.status(403).json({ error: `This account has been banned. Please contact ${BRAND()} support.` });
    }
    if (user.isSuspended) {
      return res.status(403).json({ error: `Account suspended. Please contact ${BRAND()} support.` });
    }
    // A customer from the old site logs in with the old password format once; from now on it is stored in the new, stronger format.
    if (realOk && isLegacyHash(user.passwordHash)) db.updateUser(user.id, { passwordHash: await hashPassword(pw) });
    // Admin access with a temporary password is not recorded as the customer's own login.
    const fresh = tempOk ? user : recordLogin(user, req);
    return res.json({ token: signToken(user.id, 'user', tempOk ? 60 * 60 * 4 : USER_TOKEN_TTL), user: publicUser(fresh) });
  } catch (err: any) {
    console.error('login error:', err);
    return res.status(500).json({ error: 'Login failed. Please try again.' });
  }
});

app.post('/api/auth/google', authLimiter, async (req, res) => {
  try {
    const { credential } = req.body || {};
    if (!credential) return res.status(400).json({ error: 'Missing Google credential.' });
    const g = await verifyGoogleIdToken(String(credential));

    let user = db.getUserByEmail(g.email);
    if (user) {
      if (user.isBanned) {
        return res.status(403).json({ error: `This account has been banned. Please contact ${BRAND()} support.` });
      }
      if (user.isSuspended) {
        return res.status(403).json({ error: `Account suspended. Please contact ${BRAND()} support.` });
      }
      // Google has verified this email, so link the account and mark it verified.
      user = db.updateUser(user.id, {
        googleId: g.sub,
        emailVerified: true,
        verifyTokenHash: null,
        avatarUrl: user.avatarUrl || g.picture
      })!;
    } else {
      user = {
        id: newId(),
        name: g.name.slice(0, 80),
        email: g.email,
        phone: '',
        passwordHash: '', // no password until the user sets one
        role: 'customer',
        balance: 0,
        isSuspended: false,
        createdAt: Date.now(),
        googleId: g.sub,
        avatarUrl: g.picture,
        emailVerified: true,
        ...referralFields(req)
      };
      db.addUser(user);
      welcomeNotification(user.id);
    }
    user = recordLogin(user, req);
    return res.json({ token: signToken(user.id, 'user', USER_TOKEN_TTL), user: publicUser(user) });
  } catch (err: any) {
    return res.status(401).json({ error: err.message || 'Google sign-in failed.' });
  }
});

app.post('/api/auth/verify-email', authLimiter, (req, res) => {
  const { token } = req.body || {};
  if (!token) return res.status(400).json({ error: 'Missing verification token.' });
  const hash = hashOneTimeToken(String(token));
  const user = db.getUsers().find(u => u.verifyTokenHash && u.verifyTokenHash === hash);
  if (!user) return res.status(400).json({ error: 'This verification link is invalid or already used.' });
  db.updateUser(user.id, { emailVerified: true, verifyTokenHash: null });
  res.json({ success: true });
});

app.post('/api/auth/resend-verification', mailLimiter, requireAuth, async (req, res) => {
  const user = (req as any).user as User;
  if (user.emailVerified) return res.json({ success: true });
  const verify = newOneTimeToken();
  db.updateUser(user.id, { verifyTokenHash: verify.hash });
  const sent = await mail.welcomeVerify(user.email, user.name, verify.token);
  res.json({ success: true, sent });
});

app.post('/api/auth/forgot-password', mailLimiter, async (req, res) => {
  const email = String((req.body || {}).email || '').trim().toLowerCase();
  const user = email ? db.getUserByEmail(email) : undefined;
  if (user && !user.isSuspended) {
    const t = newOneTimeToken();
    db.updateUser(user.id, { resetTokenHash: t.hash, resetExpires: Date.now() + 60 * 60 * 1000 });
    void mail.passwordReset(user.email, user.name, t.token);
  }
  // Always the same answer, so nobody can probe which emails have accounts.
  res.json({ success: true, message: 'If an account exists for that email, a reset link is on its way.' });
});

app.post('/api/auth/reset-password', authLimiter, async (req, res) => {
  const { token, password } = req.body || {};
  if (!token) return res.status(400).json({ error: 'Missing reset token.' });
  const pwError = validatePassword(password);
  if (pwError) return res.status(400).json({ error: pwError });
  const hash = hashOneTimeToken(String(token));
  const user = db.getUsers().find(u => u.resetTokenHash && u.resetTokenHash === hash);
  if (!user || !user.resetExpires || user.resetExpires < Date.now()) {
    return res.status(400).json({ error: 'This reset link is invalid or has expired. Please request a new one.' });
  }
  db.updateUser(user.id, {
    passwordHash: await hashPassword(String(password)),
    resetTokenHash: null,
    resetExpires: null,
    emailVerified: true // they proved control of the inbox
  });
  void mail.passwordChanged(user.email, user.name);
  res.json({ success: true });
});

app.get('/api/auth/me', requireAuth, (req, res) => {
  res.json({ user: publicUser((req as any).user as User) });
});

app.put('/api/auth/profile', requireAuth, async (req, res) => {
  const user = (req as any).user as User;
  const { name, phone, password, currentPassword } = req.body || {};

  const updates: Partial<User> = {};
  if (name) updates.name = String(name).trim().slice(0, 80);
  if (phone) updates.phone = String(phone).trim().slice(0, 30);
  if (password) {
    const pwError = validatePassword(password);
    if (pwError) return res.status(400).json({ error: pwError });
    // Accounts that already have a password must prove they know it.
    if (user.passwordHash && !(await verifyPassword(String(currentPassword || ''), user.passwordHash))) {
      return res.status(400).json({ error: 'Your current password is incorrect.' });
    }
    updates.passwordHash = await hashPassword(String(password));
  }

  const updated = db.updateUser(user.id, updates);
  if (!updated) return res.status(404).json({ error: 'User not found' });
  if (updates.passwordHash) void mail.passwordChanged(updated.email, updated.name);
  res.json({ user: publicUser(updated) });
});

// Notifications
app.get('/api/notifications', requireAuth, (req, res) => {
  const user = (req as any).user as User;
  const notifs = db.getNotifications(user.id);
  res.json({ notifications: notifs });
});

app.post('/api/notifications/read', requireAuth, (req, res) => {
  const user = (req as any).user as User;
  db.markNotificationsRead(user.id);
  res.json({ success: true });
});

// ----------------------------------------------------
// Services & Catalog Routes
// ----------------------------------------------------
app.get('/api/services/servers', (req, res) => {
  const allServers = numberProvider.getServers();
  // Filter for customer view: only enabled servers
  const available = allServers.filter(s => s.enabled);
  res.json({ servers: available });
});

app.get('/api/services/countries', async (req, res) => {
  try {
    const serverId = (req.query.server as any) || 'grizzly';
    const countries = await numberProvider.getCountries(serverId);
    res.json({ countries });
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to load countries' });
  }
});

app.get('/api/services/list', async (req, res) => {
  try {
    const serverId = (req.query.server as any) || 'grizzly';
    const countryId = String(req.query.country || '0');
    const services = await numberProvider.getServices(serverId, countryId);
    res.json({ services });
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to load services' });
  }
});

app.get('/api/services/pools', async (req, res) => {
  try {
    const serverId = (req.query.server as any) || 'grizzly';
    const countryId = String(req.query.country || '0');
    const service = String(req.query.service || 'wa');
    const pools = await numberProvider.getPools(serverId, countryId, service);
    res.json({ pools });
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to load number pools' });
  }
});

app.get('/api/services/price', async (req, res) => {
  try {
    const serverId = (req.query.server as any) || 'grizzly';
    const countryId = String(req.query.country || '0');
    const service = String(req.query.service || 'wa');
    const priceInfo = await numberProvider.getRealtimePrice(serverId, countryId, service);
    res.json(priceInfo);
  } catch (err: any) {
    res.status(500).json({ error: 'Failed to fetch price' });
  }
});

// ----------------------------------------------------
// Number Purchase & Order Management
// ----------------------------------------------------
app.post('/api/orders/buy', requireAuth, async (req, res) => {
  try {
    const user = (req as any).user as User;
    if (user.isRestricted) {
      return res.status(403).json({ error: `Your account is restricted and cannot buy numbers right now.${user.restrictReason ? ' Reason: ' + user.restrictReason : ''} Please contact support.` });
    }
    const { serverId, countryId, countryName, serviceCode, serviceName, expectedPrice } = req.body;
    const poolCost = Number(req.body.poolCost) > 0 ? Number(req.body.poolCost) : undefined;

    if (!serverId || !serviceCode) {
      return res.status(400).json({ error: 'Server and service are required.' });
    }

    // 1. Verify server is enabled by admin
    const settings = db.getSettings();
    if (serverId !== 'grizzly') {
      return res.status(400).json({ error: 'Please choose Grizzly SMS.' });
    }
    if (settings.grizzlyEnabled === false || !featureOn('bn1') || !grizzlyService.isConfigured()) {
      return res.status(400).json({ error: 'Numbers are temporarily unavailable. Please try again later.' });
    }

    // 2. Fetch live price
    const priceInfo = await numberProvider.getRealtimePrice(
      serverId,
      countryId,
      serviceCode,
      poolCost
    );

    let customerPrice = priceInfo.customerPrice;
    if (!priceInfo.available || !(customerPrice > 0)) {
      return res.status(400).json({ error: 'No numbers are available in this pool right now. Please pick another pool or country.' });
    }
    // Never charge more than the customer saw on screen.
    if (expectedPrice !== undefined && Number(expectedPrice) > 0 && customerPrice > Number(expectedPrice)) {
      return res.status(409).json({ error: `The price just changed to ₦${customerPrice.toLocaleString()}. You were not charged. Please check the new price and try again.`, priceChanged: true, newPrice: customerPrice });
    }

    { const paid = deal(req, res, customerPrice); if (paid === null) return; customerPrice = paid; }

    // 3. Check customer balance, then hold the money right away (so two quick purchases cannot overspend the wallet)
    const holder = db.getUserById(user.id)!;
    if (holder.balance < customerPrice) {
      return res.status(400).json({
        error: `Insufficient wallet balance. Price is ₦${customerPrice.toLocaleString()}, but your balance is ₦${holder.balance.toLocaleString()}. Please fund your wallet.`,
        requiredAmount: customerPrice,
        currentBalance: holder.balance
      });
    }
    db.updateUser(user.id, { balance: holder.balance - customerPrice });
    const releaseHold = () => {
      const u = db.getUserById(user.id);
      if (u) db.updateUser(user.id, { balance: u.balance + customerPrice });
    };

    // 4. Send purchase request to Grizzly SMS
    let purchaseResult: Awaited<ReturnType<typeof numberProvider.purchaseNumber>>;
    try {
      purchaseResult = await numberProvider.purchaseNumber(
        serverId,
        countryId,
        serviceCode,
        priceInfo.providerPrice,
        poolCost
      );
    } catch (e) {
      releaseHold();
      throw e;
    }

    if (!purchaseResult.success || !purchaseResult.providerOrderId || !purchaseResult.phoneNumber) {
      releaseHold();
      return res.status(400).json({
        error: purchaseResult.error || 'Carrier was unable to allocate a line. Your wallet was NOT charged. Please try another server or service.'
      });
    }

    // 5. The hold becomes the charge
    const newBalance = db.getUserById(user.id)!.balance;

    // 6. Create transaction record
    const txId = 'tx_pur_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6);
    db.addTransaction({
      id: txId,
      userId: user.id,
      type: 'PURCHASE',
      amount: customerPrice,
      balanceAfter: newBalance,
      description: `Purchased ${serviceName || serviceCode} number (${purchaseResult.phoneNumber})`,
      referenceId: purchaseResult.providerOrderId,
      createdAt: Date.now()
    });

    // 7. Create persistent order: 20-minute life, Cancel & Refund unlocks after CANCEL_LOCK_MS
    const orderId = 'ord_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6);
    const now = Date.now();
    const newOrder: Order = {
      id: orderId,
      orderNo: db.newOrderNo(),
      userId: user.id,
      customerName: user.name,
      customerEmail: user.email,
      serverId,
      serverName: 'Server 2 — All Countries',
      countryCode: countryId || 'US',
      countryName: countryName || 'Worldwide',
      serviceCode,
      serviceName: serviceName || serviceCode,
      providerOrderId: purchaseResult.providerOrderId,
      phoneNumber: purchaseResult.phoneNumber,
      providerPrice: purchaseResult.providerPrice || priceInfo.providerPrice,
      customerPrice,
      status: 'WAITING_SMS',
      otpCode: null,
      createdAt: now,
      expiresAt: now + NUMBER_LIFETIME_MS, // 20 minutes; refunded automatically if no code by then
      cancelAvailableAt: now + CANCEL_LOCK_MS,
      receivedAt: null,
      cancelledAt: null,
      refunded: false,
      refundAmount: 0,
      refundTxId: null
    };

    db.addOrder(newOrder);

    // 8. Add user notification
    db.addNotification({
      id: 'notif_' + Date.now(),
      userId: user.id,
      title: 'Number Allocated Successfully!',
      message: `Your number ${newOrder.phoneNumber} for ${newOrder.serviceName} is active. Waiting for your verification SMS.`,
      type: 'PURCHASE_SUCCESS',
      read: false,
      createdAt: now
    });

    return res.json({
      success: true,
      order: newOrder,
      newBalance
    });
  } catch (err: any) {
    return res.status(500).json({ error: err.message || 'Purchase failed' });
  }
});

app.get('/api/orders/my', requireAuth, (req, res) => {
  const user = (req as any).user as User;
  const orders = db.getOrdersByUserId(user.id);
  res.json({ orders });
});

app.get('/api/orders/active', requireAuth, (req, res) => {
  const user = (req as any).user as User;
  const orders = db.getOrdersByUserId(user.id).filter(o => o.status === 'WAITING_SMS');
  res.json({ orders });
});

app.post('/api/orders/:id/cancel', requireAuth, async (req, res) => {
  try {
    const user = (req as any).user as User;
    const orderId = req.params.id;
    const order = db.getOrderById(orderId);

    if (!order) {
      return res.status(404).json({ error: 'Order not found' });
    }

    if (order.userId !== user.id) {
      return res.status(403).json({ error: 'Unauthorized access to this order.' });
    }

    if (order.status !== 'WAITING_SMS') {
      return res.status(400).json({
        error: `Order cannot be cancelled. Current status is ${order.status}.`
      });
    }

    // MANDATE: "once code is detected the number cannot be cancelled"
    if (order.otpCode) {
      return res.status(400).json({
        error: 'Cannot cancel order: Verification SMS code has already been detected. Completed lines cannot be cancelled.'
      });
    }

    // Cancel & Refund is locked for the first few minutes (the provider refuses early cancels).
    const opensAt = cancelOpensAt(order);
    if (Date.now() < opensAt) {
      return res.status(400).json({
        error: `Cancel & Refund unlocks in ${waitText(opensAt - Date.now())}. Please wait for the timer.`,
        cancelAvailableAt: opensAt
      });
    }

    // After 20 minutes the number is refunded automatically, so nothing to do here.
    if (Date.now() >= order.expiresAt) {
      return res.status(400).json({ error: 'This number has expired. If no code arrived, your refund is being returned to your wallet automatically.' });
    }

    // Release the line at the provider before refunding the customer
    const cancelRes = await numberProvider.cancelOrder(order.serverId, order.providerOrderId);
    if (!cancelRes.success) {
      return res.status(400).json({ error: cancelRes.message || 'This number cannot be cancelled right now. Please try again in a moment.' });
    }

    // Exactly-once refund (re-checks the order after the provider call)
    const done = refundNumberOrder(order.id, 'CANCELLED', 'Refund for cancelled number');
    if (done) {
      return res.json({
        success: true,
        message: 'Order cancelled successfully and funds refunded to your wallet.',
        order: done.order,
        newBalance: done.newBalance
      });
    }

    const latest = db.getOrderById(order.id) || order;
    return res.json({ success: true, order: latest, newBalance: db.getUserById(user.id)?.balance ?? user.balance });
  } catch (err: any) {
    return res.status(500).json({ error: err.message || 'Failed to cancel order' });
  }
});

// ----------------------------------------------------
// Wallet & Funding Routes
// ----------------------------------------------------
app.get('/api/wallet/summary', requireAuth, (req, res) => {
  const user = (req as any).user as User;
  const txs = db.getTransactionsByUserId(user.id);
  const orders = db.getOrdersByUserId(user.id);
  const activeOrders = orders.filter(o => o.status === 'WAITING_SMS');
  const completedOrders = orders.filter(o => o.status === 'COMPLETED');

  const totalSpent = orders
    .filter(o => o.status === 'COMPLETED' || (o.status === 'WAITING_SMS' && !o.refunded))
    .reduce((sum, o) => sum + o.customerPrice, 0);

  const totalDeposited = txs
    .filter(t => t.type === 'DEPOSIT')
    .reduce((sum, t) => sum + t.amount, 0);

  res.json({
    balance: user.balance,
    activeNumbersCount: activeOrders.length,
    waitingOtpsCount: activeOrders.length,
    completedOrdersCount: completedOrders.length,
    totalOrdersCount: orders.length,
    totalSpent,
    totalDeposited,
    recentTransactions: txs.slice(0, 10)
  });
});

app.get('/api/wallet/transactions', requireAuth, (req, res) => {
  const user = (req as any).user as User;
  const txs = db.getTransactionsByUserId(user.id);
  res.json({ transactions: txs });
});

app.post('/api/wallet/fund-request', requireAuth, async (req, res) => {
  try {
    const user = (req as any).user as User;
    if (user.isRestricted) {
      return res.status(403).json({ error: 'Your account is restricted and cannot submit deposits right now. Please contact support.' });
    }
    const { amount, paymentMethodId, receiptUrl, referenceNote } = req.body;

    const numAmount = Number(amount);
    if (!numAmount || numAmount < 100) {
      return res.status(400).json({ error: 'Minimum wallet funding amount is ₦100.' });
    }

    const pm = db.getPaymentMethodById(paymentMethodId);
    if (!pm) {
      return res.status(400).json({ error: 'Selected payment method not found.' });
    }

    // Receipt images are stored on Cloudinary, never in the database.
    let storedReceiptUrl = '';
    if (receiptUrl) {
      storedReceiptUrl = String(receiptUrl).startsWith('data:')
        ? await uploadReceipt(String(receiptUrl))
        : /^https:\/\//.test(String(receiptUrl)) ? String(receiptUrl) : '';
    }

    // Generate persistent funding ID (e.g. FUND-48192)
    const fundId = `FUND-${Math.floor(10000 + Math.random() * 90000)}`;

    const fundingRequest: FundingRequest = {
      id: fundId,
      userId: user.id,
      customerName: user.name,
      customerEmail: user.email,
      amount: numAmount,
      paymentMethodId: pm.id,
      paymentMethodName: `${pm.title} (${pm.bankName})`,
      accountDetails: {
        bankName: pm.bankName,
        accountName: pm.accountName,
        accountNumber: pm.accountNumber
      },
      receiptUrl: storedReceiptUrl,
      referenceNote: String(referenceNote || '').slice(0, 300),
      status: 'PENDING',
      rejectReason: null,
      createdAt: Date.now(),
      reviewedAt: null,
      reviewedBy: null
    };

    db.addFundingRequest(fundingRequest);

    // Send instant Telegram notification to Admin
    sendTelegramFundingAlert(fundingRequest).catch(err => {
      console.error('Telegram dispatch error:', err);
    });

    db.addNotification({
      id: 'notif_' + Date.now(),
      userId: user.id,
      title: 'Deposit Receipt Submitted',
      message: `Your deposit request for ₦${numAmount.toLocaleString()} (${fundId}) has been received. Our automated verification desk will approve it shortly.`,
      type: 'SYSTEM',
      read: false,
      createdAt: Date.now()
    });

    void mail.depositReceived(user.email, user.name, numAmount, fundingRequest.id);

    return res.json({
      success: true,
      request: fundingRequest
    });
  } catch (err: any) {
    if (err instanceof UploadError) return res.status(err.status).json({ error: err.message });
    console.error('fund-request error:', err);
    return res.status(500).json({ error: 'Failed to submit funding request' });
  }
});

app.get('/api/wallet/fund-requests', requireAuth, (req, res) => {
  const user = (req as any).user as User;
  const requests = db.getFundingRequestsByUserId(user.id);
  res.json({ requests });
});

// Payment Methods for Customers
app.get('/api/payment-methods', (req, res) => {
  const activeMethods = db.getPaymentMethods(true);
  res.json({ paymentMethods: activeMethods });
});

// Support Settings
app.get('/api/support-settings', (req, res) => {
  const settings = db.getSettings();
  const store = storeInfo(req);
  // On a reseller's store, customers contact the reseller, not the main site
  if (store) {
    return res.json({
      supportTelegramBot: '', supportTelegramEnabled: false, supportWhatsappEnabled: true,
      whatsappNumber: store.whatsapp, whatsappSupportName: store.brandName, whatsappDefaultMessage: `Hello ${store.brandName}, I need help with my account.`
    });
  }
  res.json({
    supportTelegramBot: settings.supportTelegramBot || '',
    supportTelegramEnabled: settings.supportTelegramEnabled !== false,
    supportWhatsappEnabled: settings.supportWhatsappEnabled !== false,
    whatsappNumber: settings.whatsappNumber,
    whatsappSupportName: settings.whatsappSupportName,
    whatsappDefaultMessage: settings.whatsappDefaultMessage
  });
});

// ----------------------------------------------------
// Admin Routes (protected by a signed admin session token)
// ----------------------------------------------------
const MAX_ADMIN_FAILS = 5;
const ADMIN_LOCK_MS = 15 * 60_000;

app.post('/api/admin/verify', adminLimiter, async (req, res) => {
  const { password, code } = req.body || {};
  const settings = db.getSettings();
  if (!settings.adminPasswordHash && !process.env.ADMIN_PASSWORD) {
    return res.status(503).json({ error: 'Admin access is not configured. Set ADMIN_PASSWORD in the server environment.' });
  }
  // Locked after repeated wrong attempts
  if ((settings.adminLockedUntil || 0) > Date.now()) {
    const mins = Math.ceil(((settings.adminLockedUntil || 0) - Date.now()) / 60_000);
    return res.status(429).json({ error: `Admin login is locked after too many wrong attempts. Try again in ${mins} minute${mins === 1 ? '' : 's'}.` });
  }
  const fail = (message: string, why: string) => {
    const fails = (settings.adminFailedLogins || 0) + 1;
    if (fails >= MAX_ADMIN_FAILS) {
      db.updateSettings({ adminFailedLogins: 0, adminLockedUntil: Date.now() + ADMIN_LOCK_MS });
      audit(req, 'ADMIN_LOGIN_LOCKED', undefined, `Locked for 15 minutes after ${MAX_ADMIN_FAILS} failed attempts (${why})`);
      return res.status(429).json({ error: 'Too many wrong attempts. Admin login is locked for 15 minutes.' });
    }
    db.updateSettings({ adminFailedLogins: fails });
    audit(req, 'ADMIN_LOGIN_FAILED', undefined, why);
    return res.status(401).json({ error: `${message} (${MAX_ADMIN_FAILS - fails} attempt${MAX_ADMIN_FAILS - fails === 1 ? '' : 's'} left)` });
  };

  if (!password || !(await checkAdminPassword(String(password)))) {
    return fail('Incorrect admin password.', 'wrong password');
  }
  if (settings.adminTotpEnabled && settings.adminTotpSecret) {
    if (!code) return res.json({ success: false, requires2fa: true });
    if (!verifyTotp(settings.adminTotpSecret, String(code))) {
      return fail('Incorrect verification code.', 'wrong 2-step code');
    }
  }
  db.updateSettings({ adminFailedLogins: 0, adminLockedUntil: 0 });
  audit(req, 'ADMIN_LOGIN', undefined, settings.adminTotpEnabled ? 'Signed in with 2-step verification' : 'Signed in');
  return res.json({ success: true, message: 'Admin authenticated', adminToken: signToken('admin', 'admin', ADMIN_TOKEN_TTL) });
});

app.get('/api/admin/dashboard', requireAdminOrBot, async (req, res) => {
  try {
    const users = db.getUsers();
    const orders = db.getOrders();
    const funding = db.getFundingRequests();
    const txs = db.getTransactions();
    const settings = db.getSettings();

    const activeUsers = users.filter(u => !u.isSuspended).length;
    const totalDepositsApproved = funding
      .filter(f => f.status === 'APPROVED')
      .reduce((sum, f) => sum + f.amount, 0);

    const pendingFundingCount = funding.filter(f => f.status === 'PENDING').length;
    const totalOrders = orders.length;
    const activeOrders = orders.filter(o => o.status === 'WAITING_SMS').length;
    const completedOrders = orders.filter(o => o.status === 'COMPLETED').length;
    const cancelledOrders = orders.filter(o => o.status === 'CANCELLED' || o.status === 'EXPIRED').length;
    const refundsTotal = orders.filter(o => o.refunded).reduce((sum, o) => sum + o.refundAmount, 0);

    const grossRevenue = orders.filter(o => o.status === 'COMPLETED').reduce((sum, o) => sum + o.customerPrice, 0);
    const providerCosts = orders.filter(o => o.status === 'COMPLETED').reduce((sum, o) => sum + o.providerPrice, 0);
    const estimatedMarkupProfit = grossRevenue - providerCosts;

    // Provider balance check
    const providerBalanceRes = await numberProvider.getBalance();

    res.json({
      totalCustomers: users.length,
      activeCustomers: activeUsers,
      walletFundingTotal: totalDepositsApproved,
      pendingFundingCount,
      totalOrders,
      activeOrders,
      completedOrders,
      cancelledOrders,
      refundsTotal,
      grossRevenue,
      estimatedMarkupProfit,
      providerBalance: providerBalanceRes.balance,
      providerBalanceCurrency: providerBalanceRes.currency,
      providerStatus: providerBalanceRes.success ? 'CONNECTED' : 'DISCONNECTED',
    });
  } catch (err: any) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/admin/users', requireAdminOrBot, (req, res) => {
  const q = String(req.query.search || '').trim().toLowerCase();
  const status = String(req.query.status || '');
  let list = db.getUsers();
  if (q) {
    list = list.filter(u =>
      u.name.toLowerCase().includes(q) ||
      u.email.toLowerCase().includes(q) ||
      (u.phone || '').toLowerCase().includes(q) ||
      u.id.toLowerCase().includes(q)
    );
  }
  if (status === 'banned') list = list.filter(u => u.isBanned);
  else if (status === 'restricted') list = list.filter(u => u.isRestricted);
  else if (status === 'suspended') list = list.filter(u => u.isSuspended);
  else if (status === 'active') list = list.filter(u => !u.isBanned && !u.isSuspended && !u.isRestricted);

  const users = list
    .map(u => {
      const orders = db.getOrdersByUserId(u.id);
      const funding = db.getFundingRequestsByUserId(u.id);
      return {
        ...publicUser(u),
        tempPasswordActive: !!u.tempPassHash && (u.tempPassExpires || 0) > Date.now(),
        ordersCount: orders.length,
        fundingCount: funding.length
      };
    })
    .sort((a, b) => b.createdAt - a.createdAt);
  res.json({ users });
});

/** Full history of one customer, from the day the account was created. */
app.get('/api/admin/users/:id/details', requireAdminOrBot, (req, res) => {
  const user = db.getUserById(req.params.id);
  if (!user) return res.status(404).json({ error: 'User not found' });
  const orders = db.getOrdersByUserId(user.id).sort((a, b) => b.createdAt - a.createdAt);
  const transactions = db.getTransactionsByUserId(user.id).sort((a, b) => b.createdAt - a.createdAt);
  const funding = db.getFundingRequestsByUserId(user.id).sort((a, b) => b.createdAt - a.createdAt);
  const sum = (arr: number[]) => arr.reduce((a, b) => a + b, 0);
  const summary = {
    totalOrders: orders.length,
    completedOrders: orders.filter(o => o.status === 'COMPLETED').length,
    cancelledOrders: orders.filter(o => o.status === 'CANCELLED' || o.status === 'EXPIRED').length,
    totalSpent: sum(orders.filter(o => o.status === 'COMPLETED').map(o => o.customerPrice)),
    totalRefunded: sum(orders.filter(o => o.refunded).map(o => o.refundAmount)),
    totalDeposited: sum(funding.filter(f => f.status === 'APPROVED').map(f => f.amount)),
    pendingDeposits: funding.filter(f => f.status === 'PENDING').length
  };
  res.json({
    user: {
      ...publicUser(user),
      tempPasswordActive: !!user.tempPassHash && (user.tempPassExpires || 0) > Date.now(),
      tempPasswordExpires: user.tempPassExpires || null
    },
    summary,
    orders,
    transactions,
    funding
  });
});

app.post('/api/admin/users/:id/toggle-suspend', requireAdmin, (req, res) => {
  const user = db.getUserById(req.params.id);
  if (!user) return res.status(404).json({ error: 'User not found' });

  const updated = db.updateUser(user.id, { isSuspended: !user.isSuspended });
  audit(req, updated?.isSuspended ? 'USER_SUSPENDED' : 'USER_UNSUSPENDED', { type: 'user', id: user.id, label: user.email });
  res.json({ user: updated && publicUser(updated) });
});

app.post('/api/admin/users/:id/ban', requireAdmin, (req, res) => {
  const user = db.getUserById(req.params.id);
  if (!user) return res.status(404).json({ error: 'User not found' });
  const ban = req.body?.ban !== false;
  const reason = String(req.body?.reason || '').trim().slice(0, 300);
  if (ban && !reason) return res.status(400).json({ error: 'Please give a reason for the ban.' });
  const updated = db.updateUser(user.id, ban
    ? { isBanned: true, banReason: reason, bannedAt: Date.now() }
    : { isBanned: false, banReason: '', bannedAt: null });
  audit(req, ban ? 'USER_BANNED' : 'USER_UNBANNED', { type: 'user', id: user.id, label: user.email }, ban ? reason : undefined);
  res.json({ user: updated && publicUser(updated) });
});

app.post('/api/admin/users/:id/restrict', requireAdmin, (req, res) => {
  const user = db.getUserById(req.params.id);
  if (!user) return res.status(404).json({ error: 'User not found' });
  const restrict = req.body?.restrict !== false;
  const reason = String(req.body?.reason || '').trim().slice(0, 300);
  if (restrict && !reason) return res.status(400).json({ error: 'Please give a reason for the restriction.' });
  const updated = db.updateUser(user.id, restrict
    ? { isRestricted: true, restrictReason: reason, restrictedAt: Date.now() }
    : { isRestricted: false, restrictReason: '', restrictedAt: null });
  audit(req, restrict ? 'USER_RESTRICTED' : 'USER_UNRESTRICTED', { type: 'user', id: user.id, label: user.email }, restrict ? reason : undefined);
  if (restrict) {
    db.addNotification({
      id: 'notif_' + Date.now(),
      userId: user.id,
      title: 'Account restricted',
      message: `Your account has been restricted: buying numbers and new deposits are paused. ${reason}`,
      type: 'SYSTEM',
      read: false,
      createdAt: Date.now()
    });
  }
  res.json({ user: updated && publicUser(updated) });
});

app.post('/api/admin/users/:id/note', requireAdmin, (req, res) => {
  const user = db.getUserById(req.params.id);
  if (!user) return res.status(404).json({ error: 'User not found' });
  const updated = db.updateUser(user.id, { adminNote: String(req.body?.note || '').slice(0, 1000) });
  audit(req, 'USER_NOTE_UPDATED', { type: 'user', id: user.id, label: user.email });
  res.json({ user: updated && publicUser(updated) });
});

/** Sets (or clears) a temporary password the admin can use to sign in as this customer. */
app.post('/api/admin/users/:id/temp-password', requireAdmin, async (req, res) => {
  const user = db.getUserById(req.params.id);
  if (!user) return res.status(404).json({ error: 'User not found' });
  if (req.body?.clear) {
    db.updateUser(user.id, { tempPassHash: null, tempPassExpires: null });
    audit(req, 'TEMP_PASSWORD_REVOKED', { type: 'user', id: user.id, label: user.email });
    return res.json({ success: true, cleared: true });
  }
  const custom = String(req.body?.password || '').trim();
  if (custom && custom.length < 6) return res.status(400).json({ error: 'A temporary password needs at least 6 characters.' });
  const password = custom || randomTempPassword();
  const hours = Math.min(72, Math.max(1, Number(req.body?.hours) || 2));
  const expires = Date.now() + hours * 3600_000;
  db.updateUser(user.id, { tempPassHash: await hashPassword(password), tempPassExpires: expires });
  audit(req, 'TEMP_PASSWORD_CREATED', { type: 'user', id: user.id, label: user.email }, `Valid for ${hours} hour(s)`);
  res.json({ success: true, password, expiresAt: expires, email: user.email });
});

/** Opens the customer panel as this customer for one hour. Not recorded as a customer login. */
app.post('/api/admin/users/:id/impersonate', requireAdmin, (req, res) => {
  const user = db.getUserById(req.params.id);
  if (!user) return res.status(404).json({ error: 'User not found' });
  audit(req, 'IMPERSONATED_CUSTOMER', { type: 'user', id: user.id, label: user.email }, 'Opened customer panel for 1 hour');
  res.json({ token: signToken(user.id, 'user', 60 * 60), user: publicUser(user) });
});

app.post('/api/admin/users/:id/adjust-wallet', requireAdmin, (req, res) => {
  const { amount, reason } = req.body;
  const user = db.getUserById(req.params.id);
  if (!user) return res.status(404).json({ error: 'User not found' });

  const numAmount = Number(amount);
  if (isNaN(numAmount) || numAmount === 0) {
    return res.status(400).json({ error: 'Valid non-zero adjustment amount is required.' });
  }
  if (!reason || !String(reason).trim()) {
    return res.status(400).json({ error: 'A clear reason is required for manual wallet adjustments.' });
  }

  const newBalance = Math.max(0, user.balance + numAmount);
  db.updateUser(user.id, { balance: newBalance });
  audit(req, 'WALLET_ADJUSTED', { type: 'user', id: user.id, label: user.email }, `${numAmount > 0 ? '+' : ''}${numAmount} (balance ${user.balance} to ${newBalance}). Reason: ${String(reason).trim()}`);

  const txId = 'tx_adj_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6);
  db.addTransaction({
    id: txId,
    userId: user.id,
    type: 'ADMIN_ADJUSTMENT',
    amount: numAmount,
    balanceAfter: newBalance,
    description: `Manual adjustment by admin: ${reason}`,
    referenceId: txId,
    createdAt: Date.now()
  });

  db.addNotification({
    id: 'notif_' + Date.now(),
    userId: user.id,
    title: 'Wallet Balance Adjusted',
    message: `Your wallet balance was adjusted by ₦${numAmount.toLocaleString()} (${numAmount > 0 ? 'Credit' : 'Debit'}). Reason: ${reason}. New balance: ₦${newBalance.toLocaleString()}.`,
    type: 'SYSTEM',
    read: false,
    createdAt: Date.now()
  });

  res.json({ success: true, newBalance });
});

app.get('/api/admin/orders', requireAdminOrBot, (req, res) => {
  const { server, status, search } = req.query;
  let orders = db.getOrders();

  if (server) {
    orders = orders.filter(o => o.serverId === server);
  }
  if (status) {
    orders = orders.filter(o => o.status === status);
  }
  if (search) {
    const q = String(search).toLowerCase();
    orders = orders.filter(o =>
      o.phoneNumber.toLowerCase().includes(q) ||
      o.customerName.toLowerCase().includes(q) ||
      o.customerEmail.toLowerCase().includes(q) ||
      o.providerOrderId.toLowerCase().includes(q) ||
      o.id.toLowerCase().includes(q) ||
      (o.orderNo || '').toLowerCase().includes(q.replace(/^#/, '')) ||
      o.userId.toLowerCase().includes(q) ||
      (o.otpCode || '').toLowerCase().includes(q) ||
      o.serviceName.toLowerCase().includes(q)
    );
  }

  res.json({ orders: orders.sort((a, b) => b.createdAt - a.createdAt) });
});

app.get('/api/admin/funding-requests', requireAdminOrBot, (req, res) => {
  const requests = db.getFundingRequests();
  res.json({ requests });
});

app.post('/api/admin/funding-requests/:id/approve', requireAdminOrBot, (req, res) => {
  const request = db.getFundingRequestById(req.params.id);
  if (!request) return res.status(404).json({ error: 'Funding request not found' });

  // IDEMPOTENCY CHECK: Do not credit twice!
  if (request.status === 'APPROVED') {
    return res.status(400).json({ error: 'This deposit request has already been approved and credited.' });
  }

  const user = db.getUserById(request.userId);
  if (!user) return res.status(404).json({ error: 'Customer account not found' });

  // Credit user wallet
  const newBalance = user.balance + request.amount;
  db.updateUser(user.id, { balance: newBalance });

  // Log deposit transaction
  const txId = 'tx_dep_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6);
  db.addTransaction({
    id: txId,
    userId: user.id,
    type: 'DEPOSIT',
    amount: request.amount,
    balanceAfter: newBalance,
    description: `Wallet funded via ${request.paymentMethodName} (Req: ${request.id})`,
    referenceId: request.id,
    createdAt: Date.now()
  });

  audit(req, 'DEPOSIT_APPROVED', { type: 'user', id: user.id, label: user.email }, `₦${request.amount} via ${request.paymentMethodName} (request ${request.id})`);

  // Update request status
  db.updateFundingRequest(request.id, {
    status: 'APPROVED',
    reviewedAt: Date.now(),
    reviewedBy: 'Admin'
  });

  // Notify customer
  db.addNotification({
    id: 'notif_' + Date.now(),
    userId: user.id,
    title: 'Wallet Deposit Approved! 💰',
    message: `Your deposit of ₦${request.amount.toLocaleString()} has been confirmed and credited to your wallet. You can now purchase numbers.`,
    type: 'FUNDING_APPROVED',
    read: false,
    createdAt: Date.now()
  });

  void mail.depositApproved(user.email, user.name, request.amount, newBalance);
  res.json({ success: true, message: 'Funding approved and wallet credited exactly once.' });
});

app.post('/api/admin/funding-requests/:id/reject', requireAdminOrBot, (req, res) => {
  const { reason } = req.body;
  const request = db.getFundingRequestById(req.params.id);
  if (!request) return res.status(404).json({ error: 'Funding request not found' });

  if (request.status === 'APPROVED') {
    return res.status(400).json({ error: 'Cannot reject an already approved request.' });
  }

  db.updateFundingRequest(request.id, {
    status: 'REJECTED',
    rejectReason: reason || 'Receipt verification failed or payment not received.',
    reviewedAt: Date.now(),
    reviewedBy: 'Admin'
  });
  audit(req, 'DEPOSIT_REJECTED', { type: 'user', id: request.userId }, `₦${request.amount}. Reason: ${reason || 'not given'}`);

  db.addNotification({
    id: 'notif_' + Date.now(),
    userId: request.userId,
    title: 'Wallet Deposit Declined',
    message: `Your deposit request for ₦${request.amount.toLocaleString()} was declined. Reason: ${reason || 'Receipt unverified'}. Please contact support if you believe this is an error.`,
    type: 'FUNDING_REJECTED',
    read: false,
    createdAt: Date.now()
  });

  const rejectedUser = db.getUserById(request.userId);
  if (rejectedUser) {
    void mail.depositRejected(rejectedUser.email, rejectedUser.name, request.amount, reason || 'Receipt unverified');
  }
  res.json({ success: true, message: 'Funding request marked as rejected.' });
});

// Payment Methods Admin
app.get('/api/admin/payment-methods', requireAdmin, (req, res) => {
  const methods = db.getPaymentMethods(false);
  res.json({ paymentMethods: methods });
});

app.post('/api/admin/payment-methods', requireAdmin, (req, res) => {
  const { title, type, bankName, accountName, accountNumber, instructions, isActive } = req.body;
  const pm = {
    id: 'pm_' + Date.now(),
    title: title || 'Bank Account',
    type: type || 'BANK',
    bankName: bankName || '',
    accountName: accountName || '',
    accountNumber: accountNumber || '',
    instructions: instructions || '',
    isActive: isActive !== undefined ? isActive : true,
    sortOrder: db.getPaymentMethods().length + 1
  };
  db.addPaymentMethod(pm);
  audit(req, 'PAYMENT_METHOD_ADDED', { type: 'payment-method', id: pm.id, label: pm.title });
  res.json({ success: true, paymentMethod: pm });
});

app.put('/api/admin/payment-methods/:id', requireAdmin, (req, res) => {
  const updated = db.updatePaymentMethod(req.params.id, req.body);
  if (!updated) return res.status(404).json({ error: 'Payment method not found' });
  audit(req, 'PAYMENT_METHOD_UPDATED', { type: 'payment-method', id: updated.id, label: updated.title });
  res.json({ success: true, paymentMethod: updated });
});

app.delete('/api/admin/payment-methods/:id', requireAdmin, (req, res) => {
  const ok = db.deletePaymentMethod(req.params.id);
  audit(req, 'PAYMENT_METHOD_DELETED', { type: 'payment-method', id: req.params.id });
  res.json({ success: ok });
});

// Admin Settings & Server Toggles
app.get('/api/admin/settings', requireAdmin, (req, res) => {
  const { adminPasswordHash: _h, adminTotpSecret: _ts, adminTotpPending: _tp, botApiKeyHash: _bk, boost: _bo, market: _mk, extras: _ex, smsCool: _smsc, otpSuite: _otps, vtu: _vtu, ...settings } = db.getSettings();
  res.json({ settings });
});

app.put('/api/admin/settings', requireAdmin, (req, res) => {
  const {
    grizzlyApiKey,
    grizzlyEnabled,
    usdToNgn,
    markupType,
    markupValue,
    telegramBotToken,
    telegramChatId,
    telegramEnabled,
    supportTelegramBot,
    supportTelegramEnabled,
    supportWhatsappEnabled,
    whatsappNumber,
    whatsappSupportName,
    whatsappDefaultMessage
  } = req.body;

  const updates: any = {};
  if (grizzlyApiKey !== undefined) updates.grizzlyApiKey = String(grizzlyApiKey).trim();
  if (grizzlyEnabled !== undefined) updates.grizzlyEnabled = Boolean(grizzlyEnabled);
  if (usdToNgn !== undefined) {
    const r = Number(usdToNgn);
    if (!Number.isFinite(r) || r < 1 || r > 100000) return res.status(400).json({ error: 'Enter a dollar rate between 1 and 100,000.' });
    updates.usdToNgn = r;
  }
  if (markupType !== undefined) updates.markupType = markupType;
  if (markupValue !== undefined) updates.markupValue = Number(markupValue);
  if (telegramBotToken !== undefined) updates.telegramBotToken = String(telegramBotToken).trim();
  if (telegramChatId !== undefined) updates.telegramChatId = String(telegramChatId).trim();
  if (telegramEnabled !== undefined) updates.telegramEnabled = Boolean(telegramEnabled);
  if (supportTelegramBot !== undefined) {
    // accepts @name, name or https://t.me/name; stored as the bare username
    const name = String(supportTelegramBot).trim().replace(/^https?:\/\/(www\.)?(t|telegram)\.me\//i, '').replace(/^@/, '').replace(/[/?].*$/, '');
    if (name && !/^[A-Za-z][A-Za-z0-9_]{4,31}$/.test(name)) return res.status(400).json({ error: 'Enter the bot username, for example MarvelNumsSupportBot.' });
    updates.supportTelegramBot = name;
  }
  if (supportTelegramEnabled !== undefined) updates.supportTelegramEnabled = Boolean(supportTelegramEnabled);
  if (supportWhatsappEnabled !== undefined) updates.supportWhatsappEnabled = Boolean(supportWhatsappEnabled);
  if (whatsappNumber !== undefined) updates.whatsappNumber = String(whatsappNumber).trim();
  if (whatsappSupportName !== undefined) updates.whatsappSupportName = String(whatsappSupportName).trim();
  if (whatsappDefaultMessage !== undefined) updates.whatsappDefaultMessage = String(whatsappDefaultMessage).trim();

  const newSettings = db.updateSettings(updates);
  const { adminPasswordHash: _h, adminTotpSecret: _ts, adminTotpPending: _tp, botApiKeyHash: _bk, boost: _bo, market: _mk, extras: _ex, smsCool: _smsc, otpSuite: _otps, vtu: _vtu, ...safeSettings } = newSettings;
  audit(req, 'SETTINGS_UPDATED', undefined, 'Fields: ' + Object.keys(updates).join(', '));
  res.json({ success: true, settings: safeSettings });
});

// =====================================================================
// ONLINE PAYMENTS: Paystack, Flutterwave, Kora, Monnify
// A wallet is only ever credited after we ask the gateway directly whether the payment succeeded.
// =====================================================================
const ENV_GATEWAY_KEYS: Record<GatewayId, () => GatewayConfig> = {
  paystack: () => ({ secretKey: process.env.PAYSTACK_SECRET_KEY, publicKey: process.env.PAYSTACK_PUBLIC_KEY }),
  flutterwave: () => ({ secretKey: process.env.FLUTTERWAVE_SECRET_KEY, publicKey: process.env.FLUTTERWAVE_PUBLIC_KEY, webhookSecret: process.env.FLUTTERWAVE_SECRET_HASH }),
  kora: () => ({ secretKey: process.env.KORA_SECRET_KEY, publicKey: process.env.KORA_PUBLIC_KEY }),
  monnify: () => ({ apiKey: process.env.MONNIFY_API_KEY, secretKey: process.env.MONNIFY_SECRET_KEY, contractCode: process.env.MONNIFY_CONTRACT_CODE })
};

/** Keys saved in the admin panel win; environment variables are the fallback. */
function gatewayConfig(id: GatewayId): GatewayConfig {
  const saved = db.getSettings().gateways?.[id] || {};
  const env = ENV_GATEWAY_KEYS[id]();
  const pick = <K extends keyof GatewayConfig>(k: K) => (saved[k] as any) || (env[k] as any) || undefined;
  return {
    enabled: !!saved.enabled,
    secretKey: pick('secretKey'), publicKey: pick('publicKey'), apiKey: pick('apiKey'),
    contractCode: pick('contractCode'), webhookSecret: pick('webhookSecret'),
    sandbox: saved.sandbox ?? (process.env.MONNIFY_SANDBOX === 'true'),
    minAmount: saved.minAmount
  };
}
const gatewayActive = (id: GatewayId) => { const c = gatewayConfig(id); return !!c.enabled && isConfigured(id, c); };
const publicOrigin = (req: Request) => (process.env.PUBLIC_URL || process.env.APP_URL || siteOrigin(req)).replace(/\/+$/, '');
const MAX_ONLINE_AMOUNT = 2_000_000;
const DEFAULT_MIN_ONLINE = 100;

/** Credits the wallet exactly once. The status flips to SUCCESS before any money moves, in one synchronous step, so two checks at once cannot double-credit. */
function creditGatewayPayment(paymentId: string, paid: number): { credited: boolean; amount: number } {
  const p = db.getGatewayPayment(paymentId);
  if (!p || p.status === 'SUCCESS') return { credited: false, amount: 0 };
  const user = db.getUserById(p.userId);
  if (!user) {
    db.updateGatewayPayment(p.id, { status: 'FAILED', failureReason: 'Customer account not found' });
    return { credited: false, amount: 0 };
  }
  const credit = Math.min(paid, p.amount);
  db.updateGatewayPayment(p.id, { status: 'SUCCESS', amountPaid: paid, creditedAt: Date.now() });
  const newBalance = user.balance + credit;
  db.updateUser(user.id, { balance: newBalance });
  db.addTransaction({
    id: 'tx_pay_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6),
    userId: user.id,
    type: 'DEPOSIT',
    amount: credit,
    balanceAfter: newBalance,
    description: `Wallet funded online via ${GATEWAY_LABELS[p.provider]} (Ref: ${p.id})`,
    referenceId: p.id,
    createdAt: Date.now()
  });
  db.addNotification({
    id: 'notif_' + Date.now(),
    userId: user.id,
    title: 'Payment received 💰',
    message: `Your payment of ₦${credit.toLocaleString()} via ${GATEWAY_LABELS[p.provider]} was successful and has been added to your wallet.`,
    type: 'FUNDING_APPROVED',
    read: false,
    createdAt: Date.now()
  });
  void mail.depositApproved(user.email, user.name, credit, newBalance);
  return { credited: true, amount: credit };
}

/** Asks the gateway about a payment and credits or closes it. Safe to call as often as you like. */
async function verifyAndCredit(p: GatewayPayment): Promise<{ status: GatewayPayment['status']; credited: boolean; amount: number; error?: string }> {
  // A FAILED payment is re-checked for 48h: gateways let the customer retry the same reference after a declined card,
  // so a later success must still credit the wallet (otherwise the customer is charged but never credited).
  const retryable = p.status === 'FAILED' && Date.now() - p.createdAt < 48 * 3600_000;
  if (p.status !== 'PENDING' && !retryable) return { status: p.status, credited: false, amount: p.amountPaid || 0 };
  try {
    const r = await gateways.verify(p.provider, gatewayConfig(p.provider), p.id, p.providerRef);
    if (r.state === 'success') {
      const c = creditGatewayPayment(p.id, r.amount);
      return { status: 'SUCCESS', credited: c.credited, amount: c.amount };
    }
    if (r.state === 'failed') {
      if (p.status !== 'FAILED') db.updateGatewayPayment(p.id, { status: 'FAILED', failureReason: r.reason });
      return { status: 'FAILED', credited: false, amount: 0 };
    }
    return { status: p.status, credited: false, amount: 0 };
  } catch (e: any) {
    console.error(`[payments] verify ${p.provider} ${p.id}:`, e?.message || e);
    return { status: p.status, credited: false, amount: 0, error: 'Could not reach the payment provider. Please try again shortly.' };
  }
}

app.get('/api/payments/gateways', requireAuth, (req, res) => {
  const list = GATEWAY_IDS.filter(gatewayActive).map(id => ({
    id, label: GATEWAY_LABELS[id], minAmount: gatewayConfig(id).minAmount || DEFAULT_MIN_ONLINE
  }));
  res.json({ gateways: list, maxAmount: MAX_ONLINE_AMOUNT });
});

app.post('/api/payments/initialize', requireAuth, async (req, res) => {
  const user = (req as any).user as User;
  if (user.isRestricted) {
    return res.status(403).json({ error: 'Your account is restricted and cannot make deposits right now. Please contact support.' });
  }
  const provider = String(req.body?.provider || '') as GatewayId;
  const amount = Math.round(Number(req.body?.amount) * 100) / 100;
  if (!GATEWAY_IDS.includes(provider) || !gatewayActive(provider)) {
    return res.status(400).json({ error: 'That payment option is not available right now.' });
  }
  const cfg = gatewayConfig(provider);
  const min = cfg.minAmount || DEFAULT_MIN_ONLINE;
  if (!Number.isFinite(amount) || amount < min) return res.status(400).json({ error: `The minimum online deposit is ₦${min.toLocaleString()}.` });
  if (amount > MAX_ONLINE_AMOUNT) return res.status(400).json({ error: `The maximum online deposit is ₦${MAX_ONLINE_AMOUNT.toLocaleString()}.` });

  const recentPending = db.getGatewayPaymentsByUser(user.id).filter(p => p.status === 'PENDING' && Date.now() - p.createdAt < 30 * 60_000);
  if (recentPending.length >= 5) {
    return res.status(429).json({ error: 'You have several unfinished payments. Please finish or wait a few minutes before starting another.' });
  }

  const reference = ('MN' + Date.now().toString(36) + crypto.randomBytes(4).toString('hex')).toUpperCase();
  const origin = publicOrigin(req);
  try {
    const init = await gateways.init(provider, cfg, {
      reference, amount, email: user.email, name: user.name, phone: user.phone || undefined,
      callbackUrl: `${origin}/wallet`, webhookUrl: `${origin}/api/webhooks/${provider}`, brand: BRAND()
    });
    db.addGatewayPayment({
      id: reference, userId: user.id, provider, amount, currency: 'NGN', status: 'PENDING',
      checkoutUrl: init.checkoutUrl, providerRef: init.providerRef, createdAt: Date.now(), updatedAt: Date.now()
    });
    res.json({ reference, checkoutUrl: init.checkoutUrl });
  } catch (e: any) {
    console.error(`[payments] init ${provider}:`, e?.message || e);
    res.status(502).json({ error: `${GATEWAY_LABELS[provider]} is not responding right now. Please try another option or try again in a moment.` });
  }
});

/** The customer came back from checkout: confirm with the gateway and credit if it really was paid. */
app.get('/api/payments/verify', requireAuth, async (req, res) => {
  const user = (req as any).user as User;
  const p = db.getGatewayPayment(String(req.query.reference || ''));
  if (!p || p.userId !== user.id) return res.status(404).json({ error: 'Payment not found.' });
  const r = await verifyAndCredit(p);
  const fresh = db.getUserById(user.id);
  res.json({ status: r.status, credited: r.credited, amount: r.amount || p.amount, balance: fresh?.balance, provider: GATEWAY_LABELS[p.provider], error: r.error });
});

/** Checks every unfinished payment of this customer (covers closed tabs and missed webhooks). */
app.post('/api/payments/sync', requireAuth, async (req, res) => {
  const user = (req as any).user as User;
  const pending = db.getGatewayPaymentsByUser(user.id).filter(p => (p.status === 'PENDING' || p.status === 'FAILED') && Date.now() - p.createdAt < 48 * 3600_000).sort((a, b) => Number(b.status === 'PENDING') - Number(a.status === 'PENDING')).slice(0, 5);
  let credited = 0;
  const results = await Promise.all(pending.map(verifyAndCredit));
  results.forEach(r => { if (r.credited) credited += r.amount; });
  res.json({ checked: pending.length, credited });
});

// ---- Webhooks (the gateways call these; we verify the signature, then confirm with the gateway before crediting) ----
app.post('/api/webhooks/:gateway', async (req, res) => {
  const id = req.params.gateway as GatewayId;
  if (!GATEWAY_IDS.includes(id)) return res.status(404).end();
  const cfg = gatewayConfig(id);
  const raw: Buffer = (req as any).rawBody || Buffer.from(JSON.stringify(req.body || {}));
  const body = req.body || {};
  const hmac = (algo: 'sha256' | 'sha512', key: string, data: Buffer | string) => crypto.createHmac(algo, key).update(data).digest('hex');
  const same = (a: unknown, b: string) => typeof a === 'string' && a.length > 0 && safeEqual(a.toLowerCase(), b.toLowerCase());

  let valid = false;
  let reference = '';
  try {
    if (id === 'paystack') {
      const sig = req.headers['x-paystack-signature'];
      valid = same(sig, hmac('sha512', cfg.secretKey || '', raw)) || (!!cfg.webhookSecret && same(sig, hmac('sha512', cfg.webhookSecret, raw)));
      if (body.event === 'charge.success') reference = String(body.data?.reference || '');
    } else if (id === 'flutterwave') {
      const secretHash = cfg.webhookSecret;
      const sig = req.headers['flutterwave-signature'];
      valid = !!secretHash && (safeEqual(String(req.headers['verif-hash'] || ''), secretHash) ||
        (typeof sig === 'string' && safeEqual(sig, crypto.createHmac('sha256', secretHash)  .update(raw).digest('base64'))));
      reference = String(body.data?.tx_ref || body.txRef || '');
    } else if (id === 'kora') {
      valid = same(req.headers['x-korapay-signature'], hmac('sha256', cfg.secretKey || '', JSON.stringify(body.data ?? {})));
      if (body.event === 'charge.success') reference = String(body.data?.reference || '');
    } else if (id === 'monnify') {
      valid = same(req.headers['monnify-signature'], hmac('sha512', cfg.secretKey || '', raw));
      if (body.eventType === 'SUCCESSFUL_TRANSACTION') reference = String(body.eventData?.paymentReference || '');
    }
  } catch { valid = false; }

  if (!valid) return res.status(401).json({ error: 'Invalid signature' });
  const p = reference ? db.getGatewayPayment(reference) : undefined;
  if (p && p.provider === id) await verifyAndCredit(p);
  res.json({ received: true });
});

// ---- Admin: configure gateways and watch payments ----
const maskKey = (k?: string) => (k ? '••••' + k.slice(-4) : '');

app.get('/api/admin/gateways', requireAdmin, (req, res) => {
  const origin = publicOrigin(req);
  res.json({
    gateways: GATEWAY_IDS.map(id => {
      const c = gatewayConfig(id);
      return {
        id, label: GATEWAY_LABELS[id],
        enabled: !!c.enabled, configured: isConfigured(id, c),
        secretKeyMask: maskKey(c.secretKey), publicKey: c.publicKey || '', apiKey: id === 'monnify' ? c.apiKey || '' : '',
        contractCode: c.contractCode || '', sandbox: !!c.sandbox, webhookSecretMask: maskKey(c.webhookSecret),
        minAmount: c.minAmount || DEFAULT_MIN_ONLINE,
        webhookUrl: `${origin}/api/webhooks/${id}`
      };
    })
  });
});

app.put('/api/admin/gateways/:id', requireAdmin, (req, res) => {
  const id = req.params.id as GatewayId;
  if (!GATEWAY_IDS.includes(id)) return res.status(404).json({ error: 'Unknown gateway' });
  const b = req.body || {};
  const all = { ...(db.getSettings().gateways || {}) };
  const cur: GatewayConfig = { ...(all[id] || {}) };
  const text = (v: unknown) => String(v ?? '').trim().slice(0, 300);
  // Blank secret fields mean "keep what is saved"
  if (text(b.secretKey)) cur.secretKey = text(b.secretKey);
  if (text(b.webhookSecret)) cur.webhookSecret = text(b.webhookSecret);
  if (b.publicKey !== undefined) cur.publicKey = text(b.publicKey);
  if (b.apiKey !== undefined && id === 'monnify') cur.apiKey = text(b.apiKey);
  if (b.contractCode !== undefined) cur.contractCode = text(b.contractCode);
  if (b.sandbox !== undefined) cur.sandbox = !!b.sandbox;
  if (b.minAmount !== undefined) cur.minAmount = Math.max(50, Math.min(MAX_ONLINE_AMOUNT, Math.round(Number(b.minAmount)) || DEFAULT_MIN_ONLINE));
  if (b.enabled !== undefined) cur.enabled = !!b.enabled;
  all[id] = cur;
  const merged = gatewayConfig(id);
  const submitted = Object.fromEntries(Object.entries(cur).filter(([, v]) => v !== undefined && v !== ''));
  if (cur.enabled && !isConfigured(id, { ...merged, ...submitted, enabled: true })) {
    return res.status(400).json({ error: `${GATEWAY_LABELS[id]} needs its ${id === 'monnify' ? 'API key, secret key and contract code' : 'secret key'} before it can be switched on.` });
  }
  db.updateSettings({ gateways: all });
  audit(req, 'GATEWAY_UPDATED', { type: 'gateway', id, label: GATEWAY_LABELS[id] }, `${cur.enabled ? 'Enabled' : 'Disabled'}. Fields changed: ${Object.keys(b).filter(k => !/secret|apiKey/i.test(k)).join(', ')}${text(b.secretKey) || text(b.webhookSecret) || text(b.apiKey) ? ', keys' : ''}`);
  res.json({ success: true });
});

app.get('/api/admin/gateway-payments', requireAdminOrBot, (req, res) => {
  const payments = db.getAllGatewayPayments(150).map(p => {
    const u = db.getUserById(p.userId);
    return { ...p, customerEmail: u?.email || '', customerName: u?.name || '', providerLabel: GATEWAY_LABELS[p.provider] };
  });
  res.json({ payments });
});

app.post('/api/admin/gateway-payments/:id/recheck', requireAdminOrBot, async (req, res) => {
  const p = db.getGatewayPayment(req.params.id);
  if (!p) return res.status(404).json({ error: 'Payment not found' });
  const r = await verifyAndCredit(p);
  audit(req, 'GATEWAY_PAYMENT_RECHECKED', { type: 'payment', id: p.id, label: db.getUserById(p.userId)?.email }, `Result: ${r.status}${r.credited ? `, credited ₦${r.amount}` : ''}`);
  res.json({ status: r.status, credited: r.credited, error: r.error });
});

// =====================================================================
// SHOP: WORKING PICTURES AND TOOLS
// The access details (credentials) and tutorial are only ever sent to customers who bought the item.
// =====================================================================
const CATEGORIES = ['picture', 'tool'] as const;

function productCard(p: Product, userId: string) {
  const left = p.stockMode === 'limited' ? Math.max(0, p.stockLimit - db.countActivePurchases(p.id)) : null;
  const owned = db.getProductPurchasesByUser(userId).some(x => x.productId === p.id && !x.refunded);
  return {
    id: p.id, category: p.category, name: p.name, description: p.description, logoUrl: p.logoUrl, price: p.price,
    stockMode: p.stockMode, remaining: left, soldOut: left !== null && left <= 0, owned
  };
}


// ---- Activation Code marketplace (packages, private stock, instant wallet delivery)
const activationItems = (type: string) => db.extraList<any>(type);
const activationPackageView = (pkg: any) => {
  const codes = activationItems('activation_code').filter((c: any) => c.packageId === pkg.id);
  return { id: pkg.id, name: pkg.name, totalCredits: pkg.totalCredits, usageLimit: pkg.usageLimit,
    creditsPerUsage: pkg.creditsPerUsage, sellingPrice: pkg.sellingPrice, description: pkg.description || '',
    status: pkg.status, totalStock: codes.length, availableStock: codes.filter((c: any) => c.status === 'available').length,
    soldStock: codes.filter((c: any) => c.status === 'sold').length, createdAt: pkg.createdAt };
};
const parseActivationCodes = (raw: unknown) => [...new Set(String(raw || '').split(/\r?\n/).map(x => x.trim()).filter(Boolean))];

app.get('/api/activation-codes/packages', requireAuth, (_req, res) => {
  res.json({ packages: activationItems('activation_package').filter((p: any) => p.status === 'active')
    .map(activationPackageView) });
});
app.get('/api/activation-codes/mine', requireAuth, (req, res) => {
  const user = (req as any).user as User;
  const purchases = activationItems('activation_purchase').filter((p: any) => p.userId === user.id)
    .sort((a: any, b: any) => b.createdAt - a.createdAt);
  res.json({ purchases });
});
app.post('/api/activation-codes/:packageId/purchase', requireAuth, (req, res) => {
  const user = (req as any).user as User;
  const requestId = String(req.body?.requestId || '').trim();
  if (!/^[a-zA-Z0-9_-]{12,100}$/.test(requestId)) return res.status(400).json({ error: 'A valid purchase request reference is required.' });
  const previous = activationItems('activation_purchase').find((p: any) => p.userId === user.id && p.requestId === requestId);
  if (previous) return res.json({ success: true, purchase: previous, newBalance: db.getUserById(user.id)?.balance });
  const pkg = db.extraGet<any>(req.params.packageId);
  if (!pkg || pkg.type !== 'activation_package' || pkg.status !== 'active') return res.status(404).json({ error: 'This package is not available.' });
  const code = activationItems('activation_code').filter((c: any) => c.packageId === pkg.id && c.status === 'available').sort((a: any, b: any) => a.createdAt - b.createdAt || a.id.localeCompare(b.id))[0];
  if (!code) return res.status(409).json({ error: 'This package is out of stock.' });
  const now = Date.now();
  const id = 'acp_' + now + '_' + Math.random().toString(36).slice(2, 9);
  const paid = deal(req, res, Number(pkg.sellingPrice)); if (paid === null) return;
  const purchase: any = { id, type: 'activation_purchase', userId: user.id, customerName: user.name, customerEmail: user.email, packageId: pkg.id, activationCodeId: code.id,
    productName: pkg.name, totalCredits: pkg.totalCredits, usageLimit: pkg.usageLimit, creditsPerUsage: pkg.creditsPerUsage,
    activationCode: code.code, amountPaid: paid, transactionReference: 'MN-AC-' + id.slice(-10).toUpperCase(),
    deliveryStatus: 'DELIVERED', requestId, createdAt: now };
  const transaction = { id: 'tx_' + id, userId: user.id, type: 'PURCHASE' as const, amount: Number(paid),
    balanceAfter: Number(user.balance) - Number(paid), description: `Activation Code: ${pkg.name}`,
    referenceId: id, createdAt: now };
  const result = db.activationPurchaseAtomic({ userId: user.id, packageId: pkg.id, codeId: code.id, purchase, transaction });
  if (!result.ok) return res.status(400).json({ error: result.error });
  db.extraAdd({ id: 'ach_' + now + '_' + Math.random().toString(36).slice(2, 6), type: 'activation_history',
    action: 'sold', packageId: pkg.id, codeId: code.id, purchaseId: id, userId: user.id, createdAt: now });
  res.json({ success: true, purchase, newBalance: result.balance });
});

app.get('/api/admin/activation-codes/packages', requireAdmin, (_req, res) => {
  res.json({ packages: activationItems('activation_package').filter((p: any) => p.status !== 'archived').map(activationPackageView) });
});
app.post('/api/admin/activation-codes/packages', requireAdmin, (req, res) => {
  const b = req.body || {};
  const name = String(b.name || '').trim(), totalCredits = Number(b.totalCredits), usageLimit = Number(b.usageLimit), creditsPerUsage = Number(b.creditsPerUsage), sellingPrice = Number(b.sellingPrice);
  if (!name || name.length > 100 || !Number.isInteger(totalCredits) || totalCredits < 1 || !Number.isInteger(usageLimit) || usageLimit < 1 || !Number.isInteger(creditsPerUsage) || creditsPerUsage < 1 || !Number.isFinite(sellingPrice) || sellingPrice <= 0) return res.status(400).json({ error: 'Enter valid package details (name, whole-number credits, usage limit, credits per usage, and a price above 0).' });
  const now = Date.now(), id = 'acpkg_' + now + '_' + Math.random().toString(36).slice(2, 8);
  const pkg = { id, type: 'activation_package', name, totalCredits, usageLimit, creditsPerUsage, sellingPrice,
    description: String(b.description || '').slice(0, 1000), status: b.status === 'disabled' ? 'disabled' : 'active', createdAt: now, updatedAt: now };
  db.extraAdd(pkg);
  const upload = addActivationStock(id, b.codes || '');
  audit(req, 'Created activation code package', { type: 'activation_package', id, label: name }, `Added ${upload.added} codes`);
  res.json({ success: true, package: activationPackageView(pkg), upload });
});
function addActivationStock(packageId: string, raw: unknown) {
  const lines = String(raw || '').split(/\r?\n/).map(x => x.trim()).filter(Boolean);
  const existing = activationItems('activation_code');
  const known = new Set(existing.map((c: any) => String(c.code).toUpperCase()));
  const seen = new Set<string>(); let added = 0, duplicates = 0, invalid = 0;
  const batchId = 'batch_' + Date.now() + '_' + Math.random().toString(36).slice(2, 6);
  const firstTimestamp = existing.reduce((m: number, c: any) => Math.max(m, Number(c.createdAt || 0) + 1), Date.now());
  for (const code of lines) {
    const key = code.toUpperCase();
    if (code.length < 4 || code.length > 200 || /\s/.test(code) || /[\u0000-\u001f]/.test(code)) { invalid++; continue; }
    if (known.has(key) || seen.has(key)) { duplicates++; continue; }
    seen.add(key);
    db.extraAdd({ id: 'acode_' + Date.now() + '_' + Math.random().toString(36).slice(2, 10), type: 'activation_code',
      packageId, code, status: 'available', batchId, createdAt: firstTimestamp + added, updatedAt: Date.now() });
    added++;
  }
  if (added) db.extraAdd({ id: 'ach_stock_' + Date.now() + '_' + Math.random().toString(36).slice(2,6), type: 'activation_history', action: 'restocked', packageId, batchId, added, duplicates, invalid, createdAt: Date.now() });
  return { submitted: lines.length, added, duplicates, invalid };
}
app.post('/api/admin/activation-codes/packages/:id/restock', requireAdmin, (req, res) => {
  const pkg = db.extraGet<any>(req.params.id);
  if (!pkg || pkg.type !== 'activation_package') return res.status(404).json({ error: 'Package not found.' });
  const result = addActivationStock(pkg.id, req.body?.codes || '');
  audit(req, 'Restocked activation code package', { type: 'activation_package', id: pkg.id, label: pkg.name }, `Added ${result.added} codes`);
  res.json({ success: true, upload: result, package: activationPackageView(pkg) });
});
app.put('/api/admin/activation-codes/packages/:id', requireAdmin, (req, res) => {
  const pkg = db.extraGet<any>(req.params.id);
  if (!pkg || pkg.type !== 'activation_package') return res.status(404).json({ error: 'Package not found.' });
  const b = req.body || {};
  const patch: any = {};
  if (b.name !== undefined) { const v = String(b.name).trim(); if (!v || v.length > 100) return res.status(400).json({ error: 'Invalid product name.' }); patch.name = v; }
  for (const k of ['totalCredits', 'usageLimit', 'creditsPerUsage', 'sellingPrice']) if (b[k] !== undefined) {
    const v = Number(b[k]); if (!Number.isFinite(v) || v <= 0 || (k !== 'sellingPrice' && !Number.isInteger(v))) return res.status(400).json({ error: `Invalid ${k}.` }); patch[k] = v;
  }
  if (b.description !== undefined) patch.description = String(b.description).slice(0, 1000);
  if (b.status !== undefined) patch.status = b.status === 'active' ? 'active' : 'disabled';
  if (pkg.status === 'archived') delete patch.status;
  db.extraUpdate(pkg.id, patch);
  audit(req, 'Edited activation code package', { type: 'activation_package', id: pkg.id, label: pkg.name }, Object.keys(patch).join(', '));
  res.json({ success: true, package: activationPackageView({ ...pkg, ...patch }) });
});
app.delete('/api/admin/activation-codes/packages/:id', requireAdmin, (req, res) => {
  const pkg = db.extraGet<any>(req.params.id);
  if (!pkg || pkg.type !== 'activation_package') return res.status(404).json({ error: 'Package not found.' });
  const purchases = activationItems('activation_purchase').filter((p: any) => p.packageId === pkg.id);
  if (purchases.length) { db.extraUpdate(pkg.id, { status: 'archived' }); audit(req, 'Archived activation code package', { type: 'activation_package', id: pkg.id, label: pkg.name }, 'Has purchase history'); return res.json({ success: true, archived: true }); }
  activationItems('activation_code').filter((c: any) => c.packageId === pkg.id).forEach((c: any) => db.extraRemove(c.id));
  db.extraRemove(pkg.id);
  audit(req, 'Deleted activation code package', { type: 'activation_package', id: pkg.id, label: pkg.name });
  res.json({ success: true, archived: false });
});
app.get('/api/admin/activation-codes/packages/:id/stock', requireAdmin, (req, res) => {
  const pkg = db.extraGet<any>(req.params.id);
  if (!pkg || pkg.type !== 'activation_package') return res.status(404).json({ error: 'Package not found.' });
  const reveal = req.query.reveal === '1';
  if (reveal) audit(req, 'Revealed activation codes', { type: 'activation_package', id: pkg.id, label: pkg.name });
  const codes = activationItems('activation_code').filter((c: any) => c.packageId === pkg.id).sort((a: any, b: any) => a.createdAt - b.createdAt);
  res.json({ codes: codes.map((c: any) => ({ id: c.id, status: c.status, code: reveal ? c.code : `${String(c.code).slice(0, 3)}••••${String(c.code).slice(-4)}`, uploadedAt: c.createdAt, soldAt: c.soldAt, soldTo: c.soldTo, purchaseId: c.purchaseId, batchId: c.batchId })),
    history: activationItems('activation_history').filter((h: any) => h.packageId === pkg.id),
    purchases: activationItems('activation_purchase').filter((p: any) => p.packageId === pkg.id) });
});
app.delete('/api/admin/activation-codes/stock/:id', requireAdmin, (req, res) => {
  const code = db.extraGet<any>(req.params.id);
  if (!code || code.type !== 'activation_code' || code.status !== 'available') return res.status(400).json({ error: 'Only unused available codes can be removed.' });
  db.extraRemove(code.id);
  res.json({ success: true });
});
app.get('/api/admin/activation-codes/sales', requireAdmin, (_req, res) => {
  res.json({ purchases: activationItems('activation_purchase').sort((a: any, b: any) => b.createdAt - a.createdAt) });
});

app.get('/api/products', requireAuth, (req, res) => {
  const user = (req as any).user as User;
  const cat = String(req.query.category || '');
  if (!(CATEGORIES as readonly string[]).includes(cat)) return res.status(400).json({ error: 'Unknown category.' });
  if (!featureOn(cat)) return res.json({ products: [], unavailable: true });
  let cards = db.getProducts(cat as Product['category']).filter(p => p.isActive).map(p => productCard(p, user.id));
  // Admin "hide out of stock": sold-out items disappear until they are restocked (items the customer already owns stay).
  if (hideOutOfStock()) cards = cards.filter(c => !c.soldOut || c.owned);
  res.json({ products: cards });
});

/** Everything the customer bought, with the access details and tutorial. */
app.get('/api/products/mine', requireAuth, (req, res) => {
  const user = (req as any).user as User;
  const purchases = db.getProductPurchasesByUser(user.id).filter(x => !x.refunded).map(x => {
    const p = db.getProductById(x.productId);
    return {
      id: x.id, orderNo: x.orderNo, productId: x.productId, category: x.category, name: p?.name || x.productName,
      logoUrl: p?.logoUrl || x.productLogoUrl, description: p?.description ?? x.snapshot?.description ?? '', price: x.price, createdAt: x.createdAt,
      credentials: p?.credentials ?? x.snapshot?.credentials ?? '', tutorialUrl: p?.tutorialUrl ?? x.snapshot?.tutorialUrl ?? '', tutorialNote: p?.tutorialNote ?? x.snapshot?.tutorialNote ?? ''
    };
  });
  res.json({ purchases });
});

app.post('/api/products/:id/buy', requireAuth, (req, res) => {
  // No waiting happens in here, so two customers can never take the last item at the same time.
  const user = db.getUserById(((req as any).user as User).id)!;
  if (user.isRestricted) return res.status(403).json({ error: 'Your account is restricted and cannot buy right now. Please contact support.' });
  const p = db.getProductById(req.params.id);
  if (!p || !p.isActive || !featureOn(p.category)) return res.status(404).json({ error: 'This item is not available.' });
  if (db.getProductPurchasesByUser(user.id).some(x => x.productId === p.id && !x.refunded)) {
    return res.status(400).json({ error: 'You already own this item. Open it from "My purchases".' });
  }
  if (p.stockMode === 'limited' && db.countActivePurchases(p.id) >= p.stockLimit) {
    return res.status(409).json({ error: 'Sorry, this item is sold out.' });
  }
  const paid = deal(req, res, p.price, true); if (paid === null) return;
  if (user.balance < paid) {
    return res.status(400).json({ error: `Insufficient wallet balance. This costs ₦${paid.toLocaleString()} but you have ₦${user.balance.toLocaleString()}. Please fund your wallet.`, requiredAmount: paid, currentBalance: user.balance });
  }

  const now = Date.now();
  const newBalance = user.balance - paid;
  const purchase: ProductPurchase = {
    id: 'prd_' + now + '_' + Math.random().toString(36).substring(2, 6),
    orderNo: db.newOrderNo(), userId: user.id, customerName: user.name, customerEmail: user.email,
    productId: p.id, productName: p.name, productLogoUrl: p.logoUrl, category: p.category, price: paid,
    refunded: false, refundAmount: 0, refundedAt: null, createdAt: now
  };
  db.updateUser(user.id, { balance: newBalance });
  db.addProductPurchase(purchase);
  db.addTransaction({
    id: 'tx_pur_' + now + '_' + Math.random().toString(36).substring(2, 6), userId: user.id, type: 'PURCHASE', amount: paid,
    balanceAfter: newBalance, description: `Bought ${p.name} (order ${purchase.orderNo})`, referenceId: purchase.id, createdAt: now
  });
  db.addNotification({
    id: 'notif_' + now, userId: user.id, title: 'Purchase complete',
    message: `You bought ${p.name} (order ${purchase.orderNo}). Open "My purchases" to see your access details.`,
    type: 'PURCHASE_SUCCESS', read: false, createdAt: now
  });
  res.json({
    success: true, newBalance,
    purchase: { id: purchase.id, orderNo: purchase.orderNo, productId: p.id, category: p.category, name: p.name, logoUrl: p.logoUrl, description: p.description, price: paid, createdAt: now, credentials: p.credentials, tutorialUrl: p.tutorialUrl, tutorialNote: p.tutorialNote }
  });
});

// ---- Admin: manage the shop ----
const cleanText = (v: unknown, max: number) => String(v ?? '').replace(/\r\n/g, '\n').trim().slice(0, max);
const cleanUrl = (v: unknown) => { const u = String(v ?? '').trim().slice(0, 600); return /^https?:\/\//i.test(u) ? u : ''; };

function adminProduct(p: Product) {
  const sold = db.countActivePurchases(p.id);
  return { ...p, sold, remaining: p.stockMode === 'limited' ? Math.max(0, p.stockLimit - sold) : null };
}

function readProductBody(b: any, current?: Product): { error?: string; data?: Partial<Product> } {
  const d: Partial<Product> = {};
  if (b.name !== undefined || !current) { d.name = cleanText(b.name, 80); if (!d.name) return { error: 'Please type a name.' }; }
  if (b.description !== undefined) d.description = cleanText(b.description, 1500);
  if (b.logoUrl !== undefined) d.logoUrl = cleanUrl(b.logoUrl);
  if (b.price !== undefined || !current) {
    const price = Math.round(Number(b.price) * 100) / 100;
    if (!Number.isFinite(price) || price <= 0 || price > 10_000_000) return { error: 'Please type a price greater than zero.' };
    d.price = price;
  }
  if (b.stockMode !== undefined || !current) d.stockMode = b.stockMode === 'limited' ? 'limited' : 'unlimited';
  const mode = d.stockMode ?? current?.stockMode;
  if (mode === 'limited') {
    const lim = Math.floor(Number(b.stockLimit ?? current?.stockLimit));
    if (!Number.isFinite(lim) || lim < 1 || lim > 1_000_000) return { error: 'Type how many people can buy it (at least 1).' };
    d.stockLimit = lim;
  } else if (b.stockMode !== undefined) d.stockLimit = 0;
  if (b.credentials !== undefined) d.credentials = cleanText(b.credentials, 8000);
  if (b.tutorialUrl !== undefined) d.tutorialUrl = cleanUrl(b.tutorialUrl);
  if (b.tutorialNote !== undefined) d.tutorialNote = cleanText(b.tutorialNote, 3000);
  if (b.isActive !== undefined) d.isActive = !!b.isActive;
  if (b.sortOrder !== undefined) d.sortOrder = Math.max(0, Math.min(9999, Math.floor(Number(b.sortOrder)) || 0));
  return { data: d };
}

app.get('/api/admin/products', requireAdminOrBot, (req, res) => {
  const cat = String(req.query.category || '');
  const list = db.getProducts((CATEGORIES as readonly string[]).includes(cat) ? (cat as Product['category']) : undefined);
  res.json({ products: list.map(adminProduct), cloudinary: cloudinaryConfigured() });
});

app.post('/api/admin/products', requireAdmin, (req, res) => {
  const cat = String(req.body?.category || '');
  if (!(CATEGORIES as readonly string[]).includes(cat)) return res.status(400).json({ error: 'Choose Working Pictures or Tools.' });
  const r = readProductBody(req.body || {});
  if (r.error) return res.status(400).json({ error: r.error });
  const now = Date.now();
  const p: Product = {
    id: 'shp_' + now + '_' + Math.random().toString(36).substring(2, 6), category: cat as Product['category'],
    name: '', description: '', logoUrl: '', price: 0, stockMode: 'unlimited', stockLimit: 0, credentials: '', tutorialUrl: '', tutorialNote: '',
    isActive: true, sortOrder: 0, createdAt: now, updatedAt: now, ...r.data
  };
  db.addProduct(p);
  audit(req, 'PRODUCT_CREATED', { type: 'product', id: p.id, label: p.name }, `${cat}, ₦${p.price}`);
  res.json({ success: true, product: adminProduct(p) });
});

app.put('/api/admin/products/:id', requireAdmin, (req, res) => {
  const cur = db.getProductById(req.params.id);
  if (!cur) return res.status(404).json({ error: 'Item not found.' });
  const r = readProductBody(req.body || {}, cur);
  if (r.error) return res.status(400).json({ error: r.error });
  const p = db.updateProduct(cur.id, r.data!)!;
  audit(req, 'PRODUCT_UPDATED', { type: 'product', id: p.id, label: p.name }, `Fields: ${Object.keys(r.data!).filter(k => k !== 'credentials').join(', ')}`);
  res.json({ success: true, product: adminProduct(p) });
});

/** Items that were already bought are hidden instead of removed, so buyers keep their access. */
app.delete('/api/admin/products/:id', requireAdmin, (req, res) => {
  const p = db.getProductById(req.params.id);
  if (!p) return res.status(404).json({ error: 'Item not found.' });
  const buyers = db.getProductPurchases().filter(x => x.productId === p.id);
  const hasBuyers = buyers.length > 0;
  if (hasBuyers && (req.query.permanent === '1' || req.body?.permanent)) {
    // Delete for good: every buyer keeps their access details (copied onto their purchase first).
    const snap = { description: p.description, credentials: p.credentials, tutorialUrl: p.tutorialUrl, tutorialNote: p.tutorialNote };
    for (const b of buyers) db.updateProductPurchase(b.id, { snapshot: snap });
    db.deleteProduct(p.id);
    audit(req, 'PRODUCT_DELETED', { type: 'product', id: p.id, label: p.name }, `Deleted permanently, ${buyers.length} buyer(s) keep their details`);
    return res.json({ success: true, hidden: false });
  }
  if (hasBuyers) {
    db.updateProduct(p.id, { isActive: false });
    audit(req, 'PRODUCT_HIDDEN', { type: 'product', id: p.id, label: p.name }, 'Has buyers, hidden instead of deleted');
    return res.json({ success: true, hidden: true });
  }
  db.deleteProduct(p.id);
  audit(req, 'PRODUCT_DELETED', { type: 'product', id: p.id, label: p.name });
  res.json({ success: true, hidden: false });
});

app.post('/api/admin/products/logo', requireAdmin, async (req, res) => {
  try {
    const url = await uploadReceipt(String(req.body?.dataUrl || ''), 'product-logos');
    res.json({ url });
  } catch (e: any) {
    if (e instanceof UploadError) return res.status(e.status).json({ error: e.status === 503 ? 'Image upload needs Cloudinary. Paste a logo link instead, or set up Cloudinary.' : e.message });
    res.status(500).json({ error: 'Could not upload the logo.' });
  }
});

app.get('/api/admin/product-purchases', requireAdminOrBot, (req, res) => {
  const q = String(req.query.search || '').trim().toLowerCase().replace(/^#/, '');
  const cat = String(req.query.category || '');
  let list = db.getProductPurchases();
  if ((CATEGORIES as readonly string[]).includes(cat)) list = list.filter(p => p.category === cat);
  if (q) list = list.filter(p => p.orderNo.toLowerCase().includes(q) || p.productName.toLowerCase().includes(q) || p.customerEmail.toLowerCase().includes(q) || p.customerName.toLowerCase().includes(q));
  res.json({ purchases: list.slice(0, 300) });
});

/** Returns the money for a shop purchase. The customer loses access and the place in the stock is freed. */
app.post('/api/admin/product-purchases/:id/refund', requireAdmin, (req, res) => {
  const pur = db.getProductPurchaseById(req.params.id);
  if (!pur) return res.status(404).json({ error: 'Purchase not found.' });
  if (pur.refunded) return res.status(400).json({ error: 'This purchase has already been refunded.' });
  const reason = cleanText(req.body?.reason, 200);
  if (!reason) return res.status(400).json({ error: 'Please type a short reason for the refund.' });
  const user = db.getUserById(pur.userId);
  if (!user) return res.status(404).json({ error: 'The customer account no longer exists.' });
  const now = Date.now();
  const newBalance = user.balance + pur.price;
  db.updateProductPurchase(pur.id, { refunded: true, refundAmount: pur.price, refundedAt: now });
  db.updateUser(user.id, { balance: newBalance });
  db.addTransaction({
    id: 'tx_ref_' + now + '_' + Math.random().toString(36).substring(2, 6), userId: user.id, type: 'REFUND', amount: pur.price,
    balanceAfter: newBalance, description: `Refund for ${pur.productName} (order ${pur.orderNo}): ${reason}`, referenceId: pur.id, createdAt: now
  });
  db.addNotification({ id: 'notif_' + now, userId: user.id, title: 'Purchase refunded', message: `₦${pur.price.toLocaleString()} for ${pur.productName} (order ${pur.orderNo}) was returned to your wallet.`, type: 'REFUND_COMPLETED', read: false, createdAt: now });
  audit(req, 'PRODUCT_REFUNDED', { type: 'purchase', id: pur.id, label: pur.orderNo }, `₦${pur.price} to ${user.email}. Reason: ${reason}`);
  res.json({ success: true, newBalance });
});

registerBoostRoutes(app, { requireAuth, requireAdmin, requireAdminOrBot, audit });
registerMarketRoutes(app, { requireAuth, requireAdmin, requireAdminOrBot, audit });
registerPriceAdjustRoutes(app, { requireAuth, requireAdmin, requireAdminOrBot, audit });
registerPerkRoutes(app, { requireAuth, requireAdmin, requireAdminOrBot, audit });
registerPricingAdminRoutes(app, { requireAuth, requireAdmin, requireAdminOrBot, audit });
registerExtraRoutes(app, { requireAuth, requireAdmin, requireAdminOrBot, audit });
registerDatabaseRoutes(app, { requireAdmin, audit });
registerBotVerifyRoutes(app, { requireAuth, requireAdmin, requireAdminOrBot, audit });
registerSmsCoolRoutes(app, { requireAuth, requireAdmin, audit });
registerOtpSuiteRoutes(app, requireAuth, requireAdmin, audit);
registerVtuRoutes(app, { requireAuth, requireAdmin, audit });
registerTickWebsiteRoutes(app, { requireAuth, requireAdmin, audit });
registerPartnerRoutes(app, { requireAuth, requireAdmin, requireAdminOrBot, audit });

// =====================================================================
// REPORTS, ORDER LOOKUP, MANUAL REFUNDS, BOT ACCESS
// =====================================================================
function readRange(req: Request, res: Response) {
  const today = lagosToday();
  const r = parseRange(req.query.from || today, req.query.to || req.query.from || today);
  if (r.ok === false) { res.status(400).json({ error: r.error }); return null; }
  return r;
}

app.get('/api/admin/reports', requireAdminOrBot, (req, res) => {
  const r = readRange(req, res);
  if (!r) return;
  res.json(buildReport(r.from, r.to, r.start, r.end, r.days));
});

app.get('/api/admin/reports/export', requireAdminOrBot, (req, res) => {
  const r = readRange(req, res);
  if (!r) return;
  res.setHeader('Content-Type', 'text/csv; charset=utf-8');
  res.setHeader('Content-Disposition', `attachment; filename="orders-${r.from}-to-${r.to}.csv"`);
  res.send('﻿' + ordersCsv(ordersInRange(r.start, r.end)));
});

/** Find one purchase by its order number (MN-XXXXXX), internal id, phone number or provider id, with the customer and money trail. */
app.get('/api/admin/orders/lookup', requireAdminOrBot, (req, res) => {
  const q = String(req.query.q || '').trim();
  if (!q) return res.status(400).json({ error: 'Type an order number, phone number or customer email.' });
  const lc = q.toLowerCase().replace(/^#/, '');
  const order = db.getOrderByNo(q) || db.getOrderById(q) ||
    db.getOrders().find(o => o.phoneNumber.replace(/\D/g, '') === q.replace(/\D/g, '') && q.replace(/\D/g, '').length >= 6) ||
    db.getOrders().find(o => o.providerOrderId.toLowerCase() === lc);
  if (!order) {
    const boost = db.getBoostOrderByNo(q);
    if (boost) {
      const buyer = db.getUserById(boost.userId);
      return res.json({
        order: null, boostOrder: boost,
        customer: buyer ? { id: buyer.id, name: buyer.name, email: buyer.email, balance: buyer.balance, isSuspended: !!buyer.isSuspended, isBanned: !!buyer.isBanned } : null,
        transactions: db.getTransactions().filter(t => t.referenceId === boost.id).sort((a, b) => a.createdAt - b.createdAt),
        profit: boost.status === 'CANCELED' ? 0 : Math.round((boost.charge - boost.refundAmount - boost.cost * (boost.charge ? (boost.charge - boost.refundAmount) / boost.charge : 0)) * 100) / 100
      });
    }
    const mk = db.getMarketOrderByNo(q);
    if (mk) {
      const buyer = db.getUserById(mk.userId);
      return res.json({
        order: null, marketOrder: mk,
        customer: buyer ? { id: buyer.id, name: buyer.name, email: buyer.email, balance: buyer.balance, isSuspended: !!buyer.isSuspended, isBanned: !!buyer.isBanned } : null,
        transactions: db.getTransactions().filter(t => t.referenceId === mk.id).sort((a, b) => a.createdAt - b.createdAt),
        profit: mk.status === 'DELIVERED' ? Math.round((mk.charge - mk.cost) * 100) / 100 : 0
      });
    }
    const shop = db.getProductPurchaseByNo(q);
    if (shop) {
      const buyer = db.getUserById(shop.userId);
      return res.json({
        order: null, purchase: shop,
        customer: buyer ? { id: buyer.id, name: buyer.name, email: buyer.email, balance: buyer.balance, isSuspended: !!buyer.isSuspended, isBanned: !!buyer.isBanned } : null,
        transactions: db.getTransactions().filter(t => t.referenceId === shop.id).sort((a, b) => a.createdAt - b.createdAt),
        profit: shop.refunded ? 0 : shop.price
      });
    }
    const matches = db.getOrders().filter(o => o.customerEmail.toLowerCase() === lc).sort((a, b) => b.createdAt - a.createdAt).slice(0, 10);
    return res.json({ order: null, matches });
  }
  const user = db.getUserById(order.userId);
  const trail = db.getTransactions().filter(t => t.referenceId === order.id || t.referenceId === order.providerOrderId).sort((a, b) => a.createdAt - b.createdAt);
  res.json({
    order,
    customer: user ? { id: user.id, name: user.name, email: user.email, balance: user.balance, isSuspended: !!user.isSuspended, isBanned: !!user.isBanned } : null,
    transactions: trail,
    profit: order.status === 'COMPLETED' ? order.customerPrice - order.providerPrice : order.status === 'EXPIRED' && !order.refunded ? order.customerPrice : 0
  });
});

/** Admin returns an order's money to the customer's wallet (for example a code that arrived wrong). Safe to click twice. */
app.post('/api/admin/orders/:id/refund', requireAdmin, (req, res) => {
  const order = db.getOrderById(req.params.id);
  if (!order) return res.status(404).json({ error: 'Order not found.' });
  if (order.refunded) return res.status(400).json({ error: 'This order has already been refunded.' });
  if (order.status === 'WAITING_SMS') return res.status(400).json({ error: 'This order is still waiting for its code. Wait for it to finish or be cancelled.' });
  const reason = String(req.body?.reason || '').trim().slice(0, 200);
  if (!reason) return res.status(400).json({ error: 'Please type a short reason for the refund.' });
  const user = db.getUserById(order.userId);
  if (!user) return res.status(404).json({ error: 'The customer account no longer exists.' });

  const newBalance = user.balance + order.customerPrice;
  const txId = 'tx_ref_' + Date.now() + '_' + Math.random().toString(36).substring(2, 6);
  db.updateOrder(order.id, { refunded: true, refundAmount: order.customerPrice, refundTxId: txId });
  db.updateUser(user.id, { balance: newBalance });
  db.addTransaction({
    id: txId, userId: user.id, type: 'REFUND', amount: order.customerPrice, balanceAfter: newBalance,
    description: `Admin refund for ${order.serviceName} (${order.phoneNumber}), order ${order.orderNo || order.id}: ${reason}`,
    referenceId: order.id, createdAt: Date.now()
  });
  db.addNotification({
    id: 'notif_' + Date.now(), userId: user.id, title: 'Order refunded',
    message: `₦${order.customerPrice.toLocaleString()} for ${order.serviceName} (order ${order.orderNo || order.id}) was returned to your wallet.`,
    type: 'REFUND_COMPLETED', read: false, createdAt: Date.now()
  });
  audit(req, 'ORDER_REFUNDED', { type: 'order', id: order.id, label: order.orderNo || order.id }, `₦${order.customerPrice} to ${user.email}. Reason: ${reason}`);
  res.json({ success: true, newBalance, order: db.getOrderById(order.id) });
});

/** Quick on/off for the number servers (maintenance mode), also usable from the bot. */
app.post('/api/admin/servers/:id/toggle', requireAdminOrBot, (req, res) => {
  const id = req.params.id;
  if (id !== 'grizzly') return res.status(404).json({ error: 'Unknown server.' });
  const key = 'grizzlyEnabled';
  const next = req.body?.enabled === undefined ? !db.getSettings()[key] : !!req.body.enabled;
  db.updateSettings({ [key]: next } as any);
  audit(req, 'SERVER_TOGGLED', { type: 'server', id }, next ? 'Switched on' : 'Switched off');
  res.json({ success: true, server: id, enabled: next });
});

// ---- Bot access key (the Telegram bot sends it in the x-bot-key header) ----
app.get('/api/admin/bot', requireAdmin, (req, res) => {
  const st = db.getSettings();
  res.json({ enabled: !!st.botApiKeyHash, createdAt: st.botKeyCreatedAt || 0, lastUsedAt: st.botKeyLastUsedAt || 0 });
});
app.post('/api/admin/bot/key', requireAdmin, (req, res) => {
  const key = 'mnbot_' + crypto.randomBytes(24).toString('hex');
  db.updateSettings({ botApiKeyHash: hashOneTimeToken(key), botKeyCreatedAt: Date.now(), botKeyLastUsedAt: 0 });
  audit(req, 'BOT_KEY_CREATED');
  res.json({ key }); // shown once; only its hash is kept
});
app.delete('/api/admin/bot/key', requireAdmin, (req, res) => {
  db.updateSettings({ botApiKeyHash: '', botKeyCreatedAt: 0, botKeyLastUsedAt: 0 });
  audit(req, 'BOT_KEY_REVOKED');
  res.json({ success: true });
});

app.get('/api/admin/security', requireAdmin, (req, res) => {
  const st = db.getSettings();
  res.json({ totpEnabled: !!st.adminTotpEnabled, lockedUntil: st.adminLockedUntil || 0 });
});

app.post('/api/admin/security/2fa/setup', requireAdmin, (req, res) => {
  const secret = generateTotpSecret();
  db.updateSettings({ adminTotpPending: secret });
  res.json({ secret, uri: totpUri(secret, 'admin', BRAND()) });
});

app.post('/api/admin/security/2fa/enable', requireAdmin, (req, res) => {
  const st = db.getSettings();
  if (!st.adminTotpPending) return res.status(400).json({ error: 'Start setup first.' });
  if (!verifyTotp(st.adminTotpPending, String(req.body?.code || ''))) {
    return res.status(400).json({ error: 'That code is not correct. Check the code in your authenticator app and try again.' });
  }
  db.updateSettings({ adminTotpSecret: st.adminTotpPending, adminTotpPending: '', adminTotpEnabled: true });
  audit(req, 'ADMIN_2FA_ENABLED');
  res.json({ success: true });
});

app.post('/api/admin/security/2fa/disable', requireAdmin, async (req, res) => {
  const st = db.getSettings();
  if (!st.adminTotpEnabled || !st.adminTotpSecret) return res.json({ success: true });
  if (!(await checkAdminPassword(String(req.body?.password || '')))) {
    return res.status(401).json({ error: 'Incorrect admin password.' });
  }
  if (!verifyTotp(st.adminTotpSecret, String(req.body?.code || ''))) {
    return res.status(401).json({ error: 'Incorrect verification code.' });
  }
  db.updateSettings({ adminTotpEnabled: false, adminTotpSecret: '', adminTotpPending: '' });
  audit(req, 'ADMIN_2FA_DISABLED');
  res.json({ success: true });
});

app.get('/api/admin/audit-log', requireAdmin, (req, res) => {
  res.json({ logs: db.getAuditLogs({ search: String(req.query.search || ''), limit: 300 }) });
});

app.get('/api/admin/backup', requireAdmin, (req, res) => {
  audit(req, 'BACKUP_DOWNLOADED');
  const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
  res.setHeader('Content-Type', 'application/json');
  res.setHeader('Content-Disposition', `attachment; filename="${BRAND().replace(/\s+/g, '-').toLowerCase()}-backup-${stamp}.json"`);
  res.send(JSON.stringify(db.exportBackup(), null, 2));
});

app.post('/api/admin/settings/password', requireAdmin, async (req, res) => {
  const { newPassword } = req.body || {};
  if (!newPassword || String(newPassword).trim().length < 10) {
    return res.status(400).json({ error: 'Admin password must be at least 10 characters long.' });
  }
  db.updateSettings({ adminPasswordHash: await hashPassword(String(newPassword).trim()) });
  audit(req, 'ADMIN_PASSWORD_CHANGED');
  res.json({ success: true, message: 'Admin password updated successfully!' });
});

app.post('/api/admin/settings/test-telegram', requireAdmin, async (req, res) => {
  const { botToken, chatId } = req.body;
  const result = await testTelegramConnection(botToken, chatId);
  res.json(result);
});

app.get('/api/admin/diagnostics', requireAdmin, async (req, res) => {
  const settings = db.getSettings();
  const balanceRes = await numberProvider.getBalance();
  const logs = db.getDiagnosticsLogs();

  res.json({
    provider: 'Grizzly SMS',
    apiKeyConfigured: grizzlyService.isConfigured(),
    apiKeyMasked: (() => { const k = settings.grizzlyApiKey || ''; return k.length >= 16 ? `${k.substring(0, 4)}...${k.slice(-4)}` : k ? 'Saved' : 'Not Set'; })(),
    balanceUsd: (balanceRes as any).balanceUsd ?? 0,
    usdToNgn: grizzlyService.rate(),
    grizzlyEnabled: settings.grizzlyEnabled !== false,
    balance: balanceRes.balance,
    connectionStatus: balanceRes.success ? 'CONNECTED' : 'DISCONNECTED',
    lastSyncTime: settings.lastSyncTime,
    lastSyncStatus: settings.lastSyncStatus,
    lastProviderError: settings.lastProviderError || balanceRes.error || 'None',
    servers: [
      { id: 'grizzly', name: 'Server 2 — All Countries (Grizzly SMS)', url: 'grizzlysms.com', enabled: settings.grizzlyEnabled !== false }
    ],
    logs
  });
});

app.post('/api/admin/diagnostics/sync-now', requireAdmin, async (req, res) => {
  const balanceRes = await numberProvider.getBalance();
  res.json({
    success: balanceRes.success,
    balance: balanceRes.balance,
    error: balanceRes.error
  });
});

app.use('/api', (req, res) => {
  res.status(404).json({ error: 'API endpoint not found.' });
});

// Last-resort error handler, so errors never leak stack traces to customers.
app.use((err: any, req: Request, res: Response, next: NextFunction) => {
  if (err?.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Upload is too large.' });
  }
  console.error('Unhandled error:', err);
  if (res.headersSent) return next(err);
  res.status(500).json({ error: 'Something went wrong. Please try again.' });
});

// ----------------------------------------------------
// Vite Dev & Production Static Serving
// ----------------------------------------------------
// Render sets RENDER=true by itself, so a live Render site is never mistaken for a development machine.
const IS_PROD = process.env.NODE_ENV === 'production' || process.env.RENDER === 'true';

async function start() {
  await db.init();

  // Old site's customers: the first time MongoDB credentials are present, bring them back automatically (once).
  if (mongoConfigured() && !(db.getSettings() as any).legacyImport) {
    legacyDataAvailable().then(n => { if (n > 0) return runLegacyImport(); }).catch(e => console.error('[import] Old customers could not be imported yet:', e?.message || e));
  }

  // Old site's products (logs, tools, working pictures): bring them over once, then use the button in Admin -> Database.
  if (mongoConfigured() && !(db.getSettings() as any).legacyCatalog) {
    legacyCatalogAvailable().then(n => { if (n > 0) return runLegacyCatalogImport(); }).catch(e => console.error('[import] Old products could not be imported yet:', e?.message || e));
  }

  if (IS_PROD && !process.env.ADMIN_PASSWORD && !db.getSettings().adminPasswordHash) {
    console.warn('[security] ADMIN_PASSWORD is not set, so the admin panel is locked.');
  }

  // Start background OTP polling worker
  startOtpPoller();
  startBoostPoller();
  startMarketPoller();
  startSmsCoolPoller();
  startRestockWatcher();

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(process.cwd(), 'dist');
    // Hashed build files never change, so browsers can keep them for a year; the HTML page is always re-checked.
    app.use('/assets', express.static(path.join(distPath, 'assets'), { maxAge: '365d', immutable: true }));
    app.use(express.static(distPath, {
      maxAge: '1h',
      index: false,
      setHeaders: (res, filePath) => {
        // The service worker file must always be re-checked or app updates never reach phones.
        if (filePath.endsWith('sw.js')) res.setHeader('Cache-Control', 'no-cache');
        if (filePath.endsWith('.webmanifest')) res.setHeader('Content-Type', 'application/manifest+json');
      }
    }));
    // Share previews (WhatsApp, Facebook, X) need absolute image and page URLs, so fill them in per request.
    let indexHtml = '';
    try { indexHtml = fs.readFileSync(path.join(distPath, 'index.html'), 'utf-8'); } catch { /* served below via sendFile */ }
    app.get('*', (req, res) => {
      if (!indexHtml) return res.sendFile(path.join(distPath, 'index.html'));
      const origin = siteOrigin(req);
      res.setHeader('Cache-Control', 'no-cache');
      res.type('html').send(
        indexHtml
          .replace(/content="\/og-image\.png"/g, `content="${origin}/og-image.png"`)
          .replace('<meta property="og:type"', `<meta property="og:url" content="${origin}${req.path === '/' ? '' : req.path}" />\n    <meta property="og:type"`)
      );
    });
  }

  const server = app.listen(PORT, '0.0.0.0', () => {
    console.log(`${BRAND()} server running on port ${PORT} (database: ${db.mode})`);
  });

  // Save pending changes before Render stops the instance.
  const shutdown = async () => {
    console.log('Shutting down, saving data...');
    server.close();
    await db.flush();
    process.exit(0);
  };
  process.on('SIGTERM', shutdown);
  process.on('SIGINT', shutdown);
}

export { app };

start().catch(err => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
