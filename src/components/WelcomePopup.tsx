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

/** The newest 3 announcements, one at a time, fading to the next every 6 seconds. */
export const AnnouncementsStrip: React.FC = () => {
  const [list, setList] = useState<{ id: string; title: string; message: string; images?: string[]; source?: string }[]>([]);
  const [hidden, setHidden] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem('ann-hidden') || '[]'); } catch { return []; } });
  const [at, setAt] = useState(0);
  useEffect(() => { x.get<{ announcements: any[] }>('/api/announcements').then(r => setList(r.announcements)).catch(() => {}); }, []);
  // Only your newest post shows (older ones no longer mix in). Each of its pictures is one slide.
  const open = list.filter(a => !hidden.includes(a.id));
  const post = list.find(a => a.source === 'admin') || open[0];
  const shown = !post || hidden.includes(post.id) ? [] : (post.images?.length ? post.images : ['']).map(image => ({ ...post, image }));
  const now = shown.length ? at % shown.length : 0;
  useEffect(() => {
    if (shown.length < 2) return;
    const t = setTimeout(() => setAt(now + 1), 6000);
    return () => clearTimeout(t);
  }, [now, shown.length]);
  if (!shown.length) return null;
  const hide = (id: string) => { const n = [...hidden, id].slice(-50); setHidden(n); try { localStorage.setItem('ann-hidden', JSON.stringify(n)); } catch { /* ignore */ } };
  return (
    <div>
      {/* Same grid cell for all, so the page does not jump when the slide changes */}
      <div className="grid overflow-hidden rounded-2xl bg-emerald-500/10 border border-emerald-500/30">
        {shown.map((a, i) => (
          <div key={i} aria-hidden={i !== now} className={`relative col-start-1 row-start-1 min-w-0 transition-all duration-1000 ease-out ${i === now ? 'opacity-100 scale-100' : 'opacity-0 scale-105 invisible'}`}>
            {a.image && <img src={a.image} alt={a.title} className="w-full" />}
            <div className="p-3.5 pr-10">
              <div className="text-sm font-bold text-slate-50">{a.title}</div>
              {a.message && <p className="text-xs text-slate-300 mt-0.5 whitespace-pre-wrap break-words">{a.message}</p>}
            </div>
            <button onClick={() => hide(a.id)} aria-label="Dismiss" className="absolute top-2 right-2 p-1 rounded-lg bg-slate-900 text-slate-400"><X className="w-4 h-4" /></button>
          </div>
        ))}
      </div>
      {shown.length > 1 && <div className="flex justify-center gap-2 pt-2">{shown.map((_, i) => <button key={i} aria-label={`Show picture ${i + 1}`} onClick={() => setAt(i)} className={`h-2 rounded-full transition-all ${i === now ? 'w-6 bg-emerald-500' : 'w-2 bg-slate-700'}`} />)}</div>}
    </div>
  );
};
