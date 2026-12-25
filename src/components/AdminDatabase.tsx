import React, { useCallback, useEffect, useState } from 'react';
import { Database, RefreshCw, Loader2, CheckCircle2, AlertTriangle, CircleDashed, Users, Package } from 'lucide-react';
import { api, type DatabaseStatus, type LegacyCatalogResult } from '../api/client';

type Feedback = (f: { type: 'success' | 'error'; message: string }) => void;
const card = 'p-5 rounded-2xl bg-slate-900 border border-slate-800';

const ago = (t: number | null) => {
  if (!t) return 'not yet';
  const s = Math.max(0, Math.round((Date.now() - t) / 1000));
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} hr ago`;
  return new Date(t).toLocaleString();
};

export const AdminDatabase: React.FC<{ onFeedback: Feedback }> = ({ onFeedback }) => {
  const [st, setSt] = useState<DatabaseStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [legacy, setLegacy] = useState<{ waiting: number; last: { users: number; usersSkipped: number; transactions: number; purchases: number; at: number } | null } | null>(null);
  const [importing, setImporting] = useState(false);
  const [cat, setCat] = useState<{ waiting: number; last: LegacyCatalogResult | null; categories: { name: string; count: number }[] } | null>(null);
  const [picks, setPicks] = useState<string[]>([]);
  const [importingCat, setImportingCat] = useState(false);
  const loadCat = useCallback(() => {
    api.admin.getLegacyCatalogStatus().then(r => {
      setCat({ waiting: r.waiting, last: r.last, categories: r.categories || [] });
      // Pre-tick the saved choice; the first time, tick categories whose name looks like pictures.
      setPicks(r.pictureCategories ?? (r.categories || []).filter(c => /pic|photo|image|screenshot/i.test(c.name)).map(c => c.name));
    }).catch(() => {});
  }, []);
  useEffect(() => { loadCat(); }, [loadCat]);
  const importCatalog = async () => {
    setImportingCat(true);
    try {
      const r = (await api.admin.importLegacyCatalog(picks)).result;
      onFeedback({ type: 'success', message: `Done: ${r.manualProducts} marketplace products, ${r.pictures} pictures, ${r.tools} tools added.${r.skipped?.length ? ' ' + r.skipped.length + ' skipped, see the list below.' : ''}` });
      loadCat();
    } catch (e: any) { onFeedback({ type: 'error', message: e.message || 'Import failed.' }); }
    setImportingCat(false);
  };

  const load = useCallback(async () => {
    try { setSt(await api.admin.getDatabaseStatus()); }
    catch (e: any) { onFeedback({ type: 'error', message: e.message || 'Could not load.' }); }
  }, [onFeedback]);
  useEffect(() => { load(); const t = setInterval(load, 15000); return () => clearInterval(t); }, [load]);

  const loadLegacy = useCallback(() => { api.admin.getLegacyStatus().then(r => setLegacy({ waiting: r.waiting, last: r.last })).catch(() => {}); }, []);
  useEffect(() => { loadLegacy(); }, [loadLegacy]);
  const importOld = async () => {
    setImporting(true);
    try {
      const r = (await api.admin.importLegacy()).result;
      onFeedback({ type: 'success', message: `Done: ${r.users} customers added (${r.usersSkipped} were already here).` });
      loadLegacy(); load();
    } catch (e: any) { onFeedback({ type: 'error', message: e.message || 'Import failed.' }); }
    setImporting(false);
  };

  const sync = async () => {
    setBusy(true);
    try { setSt(await api.admin.syncDatabase()); onFeedback({ type: 'success', message: 'MongoDB is up to date.' }); }
    catch (e: any) { onFeedback({ type: 'error', message: e.message || 'Sync failed.' }); load(); }
    setBusy(false);
  };

  if (!st) return <div className="skeleton h-40 rounded-2xl" />;
  const m = st.mongo;
  const tone = !m.configured ? 'off' : m.lastError ? 'bad' : m.lastSyncAt ? 'ok' : 'wait';
  const label = { off: 'Not set up', bad: 'Problem', ok: 'Backing up', wait: 'Connecting…' }[tone];
  const Icon = { off: CircleDashed, bad: AlertTriangle, ok: CheckCircle2, wait: Loader2 }[tone];
  const cls = { off: 'text-slate-400 bg-slate-800', bad: 'text-rose-600 bg-rose-500/10', ok: 'text-emerald-700 bg-emerald-500/15', wait: 'text-amber-700 bg-amber-500/10' }[tone];

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-lg font-extrabold text-slate-50">Database</h2>
        <p className="text-xs text-slate-400">Your main database is {st.main.label}. MongoDB keeps a live second copy, so your data is safe in two places.</p>
      </div>

      <div className={card + ' space-y-4'}>
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <span className="w-11 h-11 rounded-2xl bg-slate-950 border border-slate-800 flex items-center justify-center shrink-0"><Database className="w-5 h-5 text-emerald-700" /></span>
            <div className="min-w-0">
              <div className="text-sm font-bold text-slate-50">MongoDB backup</div>
              <div className="text-[11px] text-slate-400">Copies every change in the background</div>
            </div>
          </div>
          <span className={`inline-flex items-center gap-1.5 text-xs font-bold px-2.5 py-1 rounded-full shrink-0 ${cls}`}><Icon className={`w-3.5 h-3.5 ${tone === 'wait' ? 'animate-spin' : ''}`} />{label}</span>
        </div>

        {m.configured ? (
          <>
            <div className="grid grid-cols-3 gap-2.5 text-center">
              <div className="p-3 rounded-xl bg-slate-950 border border-slate-800"><div className="text-base font-black text-slate-50">{st.records.toLocaleString()}</div><div className="text-[10px] uppercase tracking-wider font-bold text-slate-500">Records here</div></div>
              <div className="p-3 rounded-xl bg-slate-950 border border-slate-800"><div className="text-base font-black text-slate-50">{m.mirroredRecords.toLocaleString()}</div><div className="text-[10px] uppercase tracking-wider font-bold text-slate-500">In MongoDB</div></div>
              <div className="p-3 rounded-xl bg-slate-950 border border-slate-800"><div className="text-base font-black text-slate-50">{ago(m.lastSyncAt)}</div><div className="text-[10px] uppercase tracking-wider font-bold text-slate-500">Last copy</div></div>
            </div>
            {m.lastError && <div className="text-xs text-rose-600 bg-rose-500/10 border border-rose-500/20 rounded-xl p-3 break-words">{m.lastError}</div>}
            <button onClick={sync} disabled={busy} className="px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-bold disabled:opacity-50 inline-flex items-center gap-1.5">
              {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <RefreshCw className="w-4 h-4" />} Check and copy now
            </button>
          </>
        ) : (
          <div className="text-xs text-slate-400 space-y-2">
            <p>MongoDB is switched off. To turn it on:</p>
            <ol className="list-decimal pl-5 space-y-1">
              <li>Create a free cluster at MongoDB Atlas and copy its connection string.</li>
              <li>In Render, open <b className="text-slate-200">Environment</b> and add <code className="font-mono text-emerald-700">MONGODB_URI</code> with that string.</li>
              <li>Save. The site redeploys and starts copying by itself.</li>
            </ol>
          </div>
        )}
      </div>

      {st.mongo.configured && (
        <div className={card + ' space-y-3'}>
          <div className="flex items-center gap-3">
            <span className="w-11 h-11 rounded-2xl bg-slate-950 border border-slate-800 flex items-center justify-center shrink-0"><Users className="w-5 h-5 text-emerald-700" /></span>
            <div className="min-w-0">
              <div className="text-sm font-bold text-slate-50">Customers from your old site</div>
              <div className="text-[11px] text-slate-400">Accounts, wallet balances, wallet history and purchased accounts</div>
            </div>
          </div>
          {legacy === null ? <div className="skeleton h-10 rounded-xl" /> : (
            <>
              <p className="text-xs text-slate-300">
                {legacy.waiting > 0 ? <>Found <b className="text-slate-50">{legacy.waiting.toLocaleString()}</b> customers in your old data.</> : 'No old customers found in this MongoDB.'}
                {legacy.last && <> Last import: <b className="text-slate-50">{legacy.last.users.toLocaleString()}</b> added, {legacy.last.transactions.toLocaleString()} wallet entries, {legacy.last.purchases.toLocaleString()} purchased items ({new Date(legacy.last.at).toLocaleString()}).</>}
              </p>
              <p className="text-[11px] text-slate-500">This only adds customers that are missing, so it is safe to run again. Customers log in with their old password and are moved to the new format automatically.</p>
              <button onClick={importOld} disabled={importing || legacy.waiting === 0} className="px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-bold disabled:opacity-50 inline-flex items-center gap-1.5">
                {importing ? <Loader2 className="w-4 h-4 animate-spin" /> : <Users className="w-4 h-4" />} Import old customers now
              </button>
            </>
          )}
        </div>
      )}

      {st.mongo.configured && (
        <div className={card + ' space-y-3'}>
          <div className="flex items-center gap-3">
            <span className="w-11 h-11 rounded-2xl bg-slate-950 border border-slate-800 flex items-center justify-center shrink-0"><Package className="w-5 h-5 text-emerald-700" /></span>
            <div className="min-w-0">
              <div className="text-sm font-bold text-slate-50">Products from your old site</div>
              <div className="text-[11px] text-slate-400">Logs go to Marketplace (Our Stock), working pictures to Pictures, tools to Tools</div>
            </div>
          </div>
          {cat === null ? <div className="skeleton h-10 rounded-xl" /> : (
            <>
              <p className="text-xs text-slate-300">
                {cat.waiting > 0 ? <>Found <b className="text-slate-50">{cat.waiting.toLocaleString()}</b> items in your old data.</> : 'No old products found in this MongoDB.'}
                {cat.last && <> Last import ({new Date(cat.last.at).toLocaleString()}): <b className="text-slate-50">{cat.last.manualProducts}</b> marketplace products ({cat.last.manualStock} in stock), <b className="text-slate-50">{cat.last.pictures}</b> pictures, <b className="text-slate-50">{cat.last.tools}</b> tools. {cat.last.soldOut} sold out or empty were skipped.</>}
              </p>
              {cat.last && cat.last.routes.length > 0 && (
                <div className="rounded-xl bg-slate-950 border border-slate-800 divide-y divide-slate-800 text-[11px]">
                  {cat.last.routes.map((x, i) => (
                    <div key={i} className="flex items-center justify-between gap-2 px-3 py-2"><span className="text-slate-300 truncate">{x.category}</span><span className="text-slate-400 shrink-0">{x.count} → {x.to}</span></div>
                  ))}
                </div>
              )}
              {cat.categories.length > 0 && (
                <div className="space-y-1.5">
                  <div className="text-xs font-bold text-slate-300">Which of these are working pictures?</div>
                  <p className="text-[11px] text-slate-500">Tap every old category that should go to the Pictures page. Everything else goes to Marketplace or Tools.</p>
                  <div className="flex flex-wrap gap-2">
                    {cat.categories.map(c => {
                      const on = picks.includes(c.name);
                      return (
                        <button key={c.name} type="button" onClick={() => setPicks(p => on ? p.filter(x => x !== c.name) : [...p, c.name])}
                          className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-colors ${on ? 'bg-emerald-500 text-white border-emerald-500' : 'bg-slate-950 text-slate-300 border-slate-800 hover:bg-slate-800'}`}>
                          {on ? '✓ ' : ''}{c.name} <span className="opacity-70">({c.count})</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
              {cat.last && cat.last.skipped && cat.last.skipped.length > 0 && (
                <details className="rounded-xl bg-slate-950 border border-slate-800 text-[11px]">
                  <summary className="px-3 py-2 cursor-pointer text-amber-700 font-semibold">{cat.last.skipped.length} item(s) not brought over normally. Tap to see why</summary>
                  <div className="divide-y divide-slate-800">
                    {cat.last.skipped.map((x, i) => (
                      <div key={i} className="px-3 py-2"><div className="text-slate-200 font-semibold break-words">{x.title} <span className="text-slate-500 font-normal">· {x.category}</span></div><div className="text-slate-400">{x.reason}</div></div>
                    ))}
                  </div>
                </details>
              )}
              <p className="text-[11px] text-slate-500">Only items still in stock are brought over, and nothing is ever duplicated, so it is safe to run again.</p>
              <button onClick={importCatalog} disabled={importingCat || cat.waiting === 0} className="px-4 py-2.5 rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-bold disabled:opacity-50 inline-flex items-center gap-1.5">
                {importingCat ? <Loader2 className="w-4 h-4 animate-spin" /> : <Package className="w-4 h-4" />} Import old products now
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
};
