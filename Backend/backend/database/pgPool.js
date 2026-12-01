const { Pool } = require('pg');
const env = require('../config/env');
const paths = require('../config/paths');

let pool = null;

function getConnectionString() {
  return (process.env.DATABASE_URL || process.env.POSTGRES_URL || env.DATABASE_URL || env.POSTGRES_URL || '').trim();
}

function getPool() {
  const connStr = getConnectionString();
  if (!connStr) return null;
  if (!pool) {
    pool = new Pool({
      connectionString: connStr,
      ssl: { rejectUnauthorized: false },
      max: 10,
      idleTimeoutMillis: 30000,
      connectionTimeoutMillis: 5000
    });
  }
  return pool;
}

function getStorageStatus() {
  const connStr = getConnectionString();
  const isServerless = Boolean(process.env.VERCEL || process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.NOW_REGION);
  return {
    postgresConfigured: Boolean(connStr),
    storageMode: connStr ? 'postgresql' : (isServerless ? 'ephemeral-tmp-json' : 'local-appdata-json'),
    ephemeralWarning: !connStr && isServerless
      ? 'DATABASE_URL is not configured; serverless /tmp JSON storage is ephemeral across cold starts.'
      : null,
    dataDir: paths.getDataDir(),
    demoSeedDisabled: Boolean(env.RC_DISABLE_DEMO_SEED)
  };
}

async function testPostgresConnection() {
  const p = getPool();
  if (!p) {
    return { ok: false, configured: false, error: 'DATABASE_URL / POSTGRES_URL is not configured.' };
  }
  const client = await p.connect();
  try {
    const res = await client.query('SELECT NOW() AS server_time');
    return { ok: true, configured: true, serverTime: res.rows[0]?.server_time };
  } finally {
    client.release();
  }
}

module.exports = {
  getPool,
  getConnectionString,
  getStorageStatus,
  testPostgresConnection
};
