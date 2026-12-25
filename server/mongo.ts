/**
 * MongoDB live backup.
 * Upstash stays the main database. Every change that is saved there is also copied to MongoDB in the background,
 * so you always have a second, readable copy of your data (and a way back if Upstash is ever lost).
 *
 * Env:  MONGODB_URI   (required to switch it on)
 *       MONGODB_DB    (optional, default "marvelnums")
 *       MONGODB_PREFIX (optional, default "mn": collections are named mn_users, mn_orders...)
 * If MONGODB_URI is missing, or MongoDB is down, the site works exactly as before. A MongoDB problem never blocks a save.
 */
const URI = () => (process.env.MONGODB_URI || '').trim();
const DB_NAME = () => (process.env.MONGODB_DB || 'marvelnums').trim();
const PREFIX = () => (process.env.MONGODB_PREFIX || 'mn').trim();

export const mongoConfigured = () => !!URI();

export interface MongoState { connected: boolean; lastSyncAt: number | null; lastError: string; lastErrorAt: number | null; mirroredRecords: number }
const state: MongoState = { connected: false, lastSyncAt: null, lastError: '', lastErrorAt: null, mirroredRecords: 0 };
export const mongoState = (): MongoState => ({ ...state });
export const mongoNoteSync = (records: number) => { state.lastSyncAt = Date.now(); state.mirroredRecords = records; state.lastError = ''; state.lastErrorAt = null; };
export const mongoNoteError = (e: unknown) => {
  const msg = String((e as any)?.message || e || 'Unknown error');
  // Never show the password part of the connection string
  state.lastError = msg.replace(/mongodb(\+srv)?:\/\/[^\s]+/gi, 'mongodb://…').slice(0, 300);
  state.lastErrorAt = Date.now();
  state.connected = false;
  console.error('[mongo] ' + state.lastError);
};

let client: any = null;
let database: any = null;
let connecting: Promise<any> | null = null;
let retryAfter = 0;

async function getDb(): Promise<any> {
  if (database) return database;
  if (!mongoConfigured()) throw new Error('MONGODB_URI is not set.');
  if (Date.now() < retryAfter) throw new Error(state.lastError || 'MongoDB is not reachable right now.');
  if (!connecting) {
    connecting = (async () => {
      let mod: any;
      try { mod = await import('mongodb'); } catch { throw new Error('The "mongodb" package is not installed. Add it to package.json and redeploy.'); }
      const c = new mod.MongoClient(URI(), { serverSelectionTimeoutMS: 8000, connectTimeoutMS: 8000, socketTimeoutMS: 30000, maxPoolSize: 5, retryWrites: true });
      await c.connect();
      client = c; database = c.db(DB_NAME()); state.connected = true;
      c.on('close', () => { database = null; client = null; state.connected = false; });
      return database;
    })().catch(e => { retryAfter = Date.now() + 30_000; throw e; }).finally(() => { connecting = null; });
  }
  return connecting;
}

const col = async (name: string) => (await getDb()).collection(`${PREFIX()}_${name}`);

/** What MongoDB already holds: record id -> fingerprint. Lets a restart skip re-copying everything. */
export async function mongoSeed(names: string[]): Promise<Record<string, Map<string, string>>> {
  const out: Record<string, Map<string, string>> = {};
  for (const n of names) {
    const map = new Map<string, string>();
    const c = await col(n);
    const cur = c.find({}, { projection: { _id: 1, h: 1 } });
    for await (const d of cur) map.set(String(d._id), String(d.h || ''));
    out[n] = map;
  }
  return out;
}

export async function mongoSettingsHash(): Promise<string> {
  const d = await (await col('settings')).findOne({ _id: 'admin' }, { projection: { h: 1 } });
  return d?.h ? String(d.h) : '';
}

export interface MongoOp { name: string; upserts: { id: string; hash: string; json: string }[]; deletes: string[] }

export async function mongoWrite(ops: MongoOp[], settings?: { hash: string; json: string }): Promise<void> {
  const now = Date.now();
  for (const op of ops) {
    const c = await col(op.name);
    for (let i = 0; i < op.upserts.length; i += 500) {
      const part = op.upserts.slice(i, i + 500);
      const asDoc = part.map(u => ({ replaceOne: { filter: { _id: u.id }, replacement: { h: u.hash, t: now, doc: JSON.parse(u.json) }, upsert: true } }));
      try { await c.bulkWrite(asDoc, { ordered: false }); }
      catch {
        // A record with unusual field names: keep it as text instead, so it is still backed up exactly.
        const asText = part.map(u => ({ replaceOne: { filter: { _id: u.id }, replacement: { h: u.hash, t: now, json: u.json }, upsert: true } }));
        await c.bulkWrite(asText, { ordered: false });
      }
    }
    for (let i = 0; i < op.deletes.length; i += 500) await c.deleteMany({ _id: { $in: op.deletes.slice(i, i + 500) } });
  }
  if (settings) await (await col('settings')).replaceOne({ _id: 'admin' }, { h: settings.hash, t: now, json: settings.json }, { upsert: true });
}

/** Reads everything back (used only for a restore). */
export async function mongoReadAll(names: string[]): Promise<{ collections: Record<string, any[]>; settings: any | null }> {
  const collections: Record<string, any[]> = {};
  for (const n of names) {
    const list: any[] = [];
    for await (const d of (await col(n)).find({})) {
      try { list.push(d.doc ?? JSON.parse(d.json)); } catch { /* skip an unreadable record */ }
    }
    collections[n] = list;
  }
  const s = await (await col('settings')).findOne({ _id: 'admin' });
  let settings: any = null;
  try { settings = s?.json ? JSON.parse(s.json) : null; } catch { settings = null; }
  return { collections, settings };
}

/**
 * Reads a collection of your OLD site (the one that already lives in this MongoDB).
 * The old site's database is the one named in the connection string (or MONGODB_LEGACY_DB when you set it).
 */
export async function mongoLegacyCount(name: string): Promise<number> {
  await getDb();
  const d = process.env.MONGODB_LEGACY_DB ? client.db(process.env.MONGODB_LEGACY_DB.trim()) : client.db();
  return d.collection(name).estimatedDocumentCount();
}
export async function* mongoLegacyDocs(name: string): AsyncGenerator<any> {
  await getDb();
  const d = process.env.MONGODB_LEGACY_DB ? client.db(process.env.MONGODB_LEGACY_DB.trim()) : client.db();
  for await (const doc of d.collection(name).find({})) yield doc;
}

export async function mongoPing(): Promise<void> { await (await getDb()).command({ ping: 1 }); state.connected = true; }
export async function mongoClose() { try { await client?.close(); } catch { /* ignore */ } }
