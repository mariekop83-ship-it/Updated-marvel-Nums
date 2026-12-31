import { AdminPerks } from './AdminPerks';
import React, { useState, useEffect } from 'react';
import {
  BadgeCheck,
  GraduationCap,
  MessageCircle,
  Megaphone,
  Tags,
  Globe,
  Zap,
  Database,
  Smartphone,
  Menu,
  Shield,
  LayoutDashboard,
  Users,
  Clock,
  Wallet,
  CreditCard,
  Building2,
  Settings,
  Activity,
  Send,
  Headphones,
  Key,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  RefreshCw,
  Search,
  Eye,
  Check,
  X,
  Power,
  ToggleLeft,
  ToggleRight,
  Sparkles,
  ArrowRight,
  ExternalLink,
  MessageSquare,
  BarChart3,
  Bot,
  Image as ImageIcon,
  Wrench,
  Rocket,
  Store
} from 'lucide-react';
import { api } from '../api/client';
import { AdminCustomers } from './AdminCustomers';
import { AdminTwoStep, AdminBackup, AdminActivityLog } from './AdminSecurity';
import { AdminGateways } from './AdminGateways';
import { AdminReports, AdminOrderLookup, AdminBotAccess } from './AdminTools';
import { AdminProducts } from './AdminProducts';
import { AdminBoost } from './AdminBoost';
import { useModalBehavior } from './ui/PageKit';
import { confirmDialog, promptDialog } from './ui/Dialogs';
import { Select } from './ui/Select';
import { AdminMarket } from './AdminMarket';
import { AdminRate } from './AdminRate';
import { AdminLogos } from './AdminLogos';
import { AdminDatabase } from './AdminDatabase';
import { AdminSms } from './AdminSms';
import { AdminOtpSuite } from './AdminOtpSuite';
import { AdminVtu } from './AdminVtu';
import { AdminTick } from './AdminTick';
import { AdminWebsites } from './AdminWebsites';
import { AdminPartners } from './AdminPartners';
import { AdminActivationCodes } from './AdminActivationCodes';
import { x as addonApi } from '../api/addons';
import { AdminTutorials, AdminPopup, AdminPrices, AdminLiveChat } from './AdminAddons';
import { AdminPricing, AdminFeatures } from './AdminPricing';

const SupportSwitch: React.FC<{ on: boolean; onChange: (v: boolean) => void }> = ({ on, onChange }) => (
  <button type="button" onClick={() => onChange(!on)} aria-pressed={on} className="flex items-center gap-2 text-xs font-bold text-slate-300">
    {on ? 'On' : 'Off'}
    <span className={`w-10 h-6 rounded-full p-0.5 transition-colors ${on ? 'bg-emerald-500' : 'bg-slate-700'}`}><span className={`block w-5 h-5 rounded-full bg-white transition-transform ${on ? 'translate-x-4' : ''}`} /></span>
  </button>
);
import { AdminStats, AdminSettings, FundingRequest, Order, User, PaymentMethod, DiagnosticsLog } from '../types';

interface AdminPanelProps {
  onExitAdmin: () => void;
}

