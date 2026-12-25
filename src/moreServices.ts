import React, { useEffect, useState } from 'react';
import { LayoutGrid, KeyRound, CalendarClock, Zap, BadgeCheck, Globe, GraduationCap, MessageCircle, Handshake, Code2, Mail } from 'lucide-react';
import { api } from './api/client';
import { useConfig } from './config';

/**
 * Everything that lives under "More". The More page and the third circle of the floating menu
 * both read this one list, so they always match.
 * `flag` = only shown when the admin has switched that service on.
 */
export interface MoreItem { to: string; title: string; short: string; text: string; icon: React.ElementType; flag?: string }
export const MORE_ITEMS: MoreItem[] = [
  { to: '/activation-code', title: 'Activation Code', short: 'Activation', text: 'Buy prepaid activation codes with instant delivery.', icon: KeyRound },
  { to: '/telegram-tick', title: 'Telegram Tick', short: 'Tick', text: 'Get your Telegram account verified.', icon: BadgeCheck, flag: 'tick' },
  { to: '/websites', title: 'Websites for sale', short: 'Websites', text: 'Ready-made websites with live demos.', icon: Globe, flag: 'websites' },
  { to: '/airtime', title: 'Airtime, Data & Cable', short: 'Airtime', text: 'Top up airtime and data, and pay for cable TV.', icon: Zap, flag: 'vtu' },
  { to: '/temp-email', title: 'Temp Email', short: 'Temp mail', text: 'A disposable email that receives your code.', icon: Mail, flag: 'email' },
  { to: '/rental', title: 'Rent a Number', short: 'Rentals', text: 'Keep a number for days or months.', icon: CalendarClock, flag: 'rental' },
  { to: '/tutorials', title: 'Tutorials', short: 'Tutorials', text: 'Short guides on how to use the site.', icon: GraduationCap },
  { to: '/support-chat', title: 'Live support', short: 'Live chat', text: 'Chat with our team and get replies here.', icon: MessageCircle },
  { to: '/partner/dashboard', title: 'Partner program', short: 'Partner', text: 'Open your own store and earn commission on every sale.', icon: Handshake, flag: 'partner' },
  { to: '/partner/api', title: 'API & docs', short: 'API docs', text: 'Get API keys and connect your own app or bot.', icon: Code2, flag: 'api' }
];

/** The More items that are switched on. Loads the switches once `load` is true. */
export function useMoreItems(load = true): { items: MoreItem[]; ready: boolean } {
  const { partner } = useConfig();
  const [flags, setFlags] = useState<Record<string, boolean> | null>(null);
  useEffect(() => {
    if (!load || flags) return;
    Promise.allSettled([api.sms.get<Record<string, boolean>>('/enabled'), api.vtu.get<{ enabled: boolean }>('/status'), api.raw<Record<string, boolean>>('/extras/enabled')]).then(([a, b, c]) => {
      setFlags({ ...(a.status === 'fulfilled' ? a.value : {}), ...(c.status === 'fulfilled' ? c.value : {}), vtu: b.status === 'fulfilled' ? !!b.value.enabled : false });
    });
  }, [load, flags]);
  const items = MORE_ITEMS.filter(i => i.flag === 'partner' ? partner.reseller : i.flag === 'api' ? partner.api : (!i.flag || !!flags?.[i.flag]));
  return { items, ready: flags !== null };
}
export const MoreIcon = LayoutGrid;
