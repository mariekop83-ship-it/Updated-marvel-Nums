import React, { useState, useEffect, useCallback, useRef, lazy, Suspense } from 'react';
import { ConfigProvider, useConfig } from './config';
import { navigate, usePath } from './router';
import { PageTransition } from './components/ui/PageTransition';
import { PublicLayout } from './pages/PublicLayout';
import { HomePage, ServicesPage, HowItWorksPage, FaqPage } from './pages/PublicPages';
import { TermsPage, PrivacyPage, RefundPage, StatusPage } from './pages/LegalPages';
import { PartnerPage, PartnerDashboardView } from './components/PartnerViews';
import { PartnerApiView, PartnerDocsPage } from './components/PartnerApi';
import { LoginPage, SignupPage, ForgotPasswordPage, ResetPasswordPage, VerifyEmailPage } from './pages/AuthPages';
import { AppShell } from './components/AppShell';
import { CustomerOverviewView } from './components/CustomerOverviewView';
const BuyNumberHub = lazy(() => import('./components/BuyNumberHub').then(m => ({ default: m.BuyNumberHub })));
const ActiveNumbersView = lazy(() => import('./components/ActiveNumbersView').then(m => ({ default: m.ActiveNumbersView })));
const OrderHistoryView = lazy(() => import('./components/OrderHistoryView').then(m => ({ default: m.OrderHistoryView })));
const WalletView = lazy(() => import('./components/WalletView').then(m => ({ default: m.WalletView })));
const ProfileView = lazy(() => import('./components/ProfileView').then(m => ({ default: m.ProfileView })));
const ShopView = lazy(() => import('./components/ShopView').then(m => ({ default: m.ShopView })));
const MarketplaceView = lazy(() => import('./components/MarketplaceView').then(m => ({ default: m.MarketplaceView })));
const TelegramTickView = lazy(() => import('./components/TelegramTickView').then(m => ({ default: m.TelegramTickView })));
const ActivationCodeView = lazy(() => import('./components/ActivationCodeView').then(m => ({ default: m.ActivationCodeView })));
const WebsitesView = lazy(() => import('./components/WebsitesView').then(m => ({ default: m.WebsitesView })));
const AirtimeDataView = lazy(() => import('./components/AirtimeDataView').then(m => ({ default: m.AirtimeDataView })));
const TutorialsView = lazy(() => import('./components/TutorialsView').then(m => ({ default: m.TutorialsView })));
const SupportChatView = lazy(() => import('./components/SupportChatView').then(m => ({ default: m.SupportChatView })));
const ServicesHub = lazy(() => import('./components/ServicesHub').then(m => ({ default: m.ServicesHub })));
const TempEmailView = lazy(() => import('./components/TempEmailView').then(m => ({ default: m.TempEmailView })));
const RentalView = lazy(() => import('./components/RentalView').then(m => ({ default: m.RentalView })));
const BoostingView = lazy(() => import('./components/BoostingView').then(m => ({ default: m.BoostingView })));
const FundWalletModal = lazy(() => import('./components/FundWalletModal').then(m => ({ default: m.FundWalletModal })));
const AdminPanel = lazy(() => import('./components/AdminPanel').then(m => ({ default: m.AdminPanel })));
import { Link } from './router';
import { WelcomePopup } from './components/WelcomePopup';
import { api } from './api/client';
import { PageSkeleton } from './components/ui/Skeleton';
import { ConnectionBar, Toasts, ToastData } from './components/ui/Feedback';
import { User, Order, Transaction, UserNotification } from './types';

const PUBLIC_ROUTES: Record<string, React.FC> = {
  '/': HomePage,
  '/services': ServicesPage,
  '/how-it-works': HowItWorksPage,
  '/faq': FaqPage,
  '/partner': PartnerPage,
  '/partner/docs': PartnerDocsPage,
  '/terms': TermsPage,
  '/privacy': PrivacyPage,
  '/refund-policy': RefundPage,
  '/status': StatusPage
};

