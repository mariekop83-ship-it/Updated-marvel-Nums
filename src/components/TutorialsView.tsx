import React, { useEffect, useMemo, useState } from 'react';
import { GraduationCap, ExternalLink, Search, X } from 'lucide-react';
import { Page, PageHeader, EmptyState, Chips, SearchBox, useModalBehavior } from './ui/PageKit';
import { x } from '../api/addons';
import { card, Skel } from './ui/AddonBits';

interface Tut { id: string; title: string; description: string; category: string; videoUrl: string; imageUrls: string[]; linkUrl: string }

const ytId = (u: string) => { try { const a = new URL(u); if (a.hostname === 'youtu.be') return a.pathname.slice(1, 12); if (/(^|\.)youtube\.com$/.test(a.hostname)) { const v = a.searchParams.get('v'); if (v) return v.slice(0, 11); const m = a.pathname.match(/^\/(embed|shorts)\/([\w-]{11})/); if (m) return m[2]; } } catch { /* not a url */ } return ''; };
const isFile = (u: string) => /\.(mp4|webm|ogg)(\?|$)/i.test(u);

const Viewer: React.FC<{ t: Tut; onClose: () => void }> = ({ t, onClose }) => {
  useModalBehavior(onClose);
  const id = ytId(t.videoUrl);
  return (
    <div className="fixed inset-0 z-[80] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-slate-950/80 backdrop-blur-sm" onClick={onClose}>
      <div className="w-full sm:max-w-2xl max-h-[90vh] overflow-y-auto rounded-t-3xl sm:rounded-3xl bg-slate-900 border border-slate-800 p-5 space-y-4" onClick={e => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-3"><h2 className="text-base font-extrabold text-slate-50">{t.title}</h2><button onClick={onClose} className="p-2 rounded-lg hover:bg-slate-800 text-slate-400"><X className="w-4 h-4" /></button></div>
        {id ? <div className="aspect-video rounded-xl overflow-hidden bg-black"><iframe src={`https://www.youtube-nocookie.com/embed/${id}`} title={t.title} className="w-full h-full" allow="encrypted-media; picture-in-picture; fullscreen" allowFullScreen /></div>
          : isFile(t.videoUrl) ? <video src={t.videoUrl} controls className="w-full rounded-xl bg-black" /> : t.videoUrl ? <a href={t.videoUrl} target="_blank" rel="noopener noreferrer" className="text-sm font-bold text-emerald-700 inline-flex items-center gap-1.5"><ExternalLink className="w-4 h-4" /> Watch the video</a> : null}
        {t.description && <p className="text-sm text-slate-300 whitespace-pre-line">{t.description}</p>}
        {t.imageUrls.map(u => <img key={u} src={u} alt="" loading="lazy" className="w-full rounded-xl border border-slate-800" />)}
        {t.linkUrl && <a href={t.linkUrl} target="_blank" rel="noopener noreferrer" className="text-sm font-bold text-emerald-700 inline-flex items-center gap-1.5"><ExternalLink className="w-4 h-4" /> Open the full guide</a>}
      </div>
    </div>
  );
};

export const TutorialsView: React.FC = () => {
  const [list, setList] = useState<Tut[] | null>(null);
  const [cat, setCat] = useState('all'); const [search, setSearch] = useState(''); const [open, setOpen] = useState<Tut | null>(null);
  useEffect(() => { x.get<{ tutorials: Tut[] }>('/api/tutorials').then(r => setList(r.tutorials)).catch(() => setList([])); }, []);
  const cats = useMemo(() => [...new Set((list || []).map(t => t.category))], [list]);
  const shown = (list || []).filter(t => (cat === 'all' || t.category === cat) && (!search || (t.title + t.description).toLowerCase().includes(search.toLowerCase())));
  return (
    <Page narrow>
      <PageHeader icon={GraduationCap} title="Tutorials" subtitle="Short guides on how to use the site." />
      {list === null ? <Skel h="h-64" /> : list.length === 0 ? <EmptyState icon={GraduationCap} title="No tutorials yet" text="Guides will be added here soon." /> : (
        <div className="space-y-4">
          <SearchBox value={search} onChange={setSearch} placeholder="Search tutorials" icon={Search} />
          {cats.length > 1 && <Chips value={cat} onChange={setCat} items={[{ id: 'all', label: 'All' }, ...cats.map(c => ({ id: c, label: c }))]} />}
          {shown.length === 0 ? <p className="text-center text-xs text-slate-500 py-8">Nothing matches your search.</p> : <div className="space-y-2.5">{shown.map(t => (
            <button key={t.id} onClick={() => setOpen(t)} className={card + ' w-full text-left hover:border-slate-700 transition-colors'}><div className="text-sm font-bold text-slate-50">{t.title}</div>{t.description && <p className="text-xs text-slate-400 mt-1 line-clamp-2">{t.description}</p>}<div className="text-[10px] uppercase tracking-wider font-bold text-slate-500 mt-2">{t.category}</div></button>))}</div>}
        </div>
      )}
      {open && <Viewer t={open} onClose={() => setOpen(null)} />}
    </Page>
  );
};
