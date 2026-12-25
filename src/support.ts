export interface SupportInfo {
  supportTelegramBot?: string; supportTelegramEnabled?: boolean; supportWhatsappEnabled?: boolean;
  whatsappNumber?: string; whatsappDefaultMessage?: string;
}

/**
 * Where the "contact support" buttons go. The admin switches Telegram and WhatsApp on or off (Admin > Support Desk).
 * Telegram is used when it is on and a bot username is set; WhatsApp only when it is on and has a number.
 * Returns null when neither is available. `topic` is the bot's /start payload (support, website).
 */
export function supportUrl(s: SupportInfo, topic = 'support', waText?: string): string | null {
  const bot = (s.supportTelegramBot || '').trim();
  if (s.supportTelegramEnabled !== false && bot) return `https://t.me/${bot}?start=${encodeURIComponent(topic)}`;
  const num = (s.whatsappNumber || '').replace(/[^0-9]/g, '');
  if (s.supportWhatsappEnabled !== false && num) return `https://wa.me/${num}?text=${encodeURIComponent(waText || s.whatsappDefaultMessage || '')}`;
  return null;
}
