const path = require('node:path');
const mongoClient = require('./mongoClient');

const ARRAY_COLLECTIONS = {
  'companies.json': 'companies',
  'clients.json': 'clients',
  'subscriptions.json': 'subscriptions',
  'cancellation_requests.json': 'cancellation_requests',
  'users.json': 'users',
  'bookings.json': 'bookings',
  'demo_enquiries.json': 'demo_enquiries',
  'contact_enquiries.json': 'contact_enquiries',
  'tickets.json': 'tickets',
  'support_tickets.json': 'support_tickets',
  'support_attachments.json': 'support_attachments',
  'call_requests.json': 'call_requests',
  'invoices.json': 'invoices',
  'ebills.json': 'ebills',
  'releases.json': 'releases',
  'food_orders.json': 'food_orders',
  'food_products.json': 'food_products',
  'qr_seats.json': 'qr_seats',
  'food_payments.json': 'food_payments',
  'cinema_screens.json': 'cinema_screens',
  'cinema_movie_schedules.json': 'cinema_movie_schedules',
  'devices.json': 'devices',
  'device_approval_requests.json': 'device_approval_requests',
  'chat_messages.json': 'chat_messages',
  'notifications.json': 'notifications',
  'saas_website_ads.json': 'saas_website_ads',
  'saas_staff.json': 'saas_staff',
  'audit_logs.json': 'audit_logs',
  'offline_journal.json': 'offline_journal',
  'seat_leases.json': 'seat_leases',
  'email_otps.json': 'email_otps',
  'revoked_tokens.json': 'revoked_tokens',
  'legal_documents.json': 'legal_documents',
  'legal_consents.json': 'legal_consents',
  'legal_grievances.json': 'legal_grievances',
  'legal_compliance_matrix.json': 'legal_compliance_matrix'
};

const OBJECT_COLLECTION = 'erp_collections';

const memoryCache = new Map();
const pendingWrites = new Set();
let initPromise = null;
let initialized = false;
let indexesEnsured = false;
let lastInitError = null;
let lastLoadedAt = 0;

const CACHE_TTL_MS = process.env.VERCEL ? 0 : 3000;

function collectionKeyFromPath(filePath) {
  return path.basename(String(filePath || '')).toLowerCase();
}

function getDocKey(item, idx) {
  if (item && typeof item === 'object') {
    if (item.id !== undefined && item.id !== null && String(item.id).trim() !== '') return String(item.id);
    if (item.token !== undefined && item.token !== null && String(item.token).trim() !== '') return String(item.token);
    if (item._id !== undefined && item._id !== null) return String(item._id);
  }
  return `doc_${idx}`;
}

