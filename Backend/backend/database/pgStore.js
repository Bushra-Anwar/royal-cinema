const fs = require('node:fs');
const path = require('node:path');
const pgPool = require('./pgPool');
const { PRESERVED_FOOD_PRODUCTS } = require('./foodCatalogSeed');

const memoryCache = new Map();
const pendingWrites = new Set();
let initPromise = null;
let initialized = false;
let migrationReady = false;
let lastInitError = null;

function collectionKeyFromPath(filePath) {
  return path.basename(String(filePath || '')).toLowerCase();
}

async function seedFoodProducts(client) {
  for (const p of PRESERVED_FOOD_PRODUCTS) {
    await client.query(
      `INSERT INTO food_products (id, name, category, price, stock, gst_rate, image_url, is_combo, combo_items_json, available)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10)
       ON CONFLICT (id) DO NOTHING`,
      [
        String(p.id),
        String(p.name || ''),
        String(p.category || 'GENERAL'),
        Number(p.price || 0),
        Number(p.stock ?? 0),
        5,
        String(p.image || ''),
        Boolean(p.isCombo || String(p.category || '').toUpperCase().includes('COMBO')),
        JSON.stringify(p.comboItems || null),
        true
      ]
    );
  }
}

async function mirrorRelationalCollection(client, key, data) {
  if (!Array.isArray(data)) return;
  if (key === 'companies.json') {
    for (const c of data) {
      if (!c || !c.id) continue;
      await client.query(
        `INSERT INTO companies (id, name, city, screens, admin_name, admin_username, admin_email, status)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
         ON CONFLICT (id) DO UPDATE SET name=EXCLUDED.name, city=EXCLUDED.city, screens=EXCLUDED.screens, status=EXCLUDED.status`,
        [c.id, c.name || 'Cinema', c.city || '', Number(c.screens || 1), c.adminName || '', c.adminUsername || c.adminEmail || c.id, c.adminEmail || c.id, c.status || 'active']
      );
      if (c.subscription) {
        const s = c.subscription;
        await client.query(
          `INSERT INTO subscriptions (company_id, plan_name, amount_paid, paid_date, valid_till, next_due_date, billing_cycle, payment_method, status)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
           ON CONFLICT (company_id) DO UPDATE SET plan_name=EXCLUDED.plan_name, amount_paid=EXCLUDED.amount_paid, valid_till=EXCLUDED.valid_till, status=EXCLUDED.status, updated_at=NOW()`,
          [c.id, s.planName || 'Starter', s.amountPaid || '', s.paidDate || '', s.validTill || '', s.nextDueDate || '', s.billingCycle || '', s.paymentMethod || '', s.status || 'Active']
        );
      }
      if (Array.isArray(c.branches)) {
        for (const b of c.branches) {
          if (!b || !b.id) continue;
          await client.query(
            `INSERT INTO branches (id, company_id, name, city, state, screens_count, status, plan_name, valid_till)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
             ON CONFLICT (id) DO UPDATE SET name=EXCLUDED.name, screens_count=EXCLUDED.screens_count, status=EXCLUDED.status, plan_name=EXCLUDED.plan_name, valid_till=EXCLUDED.valid_till`,
            [b.id, c.id, b.name || 'Branch', b.city || '', b.state || '', Number(b.screensCount || 1), b.status || 'active', b.subscription?.planName || '', b.subscription?.validTill || '']
          );
        }
      }
    }
  } else if (key === 'ebills.json') {
    for (const b of data) {
      if (!b || !b.id) continue;
      await client.query(
        `INSERT INTO ebills (id, company_id, bill_number, invoice_number, customer_name, mobile_number, billing_date, items_json, gst_rate, discount_type, discount_value, discount_amount, subtotal, taxable_amount, cgst, sgst, total_tax, grand_total, payment_status, paid_amount, balance_due, notes)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22)
         ON CONFLICT (id) DO UPDATE SET payment_status=EXCLUDED.payment_status, paid_amount=EXCLUDED.paid_amount, balance_due=EXCLUDED.balance_due`,
        [b.id, b.companyId || null, b.billNumber, b.invoiceNumber, b.customerName || 'Guest', b.mobileNumber || '', b.billingDate || '', JSON.stringify(b.items || []), Number(b.gstRate ?? 18), b.discountType || 'flat', Number(b.discountValue || 0), Number(b.discountAmount || 0), Number(b.subtotal || 0), Number(b.taxableAmount || 0), Number(b.cgst || 0), Number(b.sgst || 0), Number(b.totalTax || 0), Number(b.grandTotal || 0), b.paymentStatus || 'Paid', Number(b.paidAmount || 0), Number(b.balanceDue || 0), b.notes || '']
      );
    }
  }
}

async function initPostgresStore() {
  const pool = pgPool.getPool();
  if (!pool) return { enabled: false, initialized: false };
  if (initialized) return { enabled: true, initialized: true, migrationReady };
  if (initPromise) return initPromise;

  initPromise = (async () => {
    const client = await pool.connect();
    try {
      const schemaSql = fs.readFileSync(path.join(__dirname, 'schema.sql'), 'utf8');
      await client.query(schemaSql);
      await seedFoodProducts(client);
      const res = await client.query('SELECT collection_key, payload_json FROM erp_collections');
      memoryCache.clear();
      for (const row of res.rows) {
        memoryCache.set(row.collection_key, row.payload_json);
      }
      initialized = true;
      migrationReady = true;
      lastInitError = null;
      return { enabled: true, initialized: true, migrationReady: true };
    } catch (err) {
      lastInitError = err.message;
      console.error('[PGStore] Init error:', err.message);
      return { enabled: true, initialized: false, migrationReady: false, error: err.message };
    } finally {
      client.release();
      initPromise = null;
    }
  })();

  return initPromise;
}

function isPostgresActive() {
  return Boolean(pgPool.getPool() && initialized);
}

function getCollection(filePath) {
  const key = collectionKeyFromPath(filePath);
  if (!memoryCache.has(key)) return null;
  return memoryCache.get(key);
}

function saveCollection(filePath, data) {
  const pool = pgPool.getPool();
  if (!pool) return false;
  const key = collectionKeyFromPath(filePath);
  memoryCache.set(key, data);

  const p = (async () => {
    const client = await pool.connect();
    try {
      await client.query('BEGIN');
      await client.query(
        `INSERT INTO erp_collections (collection_key, payload_json, updated_at)
         VALUES ($1, $2::jsonb, NOW())
         ON CONFLICT (collection_key) DO UPDATE SET payload_json = EXCLUDED.payload_json, updated_at = NOW()`,
        [key, JSON.stringify(data)]
      );
      await mirrorRelationalCollection(client, key, data);
      await client.query('COMMIT');
    } catch (err) {
      await client.query('ROLLBACK').catch(() => {});
      console.error(`[PGStore] Failed persisting ${key}:`, err.message);
    } finally {
      client.release();
    }
  })();

  pendingWrites.add(p);
  p.finally(() => pendingWrites.delete(p));
  return true;
}

async function flushPendingWrites() {
  if (pendingWrites.size === 0) return;
  await Promise.allSettled([...pendingWrites]);
}

function getStoreMeta() {
  return {
    initialized,
    migrationReady,
    lastInitError,
    cachedCollections: memoryCache.size
  };
}

module.exports = {
  initPostgresStore,
  isPostgresActive,
  getCollection,
  saveCollection,
  flushPendingWrites,
  getStoreMeta
};
