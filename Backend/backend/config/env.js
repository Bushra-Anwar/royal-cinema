const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

// Root directory is resources/app
const ROOT_DIR = path.resolve(__dirname, '..', '..');
const FRONTEND_DIR = fs.existsSync(path.resolve(ROOT_DIR, '..', 'Frontend'))
  ? path.resolve(ROOT_DIR, '..', 'Frontend')
  : (fs.existsSync(path.resolve(ROOT_DIR, 'Frontend'))
    ? path.resolve(ROOT_DIR, 'Frontend')
    : ROOT_DIR);

function loadEnv() {
  if (String(process.env.RC_IGNORE_DOTENV || '').trim() === '1') {
    return {};
  }
  const candidates = [
    path.join(ROOT_DIR, '..', '.env'),
    path.join(ROOT_DIR, '..', '.env.local'),
    path.join(ROOT_DIR, '.env'),
    path.join(ROOT_DIR, '.env.local'),
    path.join(process.cwd(), '.env'),
    path.join(process.cwd(), '.env.local')
  ];
  const env = {};
  for (const envPath of candidates) {
    try {
      const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith('#')) continue;
        const eqIdx = trimmed.indexOf('=');
        if (eqIdx === -1) continue;
        const key = trimmed.slice(0, eqIdx).trim();
        let val = trimmed.slice(eqIdx + 1).trim();
        if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
          val = val.slice(1, -1);
        }
        env[key] = val;
      }
    } catch {
      // Optional .env path
    }
  }
  return env;
}

const ENV = loadEnv();
const IS_PROD_RUNTIME = String(process.env.NODE_ENV || '').toLowerCase() === 'production' || Boolean(process.env.VERCEL);
const RESOLVED_APP_SECRET = String(process.env.APP_SECRET_KEY || ENV.APP_SECRET_KEY || '').trim() || (IS_PROD_RUNTIME ? '' : crypto.randomBytes(32).toString('hex'));
const RESOLVED_QR_SECRET = String(process.env.QR_PICKUP_SECRET || ENV.QR_PICKUP_SECRET || '').trim() || (IS_PROD_RUNTIME ? '' : crypto.randomBytes(32).toString('hex'));
const RESOLVED_SA_HASH = String(process.env.SUPER_ADMIN_PASSWORD_HASH || ENV.SUPER_ADMIN_PASSWORD_HASH || '').trim();
const RESOLVED_SA_SALT = String(process.env.SUPER_ADMIN_PASSWORD_SALT || ENV.SUPER_ADMIN_PASSWORD_SALT || '').trim();
const RAW_SA_PASS = String(process.env.SUPER_ADMIN_PASSWORD || ENV.SUPER_ADMIN_PASSWORD || '').trim();
const RESOLVED_ADMIN_PASS = String(process.env.ADMIN_PASSWORD || ENV.ADMIN_PASSWORD || '').trim();

let SA_HASH = RESOLVED_SA_HASH;
let SA_SALT = RESOLVED_SA_SALT;
if ((!SA_HASH || !SA_SALT) && RAW_SA_PASS) {
  SA_SALT = crypto.randomBytes(16).toString('hex');
  SA_HASH = crypto.scryptSync(RAW_SA_PASS, SA_SALT, 64).toString('hex');
}

if (IS_PROD_RUNTIME && (!RESOLVED_APP_SECRET || RESOLVED_APP_SECRET.length < 16 || !RESOLVED_QR_SECRET || RESOLVED_QR_SECRET.length < 16 || RESOLVED_QR_SECRET === RESOLVED_APP_SECRET || !SA_HASH || !SA_SALT)) {
  throw new Error('[Security Guard] Missing or invalid required production authentication secrets (APP_SECRET_KEY, independent QR_PICKUP_SECRET, SUPER_ADMIN_PASSWORD_HASH/SALT). Refusing to start.');
}

