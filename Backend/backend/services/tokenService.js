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
  return process.env.JWT_SECRET || process.env.APP_SECRET_KEY || env.APP_SECRET_KEY || 'royal-cinema-secret-key-2026';
}

function signSessionToken(payload, ttlSeconds = 86400) {
  const now = Math.floor(Date.now() / 1000);
  const claims = {
    sub: payload.userId || payload.username || payload.email || 'user',
    userId: payload.userId || null,
    username: payload.username || null,
    email: payload.email || null,
    name: payload.name || null,
    role: payload.role,
    companyId: payload.companyId || null,
    iat: now,
    exp: now + ttlSeconds
  };
  const headerB64 = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payloadB64 = base64UrlEncode(JSON.stringify(claims));
  const data = `${headerB64}.${payloadB64}`;
  const sig = base64UrlEncode(crypto.createHmac('sha256', getSigningSecret()).update(data).digest());
  return { token: `${data}.${sig}`, exp: claims.exp };
}

function verifySessionToken(token) {
  if (!token || typeof token !== 'string') return null;
  if (revokedTokens.has(token)) return null;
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
  if (token) revokedTokens.add(token);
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

module.exports = {
  signSessionToken,
  verifySessionToken,
  revokeSessionToken,
  extractToken
};
