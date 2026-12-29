const { MongoClient } = require('mongodb');
const env = require('../config/env');

const GLOBAL_CACHE_KEY = '__rcMongoClientState';

function getGlobalState() {
  if (!globalThis[GLOBAL_CACHE_KEY]) {
    globalThis[GLOBAL_CACHE_KEY] = {
      client: null,
      connectPromise: null
    };
  }
  return globalThis[GLOBAL_CACHE_KEY];
}

function normalizeMongoUri(rawUri) {
  const uri = String(rawUri || '').trim();
  if (!uri) return '';
  const schemeEnd = uri.indexOf('://');
  const lastAt = uri.lastIndexOf('@');
  if (schemeEnd === -1 || lastAt === -1 || lastAt <= schemeEnd + 3) {
    return uri;
  }
  const scheme = uri.slice(0, schemeEnd + 3);
  const userInfo = uri.slice(schemeEnd + 3, lastAt);
  const hostAndPath = uri.slice(lastAt + 1);
  const firstColon = userInfo.indexOf(':');
  if (firstColon === -1) return uri;
  const username = userInfo.slice(0, firstColon);
  const password = userInfo.slice(firstColon + 1);
  if (!/[@:/?#\[\]]/.test(password)) {
    return uri;
  }
  let decodedPass = password;
  try { decodedPass = decodeURIComponent(password); } catch (_) {}
  return `${scheme}${username}:${encodeURIComponent(decodedPass)}@${hostAndPath}`;
}

function getMongoUri() {
  return normalizeMongoUri(process.env.MONGODB_URI || env.MONGODB_URI || '');
}

function isTestRuntime() {
  return Boolean(process.env.NODE_TEST_CONTEXT) || String(process.env.NODE_ENV || '').toLowerCase() === 'test';
}

function getMongoDbName() {
  const explicit = String(process.env.MONGODB_DB_NAME || '').trim();
  if (explicit) {
    if (isTestRuntime() && explicit === 'royalcinema') {
      return `royalcinema_test_${process.pid}`;
    }
    return explicit;
  }
  if (isTestRuntime()) {
    return `royalcinema_test_${process.pid}`;
  }
  return String(env.MONGODB_DB_NAME || 'royalcinema').trim() || 'royalcinema';
}

async function getMongoClient() {
  const uri = getMongoUri();
  if (!uri) {
    throw new Error('MONGODB_URI environment variable is not configured.');
  }

  const state = getGlobalState();
  if (state.client) {
    return state.client;
  }

  if (!state.connectPromise) {
    const client = new MongoClient(uri, {
      maxPoolSize: 10,
      minPoolSize: 1,
      serverSelectionTimeoutMS: 8000,
      connectTimeoutMS: 8000,
      socketTimeoutMS: 30000
    });
    state.connectPromise = client
      .connect()
      .then((connected) => {
        state.client = connected;
        return connected;
      })
      .catch((err) => {
        state.connectPromise = null;
        state.client = null;
        throw err;
      });
  }

  return state.connectPromise;
}

async function getDatabase() {
  const client = await getMongoClient();
  return client.db(getMongoDbName());
}

async function testMongoConnection() {
  const uri = getMongoUri();
  if (!uri) {
    return { ok: false, configured: false, error: 'MONGODB_URI is not configured.' };
  }
  try {
    const db = await getDatabase();
    await db.command({ ping: 1 });
    return {
      ok: true,
      configured: true,
      databaseName: db.databaseName
    };
  } catch (err) {
    return {
      ok: false,
      configured: true,
      error: err.message
    };
  }
}

function getStorageStatus() {
  const uri = getMongoUri();
  const dbName = getMongoDbName();
  const isProd = process.env.NODE_ENV === 'production' || process.env.VERCEL_ENV === 'production';
  return {
    mongoConfigured: Boolean(uri),
    databaseName: dbName,
    storageMode: 'mongodb-atlas',
    ephemeralWarning: null,
    demoSeedDisabled: Boolean(env.RC_DISABLE_DEMO_SEED || isProd)
  };
}

async function closeMongoClient() {
  const state = getGlobalState();
  if (state.client) {
    try {
      await state.client.close();
    } finally {
      state.client = null;
      state.connectPromise = null;
    }
  }
}

module.exports = {
  getMongoUri,
  getMongoDbName,
  getMongoClient,
  getDatabase,
  testMongoConnection,
  getStorageStatus,
  closeMongoClient
};
