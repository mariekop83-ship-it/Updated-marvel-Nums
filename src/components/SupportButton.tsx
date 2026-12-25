import React, { useState, useEffect } from 'react';
import { MessageSquare, Headphones, X } from 'lucide-react';
import { api } from '../api/client';
import { supportUrl } from '../support';

export const SupportButton: React.FC = () => {
  const [supportData, setSupportData] = useState<{
    supportTelegramBot: string;
    supportTelegramEnabled: boolean;
    supportWhatsappEnabled: boolean;
    whatsappNumber: string;
    whatsappSupportName: string;
    whatsappDefaultMessage: string;
  } | null>(null);

  useEffect(() => {
    api.getSupportSettings().then(setSupportData).catch(console.error);
  }, []);

  const openWhatsApp = () => {
    const url = supportData && supportUrl(supportData, 'support');
    if (url) window.open(url, '_blank', 'noopener');
  };

  if (supportData && !supportUrl(supportData)) return null;

  return (
    <button
      id="floating-support-btn"
      onClick={openWhatsApp}
      className="fixed bottom-6 right-6 z-40 p-3.5 sm:px-4 sm:py-3 rounded-2xl bg-emerald-500 hover:bg-emerald-600 text-white font-bold text-xs shadow-2xl shadow-emerald-500/30 flex items-center gap-2.5 transition-all hover:scale-105 active:scale-95 group"
      title="Chat with our support bot on Telegram"
    >
      <div className="relative">
        <Headphones className="w-5 h-5" />
        <span className="absolute -top-1 -right-1 w-2.5 h-2.5 rounded-full bg-slate-950 border border-emerald-400 animate-ping" />
      </div>
      <span className="hidden sm:inline font-extrabold tracking-wide">
        Support
      </span>
    </button>
  );
};
