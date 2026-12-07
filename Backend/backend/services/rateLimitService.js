const buckets = new Map();
const WINDOW_MS = 60 * 1000;

function getClientIp(req) {
  const fwd = req?.headers?.['x-forwarded-for'] || req?.headers?.['x-real-ip'] || '';
  const first = String(fwd).split(',')[0].trim();
  return first || req?.socket?.remoteAddress || 'unknown';
}

function checkRateLimit(req, pathname) {
  const ip = getClientIp(req);
  const isAuthSensitive =
    pathname === '/api/auth/login' ||
    pathname === '/api/auth/register' ||
    pathname.startsWith('/api/auth/forgot-password/') ||
    pathname.startsWith('/api/auth/otp/');

  const scope = isAuthSensitive ? 'auth' : 'api';
  const limit = isAuthSensitive ? 20 : 180;
  const key = `${scope}:${ip}`;
  const now = Date.now();

  let entry = buckets.get(key);
  if (!entry || now - entry.windowStart >= WINDOW_MS) {
    entry = { count: 0, windowStart: now };
  }
  entry.count += 1;
  buckets.set(key, entry);

  // Opportunistic cleanup so memory stays bounded
  if (buckets.size > 2000) {
    for (const [k, v] of buckets.entries()) {
      if (now - v.windowStart >= WINDOW_MS) buckets.delete(k);
    }
  }

  const remaining = Math.max(0, limit - entry.count);
  const retryAfterSec = Math.max(1, Math.ceil((entry.windowStart + WINDOW_MS - now) / 1000));
  return {
    allowed: entry.count <= limit,
    scope,
    limit,
    remaining,
    retryAfterSec
  };
}

module.exports = {
  checkRateLimit,
  getClientIp
};