async function ensureCollectionsAndIndexes(db) {
  if (indexesEnsured) return;

  const existingCols = await db.listCollections({}, { nameOnly: true }).toArray();
  const existingSet = new Set(existingCols.map((c) => c.name));

  const requiredCols = [...new Set([...Object.values(ARRAY_COLLECTIONS), OBJECT_COLLECTION])];
  for (const colName of requiredCols) {
    if (!existingSet.has(colName)) {
      try {
        await db.createCollection(colName);
      } catch (err) {
        if (!String(err.message || '').includes('already exists')) {
          console.warn(`[MongoStore] createCollection(${colName}) warning:`, err.message);
        }
      }
    }
  }

  // Create safe lookup & uniqueness indexes
  await db.collection(OBJECT_COLLECTION).createIndex({ collection_key: 1 }, { unique: true });

  const idIndexed = [
    'companies', 'clients', 'subscriptions', 'cancellation_requests', 'users', 'bookings', 'demo_enquiries', 'contact_enquiries',
    'tickets', 'support_tickets', 'support_attachments', 'call_requests', 'invoices', 'ebills', 'releases',
    'food_orders', 'food_products', 'qr_seats', 'food_payments',
    'cinema_screens', 'cinema_movie_schedules', 'device_approval_requests', 'notifications',
    'saas_website_ads', 'saas_staff', 'audit_logs', 'offline_journal', 'seat_leases', 'revoked_tokens',
    'legal_documents', 'legal_consents', 'legal_grievances', 'legal_compliance_matrix'
  ];

  const indexJobs = [];
  for (const colName of idIndexed) {
    indexJobs.push(() => db.collection(colName).createIndex({ id: 1 }, { sparse: true }));
  }

  indexJobs.push(() => db.collection('users').createIndex({ email: 1 }, { sparse: true }));
  indexJobs.push(() => db.collection('users').createIndex({ phone: 1 }, { sparse: true }));
  indexJobs.push(() => db.collection('clients').createIndex({ companyId: 1 }, { sparse: true }));
  indexJobs.push(() => db.collection('clients').createIndex({ email: 1 }, { sparse: true }));
  indexJobs.push(() => db.collection('clients').createIndex({ phone: 1 }, { sparse: true }));
  indexJobs.push(() => db.collection('clients').createIndex({ createdAt: -1 }));
  indexJobs.push(() => db.collection('subscriptions').createIndex({ clientId: 1, createdAt: -1 }));
  indexJobs.push(() => db.collection('subscriptions').createIndex({ companyId: 1, createdAt: -1 }));
  indexJobs.push(() => db.collection('subscriptions').createIndex({ status: 1, createdAt: -1 }));
  indexJobs.push(() => db.collection('subscriptions').createIndex({ paymentId: 1 }, { sparse: true }));
  indexJobs.push(() => db.collection('subscriptions').createIndex({ idempotencyKey: 1 }, { sparse: true }));
  indexJobs.push(() => db.collection('cancellation_requests').createIndex({ clientId: 1, createdAt: -1 }));
  indexJobs.push(() => db.collection('cancellation_requests').createIndex({ companyId: 1, createdAt: -1 }));
  indexJobs.push(() => db.collection('cancellation_requests').createIndex({ subscriptionId: 1 }, { sparse: true }));
  indexJobs.push(() => db.collection('cancellation_requests').createIndex({ cancellationStatus: 1, createdAt: -1 }));
  indexJobs.push(() => db.collection('saas_staff').createIndex({ email: 1 }, { sparse: true }));
  indexJobs.push(() => db.collection('qr_seats').createIndex({ token: 1 }, { sparse: true }));
  indexJobs.push(() => db.collection('login_rate_limits').createIndex({ expiresAtDate: 1 }, { expireAfterSeconds: 0 }));
  indexJobs.push(() => db.collection('bookings').createIndex({ companyId: 1, createdAt: -1 }));
  indexJobs.push(() => db.collection('bookings').createIndex({ customerId: 1, createdAt: -1 }));
  indexJobs.push(() => db.collection('bookings').createIndex({ customerEmail: 1, createdAt: -1 }));
  indexJobs.push(() => db.collection('bookings').createIndex({ bookingRef: 1 }, { sparse: true }));
  indexJobs.push(() => db.collection('bookings').createIndex({ showId: 1, status: 1 }));
  indexJobs.push(() => db.collection('food_orders').createIndex({ companyId: 1, createdAt: -1 }));
  indexJobs.push(() => db.collection('food_products').createIndex({ companyId: 1, branchId: 1, active: 1, displayOrder: 1 }));
  indexJobs.push(() => db.collection('food_orders').createIndex({ customerId: 1, createdAt: -1 }));
  indexJobs.push(() => db.collection('food_orders').createIndex({ branchId: 1, kdsStatus: 1, createdAt: -1 }));
  indexJobs.push(() => db.collection('food_orders').createIndex({ idempotencyKey: 1 }, { sparse: true }));
  indexJobs.push(() => db.collection('food_payments').createIndex({ idempotencyKey: 1 }, { sparse: true }));
  indexJobs.push(() => db.collection('food_payments').createIndex({ orderId: 1 }, { sparse: true }));
  indexJobs.push(() => db.collection('seat_leases').createIndex({ showId: 1, seatId: 1 }));
  indexJobs.push(() => db.collection('seat_leases').createIndex({ expiresAt: 1 }));
  indexJobs.push(() => db.collection('audit_logs').createIndex({ createdAt: -1 }));
  indexJobs.push(() => db.collection('ebills').createIndex({ companyId: 1, invoiceNumber: 1 }));
  indexJobs.push(() => db.collection('email_otps').createIndex({ email: 1, purpose: 1 }));
  indexJobs.push(() => db.collection('email_otps').createIndex({ expiresAt: 1 }));
  indexJobs.push(() => db.collection('legal_documents').createIndex({ slug: 1 }, { unique: true, sparse: true }));
  indexJobs.push(() => db.collection('legal_consents').createIndex({ userId: 1, documentSlug: 1, createdAt: -1 }));
  indexJobs.push(() => db.collection('legal_grievances').createIndex({ referenceNumber: 1 }, { sparse: true }));
  indexJobs.push(() => db.collection('legal_grievances').createIndex({ userId: 1, createdAt: -1 }));

  // Limit concurrent index checks during cold starts.
  for (let i = 0; i < indexJobs.length; i += 6) {
    await Promise.all(indexJobs.slice(i, i + 6).map(job => job().catch(() => {})));
  }

  indexesEnsured = true;
}

function stripMongoId(doc) {
  if (!doc || typeof doc !== 'object') return doc;
  const copy = { ...doc };
  delete copy._id;
  delete copy._rcKey;
  return copy;
}

