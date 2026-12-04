/**
 * Safe Backup & Idempotent Migration Script: JSON / PostgreSQL -> MongoDB Atlas (royalcinema)
 * - Creates a timestamped backup of all local JSON & PostgreSQL data before migrating.
 * - Never deletes existing Atlas records; upserts safely with duplicate protection.
 */
const fs = require('node:fs');
const path = require('node:path');
const mongoClient = require('./mongoClient');
const mongoStore = require('./mongoStore');
const paths = require('../config/paths');
const env = require('../config/env');

async function readLocalJsonCollections(dataDir) {
  const result = {};
  if (!fs.existsSync(dataDir)) return result;

  const files = fs.readdirSync(dataDir).filter((f) => f.toLowerCase().endsWith('.json'));
  for (const file of files) {
    try {
      const fullPath = path.join(dataDir, file);
      const raw = fs.readFileSync(fullPath, 'utf8');
      result[file.toLowerCase()] = JSON.parse(raw);
    } catch (err) {
      console.warn(`[Migrate] Skipping unreadable JSON ${file}:`, err.message);
    }
  }
  return result;
}

async function readPostgresCollectionsIfConfigured() {
  const connStr = String(process.env.DATABASE_URL || process.env.POSTGRES_URL || env.DATABASE_URL || env.POSTGRES_URL || '').trim();
  if (!connStr) return {};

  try {
    const pgPool = require('./pgPool');
    const pool = pgPool.getPool();
    if (!pool) return {};
    const client = await pool.connect();
    try {
      const res = await client.query('SELECT collection_key, payload_json FROM erp_collections');
      const out = {};
      for (const row of res.rows) {
        if (row && row.collection_key) {
          out[String(row.collection_key).toLowerCase()] = row.payload_json;
        }
      }
      return out;
    } finally {
      client.release();
    }
  } catch (err) {
    console.warn('[Migrate] PostgreSQL read skipped:', err.message);
    return {};
  }
}

async function runMigration() {
  console.log('[Migrate] Connecting to MongoDB Atlas...');
  const db = await mongoClient.getDatabase();
  await db.command({ ping: 1 });
  console.log(`[Migrate] Connected to database: ${db.databaseName}`);

  await mongoStore.initMongoStore(true);

  const dataDir = paths.getDataDir();
  const jsonCollections = await readLocalJsonCollections(dataDir);
  const pgCollections = await readPostgresCollectionsIfConfigured();

  // Merge: PostgreSQL overrides local JSON if both have the same key
  const merged = { ...jsonCollections, ...pgCollections };
  const keys = Object.keys(merged);

  // 1. Write pre-migration backup
  const backupDir = path.resolve(__dirname, '..', '..', 'backups');
  fs.mkdirSync(backupDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const backupFile = path.join(backupDir, `pre-mongo-migration-${stamp}.json`);
  fs.writeFileSync(
    backupFile,
    JSON.stringify({ createdAt: new Date().toISOString(), dataDir, collections: merged }, null, 2),
    'utf8'
  );
  console.log(`[Migrate] Backup saved: ${backupFile} (${keys.length} source files)`);

  // 2. Non-destructive upsert into MongoDB Atlas (never deletes existing Atlas docs)
  const report = [];
  for (const key of keys) {
    const payload = merged[key];
    const colName = mongoStore.ARRAY_COLLECTIONS[key];

    if (colName && Array.isArray(payload)) {
      if (payload.length === 0) {
        report.push({ key, target: colName, upserted: 0, skipped: 'empty array' });
        continue;
      }
      const col = db.collection(colName);
      const ops = payload.map((item, idx) => {
        const clean = { ...(item || {}) };
        delete clean._id;
        const docKey = clean.id ? String(clean.id) : (clean.token ? String(clean.token) : `legacy_${idx}`);
        clean._rcKey = docKey;
        const filter = clean.id ? { $or: [{ _rcKey: docKey }, { id: clean.id }] } : { _rcKey: docKey };
        return {
          updateOne: {
            filter,
            update: { $setOnInsert: clean },
            upsert: true
          }
        };
      });
      const res = await col.bulkWrite(ops, { ordered: false });
      report.push({
        key,
        target: colName,
        sourceCount: payload.length,
        upsertedCount: res.upsertedCount || 0
      });
    } else if (payload !== null && payload !== undefined) {
      const res = await db.collection(mongoStore.OBJECT_COLLECTION).updateOne(
        { collection_key: key },
        { $setOnInsert: { collection_key: key, payload, updatedAt: new Date() } },
        { upsert: true }
      );
      report.push({
        key,
        target: mongoStore.OBJECT_COLLECTION,
        upsertedCount: res.upsertedCount || 0
      });
    }
  }

  console.log('[Migrate] Migration summary:');
  console.table(report);
  await mongoClient.closeMongoClient();
  return { ok: true, backupFile, report };
}

if (require.main === module) {
  runMigration()
    .then(() => {
      console.log('[Migrate] Completed safely.');
      process.exit(0);
    })
    .catch((err) => {
      console.error('[Migrate] Failed:', err.message);
      process.exit(1);
    });
}

module.exports = { runMigration };
