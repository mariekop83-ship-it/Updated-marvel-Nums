import React, { useState, useEffect } from 'react';
import {
  X,
  Wallet,
  Building2,
  Copy,
  Check,
  Upload,
  AlertCircle,
  CheckCircle2,
  Sparkles,
  ArrowRight,
  RefreshCw,
  FileText,
  CreditCard,
  Zap
} from 'lucide-react';
import { PaymentMethod } from '../types';
import { useModalBehavior } from './ui/PageKit';
import { api } from '../api/client';

interface FundWalletModalProps {
  isOpen: boolean;
  onClose: () => void;
  onFundingSubmitted: () => void;
}

export const FundWalletModal: React.FC<FundWalletModalProps> = ({
  isOpen,
  onClose,
  onFundingSubmitted
}) => {
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [amount, setAmount] = useState<string>('1000');
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethod[]>([]);
  const [selectedMethod, setSelectedMethod] = useState<PaymentMethod | null>(null);
  const [receiptImage, setReceiptImage] = useState<string>('');
  const [receiptFileName, setReceiptFileName] = useState<string>('');
  const [referenceNote, setReferenceNote] = useState<string>('');
  
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [loadingMethods, setLoadingMethods] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successFundId, setSuccessFundId] = useState<string | null>(null);

  const presets = [500, 1000, 2500, 5000, 10000];

  // Instant online payment (Paystack, Flutterwave, Kora, Monnify): only shown for gateways the admin switched on
  const [gateways, setGateways] = useState<{ id: string; label: string; minAmount: number }[]>([]);
  const [payingId, setPayingId] = useState<string | null>(null);
  // The payment option the customer tapped: a gateway id, or 'bank' for manual transfer. Nothing happens until Continue.
  const [choice, setChoice] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      loadPaymentMethods();
      setChoice(null);
      api.getPaymentGateways().then(r => setGateways(r.gateways)).catch(() => setGateways([]));
    }
  }, [isOpen]);

  const payOnline = async (g: { id: string; label: string; minAmount: number }) => {
    const num = Number(amount);
    if (!num || num < g.minAmount) {
      setErrorMsg(`Minimum online deposit is ₦${g.minAmount.toLocaleString()}.`);
      return;
    }
    try {
      setPayingId(g.id);
      setErrorMsg(null);
      const res = await api.initPayment(g.id, num);
      // Hand over to the provider's secure checkout page. They send the customer back to the wallet when done.
      window.location.href = res.checkoutUrl;
    } catch (err: any) {
      setErrorMsg(err.message || 'Could not start the payment. Please try again.');
      setPayingId(null);
    }
  };

  const loadPaymentMethods = async () => {
    try {
      setLoadingMethods(true);
      const res = await api.getPaymentMethods();
      setPaymentMethods(res.paymentMethods);
      if (res.paymentMethods.length > 0) {
        setSelectedMethod(res.paymentMethods[0]);
      }
    } catch (err) {
      console.error('Failed to load payment methods:', err);
    } finally {
      setLoadingMethods(false);
    }
  };

  const copyText = (text: string, key: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 2000);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (file.size > 5 * 1024 * 1024) {
      setErrorMsg('Image must be less than 5MB.');
      return;
    }

    setReceiptFileName(file.name);
    const reader = new FileReader();
    reader.onload = () => {
      setReceiptImage(reader.result as string);
      setErrorMsg(null);
    };
    reader.readAsDataURL(file);
  };

  const handleSubmit = async () => {
    const num = Number(amount);
    if (!num || num < 100) {
      setErrorMsg('Minimum deposit amount is ₦100.');
      return;
    }

    if (!selectedMethod) {
      setErrorMsg('Please choose a payment method.');
      return;
    }

    if (!receiptImage) {
      setErrorMsg('Please upload a screenshot or image of your payment transfer receipt.');
      return;
    }

    try {
      setSubmitting(true);
      setErrorMsg(null);

      const res = await api.submitFundRequest({
        amount: num,
        paymentMethodId: selectedMethod.id,
        receiptUrl: receiptImage,
        referenceNote
      });

      if (res.success && res.request) {
        setSuccessFundId(res.request.id);
        setStep(3);
        onFundingSubmitted();
      }
    } catch (err: any) {
      setErrorMsg(err.message || 'Failed to submit funding request. Please check your connection.');
    } finally {
      setSubmitting(false);
    }
  };

  useModalBehavior(onClose, isOpen);
  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm animate-in fade-in">
      <div className="relative w-full max-w-lg rounded-3xl bg-slate-900 border border-slate-800 shadow-2xl p-6 sm:p-7 space-y-5">
        
        {/* Header */}
        <div className="flex items-center justify-between pb-3 border-b border-slate-800">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-xl bg-emerald-500/20 text-emerald-700 border border-emerald-500/30 flex items-center justify-center">
              <Wallet className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-base font-bold text-slate-50">Deposit / Fund Wallet</h2>
              <p className="text-[11px] text-slate-400">Step {step} of 3 • Automated Verification Desk</p>
            </div>
          </div>

          <button
            onClick={onClose}
            aria-label="Close"
            className="p-2 rounded-xl text-slate-400 hover:text-slate-50 hover:bg-slate-800 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {errorMsg && (
          <div className="p-3.5 rounded-2xl bg-rose-50/40 border border-rose-500/30 text-rose-700 text-xs flex items-center gap-2.5">
            <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* STEP 1: AMOUNT & PAYMENT METHOD */}
        {step === 1 && (
          <div className="space-y-4">
            <div className="space-y-2">
              <label className="text-xs font-bold text-slate-300 uppercase tracking-wider">
                Deposit Amount (₦ NGN)
              </label>
              <div className="relative">
                <span className="absolute left-3.5 top-3 text-slate-400 font-mono font-bold text-base">₦</span>
                <input
                  type="number"
                  min="100"
                  value={amount}
                  onChange={e => setAmount(e.target.value)}
                  placeholder="1000"
                  className="w-full bg-slate-950 border border-slate-800 rounded-xl pl-8 pr-4 py-2.5 text-base font-mono font-bold text-slate-50 focus:outline-none focus:border-emerald-500"
                />
              </div>

              {/* Quick Presets */}
              <div className="flex flex-wrap gap-2 pt-1">
                {presets.map(p => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => setAmount(String(p))}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold font-mono transition-all ${
                      Number(amount) === p
                        ? 'bg-emerald-500 text-white font-bold'
                        : 'bg-slate-800/80 text-slate-300 hover:bg-slate-800'
                    }`}
                  >
                    +₦{p.toLocaleString()}
                  </button>
                ))}
              </div>
            </div>

            {/* PAYMENT METHOD: tap one, then Continue */}
            {(() => {
              const options: { id: string; label: string; sub: string; bank?: boolean }[] = [
                ...gateways.map(g => ({ id: g.id, label: g.label, sub: 'Instant' })),
                ...(paymentMethods.length > 0 ? [{ id: 'bank', label: 'Bank transfer', sub: 'Upload receipt', bank: true }] : [])
              ];
              const n = options.length;
              // Layout adapts to how many options exist: 1 = full width, 2 = two columns, 3 = three columns, 4+ = two columns (a lone last one spans the row).
              const cols = n === 1 ? 'grid-cols-1' : n === 2 ? 'grid-cols-2' : n === 3 ? 'grid-cols-3' : 'grid-cols-2';
              const stacked = n === 3;
              const active = choice && options.some(o => o.id === choice) ? choice : null;

              const onContinue = () => {
                const num = Number(amount);
                if (!num || num < 100) { setErrorMsg('Minimum deposit is ₦100.'); return; }
                if (!active) { setErrorMsg('Please choose a payment method.'); return; }
                setErrorMsg(null);
                if (active === 'bank') {
                  if (!selectedMethod) { setErrorMsg('Please select a destination account.'); return; }
                  setStep(2);
                } else {
                  const g = gateways.find(x => x.id === active);
                  if (g) payOnline(g);
                }
              };

              return (
                <>
                  <div className="space-y-2 pt-2">
                    <label className="text-xs font-bold text-slate-300 uppercase tracking-wider flex items-center gap-1.5">
                      <Zap className="w-3.5 h-3.5 text-emerald-600" /> Choose payment method
                    </label>

                    {loadingMethods && n === 0 ? (
                      <div className="py-6 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
                        <RefreshCw className="w-4 h-4 animate-spin text-emerald-700" />
                        <span>Loading payment methods...</span>
                      </div>
                    ) : n === 0 ? (
                      <div className="p-4 rounded-xl bg-slate-950 border border-slate-800 text-xs text-slate-400 text-center">
                        No payment methods are available right now. Please contact support.
                      </div>
                    ) : (
                      <div className={`grid ${cols} gap-2`}>
                        {options.map((o, i) => {
                          const on = active === o.id;
                          const spanLast = n >= 4 && n % 2 === 1 && i === n - 1;
                          return (
                            <button
                              key={o.id}
                              type="button"
                              disabled={!!payingId}
                              onClick={() => { setChoice(o.id); setErrorMsg(null); }}
                              aria-pressed={on}
                              className={`relative p-3 rounded-2xl border text-left transition-all disabled:opacity-60 ${spanLast ? 'col-span-2' : ''} ${
                                on ? 'border-emerald-500 bg-emerald-500/15 shadow-md shadow-emerald-500/10' : 'border-slate-800 bg-slate-950/60 hover:bg-slate-950'
                              } ${stacked ? 'flex flex-col items-center text-center gap-1.5' : n === 1 ? 'flex items-center gap-3' : ''}`}
                            >
                              <div className={`flex items-center gap-2 ${stacked ? 'flex-col gap-1' : ''}`}>
                                {payingId === o.id
                                  ? <RefreshCw className="w-4 h-4 animate-spin text-emerald-700" />
                                  : o.bank ? <Building2 className="w-4 h-4 text-emerald-700" /> : <CreditCard className="w-4 h-4 text-emerald-700" />}
                                <span className="text-sm font-bold text-slate-50 break-words">{o.label}</span>
                              </div>
                              <div className={`text-[11px] text-slate-400 ${stacked || n === 1 ? '' : 'mt-1'}`}>{o.sub}</div>
                              {on && (
                                <span className="absolute top-2 right-2 w-4 h-4 rounded-full bg-emerald-500 flex items-center justify-center">
                                  <Check className="w-3 h-3 text-white stroke-[3]" />
                                </span>
                              )}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Destination account list only appears once Bank transfer is chosen */}
                  {active === 'bank' && (
                    <div className="space-y-2">
                      <label className="text-xs font-bold text-slate-300 uppercase tracking-wider">Select Destination Account</label>
                      <div className="space-y-2">
                        {paymentMethods.map(pm => {
                          const isSelected = selectedMethod?.id === pm.id;
                          return (
                            <button
                              key={pm.id}
                              type="button"
                              onClick={() => setSelectedMethod(pm)}
                              className={`w-full p-3.5 rounded-2xl text-left transition-all border flex items-center justify-between ${
                                isSelected ? 'bg-slate-950 border-emerald-500 shadow-md shadow-emerald-500/10' : 'bg-slate-950/60 hover:bg-slate-950 border-slate-800'
                              }`}
                            >
                              <div className="flex items-center gap-3">
                                <div className={`w-8 h-8 rounded-lg flex items-center justify-center ${isSelected ? 'bg-emerald-500 text-white' : 'bg-slate-800 text-slate-300'}`}>
                                  <Building2 className="w-4 h-4" />
                                </div>
                                <div>
                                  <div className="text-xs font-bold text-slate-50">{pm.title}</div>
                                  <div className="text-[11px] text-slate-400 font-mono">{pm.bankName} • {pm.accountNumber}</div>
                                </div>
                              </div>
                              <span className={`w-4 h-4 rounded-full border flex items-center justify-center ${isSelected ? 'border-emerald-500 bg-emerald-500' : 'border-slate-700'}`}>
                                {isSelected && <Check className="w-3 h-3 text-slate-50 stroke-[3]" />}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <button
                    id="fund-wallet-continue-btn"
                    type="button"
                    onClick={onContinue}
                    disabled={!!payingId || n === 0}
                    className="w-full py-3 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white font-bold text-sm flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/20 disabled:opacity-50 transition-all hover:scale-[1.01]"
                  >
                    {payingId ? (
                      <>
                        <RefreshCw className="w-4 h-4 animate-spin" />
                        <span>Opening secure checkout...</span>
                      </>
                    ) : (
                      <>
                        <span>Continue</span>
                        <ArrowRight className="w-4 h-4" />
                      </>
                    )}
                  </button>
                </>
              );
            })()}
          </div>
        )}

        {/* STEP 2: ACCOUNT DETAILS & RECEIPT UPLOAD */}
        {step === 2 && selectedMethod && (
          <div className="space-y-4">
            <div className="p-4 rounded-2xl bg-slate-950 border border-slate-800 space-y-3">
              <div className="text-xs text-slate-400">
                Transfer exactly <span className="font-bold text-slate-50 font-mono text-sm">₦{Number(amount).toLocaleString()}</span> to:
              </div>

              {/* Bank Name */}
              <div className="flex items-center justify-between p-2.5 rounded-xl bg-slate-900 border border-slate-800/80">
                <div>
                  <div className="text-[10px] text-slate-500 uppercase">Bank / Institution</div>
                  <div className="text-xs font-bold text-slate-50">{selectedMethod.bankName}</div>
                </div>
                <button
                  type="button"
                  onClick={() => copyText(selectedMethod.bankName, 'bank')}
                  className="p-1.5 rounded-lg bg-slate-800 text-slate-300 hover:text-slate-50"
                >
                  {copiedKey === 'bank' ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
                </button>
              </div>

              {/* Account Number */}
              <div className="flex items-center justify-between p-2.5 rounded-xl bg-slate-900 border border-emerald-500/30">
                <div>
                  <div className="text-[10px] text-emerald-700 font-semibold uppercase">Account Number</div>
                  <div className="text-base font-extrabold font-mono text-slate-50 tracking-wider">
                    {selectedMethod.accountNumber}
                  </div>
                </div>
                <button
                  type="button"
                  id="copy-deposit-acc-number"
                  onClick={() => copyText(selectedMethod.accountNumber, 'acc')}
                  className="px-3 py-1.5 rounded-lg bg-emerald-500 text-white font-bold text-xs flex items-center gap-1"
                >
                  {copiedKey === 'acc' ? (
                    <>
                      <Check className="w-3 h-3 text-slate-50" />
                      <span>Copied!</span>
                    </>
                  ) : (
                    <>
                      <Copy className="w-3 h-3 text-slate-50" />
                      <span>Copy</span>
                    </>
                  )}
                </button>
              </div>

              {/* Account Name */}
              <div className="flex items-center justify-between p-2.5 rounded-xl bg-slate-900 border border-slate-800/80">
                <div>
                  <div className="text-[10px] text-slate-500 uppercase">Account Name</div>
                  <div className="text-xs font-bold text-slate-50">{selectedMethod.accountName}</div>
                </div>
                <button
                  type="button"
                  onClick={() => copyText(selectedMethod.accountName, 'name')}
                  className="p-1.5 rounded-lg bg-slate-800 text-slate-300 hover:text-slate-50"
                >
                  {copiedKey === 'name' ? <Check className="w-3.5 h-3.5 text-emerald-700" /> : <Copy className="w-3.5 h-3.5" />}
                </button>
              </div>

              {selectedMethod.instructions && (
                <div className="text-[11px] text-slate-400 bg-slate-900/50 p-2.5 rounded-xl border border-slate-800/50 leading-relaxed">
                  💡 {selectedMethod.instructions}
                </div>
              )}
            </div>

            {/* Upload Receipt */}
            <div className="space-y-2">
              <label className="text-xs font-bold text-slate-300 uppercase tracking-wider flex items-center justify-between">
                <span>Upload Transfer Receipt</span>
                <span className="text-[10px] text-emerald-700 font-normal">Required for instant credit</span>
              </label>

              <label className="flex flex-col items-center justify-center p-4 rounded-2xl bg-slate-950 border-2 border-dashed border-slate-800 hover:border-emerald-500/50 cursor-pointer transition-all">
                <Upload className="w-6 h-6 text-slate-400 mb-1" />
                <span className="text-xs font-semibold text-slate-50">
                  {receiptFileName || 'Click to select screenshot or receipt image'}
                </span>
                <span className="text-[10px] text-slate-500">PNG, JPG up to 8MB</span>
                <input
                  type="file"
                  accept="image/*"
                  onChange={handleFileChange}
                  className="hidden"
                />
              </label>

              {receiptImage && (
                <div className="flex items-center gap-2 p-2 rounded-xl bg-emerald-50/20 border border-emerald-500/20 text-emerald-700 text-xs">
                  <Check className="w-4 h-4" />
                  <span className="truncate">Receipt attached ({receiptFileName})</span>
                </div>
              )}
            </div>

            {/* Optional Note */}
            <div className="space-y-1">
              <label className="text-[11px] font-semibold text-slate-400">
                Depositor Name or Reference (Optional)
              </label>
              <input
                type="text"
                value={referenceNote}
                onChange={e => setReferenceNote(e.target.value)}
                placeholder="e.g. John Doe / First Bank transfer"
                className="w-full bg-slate-950 border border-slate-800 rounded-xl px-3 py-2 text-xs text-slate-50 focus:outline-none focus:border-emerald-500"
              />
            </div>

            {/* Action Buttons */}
            <div className="flex items-center gap-3 pt-2">
              <button
                type="button"
                onClick={() => setStep(1)}
                className="px-4 py-2.5 rounded-xl bg-slate-800 text-slate-300 hover:text-slate-50 text-xs font-bold"
              >
                Back
              </button>
              <button
                id="submit-deposit-receipt-btn"
                type="button"
                onClick={handleSubmit}
                disabled={submitting || !receiptImage}
                className="flex-1 py-3 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white font-bold text-xs flex items-center justify-center gap-2 shadow-lg shadow-emerald-500/20 disabled:opacity-50 transition-all hover:scale-[1.01]"
              >
                {submitting ? (
                  <>
                    <RefreshCw className="w-4 h-4 animate-spin text-slate-50" />
                    <span>Submitting Deposit...</span>
                  </>
                ) : (
                  <>
                    <span>Submit Payment Proof</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>
            </div>
          </div>
        )}

        {/* STEP 3: SUCCESS CONFIRMATION */}
        {step === 3 && (
          <div className="text-center py-4 space-y-4 animate-in zoom-in-95">
            <div className="w-14 h-14 mx-auto rounded-full bg-emerald-500/20 border border-emerald-500/30 flex items-center justify-center text-emerald-700">
              <CheckCircle2 className="w-8 h-8" />
            </div>

            <div className="space-y-1">
              <h3 className="text-lg font-bold text-slate-50">Deposit Proof Submitted!</h3>
              <p className="text-xs text-slate-400 max-w-sm mx-auto leading-relaxed">
                Your deposit request of <strong className="text-slate-50">₦{Number(amount).toLocaleString()}</strong> has been submitted to the verification desk with ID <strong className="text-emerald-700 font-mono">{successFundId}</strong>.
              </p>
            </div>

            <div className="p-3 rounded-2xl bg-slate-950 border border-slate-800 text-xs text-slate-400 max-w-sm mx-auto">
              ⚡ A real-time alert was dispatched to the administration channel. Your wallet balance will update automatically upon confirmation.
            </div>

            <button
              onClick={onClose}
              className="px-6 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white font-bold text-xs shadow-md shadow-emerald-500/20"
            >
              Done & Return to Dashboard
            </button>
          </div>
        )}

      </div>
    </div>
  );
};
