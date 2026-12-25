import { db, MarketProduct, MarketStockItem, Product } from './db.js';
import { mongoLegacyCount, mongoLegacyDocs } from './mongo.js';

/**
 * Brings the products you added on your OLD site back (the "logs" collection of the same MongoDB):
 *  - accounts / logs                 -> Marketplace, "Our Stock" (the manual products you fill yourself)
 *  - working pictures (see below)    -> the Pictures shop
 *  - tools                           -> the Tools shop
 *
 * What counts as a "working picture": an old item whose category name contains pic / photo / image / screenshot,
 * or whose category is listed in LEGACY_PICTURE_CATEGORIES (comma separated, optional).
 * Folder listings (many accounts under one title) always go to Marketplace, one stock item per unsold account.
 * Only items that are still in stock are brought over. It never duplicates: running it again only adds new items.
 */
export interface LegacyCatalogResult {
  manualProducts: number; manualStock: number; pictures: number; tools: number;
  soldOut: number; alreadyHere: number; needsDetails: number; at: number;
  /** items that were not brought over, with the reason (first 60) */
  skipped: { title: string; category: string; reason: string }[];
  /** old category -> where it went, so you can check the sorting */
  routes: { category: string; to: string; count: number }[];
}

const hex = (v: any): string => String(v?.toHexString ? v.toHexString() : v ?? '');
const time = (v: any, fallback: number): number => { const t = v ? new Date(v).getTime() : NaN; return Number.isFinite(t) ? t : fallback; };
const num = (v: any): number => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const clean = (v: any) => (typeof v === 'string' ? v.trim() : '');

