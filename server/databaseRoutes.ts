import type { Express, Request, Response, NextFunction } from 'express';
import { db } from './db.js';
import { runLegacyImport, legacyDataAvailable } from './legacyImport.js';
import { runLegacyCatalogImport, legacyCatalogAvailable, legacyCategories } from './legacyCatalog.js';

type Deps = {
  requireAdmin: (req: Request, res: Response, next: NextFunction) => void;
  audit: (req: Request, action: string, target?: { type?: string; id?: string; label?: string }, details?: string) => void;
};

/** Admin: see the MongoDB backup status and force a full re-sync. */
export function registerDatabaseRoutes(app: Express, deps: Deps) {
  const { requireAdmin, audit } = deps;

  app.get('/api/admin/database', requireAdmin, (_req, res) => { res.json(db.databaseStatus()); });

  /** How many customers are waiting in the old site's data (0 if none or MongoDB is not set up). */
  app.get('/api/admin/database/legacy', requireAdmin, async (_req, res) => {
    const s = db.databaseStatus();
    const waiting = s.mongo.configured ? await legacyDataAvailable() : 0;
    res.json({ configured: s.mongo.configured, waiting, last: (db.getSettings() as any).legacyImport || null });
  });

  app.post('/api/admin/database/import-legacy', requireAdmin, async (req, res) => {
    if (!db.databaseStatus().mongo.configured) return res.status(400).json({ error: 'Add MONGODB_URI in Render first.' });
    try {
      const r = await runLegacyImport();
      audit(req, 'LEGACY_IMPORT', undefined, `Added ${r.users} customers, ${r.transactions} wallet entries, ${r.purchases} purchased items`);
      res.json({ success: true, result: r });
    } catch (e: any) {
      res.status(502).json({ error: String(e?.message || e).replace(/mongodb(\+srv)?:\/\/\S+/gi, 'mongodb://…').slice(0, 200) });
    }
  });

  /** Products you added on the old site (logs / tools / working pictures). */
  app.get('/api/admin/database/legacy-catalog', requireAdmin, async (_req, res) => {
    const s = db.databaseStatus();
    const waiting = s.mongo.configured ? await legacyCatalogAvailable() : 0;
    const categories = s.mongo.configured && waiting > 0 ? await legacyCategories() : [];
    const st: any = db.getSettings();
    res.json({ configured: s.mongo.configured, waiting, last: st.legacyCatalog || null, categories, pictureCategories: Array.isArray(st.legacyPictureCategories) ? st.legacyPictureCategories : null });
  });

  app.post('/api/admin/database/import-legacy-catalog', requireAdmin, async (req, res) => {
    if (!db.databaseStatus().mongo.configured) return res.status(400).json({ error: 'Add MONGODB_URI in Render first.' });
    try {
      const pc = Array.isArray(req.body?.pictureCategories) ? req.body.pictureCategories.map((x: any) => String(x).slice(0, 120)).slice(0, 200) : undefined;
      const r = await runLegacyCatalogImport(pc);
      audit(req, 'LEGACY_CATALOG_IMPORT', undefined, `Added ${r.manualProducts} marketplace products, ${r.pictures} pictures, ${r.tools} tools`);
      res.json({ success: true, result: r });
    } catch (e: any) {
      res.status(502).json({ error: String(e?.message || e).replace(/mongodb(\+srv)?:\/\/\S+/gi, 'mongodb://…').slice(0, 200) });
    }
  });

  app.post('/api/admin/database/sync', requireAdmin, async (req, res) => {
    const s = db.databaseStatus();
    if (!s.mongo.configured) return res.status(400).json({ error: 'MongoDB is not set up yet. Add MONGODB_URI in Render first.' });
    try {
      await db.syncMongoNow();
      audit(req, 'MONGO_SYNC', undefined, 'Full copy to MongoDB');
      res.json({ success: true, ...db.databaseStatus() });
    } catch (e: any) {
      res.status(502).json({ error: 'Could not reach MongoDB: ' + String(e?.message || e).replace(/mongodb(\+srv)?:\/\/\S+/gi, 'mongodb://…').slice(0, 200) });
    }
  });
}
