const crypto = require('node:crypto');
const env = require('../config/env');

const revokedTokens = new Set();

function base64UrlEncode(input) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(String(input), 'utf8');
  return buf.toString('base64').replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

function base64UrlDecode(str) {
  const pad = str.length % 4 === 0 ? '' : '='.repeat(4 - (str.length % 4));
  const b64 = str.replace(/-/g, '+').replace(/_/g, '/') + pad;
  return Buffer.from(b64, 'base64').toString('utf8');
}

function getSigningSecret() {
  const s = process.env.JWT_SECRET || process.env.APP_SECRET_KEY || env.APP_SECRET_KEY;
  if (!s) throw new Error('[Security Guard] JWT/APP signing secret is not configured.');
  return s;
}

function signSessionToken(payload, ttlSeconds = 86400) {
  const nowMs = Date.now();
  const now = Math.floor(nowMs / 1000);
  const claims = {
    sub: payload.userId || payload.username || payload.email || 'user',
    userId: payload.userId || null,
    username: payload.username || null,
    email: payload.email || null,
    phone: payload.phone || null,
    name: payload.name || null,
    role: payload.role,
    companyId: payload.companyId || null,
    branchId: payload.branchId || null,
    tempPasswordPendingChange: Boolean(payload.tempPasswordPendingChange),
    iat: now,
    iatMs: nowMs,
    exp: now + ttlSeconds
  };
  const headerB64 = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payloadB64 = base64UrlEncode(JSON.stringify(claims));
  const data = `${headerB64}.${payloadB64}`;
  const sig = base64UrlEncode(crypto.createHmac('sha256', getSigningSecret()).update(data).digest());
  return { token: `${data}.${sig}`, exp: claims.exp };
}

function hashTokenForStore(token) {
  return crypto.createHash('sha256').update(String(token)).digest('hex');
}

function isTokenPersistedRevoked(token) {
  try {
    const db = require('../database/db');
    if (typeof db.getRevokedTokens !== 'function') return false;
    const h = hashTokenForStore(token);
    const nowSec = Math.floor(Date.now() / 1000);
    const list = db.getRevokedTokens() || [];
    return list.some(item => item && item.tokenHash === h && (!item.exp || item.exp > nowSec));
  } catch {
    return false;
  }
}

function verifySessionToken(token) {
  if (!token || typeof token !== 'string') return null;
  if (revokedTokens.has(token) || isTokenPersistedRevoked(token)) return null;
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  const [headerB64, payloadB64, sigB64] = parts;
  const data = `${headerB64}.${payloadB64}`;
  const expectedSig = base64UrlEncode(crypto.createHmac('sha256', getSigningSecret()).update(data).digest());

  const sigBuf = Buffer.from(sigB64, 'utf8');
  const expBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }

  try {
    const claims = JSON.parse(base64UrlDecode(payloadB64));
    const now = Math.floor(Date.now() / 1000);
    if (!claims.exp || claims.exp <= now) return null;
    return claims;
  } catch {
    return null;
  }
}

function revokeSessionToken(token) {
  if (!token) return;
  revokedTokens.add(token);
  try {
    const db = require('../database/db');
    if (typeof db.getRevokedTokens === 'function' && typeof db.saveRevokedTokens === 'function') {
      const nowSec = Math.floor(Date.now() / 1000);
      let exp = nowSec + 86400;
      try {
        const parts = String(token).split('.');
        if (parts.length === 3) {
          const claims = JSON.parse(base64UrlDecode(parts[1]));
          if (claims && claims.exp) exp = Number(claims.exp);
        }
      } catch {}
      const h = hashTokenForStore(token);
      const list = (db.getRevokedTokens() || []).filter(item => item && (!item.exp || item.exp > nowSec) && item.tokenHash !== h);
      list.unshift({ tokenHash: h, exp, revokedAt: new Date().toISOString() });
      db.saveRevokedTokens(list.slice(0, 500));
    }
  } catch {}
}

function extractToken(req) {
  if (!req || !req.headers) return null;
  const auth = req.headers.authorization || '';
  if (auth.startsWith('Bearer ')) {
    const t = auth.slice(7).trim();
    if (t && t !== 'null' && t !== 'undefined') return t;
  }
  const cookie = req.headers.cookie || '';
  const match = cookie.match(/(?:^|;\s*)rc_session=([^;]+)/);
  if (match && match[1]) return decodeURIComponent(match[1].trim());
  return null;
}

function signReceiptToken(orderData = {}) {
  const items = Array.isArray(orderData.items) ? orderData.items.map(i => ({
    n: String(i.n ?? i.name ?? 'Item').slice(0, 80),
    q: Math.max(1, Number(i.q ?? i.qty ?? 1)),
    p: Math.max(0, Number(i.p ?? i.price ?? 0))
  })) : [];
  const computedSub = Number(items.reduce((s, it) => s + (it.q * it.p), 0).toFixed(2));
  const sub = items.length > 0 ? computedSub : Number(Number(orderData.sub ?? orderData.subtotal ?? 0).toFixed(2));
  const cgst = Number(Number(orderData.cgst ?? (sub * 0.025)).toFixed(2));
  const sgst = Number(Number(orderData.sgst ?? (sub * 0.025)).toFixed(2));
  const tot = Number((sub + cgst + sgst).toFixed(2));
  const rawStatus = String(orderData.status ?? orderData.paymentStatus ?? 'PAID').trim().toUpperCase();
  const status = ['PAID', 'UNPAID', 'PARTIALLY PAID'].includes(rawStatus) ? rawStatus : 'PAID';

  const payload = {
    v: 1,
    id: String(orderData.id || orderData.orderId || 'CLP-0000').slice(0, 40),
    kot: String(orderData.kot || orderData.kotId || 'KOT #1051').slice(0, 30),
    dt: String(orderData.dt || orderData.date || '').slice(0, 20),
    tm: String(orderData.tm || orderData.time || '').slice(0, 20),
    cust: String(orderData.cust || orderData.customerName || 'Walk-in Guest').slice(0, 60),
    loc: String(orderData.loc || orderData.seatOrLocation || 'Counter Pickup').slice(0, 60),
    src: String(orderData.src || orderData.source || 'Counter POS').slice(0, 30),
    cashier: String(orderData.cashier || 'Sunita Mehta (Op #02)').slice(0, 50),
    mode: String(orderData.mode || orderData.paymentMode || 'Cash').slice(0, 30),
    status,
    sub,
    cgst,
    sgst,
    tot,
    items,
    iat: Math.floor(Date.now() / 1000)
  };
  const payloadB64 = base64UrlEncode(JSON.stringify(payload));
  const sig = base64UrlEncode(crypto.createHmac('sha256', getSigningSecret()).update('rcpt:' + payloadB64).digest());
  return `${payloadB64}.${sig}`;
}

function verifyReceiptToken(token) {
  if (!token || typeof token !== 'string') return null;
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payloadB64, sigB64] = parts;
  const expectedSig = base64UrlEncode(crypto.createHmac('sha256', getSigningSecret()).update('rcpt:' + payloadB64).digest());
  const sigBuf = Buffer.from(sigB64, 'utf8');
  const expBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    return JSON.parse(base64UrlDecode(payloadB64));
  } catch {
    return null;
  }
}

module.exports = {
  signSessionToken,
  verifySessionToken,
  revokeSessionToken,
  extractToken,
  signReceiptToken,
  verifyReceiptToken
};