const OLD_SITE = () => (process.env.OLD_SITE_URL || '').trim().replace(/\/+$/, '');
const absUrl = (u: any): string => {
  const s = clean(u);
  if (!s) return '';
  if (/^https?:\/\//i.test(s) || s.startsWith('data:')) return s;
  return OLD_SITE() ? OLD_SITE() + (s.startsWith('/') ? s : '/' + s) : '';
};

/** Everything the buyer should receive: login details, link and/or file link. */
function delivery(d: { details?: any; toolLink?: any; deliverableFile?: any; deliverableFileName?: any }): string {
  const parts: string[] = [];
  if (clean(d.details)) parts.push(clean(d.details));
  if (clean(d.toolLink)) parts.push(clean(d.toolLink));
  if (clean(d.deliverableFile)) {
    const f = absUrl(d.deliverableFile);
    parts.push(`File${clean(d.deliverableFileName) ? ' (' + clean(d.deliverableFileName) + ')' : ''}: ${f || clean(d.deliverableFile)}`);
  }
  return parts.join('\n');
}

const envCats = () => (process.env.LEGACY_PICTURE_CATEGORIES || '').split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
/** `explicit` = the categories the admin ticked as "working pictures". Without a tick list, the name decides (pic / photo / image / screenshot). */
const makePictureCheck = (explicit: string[] | null) => (c: string) => {
  const k = c.trim().toLowerCase();
  if (explicit) return explicit.includes(k);
  return envCats().includes(k) || /pic|photo|image|screenshot/.test(k);
};

/** Every category used on the old site, with how many items it holds (so the admin can tick the working-picture ones). */
export async function legacyCategories(): Promise<{ name: string; count: number }[]> {
  const m = new Map<string, number>();
  try { for await (const l of mongoLegacyDocs('logs')) { const c = clean(l.category) || 'General'; m.set(c, (m.get(c) || 0) + 1); } } catch { /* none */ }
  return [...m].map(([name, count]) => ({ name, count })).sort((a, b) => b.count - a.count);
}

let running = false;
export const legacyCatalogRunning = () => running;
export async function legacyCatalogAvailable(): Promise<number> {
  try { return await mongoLegacyCount('logs'); } catch { return 0; }
}

export async function runLegacyCatalogImport(pictureCategories?: string[]): Promise<LegacyCatalogResult> {
  if (running) throw new Error('An import is already running.');
  running = true;
  try {
    const now = Date.now();
    const r: LegacyCatalogResult = { manualProducts: 0, manualStock: 0, pictures: 0, tools: 0, soldOut: 0, alreadyHere: 0, needsDetails: 0, at: now, routes: [], skipped: [] };
    const skip = (title: string, category: string, reason: string) => { if (r.skipped.length < 60) r.skipped.push({ title: title.slice(0, 80), category, reason }); };
    const saved = (db.getSettings() as any).legacyPictureCategories as string[] | undefined;
    const chosen = Array.isArray(pictureCategories) ? pictureCategories : Array.isArray(saved) ? saved : null;
    const explicit = chosen ? chosen.map(x => String(x).trim().toLowerCase()) : null;
    if (Array.isArray(pictureCategories)) db.updateSettings({ legacyPictureCategories: pictureCategories } as any);
    const isPictureCategory = makePictureCheck(explicit);
    const routeCount = new Map<string, number>();
    const route = (cat: string, to: string) => { const k = cat + '\u0000' + to; routeCount.set(k, (routeCount.get(k) || 0) + 1); };
    let sort = db.getProducts().length;

    for await (const l of mongoLegacyDocs('logs')) {
      const oid = hex(l._id);
      const category = clean(l.category) || 'General';
      const title = clean(l.title) || 'Untitled item';
      const created = time(l.createdAt, now);
      const active = l.available !== false;
      const kind: 'log' | 'tool' = l.type === 'tool' ? 'tool' : 'log';
      const folder = l.listingType === 'folder' && Array.isArray(l.subAccounts);

      const toPictures = isPictureCategory(category);
      // If this item was brought over earlier into the Marketplace but is a working picture, take it out of there first.
      if (toPictures) {
        for (const mp of db.getMarketProducts().filter(x => x.id === `mkp_old_${oid}` || x.id.startsWith(`mkp_old_${oid}_`))) db.deleteMarketProduct(mp.id);
      }

      // ---------- folder in a working-picture category: every unsold account becomes its own Pictures item
      if (folder && toPictures) {
        const free = (l.subAccounts as any[]).filter(sa => !sa.sold && delivery(sa));
        if (!free.length) { r.soldOut++; skip(title, category, `Folder has no unsold account with login details (${(l.subAccounts as any[]).length} accounts, ${(l.subAccounts as any[]).filter(sa => sa.sold).length} sold)`); continue; }
        const tutL = l.tutorial || {};
        let made = 0;
        for (const sa of free) {
          const pid = `prd_old_${oid}_${hex(sa._id)}`;
          if (db.getProductById(pid)) { r.alreadyHere++; continue; }
          const tut = sa.tutorial && (sa.tutorial.videoUrl || sa.tutorial.linkUrl) ? sa.tutorial : tutL;
          const sp: Product = {
            id: pid, category: 'picture', name: `${title} — ${clean(sa.label) || 'Item'}`.slice(0, 160), description: clean(l.description).slice(0, 1000),
            logoUrl: absUrl(sa.picture) || absUrl(l.picture), price: num(sa.price) || num(l.price), stockMode: 'limited', stockLimit: 1,
            credentials: delivery(sa), tutorialUrl: clean(tut.videoUrl) || clean(tut.linkUrl),
            tutorialNote: Array.isArray(tut.images) && tut.images.length ? tut.images.map((u: string) => absUrl(u) || u).join('\n') : '',
            isActive: active, sortOrder: sort++, createdAt: created, updatedAt: now
          };
          db.addProduct(sp); r.pictures++; made++;
        }
        if (made) route(category, 'Pictures');
        continue;
      }

      // ---------- folder: one stock item per unsold account, grouped by price -> Marketplace
      if (folder) {
        const free = (l.subAccounts as any[]).filter(sa => !sa.sold && delivery(sa));
        if (!free.length) { r.soldOut++; skip(title, category, `Folder has no unsold account with login details (${(l.subAccounts as any[]).length} accounts, ${(l.subAccounts as any[]).filter(sa => sa.sold).length} sold)`); continue; }
        const byPrice = new Map<number, any[]>();
        for (const sa of free) { const p = num(sa.price); (byPrice.get(p) || byPrice.set(p, []).get(p)!).push(sa); }
        const multi = byPrice.size > 1;
        let touched = false;
        for (const [price, subs] of byPrice) {
          const pid = `mkp_old_${oid}${multi ? '_' + Math.round(price) : ''}`;
          if (db.getMarketProductById(pid)) { r.alreadyHere++; continue; }
          const p: MarketProduct = {
            id: pid, name: (multi ? `${title} (₦${Math.round(price).toLocaleString('en-NG')})` : title).slice(0, 160),
            description: clean(l.description).slice(0, 1000), category, price, costPrice: 0, isActive: active, createdAt: created
          };
          db.addMarketProduct(p);
          const items: MarketStockItem[] = subs.map((sa, i) => ({ id: `mks_old_${hex(sa._id) || oid + '_' + i}`, productId: pid, content: delivery(sa), createdAt: created, soldAt: null, orderId: '' }));
          db.addMarketStock(items);
          r.manualProducts++; r.manualStock += items.length; touched = true;
        }
        if (touched) route(category, 'Marketplace (Our Stock)');
        continue;
      }

      const price = num(l.price);
      const content = delivery(l);
      const limit = kind === 'tool' ? num(l.toolQty) : num(l.maxPurchases);   // 0 = unlimited on the old site
      const left = limit > 0 ? limit - num(l.soldCount) : Infinity;
      if (left <= 0) { r.soldOut++; skip(title, category, `Sold out on the old site (${num(l.soldCount)} of ${limit} sold)`); continue; }

      const toShop = kind === 'tool' || toPictures;
      // Nothing to deliver: in the shops it is brought over switched OFF so you can add the details and switch it on; Marketplace cannot hold an empty item.
      if (!content && !toShop) { r.soldOut++; skip(title, category, 'No login details, link or file on the item'); continue; }

      if (toShop) {
        const pid = `prd_old_${oid}`;
        if (db.getProductById(pid)) { r.alreadyHere++; continue; }
        const tut = l.tutorial || {};
        const tutorialUrl = clean(tut.videoUrl) || clean(tut.linkUrl);
        const tutorialNote = Array.isArray(tut.images) && tut.images.length ? tut.images.map((u: string) => absUrl(u) || u).join('\n') : '';
        const cat: Product['category'] = toPictures ? 'picture' : 'tool';
        const p: Product = {
          id: pid, category: cat, name: title.slice(0, 160), description: clean(l.description).slice(0, 1000),
          logoUrl: absUrl(l.picture), price, stockMode: Number.isFinite(left) ? 'limited' : 'unlimited', stockLimit: Number.isFinite(left) ? left : 0,
          credentials: content, tutorialUrl, tutorialNote, isActive: active && !!content, sortOrder: sort++, createdAt: created, updatedAt: now
        };
        if (!content) { r.needsDetails++; skip(title, category, 'Brought over switched OFF: it has no login details, link or file. Add them in Admin → Products, then switch it on'); }
        db.addProduct(p);
        if (cat === 'picture') r.pictures++; else r.tools++;
        route(category, cat === 'picture' ? 'Pictures' : 'Tools');
        continue;
      }

      // ---------- single account / log -> Marketplace
      const pid = `mkp_old_${oid}`;
      if (db.getMarketProductById(pid)) { r.alreadyHere++; continue; }
      const copies = Number.isFinite(left) ? left : 10;                         // "unlimited" on the old site: start with 10 in stock
      const p: MarketProduct = { id: pid, name: title.slice(0, 160), description: clean(l.description).slice(0, 1000), category, price, costPrice: 0, isActive: active, createdAt: created };
      db.addMarketProduct(p);
      const items: MarketStockItem[] = Array.from({ length: copies }, (_, i) => ({ id: `mks_old_${oid}_${i}`, productId: pid, content, createdAt: created, soldAt: null, orderId: '' }));
      db.addMarketStock(items);
      r.manualProducts++; r.manualStock += items.length;
      route(category, 'Marketplace (Our Stock)');
    }

    r.routes = [...routeCount].map(([k, count]) => { const [category, to] = k.split('\u0000'); return { category, to, count }; })
      .sort((a, b) => b.count - a.count);
    db.updateSettings({ legacyCatalog: r } as any);
    await db.flush();
    console.log(`[import] Old products: ${r.manualProducts} marketplace (${r.manualStock} in stock), ${r.pictures} pictures, ${r.tools} tools, ${r.soldOut} sold out/empty, ${r.alreadyHere} already here.`);
    return r;
  } finally { running = false; }
}