async function loadAllCollectionsFromMongo(db) {
  // Load array collections
  const entries = Object.entries(ARRAY_COLLECTIONS);
  await Promise.all(
    entries.map(async ([fileKey, colName]) => {
      const docs = await db.collection(colName).find({}).toArray();
      memoryCache.set(fileKey, docs.map(stripMongoId));
    })
  );

  // Load key-value object collections (e.g., notification_preferences.json, saas_website_content.json)
  const kvDocs = await db.collection(OBJECT_COLLECTION).find({}).toArray();
  for (const row of kvDocs) {
    if (row && row.collection_key) {
      memoryCache.set(row.collection_key, row.payload);
    }
  }
  lastLoadedAt = Date.now();
}

async function initMongoStore(forceRefresh = false) {
  if (initialized && !forceRefresh && Date.now() - lastLoadedAt < CACHE_TTL_MS && pendingWrites.size === 0) {
    return { enabled: true, initialized: true, databaseName: mongoClient.getMongoDbName() };
  }
  if (initPromise) return initPromise;

  initPromise = (async () => {
    try {
      await flushPendingWrites();
      const db = await mongoClient.getDatabase();
      await ensureCollectionsAndIndexes(db);
      await loadAllCollectionsFromMongo(db);
      initialized = true;
      lastInitError = null;
      return { enabled: true, initialized: true, databaseName: db.databaseName };
    } catch (err) {
      lastInitError = err.message;
      console.error('[MongoStore] Init error:', err.message);
      throw err;
    } finally {
      initPromise = null;
    }
  })();

  return initPromise;
}

function isMongoActive() {
  return Boolean(mongoClient.getMongoUri() && initialized);
}

function getCollection(filePath) {
  const key = collectionKeyFromPath(filePath);
  if (!memoryCache.has(key)) return null;
  return memoryCache.get(key);
}

async function persistCollectionToMongo(key, data) {
  const db = await mongoClient.getDatabase();
  const colName = ARRAY_COLLECTIONS[key];

  if (colName && Array.isArray(data)) {
    const col = db.collection(colName);
    const docs = data.map((item, idx) => {
      const clean = stripMongoId(item);
      const docKey = getDocKey(clean, idx);
      return {
        key: docKey,
        doc: { ...clean, _rcKey: docKey }
      };
    });

    if (docs.length > 0) {
      const ops = docs.map(({ key: docKey, doc }) => {
        const filter = doc.id ? { $or: [{ _rcKey: docKey }, { id: doc.id }] } : { _rcKey: docKey };
        return {
          replaceOne: {
            filter,
            replacement: doc,
            upsert: true
          }
        };
      });
      await col.bulkWrite(ops, { ordered: false });
      const activeKeys = docs.map((d) => d.key);
      await col.deleteMany({ _rcKey: { $exists: true, $nin: activeKeys } });
    } else {
      await col.deleteMany({});
    }
    return true;
  }

  await db.collection(OBJECT_COLLECTION).replaceOne(
    { collection_key: key },
    { collection_key: key, payload: data, updatedAt: new Date() },
    { upsert: true }
  );
  return true;
}

function saveCollection(filePath, data) {
  const key = collectionKeyFromPath(filePath);
  memoryCache.set(key, data);

  const p = persistCollectionToMongo(key, data).catch((err) => {
    console.error(`[MongoStore] Failed persisting ${key}:`, err.message);
    lastInitError = err.message;
  });

  pendingWrites.add(p);
  p.finally(() => pendingWrites.delete(p));
  return true;
}

async function getCollectionAsync(fileKeyOrPath) {
  await initMongoStore();
  return getCollection(fileKeyOrPath);
}

async function saveCollectionAsync(fileKeyOrPath, data) {
  const key = collectionKeyFromPath(fileKeyOrPath);
  await persistCollectionToMongo(key, data);
  memoryCache.set(key, data);
  return true;
}

async function insertBooking(booking) {
  const db = await mongoClient.getDatabase();
  await db.collection('bookings').insertOne({ ...booking, _rcKey: booking.id });
  const current = memoryCache.get('bookings.json') || [];
  memoryCache.set('bookings.json', [booking, ...current.filter(item => item.id !== booking.id)]);
}

async function updateBooking(booking, changes) {
  const filter = booking.id ? { id: booking.id } :
    booking.bookingReference ? { bookingReference: booking.bookingReference } :
    booking.bookingRef ? { bookingRef: booking.bookingRef } : null;
  if (!filter) throw new Error('Booking reference is missing.');
  const db = await mongoClient.getDatabase();
  const result = await db.collection('bookings').updateOne(filter, { $set: changes });
  if (!result.matchedCount) throw new Error('Booking not found.');
  const current = memoryCache.get('bookings.json') || [];
  const matches = item => Object.entries(filter).every(([key, value]) => item[key] === value);
  memoryCache.set('bookings.json', current.map(item => matches(item) ? { ...item, ...changes } : item));
  return { ...booking, ...changes };
}