module.exports = {
  PORT: process.env.PORT || ENV.PORT || 3000,
  APP_NAME: process.env.APP_NAME || ENV.APP_NAME || 'Royal Cinema',
  APP_URL: process.env.APP_URL || ENV.APP_URL || 'https://royalcinema.in',
  FRONTEND_URL: process.env.FRONTEND_URL || ENV.FRONTEND_URL || 'https://royalcinema.in',
  API_BASE_URL: process.env.API_BASE_URL || ENV.API_BASE_URL || 'https://api.royalcinema.in',
  CORS_ORIGIN: process.env.CORS_ORIGIN || ENV.CORS_ORIGIN || 'https://royalcinema.in',
  SUPER_ADMIN_USERNAME: String(process.env.SUPER_ADMIN_USERNAME || ENV.SUPER_ADMIN_USERNAME || '').trim(),
  SUPER_ADMIN_EMAIL: String(process.env.SUPER_ADMIN_EMAIL || ENV.SUPER_ADMIN_EMAIL || '').trim().toLowerCase(),
  SUPER_ADMIN_PASSWORD_HASH: SA_HASH,
  SUPER_ADMIN_PASSWORD_SALT: SA_SALT,
  ADMIN_USERNAME: String(process.env.ADMIN_USERNAME || ENV.ADMIN_USERNAME || '').trim(),
  ADMIN_EMAIL: String(process.env.ADMIN_EMAIL || ENV.ADMIN_EMAIL || '').trim().toLowerCase(),
  ADMIN_PASSWORD: RESOLVED_ADMIN_PASS,
  APP_SECRET_KEY: RESOLVED_APP_SECRET,
  QR_PICKUP_SECRET: RESOLVED_QR_SECRET,
  APP_BASE_URL: process.env.APP_BASE_URL || ENV.APP_BASE_URL || 'http://localhost:3000',
  RC_DISABLE_DEMO_SEED: String(process.env.RC_DISABLE_DEMO_SEED || ENV.RC_DISABLE_DEMO_SEED || '').toLowerCase() === 'true',
  MONGODB_URI: process.env.MONGODB_URI || ENV.MONGODB_URI || '',
  MONGODB_DB_NAME: process.env.MONGODB_DB_NAME || ENV.MONGODB_DB_NAME || 'royalcinema',
  DATABASE_URL: process.env.DATABASE_URL || ENV.DATABASE_URL || '',
  POSTGRES_URL: process.env.POSTGRES_URL || ENV.POSTGRES_URL || '',
  RAZORPAY_KEY_ID: process.env.RAZORPAY_KEY_ID || ENV.RAZORPAY_KEY_ID || '',
  RAZORPAY_KEY_SECRET: process.env.RAZORPAY_KEY_SECRET || ENV.RAZORPAY_KEY_SECRET || '',
  RAZORPAY_WEBHOOK_SECRET: process.env.RAZORPAY_WEBHOOK_SECRET || ENV.RAZORPAY_WEBHOOK_SECRET || '',
  GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID || ENV.GOOGLE_CLIENT_ID || '',
  GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET || ENV.GOOGLE_CLIENT_SECRET || '',
  GOOGLE_REDIRECT_URI: process.env.GOOGLE_REDIRECT_URI || ENV.GOOGLE_REDIRECT_URI || '',
  MICROSOFT_CLIENT_ID: process.env.MICROSOFT_CLIENT_ID || ENV.MICROSOFT_CLIENT_ID || '',
  MICROSOFT_CLIENT_SECRET: process.env.MICROSOFT_CLIENT_SECRET || ENV.MICROSOFT_CLIENT_SECRET || '',
  MICROSOFT_TENANT_ID: process.env.MICROSOFT_TENANT_ID || ENV.MICROSOFT_TENANT_ID || 'common',
  MICROSOFT_REDIRECT_URI: process.env.MICROSOFT_REDIRECT_URI || ENV.MICROSOFT_REDIRECT_URI || '',
  GMAIL_USER: process.env.GMAIL_USER || ENV.GMAIL_USER || '',
  GMAIL_APP_PASSWORD: process.env.GMAIL_APP_PASSWORD || ENV.GMAIL_APP_PASSWORD || '',
  MAIL_FROM: process.env.MAIL_FROM || ENV.MAIL_FROM || process.env.GMAIL_USER || ENV.GMAIL_USER || '',
  TMDB_API_KEY: String(process.env.TMDB_API_KEY || ENV.TMDB_API_KEY || '').trim(),
  TMDB_READ_ACCESS_TOKEN: String(process.env.TMDB_READ_ACCESS_TOKEN || ENV.TMDB_READ_ACCESS_TOKEN || '').trim(),
  ROOT_DIR,
  FRONTEND_DIR,
  reloadEnv: loadEnv
};
