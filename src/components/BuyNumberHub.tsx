import React, { useEffect, useRef, useState } from 'react';
import { Check } from 'lucide-react';
import { BuyNumberView } from './BuyNumberView';
import { SmsNumbersView } from './SmsNumbersView';
import { SmsHistory } from './SmsHistory';
import { api } from '../api/client';
import { User } from '../types';

interface Props {
  user: User | null;
  walletBalance: number;
  onOpenFundWallet: () => void;
  onOpenAuth: () => void;
  onOrderCompleted: () => void;
  onBalanceUpdated: (n: number) => void;
  /** which server opens first; /buy2 opens Server II */
  initial?: 'one' | 'two';
}

const SERVERS = [
  { id: 'one' as const, name: 'Server I', hint: 'Our main server' },
  { id: 'two' as const, name: 'Server II', hint: 'More countries and apps' }
];

/**
 * The one Buy Number page. Server I is the original number provider; Server II (SMS-Cool) is added next to it.
 * The server chooser is shown first and only appears when the admin has Server II switched on.
 */
export const BuyNumberHub: React.FC<Props> = ({ initial = 'one', onBalanceUpdated, ...rest }) => {
  const [server, setServer] = useState<'one' | 'two'>(initial);
  const [twoOn, setTwoOn] = useState(false);
  useEffect(() => { setServer(initial); }, [initial]);
  useEffect(() => { api.sms.get<{ numbers?: boolean }>('/enabled').then(f => setTwoOn(!!f.numbers)).catch(() => setTwoOn(false)); }, []);

  const stepsRef = useRef<HTMLDivElement>(null);
  const pickServer = (id: 'one' | 'two') => {
    setServer(id);
    // carry the customer down to the steps of the server they chose
    setTimeout(() => stepsRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 120);
  };
  const showTwo = twoOn && server === 'two';
  return (
    <div className="space-y-5 max-w-5xl mx-auto">
      {twoOn && (
        <section aria-label="Choose a server" className="p-4 sm:p-5 rounded-2xl bg-slate-900 border border-slate-800 space-y-3">
          <div>
            <div className="flex items-center gap-2 flex-wrap">
              <h2 className="text-sm font-extrabold text-slate-50">Choose your server</h2>
              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-500 text-white">2 servers available</span>
            </div>
            <p className="text-xs text-slate-400 mt-0.5">We have two servers with different countries, apps and prices. Tap one to switch. If something is out of stock on one server, try the other.</p>
          </div>
          <div className="grid grid-cols-2 gap-2.5" role="radiogroup">
            {SERVERS.map(s => {
              const on = server === s.id;
              return (
                <button key={s.id} role="radio" aria-checked={on} onClick={() => pickServer(s.id)}
                  className={`relative text-left p-3.5 rounded-xl border-2 transition-colors ${on ? 'border-emerald-500 bg-emerald-500/10' : 'border-slate-800 bg-slate-950/60 hover:border-slate-700'}`}>
                  <span className={`absolute top-2.5 right-2.5 w-5 h-5 rounded-full flex items-center justify-center ${on ? 'bg-emerald-500 text-white' : 'border border-slate-700'}`}>{on && <Check className="w-3 h-3" />}</span>
                  <span className="block text-base font-extrabold text-slate-50">{s.name}</span>
                  <span className="block text-[11px] text-slate-400 mt-0.5 pr-5">{s.hint}</span>
                </button>
              );
            })}
          </div>
        </section>
      )}
      <div ref={stepsRef} style={{ scrollMarginTop: 80 }} />
      {showTwo
        ? <SmsNumbersView walletBalance={rest.walletBalance} onOpenFundWallet={rest.onOpenFundWallet} onBalanceUpdated={onBalanceUpdated} />
        : <BuyNumberView {...rest} />}
      {(showTwo || rest.user) && <SmsHistory server={showTwo ? 'two' : 'one'} />}
    </div>
  );
};
