import React, { useEffect, useState } from 'react';
import { KeyRound, History, ShoppingBag, Copy, Check, Loader2, Package } from 'lucide-react';
import { Page, PageHeader, WalletChip, EmptyState, Tabs } from './ui/PageKit';
import { api } from '../api/client';
import { confirmDialog } from './ui/Dialogs';

type PackageItem = { id: string; name: string; totalCredits: number; usageLimit: number; creditsPerUsage: number; sellingPrice: number; description: string; availableStock: number };
type Purchase = { id: string; productName: string; totalCredits: number; usageLimit: number; creditsPerUsage: number; activationCode: string; amountPaid: number; transactionReference: string; deliveryStatus: string; createdAt: number };
interface Props { walletBalance: number; onOpenFundWallet: () => void; onBalanceUpdated: (n: number) => void }
const money = (n: number) => `₦${Number(n).toLocaleString('en-NG')}`;
export const ActivationCodeView: React.FC<Props> = ({ walletBalance, onOpenFundWallet, onBalanceUpdated }) => {
  const [tab, setTab] = useState<'shop'|'history'>('shop');
  const [packages, setPackages] = useState<PackageItem[]|null>(null);
  const [purchases, setPurchases] = useState<Purchase[]>([]);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState('');
  const [success, setSuccess] = useState<Purchase|null>(null);
  const [copied, setCopied] = useState('');
  const load = async () => {
    try { const r = await api.raw<{packages:PackageItem[]}>('/activation-codes/packages'); setPackages(r.packages); }
    catch(e:any) { setError(e.message || 'Could not load activation code packages.'); setPackages([]); }
  };
  const loadHistory = async () => { try { const r = await api.raw<{purchases:Purchase[]}>('/activation-codes/mine'); setPurchases(r.purchases); } catch(e:any) { setError(e.message); } };
  useEffect(() => { void load(); void loadHistory(); }, []);
  const buy = async (pkg: PackageItem) => {
    if (busy) return;
    if (!(await confirmDialog({ title: 'Confirm purchase', message: `${pkg.name}\nYou will pay ${money(pkg.sellingPrice)} from your wallet.`, confirmText: `Pay ${money(pkg.sellingPrice)}` }))) return;
    setBusy(pkg.id); setError('');
    try {
      const requestId = `ac_${Date.now()}_${Math.random().toString(36).slice(2,12)}`;
      const r = await api.raw<{purchase:Purchase;newBalance:number}>(`/activation-codes/${pkg.id}/purchase`, 'POST', { requestId });
      onBalanceUpdated(r.newBalance); setSuccess(r.purchase); await load(); await loadHistory();
    } catch(e:any) { setError(e.message || 'Purchase failed.'); }
    finally { setBusy(''); }
  };
  const copy = async (code:string) => { try { await navigator.clipboard.writeText(code); setCopied(code); setTimeout(()=>setCopied(''),1800); } catch { setError('Could not copy automatically. Please select and copy the code.'); } };
  return <Page>
    <PageHeader icon={KeyRound} title="Activation Code" subtitle="Purchase activation credits and receive your code instantly." actions={<WalletChip balance={walletBalance} onClick={onOpenFundWallet} />} />
    <Tabs value={tab} onChange={setTab} items={[{id:'shop',label:'Packages',icon:ShoppingBag},{id:'history',label:'My purchases',icon:History}]} />
    {error && <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 text-rose-300 text-sm p-3">{error}<button className="float-right" onClick={()=>setError('')}>×</button></div>}
    {success && <div className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-4 space-y-3">
      <div className="font-extrabold text-emerald-700">Activation code delivered successfully!</div>
      <div className="text-sm text-slate-300">{success.productName} · {success.totalCredits} credits · {success.usageLimit} uses</div>
      <div className="flex items-center gap-2 bg-slate-950 rounded-xl p-3"><code className="flex-1 break-all text-emerald-700">{success.activationCode}</code><button onClick={()=>copy(success.activationCode)} className="p-2 rounded-lg bg-slate-800">{copied===success.activationCode?<Check size={16}/>:<Copy size={16}/>}</button></div>
      <button onClick={()=>setSuccess(null)} className="text-xs text-slate-400 underline">Close receipt</button>
    </div>}
    {tab==='shop' ? packages===null ? <div className="skeleton h-40 rounded-2xl"/> : packages.length===0 ? <EmptyState icon={Package} title="No packages available" text="Activation code packages will appear here when they are in stock."/> :
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">{packages.map(pkg=><article key={pkg.id} className="rounded-2xl border border-slate-800 bg-slate-900 p-4 flex flex-col gap-3">
        <div className="flex items-start justify-between gap-2"><div><h3 className="font-extrabold text-slate-50">{pkg.name}</h3><p className="text-xs text-slate-400 mt-1">{pkg.description}</p></div><span className="rounded-lg bg-emerald-500/10 text-emerald-700 text-xs px-2 py-1">{pkg.availableStock} available</span></div>
        <div className="grid grid-cols-2 gap-2 text-xs"><div className="rounded-xl bg-slate-950 p-3"><span className="text-slate-500 block">Total credits</span><b className="text-slate-100 text-base">{pkg.totalCredits}</b></div><div className="rounded-xl bg-slate-950 p-3"><span className="text-slate-500 block">Usage limit</span><b className="text-slate-100 text-base">{pkg.usageLimit} times</b></div><div className="rounded-xl bg-slate-950 p-3"><span className="text-slate-500 block">Credits per use</span><b className="text-slate-100 text-base">{pkg.creditsPerUsage}</b></div><div className="rounded-xl bg-slate-950 p-3"><span className="text-slate-500 block">Price</span><b className="text-emerald-700 text-base">{money(pkg.sellingPrice)}</b></div></div>
        <button disabled={!!busy || pkg.availableStock<1} onClick={()=>buy(pkg)} className="w-full rounded-xl bg-emerald-500 hover:bg-emerald-600 disabled:opacity-50 text-white py-3 text-sm font-bold flex justify-center items-center gap-2">{busy===pkg.id?<Loader2 className="animate-spin" size={16}/>:null}{pkg.availableStock<1?'Out of stock':'Purchase'}</button>
      </article>)}</div>
      : purchases.length===0 ? <EmptyState icon={History} title="No activation code purchases" text="Your delivered codes will be saved here."/> :
      <div className="space-y-3">{purchases.map(p=><article key={p.id} className="rounded-2xl border border-slate-800 bg-slate-900 p-4 space-y-3">
        <div className="flex justify-between gap-2"><div><h3 className="font-bold text-slate-100">{p.productName}</h3><p className="text-xs text-slate-400">{new Date(p.createdAt).toLocaleString()}</p></div><span className="text-xs text-emerald-700">{p.deliveryStatus}</span></div>
        <div className="text-xs text-slate-400">{p.totalCredits} credits · {p.usageLimit} uses · {p.creditsPerUsage} credits/use · {money(p.amountPaid)}</div>
        <div className="flex items-center gap-2 rounded-xl bg-slate-950 p-3"><code className="flex-1 break-all text-emerald-700 text-sm">{p.activationCode}</code><button onClick={()=>copy(p.activationCode)} className="p-2 rounded-lg bg-slate-800 text-slate-200">{copied===p.activationCode?<Check size={16}/>:<Copy size={16}/>}</button></div>
        <div className="text-[10px] text-slate-500">Reference: {p.transactionReference}</div>
      </article>)}</div>}
  </Page>;
};