// Browser tab titles and search-result descriptions for the public pages
const PAGE_META: Record<string, [string, string]> = {
  '/': ['Virtual Numbers & Instant OTP', 'Get temporary phone numbers for account verification. See your code live and get automatic refunds when nothing arrives.'],
  '/services': ['Services', 'Virtual numbers for WhatsApp, Telegram, Google, Instagram, TikTok and many more apps, with live availability.'],
  '/how-it-works': ['How it works', 'Create an account, fund your wallet, choose a service and receive your verification code in four simple steps.'],
  '/faq': ['FAQ', 'Answers about codes, refunds, funding your wallet, signing in and support.'],
  '/partner': ['Partner program', 'Open your own branded store and earn commission on every sale, or build with our API.'],
  '/partner/docs': ['API docs', 'How to connect your app, bot or website to our products with the API.'],
  '/terms': ['Terms of Service', 'The rules for using the service, accounts, payments, refunds and acceptable use.'],
  '/privacy': ['Privacy Policy', 'What personal data we collect, why we use it, and the choices you have.'],
  '/refund-policy': ['Refund Policy', 'When your money is returned automatically, and when it is not.'],
  '/status': ['System status', 'Live status of the service.'],
  '/login': ['Sign in', 'Sign in to buy numbers, track orders and manage your wallet.'],
  '/signup': ['Create account', 'Create a free account and receive your first verification code in minutes.']
};
const CUSTOMER_ROUTES = ['/dashboard', '/buy', '/numbers', '/orders', '/marketplace', '/pictures', '/tools', '/boosting', '/more', '/airtime', '/telegram-tick', '/websites', '/tutorials', '/support-chat', '/activation-code', '/buy2', '/temp-email', '/rental', '/partner/dashboard', '/partner/api', '/wallet', '/profile'];
const AUTH_ROUTES = ['/login', '/signup', '/forgot-password', '/reset-password', '/verify-email'];

const NotFound: React.FC = () => (
  <div className="min-h-[60vh] flex flex-col items-center justify-center text-center px-5">
    <div className="text-6xl font-extrabold text-emerald-700">404</div>
    <p className="mt-3 text-slate-400">That page does not exist.</p>
    <Link to="/" className="mt-6 px-5 py-2.5 rounded-lg bg-emerald-500 hover:bg-emerald-600 text-white text-sm font-semibold">Back to home</Link>
  </div>
);

