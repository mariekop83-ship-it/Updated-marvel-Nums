/** Marketplace 4 (AccsZone): X-API-Key auth, USD prices, selected categories only. */
import { createHash } from 'crypto';

const GROUPS: [string, RegExp][] = [
  ['Google Voice', /google\s*voice|g-?voice/i], ['Gmail', /gmail|google\s*mail/i],
  ['Facebook', /facebook|\bfb\b|business manager|ads manager|fan page/i], ['Instagram', /instagram|\big\b|insta\b/i],
  ['Twitter', /twitter|tweet|^\s*x\s*$|\bx\s*(accounts?|premium|\.com)|\(\s*x\s*\)|\bx\s*[(/|-]\s*twitter/i],
  ['TikTok', /tik[\s-]?tok/i], ['Threads', /\bthreads?\b/i], ['WhatsApp', /whats\s?app/i], ['Telegram', /telegram/i],
  ['Hotmail / Outlook', /hotmail|outlook/i], ['Yahoo Mail', /yahoo/i], ['Pinterest', /pinterest/i], ['USA Travel eSIM', /e-?sim/i],
  ['Grindr', /grindr/i], ['Snapchat', /snapchat/i], ['Discord', /discord/i], ['Twitch', /twitch/i], ['Reddit', /reddit/i]
];
/** The provider's own category wins, so "X accounts with Gmail" stays under X. */
export const groupOf = (title: string, category: string): string | null =>
  (GROUPS.find(g => g[1].test(category)) || GROUPS.find(g => g[1].test(title)))?.[0] ?? null;

export const PINNED = ['Facebook', 'TikTok', 'Instagram', 'Twitter'];
const PIN_RULES = [/facebook|\bfb\b/i, /tik[\s-]?tok/i, /instagram/i, /twitter|^\s*x\s*$/i];
export const categoryRank = (name: string) => { const i = PIN_RULES.findIndex(r => r.test(name)); return i < 0 ? PIN_RULES.length : i; };
export const byPopularity = (a: string, b: string) => categoryRank(a) - categoryRank(b) || a.localeCompare(b);

/** AccsZone wants a UUID; the same order always gives the same one, so it is never bought twice. */
export const uuidFrom = (key: string) => { const h = createHash('sha1').update(key).digest('hex'); return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`; };

export const accountText = (a: any): string => typeof a === 'string' ? a : a && typeof a === 'object'
  ? Object.entries(a).filter(([, v]) => v !== null && v !== '').map(([k, v]) => `${k}: ${typeof v === 'object' ? JSON.stringify(v) : v}`).join(' | ') : String(a ?? '');
