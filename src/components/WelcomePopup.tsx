import React, { useEffect, useState } from 'react';
import { X, MessageCircle } from 'lucide-react';
import { useModalBehavior } from './ui/PageKit';
import { x } from '../api/addons';

interface Cfg { enabled: boolean; channelUrl: string; heading: string; subtitle: string; description: string; additionalMessage: string; whatsappButtonText: string; dismissButtonText: string; displayFrequency: 'first' | '7d' | '15d' | '30d' | 'every'; displayDelay: number; eligiblePages: string[] }
const KEY = 'welcome-popup-seen';
const DAYS: Record<string, number> = { '7d': 7, '15d': 15, '30d': 30 };
const read = () => { try { return Number(localStorage.getItem(KEY)) || 0; } catch { return 0; } };
const mark = () => { try { localStorage.setItem(KEY, String(Date.now())); } catch { /* storage blocked */ } };
const SS = 'welcome-popup-session';
const sessionSeen = () => { try { return sessionStorage.getItem(SS) === '1'; } catch { return false; } };

const Card: React.FC<{ c: Cfg; onClose: () => void }> = ({ c, onClose }) => {
  useModalBehavior(onClose);
  return (
    <div className="fixed inset-0 z-[90] flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm" onClick={onClose}>
      <div className="relative w-full max-w-sm rounded-3xl bg-slate-900 border border-slate-800 p-6 text-center space-y-3" onClick={e => e.stopPropagation()}>
        <button onClick={onClose} aria-label="Close" className="absolute top-3 right-3 p-2 rounded-lg hover:bg-slate-800 text-slate-400"><X className="w-4 h-4" /></button>
        <div className="w-12 h-12 mx-auto rounded-2xl bg-emerald-500/15 flex items-center justify-center"><MessageCircle className="w-6 h-6 text-emerald-700" /></div>
        <h2 className="text-lg font-extrabold text-slate-50">{c.heading}</h2>
        {c.subtitle && <p className="text-sm font-bold text-emerald-700">{c.subtitle}</p>}
        {c.description && <p className="text-sm text-slate-300">{c.description}</p>}
        {c.additionalMessage && <p className="text-xs text-slate-400">{c.additionalMessage}</p>}
        <a href={c.channelUrl} target="_blank" rel="noopener noreferrer" onClick={onClose} className="block w-full px-4 py-3 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-sm font-bold">{c.whatsappButtonText}</a>
        <button onClick={onClose} className="text-xs font-bold text-slate-500 hover:text-slate-300">{c.dismissButtonText}</button>
      </div>
    </div>
  );
};

/** Shows the welcome pop-up once per the admin's chosen frequency. `page` is the current route name. */
export const WelcomePopup: React.FC<{ page: string }> = ({ page }) => {
  const [cfg, setCfg] = useState<Cfg | null>(null);
  const [show, setShow] = useState(false);
  useEffect(() => { x.get<Cfg>('/api/welcome-popup').then(c => { if (c.enabled && c.channelUrl) setCfg(c); }).catch(() => {}); }, []);
  useEffect(() => {
    if (!cfg || show) return;
    const pages = cfg.eligiblePages || ['all'];
    if (!pages.includes('all') && !pages.includes(page)) return;
    const seen = read();
    if (cfg.displayFrequency === 'first' ? seen > 0 : cfg.displayFrequency === 'every' ? sessionSeen() : seen > 0 && Date.now() - seen < (DAYS[cfg.displayFrequency] || 7) * 86400000) return;
    const t = setTimeout(() => { setShow(true); mark(); try { sessionStorage.setItem(SS, '1'); } catch { /* ignore */ } }, cfg.displayDelay || 0);
    return () => clearTimeout(t);
  }, [cfg, page, show]);
  return show && cfg ? <Card c={cfg} onClose={() => setShow(false)} /> : null;
};

export const AnnouncementsStrip: React.FC = () => {
  const [list, setList] = useState<{ id: string; title: string; message: string }[]>([]);
  const [hidden, setHidden] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem('ann-hidden') || '[]'); } catch { return []; } });
  useEffect(() => { x.get<{ announcements: any[] }>('/api/announcements').then(r => setList(r.announcements)).catch(() => {}); }, []);
  const shown = list.filter(a => !hidden.includes(a.id)).slice(0, 2);
  if (!shown.length) return null;
  const hide = (id: string) => { const n = [...hidden, id].slice(-50); setHidden(n); try { localStorage.setItem('ann-hidden', JSON.stringify(n)); } catch { /* ignore */ } };
  return <div className="space-y-2">{shown.map(a => (
    <div key={a.id} className="flex items-start gap-3 p-3.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/30"><div className="flex-1 min-w-0"><div className="text-sm font-bold text-slate-50">{a.title}</div>{a.message && <p className="text-xs text-slate-300 mt-0.5">{a.message}</p>}</div><button onClick={() => hide(a.id)} aria-label="Dismiss" className="p-1 rounded-lg hover:bg-slate-800 text-slate-400"><X className="w-4 h-4" /></button></div>))}</div>;
};