function Root() {
  const { adminPath, brandName, store } = useConfig();
  const path = usePath();
  // A reseller's store has no partner pages (those belong to the main site)
  const customerRoutes = store ? CUSTOMER_ROUTES.filter(r => !r.startsWith('/partner')) : CUSTOMER_ROUTES;

  // Page title and description for browser tabs, bookmarks and search results
  useEffect(() => {
    const m = PAGE_META[path];
    if (!m) { document.title = brandName; return; }
    document.title = path === '/' ? `${brandName}: ${m[0]}` : `${m[0]} | ${brandName}`;
    document.querySelector('meta[name="description"]')?.setAttribute('content', m[1]);
  }, [path, brandName]);

  const [user, setUser] = useState<User | null>(null);
  // Without a saved session there is nothing to wait for, so pages render immediately.
  const [authReady, setAuthReady] = useState(() => !localStorage.getItem('marvelnums_token'));
  const [walletBalance, setWalletBalance] = useState<number>(0);
  const [orders, setOrders] = useState<Order[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [walletTotals, setWalletTotals] = useState({ deposited: 0, spent: 0 });
  const [notifications, setNotifications] = useState<UserNotification[]>([]);
  const [isFundWalletOpen, setIsFundWalletOpen] = useState(false);
  const [dataReady, setDataReady] = useState(false);
  const [offline, setOffline] = useState(() => typeof navigator !== 'undefined' && navigator.onLine === false);
  const [toasts, setToasts] = useState<ToastData[]>([]);
  const ordersRef = useRef<Order[]>([]);

  // Restore the session on first load
  useEffect(() => {
    api.getMe()
      .then(res => {
        if (res.user) {
          setUser(res.user);
          setWalletBalance(res.user.balance);
        }
      })
      .finally(() => setAuthReady(true));
  }, []);

  const isRefreshingRef = useRef(false);
  const refreshUserData = useCallback(async () => {
    if (!user || isRefreshingRef.current) return;
    isRefreshingRef.current = true;
    try {
      const [ordersRes, summaryRes, notifsRes] = await Promise.allSettled([
        api.getMyOrders(),
        api.getWalletSummary(),
        api.getNotifications()
      ]);
      // Only apply what actually loaded, so a network blip never wipes the screen.
      if (ordersRes.status === 'fulfilled' && Array.isArray(ordersRes.value.orders)) {
        const next = ordersRes.value.orders;
        // Tell the customer the moment a code arrives
        const prev = ordersRef.current;
        if (prev.length) {
          next.forEach(o => {
            const before = prev.find(p => p.id === o.id);
            if (before && before.status === 'WAITING_SMS' && o.status === 'COMPLETED' && o.otpCode) {
              try { navigator.vibrate?.([120, 60, 120]); } catch { /* not supported */ }
              const id = Date.now() + Math.random();
              setToasts(t => [...t, { id, title: `${o.serviceName} code received`, text: o.otpCode! }]);
              setTimeout(() => setToasts(t => t.filter(x => x.id !== id)), 8000);
            }
          });
        }
        ordersRef.current = next;
        setOrders(next);
      }
      if (summaryRes.status === 'fulfilled') {
        if (typeof summaryRes.value.balance === 'number') setWalletBalance(summaryRes.value.balance);
        if (Array.isArray(summaryRes.value.recentTransactions)) setTransactions(summaryRes.value.recentTransactions);
        setWalletTotals({ deposited: Number(summaryRes.value.totalDeposited) || 0, spent: Number(summaryRes.value.totalSpent) || 0 });
      }
      if (notifsRes.status === 'fulfilled' && Array.isArray(notifsRes.value.notifications)) {
        setNotifications(notifsRes.value.notifications);
      }
      const allFailed = [ordersRes, summaryRes, notifsRes].every(r => r.status === 'rejected');
      setOffline(allFailed || navigator.onLine === false);
    } finally {
      isRefreshingRef.current = false;
      setDataReady(true);
    }
  }, [user]);

  useEffect(() => { if (user) refreshUserData(); }, [user, refreshUserData]);

  const pushToast = useCallback((title: string, text?: string) => {
    const id = Date.now() + Math.random();
    setToasts(t => [...t, { id, title, text }]);
    setTimeout(() => setToasts(t => t.filter(x => x.id !== id)), 9000);
  }, []);

  // Back from a payment provider (Paystack, Flutterwave, Kora, Monnify): confirm with them, then credit the wallet.
  useEffect(() => {
    if (!user) return;
    const q = new URLSearchParams(window.location.search);
    const ref = q.get('reference') || q.get('tx_ref') || q.get('trxref') || q.get('paymentReference') || '';
    if (!/^MN[A-Z0-9]{8,}$/.test(ref)) return;
    window.history.replaceState({}, '', '/wallet'); // tidy the address bar, and make sure this runs once
    if (window.location.pathname !== '/wallet') navigate('/wallet');
    api.verifyPayment(ref)
      .then(r => {
        if (r.status === 'SUCCESS') pushToast('Payment successful', `₦${Math.round(r.amount).toLocaleString()} has been added to your wallet.`);
        else if (r.status === 'FAILED') pushToast('Payment not completed', 'No money was taken. You can try again.');
        else pushToast('Payment is processing', "We'll add it to your wallet as soon as it is confirmed.");
        refreshUserData();
      })
      .catch(() => pushToast('Could not confirm yet', "If you paid, your wallet will update automatically within a few minutes."));
  }, [user, pushToast, refreshUserData]);

  // Opening the wallet also checks unfinished payments, in case the customer closed the page or the webhook was late.
  useEffect(() => {
    if (!user || path !== '/wallet') return;
    api.syncPayments()
      .then(r => { if (r.credited > 0) { pushToast('Payment received', `₦${Math.round(r.credited).toLocaleString()} has been added to your wallet.`); refreshUserData(); } })
      .catch(() => { /* quiet: the normal refresh still runs */ });
  }, [user, path, pushToast, refreshUserData]);

  // Smart refresh: fast while a number is waiting for its code, slow otherwise, paused when the tab is hidden.
  // The schedule restarts whenever "is anything waiting?" changes, so it speeds up the moment a number is bought.
  const hasWaiting = orders.some(o => o.status === 'WAITING_SMS');
  useEffect(() => {
    if (!user) return;
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;
    const loop = () => {
      timer = setTimeout(async () => {
        if (stopped) return;
        if (!document.hidden) await refreshUserData();
        loop();
      }, hasWaiting ? 3000 : 30000);
    };
    loop();
    const onVisible = () => { if (!document.hidden) refreshUserData(); };
    const onOnline = () => { setOffline(false); refreshUserData(); };
    const onOffline = () => setOffline(true);
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      stopped = true;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, [user, refreshUserData, hasWaiting]);

  const handleAuthenticated = (u: User) => {
    setUser(u);
    setWalletBalance(u.balance);
    // Return to the partner page the person came from, otherwise the dashboard
    let next = '/dashboard';
    try { const saved = sessionStorage.getItem('after_login'); sessionStorage.removeItem('after_login'); if (saved && saved.startsWith('/partner')) next = saved === '/partner' ? '/partner' : saved; } catch { /* ignore */ }
    navigate(next);
  };

  const handleLogout = () => {
    api.logout();
    setUser(null);
    setWalletBalance(0);
    setOrders([]);
    setTransactions([]);
    setNotifications([]);
    setDataReady(false);
    ordersRef.current = [];
    navigate('/');
  };

  const handleMarkNotificationsRead = async () => {
    try {
      await api.markNotificationsRead();
      setNotifications(prev => prev.map(n => ({ ...n, read: true })));
    } catch (err) {
      console.error(err);
    }
  };

  // Redirects that depend on sign-in state
  const needsLogin = customerRoutes.includes(path) && authReady && !user;
  const loggedInOnAuthPage = (path === '/login' || path === '/signup') && authReady && !!user;
  const loggedInOnHome = path === '/' && authReady && !!user;
  useEffect(() => {
    if (needsLogin) {
      if (path.startsWith('/partner')) { try { sessionStorage.setItem('after_login', path); } catch { /* ignore */ } }
      navigate('/login', { replace: true });
    }
    else if (loggedInOnAuthPage || loggedInOnHome) navigate('/dashboard', { replace: true });
  }, [needsLogin, loggedInOnAuthPage, loggedInOnHome, path]);

  // ---- Admin console (secret path) ----
  if (path === adminPath) {
    return (
      <Suspense fallback={<div className="min-h-screen bg-slate-950 p-6"><PageSkeleton variant="list" /></div>}>
        <AdminPanel onExitAdmin={() => navigate('/')} />
      </Suspense>
    );
  }

  // Returning visitors with a saved session: show a spinner while we confirm it.
  if (!authReady && customerRoutes.includes(path)) {
    // Show the shape of the dashboard straight away instead of a blank spinner.
    return (
      <div className="min-h-screen bg-slate-950">
        <div className="h-16 border-b border-slate-800/80 px-4 sm:px-8 flex items-center justify-between">
          <div className="skeleton h-8 w-36 rounded-xl" />
          <div className="skeleton h-9 w-24 rounded-lg" />
        </div>
        <div className="px-4 sm:px-8 py-6 max-w-6xl mx-auto">
          <PageSkeleton variant={path === '/dashboard' ? 'dashboard' : path === '/buy' || path === '/profile' ? 'form' : 'list'} />
        </div>
      </div>
    );
  }
  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center">
        <div className="w-8 h-8 rounded-full border-2 border-slate-700 border-t-emerald-400 animate-spin" />
      </div>
    );
  }
  if (needsLogin || loggedInOnAuthPage || loggedInOnHome) return null;

  // ---- Auth pages ----
  if (AUTH_ROUTES.includes(path)) {
    return (
      <PageTransition routeKey={path}>
        {path === '/login' && <LoginPage onAuthenticated={handleAuthenticated} />}
        {path === '/signup' && <SignupPage onAuthenticated={handleAuthenticated} />}
        {path === '/forgot-password' && <ForgotPasswordPage />}
        {path === '/reset-password' && <ResetPasswordPage />}
        {path === '/verify-email' && <VerifyEmailPage />}
      </PageTransition>
    );
  }

  // ---- Customer area ----
  if (customerRoutes.includes(path) && user) {
    const activeOrders = orders.filter(o => o.status === 'WAITING_SMS');
    return (
      <>
        <AppShell
          user={user}
          walletBalance={walletBalance}
          activeOrdersCount={activeOrders.length}
          notifications={notifications}
          onOpenFundWallet={() => setIsFundWalletOpen(true)}
          onLogout={handleLogout}
          onMarkNotificationsRead={handleMarkNotificationsRead}
        >
          <PageTransition routeKey={path}>
            <Suspense fallback={<PageSkeleton variant={path === '/buy' || path === '/profile' ? 'form' : 'list'} />}>
            {!dataReady && (path === '/dashboard' || path === '/numbers' || path === '/orders') ? (
              <PageSkeleton variant={path === '/dashboard' ? 'dashboard' : 'list'} />
            ) : null}
            {dataReady && path === '/dashboard' && (
              <CustomerOverviewView
                user={user}
                walletBalance={walletBalance}
                orders={orders}
                transactions={transactions}
                totalDeposited={walletTotals.deposited}
                totalSpent={walletTotals.spent}
                onOpenFundWallet={() => setIsFundWalletOpen(true)}
                onNavigate={tab => navigate(tabToPath(tab))}
              />
            )}
            {(path === '/buy' || path === '/buy2') && (
              <BuyNumberHub
                initial={path === '/buy2' ? 'two' : 'one'}
                onBalanceUpdated={setWalletBalance}
                user={user}
                walletBalance={walletBalance}
                onOpenFundWallet={() => setIsFundWalletOpen(true)}
                onOpenAuth={() => navigate('/login')}
                onOrderCompleted={() => { refreshUserData(); navigate('/numbers'); }}
              />
            )}
            {dataReady && path === '/numbers' && (
              <ActiveNumbersView
                orders={orders}
                onRefresh={refreshUserData}
                onNavigateBuy={() => navigate('/buy')}
                onBalanceUpdated={setWalletBalance}
              />
            )}
            {dataReady && path === '/orders' && <OrderHistoryView orders={orders} onRefresh={refreshUserData} />}
            {path === '/activation-code' && <ActivationCodeView walletBalance={walletBalance} onOpenFundWallet={() => setIsFundWalletOpen(true)} onBalanceUpdated={setWalletBalance} />}
            {path === '/marketplace' && <MarketplaceView walletBalance={walletBalance} onOpenFundWallet={() => setIsFundWalletOpen(true)} onBalanceUpdated={setWalletBalance} />}
            {path === '/pictures' && <ShopView category="picture" walletBalance={walletBalance} onOpenFundWallet={() => setIsFundWalletOpen(true)} onBalanceUpdated={setWalletBalance} />}
            {path === '/tools' && <ShopView category="tool" walletBalance={walletBalance} onOpenFundWallet={() => setIsFundWalletOpen(true)} onBalanceUpdated={setWalletBalance} />}
            {path === '/boosting' && <BoostingView walletBalance={walletBalance} onOpenFundWallet={() => setIsFundWalletOpen(true)} onBalanceUpdated={setWalletBalance} />}
            {path === '/tutorials' && <TutorialsView />}
            {path === '/support-chat' && <SupportChatView />}
            {path === '/more' && <ServicesHub walletBalance={walletBalance} onOpenFundWallet={() => setIsFundWalletOpen(true)} />}
            {path === '/telegram-tick' && <TelegramTickView walletBalance={walletBalance} onOpenFundWallet={() => setIsFundWalletOpen(true)} onBalanceUpdated={setWalletBalance} />}
            {path === '/websites' && <WebsitesView walletBalance={walletBalance} onOpenFundWallet={() => setIsFundWalletOpen(true)} />}
            {path === '/airtime' && <AirtimeDataView walletBalance={walletBalance} onOpenFundWallet={() => setIsFundWalletOpen(true)} onBalanceUpdated={setWalletBalance} />}
            {path === '/temp-email' && <TempEmailView walletBalance={walletBalance} onOpenFundWallet={() => setIsFundWalletOpen(true)} onBalanceUpdated={setWalletBalance} />}
            {path === '/rental' && <RentalView walletBalance={walletBalance} onOpenFundWallet={() => setIsFundWalletOpen(true)} onBalanceUpdated={setWalletBalance} />}
            {path === '/partner/dashboard' && <PartnerDashboardView />}
            {path === '/partner/api' && <PartnerApiView />}
            {path === '/wallet' && <WalletView balance={walletBalance} onOpenFundWallet={() => setIsFundWalletOpen(true)} />}
            {path === '/profile' && <ProfileView user={user} onUserUpdated={setUser} onLogout={handleLogout} />}
            </Suspense>
          </PageTransition>
        </AppShell>
        <WelcomePopup page={path === '/dashboard' ? 'dashboard' : path === '/marketplace' ? 'marketplace' : 'other'} />
        {isFundWalletOpen && (
          <Suspense fallback={null}>
            <FundWalletModal
              isOpen={isFundWalletOpen}
              onClose={() => setIsFundWalletOpen(false)}
              onFundingSubmitted={refreshUserData}
            />
          </Suspense>
        )}
        <ConnectionBar offline={offline} onRetry={refreshUserData} />
        <Toasts items={toasts} onClose={id => setToasts(t => t.filter(x => x.id !== id))} />
      </>
    );
  }

  // ---- Public pages ----
  const Page = store && path.startsWith('/partner') ? undefined : PUBLIC_ROUTES[path];
  return (
    <PublicLayout loggedIn={!!user}>
      <PageTransition routeKey={path}>{Page ? <Page /> : <NotFound />}</PageTransition>
    </PublicLayout>
  );
}

/** The existing dashboard screens ask to go to a "tab"; map those to real URLs. */
function tabToPath(tab: string): string {
  switch (tab) {
    case 'overview': return '/dashboard';
    case 'my-numbers': return '/numbers';
    case 'buy':
    case 'orders':
    case 'wallet':
    case 'profile':
      return `/${tab}`;
    default: return '/dashboard';
  }
}

export default function App() {
  return (
    <ConfigProvider>
      <Root />
    </ConfigProvider>
  );
}
