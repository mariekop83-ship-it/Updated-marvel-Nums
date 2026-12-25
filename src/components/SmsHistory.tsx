import React, { useCallback, useEffect, useState } from 'react';
import { MessageSquareText } from 'lucide-react';
import { api } from '../api/client';
import { Order } from '../types';
import { money, CopyButton, usePolling } from './smsShared';

/**
 * "Your SMS history" shown under each Buy Number page (Server I and Server II): the latest codes the customer received,
 * with the number, the app and a copy button, so a code is never lost after it arrives.
 */
interface Row { id: string; service: string; country: string; number: string; code: string; at: number; price: number }

const fromServerI = (o: Order): Row | null => o.otpCode ? { id: o.id, service: o.serviceName, country: o.countryName, number: o.phoneNumber, code: o.otpCode, at: o.receivedAt || o.createdAt, price: o.customerPrice } : null;
const fromServerII = (o: any): Row | null => o.sms ? { id: o.id, service: o.service, country: o.country, number: o.number, code: String(o.sms), at: o.createdAt, price: o.price } : null;

export const SmsHistory: React.FC<{ server: 'one' | 'two' }> = ({ server }) => {
  const [rows, setRows] = useState<Row[] | null>(null);
  const load = useCallback(() => {
    const p = server === 'one'
      ? api.getMyOrders().then(r => r.orders.map(fromServerI))
      : api.sms.get<any[]>('/numbers/orders').then(r => r.map(fromServerII));
    p.then(list => setRows((list.filter(Boolean) as Row[]).sort((a, b) => b.at - a.at).slice(0, 10))).catch(() => setRows(prev => prev ?? []));
  }, [server]);
  useEffect(() => { setRows(null); load(); }, [load]);
  usePolling(load, 10_000, true);

  return (
    <section aria-label="SMS history" className="p-4 sm:p-5 rounded-2xl bg-slate-900 border border-slate-800 space-y-3">
      <div className="flex items-center gap-2">
        <MessageSquareText className="w-4 h-4 text-emerald-700" />
        <h2 className="text-sm font-extrabold text-slate-50">Your SMS history</h2>
        <span className="text-[11px] text-slate-500">{server === 'one' ? 'Server I' : 'Server II'} · latest codes</span>
      </div>
      {rows === null ? <div className="skeleton h-20 rounded-xl" /> : rows.length === 0 ? (
        <p className="text-xs text-slate-500 py-3">Codes you receive on {server === 'one' ? 'Server I' : 'Server II'} will be listed here.</p>
      ) : (
        <div className="space-y-2">
          {rows.map(r => (
            <div key={r.id} className="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-950 border border-slate-800">
              <div className="min-w-0">
                <div className="text-xs font-bold text-slate-50 truncate">{r.service} <span className="text-slate-500 font-normal">· {r.country}</span></div>
                <div className="text-[11px] text-slate-500 font-mono truncate">{r.number} · {new Date(r.at).toLocaleString()} · {money(r.price)}</div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <span className="font-mono text-lg font-black text-emerald-700 tracking-wider select-all">{r.code}</span>
                <CopyButton value={r.code} />
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
};