export const AdminPanel: React.FC<AdminPanelProps> = ({ onExitAdmin }) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const [authenticated, setAuthenticated] = useState(false);
  const [chatUnread, setChatUnread] = useState(0);
  const [passwordInput, setPasswordInput] = useState('');
  const [authError, setAuthError] = useState<string | null>(null);
  const [checkingAuth, setCheckingAuth] = useState(false);
  const [needsCode, setNeedsCode] = useState(false);
  const [codeInput, setCodeInput] = useState('');

  // Active Admin Tab
  const [adminTab, setAdminTab] = useState<
    'dashboard' | 'reports' | 'lookup' | 'bot' | 'pictures' | 'tools' | 'boost' | 'market' | 'logos' | 'funding' | 'customers' | 'orders' | 'methods' | 'servers' | 'diagnostics' | 'telegram' | 'support' | 'gateways' | 'activity' | 'security' | 'database' | 'sms' | 'vtu' | 'tick' | 'websites' | 'activationCodes' | 'tutorials' | 'popup' | 'prices' | 'pricing' | 'rate' | 'features' | 'livechat' | 'partners' | 'perks'
  >('dashboard');

  // State
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [settings, setSettings] = useState<AdminSettings | null>(null);
  const [fundingRequests, setFundingRequests] = useState<FundingRequest[]>([]);
  const [customers, setCustomers] = useState<(User & { ordersCount: number; fundingCount: number })[]>([]);
  const [orders, setOrders] = useState<Order[]>([]);
  const [orderSearch, setOrderSearch] = useState('');
  const [orderStatus, setOrderStatus] = useState('');
  const [lookupQuery, setLookupQuery] = useState('');
  const [customersRefresh, setCustomersRefresh] = useState(0);
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethod[]>([]);
  const [diagnosticsLogs, setDiagnosticsLogs] = useState<DiagnosticsLog[]>([]);

  // Modals & Forms
  const [viewReceiptUrl, setViewReceiptUrl] = useState<string | null>(null);
  const [adjustCustomer, setAdjustCustomer] = useState<User | null>(null);
  const [adjustAmount, setAdjustAmount] = useState<string>('');
  const [adjustReason, setAdjustReason] = useState<string>('');
  const [editingPaymentMethod, setEditingPaymentMethod] = useState<Partial<PaymentMethod> | null>(null);
  
  // Telegram testing
  const [telegramTesting, setTelegramTesting] = useState(false);
  const [telegramResult, setTelegramResult] = useState<{ success: boolean; message: string } | null>(null);

  // Syncing
  const [syncingProvider, setSyncingProvider] = useState(false);
  const [syncResult, setSyncResult] = useState<string | null>(null);

  // Password change
  const [newAdminPass, setNewAdminPass] = useState('');
  const [passChangeMsg, setPassChangeMsg] = useState<{ success: boolean; text: string } | null>(null);

  // Notification / Feedback banner
  const [feedback, setFeedback] = useState<{ type: 'success' | 'error'; message: string } | null>(null);

  // Check saved password on mount
  useEffect(() => {
    if (!feedback) return;
    const t = setTimeout(() => setFeedback(null), 7000);
    return () => clearTimeout(t);
  }, [feedback]);

  useEffect(() => {
    if (api.admin.hasSession()) {
      // Resume an existing signed admin session if it is still valid.
      setCheckingAuth(true);
      api.admin.getDashboard()
        .then(() => {
          setAuthenticated(true);
          loadInitialAdminData();
        })
        .catch(() => api.admin.logout())
        .finally(() => setCheckingAuth(false));
    }
  }, []);

  const verifyPassword = async (pass: string) => {
    try {
      setCheckingAuth(true);
      setAuthError(null);
      const res = await api.admin.verifyPassword(pass, needsCode ? codeInput : undefined);
      if (res.requires2fa) {
        setNeedsCode(true);
      } else if (res.success) {
        setAuthenticated(true);
        setNeedsCode(false);
        setCodeInput('');
        loadInitialAdminData();
      }
    } catch (err: any) {
      setAuthError(err.message || 'Incorrect password.');
    } finally {
      setCheckingAuth(false);
    }
  };

  const loadInitialAdminData = async () => {
    try {
      const [statsRes, settingsRes] = await Promise.all([
        api.admin.getDashboard(),
        api.admin.getSettings()
      ]);
      setStats(statsRes);
      setSettings(settingsRes.settings);
    } catch (err) {
      console.error('Admin data load failed:', err);
    }
  };

  // Load tab-specific data
  useEffect(() => {
    if (!authenticated) return;
    if (adminTab === 'dashboard') {
      api.admin.getDashboard().then(setStats).catch(console.error);
    } else if (adminTab === 'funding') {
      api.admin.getFundingRequests().then(res => setFundingRequests(res.requests)).catch(console.error);
    } else if (adminTab === 'orders') {
      const t = setTimeout(() => {
        api.admin.getOrders({ search: orderSearch.trim(), status: orderStatus }).then(res => setOrders(res.orders)).catch(console.error);
      }, 250);
      return () => clearTimeout(t);
    } else if (adminTab === 'methods') {
      api.admin.getPaymentMethods().then(res => setPaymentMethods(res.paymentMethods)).catch(console.error);
    } else if (adminTab === 'diagnostics') {
      api.admin.getDiagnostics().then(res => {
        setDiagnosticsLogs(res.logs);
      }).catch(console.error);
    }
  }, [adminTab, authenticated, orderSearch, orderStatus]);

  // Handle Approve Funding (Idempotent exactly once!)
  const handleApproveFunding = async (requestId: string) => {
    try {
      setFeedback(null);
      const res = await api.admin.approveFunding(requestId);
      setFeedback({ type: 'success', message: res.message });
      // Reload funding requests and dashboard
      const updated = await api.admin.getFundingRequests();
      setFundingRequests(updated.requests);
      api.admin.getDashboard().then(setStats).catch(console.error);
    } catch (err: any) {
      setFeedback({ type: 'error', message: err.message || 'Failed to approve funding' });
    }
  };

  // Handle Reject Funding
  const handleRejectFunding = async (requestId: string) => {
    const reason = await promptDialog({ title: 'Decline this deposit?', message: 'The customer will see this reason.', label: 'Reason', defaultValue: 'Receipt could not be verified or payment not received.', required: true, confirmText: 'Decline deposit', tone: 'danger' });
    if (reason === null) return;

    try {
      setFeedback(null);
      const res = await api.admin.rejectFunding(requestId, reason);
      setFeedback({ type: 'success', message: res.message });
      const updated = await api.admin.getFundingRequests();
      setFundingRequests(updated.requests);
    } catch (err: any) {
      setFeedback({ type: 'error', message: err.message || 'Failed to reject funding' });
    }
  };

  // Toggle Suspend User
  const handleToggleSuspend = async (userId: string) => {
    try {
      const res = await api.admin.toggleSuspendUser(userId);
      setCustomers(prev => prev.map(c => c.id === userId ? { ...c, isSuspended: res.user.isSuspended } : c));
      setFeedback({ type: 'success', message: `Customer status updated to ${res.user.isSuspended ? 'Suspended' : 'Active'}.` });
    } catch (err: any) {
      setFeedback({ type: 'error', message: err.message || 'Failed to update status' });
    }
  };

  const [adjustError, setAdjustError] = useState('');
  useModalBehavior(() => setAdjustCustomer(null), !!adjustCustomer);
  useEffect(() => { setAdjustError(''); }, [adjustCustomer]);
  // Adjust Wallet
  const handleSaveAdjustment = async () => {
    if (!adjustCustomer) return;
    const num = Number(adjustAmount);
    if (isNaN(num) || num === 0) {
      setAdjustError('Please enter an amount above or below zero.');
      return;
    }
    if (!adjustReason.trim()) {
      setAdjustError('A reason is required so the change is recorded in the activity log.');
      return;
    }
    setAdjustError('');

    try {
      await api.admin.adjustUserWallet(adjustCustomer.id, num, adjustReason);
      setFeedback({ type: 'success', message: `Wallet adjusted for ${adjustCustomer.name}.` });
      setAdjustCustomer(null);
      setAdjustAmount('');
      setAdjustReason('');
      setCustomersRefresh(n => n + 1);
    } catch (err: any) {
      setAdjustError(err.message || 'The adjustment failed. Please try again.');
    }
  };

  // Server Toggles
  const handleToggleServer = async (serverKey: 'grizzlyEnabled', value: boolean) => {
    try {
      const res = await api.admin.updateSettings({ [serverKey]: value });
      setSettings(res.settings);
      setFeedback({ type: 'success', message: `Server route settings saved. Customer portal updated.` });
    } catch (err: any) {
      setFeedback({ type: 'error', message: err.message || 'Failed to update server' });
    }
  };

  // Provider Sync Now
  const handleSyncNow = async () => {
    try {
      setSyncingProvider(true);
      setSyncResult(null);
      const res = await api.admin.syncNow();
      if (res.success) {
        setSyncResult(`Provider Connected! Balance: ₦${res.balance.toLocaleString()}`);
        api.admin.getDashboard().then(setStats).catch(console.error);
      } else {
        setSyncResult(`Sync Error: ${res.error}`);
      }
    } catch (err: any) {
      setSyncResult(`Connection failed: ${err.message}`);
    } finally {
      setSyncingProvider(false);
    }
  };

  // Test Telegram
  const handleTestTelegram = async () => {
    if (!settings?.telegramBotToken || !settings?.telegramChatId) {
      setFeedback({ type: 'error', message: 'Enter both the Telegram bot token and chat ID first.' });
      return;
    }
    try {
      setTelegramTesting(true);
      setTelegramResult(null);
      const res = await api.admin.testTelegram(settings.telegramBotToken, settings.telegramChatId);
      setTelegramResult(res);
    } catch (err: any) {
      setTelegramResult({ success: false, message: err.message || 'Telegram test error' });
    } finally {
      setTelegramTesting(false);
    }
  };

  // Save Settings
  const handleSaveSettings = async (partial: Partial<AdminSettings>) => {
    try {
      const res = await api.admin.updateSettings(partial);
      setSettings(res.settings);
      setFeedback({ type: 'success', message: 'Settings saved successfully.' });
    } catch (err: any) {
      setFeedback({ type: 'error', message: err.message || 'Failed to save settings' });
    }
  };

  // Change Admin Password
  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newAdminPass || newAdminPass.length < 4) {
      setPassChangeMsg({ success: false, text: 'Password must be at least 4 characters.' });
      return;
    }
    try {
      await api.admin.changePassword(newAdminPass);
      setPassChangeMsg({ success: true, text: 'Admin password updated successfully!' });
      setNewAdminPass('');
    } catch (err: any) {
      setPassChangeMsg({ success: false, text: err.message || 'Failed to change password' });
    }
  };

  // Save Payment Method
  const handleSavePaymentMethod = async () => {
    if (!editingPaymentMethod) return;
    try {
      await api.admin.savePaymentMethod(editingPaymentMethod);
      setEditingPaymentMethod(null);
      api.admin.getPaymentMethods().then(res => setPaymentMethods(res.paymentMethods)).catch(console.error);
      setFeedback({ type: 'success', message: 'Payment method saved.' });
    } catch (err: any) {
      setFeedback({ type: 'error', message: err.message || 'Could not save the payment method.' });
    }
  };

  const handleDeletePaymentMethod = async (id: string) => {
    if (!(await confirmDialog({ title: 'Delete this payment method?', message: 'Customers will no longer see it when they fund their wallet.', confirmText: 'Delete', tone: 'danger' }))) return;
    try {
      await api.admin.deletePaymentMethod(id);
      api.admin.getPaymentMethods().then(res => setPaymentMethods(res.paymentMethods)).catch(console.error);
      setFeedback({ type: 'success', message: 'Payment method removed.' });
    } catch (err: any) {
      setFeedback({ type: 'error', message: err.message || 'Could not delete it.' });
    }
  };

  // IF NOT AUTHENTICATED -> SHOW ADMIN LOCK SCREEN
  // The unread live-chat count is checked every 20 seconds so the badge shows on any tab
  useEffect(() => {
    if (!authenticated) return;
    const go = () => { if (!document.hidden) addonApi.get<{ unread: number }>('/api/admin/support/live').then(r => setChatUnread(r.unread)).catch(() => {}); };
    go(); const t = setInterval(go, 20000); return () => clearInterval(t);
  }, [authenticated]);

  if (!authenticated) {
    return (
      <div className="min-h-screen bg-slate-950 flex items-center justify-center p-4">
        <div className="w-full max-w-md rounded-3xl bg-slate-900 border border-slate-800 shadow-2xl p-6 sm:p-8 space-y-6">
          <div className="text-center space-y-2">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-emerald-500/10 border border-emerald-500/30 flex items-center justify-center text-emerald-700 shadow-lg shadow-emerald-500/10">
              <Shield className="w-7 h-7" />
            </div>
            <h1 className="text-2xl font-extrabold text-slate-50 tracking-tight">Marvel Nums Admin Portal</h1>
            <p className="text-xs text-slate-400">
              Authorized access only. Enter administrative security key to proceed.
            </p>
          </div>

          {authError && (
            <div className="p-3.5 rounded-2xl bg-rose-50/40 border border-rose-500/30 text-rose-700 text-xs flex items-center gap-2.5">
              <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600" />
              <span>{authError}</span>
            </div>
          )}

          <form
            noValidate
            onSubmit={e => {
              e.preventDefault();
              if (!passwordInput) { setAuthError('Please enter the admin password.'); return; }
              verifyPassword(passwordInput);
            }}
            className="space-y-4"
          >
            <div className="space-y-1">
              <label className="text-xs font-bold text-slate-300 uppercase tracking-wider">Admin Password</label>
              <div className="relative">
                <Key className="w-4 h-4 text-slate-500 absolute left-3.5 top-3" />
                <input
                  type="password"
                  value={passwordInput}
                  onChange={e => setPasswordInput(e.target.value)}
                  placeholder="••••••••"
                  autoComplete="off"
                  required
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl pl-10 pr-4 py-2.5 text-xs text-slate-50 focus:outline-none focus:border-emerald-500"
                />
              </div>
            </div>

            {needsCode && (
              <div className="space-y-1">
                <label className="text-xs font-bold text-slate-300 uppercase tracking-wider">Verification code</label>
                <input
                  inputMode="numeric"
                  maxLength={6}
                  value={codeInput}
                  onChange={e => setCodeInput(e.target.value.replace(/\D/g, ''))}
                  placeholder="6-digit code from your app"
                  autoComplete="one-time-code"
                  autoFocus
                  required
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 text-sm font-mono tracking-widest text-slate-50 focus:outline-none focus:border-emerald-500"
                />
              </div>
            )}

            <button
              id="admin-login-submit-btn"
              type="submit"
              disabled={checkingAuth}
              className="w-full py-3 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white font-extrabold text-xs shadow-lg shadow-emerald-500/20 disabled:opacity-50 flex items-center justify-center gap-2 transition-all"
            >
              {checkingAuth ? (
                <>
                  <RefreshCw className="w-4 h-4 animate-spin text-slate-50" />
                  <span>Verifying Authorization...</span>
                </>
              ) : (
                <>
                  <span>Unlock Admin Portal</span>
                  <ArrowRight className="w-4 h-4" />
                </>
              )}
            </button>
          </form>

          <div className="text-center pt-2 border-t border-slate-800">
            <button
              onClick={onExitAdmin}
              className="text-xs text-slate-400 hover:text-slate-50"
            >
              ← Return to Customer Storefront
            </button>
          </div>
        </div>
      </div>
    );
  }

  // AUTHENTICATED ADMIN DASHBOARD
  const adminGroups = [
    { group: 'Overview', items: [
      { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, badge: null },
      { id: 'reports', label: 'Sales & Profit', icon: BarChart3, badge: null },
      { id: 'lookup', label: 'Order Lookup', icon: Search, badge: null },
    ] },
    { group: 'Money', items: [
      { id: 'funding', label: 'Funding Requests', icon: Wallet, badge: stats?.pendingFundingCount ? `${stats.pendingFundingCount} New` : null },
      { id: 'methods', label: 'Payment Methods', icon: Building2, badge: null },
      { id: 'gateways', label: 'Online Payments', icon: CreditCard, badge: null },
    ] },
    { group: 'Sell', items: [
      { id: 'market', label: 'Marketplace', icon: Store, badge: null },
      { id: 'activationCodes', label: 'Activation Code Management', icon: Key, badge: null },
      { id: 'logos', label: 'Brand Logos', icon: ImageIcon, badge: null },
      { id: 'sms', label: 'Server II, Email, Rentals', icon: Smartphone, badge: null },
      { id: 'vtu', label: 'Airtime, Data & Cable', icon: Zap, badge: null },
      { id: 'tick', label: 'Telegram Tick', icon: BadgeCheck, badge: null },
      { id: 'websites', label: 'Websites for Sale', icon: Globe, badge: null },
      { id: 'boost', label: 'Boosting', icon: Rocket, badge: null },
      { id: 'pictures', label: 'Working Pictures', icon: ImageIcon, badge: null },
      { id: 'tools', label: 'Tools', icon: Wrench, badge: null },
      { id: 'servers', label: 'Number Servers', icon: Power, badge: null },
      { id: 'rate', label: 'Dollar Rate', icon: Tags, badge: null },
      { id: 'perks', label: 'Promos & Top Users', icon: Tags, badge: null },
      { id: 'pricing', label: 'Pricing Rules', icon: Tags, badge: null },
      { id: 'features', label: 'Features On/Off', icon: Power, badge: null },
      { id: 'prices', label: 'Price Manager', icon: Tags, badge: null },
    ] },
    { group: 'People & orders', items: [
      { id: 'livechat', label: 'Live Chat', icon: MessageCircle, badge: chatUnread ? `${chatUnread} New` : null },
      { id: 'customers', label: 'Customers', icon: Users, badge: null },
      { id: 'partners', label: 'Partner Program', icon: Users, badge: null },
      { id: 'orders', label: 'Number Orders', icon: Clock, badge: null },
    ] },
    { group: 'System', items: [
      { id: 'diagnostics', label: 'Provider & Diagnostics', icon: Activity, badge: null },
      { id: 'bot', label: 'Telegram Bot Access', icon: Bot, badge: null },
      { id: 'telegram', label: 'Telegram Alerts', icon: Send, badge: null },
      { id: 'support', label: 'Support Desk', icon: Headphones, badge: null },
      { id: 'tutorials', label: 'Tutorials', icon: GraduationCap, badge: null },
      { id: 'popup', label: 'Pop-up & Announcements', icon: Megaphone, badge: null },
      { id: 'activity', label: 'Activity Log', icon: Clock, badge: null },
      { id: 'security', label: 'Security & Backup', icon: Key, badge: null },
      { id: 'database', label: 'Database', icon: Database, badge: null },
    ] },
  ];

  const goTab = (id: string) => { setAdminTab(id as any); setMenuOpen(false); window.scrollTo({ top: 0 }); };

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col">
      {/* Top Admin Bar */}
      <header className="sticky top-0 z-30 bg-slate-900/95 backdrop-blur border-b border-slate-800 px-4 sm:px-6 h-16 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <button
            onClick={() => setMenuOpen(true)}
            aria-label="Open menu"
            className="md:hidden relative w-10 h-10 -ml-1 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-100 flex items-center justify-center"
          >
            <Menu className="w-5 h-5" />
            {!!stats?.pendingFundingCount && <span className="absolute top-1.5 right-1.5 w-2.5 h-2.5 rounded-full bg-amber-500 ring-2 ring-slate-800" />}
          </button>
          <div className="flex items-center gap-2">
            <div className="w-9 h-9 rounded-xl bg-emerald-500/20 border border-emerald-500/30 flex items-center justify-center text-emerald-700">
              <Shield className="w-5 h-5" />
            </div>
            <div>
              <span className="text-base font-extrabold text-slate-50 font-mono tracking-tight">
                Marvel Nums <span className="text-emerald-700">ADMIN</span>
              </span>
              <span className="text-[10px] text-slate-400 block leading-none">Management Console</span>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={handleSyncNow}
            disabled={syncingProvider}
            className="px-3 py-1.5 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-semibold flex items-center gap-1.5 transition-all"
            title="Check the number provider balance"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${syncingProvider ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">Provider Sync</span>
          </button>

          <button
            onClick={onExitAdmin}
            className="px-3.5 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-bold transition-all shadow-md shadow-emerald-500/20"
          >
            Storefront View →
          </button>
        </div>
      </header>

      {/* Phone menu: opens from the hamburger, closes as soon as a service is picked */}
      {menuOpen && (
        <div className="md:hidden fixed inset-0 z-50">
          <div className="absolute inset-0 bg-slate-50/40 backdrop-blur-[2px] dialog-fade" onClick={() => setMenuOpen(false)} />
          <div className="absolute left-0 top-0 bottom-0 w-[82%] max-w-xs bg-slate-900 border-r border-slate-800 shadow-2xl flex flex-col" style={{ animation: 'admin-drawer 220ms cubic-bezier(.22,.8,.3,1)' }}>
            <div className="h-16 px-4 flex items-center justify-between border-b border-slate-800 shrink-0">
              <span className="text-base font-extrabold text-slate-50">Menu</span>
              <button onClick={() => setMenuOpen(false)} aria-label="Close menu" className="w-10 h-10 rounded-xl text-slate-400 hover:bg-slate-800 flex items-center justify-center"><X className="w-5 h-5" /></button>
            </div>
            <div className="flex-1 overflow-y-auto p-3 pb-8">
              {adminGroups.map(g => (
                <div key={g.group} className="mb-2">
                  <div className="px-3 pt-3 pb-1 text-[11px] uppercase tracking-wider font-bold text-slate-500">{g.group}</div>
                  {g.items.map(tab => {
                    const Icon = tab.icon;
                    const isActive = adminTab === tab.id;
                    return (
                      <button
                        key={tab.id}
                        onClick={() => goTab(tab.id)}
                        className={`w-full flex items-center justify-between gap-2 px-3 py-3 rounded-xl text-sm font-semibold border ${isActive ? 'bg-emerald-500/10 text-emerald-700 border-emerald-500/30' : 'text-slate-300 border-transparent hover:bg-slate-800/60'}`}
                      >
                        <span className="flex items-center gap-3"><Icon className={`w-5 h-5 ${isActive ? 'text-emerald-700' : 'text-slate-400'}`} />{tab.label}</span>
                        {tab.badge && <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-500 text-white">{tab.badge}</span>}
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
          <style>{`@keyframes admin-drawer { from { transform: translateX(-100%); } to { transform: none; } }`}</style>
        </div>
      )}

      {/* Main Admin Area */}
      <div className="flex-1 flex flex-col md:flex-row">
        
        {/* Sidebar Tabs: grouped on desktop, a swipeable strip on phones */}
        <aside className="hidden md:block md:w-64 shrink-0 bg-slate-900/60 md:border-r border-slate-800 md:sticky md:top-16 md:self-start md:h-[calc(100vh-4rem)] md:overflow-y-auto backdrop-blur">
          <nav className="flex md:flex-col gap-1 p-2.5 md:p-3 overflow-x-auto md:overflow-x-visible no-scrollbar">
            {adminGroups.map(g => (
              <React.Fragment key={g.group}>
                <div className="hidden md:block px-3 pt-4 pb-1 text-[10px] uppercase tracking-wider font-bold text-slate-500 first:pt-1">{g.group}</div>
                {g.items.map(tab => {
                  const Icon = tab.icon;
                  const isActive = adminTab === tab.id;
                  return (
                    <button
                      key={tab.id}
                      ref={el => { if (el && isActive && window.innerWidth < 768) el.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' }); }}
                      onClick={() => { setAdminTab(tab.id as any); window.scrollTo({ top: 0 }); }}
                      className={`shrink-0 md:w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-xl text-xs font-semibold transition-colors border ${
                        isActive
                          ? 'bg-emerald-500/10 text-emerald-700 border-emerald-500/30'
                          : 'text-slate-400 hover:text-slate-50 hover:bg-slate-800/60 border-transparent'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 whitespace-nowrap">
                        <Icon className={`w-4 h-4 ${isActive ? 'text-emerald-700' : 'text-slate-400'}`} />
                        <span>{tab.label}</span>
                      </span>
                      {tab.badge && <span className="px-1.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-500 text-white">{tab.badge}</span>}
                    </button>
                  );
                })}
              </React.Fragment>
            ))}
          </nav>
        </aside>

        {/* Tab Content Panel */}
        <main className="flex-1 min-w-0 p-4 sm:p-6 lg:p-8 space-y-6 max-w-6xl w-full mx-auto">
          
          {/* Feedback banner */}
          {feedback && (
            <div
              className={`sticky top-20 z-30 p-4 rounded-2xl text-xs flex items-center justify-between toast-in shadow-lg backdrop-blur ${
                feedback.type === 'success'
                  ? 'bg-emerald-50/95 border border-emerald-500/30 text-emerald-700'
                  : 'bg-rose-50/95 border border-rose-500/30 text-rose-700'
              }`}
            >
              <span>{feedback.message}</span>
              <button onClick={() => setFeedback(null)} className="text-sm font-bold">×</button>
            </div>
          )}

          <div key={adminTab} className="page-enter space-y-6">
          {/* TAB: DASHBOARD OVERVIEW */}
          {adminTab === 'dashboard' && stats && (
            <div className="space-y-6">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 p-6 rounded-3xl bg-slate-900 border border-slate-800 shadow-xl">
                <div>
                  <h2 className="text-lg font-extrabold text-slate-50">Dashboard</h2>
                  <p className="text-xs text-slate-400">Live overview of deposits, profit and orders</p>
                </div>
                <div className="flex items-center gap-2">
                  <span className={`px-3 py-1 rounded-full text-xs font-bold border ${
                    stats.providerStatus === 'CONNECTED'
                      ? 'bg-emerald-500/10 text-emerald-700 border-emerald-500/30'
                      : 'bg-rose-500/10 text-rose-600 border-rose-500/30'
                  }`}>
                    Provider: {stats.providerStatus}
                  </span>
                </div>
              </div>

              {/* Top Financial & Operational Cards */}
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                <div className="p-5 rounded-2xl bg-slate-900 border border-slate-800 space-y-1">
                  <div className="text-xs text-slate-400 uppercase font-semibold">Total Deposits Approved</div>
                  <div className="text-2xl font-black font-mono text-emerald-700">
                    ₦{stats.walletFundingTotal.toLocaleString()}
                  </div>
                  <div className="text-[10px] text-slate-500">{stats.pendingFundingCount} pending reviews</div>
                </div>

                <div className="p-5 rounded-2xl bg-slate-900 border border-slate-800 space-y-1">
                  <div className="text-xs text-slate-400 uppercase font-semibold">Gross Completed Volume</div>
                  <div className="text-2xl font-black font-mono text-slate-50">
                    ₦{stats.grossRevenue.toLocaleString()}
                  </div>
                  <div className="text-[10px] text-emerald-700 font-medium">Est. Markup: ₦{stats.estimatedMarkupProfit.toLocaleString()}</div>
                </div>

                <div className="p-5 rounded-2xl bg-slate-900 border border-slate-800 space-y-1">
                  <div className="text-xs text-slate-400 uppercase font-semibold">Provider Account Balance</div>
                  <div className="text-2xl font-black font-mono text-emerald-700">
                    ₦{stats.providerBalance.toLocaleString()}
                  </div>
                  <div className="text-[10px] text-slate-500">Live on Grizzly SMS</div>
                </div>

                <div className="p-5 rounded-2xl bg-slate-900 border border-slate-800 space-y-1">
                  <div className="text-xs text-slate-400 uppercase font-semibold">Total Customer Base</div>
                  <div className="text-2xl font-black font-mono text-slate-50">
                    {stats.totalCustomers}
                  </div>
                  <div className="text-[10px] text-slate-500">{stats.activeCustomers} active / unblocked</div>
                </div>
              </div>

              {/* Order Stats Breakdown */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
                <div className="p-4 rounded-2xl bg-slate-900/60 border border-slate-800">
                  <div className="text-xs text-slate-400">Active Lines Waiting SMS</div>
                  <div className="text-xl font-bold font-mono text-amber-700">{stats.activeOrders}</div>
                </div>
                <div className="p-4 rounded-2xl bg-slate-900/60 border border-slate-800">
                  <div className="text-xs text-slate-400">Completed OTPs</div>
                  <div className="text-xl font-bold font-mono text-emerald-700">{stats.completedOrders}</div>
                </div>
                <div className="p-4 rounded-2xl bg-slate-900/60 border border-slate-800">
                  <div className="text-xs text-slate-400">Cancelled / Expired</div>
                  <div className="text-xl font-bold font-mono text-slate-300">{stats.cancelledOrders}</div>
                </div>
                <div className="p-4 rounded-2xl bg-slate-900/60 border border-slate-800">
                  <div className="text-xs text-slate-400">Total Refunded to Users</div>
                  <div className="text-xl font-bold font-mono text-teal-700">₦{stats.refundsTotal.toLocaleString()}</div>
                </div>
              </div>
            </div>
          )}

          {/* TAB: FUNDING REQUESTS (RECEIPT DESK) */}
          {adminTab === 'funding' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-lg font-extrabold text-slate-50">Wallet Deposit Verification Desk</h2>
                  <p className="text-xs text-slate-400">Review transfer receipts and credit customer wallets with 1 click</p>
                </div>
                <span className="text-xs text-slate-400">{fundingRequests.length} total deposit records</span>
              </div>

              {fundingRequests.length === 0 ? (
                <div className="py-12 text-center text-xs text-slate-500 rounded-3xl bg-slate-900 border border-slate-800">
                  No funding requests submitted yet.
                </div>
              ) : (
                <div className="space-y-3">
                  {fundingRequests.map(fr => (
                    <div
                      key={fr.id}
                      className="p-5 rounded-2xl bg-slate-900 border border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-4"
                    >
                      <div className="space-y-1.5">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-bold text-slate-50 bg-slate-800 px-2 py-0.5 rounded">{fr.id}</span>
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

                        <div className="text-sm font-bold text-slate-50">
                          {fr.customerName} <span className="text-xs text-slate-400 font-normal">({fr.customerEmail})</span>
                        </div>

                        <div className="text-xs text-slate-400">
                          Channel: <span className="text-slate-50 font-semibold">{fr.paymentMethodName}</span>
                          {fr.referenceNote && ` • Note: ${fr.referenceNote}`}
                        </div>

                        <div className="text-[10px] text-slate-500">
                          Submitted: {new Date(fr.createdAt).toLocaleString()}
                        </div>
                      </div>

                      <div className="flex flex-col md:items-end gap-3">
                        <div className="text-2xl font-black font-mono text-emerald-700">
                          ₦{fr.amount.toLocaleString('en-NG')}
                        </div>

                        <div className="flex items-center gap-2">
                          {/* Receipt View button */}
                          {fr.receiptUrl && (
                            <button
                              onClick={() => setViewReceiptUrl(fr.receiptUrl)}
                              className="px-3 py-1.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 hover:text-slate-50 text-xs font-semibold flex items-center gap-1.5 border border-slate-700"
                            >
                              <Eye className="w-3.5 h-3.5" />
                              <span>View Receipt</span>
                            </button>
                          )}

                          {fr.status === 'PENDING' && (
                            <>
                              <button
                                onClick={() => handleApproveFunding(fr.id)}
                                className="px-4 py-1.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white font-bold text-xs flex items-center gap-1 shadow-md shadow-emerald-500/20"
                              >
                                <Check className="w-3.5 h-3.5" />
                                <span>Approve & Credit</span>
                              </button>

                              <button
                                onClick={() => handleRejectFunding(fr.id)}
                                className="px-3 py-1.5 rounded-xl bg-rose-50/40 hover:bg-rose-100/60 text-rose-700 border border-rose-500/30 text-xs font-bold"
                              >
                                Decline
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* TAB: CUSTOMERS */}
          {adminTab === 'customers' && (
            <AdminCustomers onFeedback={setFeedback} onAdjust={setAdjustCustomer} refreshKey={customersRefresh} />
          )}

          {/* TAB: ALL ORDERS */}
          {adminTab === 'orders' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-lg font-extrabold text-slate-50">Carrier Orders & Live OTP Logs</h2>
                  <p className="text-xs text-slate-400">Full audit log of carrier numbers and SMS responses</p>
                </div>
                <span className="text-xs text-slate-400">{orders.length} orders shown</span>
              </div>

              <div className="flex flex-col sm:flex-row gap-2">
                <div className="relative flex-1">
                  <Search className="w-4 h-4 text-slate-500 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    value={orderSearch}
                    onChange={e => setOrderSearch(e.target.value)}
                    placeholder="Search by order number (MN-XXXXXX), phone number, customer, email, service or SMS code"
                    className="w-full rounded-xl bg-slate-900 border border-slate-700 focus:border-emerald-500 outline-none pl-10 pr-4 py-2.5 text-sm text-slate-50 placeholder:text-slate-500"
                  />
                </div>
                <div className="sm:w-52"><Select value={orderStatus} onChange={setOrderStatus} title="Status" options={[{ value: '', label: 'All statuses' }, { value: 'WAITING_SMS', label: 'Waiting for SMS' }, { value: 'COMPLETED', label: 'Completed' }, { value: 'CANCELLED', label: 'Cancelled' }, { value: 'EXPIRED', label: 'Expired' }]} /></div>
              </div>

              <div className="space-y-2">
                {orders.map(o => (
                  <div
                    key={o.id}
                    className="p-4 rounded-2xl bg-slate-900 border border-slate-800 flex flex-col md:flex-row md:items-center justify-between gap-3"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        {o.orderNo && (
                          <button
                            onClick={() => { setLookupQuery(o.orderNo!); setAdminTab('lookup'); }}
                            title="Open this order"
                            className="text-[11px] font-black font-mono px-2 py-0.5 rounded-md bg-emerald-500/10 text-emerald-700 border border-emerald-500/30 hover:bg-emerald-500/20"
                          >
                            {o.orderNo}
                          </button>
                        )}
                        <span className="text-xs font-bold text-slate-50">{o.serviceName}</span>
                        <span className="text-xs text-slate-400">({o.countryName})</span>
                        <span className="text-[10px] text-slate-500 font-mono">#{o.providerOrderId} • {o.id}</span>
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                            o.status === 'COMPLETED'
                              ? 'bg-emerald-500/20 text-emerald-700'
                              : o.status === 'WAITING_SMS'
                              ? 'bg-amber-500/20 text-amber-700'
                              : 'bg-slate-800 text-slate-400'
                          }`}
                        >
                          {o.status}
                        </span>
                      </div>
                      <div className="text-sm font-extrabold font-mono text-slate-50">
                        {o.phoneNumber}
                      </div>
                      <div className="text-[10px] text-slate-400">
                        Customer: {o.customerName} ({o.customerEmail}) • Date: {new Date(o.createdAt).toLocaleString()}
                      </div>
                    </div>

                    <div className="flex items-center gap-4 text-right">
                      {o.otpCode && (
                        <div className="p-2 px-3 rounded-xl bg-emerald-50/40 border border-emerald-500/30 text-center">
                          <div className="text-[9px] text-emerald-700 uppercase font-bold">SMS Code</div>
                          <div className="text-base font-black font-mono text-emerald-700">{o.otpCode}</div>
                        </div>
                      )}

                      <div>
                        <div className="text-xs font-bold text-slate-50 font-mono">₦{o.customerPrice.toLocaleString()}</div>
                        <div className="text-[10px] text-slate-500 font-mono">Provider: ₦{o.providerPrice.toLocaleString()}</div>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB: PAYMENT METHODS */}
          {adminTab === 'methods' && (
            <div className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h2 className="text-lg font-extrabold text-slate-50">Configured Deposit Accounts</h2>
                  <p className="text-xs text-slate-400">Bank and crypto accounts displayed to customers during deposit</p>
                </div>
                <button
                  onClick={() => setEditingPaymentMethod({ title: 'Bank Transfer', type: 'BANK', bankName: '', accountName: '', accountNumber: '', instructions: '', isActive: true })}
                  className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white font-bold text-xs"
                >
                  + Add Payment Method
                </button>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {paymentMethods.map(pm => (
                  <div
                    key={pm.id}
                    className="p-5 rounded-2xl bg-slate-900 border border-slate-800 space-y-3"
                  >
                    <div className="flex items-start justify-between">
                      <div>
                        <h3 className="text-sm font-bold text-slate-50">{pm.title}</h3>
                        <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                          pm.isActive ? 'bg-emerald-500/20 text-emerald-700' : 'bg-rose-500/20 text-rose-600'
                        }`}>
                          {pm.isActive ? 'Active on Storefront' : 'Disabled'}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          onClick={() => setEditingPaymentMethod(pm)}
                          className="p-1.5 rounded-lg bg-slate-800 text-slate-300 hover:text-slate-50"
                        >
                          Edit
                        </button>
                        <button
                          onClick={() => handleDeletePaymentMethod(pm.id)}
                          className="p-1.5 rounded-lg bg-rose-50/40 text-rose-700 hover:bg-rose-100"
                        >
                          Delete
                        </button>
                      </div>
                    </div>

                    <div className="p-3 rounded-xl bg-slate-950 space-y-1 text-xs font-mono">
                      <div><span className="text-slate-500">Bank:</span> {pm.bankName}</div>
                      <div><span className="text-slate-500">Account No:</span> <strong className="text-slate-50">{pm.accountNumber}</strong></div>
                      <div><span className="text-slate-500">Account Name:</span> {pm.accountName}</div>
                    </div>

                    {pm.instructions && (
                      <p className="text-[11px] text-slate-400">{pm.instructions}</p>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* TAB: SERVER TOGGLES */}
          {adminTab === 'servers' && settings && (
            <div className="space-y-6 max-w-3xl">
              <div className="space-y-1">
                <h2 className="text-lg font-extrabold text-slate-50">Carrier Server Visibility Toggles</h2>
                <p className="text-xs text-slate-400">
                  Enable or disable individual carrier servers from being displayed to customers. If a server is toggled OFF, customers will not see it on their purchase screen.
                </p>
              </div>

              <div className="space-y-4">
                <div className="p-5 rounded-2xl bg-slate-900 border border-slate-800 flex items-center justify-between gap-4">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-bold text-slate-50">Server 1 — All Countries</span>
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-slate-800 text-slate-300">Grizzly SMS</span>
                    </div>
                    <p className="text-xs text-slate-400">Every country and service, with live stock and live prices. Turn off for maintenance; customers will see numbers as unavailable.</p>
                  </div>
                  <button onClick={() => handleToggleServer('grizzlyEnabled', settings.grizzlyEnabled === false)} className="flex items-center gap-2">
                    {settings.grizzlyEnabled !== false ? (
                      <ToggleRight className="w-10 h-10 text-emerald-700" />
                    ) : (
                      <ToggleLeft className="w-10 h-10 text-slate-600" />
                    )}
                    <span className={`text-xs font-bold ${settings.grizzlyEnabled !== false ? 'text-emerald-700' : 'text-slate-500'}`}>
                      {settings.grizzlyEnabled !== false ? 'Enabled' : 'Disabled'}
                    </span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* TAB: NUMBER PROVIDER & DIAGNOSTICS */}
          {adminTab === 'diagnostics' && settings && (
            <div className="space-y-6">
              <div className="p-6 rounded-3xl bg-slate-900 border border-slate-800 space-y-4">
                <h2 className="text-lg font-extrabold text-slate-50">Grizzly SMS Key, Dollar Rate & Profit Markup</h2>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <label className="text-xs font-bold text-slate-300 uppercase tracking-wider">Grizzly SMS API Key</label>
                    <div className="flex gap-2">
                      <input
                        type="text"
                        defaultValue={settings.grizzlyApiKey}
                        id="grizzly-api-key-input"
                        placeholder="Paste your Grizzly SMS API key here..."
                        className="flex-1 bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 text-xs text-slate-50 font-mono focus:outline-none focus:border-emerald-500"
                      />
                      <button
                        type="button"
                        onClick={() => {
                          const input = document.getElementById('grizzly-api-key-input') as HTMLInputElement;
                          if (input) {
                            handleSaveSettings({ grizzlyApiKey: input.value.trim() });
                          }
                        }}
                        className="px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-bold transition-all shadow-md shadow-emerald-500/20"
                      >
                        Save Key
                      </button>
                    </div>
                    <div className="flex items-center justify-between text-[10px] text-slate-500">
                      <span>Stored securely server-side. Used for all number requests. Never share it.</span>
                      <button
                        type="button"
                        onClick={handleSyncNow}
                        disabled={syncingProvider}
                        className="text-emerald-700 hover:underline font-bold"
                      >
                        {syncingProvider ? 'Connecting...' : '⚡ Test Key & Grizzly Balance'}
                      </button>
                    </div>
                    {syncResult && (
                      <div className={`p-2.5 rounded-xl text-xs font-bold ${
                        syncResult.includes('Connected') ? 'bg-emerald-500/10 text-emerald-700 border border-emerald-500/20' : 'bg-rose-500/10 text-rose-600 border border-rose-500/20'
                      }`}>
                        {syncResult}
                      </div>
                    )}
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-300 uppercase tracking-wider">Profit Markup Type</label>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => handleSaveSettings({ markupType: 'FIXED' })}
                        className={`flex-1 py-2 rounded-xl text-xs font-bold ${
                          settings.markupType === 'FIXED'
                            ? 'bg-emerald-500 text-white'
                            : 'bg-slate-800 text-slate-400'
                        }`}
                      >
                        Fixed (₦ NGN)
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSaveSettings({ markupType: 'PERCENTAGE' })}
                        className={`flex-1 py-2 rounded-xl text-xs font-bold ${
                          settings.markupType === 'PERCENTAGE'
                            ? 'bg-emerald-500 text-white'
                            : 'bg-slate-800 text-slate-400'
                        }`}
                      >
                        Percentage (%)
                      </button>
                    </div>
                  </div>
                </div>

                <div className="space-y-1 max-w-xs">
                  <label className="text-xs font-bold text-slate-300 uppercase tracking-wider">Dollar Rate (₦ per $1)</label>
                  <input
                    type="number"
                    defaultValue={settings.usdToNgn ?? 1600}
                    onBlur={e => handleSaveSettings({ usdToNgn: Number(e.target.value) })}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2 text-xs text-slate-50 font-mono"
                  />
                  <span className="text-[10px] text-slate-500">Grizzly prices are in dollars. We convert at this rate, then add your markup.</span>
                </div>

                <div className="space-y-1 max-w-xs">
                  <label className="text-xs font-bold text-slate-300 uppercase tracking-wider">
                    Markup Value ({settings.markupType === 'FIXED' ? '₦ Naira' : '% Percent'})
                  </label>
                  <input
                    type="number"
                    defaultValue={settings.markupValue}
                    onBlur={e => handleSaveSettings({ markupValue: Number(e.target.value) })}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2 text-xs text-slate-50 font-mono"
                  />
                  <span className="text-[10px] text-slate-500">Example: 50 adds ₦50 to each provider cost</span>
                </div>
              </div>

              {/* Real-time Diagnostics Log */}
              <div className="p-6 rounded-3xl bg-slate-900 border border-slate-800 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-bold text-slate-50 uppercase tracking-wider">Recent Provider API Interactions</h3>
                    <p className="text-xs text-slate-400">Live request/response trace logs for troubleshooting</p>
                  </div>
                  <button
                    onClick={() => api.admin.getDiagnostics().then(res => setDiagnosticsLogs(res.logs))}
                    className="text-xs text-emerald-700 hover:underline"
                  >
                    Refresh Logs
                  </button>
                </div>

                <div className="max-h-80 overflow-y-auto space-y-2">
                  {diagnosticsLogs.length === 0 ? (
                    <div className="py-6 text-center text-xs text-slate-500">No logs recorded yet.</div>
                  ) : (
                    diagnosticsLogs.map(log => (
                      <div
                        key={log.id}
                        className="p-3 rounded-xl bg-slate-950 border border-slate-800/80 text-xs font-mono space-y-1"
                      >
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-emerald-700 font-bold">{log.action} • {log.server}</span>
                          <span className={log.status === 'SUCCESS' ? 'text-emerald-700' : 'text-rose-600'}>
                            [{log.status}] {log.statusCode ? `Code: ${log.statusCode}` : ''}
                          </span>
                        </div>
                        <div className="text-[10px] text-slate-400 truncate">
                          Params: {JSON.stringify(log.params)}
                        </div>
                        {log.responsePreview && (
                          <div className="text-[10px] text-slate-500 truncate">
                            Preview: {log.responsePreview}
                          </div>
                        )}
                        {log.error && (
                          <div className="text-[10px] text-rose-600">
                            Error: {log.error}
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          )}

          {/* TAB: TELEGRAM BOT ALERTS */}
          {adminTab === 'telegram' && settings && (
            <div className="space-y-6 max-w-2xl">
              <div className="space-y-1">
                <h2 className="text-lg font-extrabold text-slate-50">Telegram Instant Deposit Notifications</h2>
                <p className="text-xs text-slate-400">
                  Receive instant Telegram messages with transfer amounts, user names, and receipt photos when customers fund their wallets.
                </p>
              </div>

              {telegramResult && (
                <div
                  className={`p-4 rounded-2xl text-xs flex items-center gap-2 ${
                    telegramResult.success
                      ? 'bg-emerald-50/40 border border-emerald-500/30 text-emerald-700'
                      : 'bg-rose-50/40 border border-rose-500/30 text-rose-700'
                  }`}
                >
                  {telegramResult.success ? <CheckCircle2 className="w-4 h-4 text-emerald-700" /> : <AlertTriangle className="w-4 h-4 text-rose-600" />}
                  <span>{telegramResult.message}</span>
                </div>
              )}

              <div className="p-6 rounded-3xl bg-slate-900 border border-slate-800 space-y-4">
                <div className="flex items-center justify-between pb-3 border-b border-slate-800">
                  <div>
                    <div className="text-xs font-bold text-slate-50">Enable Telegram Alerts</div>
                    <div className="text-[11px] text-slate-400">Send notifications for new deposit receipts</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleSaveSettings({ telegramEnabled: !settings.telegramEnabled })}
                  >
                    {settings.telegramEnabled ? (
                      <ToggleRight className="w-9 h-9 text-emerald-700" />
                    ) : (
                      <ToggleLeft className="w-9 h-9 text-slate-600" />
                    )}
                  </button>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-300 uppercase tracking-wider">Telegram Bot Token</label>
                  <input
                    type="text"
                    defaultValue={settings.telegramBotToken}
                    onBlur={e => handleSaveSettings({ telegramBotToken: e.target.value.trim() })}
                    placeholder="e.g. 123456789:ABCdefGHIjklmnOPQRstuvw"
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 text-xs text-slate-50 font-mono focus:outline-none focus:border-emerald-500"
                  />
                  <span className="text-[10px] text-slate-500">Obtained from @BotFather on Telegram</span>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-300 uppercase tracking-wider">Telegram Destination Chat ID</label>
                  <input
                    type="text"
                    defaultValue={settings.telegramChatId}
                    onBlur={e => handleSaveSettings({ telegramChatId: e.target.value.trim() })}
                    placeholder="e.g. 987654321 or -100123456789"
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 text-xs text-slate-50 font-mono focus:outline-none focus:border-emerald-500"
                  />
                  <span className="text-[10px] text-slate-500">Your personal Telegram ID or notification group/channel ID</span>
                </div>

                <div className="pt-3">
                  <button
                    type="button"
                    onClick={handleTestTelegram}
                    disabled={telegramTesting}
                    className="px-5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold flex items-center gap-2 transition-all disabled:opacity-50"
                  >
                    {telegramTesting ? (
                      <RefreshCw className="w-4 h-4 animate-spin text-emerald-700" />
                    ) : (
                      <Send className="w-4 h-4 text-emerald-700" />
                    )}
                    <span>Send Test Message to Telegram</span>
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* TAB: SUPPORT DESK */}
          {adminTab === 'support' && settings && (
            <div className="space-y-6 max-w-2xl">
              <div className="space-y-1">
                <h2 className="text-lg font-extrabold text-slate-50">Customer Support Settings</h2>
                <p className="text-xs text-slate-400">Every support and contact button on the site opens your Telegram support bot</p>
              </div>

              <div className="p-6 rounded-3xl bg-slate-900 border border-emerald-500/40 space-y-2">
                <div className="flex items-center justify-between gap-3">
                  <label className="text-xs font-bold text-slate-300 uppercase tracking-wider">Telegram Support Bot</label>
                  <SupportSwitch on={settings.supportTelegramEnabled !== false} onChange={v => handleSaveSettings({ supportTelegramEnabled: v })} />
                </div>
                <input
                  type="text"
                  defaultValue={settings.supportTelegramBot}
                  onBlur={e => handleSaveSettings({ supportTelegramBot: e.target.value.trim() })}
                  placeholder="e.g. MarvelNumsSupportBot"
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 text-xs text-slate-50 font-mono focus:outline-none focus:border-emerald-500"
                />
                <span className="text-[10px] text-slate-500 block">The bot's username (with or without @, or the t.me link). Customers land in a chat with it. When Telegram is on and a username is set, every support button opens Telegram. If it is off or empty, WhatsApp is used (if it is on).</span>
              </div>

              <div className="p-6 rounded-3xl bg-slate-900 border border-slate-800 space-y-4">
                <div className="flex items-center justify-between gap-3">
                  <div className="text-[10px] uppercase tracking-wider font-bold text-slate-500">WhatsApp contact</div>
                  <SupportSwitch on={settings.supportWhatsappEnabled !== false} onChange={v => handleSaveSettings({ supportWhatsappEnabled: v })} />
                </div>
                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-300 uppercase tracking-wider">WhatsApp Phone Number</label>
                  <input
                    type="text"
                    defaultValue={settings.whatsappNumber}
                    onBlur={e => handleSaveSettings({ whatsappNumber: e.target.value.trim() })}
                    placeholder="e.g. 2348012345678 (no + or spaces)"
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 text-xs text-slate-50 font-mono focus:outline-none focus:border-emerald-500"
                  />
                  <span className="text-[10px] text-slate-500">Must include country code (e.g. 234 for Nigeria)</span>
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-300 uppercase tracking-wider">Support Desk Name</label>
                  <input
                    type="text"
                    defaultValue={settings.whatsappSupportName}
                    onBlur={e => handleSaveSettings({ whatsappSupportName: e.target.value.trim() })}
                    placeholder="e.g. Marvel Nums Official Desk"
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2.5 text-xs text-slate-50 focus:outline-none focus:border-emerald-500"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-300 uppercase tracking-wider">Default Pre-filled Message</label>
                  <textarea
                    rows={3}
                    defaultValue={settings.whatsappDefaultMessage}
                    onBlur={e => handleSaveSettings({ whatsappDefaultMessage: e.target.value.trim() })}
                    className="w-full bg-slate-950 border border-slate-800 rounded-xl p-3 text-xs text-slate-50 focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>
            </div>
          )}

          {/* TAB: CHANGE ADMIN PASSWORD */}
          {adminTab === 'gateways' && <AdminGateways onFeedback={setFeedback} />}

          {adminTab === 'boost' && <AdminBoost onFeedback={setFeedback} />}
          {adminTab === 'market' && <AdminMarket onFeedback={setFeedback} />}
          {adminTab === 'activationCodes' && <AdminActivationCodes onFeedback={setFeedback} />}
          {adminTab === 'logos' && <AdminLogos onFeedback={setFeedback} />}
          {adminTab === 'tick' && <AdminTick onFeedback={setFeedback} />}
          {adminTab === 'websites' && <AdminWebsites onFeedback={setFeedback} />}
          {adminTab === 'partners' && <AdminPartners />}
          {adminTab === 'vtu' && <AdminVtu onFeedback={setFeedback} />}
          {adminTab === 'tutorials' && <AdminTutorials />}
          {adminTab === 'popup' && <AdminPopup />}
          {adminTab === 'prices' && <AdminPrices />}
          {adminTab === 'perks' && <AdminPerks />}
          {adminTab === 'pricing' && <AdminPricing />}
          {adminTab === 'rate' && <AdminRate />}
          {adminTab === 'features' && <AdminFeatures />}
          {adminTab === 'livechat' && <AdminLiveChat onUnread={setChatUnread} />}
          {adminTab === 'sms' && <><AdminOtpSuite /><AdminSms onFeedback={setFeedback} /></>}
          {adminTab === 'database' && <AdminDatabase onFeedback={setFeedback} />}

          {adminTab === 'pictures' && <AdminProducts category="picture" onFeedback={setFeedback} />}

          {adminTab === 'tools' && <AdminProducts category="tool" onFeedback={setFeedback} />}

          {adminTab === 'reports' && <AdminReports onFeedback={setFeedback} />}

          {adminTab === 'lookup' && <AdminOrderLookup onFeedback={setFeedback} initialQuery={lookupQuery} key={lookupQuery} />}

          {adminTab === 'bot' && <AdminBotAccess onFeedback={setFeedback} />}

          {adminTab === 'activity' && <AdminActivityLog onFeedback={setFeedback} />}

          {adminTab === 'security' && (
            <div className="space-y-6 max-w-md">
              <AdminTwoStep onFeedback={setFeedback} />
              <AdminBackup onFeedback={setFeedback} />
              <div className="space-y-1">
                <h2 className="text-lg font-extrabold text-slate-50">Change Admin Security Key</h2>
                <p className="text-xs text-slate-400">Update the master password used to access the administrative portal</p>
              </div>

              {passChangeMsg && (
                <div
                  className={`p-4 rounded-2xl text-xs flex items-center gap-2 ${
                    passChangeMsg.success
                      ? 'bg-emerald-50/40 border border-emerald-500/30 text-emerald-700'
                      : 'bg-rose-50/40 border border-rose-500/30 text-rose-700'
                  }`}
                >
                  {passChangeMsg.success ? <CheckCircle2 className="w-4 h-4 text-emerald-700" /> : <AlertTriangle className="w-4 h-4 text-rose-600" />}
                  <span>{passChangeMsg.text}</span>
                </div>
              )}

              <form onSubmit={handleChangePassword} noValidate className="p-6 rounded-3xl bg-slate-900 border border-slate-800 space-y-4">
                <div className="space-y-1">
                  <label className="text-xs font-bold text-slate-300 uppercase tracking-wider">New Admin Password</label>
                  <div className="relative">
                    <Key className="w-4 h-4 text-slate-500 absolute left-3.5 top-3" />
                    <input
                      type="password"
                      value={newAdminPass}
                      onChange={e => setNewAdminPass(e.target.value)}
                      placeholder="Enter new strong password"
                      required
                      className="w-full bg-slate-950 border border-slate-800 rounded-xl pl-10 pr-4 py-2.5 text-xs text-slate-50 focus:outline-none focus:border-emerald-500"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  className="w-full py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white font-bold text-xs"
                >
                  Save New Password
                </button>
              </form>
            </div>
          )}
          </div>

        </main>
      </div>

      {/* MODAL: FULL RECEIPT VIEWER */}
      {viewReceiptUrl && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/90 backdrop-blur-sm animate-in fade-in">
          <div className="relative max-w-2xl max-h-[90vh] bg-slate-900 rounded-3xl p-4 border border-slate-800 shadow-2xl flex flex-col items-center">
            <button
              onClick={() => setViewReceiptUrl(null)}
              className="absolute top-4 right-4 p-2 rounded-xl bg-slate-800 text-slate-300 hover:text-slate-50"
            >
              <X className="w-5 h-5" />
            </button>
            <h3 className="text-sm font-bold text-slate-50 mb-3">Customer Transfer Receipt Proof</h3>
            <div className="overflow-auto max-h-[75vh] rounded-xl border border-slate-800">
              <img src={viewReceiptUrl} alt="Transfer Receipt" className="max-w-full h-auto" />
            </div>
          </div>
        </div>
      )}

      {/* MODAL: MANUAL WALLET ADJUSTMENT */}
      {adjustCustomer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm animate-in fade-in">
          <div className="relative w-full max-w-md rounded-3xl bg-slate-900 border border-slate-800 shadow-2xl p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <h3 className="text-sm font-bold text-slate-50">Manual Wallet Adjustment</h3>
              <button onClick={() => setAdjustCustomer(null)} className="text-slate-400 hover:text-slate-50">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="text-xs text-slate-300">
              Customer: <strong className="text-slate-50">{adjustCustomer.name}</strong> ({adjustCustomer.email})
              <div className="text-[11px] text-slate-400">Current Balance: ₦{adjustCustomer.balance.toLocaleString()}</div>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-bold text-slate-300 uppercase">Amount to Add or Deduct (₦)</label>
              <input
                type="number"
                value={adjustAmount}
                onChange={e => setAdjustAmount(e.target.value)}
                placeholder="e.g. 500 (or -500 for debit)"
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2 text-xs text-slate-50 font-mono"
              />
              <span className="text-[10px] text-slate-500">Positive number credits wallet; negative number debits.</span>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-bold text-slate-300 uppercase">Reason for Audit Log</label>
              <input
                type="text"
                value={adjustReason}
                onChange={e => setAdjustReason(e.target.value)}
                placeholder="e.g. Promotional bonus / manual offline payment"
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-4 py-2 text-xs text-slate-50"
              />
            </div>

            {adjustError && <div className="text-xs text-rose-700 bg-rose-500/10 border border-rose-500/20 rounded-xl p-3">{adjustError}</div>}
            <div className="flex justify-end gap-2 pt-2">
              <button
                onClick={() => setAdjustCustomer(null)}
                className="px-4 py-2 rounded-xl bg-slate-800 text-slate-300 text-xs font-bold"
              >
                Cancel
              </button>
              <button
                onClick={handleSaveAdjustment}
                className="px-5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-bold"
              >
                Apply Adjustment
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: ADD / EDIT PAYMENT METHOD */}
      {editingPaymentMethod && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm animate-in fade-in">
          <div className="relative w-full max-w-md rounded-3xl bg-slate-900 border border-slate-800 shadow-2xl p-6 space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-800">
              <h3 className="text-sm font-bold text-slate-50">
                {editingPaymentMethod.id ? 'Edit Payment Method' : 'Add New Payment Account'}
              </h3>
              <button onClick={() => setEditingPaymentMethod(null)} className="text-slate-400 hover:text-slate-50">
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="space-y-3 text-xs">
              <div>
                <label className="font-bold text-slate-300 uppercase block mb-1">Display Title</label>
                <input
                  type="text"
                  value={editingPaymentMethod.title || ''}
                  onChange={e => setEditingPaymentMethod({ ...editingPaymentMethod, title: e.target.value })}
                  placeholder="e.g. OPay / PalmPay / Kuda"
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-slate-50"
                />
              </div>

              <div>
                <label className="font-bold text-slate-300 uppercase block mb-1">Bank Name</label>
                <input
                  type="text"
                  value={editingPaymentMethod.bankName || ''}
                  onChange={e => setEditingPaymentMethod({ ...editingPaymentMethod, bankName: e.target.value })}
                  placeholder="e.g. OPay Digital Services"
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-slate-50"
                />
              </div>

              <div>
                <label className="font-bold text-slate-300 uppercase block mb-1">Account Number</label>
                <input
                  type="text"
                  value={editingPaymentMethod.accountNumber || ''}
                  onChange={e => setEditingPaymentMethod({ ...editingPaymentMethod, accountNumber: e.target.value })}
                  placeholder="e.g. 8123456789"
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-slate-50 font-mono"
                />
              </div>

              <div>
                <label className="font-bold text-slate-300 uppercase block mb-1">Account Name</label>
                <input
                  type="text"
                  value={editingPaymentMethod.accountName || ''}
                  onChange={e => setEditingPaymentMethod({ ...editingPaymentMethod, accountName: e.target.value })}
                  placeholder="e.g. Marvel Nums Enterprise"
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-slate-50"
                />
              </div>

              <div>
                <label className="font-bold text-slate-300 uppercase block mb-1">Special Instructions</label>
                <textarea
                  rows={2}
                  value={editingPaymentMethod.instructions || ''}
                  onChange={e => setEditingPaymentMethod({ ...editingPaymentMethod, instructions: e.target.value })}
                  placeholder="e.g. Please use your registered phone number as narration"
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl p-2 text-slate-50"
                />
              </div>

              <div className="flex items-center gap-2 pt-1">
                <input
                  type="checkbox"
                  id="pm-active"
                  checked={editingPaymentMethod.isActive !== false}
                  onChange={e => setEditingPaymentMethod({ ...editingPaymentMethod, isActive: e.target.checked })}
                  className="rounded text-emerald-500"
                />
                <label htmlFor="pm-active" className="text-slate-300 font-semibold cursor-pointer">
                  Active (show to customers on deposit screen)
                </label>
              </div>
            </div>

            <div className="flex justify-end gap-2 pt-3 border-t border-slate-800">
              <button
                onClick={() => setEditingPaymentMethod(null)}
                className="px-4 py-2 rounded-xl bg-slate-800 text-slate-300 text-xs font-bold"
              >
                Cancel
              </button>
              <button
                onClick={handleSavePaymentMethod}
                className="px-5 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-bold"
              >
                Save Account
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
};