async function flushPendingWrites() {
  if (pendingWrites.size === 0) return;
  await Promise.allSettled([...pendingWrites]);
}

function getStoreMeta() {
  return {
    initialized,
    indexesEnsured,
    lastInitError,
    cachedCollections: memoryCache.size,
    databaseName: mongoClient.getMongoDbName()
  };
}

const memRateLimits = new Map();

async function consumeLoginRateLimitSlot(key, windowMs, maxAttempts) {
  const now = Date.now();
  if (isMongoActive() && mongoClient.getMongoUri()) {
    try {
      const db = await mongoClient.getDatabase();
      const col = db.collection('login_rate_limits');
      await col.updateOne(
        { _id: key, expiresAt: { $lte: now } },
        { $set: { count: 0, firstAttemptAt: now, expiresAt: now + windowMs, expiresAtDate: new Date(now + windowMs) } }
      );
      const res = await col.findOneAndUpdate(
        { _id: key },
        {
          $inc: { count: 1 },
          $setOnInsert: { firstAttemptAt: now, expiresAt: now + windowMs, expiresAtDate: new Date(now + windowMs) }
        },
        { upsert: true, returnDocument: 'after' }
      );
      const doc = res?.value || res;
      const count = Number(doc?.count || 1);
      const expiresAt = Number(doc?.expiresAt || (now + windowMs));
      if (count > maxAttempts) {
        return { blocked: true, count, retryAfterSec: Math.max(1, Math.ceil((expiresAt - now) / 1000)) };
      }
      return { blocked: false, count, remaining: Math.max(0, maxAttempts - count) };
    } catch {}
  }
  const cur = memRateLimits.get(key);
  if (!cur || now >= cur.expiresAt) {
    memRateLimits.set(key, { count: 1, firstAttemptAt: now, expiresAt: now + windowMs });
    return { blocked: false, count: 1, remaining: Math.max(0, maxAttempts - 1) };
  }
  cur.count += 1;
  if (cur.count > maxAttempts) {
    return { blocked: true, count: cur.count, retryAfterSec: Math.max(1, Math.ceil((cur.expiresAt - now) / 1000)) };
  }
  return { blocked: false, count: cur.count, remaining: Math.max(0, maxAttempts - cur.count) };
}

async function clearLoginRateLimit(key) {
  memRateLimits.delete(key);
  if (isMongoActive() && mongoClient.getMongoUri()) {
    try {
      const db = await mongoClient.getDatabase();
      await db.collection('login_rate_limits').deleteOne({ _id: key });
    } catch {}
  }
}

async function consumeRecoveryCredentialAtomically({ collectionName, idField, targetId, expectedIssuedAt, memRecord }) {
  const now = Date.now();
  const usedAt = new Date(now).toISOString();
  // Synchronous atomic check-and-set on in-memory record BEFORE any await
  if (memRecord) {
    if (!memRecord.recoveryCredential) return false;
    if (memRecord.recoveryCredential.used) return false;
    if (now > Number(memRecord.recoveryCredential.expiresAt || 0)) return false;
    if (expectedIssuedAt && memRecord.recoveryCredential.issuedAt !== expectedIssuedAt) return false;
    memRecord.recoveryCredential.used = true;
    memRecord.recoveryCredential.usedAt = usedAt;
    memRecord.tempPasswordPendingChange = true;
  }
  if (isMongoActive() && mongoClient.getMongoUri()) {
    try {
      const db = await mongoClient.getDatabase();
      const existsInDb = await db.collection(collectionName).findOne({ [idField]: targetId }, { projection: { _id: 1 } });
      if (existsInDb) {
        const filter = {
          [idField]: targetId,
          'recoveryCredential.used': false,
          'recoveryCredential.expiresAt': { $gt: now }
        };
        if (expectedIssuedAt) {
          filter['recoveryCredential.issuedAt'] = expectedIssuedAt;
        }
        const res = await db.collection(collectionName).findOneAndUpdate(
          filter,
          {
            $set: {
              'recoveryCredential.used': true,
              'recoveryCredential.usedAt': usedAt,
              tempPasswordPendingChange: true
            }
          },
          { returnDocument: 'after' }
        );
        const doc = res?.value !== undefined ? res.value : res;
        return Boolean(doc);
      }
    } catch {
      return false;
    }
  }
  return Boolean(memRecord);
}

module.exports = {
  ARRAY_COLLECTIONS,
  OBJECT_COLLECTION,
  initMongoStore,
  isMongoActive,
  getCollection,
  saveCollection,
  getCollectionAsync,
  saveCollectionAsync,
  insertBooking,
  updateBooking,
  flushPendingWrites,
  getStoreMeta,
  consumeLoginRateLimitSlot,
  clearLoginRateLimit,
  consumeRecoveryCredentialAtomically
};
