import React, { useEffect, useState } from 'react';
import { Globe, ExternalLink, MessageCircle } from 'lucide-react';
import { Page, PageHeader, WalletChip, EmptyState } from './ui/PageKit';
import { api } from '../api/client';
import { money } from './smsShared';
import { supportUrl } from '../support';

interface Site { id: string; title: string; description: string; price: number; customerPanelUrl: string; adminPanelUrl: string; demoNote: string; imageUrl: string; sold: boolean }

/** Websites for sale: look at the demos, then contact us on Telegram to buy. */
export const WebsitesView: React.FC<{ walletBalance: number; onOpenFundWallet: () => void }> = ({ walletBalance, onOpenFundWallet }) => {
  const [sites, setSites] = useState<Site[] | null>(null);
  const [broken, setBroken] = useState<Record<string, boolean>>({});
  useEffect(() => { api.raw<Site[]>('/websites').then(setSites).catch(() => setSites([])); }, []);

  const contact = async (s: Site) => {
    try {
      const sup = await api.getSupportSettings();
      const url = supportUrl(sup, 'website', `Hello, I am interested in the website "${s.title}" (${money(s.price)}).`);
      if (url) window.open(url, '_blank', 'noopener');
    } catch { /* support number not set */ }
  };

  return (
    <Page narrow>
      <PageHeader icon={Globe} title="Websites for sale" subtitle="Ready-made websites. Open the demos, then contact us to buy." actions={<WalletChip balance={walletBalance} onClick={onOpenFundWallet} />} />
      {sites === null ? <div className="skeleton h-48 rounded-2xl" /> : sites.length === 0 ? <EmptyState icon={Globe} title="No websites yet" text="Websites for sale will appear here." /> : (
        <div className="space-y-4">{sites.map(s => (
          <div key={s.id} className={`rounded-2xl bg-slate-900 border border-slate-800 overflow-hidden ${s.sold ? 'opacity-70' : ''}`}>
            {s.imageUrl && !broken[s.id] && <img src={s.imageUrl} alt="" loading="lazy" onError={() => setBroken(b => ({ ...b, [s.id]: true }))} className="w-full h-44 object-cover bg-slate-950" />}
            <div className="p-4 space-y-3">
              <div className="flex items-start justify-between gap-3"><h3 className="text-base font-extrabold text-slate-50 leading-snug">{s.title}</h3>
                {s.sold ? <span className="text-[11px] font-bold px-2.5 py-1 rounded-full bg-slate-800 text-slate-400 shrink-0">Sold</span> : <span className="text-lg font-black font-mono text-emerald-700 shrink-0">{money(s.price)}</span>}</div>
              {s.description && <p className="text-sm text-slate-400 whitespace-pre-wrap">{s.description}</p>}
              {s.demoNote && <div className="text-xs text-amber-700 bg-amber-500/10 border border-amber-500/20 rounded-xl p-3 whitespace-pre-wrap">{s.demoNote}</div>}
              <div className="flex flex-wrap gap-2">
                <a href={s.customerPanelUrl} target="_blank" rel="noopener noreferrer" className="px-3.5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-bold text-slate-100 inline-flex items-center gap-1.5"><ExternalLink className="w-3.5 h-3.5" />Customer demo</a>
                {s.adminPanelUrl && <a href={s.adminPanelUrl} target="_blank" rel="noopener noreferrer" className="px-3.5 py-2.5 rounded-xl bg-slate-800 hover:bg-slate-700 text-xs font-bold text-slate-100 inline-flex items-center gap-1.5"><ExternalLink className="w-3.5 h-3.5" />Admin demo</a>}
                {!s.sold && <button onClick={() => contact(s)} className="px-3.5 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-xs font-bold text-white inline-flex items-center gap-1.5 ml-auto"><MessageCircle className="w-3.5 h-3.5" />Contact to buy</button>}
              </div>
            </div>
          </div>))}</div>
      )}
    </Page>
  );
};
