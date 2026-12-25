import React from 'react';
import { LayoutGrid, ChevronRight } from 'lucide-react';
import { Page, PageHeader, WalletChip, EmptyState } from './ui/PageKit';
import { Link } from '../router';
import { useMoreItems } from '../moreServices';

/** Every extra service in one place. A service appears here only when the admin has switched it on. */
export const ServicesHub: React.FC<{ walletBalance: number; onOpenFundWallet: () => void }> = ({ walletBalance, onOpenFundWallet }) => {
  const { items: shown, ready } = useMoreItems(true);
  return (
    <Page narrow>
      <PageHeader icon={LayoutGrid} title="More services" subtitle="Everything else you can buy with your wallet." actions={<WalletChip balance={walletBalance} onClick={onOpenFundWallet} />} />
      {!ready ? <div className="skeleton h-40 rounded-2xl" /> : shown.length === 0 ? <EmptyState icon={LayoutGrid} title="Nothing here yet" text="New services will show up here as they are switched on." /> : (
        <div className="space-y-2.5">
          {shown.map(i => (
            <Link key={i.to} to={i.to} className="flex items-center gap-4 p-4 rounded-2xl bg-slate-900 border border-slate-800 hover:border-emerald-500/40 transition-colors">
              <span className="w-12 h-12 rounded-2xl bg-emerald-500/12 ring-1 ring-emerald-500/25 flex items-center justify-center shrink-0"><i.icon className="w-6 h-6 text-emerald-700" /></span>
              <span className="min-w-0 flex-1"><span className="block text-sm font-extrabold text-slate-50">{i.title}</span><span className="block text-xs text-slate-400">{i.text}</span></span>
              <ChevronRight className="w-5 h-5 text-slate-500 shrink-0" />
            </Link>
          ))}
        </div>
      )}
    </Page>
  );
};
