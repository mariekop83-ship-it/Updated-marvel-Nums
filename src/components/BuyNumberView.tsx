import { myPerks } from '../myPerks';
import React, { useState, useEffect } from 'react';
import {
  PhoneCall,
  Search,
  CheckCircle2,
  AlertCircle,
  Clock,
  ShieldCheck,
  Zap,
  Radio,
  Sparkles,
  ArrowRight,
  RefreshCw,
  Info,
  Copy,
  Check,
  ExternalLink,
  Lock
} from 'lucide-react';
import { confirmDialog, noticeDialog } from './ui/Dialogs';
import { api } from '../api/client';
import { ServerOption, Country, ServiceItem, User, Order } from '../types';
import { resolveCountryFlag, resolveCountryDialCode } from '../utils/countryData';
import { Step } from './ui/Steps';

interface BuyNumberViewProps {
  user: User | null;
  walletBalance: number;
  onOpenFundWallet: () => void;
  onOpenAuth: () => void;
  onOrderCompleted: () => void;
}

export const BuyNumberView: React.FC<BuyNumberViewProps> = ({
  user,
  walletBalance,
  onOpenFundWallet,
  onOpenAuth,
  onOrderCompleted
}) => {
  const [servers, setServers] = useState<ServerOption[]>([]);
  const [selectedServer, setSelectedServer] = useState<'grizzly'>('grizzly');
  const [countries, setCountries] = useState<Country[]>([]);
  const [selectedCountry, setSelectedCountry] = useState<Country | null>(null);
  const [countryOpen, setCountryOpen] = useState(true);
  const [serviceOpen, setServiceOpen] = useState(true);
  const [countrySearch, setCountrySearch] = useState('');

  const [services, setServices] = useState<ServiceItem[]>([]);
  const [selectedService, setSelectedService] = useState<ServiceItem | null>(null);
  const [serviceSearch, setServiceSearch] = useState('');
  type Pool = { poolCost: number; count: number; providerPrice: number; customerPrice: number };
  const [pools, setPools] = useState<Pool[]>([]);
  const [selectedPool, setSelectedPool] = useState<Pool | null>(null);
  const [loadingPools, setLoadingPools] = useState(false);

  const [loadingServers, setLoadingServers] = useState(true);
  const [loadingCountries, setLoadingCountries] = useState(false);
  const [loadingServices, setLoadingServices] = useState(false);
  const [purchasing, setPurchasing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Purchased order modal state for instant copy and viewing
  const [purchasedOrder, setPurchasedOrder] = useState<Order | null>(null);
  const [copiedNumber, setCopiedNumber] = useState(false);

  // 1. Load available servers
  useEffect(() => {
    async function loadServers() {
      try {
        setLoadingServers(true);
        const res = await api.getServers();
        setServers(res.servers);
        if (res.servers.length > 0) {
          const defaultServer = res.servers[0].id;
          setSelectedServer(defaultServer);
        }
      } catch (err) {
        console.error('Failed to load servers:', err);
      } finally {
        setLoadingServers(false);
      }
    }
    loadServers();
  }, []);

  // 2. Load countries when server changes
  useEffect(() => {
    async function loadCountries() {
      if (!selectedServer) return;
      try {
        setLoadingCountries(true);
        setErrorMsg(null);
        const res = await api.getCountries(selectedServer);
        
        // Enrich countries with proper flags
        const enrichedCountries = res.countries.map(c => ({
          ...c,
          flag: c.flag && c.flag !== '🌐' ? c.flag : resolveCountryFlag(c.name, c.code),
          dialCode: c.dialCode || resolveCountryDialCode(c.name)
        }));
        
        setCountries(enrichedCountries);
        setSelectedCountry(null); setCountryOpen(true); setServiceOpen(true);
      } catch (err: any) {
        setErrorMsg('Failed to load countries for this server');
      } finally {
        setLoadingCountries(false);
      }
    }
    loadCountries();
  }, [selectedServer]);

  // 3. Load services when country or server changes
  useEffect(() => {
    async function loadServices() {
      if (!selectedServer || !selectedCountry) return;
      try {
        setLoadingServices(true);
        setErrorMsg(null);
        const res = await api.getServices(selectedServer, selectedCountry.id);
        setServices(res.services);
        if (res.services.length > 0) {
          setSelectedService(null);
        } else {
          setSelectedService(null);
        }
      } catch (err: any) {
        setErrorMsg('Failed to load services for this line');
      } finally {
        setLoadingServices(false);
      }
    }
    loadServices();
  }, [selectedServer, selectedCountry]);

  // 4. Load the number pools (price levels) once a service is chosen; the cheapest is preselected
  useEffect(() => {
    setPools([]); setSelectedPool(null);
    if (!selectedServer || !selectedCountry || !selectedService) return;
    let cancelled = false;
    setLoadingPools(true);
    api.getPools(selectedServer, selectedCountry.id, selectedService.code)
      .then(r => { if (cancelled) return; setPools(r.pools); setSelectedPool(r.pools[0] || null); })
      .catch(() => { if (!cancelled) setErrorMsg('Could not load the number pools. Please pick the service again.'); })
      .finally(() => { if (!cancelled) setLoadingPools(false); });
    return () => { cancelled = true; };
  }, [selectedServer, selectedCountry, selectedService?.code]);

  const buyPrice = selectedPool ? selectedPool.customerPrice : (selectedService?.customerPrice || 0);

  // Filter countries
  const filteredCountries = countries.filter(c =>
    c.name.toLowerCase().includes(countrySearch.toLowerCase()) ||
    c.code.toLowerCase().includes(countrySearch.toLowerCase())
  );

  // Filter services
  const filteredServices = services.filter(s =>
    s.name.toLowerCase().includes(serviceSearch.toLowerCase()) ||
    s.code.toLowerCase().includes(serviceSearch.toLowerCase())
  );

  const askToFund = async (price: number) => {
    const ok = await confirmDialog({
      title: 'Your balance is too low',
      message: `This number costs ₦${price.toLocaleString()} but your wallet has ₦${walletBalance.toLocaleString()}.\nFund your wallet to continue.`,
      confirmText: 'Fund wallet', cancelText: 'Not now'
    });
    if (ok) onOpenFundWallet();
  };

  // Handle Buy Number

  const handleBuyNumber = async () => {
    if (!user) {
      onOpenAuth();
      return;
    }

    if (!selectedServer || !selectedCountry || !selectedService) {
      setErrorMsg('Please select a server, country, and service.');
      return;
    }

    if (!selectedPool) {
      setErrorMsg('Please choose a number pool.');
      return;
    }

    if (walletBalance + myPerks().maxOff < buyPrice) {
      askToFund(buyPrice);
      return;
    }

    try {
      setPurchasing(true);
      setErrorMsg(null);
      setSuccessMsg(null);

      const res = await api.buyNumber({
        serverId: selectedServer,
        countryId: selectedCountry.id,
        countryName: selectedCountry.name,
        serviceCode: selectedService.code,
        serviceName: selectedService.name,
        expectedPrice: buyPrice,
        poolCost: selectedPool.poolCost
      });

      if (res.success && res.order) {
        setPurchasedOrder(res.order);
        setSuccessMsg(`Allocated Number: ${res.order.phoneNumber}`);
      }
    } catch (err: any) {
      const m: string = err.message || '';
      if (/price just changed/i.test(m)) {
        const np = Number((m.match(/₦([\d,]+)/) || [])[1]?.replace(/,/g, ''));
        if (np > 0) {
          setPools(list => list.map(x => (x.poolCost === selectedPool?.poolCost ? { ...x, customerPrice: np } : x)));
          setSelectedPool(p => (p ? { ...p, customerPrice: np } : p));
        }
        void noticeDialog({ title: 'Price updated', message: m, tone: 'primary' });
      }
      else if (/insufficient/i.test(m)) askToFund(buyPrice);
      else void noticeDialog({ title: 'Could not get a number', message: m || 'We could not get this number right now. You were not charged. Please try another server or country.', tone: 'danger' });
    } finally {
      setPurchasing(false);
    }
  };

  const copyNumberToClipboard = (phone: string) => {
    navigator.clipboard.writeText(phone);
    setCopiedNumber(true);
    setTimeout(() => setCopiedNumber(false), 2500);
  };

  const handleContinueToActive = () => {
    setPurchasedOrder(null);
    onOrderCompleted();
  };

  const getServerFlag = () => '🌍';

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      {/* Header Banner */}
      <div className="relative overflow-hidden rounded-3xl bg-gradient-to-r from-slate-900 via-slate-900 to-emerald-50 border border-slate-800 p-6 sm:p-8 shadow-xl">
        <div className="relative z-10 max-w-2xl space-y-2">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/20 text-emerald-700 text-xs font-semibold">
            <Zap className="w-3.5 h-3.5" />
            <span>Instant delivery • Automatic refund if no code arrives</span>
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold text-slate-50 tracking-tight">
            Get a Number for Verification
          </h1>
          <p className="text-slate-400 text-xs sm:text-sm leading-relaxed">
            Pick a server, country and service. Your code shows here as soon as it arrives. You have 20 minutes, and you are refunded automatically if nothing comes.
          </p>
        </div>
        <div className="absolute top-0 right-0 -mt-10 -mr-10 w-64 h-64 bg-emerald-500/10 rounded-full blur-3xl pointer-events-none" />
      </div>

      {/* Messages */}
      {errorMsg && (
        <div className="p-4 rounded-2xl bg-rose-50/40 border border-rose-500/30 text-rose-700 text-xs flex items-start gap-3 animate-in fade-in">
          <AlertCircle className="w-4 h-4 shrink-0 text-rose-600 mt-0.5" />
          <div className="flex-1 leading-relaxed">{errorMsg}</div>
          <button onClick={() => setErrorMsg(null)} className="text-rose-600 hover:text-rose-700">×</button>
        </div>
      )}

      {/* SUCCESS MODAL / NUMBER DISPLAY FOR INSTANT COPY */}
      {purchasedOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md animate-in fade-in">
          <div className="w-full max-w-lg bg-slate-900 border border-emerald-500/50 rounded-3xl p-6 sm:p-8 shadow-2xl space-y-6 relative overflow-hidden">
            <div className="absolute top-0 left-0 right-0 h-1.5 bg-gradient-to-r from-emerald-500 via-emerald-400 to-emerald-500" />
            
            <div className="text-center space-y-2">
              <div className="w-14 h-14 rounded-2xl bg-emerald-500/20 text-emerald-700 border border-emerald-500/40 flex items-center justify-center mx-auto">
                <CheckCircle2 className="w-8 h-8 text-emerald-700" />
              </div>
              <h2 className="text-xl sm:text-2xl font-black text-slate-50">Number Ready to Use!</h2>
              <p className="text-xs text-slate-400">
                Line activated successfully. Copy this number to paste into {purchasedOrder.serviceName}.
              </p>
            </div>

            {/* Huge Phone Number Card with Copy Button */}
            <div className="p-5 rounded-2xl bg-slate-950 border border-slate-800 space-y-3">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <div className="flex items-center gap-1.5">
                  <span className="text-lg">{resolveCountryFlag(purchasedOrder.countryName, purchasedOrder.countryId)}</span>
                  <span className="font-semibold text-slate-50">{purchasedOrder.countryName}</span>
                  <span>•</span>
                  <span className="text-emerald-700 font-semibold">{purchasedOrder.serviceName}</span>
                </div>
                <span className="text-[10px] font-mono text-slate-500">Ref: #{purchasedOrder.providerOrderId}</span>
              </div>

              <div className="flex items-center justify-between gap-3 bg-slate-900/90 p-4 rounded-xl border border-emerald-500/30">
                <span className="text-2xl sm:text-3xl font-black font-mono text-emerald-700 tracking-wider select-all truncate">
                  {purchasedOrder.phoneNumber}
                </span>
                <button
                  id="copy-allocated-number-btn"
                  onClick={() => copyNumberToClipboard(purchasedOrder.phoneNumber)}
                  className="px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white font-black text-xs flex items-center gap-2 shadow-lg shadow-emerald-500/20 transition-all hover:scale-105 active:scale-95 shrink-0"
                >
                  {copiedNumber ? (
                    <>
                      <Check className="w-4 h-4 text-slate-50" />
                      <span>Copied!</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-4 h-4 text-slate-50" />
                      <span>Copy Number</span>
                    </>
                  )}
                </button>
              </div>

              {/* Policy reminders */}
              <div className="text-[11px] text-slate-400 space-y-1.5 pt-1">
                <div className="flex items-center gap-2 text-emerald-700 font-semibold">
                  <Clock className="w-3.5 h-3.5" />
                  <span>20-Minute Countdown Active</span>
                </div>
                <p className="leading-relaxed text-slate-400">
                  • As soon as the verification SMS arrives, your code will show here instantly.
                  <br />
                  • Cancel & Refund unlocks 5 minutes after purchase (the provider does not allow earlier cancels).
                  <br />
                  • If no code arrives within 20 minutes, your money is returned to your wallet automatically. Once a code arrives, the number cannot be cancelled.
                </p>
              </div>
            </div>

            {/* Action Buttons */}
            <div className="flex flex-col sm:flex-row gap-3">
              <button
                onClick={handleContinueToActive}
                className="flex-1 py-3 px-5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white font-extrabold text-xs transition-all shadow-lg shadow-emerald-500/20 flex items-center justify-center gap-2"
              >
                <span>Go to Live OTP Monitor</span>
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* STEP BY STEP: country -> service -> buy. Each finished step folds up and the next one opens and scrolls into view. */}
      <Step
        n={1} title="Choose a country"
        state={selectedCountry && !countryOpen ? 'done' : 'open'}
        summary={selectedCountry && (<span>{selectedCountry.flag && selectedCountry.flag !== '🌐' ? selectedCountry.flag : resolveCountryFlag(selectedCountry.name, selectedCountry.code)} {selectedCountry.name}</span>)}
        onChange={() => { setCountryOpen(true); setServiceOpen(true); }}
        hint={`${filteredCountries.length} countries. Pick one and we take you to the next step.`}
      >
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
          <input
            type="text"
            value={countrySearch}
            onChange={e => setCountrySearch(e.target.value)}
            placeholder="Search country or code (US, GB, NG)..."
            className="w-full bg-slate-950 border border-slate-800 rounded-xl pl-9 pr-3 py-2.5 text-xs text-slate-50 placeholder-slate-500 focus:outline-none focus:border-emerald-500"
          />
        </div>
        <div className="bg-slate-950/70 border border-slate-800 rounded-2xl p-2 max-h-72 overflow-y-auto space-y-1">
          {loadingCountries ? (
            <div className="text-center py-8 text-xs text-slate-500 flex items-center justify-center gap-2">
              <RefreshCw className="w-4 h-4 animate-spin text-emerald-700" />
              <span>Loading country routes...</span>
            </div>
          ) : filteredCountries.length === 0 ? (
            <div className="text-center py-8 text-xs text-slate-500">No countries found</div>
          ) : (
            filteredCountries.map(c => {
              const isSelected = selectedCountry?.id === c.id;
              const flagEmoji = c.flag && c.flag !== '🌐' ? c.flag : resolveCountryFlag(c.name, c.code);
              return (
                <button
                  key={c.id}
                  id={`country-opt-${c.id}`}
                  onClick={() => { setSelectedCountry(c); setCountryOpen(false); setServiceOpen(true); setServiceSearch(''); setSelectedService(null); }}
                  className={`w-full flex items-center justify-between p-2.5 rounded-xl text-xs transition-all ${
                    isSelected
                      ? 'bg-emerald-500/15 border border-emerald-500/40 text-slate-50 font-semibold shadow-sm'
                      : 'text-slate-300 hover:bg-slate-900/80 hover:text-slate-50 border border-transparent'
                  }`}
                >
                  <div className="flex items-center gap-2.5 truncate">
                    <span className="text-xl shrink-0" role="img" aria-label={c.name}>{flagEmoji}</span>
                    <span className="truncate">{c.name}</span>
                  </div>
                  {c.dialCode && <span className="font-mono text-slate-400 text-[11px] shrink-0 ml-2">{c.dialCode}</span>}
                </button>
              );
            })
          )}
        </div>
      </Step>

      <Step
        n={2} title="Choose a service"
        state={!selectedCountry || (countryOpen) ? 'wait' : selectedService && !serviceOpen ? 'done' : 'open'}
        summary={selectedService && (<span>{selectedService.name} · ₦{selectedService.customerPrice.toLocaleString('en-NG')}</span>)}
        onChange={() => setServiceOpen(true)}
        hint={`${filteredServices.length} services ready. Pick the app you need a code for.`}
      >
        <div className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3 top-3" />
          <input
            type="text"
            value={serviceSearch}
            onChange={e => setServiceSearch(e.target.value)}
            placeholder="Search WhatsApp, Telegram, Google, Instagram, OpenAI..."
            className="w-full bg-slate-950 border border-slate-800 rounded-xl pl-9 pr-3 py-2.5 text-xs text-slate-50 placeholder-slate-500 focus:outline-none focus:border-emerald-500"
          />
        </div>
        <div className="bg-slate-950/70 border border-slate-800 rounded-2xl p-2 max-h-80 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-2">
          {loadingServices ? (
            <div className="col-span-2 text-center py-10 text-xs text-slate-500 flex items-center justify-center gap-2">
              <RefreshCw className="w-4 h-4 animate-spin text-emerald-700" />
              <span>Loading live prices...</span>
            </div>
          ) : filteredServices.length === 0 ? (
            <div className="col-span-2 text-center py-8 text-xs text-slate-500">No services matching search</div>
          ) : (
            filteredServices.map(s => {
              const isSelected = selectedService?.code === s.code;
              return (
                <button
                  key={s.code}
                  id={`service-card-${s.code}`}
                  onClick={() => { setSelectedService(s); setServiceOpen(false); }}
                  className={`flex items-center justify-between p-3 rounded-xl text-left transition-all border ${
                    isSelected
                      ? 'bg-slate-900 border-emerald-500 shadow-md shadow-emerald-500/10'
                      : 'bg-slate-900/40 hover:bg-slate-900/80 border-slate-800/80'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <div className={`w-8 h-8 rounded-lg flex items-center justify-center font-bold text-xs ${isSelected ? 'bg-emerald-500 text-white' : 'bg-slate-800 text-slate-300'}`}>
                      {s.name.charAt(0)}
                    </div>
                    <div>
                      <div className="text-xs font-bold text-slate-50 truncate max-w-[140px]">{s.name}</div>
                      <div className="text-[10px] text-slate-400 flex items-center gap-1">
                        <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 inline-block" />
                        <span>In Stock</span>
                      </div>
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-xs font-bold text-emerald-700 font-mono">₦{s.customerPrice.toLocaleString('en-NG')}</div>
                    <div className="text-[9px] text-slate-500">per OTP</div>
                  </div>
                </button>
              );
            })
          )}
        </div>
      </Step>

      {/* Step 3: buy */}
      <Step n={3} title="Get your number" state={selectedService && selectedCountry && !countryOpen && !serviceOpen ? 'open' : 'wait'}>
        {selectedService && selectedCountry && (
          <div className="mb-3 space-y-2">
            <div className="text-xs font-bold text-slate-300">Choose a number pool</div>
            {loadingPools ? (
              <div className="text-xs text-slate-500 flex items-center gap-2 py-3"><RefreshCw className="w-4 h-4 animate-spin text-emerald-700" /><span>Loading pools...</span></div>
            ) : pools.length === 0 ? (
              <div className="text-xs text-slate-500 py-3">No pools available right now. Try another country or service.</div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {pools.map((p, i) => {
                  const on = selectedPool?.poolCost === p.poolCost;
                  return (
                    <button key={p.poolCost} onClick={() => setSelectedPool(p)}
                      className={`flex items-center justify-between p-3 rounded-xl text-left border transition-all ${on ? 'bg-slate-900 border-emerald-500 shadow-md shadow-emerald-500/10' : 'bg-slate-900/40 hover:bg-slate-900/80 border-slate-800/80'}`}>
                      <div>
                        <div className="text-xs font-bold text-slate-50">Pool {i + 1}{i === 0 ? ' · Cheapest' : ''}</div>
                        <div className="text-[10px] text-slate-400 flex items-center gap-1"><span className="w-1.5 h-1.5 rounded-full bg-emerald-400 inline-block" /><span>{p.count.toLocaleString()} in stock</span></div>
                      </div>
                      <div className="text-sm font-bold text-emerald-700 font-mono">₦{p.customerPrice.toLocaleString('en-NG')}</div>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
        {selectedService && selectedCountry && (
          <div className="p-4 sm:p-5 rounded-2xl bg-gradient-to-r from-slate-900 to-slate-950 border border-slate-800/90 flex flex-col sm:flex-row items-center justify-between gap-4">
            <div className="space-y-1 text-center sm:text-left">
              <div className="text-xs text-slate-400 flex items-center justify-center sm:justify-start gap-2">
                <span className="text-xl">
                  {selectedCountry.flag && selectedCountry.flag !== '🌐' ? selectedCountry.flag : resolveCountryFlag(selectedCountry.name, selectedCountry.code)}
                </span>
                <span className="font-semibold text-slate-50">{selectedCountry.name}</span>
                <span>•</span>
                <span className="text-emerald-700 font-semibold">{selectedService.name}</span>
              </div>
              <div className="flex items-baseline justify-center sm:justify-start gap-2">
                <span className="text-xs text-slate-400">Total Price:</span>
                <span className="text-2xl font-extrabold text-slate-50 font-mono">₦{buyPrice.toLocaleString('en-NG')}</span>
                <span className="text-[10px] text-emerald-700 font-medium">(20-min window · auto refund if no code)</span>
              </div>
            </div>

            <div className="flex items-center gap-3 w-full sm:w-auto">
              {user && walletBalance + myPerks().maxOff < buyPrice ? (
                <button
                  onClick={onOpenFundWallet}
                  className="w-full sm:w-auto px-5 py-3 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-50 font-bold text-xs transition-all shadow-lg shadow-amber-500/20"
                >
                  + Fund Wallet to Purchase
                </button>
              ) : (
                <button
                  id="confirm-buy-number-btn"
                  onClick={handleBuyNumber}
                  disabled={purchasing || !selectedPool}
                  className="w-full sm:w-auto px-6 py-3 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white font-extrabold text-xs transition-all shadow-lg shadow-emerald-500/20 disabled:opacity-50 flex items-center justify-center gap-2"
                >
                  {purchasing ? (
                    <>
                      <RefreshCw className="w-4 h-4 animate-spin text-slate-50" />
                      <span>Getting your number...</span>
                    </>
                  ) : (
                    <>
                      <span>Get Instant Number</span>
                      <ArrowRight className="w-4 h-4 text-slate-50" />
                    </>
                  )}
                </button>
              )}
            </div>
          </div>
        )}
      </Step>
    </div>
  );
};
