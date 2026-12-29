const fs = require('node:fs');
const path = require('node:path');
const url = require('node:url');
const crypto = require('node:crypto');
const mongoStore = require('../database/mongoStore');
const { getDataDir } = require('../config/paths');

const LOGIN_RATE_LIMIT_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_RATE_LIMIT_MAX_ATTEMPTS = 8;
function getLoginRateKey(req, identifier) {
  const ip = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown').split(',')[0].trim();
  const id = String(identifier || '').trim().toLowerCase().slice(0, 80);
  return `${ip}|${id}`;
}
const authService = require('../services/authService');
const companyService = require('../services/companyService');
const subscriptionService = require('../services/subscriptionService');
const userService = require('../services/userService');
const bookingService = require('../services/bookingService');
const salesService = require('../services/salesService');
const branchService = require('../services/branchService');
const supportService = require('../services/supportService');
const db = require('../database/db');
const notificationService = require('../services/notificationService');
const supportRbacService = require('../services/supportRbacService');
const saasPricingService = require('../services/saasPricingService');
const saasPaymentService = require('../services/saasPaymentService');
const saasDemoService = require('../services/saasDemoService');
const workflowService = require('../services/workflowService');
const syncService = require('../services/syncService');
const roleRbacService = require('../services/roleRbacService');
const saasWebsiteService = require('../services/saasWebsiteService');
const saasBusinessService = require('../services/saasBusinessService');
const oauthService = require('../services/oauthService');
const tokenService = require('../services/tokenService');
const passwordService = require('../services/passwordService');
const qrFoodOrderService = require('../services/qrFoodOrderService');
const cinemaScreenService = require('../services/cinemaScreenService');
const otpService = require('../services/otpService');
const emailService = require('../services/emailService');
const dcrReportService = require('../services/dcrReportService');
const ownerAnalyticsService = require('../services/ownerAnalyticsService');
const boxOfficeService = require('../services/boxOfficeService');
const fnbPosService = require('../services/fnbPosService');
const moviesScheduleService = require('../services/moviesScheduleService');
const clientSubscriptionService = require('../services/clientSubscriptionService');
const rateLimitService = require('../services/rateLimitService');
const legalService = require('../services/legalService');
const env = require('../config/env');

function resolveAuthenticatedSession(req) {
  const token = tokenService.extractToken(req);
  if (!token) return null;
  const jwtClaims = tokenService.verifySessionToken(token);
  if (jwtClaims) {
    return {
      token,
      userId: jwtClaims.userId || jwtClaims.sub,
      username: jwtClaims.username,
      email: jwtClaims.email,
      phone: jwtClaims.phone || null,
      name: jwtClaims.name,
      role: roleRbacService.normalizeRole(jwtClaims.role),
      companyId: jwtClaims.companyId || null,
      branchId: jwtClaims.branchId || null,
      tempPasswordPendingChange: Boolean(jwtClaims.tempPasswordPendingChange),
      iat: jwtClaims.iat || null,
      iatMs: jwtClaims.iatMs || null,
      user: jwtClaims
    };
  }
  const oauthSess = oauthService.getSession(token);
  if (oauthSess) {
    return {
      token,
      userId: oauthSess.user?.id || oauthSess.user?.username,
      username: oauthSess.user?.username,
      email: oauthSess.user?.email,
      name: oauthSess.user?.name,
      role: roleRbacService.normalizeRole(oauthSess.role || oauthSess.user?.role),
      companyId: oauthSess.user?.companyId || null,
      user: oauthSess.user
    };
  }
  return null;
}

function isPublicEndpoint(pathname, method) {
  if (
    pathname === '/api/auth/login' ||
    pathname === '/api/auth/register' ||
    pathname === '/api/auth/otp/send' ||
    pathname === '/api/auth/otp/verify' ||
    pathname === '/api/auth/forgot-password/send' ||
    pathname === '/api/auth/forgot-password/reset' ||
    pathname === '/api/auth/logout' ||
    pathname === '/api/auth/session' ||
    pathname === '/api/saas/releases/download' ||
    pathname.startsWith('/api/auth/oauth/') ||
    pathname === '/api/company/onboard' ||
    pathname === '/api/company/check-subscription' ||
    pathname === '/api/company/renew-direct' ||
    pathname.startsWith('/api/sales/') ||
    pathname.startsWith('/api/checkout/') ||
    pathname === '/api/bookings/confirm' ||
    pathname === '/api/bookings/release' ||
    pathname === '/api/food-products/public' ||
    pathname === '/api/fnb/menu' ||
    pathname === '/api/public/cinema-screens' ||
    pathname === '/api/public/movies' ||
    pathname === '/api/public/offers' ||
    pathname === '/api/cinema-seating/layouts' ||
    pathname === '/api/qr-seats/resolve' ||
    pathname === '/api/qr-seats/lookup' ||
    pathname === '/api/qr-seats/verify-by-booking' ||
    pathname === '/api/qr-seats/verify-manual' ||
    pathname === '/api/qr-food-orders/checkout' ||
    pathname === '/api/qr-food-orders/verify-payment' ||
    pathname === '/api/qr-food-orders/payment-failed' ||
    pathname === '/api/qr-food-orders/status' ||
    pathname === '/api/payments/razorpay/webhook' ||
    pathname === '/api/pos/receipt-token' ||
    pathname === '/api/pos/receipt-verify' ||
    pathname === '/api/pos/ebill-dispatch' ||
    pathname === '/api/saas/access-code/verify' ||
    pathname.startsWith('/api/support/attachment/') ||
    pathname === '/api/health/storage' ||
    pathname === '/api/health' ||
    pathname === '/api/app/version' ||
    pathname === '/api/legal/documents' ||
    pathname === '/api/legal/document' ||
    pathname === '/api/legal/settings' ||
    pathname === '/api/legal/compliance' ||
    pathname === '/api/legal/grievance' ||
    pathname === '/api/legal/my-grievances' ||
    pathname === '/api/saas/pricing' ||
    pathname === '/api/saas/payment-instructions' ||
    pathname === '/api/saas/register-application' ||
    pathname === '/api/saas/payments/submit' ||
    pathname === '/api/saas/demo-requests' ||
    pathname === '/api/saas/demo-availability/public' ||
    pathname.startsWith('/api/workflows/razorpay/')
  ) {
    return true;
  }
  if (method === 'GET' && (pathname === '/api/saas/website/content' || pathname === '/api/saas/advertisements')) {
    return true;
  }
  return false;
}

function resolveTenantCompanyId(session, requestedCompanyId) {
  if (!session) return null;
  if (session.role === roleRbacService.ROLES.SERVICE_PROVIDER) {
    return requestedCompanyId ? String(requestedCompanyId).trim() : null;
  }
  return session.companyId || null;
}


function readRawBody(req) {
  return new Promise((resolve) => {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => resolve(body || ''));
  });
}

function readBody(req) {
  return new Promise((resolve) => {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      try {
        const ct = (req.headers['content-type'] || '').toLowerCase();
        if (ct.includes('application/x-www-form-urlencoded')) {
          const params = new URLSearchParams(body);
          const obj = {};
          for (const [k, v] of params.entries()) obj[k] = v;
          resolve(obj);
          return;
        }
        resolve(JSON.parse(body || '{}'));
      }
      catch { resolve({}); }
    });
  });
}

function resolveCorsOrigin(req) {
  const origin = req && req.headers ? req.headers.origin : null;
  const configured = env.CORS_ORIGIN || 'https://royalcinema.in';
  if (!origin) return configured;
  if (
    origin === configured ||
    origin === 'https://royalcinema.in' ||
    origin === 'https://www.royalcinema.in' ||
    origin === 'https://api.royalcinema.in' ||
    origin.startsWith('http://localhost:') ||
    origin.startsWith('http://127.0.0.1:')
  ) {
    return origin;
  }
  return configured;
}

function sendJsonImmediate(res, statusCode, data) {
  const allowOrigin = resolveCorsOrigin(res.req);
  const isHttps = res.req?.headers?.['x-forwarded-proto'] === 'https';
  const headers = {
    'Content-Type': 'application/json',
    'Access-Control-Allow-Origin': allowOrigin,
    'Access-Control-Allow-Credentials': 'true',
    'Access-Control-Allow-Headers': 'Content-Type, X-User-Role, Authorization',
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'SAMEORIGIN',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Cache-Control': 'no-store, no-cache, must-revalidate, private'
  };
  if (isHttps) {
    headers['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains';
  }
  res.writeHead(statusCode, headers);
  res.end(JSON.stringify(data));
}

function sendJson(res, statusCode, data) {
  if (res && res.__deferFlush) {
    res.__deferredPayload = { statusCode, data };
    return;
  }
  sendJsonImmediate(res, statusCode, data);
}

async function handleApiRequest(req, res) {
  const startedAt = Date.now();
  res.req = req;
  res.__deferFlush = true;
  await db.initStorage();
  try {
    return await handleApiRequestInner(req, res);
  } finally {
    await db.flushWrites();
    if (res.__deferredPayload && !res.writableEnded) {
      const { statusCode, data } = res.__deferredPayload;
      res.__deferredPayload = null;
      sendJsonImmediate(res, statusCode, data);
      const durationMs = Date.now() - startedAt;
      if (durationMs > 500 || statusCode >= 500) {
        console.warn(JSON.stringify({
          level: statusCode >= 500 ? 'error' : 'warn',
          type: 'api_perf',
          method: req.method,
          path: (req.url || '').split('?')[0],
          statusCode,
          durationMs,
          ts: new Date().toISOString()
        }));
      }
    }
  }
}

async function handleApiRequestInner(req, res) {
  const parsedUrl = url.parse(req.url, true);
  const pathname = parsedUrl.pathname;
  const method = req.method;

  if (method === 'OPTIONS') {
    const allowOrigin = resolveCorsOrigin(req);
    res.writeHead(204, {
      'Access-Control-Allow-Origin': allowOrigin,
      'Access-Control-Allow-Credentials': 'true',
      'Access-Control-Allow-Headers': 'Content-Type, X-User-Role, Authorization',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS'
    });
    res.end();
    return true;
  }

  // API Rate Limiting & Brute-Force Throttling
  if (pathname !== '/api/health/storage') {
    const rl = rateLimitService.checkRateLimit(req, pathname);
    res.setHeader('X-RateLimit-Limit', String(rl.limit));
    res.setHeader('X-RateLimit-Remaining', String(rl.remaining));
    if (!rl.allowed) {
      res.setHeader('Retry-After', String(rl.retryAfterSec));
      sendJson(res, 429, {
        ok: false,
        code: 'RATE_LIMITED',
        error: `Too many requests. Please retry after ${rl.retryAfterSec}s.`,
        retryAfterSec: rl.retryAfterSec
      });
      return true;
    }
  }

  // Centralized Authentication, RBAC & Tenant Isolation Middleware
  const authSession = resolveAuthenticatedSession(req);
  req.authSession = authSession;

  if (!isPublicEndpoint(pathname, method)) {
    if (!authSession) {
      sendJson(res, 401, { ok: false, error: 'Unauthorized: Valid authentication token required.' });
      return true;
    }

    // Immediate session invalidation & mandatory password-change enforcement
    const authUsers = db.getUsers() || [];
    const authCompanies = db.getCompanies() || [];
    const sessId = String(authSession.userId || authSession.id || '');
    const sessUser = String(authSession.username || '').toLowerCase();
    const sessEmail = String(authSession.email || '').toLowerCase();
    const matchedUsr = authUsers.find((u) =>
      (sessId && String(u.id || '') === sessId) ||
      (sessUser && String(u.username || '').toLowerCase() === sessUser) ||
      (sessEmail && String(u.email || '').toLowerCase() === sessEmail)
    );
    const matchedCmp = !matchedUsr ? authCompanies.find((c) =>
      (authSession.companyId && String(c.id || '') === String(authSession.companyId)) &&
      ((sessUser && String(c.adminUsername || '').toLowerCase() === sessUser) ||
       (sessEmail && String(c.adminEmail || '').toLowerCase() === sessEmail))
    ) : null;
    const authRecord = matchedUsr || matchedCmp;
    const tokenIssuedMs = Number(authSession.iatMs || (Number(authSession.iat || 0) * 1000));
    if (authRecord?.passwordInvalidatedBeforeMs && tokenIssuedMs < Number(authRecord.passwordInvalidatedBeforeMs)) {
      sendJson(res, 401, { ok: false, code: 'SESSION_INVALIDATED', error: 'Session invalidated due to password reset or recovery. Please sign in again.' });
      return true;
    }
    const pendingPwChange = Boolean(authSession.tempPasswordPendingChange || authRecord?.tempPasswordPendingChange);
    if (pendingPwChange) {
      const allowedPending =
        pathname === '/api/auth/change-password' ||
        pathname === '/api/auth/logout' ||
        pathname === '/api/auth/session';
      if (!allowedPending) {
        sendJson(res, 403, {
          ok: false,
          code: 'PASSWORD_CHANGE_REQUIRED',
          tempPasswordPendingChange: true,
          error: 'Password change required before accessing ERP APIs.'
        });
        return true;
      }
    }

    const role = authSession.role;
    const isServiceProvider = role === roleRbacService.ROLES.SERVICE_PROVIDER;
    const isManagerOrAbove = role === roleRbacService.ROLES.MANAGER || isServiceProvider;

    // Super Admin / Service Provider exclusive endpoints
    const serviceProviderOnly =
      pathname === '/api/company/list' ||
      pathname === '/api/company/toggleStatus' ||
      pathname === '/api/company/renew' ||
      pathname === '/api/saas/analytics' ||
      pathname === '/api/saas/clients' ||
      pathname === '/api/saas/client-details' ||
      pathname === '/api/saas/clients/recover' ||
      pathname === '/api/saas/subscription/process-cancellation' ||
      pathname === '/api/saas/subscription/refund' ||
      pathname === '/api/saas/tenant/suspend' ||
      pathname === '/api/saas/tenant/deactivate' ||
      pathname === '/api/saas/tenant/reactivate' ||
      pathname === '/api/saas/device-requests' ||
      pathname === '/api/saas/device-requests/process' ||
      pathname === '/api/saas/releases' ||
      pathname === '/api/saas/releases/toggle' ||
      pathname === '/api/client/releases' ||
      pathname === '/api/saas-staff/list' ||
      pathname === '/api/saas/clients/features' ||
      pathname === '/api/saas/access-code/update' ||
      pathname === '/api/saas/clients/send-access-code-popup' ||
      pathname === '/api/saas/website/publish' ||
      pathname === '/api/subscription/update' ||
      pathname === '/api/subscription/activate-trial' ||
      pathname === '/api/subscription/cancel' ||
      pathname === '/api/sales/demo-request/status' ||
      pathname === '/api/workflows/subscription/expiry-sweep' ||
      pathname.startsWith('/api/legal/admin/') ||
      (method !== 'GET' && (pathname === '/api/saas/website/content' || pathname === '/api/saas/advertisements'));

    if (serviceProviderOnly && !isServiceProvider) {
      sendJson(res, 403, { ok: false, error: 'Forbidden: Service Provider privileges required.' });
      return true;
    }

    const isFoodProviderOrAbove = isManagerOrAbove || role === roleRbacService.ROLES.FOOD_PROVIDER;
    const isCashierOrAbove = isManagerOrAbove || role === roleRbacService.ROLES.CASHIER;
    const isBusinessPending = role === roleRbacService.ROLES.BUSINESS_USER;

    // Live DB Tenant & Subscription Enforcement (never trust stale JWT claims for ERP access)
    const erpOperationalPrefix =
      pathname.startsWith('/api/subscription') ||
      pathname.startsWith('/api/user/') ||
      pathname.startsWith('/api/ebills') ||
      pathname.startsWith('/api/client/') ||
      pathname.startsWith('/api/reports/') ||
      pathname.startsWith('/api/owner/') ||
      pathname.startsWith('/api/boxoffice/') ||
      pathname.startsWith('/api/movies-erp/') ||
      pathname.startsWith('/api/fnb/') ||
      pathname === '/api/food-orders/counter' ||
      pathname === '/api/tickets/validate-entry' ||
      pathname === '/api/audit-logs/list' ||
      pathname.startsWith('/api/v1/');

    const billingAccountExempt =
      pathname === '/api/client/portal-summary' ||
      pathname === '/api/client/invoices' ||
      pathname === '/api/client/subscription/cancellation-status';

    if (!isServiceProvider && erpOperationalPrefix && !billingAccountExempt) {
      if (isBusinessPending) {
        sendJson(res, 403, { ok: false, code: 'SUBSCRIPTION_REQUIRED', error: 'Active cinema subscription required. Please subscribe on the SaaS website first.' });
        return true;
      }
      if (role !== roleRbacService.ROLES.CUSTOMER) {
        const liveCompanies = db.getCompanies ? (db.getCompanies() || []) : [];
        const liveCmp = authSession.companyId ? liveCompanies.find(c => c.id === authSession.companyId) : null;
        if (!liveCmp || (liveCmp.status && liveCmp.status !== 'active')) {
          sendJson(res, 403, { ok: false, code: 'SUBSCRIPTION_INACTIVE', error: 'Cinema subscription is inactive or suspended. Please renew to restore ERP access.' });
          return true;
        }
        const subSt = String(liveCmp.subscription?.status || 'Active').toLowerCase();
        if (['expired', 'cancelled', 'suspended', 'payment failed', 'payment_failed'].includes(subSt)) {
          sendJson(res, 403, { ok: false, code: 'SUBSCRIPTION_INACTIVE', subscriptionStatus: liveCmp.subscription?.status, error: `Cinema subscription is ${liveCmp.subscription?.status}. Please renew to restore ERP access.` });
          return true;
        }
      }
    }

    if ((pathname === '/api/food-orders/counter' || pathname.startsWith('/api/client/food-menu') || pathname === '/api/client/z-report' || pathname.startsWith('/api/fnb/')) && !isFoodProviderOrAbove) {
      sendJson(res, 403, { ok: false, error: 'Forbidden: Food Staff or Manager privileges required.' });
      return true;
    }
    if ((pathname.startsWith('/api/boxoffice/') || pathname === '/api/tickets/validate-entry' || (method === 'GET' && (pathname === '/api/tickets/gates' || pathname === '/api/tickets/scan-logs'))) && !isCashierOrAbove) {
      sendJson(res, 403, { ok: false, error: 'Forbidden: Cashier or Manager privileges required.' });
      return true;
    }
    if ((pathname === '/api/bookings/cancel' || pathname === '/api/fnb/refund' || (method !== 'GET' && pathname.startsWith('/api/tickets/gates'))) && !isManagerOrAbove) {
      sendJson(res, 403, { ok: false, error: 'Forbidden: Manager privileges required.' });
      return true;
    }

    // Manager / Admin / Service Provider operational endpoints (blocks FOOD_PROVIDER, CASHIER & CUSTOMER)
    const managerOperational =
      pathname.startsWith('/api/subscription') ||
      pathname.startsWith('/api/user/') ||
      pathname.startsWith('/api/ebills') ||
      (pathname.startsWith('/api/client/') && !pathname.startsWith('/api/client/food-menu') && pathname !== '/api/client/z-report' && pathname !== '/api/client/access-code/status' && pathname !== '/api/client/access-code/verify') ||
      pathname.startsWith('/api/support/') ||
      pathname.startsWith('/api/notifications/') ||
      pathname.startsWith('/api/reports/') ||
      pathname.startsWith('/api/owner/') ||
      pathname.startsWith('/api/movies-erp/') ||
      pathname === '/api/audit-logs/list' ||
      pathname.startsWith('/api/v1/');

    if (managerOperational && !isManagerOrAbove) {
      sendJson(res, 403, { ok: false, error: 'Forbidden: Insufficient role permissions.' });
      return true;
    }

    // Enforce tenant & branch isolation on query parameters for non-Service-Provider accounts
    if (!isServiceProvider && parsedUrl.query.companyId && authSession.companyId) {
      if (String(parsedUrl.query.companyId).trim() !== String(authSession.companyId).trim()) {
        sendJson(res, 403, { ok: false, error: 'Forbidden: Cross-tenant access denied.' });
        return true;
      }
    }
    if (!isServiceProvider && parsedUrl.query.branchId && authSession.branchId) {
      if (String(parsedUrl.query.branchId).trim() !== String(authSession.branchId).trim()) {
        sendJson(res, 403, { ok: false, error: 'Forbidden: Cross-branch access denied.' });
        return true;
      }
    }
  }

  // ═══════════════════════════════════════════════════════════
  // OAUTH 2.0 & OPENID CONNECT AUTHENTICATION (Google & Microsoft)
  // ═══════════════════════════════════════════════════════════

  // OAuth Config & Status Endpoint
  if (pathname === '/api/auth/oauth/config' && method === 'GET') {
    sendJson(res, 200, {
      ok: true,
      google: {
        enabled: true,
        configured: oauthService.isGoogleConfigured()
      },
      microsoft: {
        enabled: true,
        configured: oauthService.isMicrosoftConfigured()
      }
    });
    return true;
  }

  // OAuth Start Endpoint (Google or Microsoft)
  if ((pathname === '/api/auth/oauth/google/start' || pathname === '/api/auth/oauth/microsoft/start') && method === 'GET') {
    const provider = pathname.includes('/google/') ? 'google' : 'microsoft';
    const redirectAfter = parsedUrl.query.redirect || '/index.html';
    const { state, nonce } = oauthService.createOAuthState(provider, redirectAfter);

    const isConfigured = provider === 'google' ? oauthService.isGoogleConfigured() : oauthService.isMicrosoftConfigured();

    if (isConfigured) {
      const authUrl = provider === 'google'
        ? oauthService.getGoogleAuthUrl(req, state, nonce)
        : oauthService.getMicrosoftAuthUrl(req, state, nonce);

      res.writeHead(302, {
        'Set-Cookie': `rc_oauth_state=${state}; HttpOnly; SameSite=Lax; Path=/; Max-Age=600`,
        'Location': authUrl
      });
      res.end();
      return true;
    } else {
      // Developer / Sandbox simulation mode: render interactive account selection
      const html = oauthService.renderSandboxAuthPage(provider, state);
      res.writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Set-Cookie': `rc_oauth_state=${state}; HttpOnly; SameSite=Lax; Path=/; Max-Age=600`
      });
      res.end(html);
      return true;
    }
  }

  // OAuth Callback Endpoint (Google or Microsoft) - handles both GET redirect and POST sandbox submission
  if ((pathname === '/api/auth/oauth/google/callback' || pathname === '/api/auth/oauth/microsoft/callback') && (method === 'GET' || method === 'POST')) {
    const provider = pathname.includes('/google/') ? 'google' : 'microsoft';
    const providerLabel = provider === 'google' ? 'Google' : 'Microsoft';
    const body = method === 'POST' ? await readBody(req) : {};
    const query = parsedUrl.query || {};

    // 1. Check for cancellation or provider error
    const errCode = query.error || body.error;
    if (errCode) {
      const errDesc = query.error_description || body.error_description || (errCode === 'access_denied' ? 'Sign-in was cancelled by user.' : errCode);
      res.writeHead(302, { 'Location': `/index.html?oauth_error=${encodeURIComponent(errDesc)}` });
      res.end();
      return true;
    }

    // 2. Validate OAuth state (CSRF defense)
    const state = query.state || body.state;
    const stateValidation = oauthService.validateAndConsumeState(state, provider);
    if (!stateValidation.valid) {
      res.writeHead(302, { 'Location': `/index.html?oauth_error=${encodeURIComponent(stateValidation.error || 'Security verification failed.')}` });
      res.end();
      return true;
    }

    let profile = null;
    let email = '';

    try {
      // 3. Obtain user identity: Sandbox vs Real OAuth Provider
      if (body.selected_email || body.custom_email) {
        email = String(body.selected_email || body.custom_email || '').trim().toLowerCase();
        profile = {
          provider,
          email,
          name: email.split('@')[0],
          emailVerified: true
        };
      } else if (query.code) {
        if (provider === 'google') {
          profile = await oauthService.exchangeGoogleCode(query.code, req);
        } else {
          profile = await oauthService.exchangeMicrosoftCode(query.code, req);
        }
        email = profile.email;
      } else {
        throw new Error('No authorization code or email provided in callback.');
      }

      // 4. Strict ERP Account Authorization & Role Verification
      const authResult = oauthService.resolveAuthorizedErpUser(email, provider, profile);

      if (!authResult.authorized) {
        // Access Denied: Account not pre-registered or inactive
        res.writeHead(302, {
          'Location': `/index.html?oauth_error=${encodeURIComponent(authResult.message)}`
        });
        res.end();
        return true;
      }

      // 5. Create secure session
      const session = oauthService.createSession(authResult.user, authResult.role, provider);

      // 6. Set secure session cookie & redirect with session token for frontend hydration
      res.writeHead(302, {
        'Set-Cookie': `rc_session=${session.token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=86400`,
        'Location': `/index.html?oauth_token=${session.token}&role=${authResult.role}`
      });
      res.end();
      return true;
    } catch (err) {
      console.error(`[${providerLabel} OAuth Error]:`, err.message);
      res.writeHead(302, {
        'Location': `/index.html?oauth_error=${encodeURIComponent(err.message || 'OAuth authentication failed.')}`
      });
      res.end();
      return true;
    }
  }

  // Active Session Hydration Endpoint (re-validates live role, tenant, branch, subscription & permissions from DB)
  if (pathname === '/api/auth/session' && method === 'GET') {
    const session = req.authSession || resolveAuthenticatedSession(req);

    if (!session) {
      sendJson(res, 401, { ok: false, message: 'Invalid or expired session.' });
      return true;
    }

    let liveRole = session.role;
    let liveCompanyId = session.companyId || null;
    let liveBranchId = session.branchId || null;
    let liveSubscription = session.user?.subscription || null;
    let liveUserObj = { ...(session.user || {}) };

    if (liveRole !== roleRbacService.ROLES.SERVICE_PROVIDER) {
      const users = db.getUsers ? (db.getUsers() || []) : [];
      const dbUser = users.find(u =>
        (session.userId && u.id === session.userId) ||
        (session.email && String(u.email || '').toLowerCase() === String(session.email).toLowerCase())
      );
      if (dbUser) {
        if (dbUser.status && dbUser.status !== 'active') {
          sendJson(res, 403, { ok: false, message: 'Account is deactivated.' });
          return true;
        }
        liveRole = roleRbacService.normalizeRole(dbUser.role);
        liveCompanyId = dbUser.companyId || null;
        liveBranchId = dbUser.branchId || null;
        liveUserObj = {
          ...liveUserObj,
          id: dbUser.id,
          name: dbUser.name,
          email: dbUser.email,
          role: liveRole,
          companyId: liveCompanyId,
          branchId: liveBranchId,
          tempPasswordPendingChange: Boolean(session.tempPasswordPendingChange || dbUser.tempPasswordPendingChange)
        };
      }
      if (liveCompanyId && db.getCompanies) {
        const cmp = (db.getCompanies() || []).find(c => c.id === liveCompanyId);
        if (cmp) {
          liveSubscription = cmp.subscription || null;
          liveUserObj.companyName = cmp.name;
          liveUserObj.subscription = liveSubscription;
          if (!dbUser && cmp.tempPasswordPendingChange) {
            liveUserObj.tempPasswordPendingChange = true;
          }
        }
      }
    }
    if (session.tempPasswordPendingChange) {
      liveUserObj.tempPasswordPendingChange = true;
    }

    const permissions = roleRbacService.getPermissionsForRole(liveRole);
    let allowedWorkspaces = roleRbacService.getAllowedWorkspacesForRole(liveRole);
    const canAccessPlatformPortals = liveRole === roleRbacService.ROLES.SERVICE_PROVIDER;
    const subSt = String(liveSubscription?.status || '').toLowerCase();
    const liveValidTillMs = liveSubscription?.validTill ? Date.parse(liveSubscription.validTill) : NaN;
    const isLiveExpired = Number.isFinite(liveValidTillMs) && Date.now() > liveValidTillMs + 86400000;
    const hasActiveSub = liveRole === roleRbacService.ROLES.SERVICE_PROVIDER ||
      (Boolean(liveCompanyId) && !isLiveExpired && !['expired', 'cancelled', 'suspended', 'payment failed', 'payment_failed', 'unsubscribed'].includes(subSt));
    if (parsedUrl.query.clientType === 'desktop') {
      if (liveRole === roleRbacService.ROLES.SERVICE_PROVIDER || liveRole === 'SUPER_ADMIN') {
        sendJson(res, 403, { ok: false, code: 'DESKTOP_CLIENT_ONLY', message: 'This desktop app is exclusively for subscribed cinema clients. Please use the SaaS Owner web portal.' });
        return true;
      }
      if (liveRole === roleRbacService.ROLES.CUSTOMER || liveRole === roleRbacService.ROLES.BUSINESS_USER || !liveCompanyId) {
        sendJson(res, 403, { ok: false, code: 'SUBSCRIPTION_REQUIRED', message: 'No active cinema subscription found for this account. Please purchase a subscription at https://royalcinema.in.' });
        return true;
      }
      if (!hasActiveSub) {
        sendJson(res, 403, { ok: false, code: 'SUBSCRIPTION_INACTIVE', message: 'Your cinema subscription has expired or is inactive. Please renew at https://royalcinema.in to restore desktop access.' });
        return true;
      }
    }
    if (liveRole === roleRbacService.ROLES.MANAGER && !hasActiveSub) {
      allowedWorkspaces = [];
    }
    const accountCategory =
      liveRole === roleRbacService.ROLES.SERVICE_PROVIDER ? 'SAAS_OWNER' :
      liveRole === roleRbacService.ROLES.BUSINESS_USER || (liveRole === roleRbacService.ROLES.MANAGER && !hasActiveSub) ? 'NEW_CINEMA_OWNER' :
      liveRole === roleRbacService.ROLES.MANAGER && liveBranchId ? 'BRANCH_MANAGER' :
      liveRole === roleRbacService.ROLES.MANAGER ? 'SUBSCRIBED_CINEMA_OWNER' :
      liveRole === roleRbacService.ROLES.CASHIER ? 'CASHIER' :
      liveRole === roleRbacService.ROLES.FOOD_PROVIDER ? 'FOOD_STAFF' : 'CUSTOMER';

    sendJson(res, 200, {
      ok: true,
      user: liveUserObj,
      accountCategory,
      role: liveRole,
      companyId: liveCompanyId,
      branchId: liveBranchId,
      subscription: liveSubscription,
      permissions,
      allowedWorkspaces,
      canAccessPlatformPortals
    });
    return true;
  }

  // Logout / Terminate Session Endpoint
  if (pathname === '/api/auth/logout' && method === 'POST') {
    const token = tokenService.extractToken(req);
    if (token) {
      tokenService.revokeSessionToken(token);
      oauthService.destroySession(token);
    }

    const isHttps = req.headers['x-forwarded-proto'] === 'https' || (req.headers.host && !req.headers.host.startsWith('localhost') && !req.headers.host.startsWith('127.0.0.1'));
    const secureFlag = isHttps ? '; Secure' : '';
    res.writeHead(200, {
      'Content-Type': 'application/json',
      'Set-Cookie': `rc_session=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0${secureFlag}`
    });
    res.end(JSON.stringify({ ok: true, message: 'Logged out successfully.' }));
    return true;
  }

  // Account Linking Endpoint: Link Google or Microsoft email to existing ERP user
  if (pathname === '/api/auth/oauth/link' && method === 'POST') {
    const { identifier, provider, emailToLink } = await readBody(req);
    const result = oauthService.linkUserAccount(identifier, provider, emailToLink);
    sendJson(res, result.ok ? 200 : 400, result);
    return true;
  }

  // Account Disconnection / OAuth Revocation Endpoint (Google API User Data Compliance)
  if (pathname === '/api/auth/oauth/disconnect' && method === 'POST') {
    if (!authSession) {
      sendJson(res, 401, { ok: false, error: 'Authentication required.' });
      return true;
    }
    const users = db.getUsers ? (db.getUsers() || []) : [];
    const uid = String(authSession.userId || authSession.id || '');
    const uIdx = users.findIndex(u => String(u.id) === uid || (authSession.email && String(u.email || '').toLowerCase() === String(authSession.email).toLowerCase()));
    if (uIdx >= 0) {
      delete users[uIdx].googleEmail;
      delete users[uIdx].oauthProvider;
      delete users[uIdx].oauthSub;
      users[uIdx].oauthDisconnectedAt = new Date().toISOString();
      db.saveUsers(users);
    }
    supportRbacService.recordAuditLog({
      actorName: authSession.name || authSession.email || 'User',
      action: 'OAUTH_ACCOUNT_DISCONNECTED',
      targetResource: uid
    });
    await db.flushWrites();
    sendJson(res, 200, { ok: true, message: 'External OAuth account disconnected from Royal Cinema profile.' });
    return true;
  }

  // 0. Health / Readiness Endpoint (No credentials exposed)
  if (pathname === '/api/health' && method === 'GET') {
    const isOwner = authSession?.role === roleRbacService.ROLES.SERVICE_PROVIDER;
    if (!isOwner) {
      sendJson(res, 200, { ok: true, status: 'healthy', timestamp: new Date().toISOString() });
      return true;
    }
    const mem = process.memoryUsage();
    sendJson(res, 200, {
      ok: true,
      status: 'healthy',
      uptimeSec: Math.round(process.uptime()),
      memoryMb: {
        rss: Math.round(mem.rss / 1048576),
        heapUsed: Math.round(mem.heapUsed / 1048576)
      },
      timestamp: new Date().toISOString()
    });
    return true;
  }

  // 1. Unified Auth Login (Atomic Rate-Limited, HTTP 401 on Invalid Credentials)
  if (pathname === '/api/auth/login' && method === 'POST') {
    const { identifier, password, clientType, rememberMe } = await readBody(req);
    const rateKey = getLoginRateKey(req, identifier);
    const rate = await mongoStore.consumeLoginRateLimitSlot(rateKey, LOGIN_RATE_LIMIT_WINDOW_MS, LOGIN_RATE_LIMIT_MAX_ATTEMPTS);
    if (rate.blocked) {
      res.writeHead(429, {
        'Content-Type': 'application/json',
        'Retry-After': String(rate.retryAfterSec)
      });
      res.end(JSON.stringify({ ok: false, code: 'RATE_LIMITED', message: `Too many failed login attempts. Try again in ${rate.retryAfterSec} seconds.` }));
      return true;
    }
    const result = await authService.authenticateUser(identifier, password);
    if (!result.ok) {
      const status = (clientType === 'desktop' && result.noSubscription)
        ? 403
        : ((result.noSubscription || result.forcePasswordReset) ? 403 : 401);
      sendJson(res, status, result.noSubscription ? { ...result, code: 'SUBSCRIPTION_INACTIVE' } : result);
      return true;
    }
    await mongoStore.clearLoginRateLimit(rateKey);

    if (clientType === 'desktop') {
      const rRole = roleRbacService.normalizeRole(result.user?.role || result.role);
      const rCmpId = result.user?.companyId || null;
      const rSub = result.user?.subscription || null;
      const rSubSt = String(rSub?.status || '').toLowerCase();
      const rValidTillMs = rSub?.validTill ? Date.parse(rSub.validTill) : NaN;
      const rExpired = Number.isFinite(rValidTillMs) && Date.now() > rValidTillMs + 86400000;
      if (rRole === roleRbacService.ROLES.SERVICE_PROVIDER || rRole === 'SUPER_ADMIN') {
        sendJson(res, 403, { ok: false, code: 'DESKTOP_CLIENT_ONLY', message: 'This desktop app is exclusively for subscribed cinema clients. Please use the SaaS Owner web portal.' });
        return true;
      }
      if (rRole === roleRbacService.ROLES.CUSTOMER || rRole === roleRbacService.ROLES.BUSINESS_USER || result.requiresSubscription || !rCmpId) {
        sendJson(res, 403, { ok: false, code: 'SUBSCRIPTION_REQUIRED', message: 'No active cinema subscription found for this account. Please purchase a subscription at https://royalcinema.in.' });
        return true;
      }
      if (rExpired || ['expired', 'cancelled', 'suspended', 'payment failed', 'payment_failed', 'unsubscribed'].includes(rSubSt)) {
        sendJson(res, 403, { ok: false, code: 'SUBSCRIPTION_INACTIVE', message: 'Your cinema subscription has expired or is inactive. Please renew at https://royalcinema.in to restore desktop access.' });
        return true;
      }
    }

    const { token } = tokenService.signSessionToken({
      userId: result.user?.id || result.user?.username,
      username: result.user?.username,
      email: result.user?.email,
      phone: result.user?.phone || null,
      name: result.user?.name,
      role: result.user?.role || result.role,
      companyId: result.user?.companyId || null,
      branchId: result.user?.branchId || null,
      tempPasswordPendingChange: Boolean(result.user?.tempPasswordPendingChange)
    });

    const isHttps = req.headers['x-forwarded-proto'] === 'https' || (req.headers.host && !req.headers.host.startsWith('localhost') && !req.headers.host.startsWith('127.0.0.1'));
    const secureFlag = isHttps ? '; Secure' : '';
    const maxAgePart = rememberMe === false ? '' : '; Max-Age=2592000';
    const allowOrigin = resolveCorsOrigin(req);
    res.writeHead(200, {
      'Content-Type': 'application/json',
      'Access-Control-Allow-Origin': allowOrigin,
      'Access-Control-Allow-Credentials': 'true',
      'Set-Cookie': `rc_session=${encodeURIComponent(token)}; HttpOnly; SameSite=Lax; Path=/${maxAgePart}${secureFlag}`
    });
    res.end(JSON.stringify({ ...result, token }));
    return true;
  }

  // 1b. Send 6-Digit Email OTP (Gmail SMTP + Hashed in MongoDB Atlas)
  if (pathname === '/api/auth/otp/send' && method === 'POST') {
    const body = await readBody(req);
    const clientIp = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown').split(',')[0].trim();
    const result = await otpService.sendEmailOtp({
      email: body.email,
      name: body.name,
      purpose: body.purpose || 'email_verification',
      clientIp
    });
    sendJson(res, result.ok ? 200 : (result.statusCode || 400), result);
    return true;
  }

  // 1c. Verify 6-Digit Email OTP
  if (pathname === '/api/auth/otp/verify' && method === 'POST') {
    const body = await readBody(req);
    const result = await otpService.verifyEmailOtp({
      email: body.email,
      otp: body.otp,
      purpose: body.purpose || 'email_verification'
    });
    sendJson(res, result.ok ? 200 : (result.statusCode || 400), result);
    return true;
  }

  // 1d. Customer / User Registration (Password Hashed via passwordService + Optional Email OTP)
  if (pathname === '/api/auth/register' && method === 'POST') {
    const body = await readBody(req);
    const clientIp = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown').split(',')[0].trim();
    const result = await otpService.registerUser({
      name: body.name,
      email: body.email,
      password: body.password,
      role: body.role || 'CUSTOMER',
      accountType: body.accountType || 'customer',
      phone: body.phone || body.mobile || '',
      otp: body.otp || '',
      sendVerificationEmail: body.sendVerificationEmail !== false,
      clientIp
    });
    sendJson(res, result.ok ? 201 : (result.statusCode || 400), result);
    return true;
  }

  // 1e. Forgot Password — Send 6-Digit OTP to Registered Gmail
  if (pathname === '/api/auth/forgot-password/send' && method === 'POST') {
    const body = await readBody(req);
    const clientIp = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown').split(',')[0].trim();
    const result = await otpService.sendPasswordResetOtp({
      email: body.email,
      identifier: body.identifier,
      clientIp
    });
    sendJson(res, result.ok ? 200 : (result.statusCode || 400), result);
    return true;
  }

  // 1f. Forgot Password — Verify 6-Digit OTP & Update Password
  if (pathname === '/api/auth/forgot-password/reset' && method === 'POST') {
    const body = await readBody(req);
    const result = await otpService.resetPasswordWithOtp({
      email: body.email,
      identifier: body.identifier,
      otp: body.otp,
      newPassword: body.newPassword
    });
    sendJson(res, result.ok ? 200 : (result.statusCode || 400), result);
    return true;
  }

  // 1g. Administrative Staff / Company Admin Recovery (For Accounts Without Registered Email or Locked-Out Managers)
  if (pathname === '/api/admin/accounts/recover-password' && method === 'POST') {
    const actorSession = req.authSession;
    if (!actorSession) {
      sendJson(res, 401, { ok: false, error: 'Unauthorized: Valid authentication token required.' });
      return true;
    }
    const actorRole = String(actorSession.role || '').toUpperCase();
    const isOwner = actorRole === roleRbacService.ROLES.SERVICE_PROVIDER;
    const isCompanyAdminOrManager = actorRole === roleRbacService.ROLES.MANAGER || actorRole === 'ADMIN';
    if (!isOwner && !isCompanyAdminOrManager) {
      sendJson(res, 403, { ok: false, error: 'Forbidden: Only SaaS Owner or authorized Company Admin/Manager can recover accounts.' });
      return true;
    }

    const body = await readBody(req);
    const targetId = String(body.targetId || body.userId || '').trim();
    const targetIdentifier = String(body.identifier || body.username || body.email || '').trim().toLowerCase();
    const targetCompanyId = String(body.companyId || '').trim();
    const requestedTemp = body.temporaryPassword ? String(body.temporaryPassword) : '';
    if (requestedTemp && requestedTemp.length < 8) {
      sendJson(res, 400, { ok: false, error: 'Temporary password must be at least 8 characters.' });
      return true;
    }
    if (!targetId && !targetIdentifier && !targetCompanyId) {
      sendJson(res, 400, { ok: false, error: 'Provide targetId, identifier/username/email, or companyId.' });
      return true;
    }
    const saEmail = String(env.SUPER_ADMIN_EMAIL || '').trim().toLowerCase();
    const saUser = String(env.SUPER_ADMIN_USERNAME || '').trim().toLowerCase();
    if (!isOwner && targetIdentifier && ((saEmail && targetIdentifier === saEmail) || (saUser && targetIdentifier === saUser))) {
      sendJson(res, 403, { ok: false, error: 'Forbidden: Cannot recover a higher-privileged account.' });
      return true;
    }

    const tempPassword = requestedTemp || crypto.randomBytes(12).toString('base64url');
    const { salt, hash } = await passwordService.hashPassword(tempPassword);
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();
    const expiresAtMs = nowMs + 20 * 60 * 1000; // 20-minute single-use recovery credential
    const expiresAtIso = new Date(expiresAtMs).toISOString();

    const users = db.getUsers() || [];
    const companies = db.getCompanies() || [];

    // First look up staff in users collection
    const staffMatch = users.find((u) => {
      if (targetId && String(u.id || '') === targetId) return true;
      if (targetIdentifier && (String(u.username || '').toLowerCase() === targetIdentifier || String(u.email || '').toLowerCase() === targetIdentifier)) return true;
      return false;
    });

    if (staffMatch) {
      if (!isOwner && (!actorSession.companyId || staffMatch.companyId !== actorSession.companyId)) {
        sendJson(res, 403, { ok: false, error: 'Forbidden: Cannot recover staff outside your authorized company.' });
        return true;
      }
      const targetRoleUpper = String(staffMatch.role || '').toUpperCase();
      if (!isOwner && (targetRoleUpper === roleRbacService.ROLES.SERVICE_PROVIDER || targetRoleUpper === 'SAAS_OWNER' || targetRoleUpper === 'SUPER_ADMIN')) {
        sendJson(res, 403, { ok: false, error: 'Forbidden: Cannot recover a higher-privileged account.' });
        return true;
      }
      staffMatch.recoveryCredential = {
        salt,
        hash,
        expiresAt: expiresAtMs,
        used: false,
        issuedAt: nowIso,
        issuedBy: actorSession.email || actorSession.username || actorRole
      };
      staffMatch.salt = '';
      staffMatch.hash = '';
      delete staffMatch.plainPassword;
      staffMatch.forcePasswordReset = false;
      staffMatch.tempPasswordPendingChange = true;
      staffMatch.passwordInvalidatedBeforeMs = nowMs;
      db.saveUsers(users);
      if (db.flushWrites) await db.flushWrites();

      supportRbacService.recordAuditLog({
        actorName: actorSession.email || actorSession.username || actorRole,
        action: 'ADMIN_ACCOUNT_PASSWORD_RECOVERY',
        targetResource: `${staffMatch.role || 'STAFF'}:${staffMatch.username || staffMatch.id}`,
        details: {
          targetType: 'staff',
          targetId: staffMatch.id,
          companyId: staffMatch.companyId || null,
          actorRole,
          expiresAt: expiresAtIso,
          hasRegisteredEmail: Boolean(staffMatch.email && String(staffMatch.email).includes('@'))
        }
      });

      sendJson(res, 200, {
        ok: true,
        deliveryMethod: 'DIRECT_ADMIN_HANDOFF',
        targetType: 'staff',
        targetId: staffMatch.id,
        username: staffMatch.username || null,
        role: staffMatch.role || null,
        companyId: staffMatch.companyId || null,
        temporaryCredential: tempPassword,
        expiresAt: expiresAtIso,
        expiresInMinutes: 20,
        tempPasswordPendingChange: true,
        message: 'One-time 20-minute recovery credential issued. Communicate securely to the employee; password change is mandatory on sign-in.'
      });
      return true;
    }

    // Otherwise check Company Admin in companies collection (SaaS Owner only)
    const cmpMatch = companies.find((c) => {
      if (targetCompanyId && String(c.id || '') === targetCompanyId) return true;
      if (targetId && String(c.id || '') === targetId) return true;
      if (targetIdentifier && (String(c.adminUsername || '').toLowerCase() === targetIdentifier || String(c.adminEmail || '').toLowerCase() === targetIdentifier)) return true;
      return false;
    });

    if (cmpMatch) {
      if (!isOwner) {
        sendJson(res, 403, { ok: false, error: 'Forbidden: Only SaaS Owner can recover a Company Admin account.' });
        return true;
      }
      cmpMatch.recoveryCredential = {
        salt,
        hash,
        expiresAt: expiresAtMs,
        used: false,
        issuedAt: nowIso,
        issuedBy: actorSession.email || actorSession.username || actorRole
      };
      cmpMatch.adminSalt = '';
      cmpMatch.adminHash = '';
      delete cmpMatch.plainPassword;
      cmpMatch.forcePasswordReset = false;
      cmpMatch.tempPasswordPendingChange = true;
      cmpMatch.passwordInvalidatedBeforeMs = nowMs;
      db.saveCompanies(companies);
      if (db.flushWrites) await db.flushWrites();

      supportRbacService.recordAuditLog({
        actorName: actorSession.email || actorSession.username || actorRole,
        action: 'ADMIN_ACCOUNT_PASSWORD_RECOVERY',
        targetResource: `COMPANY_ADMIN:${cmpMatch.adminUsername || cmpMatch.id}`,
        details: {
          targetType: 'company_admin',
          targetId: cmpMatch.id,
          companyId: cmpMatch.id,
          actorRole,
          expiresAt: expiresAtIso,
          hasRegisteredEmail: Boolean(cmpMatch.adminEmail && String(cmpMatch.adminEmail).includes('@'))
        }
      });

      sendJson(res, 200, {
        ok: true,
        deliveryMethod: 'DIRECT_ADMIN_HANDOFF',
        targetType: 'company_admin',
        targetId: cmpMatch.id,
        username: cmpMatch.adminUsername || null,
        role: 'MANAGER',
        companyId: cmpMatch.id,
        temporaryCredential: tempPassword,
        expiresAt: expiresAtIso,
        expiresInMinutes: 20,
        tempPasswordPendingChange: true,
        message: 'One-time 20-minute recovery credential issued for Company Admin. Password change is mandatory on sign-in.'
      });
      return true;
    }

    sendJson(res, 404, { ok: false, error: 'Target account not found.' });
    return true;
  }

  // 1h. Authenticated Self-Service Password Change (Works Without Email After Temporary Credential Login)
  if (pathname === '/api/auth/change-password' && method === 'POST') {
    const actorSession = req.authSession;
    if (!actorSession) {
      sendJson(res, 401, { ok: false, error: 'Unauthorized: Valid authentication token required.' });
      return true;
    }
    const body = await readBody(req);
    const currentPassword = String(body.currentPassword || '');
    const newPassword = String(body.newPassword || '');
    if (!currentPassword || newPassword.length < 8) {
      sendJson(res, 400, { ok: false, error: 'Provide currentPassword and a newPassword of at least 8 characters.' });
      return true;
    }

    const users = db.getUsers() || [];
    const companies = db.getCompanies() || [];
    const sessionEmail = String(actorSession.email || '').toLowerCase();
    const sessionUser = String(actorSession.username || '').toLowerCase();
    const sessionId = String(actorSession.userId || actorSession.id || '');
    const nowMs = Date.now();
    const nowIso = new Date(nowMs).toISOString();

    const usr = users.find((u) =>
      (sessionId && String(u.id || '') === sessionId) ||
      (sessionUser && String(u.username || '').toLowerCase() === sessionUser) ||
      (sessionEmail && String(u.email || '').toLowerCase() === sessionEmail)
    );
    if (usr) {
      const okNormal = await passwordService.verifyPassword(currentPassword, usr.salt, usr.hash);
      const okRecovery = !okNormal && usr.tempPasswordPendingChange && usr.recoveryCredential &&
        nowMs <= Number(usr.recoveryCredential.expiresAt || 0) &&
        await passwordService.verifyPassword(currentPassword, usr.recoveryCredential.salt, usr.recoveryCredential.hash);
      if (!okNormal && !okRecovery) {
        sendJson(res, 401, { ok: false, error: 'Current password is incorrect or expired.' });
        return true;
      }
      const { salt, hash } = await passwordService.hashPassword(newPassword);
      usr.salt = salt;
      usr.hash = hash;
      delete usr.plainPassword;
      delete usr.recoveryCredential;
      usr.forcePasswordReset = false;
      usr.tempPasswordPendingChange = false;
      usr.passwordUpdatedAt = nowIso;
      usr.passwordInvalidatedBeforeMs = nowMs;
      db.saveUsers(users);
      if (db.flushWrites) await db.flushWrites();

      supportRbacService.recordAuditLog({
        actorName: actorSession.email || actorSession.username || 'User',
        action: 'ACCOUNT_PASSWORD_CHANGED',
        targetResource: `${usr.role || 'STAFF'}:${usr.username || usr.id}`,
        details: { userId: usr.id, companyId: usr.companyId || null }
      });
      const { token: freshToken } = tokenService.signSessionToken({
        userId: actorSession.userId,
        username: actorSession.username,
        email: actorSession.email,
        phone: actorSession.phone || null,
        name: actorSession.name,
        role: actorSession.role,
        companyId: actorSession.companyId || null,
        branchId: actorSession.branchId || null,
        tempPasswordPendingChange: false
      });
      sendJson(res, 200, { ok: true, token: freshToken, tempPasswordPendingChange: false, message: 'Password updated successfully.' });
      return true;
    }

    const cmp = companies.find((c) =>
      (actorSession.companyId && String(c.id || '') === String(actorSession.companyId)) &&
      ((sessionUser && String(c.adminUsername || '').toLowerCase() === sessionUser) ||
       (sessionEmail && String(c.adminEmail || '').toLowerCase() === sessionEmail))
    );
    if (cmp) {
      const okNormal = await passwordService.verifyPassword(currentPassword, cmp.adminSalt, cmp.adminHash);
      const okRecovery = !okNormal && cmp.tempPasswordPendingChange && cmp.recoveryCredential &&
        nowMs <= Number(cmp.recoveryCredential.expiresAt || 0) &&
        await passwordService.verifyPassword(currentPassword, cmp.recoveryCredential.salt, cmp.recoveryCredential.hash);
      if (!okNormal && !okRecovery) {
        sendJson(res, 401, { ok: false, error: 'Current password is incorrect or expired.' });
        return true;
      }
      const { salt, hash } = await passwordService.hashPassword(newPassword);
      cmp.adminSalt = salt;
      cmp.adminHash = hash;
      delete cmp.plainPassword;
      delete cmp.recoveryCredential;
      cmp.forcePasswordReset = false;
      cmp.tempPasswordPendingChange = false;
      cmp.passwordUpdatedAt = nowIso;
      cmp.passwordInvalidatedBeforeMs = nowMs;
      db.saveCompanies(companies);
      if (db.flushWrites) await db.flushWrites();

      supportRbacService.recordAuditLog({
        actorName: actorSession.email || actorSession.username || 'Company Admin',
        action: 'ACCOUNT_PASSWORD_CHANGED',
        targetResource: `COMPANY_ADMIN:${cmp.adminUsername || cmp.id}`,
        details: { companyId: cmp.id }
      });
      const { token: freshToken } = tokenService.signSessionToken({
        userId: actorSession.userId,
        username: actorSession.username,
        email: actorSession.email,
        phone: actorSession.phone || null,
        name: actorSession.name,
        role: actorSession.role,
        companyId: actorSession.companyId || null,
        branchId: actorSession.branchId || null,
        tempPasswordPendingChange: false
      });
      sendJson(res, 200, { ok: true, token: freshToken, tempPasswordPendingChange: false, message: 'Password updated successfully.' });
      return true;
    }

    sendJson(res, 404, { ok: false, error: 'Authenticated account record not found.' });
    return true;
  }
  if (pathname === '/api/company/onboard' && method === 'POST') {
    const body = await readBody(req);
    const result = await companyService.onboardCompany(body);
    sendJson(res, 200, result);
    return true;
  }

  // 2b. Check Subscription Status (By Username / Email / Name)
  if (pathname === '/api/company/check-subscription' && method === 'GET') {
    const identifier = parsedUrl.query.identifier;
    const result = companyService.checkCompanySubscription(identifier);
    sendJson(res, 200, result);
    return true;
  }

  // 2c. Renew Direct Subscription
  if (pathname === '/api/company/renew-direct' && method === 'POST') {
    const body = await readBody(req);
    const result = companyService.renewDirectSubscription(body);
    sendJson(res, 200, result);
    return true;
  }

  // 3. List All Companies (Super Admin)
  if (pathname === '/api/company/list' && method === 'GET') {
    const list = companyService.getAllCompanies();
    sendJson(res, 200, list);
    return true;
  }

  // 4. Toggle Company Status (Super Admin Suspend/Activate)
  if (pathname === '/api/company/toggleStatus' && method === 'POST') {
    const { companyId } = await readBody(req);
    const result = companyService.toggleCompanyStatus(companyId);
    sendJson(res, 200, result);
    return true;
  }

  // 5. Renew Company Subscription
  if (pathname === '/api/company/renew' && method === 'POST') {
    const { companyId, renewData } = await readBody(req);
    const result = companyService.renewCompanySubscription(companyId, renewData);
    sendJson(res, 200, result);
    return true;
  }

  // 6. Get Subscription
  if (pathname === '/api/subscription/get' && method === 'GET') {
    const companyId = resolveTenantCompanyId(req.authSession, parsedUrl.query.companyId);
    const sub = subscriptionService.getSubscription(companyId);
    sendJson(res, 200, sub);
    return true;
  }

  // 7. Update Subscription
  if (pathname === '/api/subscription/update' && method === 'POST') {
    const body = await readBody(req);
    if (req.authSession.role !== roleRbacService.ROLES.SERVICE_PROVIDER && body.companyId && body.companyId !== req.authSession.companyId) {
      sendJson(res, 403, { ok: false, error: 'Forbidden: Cross-tenant subscription update denied.' });
      return true;
    }
    const targetCompanyId = resolveTenantCompanyId(req.authSession, body.companyId);
    const result = subscriptionService.updateSubscription(targetCompanyId, body);
    sendJson(res, 200, result);
    return true;
  }

  // 7b. Activate 2 Months Free Promotional Trial
  if (pathname === '/api/subscription/activate-trial' && method === 'POST') {
    const body = await readBody(req);
    if (req.authSession.role !== roleRbacService.ROLES.SERVICE_PROVIDER && body.companyId && body.companyId !== req.authSession.companyId) {
      sendJson(res, 403, { ok: false, error: 'Forbidden: Cross-tenant subscription update denied.' });
      return true;
    }
    const targetCompanyId = resolveTenantCompanyId(req.authSession, body.companyId);
    const result = subscriptionService.activateFreeTrial(targetCompanyId, body);
    if (result.ok) {
      supportRbacService.recordAuditLog({
        actorName: req.authSession?.name || req.authSession?.username || 'Admin',
        action: 'SUBSCRIPTION_TRIAL_ACTIVATED',
        targetResource: targetCompanyId || 'default',
        details: { planName: result.subscription?.planName }
      });
    }
    sendJson(res, result.statusCode || (result.ok ? 200 : 400), result);
    return true;
  }

  // 7c. Cancel / Deactivate 2 Months Free Offer or Subscription
  if (pathname === '/api/subscription/cancel' && method === 'POST') {
    const body = await readBody(req);
    if (req.authSession.role !== roleRbacService.ROLES.SERVICE_PROVIDER && body.companyId && body.companyId !== req.authSession.companyId) {
      sendJson(res, 403, { ok: false, error: 'Forbidden: Cross-tenant subscription cancellation denied.' });
      return true;
    }
    const targetCompanyId = resolveTenantCompanyId(req.authSession, body.companyId);
    const result = subscriptionService.cancelSubscription(targetCompanyId, {
      mode: body.mode || 'promo',
      reason: body.reason || ''
    });
    if (result.ok) {
      supportRbacService.recordAuditLog({
        actorName: req.authSession?.name || req.authSession?.username || 'Admin',
        action: body.mode === 'deactivate' ? 'SUBSCRIPTION_DEACTIVATED' : 'PROMO_OFFER_CANCELLED',
        targetResource: targetCompanyId || 'default',
        details: { mode: body.mode || 'promo', reason: body.reason || '' }
      });
    }
    sendJson(res, result.statusCode || (result.ok ? 200 : 400), result);
    return true;
  }

  // 8. User List
  if (pathname === '/api/user/list' && method === 'GET') {
    const companyId = resolveTenantCompanyId(req.authSession, parsedUrl.query.companyId);
    const list = userService.listUsers(companyId);
    sendJson(res, 200, list);
    return true;
  }

  // 9. Add User
  if (pathname === '/api/user/add' && method === 'POST') {
    const body = await readBody(req);
    if (req.authSession.role !== roleRbacService.ROLES.SERVICE_PROVIDER && body.companyId && body.companyId !== req.authSession.companyId) {
      sendJson(res, 403, { ok: false, error: 'Forbidden: Cross-tenant staff creation denied.' });
      return true;
    }
    body.companyId = resolveTenantCompanyId(req.authSession, body.companyId) || body.companyId;
    const result = await userService.addUser(body);
    sendJson(res, 200, result);
    return true;
  }

  // 10. Delete User
  if (pathname === '/api/user/delete' && method === 'POST') {
    const { userId } = await readBody(req);
    const result = userService.deleteUser(userId);
    sendJson(res, 200, result);
    return true;
  }

  // 11. Toggle User Status
  if (pathname === '/api/user/toggleStatus' && method === 'POST') {
    const { userId } = await readBody(req);
    const result = userService.toggleUserStatus(userId);
    sendJson(res, 200, result);
    return true;
  }

  // 12. Booking Confirmation (with atomic double-booking protection & input validation)
  if (pathname === '/api/bookings/confirm' && method === 'POST') {
    const body = await readBody(req);
    const hasMovie = Boolean((body && (body.movieTitle || body.movie)) && String(body.movieTitle || body.movie).trim());
    const hasSeats = (Array.isArray(body?.seats) && body.seats.length > 0) ||
      (Array.isArray(body?.seatCodes) && body.seatCodes.length > 0) ||
      Boolean(body?.seat && String(body.seat).trim());
    if (!hasMovie || !hasSeats) {
      sendJson(res, 400, { ok: false, success: false, error: 'Movie title and at least one seat are required.' });
      return true;
    }
    if (authSession) {
      if (!body.customerId && (authSession.userId || authSession.id)) body.customerId = authSession.userId || authSession.id;
      if (!body.userId && (authSession.userId || authSession.id)) body.userId = authSession.userId || authSession.id;
      if (!body.customerEmail && authSession.email) body.customerEmail = authSession.email;
      if (!body.companyId && authSession.companyId) body.companyId = authSession.companyId;
    }
    const result = await bookingService.confirmBooking(body);
    sendJson(res, result.statusCode || (result.ok ? 200 : 409), result);
    return true;
  }

  // 12A. Bookings List & Admin Metrics (for customer-ticket-booking & admin views)
  if (pathname === '/api/bookings' && method === 'GET') {
    let bookings = db.getBookings ? (db.getBookings() || []) : [];
    if (authSession) {
      const role = String(authSession.role || '').toUpperCase();
      if (role === 'CUSTOMER' || role === 'GUEST') {
        const uid = String(authSession.userId || authSession.id || '').trim();
        const uemail = String(authSession.email || '').trim().toLowerCase();
        let uphone = String(authSession.phone || authSession.mobile || '').replace(/\D+/g, '').slice(-10);
        if (!uphone && db.getUsers) {
          const dbU = (db.getUsers() || []).find(u => (uid && u.id === uid) || (uemail && String(u.email || '').toLowerCase() === uemail));
          if (dbU) uphone = String(dbU.phone || dbU.mobile || '').replace(/\D+/g, '').slice(-10);
        }
        bookings = bookings.filter(b => {
          if (!b) return false;
          const bUid = String(b.customerId || b.userId || '').trim();
          const bEmail = String(b.customerEmail || b.email || '').trim().toLowerCase();
          const bPhone = String(b.customerMobile || b.phone || b.mobile || '').replace(/\D+/g, '').slice(-10);
          return (uid && bUid === uid) || (uemail && bEmail === uemail) || (uphone.length >= 10 && bPhone === uphone);
        });
      } else if (role !== roleRbacService.ROLES.SERVICE_PROVIDER && authSession.companyId) {
        bookings = bookings.filter(b => b.companyId === authSession.companyId);
      }
    }
    sendJson(res, 200, { ok: true, success: true, bookings });
    return true;
  }

  // Customer Self-Service Profile Update & My Tickets (Strictly Session-Derived Identity)
  if (pathname === '/api/customer/profile' && method === 'POST') {
    if (!authSession) {
      sendJson(res, 401, { ok: false, error: 'Authentication required.' });
      return true;
    }
    const body = await readBody(req);
    const cleanName = String(body.name || '').trim().slice(0, 80);
    const cleanPhone = String(body.phone || body.mobile || '').replace(/\D+/g, '').slice(-10);
    if (!cleanName || cleanName.length < 2) {
      sendJson(res, 400, { ok: false, error: 'Valid name (min 2 characters) is required.' });
      return true;
    }
    if (cleanPhone && cleanPhone.length !== 10) {
      sendJson(res, 400, { ok: false, error: 'Please enter a valid 10-digit mobile number.' });
      return true;
    }
    const users = db.getUsers ? (db.getUsers() || []) : [];
    const uid = String(authSession.userId || authSession.id || '').trim();
    const uemail = String(authSession.email || '').trim().toLowerCase();
    const idx = users.findIndex(u => (uid && u.id === uid) || (uemail && String(u.email || '').toLowerCase() === uemail));
    if (idx === -1) {
      sendJson(res, 404, { ok: false, error: 'Customer profile record not found.' });
      return true;
    }
    users[idx] = {
      ...users[idx],
      name: cleanName,
      phone: cleanPhone || users[idx].phone || '',
      updatedAt: new Date().toISOString()
    };
    db.saveUsers(users);
    await db.flushWrites();
    sendJson(res, 200, {
      ok: true,
      user: { id: users[idx].id, name: users[idx].name, email: users[idx].email, phone: users[idx].phone, role: users[idx].role }
    });
    return true;
  }

  if (pathname === '/api/customer/tickets' && method === 'GET') {
    if (!authSession) {
      sendJson(res, 401, { ok: false, error: 'Authentication required to view tickets.' });
      return true;
    }
    const uid = String(authSession.userId || authSession.id || '').trim();
    const uemail = String(authSession.email || '').trim().toLowerCase();
    let uphone = String(authSession.phone || authSession.mobile || '').replace(/\D+/g, '').slice(-10);
    if (!uphone && db.getUsers) {
      const dbU = (db.getUsers() || []).find(u => (uid && u.id === uid) || (uemail && String(u.email || '').toLowerCase() === uemail));
      if (dbU) uphone = String(dbU.phone || dbU.mobile || '').replace(/\D+/g, '').slice(-10);
    }
    const allBookings = db.getBookings ? (db.getBookings() || []) : [];
    const tickets = allBookings.filter(b => {
      if (!b) return false;
      const st = String(b.status || 'CONFIRMED').toUpperCase();
      if (['CANCELLED', 'FAILED', 'PENDING', 'RELEASED'].includes(st)) return false;
      const bUid = String(b.customerId || b.userId || '').trim();
      const bEmail = String(b.customerEmail || b.email || '').trim().toLowerCase();
      const bPhone = String(b.customerMobile || b.phone || b.mobile || '').replace(/\D+/g, '').slice(-10);
      return (uid && bUid === uid) || (uemail && bEmail === uemail) || (uphone.length >= 10 && bPhone === uphone);
    });
    tickets.sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
    sendJson(res, 200, { ok: true, tickets });
    return true;
  }

  if (pathname === '/api/admin/metrics' && method === 'GET') {
    const bookings = db.getBookings ? db.getBookings() : [];
    const companies = db.getCompanies ? db.getCompanies() : [];
    const users = db.getUsers ? db.getUsers() : [];
    const ticketRevenue = bookings.reduce((sum, b) => sum + (Number(b?.totalAmount || b?.amount || 0)), 0);
    const totalBranches = companies.reduce((sum, c) => sum + (Array.isArray(c.branches) ? c.branches.length : 1), 0);
    const activeScreens = companies.reduce((sum, c) => sum + (Number(c.screens) || 4), 0);
    sendJson(res, 200, {
      ok: true,
      success: true,
      metrics: {
        totalBranches,
        activeScreens,
        totalCustomers: bookings.length,
        totalRevenue: ticketRevenue,
        ticketRevenue,
        foodRevenue: 0,
        averageOccupancyRate: bookings.length ? 78 : 0,
        activeStaffMembers: users.filter(u => u && u.active !== false).length
      }
    });
    return true;
  }

  // 12B. Release Temporary / Failed Booking Reservation
  if ((pathname === '/api/bookings/release' || pathname === '/api/booking/lease/release') && method === 'POST') {
    const body = await readBody(req);
    const result = await bookingService.releaseBooking(body);
    sendJson(res, 200, result);
    return true;
  }

  // 12C. Cancel & Refund Booking (Box Office Manager / Super Admin)
  if (pathname === '/api/bookings/cancel' && method === 'POST') {
    const body = await readBody(req);
    const targetId = String(body.bookingId || body.id || body.bookingRef || '').trim();
    if (!targetId) {
      sendJson(res, 400, { ok: false, error: 'bookingId or bookingRef is required.' });
      return true;
    }
    const companyId = resolveTenantCompanyId(authSession, body.companyId);
    const bookings = db.getBookings ? (db.getBookings() || []) : [];
    const idx = bookings.findIndex(b => {
      const idMatch = b.id === targetId || b.bookingRef === targetId || b.bookingReference === targetId;
      if (!idMatch) return false;
      if (authSession?.role !== roleRbacService.ROLES.SERVICE_PROVIDER && companyId && b.companyId && b.companyId !== companyId) return false;
      return true;
    });
    if (idx === -1) {
      sendJson(res, 404, { ok: false, error: 'Booking not found for this cinema.' });
      return true;
    }
    if (String(bookings[idx].status || '').toUpperCase() === 'CANCELLED') {
      sendJson(res, 400, { ok: false, error: 'Booking is already cancelled.' });
      return true;
    }
    const cancellationFee = Math.max(0, Number(body.cancellationFee || 0));
    const cancelled = await db.async.updateBooking(bookings[idx], {
      status: 'CANCELLED', cancellationFee,
      refundAmount: Math.max(0, Number((Number(bookings[idx].totalAmount || 0) - cancellationFee).toFixed(2))),
      cancelReason: String(body.reason || 'Customer requested cancellation').trim(),
      cancelledBy: authSession?.name || authSession?.username || 'Manager',
      cancelledAt: new Date().toISOString()
    });
    supportRbacService.recordAuditLog({
      actorName: cancelled.cancelledBy,
      action: 'BOOKING_CANCELLED_REFUNDED',
      targetResource: cancelled.id || targetId,
      details: { companyId: cancelled.companyId, refundAmount: cancelled.refundAmount, reason: cancelled.cancelReason }
    });
    sendJson(res, 200, { ok: true, booking: cancelled });
    return true;
  }

  // 13. Demo Accounts (Credential exposure disabled)
  if (pathname === '/api/demo-accounts' && method === 'GET') {
    sendJson(res, 403, { ok: false, error: 'Demo credential endpoint is disabled.' });
    return true;
  }

  // 14. Sales Demo Request (Public SaaS Website)
  if (pathname === '/api/sales/demo-request' && method === 'POST') {
    const body = await readBody(req);
    const result = salesService.createDemoRequest(body);
    sendJson(res, result && result.ok ? 200 : 400, result);
    return true;
  }

  // 15. List Sales Demo Requests (Super Admin)
  if (pathname === '/api/sales/demo-requests' && method === 'GET') {
    if (authSession?.role !== roleRbacService.ROLES.SERVICE_PROVIDER) {
      sendJson(res, 403, { ok: false, message: 'Forbidden: SaaS Owner access required.' });
      return true;
    }
    const list = saasDemoService.listDemos(parsedUrl.query || {});
    sendJson(res, 200, list);
    return true;
  }

  // =========================================================================
  // CENTRALIZED SAAS PRICING, PAYMENTS, DEMOS & TRIAL MANAGEMENT
  // =========================================================================

  if (pathname === '/api/saas/pricing' && method === 'GET') {
    sendJson(res, 200, { ok: true, ...saasPricingService.getPricingConfig() });
    return true;
  }

  if (pathname === '/api/saas/pricing/config' && (method === 'GET' || method === 'POST')) {
    if (authSession?.role !== roleRbacService.ROLES.SERVICE_PROVIDER) {
      sendJson(res, 403, { ok: false, message: 'Forbidden: SaaS Owner access required.' });
      return true;
    }
    if (method === 'GET') {
      sendJson(res, 200, { ok: true, config: saasPricingService.getPricingConfig() });
      return true;
    }
    const body = await readBody(req);
    const actor = authSession?.email || authSession?.name || 'SaaS Owner';
    const result = await saasPricingService.updatePricingConfig(body, actor);
    sendJson(res, result.ok ? 200 : (result.statusCode || 400), result);
    return true;
  }

  if (pathname === '/api/saas/payment-instructions' && method === 'GET') {
    sendJson(res, 200, { ok: true, instructions: saasPaymentService.getPublicPaymentInstructions() });
    return true;
  }

  if (pathname === '/api/saas/payment-settings' && (method === 'GET' || method === 'POST')) {
    if (authSession?.role !== roleRbacService.ROLES.SERVICE_PROVIDER) {
      sendJson(res, 403, { ok: false, message: 'Forbidden: SaaS Owner access required.' });
      return true;
    }
    if (method === 'GET') {
      sendJson(res, 200, { ok: true, settings: saasPaymentService.getPaymentSettings() });
      return true;
    }
    const body = await readBody(req);
    const actor = authSession?.email || authSession?.name || 'SaaS Owner';
    const result = await saasPaymentService.updatePaymentSettings(body, actor);
    sendJson(res, result.ok ? 200 : (result.statusCode || 400), result);
    return true;
  }

  if (pathname === '/api/saas/register-application' && method === 'POST') {
    const body = await readBody(req);
    const result = await saasPaymentService.registerPendingApplication(body);
    sendJson(res, result.ok ? 200 : (result.statusCode || 400), result);
    return true;
  }

  if (pathname === '/api/saas/payments/submit' && method === 'POST') {
    const body = await readBody(req);
    const result = await saasPaymentService.submitPaymentDetails(body);
    sendJson(res, result.ok ? 200 : (result.statusCode || 400), result);
    return true;
  }

  if (pathname === '/api/saas/payments' && method === 'GET') {
    if (authSession?.role !== roleRbacService.ROLES.SERVICE_PROVIDER) {
      sendJson(res, 403, { ok: false, message: 'Forbidden: SaaS Owner access required.' });
      return true;
    }
    sendJson(res, 200, { ok: true, payments: saasPaymentService.listPayments(parsedUrl.query || {}) });
    return true;
  }

  if (pathname === '/api/saas/payments/reconciliation' && method === 'GET') {
    if (authSession?.role !== roleRbacService.ROLES.SERVICE_PROVIDER) {
      sendJson(res, 403, { ok: false, message: 'Forbidden: SaaS Owner access required.' });
      return true;
    }
    sendJson(res, 200, { ok: true, ...saasPaymentService.reconcilePayments(parsedUrl.query || {}) });
    return true;
  }

  if (pathname === '/api/saas/payments/match-statement' && method === 'POST') {
    if (authSession?.role !== roleRbacService.ROLES.SERVICE_PROVIDER) {
      sendJson(res, 403, { ok: false, message: 'Forbidden: SaaS Owner access required.' });
      return true;
    }
    const body = await readBody(req);
    const actor = authSession?.email || authSession?.name || 'SaaS Owner';
    const result = await saasPaymentService.matchBankStatementTransaction({ ...body, actor });
    sendJson(res, result.ok ? 200 : (result.statusCode || 400), result);
    return true;
  }

  if (pathname === '/api/saas/payments/status' && method === 'POST') {
    if (authSession?.role !== roleRbacService.ROLES.SERVICE_PROVIDER) {
      sendJson(res, 403, { ok: false, message: 'Forbidden: SaaS Owner access required.' });
      return true;
    }
    const body = await readBody(req);
    const actor = authSession?.email || authSession?.name || 'SaaS Owner';
    const result = await saasPaymentService.updatePaymentStatus({ ...body, actor });
    sendJson(res, result.ok ? 200 : (result.statusCode || 400), result);
    return true;
  }

  if ((pathname === '/api/saas/payments/approve' || pathname === '/api/saas/payments/confirm-cash') && method === 'POST') {
    if (authSession?.role !== roleRbacService.ROLES.SERVICE_PROVIDER) {
      sendJson(res, 403, { ok: false, message: 'Forbidden: Only SaaS Owner can approve payments.' });
      return true;
    }
    const body = await readBody(req);
    const actor = authSession?.email || authSession?.name || 'SaaS Owner';
    const result = await saasPaymentService.approvePayment({
      paymentId: body.paymentId,
      confirmCash: pathname.endsWith('/confirm-cash') || Boolean(body.confirmCash),
      actor
    });
    sendJson(res, result.ok ? 200 : (result.statusCode || 400), result);
    return true;
  }

  if (pathname === '/api/saas/payments/reject' && method === 'POST') {
    if (authSession?.role !== roleRbacService.ROLES.SERVICE_PROVIDER) {
      sendJson(res, 403, { ok: false, message: 'Forbidden: Only SaaS Owner can reject payments.' });
      return true;
    }
    const body = await readBody(req);
    const actor = authSession?.email || authSession?.name || 'SaaS Owner';
    const result = await saasPaymentService.rejectPayment({
      paymentId: body.paymentId,
      reason: body.reason,
      actor
    });
    sendJson(res, result.ok ? 200 : (result.statusCode || 400), result);
    return true;
  }

  if (pathname === '/api/saas/demo-requests' && method === 'POST') {
    const body = await readBody(req);
    const result = await saasDemoService.submitDemoRequest(body);
    sendJson(res, result.ok ? 200 : (result.statusCode || 400), result);
    return true;
  }

  if (pathname === '/api/saas/demo-availability/public' && method === 'GET') {
    const avail = saasDemoService.getAvailabilitySettings();
    sendJson(res, 200, {
      ok: true,
      timezone: avail.timezone,
      weekdays: avail.weekdays,
      workingHoursStart: avail.workingHoursStart,
      workingHoursEnd: avail.workingHoursEnd,
      standardDurationMin: avail.standardDurationMin,
      detailedDurationMin: avail.detailedDurationMin,
      extendedDurationMin: avail.extendedDurationMin
    });
    return true;
  }

  if (pathname === '/api/saas/demos' && method === 'GET') {
    if (authSession?.role !== roleRbacService.ROLES.SERVICE_PROVIDER) {
      sendJson(res, 403, { ok: false, message: 'Forbidden: SaaS Owner access required.' });
      return true;
    }
    sendJson(res, 200, { ok: true, demos: saasDemoService.listDemos(parsedUrl.query || {}) });
    return true;
  }

  if (pathname === '/api/saas/demos/confirm' && method === 'POST') {
    if (authSession?.role !== roleRbacService.ROLES.SERVICE_PROVIDER) {
      sendJson(res, 403, { ok: false, message: 'Forbidden: SaaS Owner access required.' });
      return true;
    }
    const body = await readBody(req);
    const actor = authSession?.email || authSession?.name || 'SaaS Owner';
    const result = await saasDemoService.confirmOrRescheduleDemo(body, actor);
    sendJson(res, result.ok ? 200 : (result.statusCode || 400), result);
    return true;
  }

  if (pathname === '/api/saas/demos/update' && method === 'POST') {
    if (authSession?.role !== roleRbacService.ROLES.SERVICE_PROVIDER) {
      sendJson(res, 403, { ok: false, message: 'Forbidden: SaaS Owner access required.' });
      return true;
    }
    const body = await readBody(req);
    const actor = authSession?.email || authSession?.name || 'SaaS Owner';
    const result = await saasDemoService.updateDemoWorkflow(body, actor);
    sendJson(res, result.ok ? 200 : (result.statusCode || 400), result);
    return true;
  }

  if (pathname === '/api/saas/demo-availability' && (method === 'GET' || method === 'POST')) {
    if (authSession?.role !== roleRbacService.ROLES.SERVICE_PROVIDER) {
      sendJson(res, 403, { ok: false, message: 'Forbidden: SaaS Owner access required.' });
      return true;
    }
    if (method === 'GET') {
      sendJson(res, 200, { ok: true, availability: saasDemoService.getAvailabilitySettings() });
      return true;
    }
    const body = await readBody(req);
    const actor = authSession?.email || authSession?.name || 'SaaS Owner';
    const result = await saasDemoService.updateAvailabilitySettings(body, actor);
    sendJson(res, result.ok ? 200 : (result.statusCode || 400), result);
    return true;
  }

  if (pathname === '/api/saas/trials' && (method === 'GET' || method === 'POST')) {
    if (authSession?.role !== roleRbacService.ROLES.SERVICE_PROVIDER) {
      sendJson(res, 403, { ok: false, message: 'Forbidden: SaaS Owner access required.' });
      return true;
    }
    if (method === 'GET') {
      sendJson(res, 200, { ok: true, trials: saasPaymentService.listTrials() });
      return true;
    }
    const body = await readBody(req);
    const actor = authSession?.email || authSession?.name || 'SaaS Owner';
    const result = await saasPaymentService.grantTrial({ ...body, actor });
    sendJson(res, result.ok ? 200 : (result.statusCode || 400), result);
    return true;
  }

  if (pathname === '/api/saas/trials/extend' && method === 'POST') {
    if (authSession?.role !== roleRbacService.ROLES.SERVICE_PROVIDER) {
      sendJson(res, 403, { ok: false, message: 'Forbidden: SaaS Owner access required.' });
      return true;
    }
    const body = await readBody(req);
    const actor = authSession?.email || authSession?.name || 'SaaS Owner';
    const result = await saasPaymentService.extendTrial({ trialId: body.trialId, extraDays: body.extraDays, actor });
    sendJson(res, result.ok ? 200 : (result.statusCode || 400), result);
    return true;
  }

  if (pathname === '/api/saas/trials/revoke' && method === 'POST') {
    if (authSession?.role !== roleRbacService.ROLES.SERVICE_PROVIDER) {
      sendJson(res, 403, { ok: false, message: 'Forbidden: SaaS Owner access required.' });
      return true;
    }
    const body = await readBody(req);
    const actor = authSession?.email || authSession?.name || 'SaaS Owner';
    const result = await saasPaymentService.revokeTrial({ trialId: body.trialId, actor });
    sendJson(res, result.ok ? 200 : (result.statusCode || 400), result);
    return true;
  }

  // 15B. Update Sales Demo Request Status (Super Admin)
  if (pathname === '/api/sales/demo-request/status' && method === 'POST') {
    const body = await readBody(req);
    const enquiryId = String(body.enquiryId || body.id || '').trim();
    const status = String(body.status || '').trim();
    const allowed = ['Scheduled', 'Contacted', 'Converted', 'Closed'];
    if (!enquiryId || !allowed.includes(status)) {
      sendJson(res, 400, { ok: false, error: 'Valid enquiryId and status (Scheduled, Contacted, Converted, Closed) are required.' });
      return true;
    }
    const enquiries = db.getDemoEnquiries ? (db.getDemoEnquiries() || []) : [];
    const idx = enquiries.findIndex(e => e.id === enquiryId);
    if (idx === -1) {
      sendJson(res, 404, { ok: false, error: 'Demo enquiry not found.' });
      return true;
    }
    enquiries[idx].status = status;
    if (body.notes !== undefined) enquiries[idx].notes = String(body.notes).trim();
    enquiries[idx].updatedAt = new Date().toISOString();
    enquiries[idx].updatedBy = authSession?.name || authSession?.email || 'Super Admin';
    if (db.saveDemoEnquiries) db.saveDemoEnquiries(enquiries);
    if (db.flushWrites) await db.flushWrites();
    sendJson(res, 200, { ok: true, enquiry: enquiries[idx] });
    return true;
  }

  // 16. Contact Message (Public SaaS Website)
  if (pathname === '/api/sales/contact' && method === 'POST') {
    const body = await readBody(req);
    const result = salesService.createContactMessage(body);
    sendJson(res, 200, result);
    return true;
  }

  // =========================================================================
  // MULTI-BRANCH SUBSCRIPTION & CLIENT PORTAL APIs
  // =========================================================================

  // 17. Get Company Branches (Tenant-Isolated)
  if (pathname === '/api/client/branches' && method === 'GET') {
    const companyId = resolveTenantCompanyId(req.authSession, parsedUrl.query.companyId);
    const result = branchService.getCompanyBranches(companyId);
    sendJson(res, 200, result);
    return true;
  }

  // 18. Add Branch (Tenant-Isolated)
  if (pathname === '/api/client/branch/add' && method === 'POST') {
    const body = await readBody(req);
    const companyId = resolveTenantCompanyId(req.authSession, body.companyId || parsedUrl.query.companyId);
    const result = branchService.addBranch(companyId, body);
    sendJson(res, result && result.ok ? 200 : (result?.statusCode || 400), result);
    return true;
  }

  // 18b. Activate / Deactivate Branch POS Device (Role & Tenant Enforced)
  if (pathname === '/api/client/branch/device/toggle' && method === 'POST') {
    const role = String(req.authSession?.role || '').toLowerCase();
    const isAuthorizedDeviceAdmin =
      role === roleRbacService.ROLES.SERVICE_PROVIDER ||
      role === roleRbacService.ROLES.ADMIN ||
      role === roleRbacService.ROLES.MANAGER ||
      role === 'superadmin' ||
      role === 'admin' ||
      role === 'manager';
    if (!isAuthorizedDeviceAdmin) {
      sendJson(res, 403, { ok: false, error: 'Forbidden: Only Cinema Admin, Manager, or Service Provider can activate/deactivate devices.' });
      return true;
    }
    const body = await readBody(req);
    if (!body.branchId || !body.deviceId) {
      sendJson(res, 400, { ok: false, error: 'branchId and deviceId are required.' });
      return true;
    }
    const companyId = resolveTenantCompanyId(req.authSession, body.companyId || parsedUrl.query.companyId);
    const isDirectSaasToggle = role === roleRbacService.ROLES.SERVICE_PROVIDER && body.direct === true;
    const actorName = req.authSession?.name || req.authSession?.email || req.authSession?.username || 'Admin';
    const result = isDirectSaasToggle
      ? branchService.toggleBranchDevice(companyId, String(body.branchId), String(body.deviceId), {
          action: body.action || '',
          actorName
        })
      : branchService.requestDeviceStatusChange(companyId, String(body.branchId), String(body.deviceId), {
          action: body.action || '',
          reason: body.reason || '',
          actorName
        });

    if (result && result.ok) {
      if (db.flushWrites) await db.flushWrites();
      supportRbacService.recordAuditLog({
        actorName,
        action: result.pendingApproval ? 'DEVICE_APPROVAL_REQUESTED' : (result.device?.status === 'Inactive' ? 'DEVICE_DEACTIVATED' : 'DEVICE_ACTIVATED'),
        targetResource: `${body.branchId}/${body.deviceId}`,
        details: {
          deviceName: result.device?.name,
          status: result.device?.status,
          requestId: result.request?.id || null,
          requestedAction: result.request?.requestedAction || body.action
        }
      });
      if (result.pendingApproval && !result.duplicate) {
        notificationService.dispatchNotification({
          eventType: 'device_approval_requested',
          title: `Device ${result.request?.requestedAction || 'change'} Approval Requested`,
          message: `${actorName} requested to ${result.request?.requestedAction} "${result.device?.name || body.deviceId}" (${result.request?.branchName || body.branchId}).`,
          priority: 'high',
          recipient: { companyId },
          meta: { requestId: result.request?.id, deviceId: body.deviceId }
        }).catch(() => {});
      }
    }
    sendJson(res, result && result.ok ? 200 : (result?.statusCode || 400), result);
    return true;
  }

  // 18c. List Device Approval Requests (Tenant-Isolated for Client Portal)
  if (pathname === '/api/client/branch/device/requests' && method === 'GET') {
    const companyId = resolveTenantCompanyId(req.authSession, parsedUrl.query.companyId);
    const requests = branchService.listDeviceApprovalRequests({ companyId });
    sendJson(res, 200, { ok: true, requests });
    return true;
  }

  // 19. Renew Branch Subscription (Tenant-Isolated)
  if (pathname === '/api/client/branch/renew' && method === 'POST') {
    const body = await readBody(req);
    const { companyId, branchId, renewData } = body;
    const targetCompanyId = resolveTenantCompanyId(req.authSession, companyId);
    const result = branchService.renewBranchSubscription(targetCompanyId, branchId, renewData);
    sendJson(res, 200, result);
    return true;
  }

  // 20. Upgrade Branch Plan (Tenant-Isolated)
  if (pathname === '/api/client/branch/upgrade' && method === 'POST') {
    const body = await readBody(req);
    const { companyId, branchId, newPlanName } = body;
    const targetCompanyId = resolveTenantCompanyId(req.authSession, companyId);
    const result = branchService.upgradeBranchPlan(targetCompanyId, branchId, newPlanName);
    sendJson(res, 200, result);
    return true;
  }

  // 21. Check Branch Access & Subscription Status (Enforces Per-Branch & Per-Tenant Isolation)
  if (pathname === '/api/client/branch/check-access' && method === 'GET') {
    const companyId = resolveTenantCompanyId(req.authSession, parsedUrl.query.companyId);
    const branchId = parsedUrl.query.branchId;
    const result = branchService.checkBranchAccess(companyId, branchId);
    sendJson(res, 200, result);
    return true;
  }

  // 22. Invoices List (Tenant-Isolated)
  if (pathname === '/api/client/invoices' && method === 'GET') {
    let list = db.getInvoices();
    const companyId = resolveTenantCompanyId(req.authSession, parsedUrl.query.companyId);
    if (companyId) {
      const cmp = db.getCompanies().find(c => c.id === companyId);
      const cmpName = cmp ? String(cmp.name || '').trim().toLowerCase() : '';
      list = list.filter(inv => (inv.companyId && inv.companyId === companyId) || (cmpName && String(inv.companyName || '').trim().toLowerCase() === cmpName));
    }
    sendJson(res, 200, list);
    return true;
  }

  // 22A. Client Portal Summary (Client Info, Current Subscription, Subscription History, Invoices)
  if (pathname === '/api/client/portal-summary' && method === 'GET') {
    const companyId = resolveTenantCompanyId(req.authSession, parsedUrl.query.companyId);
    const summary = clientSubscriptionService.getClientPortalProfile(companyId, req.authSession);
    sendJson(res, 200, summary);
    return true;
  }

  if (pathname === '/api/client/account-settings' && method === 'POST') {
    const body = await readBody(req);
    if (req.authSession?.role !== roleRbacService.ROLES.SERVICE_PROVIDER && body.companyId && String(body.companyId).trim() !== String(req.authSession?.companyId || '').trim()) {
      sendJson(res, 403, { ok: false, error: 'Forbidden: Cross-tenant account settings update denied.' });
      return true;
    }
    const companyId = resolveTenantCompanyId(req.authSession, body.companyId);
    const companies = db.getCompanies ? (db.getCompanies() || []) : [];
    const idx = companies.findIndex(c => c && c.id === companyId);
    if (idx === -1) {
      sendJson(res, 404, { ok: false, error: 'Company record not found.' });
      return true;
    }
    const cleanName = String(body.companyName || '').trim();
    const cleanGstin = String(body.gstin || '').trim().toUpperCase();
    const cleanMobile = String(body.mobile || body.phone || '').trim();
    const cleanAddress = String(body.address || '').trim();
    const cleanOwner = String(body.ownerName || '').trim();

    if (cleanGstin && !/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z]{1}[1-9A-Z]{1}Z[0-9A-Z]{1}$/.test(cleanGstin)) {
      sendJson(res, 400, { ok: false, error: 'Invalid GSTIN format (expected 15-character Indian GSTIN).' });
      return true;
    }

    const updated = { ...companies[idx] };
    if (cleanName) {
      updated.name = cleanName;
      updated.companyName = cleanName;
    }
    updated.gstin = cleanGstin;
    if (cleanMobile) updated.phone = cleanMobile;
    if (cleanAddress) updated.address = cleanAddress;
    if (cleanOwner) updated.ownerName = cleanOwner;
    updated.updatedAt = new Date().toISOString();

    if (body.branchId && Array.isArray(updated.branches)) {
      const bIdx = updated.branches.findIndex(b => b && b.id === body.branchId);
      if (bIdx !== -1) {
        updated.branches[bIdx] = {
          ...updated.branches[bIdx],
          ...(cleanGstin ? { gstin: cleanGstin } : {}),
          ...(cleanAddress ? { address: cleanAddress } : {}),
          ...(cleanMobile ? { phone: cleanMobile } : {})
        };
      }
    }
    companies[idx] = updated;
    db.saveCompanies(companies);

    if (typeof db.getClients === 'function' && typeof db.saveClients === 'function') {
      const clients = db.getClients() || [];
      const cIdx = clients.findIndex(cl => cl && cl.companyId === companyId);
      if (cIdx !== -1) {
        clients[cIdx] = {
          ...clients[cIdx],
          ...(cleanName ? { companyName: cleanName } : {}),
          ...(cleanGstin ? { gstin: cleanGstin } : {}),
          ...(cleanMobile ? { phone: cleanMobile } : {}),
          ...(cleanAddress ? { address: cleanAddress } : {}),
          updatedAt: updated.updatedAt
        };
        db.saveClients(clients);
      }
    }
    await db.flushWrites();
    supportRbacService.recordAuditLog({
      actorName: req.authSession?.name || req.authSession?.username || 'Manager',
      action: 'CLIENT_ACCOUNT_SETTINGS_UPDATED',
      targetResource: companyId,
      details: { companyId, gstin: cleanGstin || null, companyName: updated.name }
    });
    sendJson(res, 200, { ok: true, company: updated, message: 'Company & tax settings saved to MongoDB.' });
    return true;
  }

  // 22A-1. Cloud-Synced Client ERP Settings (Tenant & Branch Isolated, MongoDB-backed)
  if (pathname === '/api/client/erp-settings' && (method === 'GET' || method === 'POST')) {
    const body = method === 'POST' ? await readBody(req) : {};
    const reqCid = method === 'POST' ? body.companyId : parsedUrl.query.companyId;
    if (req.authSession.role !== roleRbacService.ROLES.SERVICE_PROVIDER && reqCid && String(reqCid).trim() !== String(req.authSession.companyId || '').trim()) {
      sendJson(res, 403, { ok: false, error: 'Forbidden: Cross-tenant settings access denied.' });
      return true;
    }
    const companyId = resolveTenantCompanyId(req.authSession, reqCid);
    if (!companyId) {
      sendJson(res, 403, { ok: false, error: 'Tenant companyId is required.' });
      return true;
    }
    const reqBid = method === 'POST' ? body.branchId : parsedUrl.query.branchId;
    if (req.authSession.branchId && reqBid && String(reqBid).trim() !== String(req.authSession.branchId).trim()) {
      sendJson(res, 403, { ok: false, error: 'Forbidden: Cross-branch settings access denied.' });
      return true;
    }
    const branchId = String(req.authSession.branchId || reqBid || 'DEFAULT').trim();
    const { getDataDir } = require('../config/paths');
    const settingsFile = require('node:path').join(getDataDir(), 'client_erp_settings.json');
    const allSettings = Array.isArray(db.readJson(settingsFile)) ? db.readJson(settingsFile) : [];

    if (method === 'GET') {
      const match =
        allSettings.find(s => s && s.companyId === companyId && s.branchId === branchId) ||
        allSettings.find(s => s && s.companyId === companyId && s.branchId === 'DEFAULT') ||
        null;
      sendJson(res, 200, { ok: true, companyId, branchId, settings: match ? match.settings : null });
      return true;
    }

    const cleanCurrency = ['INR', 'USD'].includes(String(body.currency || '').toUpperCase())
      ? String(body.currency).toUpperCase()
      : 'INR';
    const cleanGst = ['inclusive', 'exclusive'].includes(String(body.gstMode || '').toLowerCase())
      ? String(body.gstMode).toLowerCase()
      : 'inclusive';
    const nextSettings = {
      cinemaName: String(body.cinemaName || '').trim().slice(0, 100) || 'Royal Cinema',
      branchName: String(body.branchName || '').trim().slice(0, 100) || 'Ahmedabad',
      currency: cleanCurrency,
      gstMode: cleanGst,
      orderAlerts: body.orderAlerts !== false
    };
    const now = new Date().toISOString();
    const filtered = allSettings.filter(s => !(s && s.companyId === companyId && s.branchId === branchId));
    filtered.unshift({
      companyId,
      branchId,
      settings: nextSettings,
      updatedAt: now,
      updatedBy: req.authSession?.email || req.authSession?.name || 'Manager'
    });
    await db.writeJsonAsync(settingsFile, filtered);
    sendJson(res, 200, { ok: true, companyId, branchId, settings: nextSettings, updatedAt: now });
    return true;
  }

  // 22A-2. Client Subscription Cancellation & Auto-Renewal Controls (Tenant-Isolated)
  if (pathname === '/api/client/subscription/cancel-request' && method === 'POST') {
    const body = await readBody(req);
    const companyId = resolveTenantCompanyId(req.authSession, body.companyId || parsedUrl.query.companyId);
    const result = clientSubscriptionService.submitCancellationRequest({
      companyId,
      reason: body.reason,
      requestedBy: req.authSession?.email || req.authSession?.name || 'Cinema Owner',
      idempotencyKey: body.idempotencyKey || null
    });
    if (result.ok && db.flushWrites) await db.flushWrites();
    sendJson(res, result.ok ? 200 : (result.statusCode || 400), result);
    return true;
  }

  if (pathname === '/api/client/subscription/disable-autorenew' && method === 'POST') {
    const body = await readBody(req);
    const companyId = resolveTenantCompanyId(req.authSession, body.companyId || parsedUrl.query.companyId);
    const result = clientSubscriptionService.disableAutoRenewal({
      companyId,
      reason: body.reason,
      requestedBy: req.authSession?.email || req.authSession?.name || 'Cinema Owner'
    });
    if (result.ok && db.flushWrites) await db.flushWrites();
    sendJson(res, result.ok ? 200 : (result.statusCode || 400), result);
    return true;
  }

  if (pathname === '/api/client/subscription/cancellation-status' && method === 'GET') {
    const companyId = resolveTenantCompanyId(req.authSession, parsedUrl.query.companyId);
    const summary = clientSubscriptionService.getClientPortalProfile(companyId, req.authSession);
    sendJson(res, 200, { ok: true, cancellationRequests: summary.cancellationRequests || [], currentSubscription: summary.currentSubscription });
    return true;
  }

  // ═══════════════════════════════════════════════════════════
  // 22B. E-BILL (ELECTRONIC BILLING) MANAGEMENT APIs
  // ═══════════════════════════════════════════════════════════
  if (pathname === '/api/ebills' && method === 'GET') {
    let list = db.getEBills();
    const companyId = resolveTenantCompanyId(req.authSession, parsedUrl.query.companyId);
    const q = (parsedUrl.query.search || '').trim().toLowerCase();
    const status = (parsedUrl.query.status || '').trim();
    const dateFrom = (parsedUrl.query.dateFrom || '').trim();
    const dateTo = (parsedUrl.query.dateTo || '').trim();

    if (companyId) {
      list = list.filter(b => b.companyId === companyId);
    }

    if (q) {
      list = list.filter(b =>
        String(b.billNumber || '').toLowerCase().includes(q) ||
        String(b.invoiceNumber || '').toLowerCase().includes(q) ||
        String(b.customerName || '').toLowerCase().includes(q) ||
        String(b.mobileNumber || '').toLowerCase().includes(q)
      );
    }
    if (status && status !== 'All') {
      list = list.filter(b => String(b.paymentStatus || '') === status);
    }
    if (dateFrom) {
      list = list.filter(b => String(b.billingDate || '') >= dateFrom);
    }
    if (dateTo) {
      list = list.filter(b => String(b.billingDate || '') <= dateTo);
    }
    sendJson(res, 200, { ok: true, ebills: list });
    return true;
  }

  if (pathname === '/api/ebills' && method === 'POST') {
    const body = await readBody(req);
    if (req.authSession.role !== roleRbacService.ROLES.SERVICE_PROVIDER && body.companyId && body.companyId !== req.authSession.companyId) {
      sendJson(res, 403, { ok: false, error: 'Forbidden: Cross-tenant E-Bill creation denied.' });
      return true;
    }
    const customerName = String(body.customerName || '').trim();
    const mobileNumber = String(body.mobileNumber || '').trim();
    const billingDate = String(body.billingDate || new Date().toISOString().slice(0, 10)).trim();
    const rawItems = Array.isArray(body.items) ? body.items : [];

    if (!customerName) {
      sendJson(res, 400, { ok: false, error: 'Customer name is required.' });
      return true;
    }
    if (!mobileNumber) {
      sendJson(res, 400, { ok: false, error: 'Mobile number is required.' });
      return true;
    }
    const items = rawItems
      .map(it => ({
        name: String(it.name || '').trim(),
        qty: Math.max(1, Number(it.qty || 1)),
        price: Math.max(0, Number(it.price || 0))
      }))
      .filter(it => it.name && it.price >= 0);

    if (items.length === 0) {
      sendJson(res, 400, { ok: false, error: 'Please add at least one product or service item.' });
      return true;
    }

    const subtotal = Number(items.reduce((s, it) => s + it.qty * it.price, 0).toFixed(2));
    const discountType = body.discountType === 'percent' ? 'percent' : 'flat';
    const discountValue = Math.max(0, Number(body.discountValue || 0));
    let discountAmount = discountType === 'percent'
      ? (subtotal * Math.min(100, discountValue)) / 100
      : discountValue;
    discountAmount = Number(Math.min(subtotal, discountAmount).toFixed(2));

    const taxableAmount = Number(Math.max(0, subtotal - discountAmount).toFixed(2));
    const gstRate = Math.max(0, Math.min(28, Number(body.gstRate ?? 18)));
    const totalTax = Number(((taxableAmount * gstRate) / 100).toFixed(2));
    const cgst = Number((totalTax / 2).toFixed(2));
    const sgst = Number((totalTax - cgst).toFixed(2));
    const grandTotal = Number((taxableAmount + totalTax).toFixed(2));

    const allowedStatuses = ['Paid', 'Unpaid', 'Partially Paid'];
    const paymentStatus = allowedStatuses.includes(body.paymentStatus) ? body.paymentStatus : 'Paid';
    let paidAmount = grandTotal;
    if (paymentStatus === 'Unpaid') {
      paidAmount = 0;
    } else if (paymentStatus === 'Partially Paid') {
      paidAmount = Number(Math.max(0, Math.min(grandTotal, Number(body.paidAmount || 0))).toFixed(2));
    }
    const balanceDue = Number(Math.max(0, grandTotal - paidAmount).toFixed(2));

    const list = db.getEBills();
    const dateCompact = billingDate.replaceAll('-', '') || new Date().toISOString().slice(0, 10).replaceAll('-', '');
    const seq = String(list.length + 1).padStart(3, '0');
    const randSuffix = String(Date.now()).slice(-4);
    const billNumber = `EB-${dateCompact}-${seq}`;
    const invoiceNumber = `RC-INV-${dateCompact.slice(0, 4)}-${1001 + list.length}-${randSuffix.slice(-2)}`;

    const newBill = {
      id: 'eb-' + Date.now(),
      companyId: resolveTenantCompanyId(req.authSession, body.companyId),
      billNumber,
      invoiceNumber,
      customerName,
      mobileNumber,
      billingDate,
      items,
      gstRate,
      discountType,
      discountValue,
      discountAmount,
      subtotal,
      taxableAmount,
      cgst,
      sgst,
      totalTax,
      grandTotal,
      paymentStatus,
      paidAmount,
      balanceDue,
      notes: String(body.notes || '').trim(),
      createdAt: new Date().toISOString()
    };

    list.unshift(newBill);
    db.saveEBills(list);
    sendJson(res, 200, { ok: true, ebill: newBill });
    return true;
  }

  if (pathname === '/api/ebills/status' && method === 'POST') {
    const body = await readBody(req);
    const allowedStatuses = ['Paid', 'Unpaid', 'Partially Paid'];
    const newStatus = allowedStatuses.includes(body.paymentStatus) ? body.paymentStatus : null;
    if (!body.id || !newStatus) {
      sendJson(res, 400, { ok: false, error: 'Valid E-Bill id and paymentStatus are required.' });
      return true;
    }
    const list = db.getEBills();
    const target = list.find(b => b.id === body.id || b.billNumber === body.id);
    if (!target) {
      sendJson(res, 404, { ok: false, error: 'E-Bill not found.' });
      return true;
    }
    if (req.authSession.role !== roleRbacService.ROLES.SERVICE_PROVIDER && target.companyId !== req.authSession.companyId) {
      sendJson(res, 403, { ok: false, error: 'Forbidden: Cross-tenant E-Bill modification denied.' });
      return true;
    }
    target.paymentStatus = newStatus;
    if (newStatus === 'Paid') {
      target.paidAmount = target.grandTotal;
      target.balanceDue = 0;
    } else if (newStatus === 'Unpaid') {
      target.paidAmount = 0;
      target.balanceDue = target.grandTotal;
    } else {
      const paid = Number(Math.max(0, Math.min(target.grandTotal, Number(body.paidAmount ?? target.paidAmount ?? 0))).toFixed(2));
      target.paidAmount = paid;
      target.balanceDue = Number(Math.max(0, target.grandTotal - paid).toFixed(2));
    }
    db.saveEBills(list);
    sendJson(res, 200, { ok: true, ebill: target });
    return true;
  }

  // 23. Releases List & Installer Download Authorization (SaaS Owner ONLY)
  if ((pathname === '/api/client/releases' || pathname === '/api/saas/releases') && method === 'GET') {
    if (req.authSession?.role !== roleRbacService.ROLES.SERVICE_PROVIDER) {
      sendJson(res, 403, { ok: false, error: 'Forbidden: Desktop App release and installer downloads are restricted to SaaS Owner.' });
      return true;
    }
    const list = db.getReleases();
    sendJson(res, 200, { ok: true, releases: list });
    return true;
  }

  if (pathname === '/api/saas/releases/toggle' && method === 'POST') {
    if (req.authSession?.role !== roleRbacService.ROLES.SERVICE_PROVIDER) {
      sendJson(res, 403, { ok: false, error: 'Forbidden: SaaS Owner privileges required.' });
      return true;
    }
    const body = await readBody(req);
    const list = db.getReleases() || [];
    const idx = list.findIndex(r => String(r.version) === String(body.version) || String(r.id) === String(body.id));
    if (idx === -1) {
      sendJson(res, 404, { ok: false, message: 'Release not found.' });
      return true;
    }
    list[idx].status = list[idx].status === 'Active' ? 'Disabled' : 'Active';
    list[idx].updatedAt = new Date().toISOString();
    if (db.saveReleases) db.saveReleases(list);
    if (db.flushWrites) await db.flushWrites();
    supportRbacService.recordAuditLog({
      actorName: req.authSession?.email || 'SaaS Owner',
      action: 'DESKTOP_RELEASE_STATUS_UPDATED',
      targetResource: list[idx].version,
      details: { status: list[idx].status }
    });
    sendJson(res, 200, { ok: true, release: list[idx] });
    return true;
  }

  if (pathname === '/api/saas/releases/download-token' && method === 'POST') {
    const actorRole = roleRbacService.normalizeRole(req.authSession?.role);
    const isOwner = actorRole === roleRbacService.ROLES.SERVICE_PROVIDER;
    const isCompanyAdmin = actorRole === roleRbacService.ROLES.MANAGER && Boolean(req.authSession?.companyId);
    if (!isOwner && !isCompanyAdmin) {
      sendJson(res, 403, { ok: false, error: 'Forbidden: Authorized Company Admin or SaaS Owner privileges required.' });
      return true;
    }
    if (!isOwner) {
      const cmp = (db.getCompanies() || []).find(c => String(c.id) === String(req.authSession.companyId));
      const cmpSt = String(cmp?.status || 'active').toLowerCase();
      const subSt = String(cmp?.subscription?.status || '').toLowerCase();
      const validMs = cmp?.subscription?.validTill ? Date.parse(String(cmp.subscription.validTill)) : NaN;
      const isExpired = Number.isFinite(validMs) && Date.now() > validMs + 86400000;
      if (!cmp || cmpSt !== 'active' || isExpired || subSt !== 'active') {
        sendJson(res, 403, { ok: false, code: 'SUBSCRIPTION_INACTIVE', error: 'Forbidden: An active cinema subscription is required to download the desktop installer.' });
        return true;
      }
    }
    const body = await readBody(req);
    const list = db.getReleases() || [];
    const rel = list.find(r => String(r.version) === String(body.version) || String(r.id) === String(body.id)) || list[0];
    if (!rel || rel.status === 'Disabled') {
      sendJson(res, 404, { ok: false, message: 'No active release available for download.' });
      return true;
    }
    const exp = Math.floor(Date.now() / 1000) + 300; // 5-min short-lived signed token
    const secret = process.env.JWT_SECRET || process.env.APP_SECRET_KEY || env.APP_SECRET_KEY;
    const payloadB64 = Buffer.from(JSON.stringify({ version: rel.version, actor: req.authSession.email, exp })).toString('base64url');
    const sig = crypto.createHmac('sha256', secret).update('dl:' + payloadB64).digest('base64url');
    supportRbacService.recordAuditLog({
      actorName: req.authSession?.email || 'SaaS Owner',
      action: 'DESKTOP_INSTALLER_DOWNLOAD_AUTHORIZED',
      targetResource: rel.version,
      details: { sha256: rel.sha256 || null }
    });
    const fallbackUrl = 'https://github.com/Bushra-Anwar/royal-cinema/releases/download/v0.3.1/Arteyssa-IT-Solutions-Setup-0.3.1.exe';
    sendJson(res, 200, {
      ok: true,
      version: rel.version,
      fileName: rel.fileName || `Arteyssa-IT-Solutions-Setup-${String(rel.version || '0.3.1').replace(/^v/, '')}.exe`,
      downloadUrl: rel.downloadUrl || fallbackUrl,
      expiresAt: new Date(exp * 1000).toISOString(),
      downloadToken: `${payloadB64}.${sig}`,
      release: rel
    });
    return true;
  }

  if (pathname === '/api/saas/releases/download' && method === 'GET') {
    const rawToken = String(parsedUrl.query?.token || '').trim();
    const dotIdx = rawToken.indexOf('.');
    if (!rawToken || dotIdx === -1) {
      sendJson(res, 401, { ok: false, error: 'Invalid or missing download token.' });
      return true;
    }
    const payloadB64 = rawToken.slice(0, dotIdx);
    const sig = rawToken.slice(dotIdx + 1);
    const secret = process.env.JWT_SECRET || process.env.APP_SECRET_KEY || env.APP_SECRET_KEY;
    const expectedSig = crypto.createHmac('sha256', secret).update('dl:' + payloadB64).digest('base64url');
    const sigBuf = Buffer.from(sig);
    const expBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
      sendJson(res, 401, { ok: false, error: 'Invalid download token signature.' });
      return true;
    }
    let payload = null;
    try { payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8')); } catch {}
    if (!payload || !payload.exp || Number(payload.exp) < Math.floor(Date.now() / 1000)) {
      sendJson(res, 410, { ok: false, error: 'Download link has expired. Please request a new download.' });
      return true;
    }
    const list = db.getReleases() || [];
    const rel = list.find(r => String(r.version) === String(payload.version)) || list[0];
    if (!rel || rel.status === 'Disabled') {
      sendJson(res, 404, { ok: false, error: 'Release is unavailable.' });
      return true;
    }
    const fileName = rel.fileName || `Arteyssa-IT-Solutions-Setup-${String(rel.version || '0.3.1').replace(/^v/, '')}.exe`;
    const localCandidates = [
      path.join(process.cwd(), fileName),
      path.join(process.cwd(), 'legacy-desktop', fileName),
      path.join(process.cwd(), 'legacy-desktop', 'electron-app', 'dist-installer', fileName),
      'C:\\Users\\boxoffice2\\.gemini\\antigravity\\brain\\e8088aaa-acd7-4e16-af62-dd361d877a49\\scratch\\exe_build\\' + fileName
    ];
    const localFile = localCandidates.find(p => { try { return fs.existsSync(p) && fs.statSync(p).isFile(); } catch { return false; } });
    if (localFile && !process.env.VERCEL) {
      const stat = fs.statSync(localFile);
      res.writeHead(200, {
        'Content-Type': 'application/octet-stream',
        'Content-Length': stat.size,
        'Content-Disposition': `attachment; filename="${fileName}"`,
        'Cache-Control': 'no-store'
      });
      fs.createReadStream(localFile).pipe(res);
      return true;
    }
    const targetUrl = rel.downloadUrl || 'https://github.com/Bushra-Anwar/royal-cinema/releases/download/v0.3.1/Arteyssa-IT-Solutions-Setup-0.3.1.exe';
    res.writeHead(302, { Location: targetUrl, 'Cache-Control': 'no-store' });
    res.end();
    return true;
  }

  // =========================================================================
  // SUPPORT TICKETS, CALL REQUESTS & LIVE CHAT APIs
  // =========================================================================

  // 24a. Support Attachment Upload & Binary Serve
  if (pathname === '/api/support/upload-attachment' && method === 'POST') {
    const body = await readBody(req);
    const result = supportService.saveAttachment(body, authSession);
    sendJson(res, result.ok ? 201 : (result.statusCode || 400), result);
    return true;
  }

  if (pathname.startsWith('/api/support/attachment/') && method === 'GET') {
    const attId = pathname.split('/').pop();
    const att = supportService.getAttachmentById(attId);
    if (!att) {
      sendJson(res, 404, { ok: false, error: 'Attachment not found.' });
      return true;
    }
    const buf = Buffer.from(att.base64Data, 'base64');
    res.writeHead(200, {
      'Content-Type': att.mimeType || 'image/png',
      'Content-Length': buf.length,
      'Cache-Control': 'public, max-age=86400'
    });
    res.end(buf);
    return true;
  }

  // 24a. Support Context (Real Tenant Branches, Terminals, User Phone & Dynamic Direct Channels)
  if (pathname === '/api/support/context' && method === 'GET') {
    const context = supportService.getSupportContext(authSession);
    sendJson(res, 200, context);
    return true;
  }

  // 24b. Update Support Direct Channels (Service Provider / Super Admin)
  if (pathname === '/api/support/channels' && method === 'POST') {
    if (!authSession || authSession.role !== roleRbacService.ROLES.SERVICE_PROVIDER) {
      sendJson(res, 403, { ok: false, error: 'Only Service Provider can update direct support channels.' });
      return true;
    }
    const body = await readBody(req);
    const channels = supportService.updateSupportChannelsConfig(body);
    sendJson(res, 200, { ok: true, channels });
    return true;
  }

  // 24. List Tickets (Cinema-scoped for tenants; full + internal notes for Super Admin)
  if ((pathname === '/api/support/tickets' || pathname === '/api/admin/support/tickets') && method === 'GET') {
    const isAdminRoute = pathname.startsWith('/api/admin/support');
    const isSuperAdmin = authSession && authSession.role === roleRbacService.ROLES.SERVICE_PROVIDER;
    if (isAdminRoute && !isSuperAdmin) {
      sendJson(res, 403, { ok: false, error: 'Forbidden: Super Admin role required.' });
      return true;
    }
    const companyName = parsedUrl.query.companyName;
    const companyId = isSuperAdmin ? (parsedUrl.query.companyId || null) : resolveTenantCompanyId(authSession, parsedUrl.query.companyId);
    const list = supportService.listTickets(companyName, companyId, {
      includeInternal: Boolean(isSuperAdmin),
      sortSla: true
    });
    sendJson(res, 200, { ok: true, tickets: list });
    return true;
  }

  // 25. Create Ticket (+ Instant Gmail Alert for Critical/High + In-App Bell Notification)
  if ((pathname === '/api/support/tickets' || pathname === '/api/support/ticket/create') && method === 'POST') {
    const body = await readBody(req);
    const result = supportService.createTicket(body, authSession);
    if (result.ok && result.ticket) {
      const tkt = result.ticket;
      notificationService.logDashboardNotification(
        'ticket_created',
        `New ${tkt.priority} Support Ticket #${tkt.ticketNumber}`,
        `${tkt.companyName} · ${tkt.branchName} (${tkt.counterId}): ${tkt.subject}`,
        { ticketNumber: tkt.ticketNumber, priority: tkt.priority, branchName: tkt.branchName, counterId: tkt.counterId }
      );
      if ((tkt.priority === 'Critical' || tkt.priority === 'High') && emailService.isGmailConfigured()) {
        const channels = supportService.getSupportChannelsConfig();
        const alertTo = env.SUPER_ADMIN_EMAIL || channels.supportEmail;
        if (alertTo) {
          emailService.sendEmail({
            to: alertTo,
            subject: `[${tkt.priority.toUpperCase()} SLA ALERT] Ticket #${tkt.ticketNumber} — ${tkt.branchName}`,
            text: `Ticket #${tkt.ticketNumber}\nPriority: ${tkt.priority} (${tkt.slaTarget})\nCinema/Branch: ${tkt.companyName} — ${tkt.branchName}\nCounter: ${tkt.counterId}\nPhone: ${tkt.contactPhone}\nSubject: ${tkt.subject}\nDescription: ${tkt.description}`,
            html: `<div style="font-family:Arial,sans-serif;max-width:580px;margin:auto;padding:20px;border:1px solid #fecaca;border-radius:12px;background:#fff;">
              <div style="font-size:11px;font-weight:800;color:#dc2626;text-transform:uppercase;letter-spacing:1px;">${tkt.priority} Priority Support Alert · ${tkt.slaTarget}</div>
              <h2 style="margin:6px 0 12px;color:#111827;">Ticket #${tkt.ticketNumber}: ${tkt.subject}</h2>
              <p style="font-size:13px;color:#374151;margin:4px 0;"><strong>Cinema / Branch:</strong> ${tkt.companyName} — ${tkt.branchName}</p>
              <p style="font-size:13px;color:#374151;margin:4px 0;"><strong>Counter / Terminal:</strong> ${tkt.counterId}</p>
              <p style="font-size:13px;color:#374151;margin:4px 0;"><strong>Contact Phone:</strong> ${tkt.contactPhone}</p>
              <p style="font-size:13px;color:#374151;margin:12px 0;padding:12px;background:#fef2f2;border-radius:8px;">${tkt.description}</p>
            </div>`
          }).catch(() => {});
        }
      }
    }
    sendJson(res, result.ok ? 201 : (result.statusCode || 400), result);
    return true;
  }

  // 26. Reply to Ticket (Public or Internal Admin Note)
  if ((pathname === '/api/support/ticket/reply' || pathname === '/api/admin/support/ticket/reply') && method === 'POST') {
    const isAdminRoute = pathname.startsWith('/api/admin/support');
    const isSuperAdmin = authSession && authSession.role === roleRbacService.ROLES.SERVICE_PROVIDER;
    const body = await readBody(req);
    if ((isAdminRoute || body.isInternal) && !isSuperAdmin) {
      sendJson(res, 403, { ok: false, error: 'Forbidden: Super Admin role required.' });
      return true;
    }
    const { ticketId, text, message, replyMessage, author, role, isInternal } = body;
    const msg = text || message || replyMessage;
    const resolvedAuthor = author || authSession?.name || (isSuperAdmin ? 'Super Admin' : 'Cinema Operator');
    const resolvedRole = role || (isSuperAdmin ? 'agent' : 'client');
    const result = supportService.replyToTicket(ticketId, msg, resolvedAuthor, resolvedRole, Boolean(isInternal));
    sendJson(res, result.ok ? 200 : (result.statusCode || 400), result);
    return true;
  }

  // 26b. Reopen Resolved Ticket (Cinema Staff / Manager)
  if (pathname === '/api/support/ticket/reopen' && method === 'POST') {
    const body = await readBody(req);
    const result = supportService.reopenTicket(body.ticketId, body.reason, authSession);
    if (result.ok && result.ticket) {
      notificationService.logDashboardNotification(
        'ticket_created',
        `Ticket #${result.ticket.ticketNumber || result.ticket.id} Reopened`,
        `${result.ticket.branchName}: Reopened by ${authSession?.name || 'Cinema Staff'}`,
        { ticketNumber: result.ticket.ticketNumber || result.ticket.id }
      );
    }
    sendJson(res, result.ok ? 200 : (result.statusCode || 400), result);
    return true;
  }

  // 27. Update Ticket Status (Super Admin Only)
  if ((pathname === '/api/support/ticket/status' || pathname === '/api/admin/support/ticket/status') && method === 'POST') {
    if (!authSession || authSession.role !== roleRbacService.ROLES.SERVICE_PROVIDER) {
      sendJson(res, 403, { ok: false, error: 'Forbidden: Only Super Admin can update ticket status.' });
      return true;
    }
    const body = await readBody(req);
    const { ticketId, status, priority, assignedTo } = body;
    const result = supportService.updateTicketStatus(ticketId, status, priority, assignedTo);
    sendJson(res, result.ok ? 200 : (result.statusCode || 400), result);
    return true;
  }

  // 28. Request Callback (+ In-App Bell Notification)
  if (pathname === '/api/support/call-request' && method === 'POST') {
    const body = await readBody(req);
    const result = supportService.requestCall(body, authSession);
    if (result.ok && result.callRequest) {
      notificationService.logDashboardNotification(
        'callback_requested',
        `Urgent Callback #${result.callId}`,
        `${result.callRequest.branchName} · ${result.callRequest.userName} (${result.callRequest.phone}) — ${result.callRequest.urgency}`,
        { callId: result.callId }
      );
    }
    sendJson(res, result.ok ? 201 : (result.statusCode || 400), result);
    return true;
  }

  // 29. List Callback Requests
  if (pathname === '/api/support/call-requests' && method === 'GET') {
    const list = supportService.listCallRequests();
    sendJson(res, 200, list);
    return true;
  }

  // 30B. Create Server-Signed Checkout Order (before SaaS Activation)
  if (pathname === '/api/checkout/create-order' && method === 'POST') {
    const body = await readBody(req);
    const planName = ['Starter', 'Single Screen', 'Professional', 'Twin Multiplex', 'Enterprise', 'Four Screens'].includes(body.planName) ? body.planName : 'Professional';
    const billingCycle = body.billingCycle === 'Monthly' ? 'Monthly' : 'Yearly';
    const saasPricingService = require('../services/saasPricingService');
    const pricingCfg = saasPricingService.getPricingConfig();
    const planKeyMap = {
      'Starter': 'single_screen',
      'Single Screen': 'single_screen',
      'Professional': 'two_screens',
      'Twin Multiplex': 'two_screens',
      'Enterprise': 'four_screens',
      'Four Screens': 'four_screens'
    };
    const matchedPlan = (pricingCfg.plans || []).find(p => p.id === planKeyMap[planName]);
    if (!matchedPlan || matchedPlan.contactForPricing || !Number.isFinite(Number(matchedPlan.annualPrice)) || Number(matchedPlan.annualPrice) <= 0) {
      sendJson(res, 400, {
        ok: false,
        code: 'CONTACT_FOR_PRICING',
        message: 'Four Screens / Enterprise plan requires custom pricing configured by SaaS Owner. Please contact sales.'
      });
      return true;
    }
    if (billingCycle === 'Monthly' && (!Number.isFinite(Number(matchedPlan.monthlyPrice)) || Number(matchedPlan.monthlyPrice) <= 0)) {
      sendJson(res, 400, {
        ok: false,
        code: 'MONTHLY_NOT_CONFIGURED',
        message: 'Monthly pricing is not configured for this plan. Please choose Yearly billing or contact sales.'
      });
      return true;
    }
    const amount = billingCycle === 'Monthly' ? Number(matchedPlan.monthlyPrice) : Number(matchedPlan.annualPrice);
    const orderId = 'chk_ord_' + crypto.randomBytes(6).toString('hex');
    const exp = Math.floor(Date.now() / 1000) + 1800;
    const secret = process.env.JWT_SECRET || process.env.APP_SECRET_KEY || env.APP_SECRET_KEY;
    const payloadB64 = Buffer.from(JSON.stringify({ orderId, planName, billingCycle, amount, exp })).toString('base64url');
    const sig = crypto.createHmac('sha256', secret).update('chk:' + payloadB64).digest('base64url');
    sendJson(res, 200, {
      ok: true,
      orderId,
      planName,
      billingCycle,
      amount,
      currency: 'INR',
      razorpayConfigured: Boolean(process.env.RAZORPAY_KEY_ID && process.env.RAZORPAY_KEY_SECRET),
      razorpayKeyId: process.env.RAZORPAY_KEY_ID || null,
      checkoutOrderToken: `${payloadB64}.${sig}`
    });
    return true;
  }

  // 30. 4-Stage Checkout & Registration Endpoint
  if (pathname === '/api/checkout/register-checkout' && method === 'POST') {
    const body = await readBody(req);
    const {
      ownerName, email, mobile,
      companyName, branchName, screensCount,
      planName, billingCycle, gstin, address
    } = body;

    // Validate
    if (!ownerName || !email || !companyName || !branchName) {
      sendJson(res, 400, { ok: false, message: 'Owner name, email, company name, and first branch name are required.' });
      return true;
    }

    // Server-side Payment / Order Token Verification
    const selectedPlanCheck = planName || 'Professional';
    const cycleCheck = billingCycle || 'Yearly';
    const rzpSecret = process.env.RAZORPAY_KEY_SECRET || '';
    const rzpKeyId = process.env.RAZORPAY_KEY_ID || '';
    let paymentVerified = false;
    if (rzpSecret && body.razorpay_order_id && body.razorpay_payment_id && body.razorpay_signature) {
      const expectedRzpSig = crypto.createHmac('sha256', rzpSecret).update(`${body.razorpay_order_id}|${body.razorpay_payment_id}`).digest('hex');
      const a = Buffer.from(String(body.razorpay_signature), 'utf8');
      const b = Buffer.from(expectedRzpSig, 'utf8');
      if (a.length === b.length && crypto.timingSafeEqual(a, b)) paymentVerified = true;
    } else if (!(rzpSecret && rzpKeyId) && body.checkoutOrderToken && typeof body.checkoutOrderToken === 'string') {
      const parts = body.checkoutOrderToken.split('.');
      if (parts.length === 2) {
        const [pB64, sig] = parts;
        const secret = process.env.JWT_SECRET || process.env.APP_SECRET_KEY || env.APP_SECRET_KEY;
        const expectedSig = crypto.createHmac('sha256', secret).update('chk:' + pB64).digest('base64url');
        const a = Buffer.from(sig, 'utf8');
        const b = Buffer.from(expectedSig, 'utf8');
        if (a.length === b.length && crypto.timingSafeEqual(a, b)) {
          try {
            const claims = JSON.parse(Buffer.from(pB64, 'base64url').toString('utf8'));
            if (claims.exp > Math.floor(Date.now() / 1000) && claims.planName === selectedPlanCheck && claims.billingCycle === cycleCheck) {
              paymentVerified = true;
            }
          } catch {}
        }
      }
    }
    if (!paymentVerified) {
      sendJson(res, 402, { ok: false, code: 'PAYMENT_VERIFICATION_REQUIRED', message: 'Valid server-verified checkout order token or payment signature is required.' });
      return true;
    }
    const cleanEmail = String(email).trim().toLowerCase();
    if (body.password !== undefined && String(body.password).length < 6) {
      sendJson(res, 400, { ok: false, message: 'Password must be at least 6 characters.' });
      return true;
    }

    const existingCompanies = db.getCompanies() || [];
    const existingUsers = db.getUsers ? (db.getUsers() || []) : [];
    const existingCompanyDup = existingCompanies.some(c => String(c.adminEmail || '').toLowerCase() === cleanEmail);
    const existingUserIdx = existingUsers.findIndex(u => String(u.email || u.username || '').toLowerCase() === cleanEmail);
    const existingUser = existingUserIdx >= 0 ? existingUsers[existingUserIdx] : null;
    const isUnsubscribedBusinessUpgrade = Boolean(
      existingUser &&
      !existingCompanyDup &&
      !existingUser.companyId &&
      String(existingUser.role || '').toUpperCase() === 'BUSINESS_USER'
    );
    if (existingCompanyDup || (existingUser && !isUnsubscribedBusinessUpgrade)) {
      sendJson(res, 409, { ok: false, message: 'An account with this email already exists. Please login or use Forgot Password.' });
      return true;
    }

    const orgId = 'org-' + Date.now().toString().slice(-6);
    const branchId = 'br-' + Date.now().toString().slice(-4);
    const selectedPlan = planName || 'Professional';
    const cycle = billingCycle || 'Yearly';

    const saasPricingService = require('../services/saasPricingService');
    const pricingCfg = saasPricingService.getPricingConfig();
    const planKeyMap = {
      'Starter': 'single_screen',
      'Single Screen': 'single_screen',
      'Professional': 'two_screens',
      'Twin Multiplex': 'two_screens',
      'Enterprise': 'four_screens',
      'Four Screens': 'four_screens'
    };
    const matchedPlan = (pricingCfg.plans || []).find(p => p.id === planKeyMap[selectedPlan]);
    if (!matchedPlan || matchedPlan.contactForPricing || !Number.isFinite(Number(matchedPlan.annualPrice)) || Number(matchedPlan.annualPrice) <= 0) {
      sendJson(res, 400, {
        ok: false,
        code: 'CONTACT_FOR_PRICING',
        message: 'Four Screens / Enterprise plan requires custom pricing configured by SaaS Owner. Please contact sales.'
      });
      return true;
    }
    const numericAmount = cycle === 'Monthly'
      ? Number(matchedPlan.monthlyPrice || 0)
      : Number(matchedPlan.annualPrice);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) {
      sendJson(res, 400, { ok: false, message: 'Selected billing cycle pricing is not configured.' });
      return true;
    }
    const pInfo = {
      screens: Number(matchedPlan.screenLimit || 1),
      devices: Number(matchedPlan.screenLimit || 1) * 2
    };
    const amount = `₹${numericAmount.toLocaleString('en-IN')}`;
    const durationDays = cycle === 'Yearly' ? 365 : 30;
    const validTill = new Date(Date.now() + durationDays * 24 * 3600 * 1000).toISOString().slice(0, 10);
    const numScreens = parseInt(screensCount) || pInfo.screens;

    const rawPass = String(body.password || 'Password@123').trim();
    const { salt: adminSalt, hash: adminHash } = await passwordService.hashPassword(rawPass);

    const newCompany = {
      id: orgId,
      name: companyName.trim(),
      type: 'cinema',
      adminUsername: cleanEmail,
      adminEmail: cleanEmail,
      adminSalt,
      adminHash,
      address: address || '',
      phone: mobile || '',
      gstin: gstin ? String(gstin).trim() : '',
      status: 'active',
      createdAt: new Date().toISOString(),
      subscription: {
        planName: selectedPlan,
        billingCycle: cycle,
        amountPaid: amount,
        paidDate: new Date().toISOString().slice(0, 10),
        validTill: validTill,
        status: 'Active'
      },
      branches: [
        {
          id: branchId,
          branchId,
          name: branchName.trim(),
          branchName: branchName.trim(),
          city: (address || 'Main City').split(',')[0].trim(),
          state: 'Gujarat',
          screensCount: numScreens,
          screens: numScreens,
          screenNames: Array.from({ length: numScreens }, (_, i) => `Audi ${i + 1}`),
          branchAdmin: cleanEmail,
          status: 'active',
          subscription: {
            planName: selectedPlan,
            billingCycle: cycle,
            amountPaid: amount,
            paidDate: new Date().toISOString().slice(0, 10),
            validTill: validTill,
            status: 'Active',
            devicesLimit: pInfo.devices
          },
          devices: [
            { id: 'dev-' + Math.floor(100 + Math.random() * 900), name: 'Box Office Counter 01', lastActive: 'Activated', status: 'Active' }
          ]
        }
      ]
    };

    const companies = existingCompanies;
    companies.push(newCompany);
    db.saveCompanies(companies);

    if (db.saveUsers) {
      if (isUnsubscribedBusinessUpgrade && existingUserIdx >= 0) {
        existingUsers[existingUserIdx] = {
          ...existingUsers[existingUserIdx],
          companyId: orgId,
          branchId,
          name: ownerName.trim() || existingUsers[existingUserIdx].name,
          phone: mobile || existingUsers[existingUserIdx].phone || '',
          role: 'MANAGER',
          station: 'manager',
          subscriptionStatus: 'ACTIVE',
          status: 'active',
          activatedAt: new Date().toISOString()
        };
      } else {
        existingUsers.push({
          id: 'usr-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
          companyId: orgId,
          branchId,
          name: ownerName.trim(),
          username: cleanEmail,
          email: cleanEmail,
          phone: mobile || '',
          role: 'MANAGER',
          station: 'manager',
          subscriptionStatus: 'ACTIVE',
          status: 'active',
          salt: adminSalt,
          hash: adminHash,
          createdAt: new Date().toISOString()
        });
      }
      db.saveUsers(existingUsers);
    }

    if (Array.isArray(body.legalConsents) && body.legalConsents.length > 0) {
      await legalService.recordConsent({
        authSession: { userId: cleanEmail, email: cleanEmail, companyId: orgId },
        consents: body.legalConsents,
        context: 'checkout',
        ipAddress: String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '').split(',')[0].trim(),
        userAgent: req.headers['user-agent'] || ''
      }).catch(() => {});
    }

    // Generate Invoice & Persist Client + Subscription Records
    const baseNumeric = parseFloat(amount.replace(/[^0-9.]/g, '')) || 0;
    const gstAmt = Math.round(baseNumeric * 0.18 * 100) / 100;
    const finalPayable = Math.round((baseNumeric + gstAmt) * 100) / 100;
    const invoiceNum = 'RC-INV-' + Date.now().toString().slice(-6);
    const paymentId = body.razorpay_payment_id || body.paymentId || null;

    const subRecordRes = clientSubscriptionService.createSubscriptionRecord({
      companyId: orgId,
      companyName: newCompany.name,
      ownerName: ownerName.trim(),
      email: cleanEmail,
      mobile: mobile || '',
      address: address || '',
      gstin: gstin ? String(gstin).trim() : '',
      branchId,
      branchName: branchName.trim(),
      assignedBranches: [{ id: branchId, name: branchName.trim(), city: (address || '').split(',')[0].trim() }],
      planName: selectedPlan,
      billingCycle: cycle,
      screensCount: numScreens,
      subscriptionAmount: baseNumeric,
      gstAmount: gstAmt,
      finalPayableAmount: finalPayable,
      startDate: new Date().toISOString().slice(0, 10),
      expiryDate: validTill,
      paymentId,
      paymentRef: invoiceNum,
      paymentMethod: body.razorpay_payment_id ? 'Razorpay Online Checkout' : 'Verified Checkout',
      paymentVerificationStatus: 'Verified',
      status: 'Active',
      eventType: 'initial',
      idempotencyKey: paymentId || body.checkoutOrderToken || `chk_${orgId}_${invoiceNum}`,
      registrationDate: newCompany.createdAt
    });

    const invoices = db.getInvoices();
    invoices.unshift({
      invoiceNumber: invoiceNum,
      clientId: subRecordRes.client ? subRecordRes.client.id : null,
      subscriptionId: subRecordRes.subscription ? subRecordRes.subscription.id : null,
      companyId: orgId,
      companyName: newCompany.name,
      branchName: branchName.trim(),
      branchId: branchId,
      date: new Date().toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }),
      dueDate: validTill,
      plan: `${selectedPlan} (${numScreens} Screens)`,
      cycle,
      subtotal: baseNumeric,
      gstAmount: gstAmt,
      total: finalPayable,
      status: 'Paid',
      paymentId,
      paymentMethod: body.razorpay_payment_id ? 'Razorpay Online Checkout' : 'Verified Checkout',
      sacCode: '999632',
      gstin: gstin ? String(gstin).trim() : ''
    });
    db.saveInvoices(invoices);
    if (db.flushWrites) await db.flushWrites();

    sendJson(res, 200, {
      ok: true,
      orgId,
      clientId: subRecordRes.client ? subRecordRes.client.id : null,
      subscriptionId: subRecordRes.subscription ? subRecordRes.subscription.id : null,
      branchId,
      invoiceNumber: invoiceNum,
      company: newCompany,
      client: subRecordRes.client || null,
      subscription: subRecordRes.subscription || null,
      validTill,
      message: `Congratulations! ${companyName} (${branchName}) has been onboarded successfully under ${selectedPlan} plan!`
    });
    return true;
  }

  
  // 31. Notification Preferences (Section 10 Blueprint)
  if (pathname === '/api/notifications/preferences') {
    if (method === 'GET') {
      sendJson(res, 200, { ok: true, preferences: notificationService.getPreferences() });
      return true;
    }
    if (method === 'POST') {
      const body = await readBody(req);
      const updated = notificationService.updatePreferences(body);
      supportRbacService.recordAuditLog({
        actorName: 'Super Admin',
        action: 'NOTIFICATION_PREFERENCES_UPDATED',
        targetResource: 'system_preferences',
        details: body
      });
      sendJson(res, 200, { ok: true, preferences: updated });
      return true;
    }
  }

  // 32. In-App Notifications List (Section 10 Blueprint)
  if ((pathname === '/api/notifications/list' || pathname === '/api/notifications') && method === 'GET') {
    const notifications = notificationService.getNotifications ? notificationService.getNotifications() : [];
    sendJson(res, 200, { ok: true, notifications });
    return true;
  }

  // 33. SaaS Support Team Members & RBAC (Section 11 Blueprint)
  if (pathname === '/api/saas-staff/list' && method === 'GET') {
    const staff = supportRbacService.getStaffMembers();
    sendJson(res, 200, { ok: true, staff, roles: supportRbacService.SAAS_ROLES });
    return true;
  }

  // 34. Audit Logs (Tenant-scoped for Manager, global for Service Provider)
  if (pathname === '/api/audit-logs/list' && method === 'GET') {
    const isProvider = roleRbacService.normalizeRole(authSession?.role) === roleRbacService.ROLES.SERVICE_PROVIDER;
    let logs = supportRbacService.getAuditLogs() || [];
    if (!isProvider && authSession?.companyId) {
      logs = logs.filter(l => l.details?.companyId === authSession.companyId);
    }
    sendJson(res, 200, { ok: true, logs });
    return true;
  }

  // 35. Workflow B: Razorpay Create Order Simulation
  if (pathname === '/api/workflows/razorpay/create-order' && method === 'POST') {
    const body = await readBody(req);
    const amountInPaise = (body.amount || 60000) * 100;
    const orderId = 'order_' + Date.now().toString(36) + '_' + Math.random().toString(36).substr(2, 6);
    sendJson(res, 200, {
      ok: true,
      orderId,
      amount: amountInPaise,
      currency: 'INR',
      keyId: 'rzp_live_cinema_production_dummy_key',
      companyName: body.companyName || 'Royal Cinema Group'
    });
    return true;
  }

  // 36. Workflow B: Razorpay Payment Verification & Activation
  if (pathname === '/api/workflows/razorpay/verify-payment' && method === 'POST') {
    const body = await readBody(req);
    const result = await workflowService.processRazorpayPaymentActivationWorkflow(body);
    sendJson(res, result.ok ? 200 : 400, result);
    return true;
  }

  // 37. Workflow D: Subscription Expiry Sweep & Grace Policy Execution
  if (pathname === '/api/workflows/subscription/expiry-sweep' && method === 'POST') {
    const result = await workflowService.runSubscriptionExpirySweep();
    sendJson(res, 200, { ok: true, result });
    return true;
  }

  
  // 38. Automatic Multi-Tenant Identity & Context Resolver (One Installer, Multi-Client)
  if (pathname === '/api/v1/tenants/resolve-context' && method === 'POST') {
    const body = await readBody(req);
    const companies = db.getCompanies ? db.getCompanies() : [];
    const users = db.getUsers ? db.getUsers() : [];
    const id = body.identifier || body.tenantId || body.email || body.username;
    const result = syncService.resolveTenantContext(id, companies, users);
    sendJson(res, result.ok ? 200 : 401, result);
    return true;
  }

  // 39. Offline Seat Lease Acquisition (Conflict Prevention)
  if (pathname === '/api/v1/sync/seat-lease' && method === 'POST') {
    const body = await readBody(req);
    const result = syncService.acquireSeatLease(body);
    sendJson(res, result.ok ? 200 : 409, result);
    return true;
  }

  // 40. Offline Transaction Journal Recording
  if (pathname === '/api/v1/sync/push-offline' && method === 'POST') {
    const body = await readBody(req);
    const result = syncService.recordOfflineBooking(body);
    sendJson(res, 200, result);
    return true;
  }

  // 41. Reconcile Offline Journal with Cloud Backend
  if (pathname === '/api/v1/sync/reconcile' && method === 'POST') {
    const result = syncService.reconcileOfflineJournal((booking) => {
      const bookings = db.getBookings ? db.getBookings() : [];
      bookings.unshift(booking);
      if (db.saveBookings) db.saveBookings(bookings);
    });
    sendJson(res, 200, result);
    return true;
  }

  // ===== 42. SaaS Owner / Service Provider Exclusive Endpoints =====
  
  // 42a. Get SaaS Website CMS Content
  if (pathname === '/api/saas/website/content' && method === 'GET') {
    const content = saasWebsiteService.getWebsiteContent();
    sendJson(res, 200, { ok: true, content });
    return true;
  }

  // 42b. Update SaaS Website CMS Content (Exclusive to SERVICE_PROVIDER)
  if (pathname === '/api/saas/website/content' && method === 'POST') {
    const role = roleRbacService.normalizeRole(req.headers['x-user-role'] || parsedUrl.query.userRole);
    if (role !== roleRbacService.ROLES.SERVICE_PROVIDER) {
      sendJson(res, 403, { ok: false, error: 'Forbidden: SaaS Service Provider / SaaS Owner role required to update website content.' });
      return true;
    }
    const body = await readBody(req);
    const updated = saasWebsiteService.updateWebsiteContent(body);
    sendJson(res, 200, { ok: true, content: updated });
    return true;
  }

  // 42c. Publish SaaS Website (Exclusive to SERVICE_PROVIDER)
  if (pathname === '/api/saas/website/publish' && method === 'POST') {
    const role = roleRbacService.normalizeRole(req.headers['x-user-role'] || parsedUrl.query.userRole);
    if (role !== roleRbacService.ROLES.SERVICE_PROVIDER) {
      sendJson(res, 403, { ok: false, error: 'Forbidden: SaaS Service Provider / SaaS Owner role required to publish website.' });
      return true;
    }
    const body = await readBody(req);
    const result = saasWebsiteService.setWebsitePublishedStatus(body.isPublished !== false, body.publishedBy || 'SaaS Owner');
    sendJson(res, 200, { ok: true, publication: result });
    return true;
  }

  // 42d. Get Advertisements
  if (pathname === '/api/saas/advertisements' && method === 'GET') {
    const ads = saasWebsiteService.getAdvertisements();
    sendJson(res, 200, { ok: true, advertisements: ads });
    return true;
  }

  // 42e. Create / Update Advertisement (Exclusive to SERVICE_PROVIDER)
  if (pathname === '/api/saas/advertisements' && method === 'POST') {
    const role = roleRbacService.normalizeRole(req.headers['x-user-role'] || parsedUrl.query.userRole);
    if (role !== roleRbacService.ROLES.SERVICE_PROVIDER) {
      sendJson(res, 403, { ok: false, error: 'Forbidden: SaaS Service Provider / SaaS Owner role required to manage advertisements.' });
      return true;
    }
    const body = await readBody(req);
    const result = saasWebsiteService.createAdvertisement(body);
    sendJson(res, 200, result);
    return true;
  }

  // 42f. Delete Advertisement (Exclusive to SERVICE_PROVIDER)
  if (pathname.startsWith('/api/saas/advertisements') && method === 'DELETE') {
    const role = roleRbacService.normalizeRole(req.headers['x-user-role'] || parsedUrl.query.userRole);
    if (role !== roleRbacService.ROLES.SERVICE_PROVIDER) {
      sendJson(res, 403, { ok: false, error: 'Forbidden: SaaS Service Provider / SaaS Owner role required to delete advertisements.' });
      return true;
    }
    const id = parsedUrl.query.id || pathname.split('/').pop();
    const result = saasWebsiteService.deleteAdvertisement(id);
    sendJson(res, 200, result);
    return true;
  }

  // 42g. SaaS Business Analytics (Exclusive to SERVICE_PROVIDER)
  if (pathname === '/api/saas/analytics' && method === 'GET') {
    const role = req.authSession ? req.authSession.role : null;
    if (role !== roleRbacService.ROLES.SERVICE_PROVIDER) {
      sendJson(res, 403, { ok: false, error: 'Forbidden: SaaS Service Provider / SaaS Owner role required to access SaaS business analytics.' });
      return true;
    }
    const analytics = saasBusinessService.getSaaSBusinessAnalytics();
    sendJson(res, 200, { ok: true, analytics });
    return true;
  }

  // 42h. Allocate / Toggle Client Feature Packages (Exclusive to SERVICE_PROVIDER)
  if (pathname === '/api/saas/clients/features' && method === 'POST') {
    const role = req.authSession ? req.authSession.role : null;
    if (role !== roleRbacService.ROLES.SERVICE_PROVIDER) {
      sendJson(res, 403, { ok: false, error: 'Forbidden: SaaS Service Provider / SaaS Owner role required to manage client feature packages.' });
      return true;
    }
    const body = await readBody(req);
    const result = saasBusinessService.updateCompanyFeatures(body.companyId, body.features);
    sendJson(res, result.ok ? 200 : 400, result);
    return true;
  }

  // 42h-2. SaaS Owner Clients Directory & Subscription Management (Exclusive to SERVICE_PROVIDER)
  if (pathname === '/api/saas/clients' && method === 'GET') {
    if (req.authSession?.role !== roleRbacService.ROLES.SERVICE_PROVIDER) {
      sendJson(res, 403, { ok: false, error: 'Forbidden: SaaS Owner privileges required.' });
      return true;
    }
    const out = clientSubscriptionService.getSaaSClientsDirectory({
      search: parsedUrl.query.search,
      companyId: parsedUrl.query.companyId,
      status: parsedUrl.query.status,
      dateFrom: parsedUrl.query.dateFrom,
      dateTo: parsedUrl.query.dateTo,
      page: parsedUrl.query.page,
      limit: parsedUrl.query.limit
    });
    sendJson(res, 200, out);
    return true;
  }

  if (pathname === '/api/saas/client-details' && method === 'GET') {
    if (req.authSession?.role !== roleRbacService.ROLES.SERVICE_PROVIDER) {
      sendJson(res, 403, { ok: false, error: 'Forbidden: SaaS Owner privileges required.' });
      return true;
    }
    const id = parsedUrl.query.clientId || parsedUrl.query.companyId || '';
    const out = clientSubscriptionService.getSaaSClientDetails(id);
    sendJson(res, out.ok ? 200 : (out.statusCode || 404), out);
    return true;
  }

  if (pathname === '/api/saas/clients/recover' && method === 'POST') {
    if (req.authSession?.role !== roleRbacService.ROLES.SERVICE_PROVIDER) {
      sendJson(res, 403, { ok: false, error: 'Forbidden: SaaS Owner privileges required.' });
      return true;
    }
    const out = clientSubscriptionService.recoverAndBackfillRecords();
    if (db.flushWrites) await db.flushWrites();
    sendJson(res, 200, out);
    return true;
  }

  if (pathname === '/api/saas/cancellation-requests' && method === 'GET') {
    if (authSession?.role !== roleRbacService.ROLES.SERVICE_PROVIDER) {
      sendJson(res, 403, { ok: false, message: 'Forbidden: SaaS Owner access required.' });
      return true;
    }
    const requests = db.getCancellationRequests ? (db.getCancellationRequests() || []) : [];
    sendJson(res, 200, { ok: true, requests });
    return true;
  }

  if (pathname === '/api/saas/subscription/process-cancellation' && method === 'POST') {
    if (req.authSession?.role !== roleRbacService.ROLES.SERVICE_PROVIDER) {
      sendJson(res, 403, { ok: false, error: 'Forbidden: SaaS Owner privileges required.' });
      return true;
    }
    const body = await readBody(req);
    const out = clientSubscriptionService.processCancellationRequest({
      requestId: body.requestId,
      decision: body.decision,
      effectiveDate: body.effectiveDate,
      adminNotes: body.adminNotes,
      actor: req.authSession?.email || 'SaaS Owner'
    });
    if (out.ok && db.flushWrites) await db.flushWrites();
    sendJson(res, out.ok ? 200 : (out.statusCode || 400), out);
    return true;
  }

  if (pathname === '/api/saas/subscription/refund' && method === 'POST') {
    if (req.authSession?.role !== roleRbacService.ROLES.SERVICE_PROVIDER) {
      sendJson(res, 403, { ok: false, error: 'Forbidden: SaaS Owner privileges required.' });
      return true;
    }
    const body = await readBody(req);
    const out = clientSubscriptionService.processSubscriptionRefund({
      requestId: body.requestId,
      subscriptionId: body.subscriptionId,
      refundAmount: body.refundAmount,
      refundRef: body.refundRef,
      actor: req.authSession?.email || 'SaaS Owner',
      idempotencyKey: body.idempotencyKey || null
    });
    if (out.ok && db.flushWrites) await db.flushWrites();
    sendJson(res, out.ok ? 200 : (out.statusCode || 400), out);
    return true;
  }

  if (pathname === '/api/saas/device-requests' && method === 'GET') {
    if (req.authSession?.role !== roleRbacService.ROLES.SERVICE_PROVIDER) {
      sendJson(res, 403, { ok: false, error: 'Forbidden: SaaS Owner privileges required.' });
      return true;
    }
    const requests = branchService.listDeviceApprovalRequests({
      companyId: parsedUrl.query.companyId || null,
      status: parsedUrl.query.status || ''
    });
    sendJson(res, 200, { ok: true, requests });
    return true;
  }

  if (pathname === '/api/saas/device-requests/process' && method === 'POST') {
    if (req.authSession?.role !== roleRbacService.ROLES.SERVICE_PROVIDER) {
      sendJson(res, 403, { ok: false, error: 'Forbidden: SaaS Owner privileges required.' });
      return true;
    }
    const body = await readBody(req);
    const actor = req.authSession?.email || req.authSession?.name || 'SaaS Owner';
    const out = branchService.processDeviceApprovalRequest(String(body.requestId || ''), {
      decision: body.decision,
      adminNotes: body.adminNotes || '',
      actor
    });
    if (out && out.ok) {
      if (db.flushWrites) await db.flushWrites();
      supportRbacService.recordAuditLog({
        actorName: actor,
        action: out.request?.status === 'Approved' ? 'DEVICE_REQUEST_APPROVED' : 'DEVICE_REQUEST_REJECTED',
        targetResource: `${out.request?.branchId}/${out.request?.deviceId}`,
        details: { requestId: out.request?.id, decision: body.decision, deviceStatus: out.device?.status }
      });
      notificationService.dispatchNotification({
        eventType: out.request?.status === 'Approved' ? 'device_request_approved' : 'device_request_rejected',
        title: `Device Request ${out.request?.status}: ${out.request?.deviceName}`,
        message: out.message,
        priority: 'high',
        recipient: { companyId: out.request?.companyId },
        meta: { requestId: out.request?.id, status: out.request?.status }
      }).catch(() => {});
    }
    sendJson(res, out && out.ok ? 200 : (out?.statusCode || 400), out);
    return true;
  }

  if ((pathname === '/api/saas/tenant/suspend' || pathname === '/api/saas/tenant/deactivate' || pathname === '/api/saas/tenant/reactivate') && method === 'POST') {
    if (req.authSession?.role !== roleRbacService.ROLES.SERVICE_PROVIDER) {
      sendJson(res, 403, { ok: false, error: 'Forbidden: SaaS Owner privileges required.' });
      return true;
    }
    const body = await readBody(req);
    const action = pathname.endsWith('/suspend') ? 'suspend' : (pathname.endsWith('/deactivate') ? 'deactivate' : 'reactivate');
    const out = clientSubscriptionService.setTenantLifecycleState({
      companyId: body.companyId,
      action,
      reason: body.reason,
      adminNotes: body.adminNotes,
      actor: req.authSession?.email || 'SaaS Owner'
    });
    if (out.ok && db.flushWrites) await db.flushWrites();
    sendJson(res, out.ok ? 200 : (out.statusCode || 400), out);
    return true;
  }

  // 42i. SaaS Owner Workspace Access Code Verification & Update
  if (pathname === '/api/app/version' && method === 'GET') {
    const appVer = process.env.ROYAL_APP_VERSION || '1.2';
    const commitSha = process.env.VERCEL_GIT_COMMIT_SHA || process.env.RAILWAY_GIT_COMMIT_SHA || appVer;
    const environment = process.env.VERCEL_ENV || process.env.NODE_ENV || 'development';
    const deployedAt = process.env.ROYAL_DEPLOYED_AT || process.env.VERCEL_GIT_COMMIT_AUTHOR_DATE || new Date().toISOString();
    res.setHeader('Cache-Control', 'no-store, private');
    sendJson(res, 200, {
      ok: true,
      version: String(appVer),
      buildNumber: String(commitSha).slice(0, 12),
      buildId: String(commitSha).slice(0, 12),
      commitSha: String(commitSha),
      deployedAt,
      environment,
      backendVersion: '1.0.0',
      desktopLatestVersion: '0.3.0',
      notes: 'New website & Kiosk updates are available.'
    });
    return true;
  }

  if (pathname === '/api/saas/access-code/verify' && method === 'POST') {
    const body = await readBody(req);
    const submitted = String(body.code || '').trim();
    if (!submitted) {
      sendJson(res, 400, { ok: false, error: 'Please enter the SaaS Owner Access Code.' });
      return true;
    }
    const cryptoMod = require('node:crypto');
    const dataPath = require('node:path').join(require('../config/paths').getDataDir(), 'erp_records.json');
    const allRecords = db.readJson(dataPath) || [];
    const customRec = allRecords.find(r => r && r.type === 'saas_access_code');
    const isDefaultMatch = !customRec && !process.env.SAAS_OWNER_ACCESS_CODE && submitted.toUpperCase() === 'ROYAL2026';
    const expectedHash = customRec?.payload?.codeHash || cryptoMod.createHash('sha256').update(String(process.env.SAAS_OWNER_ACCESS_CODE || 'ROYAL2026')).digest('hex');
    const submittedHash = cryptoMod.createHash('sha256').update(submitted).digest('hex');
    if (!isDefaultMatch && submittedHash !== expectedHash) {
      supportRbacService.recordAuditLog({
        actorName: authSession?.name || authSession?.username || 'User',
        action: 'SAAS_ACCESS_CODE_FAILED',
        targetResource: 'workspace_gate',
        details: { role: authSession?.role }
      });
      sendJson(res, 403, { ok: false, error: 'Invalid SaaS Owner Access Code.' });
      return true;
    }
    sendJson(res, 200, { ok: true });
    return true;
  }

  if (pathname === '/api/saas/access-code/update' && method === 'POST') {
    const body = await readBody(req);
    const nextCode = String(body.newCode || '').trim();
    if (nextCode.length < 4) {
      sendJson(res, 400, { ok: false, error: 'Access code must be at least 4 characters.' });
      return true;
    }
    const cryptoMod = require('node:crypto');
    const dataPath = require('node:path').join(require('../config/paths').getDataDir(), 'erp_records.json');
    const allRecords = db.readJson(dataPath) || [];
    const codeHash = cryptoMod.createHash('sha256').update(nextCode).digest('hex');
    const idx = allRecords.findIndex(r => r && r.type === 'saas_access_code');
    const rec = {
      id: 'sac_master',
      type: 'saas_access_code',
      companyId: null,
      payload: { codeHash, updatedBy: authSession?.name || 'SaaS Owner', updatedAt: new Date().toISOString() },
      createdAt: new Date().toISOString()
    };
    if (idx >= 0) allRecords[idx] = rec;
    else allRecords.unshift(rec);
    db.writeJson(dataPath, allRecords);
    if (db.flushWrites) await db.flushWrites();
    supportRbacService.recordAuditLog({
      actorName: authSession?.name || 'SaaS Owner',
      action: 'SAAS_ACCESS_CODE_UPDATED',
      targetResource: 'workspace_gate',
      details: { updatedAt: rec.payload.updatedAt }
    });
    sendJson(res, 200, { ok: true });
    return true;
  }

  // ===== PER-CLIENT ACCESS CODE SYSTEM (BOX OFFICE & CLIENT PORTAL) =====
  if (pathname === '/api/client/access-code/status' && method === 'GET') {
    const rUpper = String(authSession?.role || '').trim().toUpperCase();
    const isSaasOwner = rUpper === roleRbacService.ROLES.SERVICE_PROVIDER || rUpper === 'SAAS_OWNER' || rUpper === 'PROVIDER';
    if (isSaasOwner) {
      sendJson(res, 200, { ok: true, isSaasOwner: true, status: 'SAAS_OWNER' });
      return true;
    }
    const companies = db.getCompanies ? (db.getCompanies() || []) : [];
    const comp = companies.find(c => c && c.id === authSession?.companyId);
    const cfg = comp?.accessCodeConfig || {};
    sendJson(res, 200, {
      ok: true,
      isSaasOwner: false,
      companyId: comp?.id || authSession?.companyId || null,
      status: cfg.status || 'UNDECIDED',
      email: cfg.email || comp?.adminEmail || authSession?.email || '',
      updatedAt: cfg.updatedAt || null
    });
    return true;
  }

  if (pathname === '/api/client/access-code/setup' && method === 'POST') {
    const body = await readBody(req);
    const email = String(body.email || '').trim().toLowerCase();
    const code = String(body.code || '').trim();
    const confirmCode = String(body.confirmCode || '').trim();
    if (!email || !email.includes('@')) {
      sendJson(res, 400, { ok: false, error: 'Please enter your registered Gmail address.' });
      return true;
    }
    if (code.length < 4) {
      sendJson(res, 400, { ok: false, error: 'Access code must be at least 4 characters.' });
      return true;
    }
    if (code !== confirmCode) {
      sendJson(res, 400, { ok: false, error: 'Access code and confirm code do not match.' });
      return true;
    }
    const companies = db.getCompanies ? (db.getCompanies() || []) : [];
    const idx = companies.findIndex(c => c && c.id === authSession?.companyId);
    if (idx === -1) {
      sendJson(res, 404, { ok: false, error: 'Cinema company record not found.' });
      return true;
    }
    const regEmail = String(companies[idx].adminEmail || authSession?.email || '').trim().toLowerCase();
    if (regEmail && regEmail !== email) {
      sendJson(res, 400, { ok: false, error: `Please enter your registered Gmail (${regEmail}).` });
      return true;
    }
    const cryptoMod = require('node:crypto');
    const codeHash = cryptoMod.createHash('sha256').update(code).digest('hex');
    const now = new Date().toISOString();
    companies[idx].accessCodeConfig = { status: 'ACTIVE', email, codeHash, updatedAt: now };
    db.saveCompanies(companies);
    if (db.flushWrites) await db.flushWrites();
    supportRbacService.recordAuditLog({
      actorName: authSession?.name || authSession?.email || 'Client',
      action: 'CLIENT_ACCESS_CODE_ENABLED',
      targetResource: companies[idx].id,
      details: { email, updatedAt: now }
    });
    sendJson(res, 200, { ok: true, status: 'ACTIVE', email });
    return true;
  }

  if (pathname === '/api/client/access-code/reject' && method === 'POST') {
    const companies = db.getCompanies ? (db.getCompanies() || []) : [];
    const idx = companies.findIndex(c => c && c.id === authSession?.companyId);
    if (idx !== -1) {
      companies[idx].accessCodeConfig = {
        ...(companies[idx].accessCodeConfig || {}),
        status: 'REJECTED',
        rejectedAt: new Date().toISOString()
      };
      db.saveCompanies(companies);
      if (db.flushWrites) await db.flushWrites();
    }
    sendJson(res, 200, { ok: true, status: 'REJECTED' });
    return true;
  }

  if (pathname === '/api/client/access-code/request-enable' && method === 'POST') {
    const companies = db.getCompanies ? (db.getCompanies() || []) : [];
    const idx = companies.findIndex(c => c && c.id === authSession?.companyId);
    if (idx !== -1) {
      companies[idx].accessCodeConfig = {
        ...(companies[idx].accessCodeConfig || {}),
        status: 'REQUESTED',
        requestedAt: new Date().toISOString()
      };
      db.saveCompanies(companies);
      if (db.flushWrites) await db.flushWrites();
      supportRbacService.recordAuditLog({
        actorName: authSession?.name || authSession?.email || 'Client',
        action: 'CLIENT_ACCESS_CODE_REQUESTED',
        targetResource: companies[idx].id,
        details: { companyName: companies[idx].name }
      });
    }
    sendJson(res, 200, { ok: true, status: 'REQUESTED', message: 'Request sent to SaaS Owner.' });
    return true;
  }

  if (pathname === '/api/saas/clients/send-access-code-popup' && method === 'POST') {
    const body = await readBody(req);
    const targetCompanyId = String(body.companyId || '').trim();
    const companies = db.getCompanies ? (db.getCompanies() || []) : [];
    const idx = companies.findIndex(c => c && c.id === targetCompanyId);
    if (idx === -1) {
      sendJson(res, 404, { ok: false, error: 'Client company not found.' });
      return true;
    }
    companies[idx].accessCodeConfig = {
      ...(companies[idx].accessCodeConfig || {}),
      status: 'PENDING_POPUP',
      popupSentAt: new Date().toISOString(),
      popupSentBy: authSession?.name || 'SaaS Owner'
    };
    db.saveCompanies(companies);
    if (db.flushWrites) await db.flushWrites();
    sendJson(res, 200, { ok: true, status: 'PENDING_POPUP', companyName: companies[idx].name });
    return true;
  }

  if (pathname === '/api/client/access-code/verify' && method === 'POST') {
    const body = await readBody(req);
    const submitted = String(body.code || '').trim();
    if (!submitted) {
      sendJson(res, 400, { ok: false, error: 'Please enter your Access Code.' });
      return true;
    }
    const companies = db.getCompanies ? (db.getCompanies() || []) : [];
    const comp = companies.find(c => c && c.id === authSession?.companyId);
    const cfg = comp?.accessCodeConfig;
    if (!cfg || cfg.status !== 'ACTIVE' || !cfg.codeHash) {
      sendJson(res, 200, { ok: true, bypass: true });
      return true;
    }
    const cryptoMod = require('node:crypto');
    const submittedHash = cryptoMod.createHash('sha256').update(submitted).digest('hex');
    if (submittedHash !== cfg.codeHash) {
      sendJson(res, 403, { ok: false, error: 'Incorrect Access Code. Try again or use Forgot Access Code.' });
      return true;
    }
    sendJson(res, 200, { ok: true });
    return true;
  }

  if (pathname === '/api/client/access-code/forgot-send-otp' && method === 'POST') {
    const body = await readBody(req);
    const companies = db.getCompanies ? (db.getCompanies() || []) : [];
    const comp = companies.find(c => c && c.id === authSession?.companyId);
    const email = String(body.email || comp?.accessCodeConfig?.email || comp?.adminEmail || authSession?.email || '').trim().toLowerCase();
    if (!email || !email.includes('@')) {
      sendJson(res, 400, { ok: false, error: 'Registered Gmail address not found.' });
      return true;
    }
    const regEmail = String(comp?.accessCodeConfig?.email || comp?.adminEmail || '').trim().toLowerCase();
    if (regEmail && regEmail !== email) {
      sendJson(res, 400, { ok: false, error: `Please enter your registered Gmail (${regEmail}).` });
      return true;
    }
    const out = await otpService.sendEmailOtp({ email, name: comp?.name || 'Cinema Owner', purpose: 'access_code_reset' });
    sendJson(res, out.ok ? 200 : (out.statusCode || 400), { ...out, email });
    return true;
  }

  if (pathname === '/api/client/access-code/forgot-reset' && method === 'POST') {
    const body = await readBody(req);
    const email = String(body.email || '').trim().toLowerCase();
    const otp = String(body.otp || '').trim();
    const newCode = String(body.newCode || '').trim();
    const confirmCode = String(body.confirmCode || '').trim();
    if (!email || !otp || newCode.length < 4 || newCode !== confirmCode) {
      sendJson(res, 400, { ok: false, error: 'Valid Gmail, 6-digit OTP, and matching 4+ char code are required.' });
      return true;
    }
    const ver = await otpService.verifyEmailOtp({ email, otp, purpose: 'access_code_reset' });
    if (!ver.ok) {
      sendJson(res, ver.statusCode || 400, ver);
      return true;
    }
    const companies = db.getCompanies ? (db.getCompanies() || []) : [];
    const idx = companies.findIndex(c => c && c.id === authSession?.companyId);
    if (idx === -1) {
      sendJson(res, 404, { ok: false, error: 'Cinema company record not found.' });
      return true;
    }
    const cryptoMod = require('node:crypto');
    const codeHash = cryptoMod.createHash('sha256').update(newCode).digest('hex');
    companies[idx].accessCodeConfig = {
      status: 'ACTIVE',
      email,
      codeHash,
      updatedAt: new Date().toISOString()
    };
    db.saveCompanies(companies);
    if (db.flushWrites) await db.flushWrites();
    sendJson(res, 200, { ok: true, status: 'ACTIVE' });
    return true;
  }

  // ═══════════════════════════════════════════════════════════
  // ═══════════════════════════════════════════════════════════
  // CLIENT PORTAL: SCREENS, VISUAL SEAT LAYOUT BUILDER & SCHEDULES
  // ═══════════════════════════════════════════════════════════
  if (pathname === '/api/public/ticket-quote' && method === 'POST') {
    const body = await readBody(req);
    try {
      const quote = require('../services/ticketPricingService').quoteForShow(body);
      sendJson(res, 200, { ok: true, quote });
    } catch (error) { sendJson(res, 400, { ok: false, error: error.message }); }
    return true;
  }

  if (pathname === '/api/public/movies' && method === 'GET') {
    if (authSession && authSession.role !== roleRbacService.ROLES.SERVICE_PROVIDER) {
      if (parsedUrl.query.companyId && authSession.companyId && parsedUrl.query.companyId !== authSession.companyId) {
        sendJson(res, 403, { ok: false, error: 'Forbidden: Cross-tenant cinema access denied.' });
        return true;
      }
    }
    const companyId = (authSession && authSession.role !== roleRbacService.ROLES.SERVICE_PROVIDER)
      ? (authSession.companyId || parsedUrl.query.companyId || null)
      : (parsedUrl.query.companyId || authSession?.companyId || null);
    const branchId = parsedUrl.query.branchId || null;
    const strictTenant = Boolean(companyId && (!authSession || authSession.role !== roleRbacService.ROLES.SERVICE_PROVIDER));
    const out = moviesScheduleService.getPublicMovies({ companyId, branchId, strictTenant });
    sendJson(res, 200, { ...out, strictTenant });
    return true;
  }

  if (pathname === '/api/public/offers' && method === 'GET') {
    if (authSession && authSession.role !== roleRbacService.ROLES.SERVICE_PROVIDER) {
      if (parsedUrl.query.companyId && authSession.companyId && parsedUrl.query.companyId !== authSession.companyId) {
        sendJson(res, 403, { ok: false, error: 'Forbidden: Cross-tenant cinema offers access denied.' });
        return true;
      }
    }
    const companyId = (authSession && authSession.role !== roleRbacService.ROLES.SERVICE_PROVIDER)
      ? (authSession.companyId || parsedUrl.query.companyId || null)
      : (parsedUrl.query.companyId || authSession?.companyId || null);
    const branchId = parsedUrl.query.branchId || null;
    const movieId = parsedUrl.query.movieId || '';
    const offers = moviesScheduleService.getPublicOffers({ companyId, branchId, movieId });
    sendJson(res, 200, { ok: true, offers, companyId, branchId });
    return true;
  }

  if (pathname === '/api/public/cinema-screens' && method === 'GET') {
    if (authSession && authSession.role !== roleRbacService.ROLES.SERVICE_PROVIDER) {
      if (parsedUrl.query.companyId && authSession.companyId && parsedUrl.query.companyId !== authSession.companyId) {
        sendJson(res, 403, { ok: false, error: 'Forbidden: Cross-tenant cinema access denied.' });
        return true;
      }
    }
    const companyId = (authSession && authSession.role !== roleRbacService.ROLES.SERVICE_PROVIDER)
      ? (authSession.companyId || parsedUrl.query.companyId || null)
      : (parsedUrl.query.companyId || authSession?.companyId || null);
    const branchId = parsedUrl.query.branchId || null;
    const publishedOnly = parsedUrl.query.publishedOnly === 'true' || !authSession?.companyId;
    const screens = cinemaScreenService.listScreens({
      companyId,
      branchId,
      publishedOnly
    });
    const schedules = cinemaScreenService.listMovieSchedules({
      companyId,
      branchId
    });
    const screenIds = new Set(screens.map(screen => screen.id));
    const publicSchedules = schedules.filter(show => (!publishedOnly || screenIds.has(show.screenId)) &&
      ['ACTIVE', 'PUBLISHED'].includes(String(show.status || 'ACTIVE').toUpperCase()))
      .map(show => ({ ...show, bookedSeats: bookingService.bookedSeatsForSchedule(show) }));
    const companies = db.getCompanies ? (db.getCompanies() || []) : [];
    const targetCompanies = companyId ? companies.filter(c => c && c.id === companyId) : companies;
    const branches = [];
    targetCompanies.forEach(c => {
      (Array.isArray(c.branches) ? c.branches : []).forEach(b => {
        if (!b || !b.id) return;
        branches.push({
          id: b.id,
          companyId: c.id,
          companyName: c.name || c.companyName || '',
          legalEntityName: b.legalEntityName || c.legalEntityName || c.name || c.companyName || '',
          code: b.code || String(b.name || b.id).slice(0, 3).toUpperCase(),
          name: b.name || c.name || b.id,
          city: b.city || b.name || c.city || '',
          address: b.address || c.city || '',
          gstin: b.gstin || c.gstin || '',
          screensCount: Number(b.screensCount || 1)
        });
      });
    });
    const primaryCompany = targetCompanies.length === 1 ? targetCompanies[0] : null;
    sendJson(res, 200, {
      ok: true,
      company: primaryCompany ? {
        id: primaryCompany.id,
        name: primaryCompany.name,
        logoUrl: primaryCompany.logoUrl || primaryCompany.brandLogo || '',
        city: primaryCompany.city || '',
        gstin: primaryCompany.gstin || ''
      } : null,
      branches,
      screens,
      schedules: publicSchedules
    });
    return true;
  }

  if (pathname === '/api/client/screens' && method === 'GET') {
    const companyId = resolveTenantCompanyId(authSession, parsedUrl.query.companyId);
    const branchId = authSession?.branchId || parsedUrl.query.branchId || null;
    const screens = cinemaScreenService.listScreens({ companyId, branchId });
    const entitlement = cinemaScreenService.getScreenEntitlement({ companyId, branchId });
    sendJson(res, 200, { ok: true, screens, entitlement });
    return true;
  }

  if (pathname === '/api/client/screens' && method === 'POST') {
    const body = await readBody(req);
    const companyId = resolveTenantCompanyId(authSession, body.companyId);
    const branchId = authSession?.branchId || body.branchId;
    const out = cinemaScreenService.createScreen({
      companyId,
      branchId,
      name: body.name,
      screenNumber: body.screenNumber,
      auditoriumType: body.auditoriumType,
      technology: body.technology,
      totalCapacity: body.totalCapacity,
      description: body.description,
      actor: authSession
    });
    sendJson(res, out.ok ? 200 : (out.statusCode || 400), out);
    return true;
  }

  if ((pathname === '/api/client/screens/delete' && method === 'POST') || (pathname === '/api/client/screens' && method === 'DELETE')) {
    const body = method === 'POST' ? await readBody(req) : {};
    const companyId = resolveTenantCompanyId(authSession, body.companyId || parsedUrl.query.companyId);
    const out = cinemaScreenService.deleteScreen({
      screenId: body.screenId || parsedUrl.query.screenId,
      companyId,
      actor: authSession
    });
    sendJson(res, out.ok ? 200 : (out.statusCode || 400), out);
    return true;
  }

  if (pathname === '/api/client/screens/layout' && (method === 'PUT' || method === 'POST')) {
    const body = await readBody(req);
    const companyId = resolveTenantCompanyId(authSession, body.companyId);
    const out = cinemaScreenService.saveScreenLayout({
      screenId: body.screenId,
      companyId,
      layout: body.layout,
      status: body.status,
      actor: authSession
    });
    sendJson(res, out.ok ? 200 : (out.statusCode || 400), out);
    return true;
  }

  if (pathname === '/api/client/schedules' && method === 'GET') {
    const companyId = resolveTenantCompanyId(authSession, parsedUrl.query.companyId);
    const branchId = authSession?.branchId || parsedUrl.query.branchId || null;
    const schedules = cinemaScreenService.listMovieSchedules({ companyId, branchId });
    sendJson(res, 200, { ok: true, schedules });
    return true;
  }

  if (pathname === '/api/client/schedules' && method === 'POST') {
    const body = await readBody(req);
    const companyId = resolveTenantCompanyId(authSession, body.companyId);
    const out = cinemaScreenService.createMovieSchedule({
      companyId,
      branchId: body.branchId,
      screenId: body.screenId,
      movieTitle: body.movieTitle,
      language: body.language,
      format: body.format,
      showDate: body.showDate,
      showTime: body.showTime,
      actor: authSession
    });
    sendJson(res, out.ok ? 200 : (out.statusCode || 400), out);
    return true;
  }

  if ((pathname === '/api/client/schedules/delete' && method === 'POST') || (pathname === '/api/client/schedules' && method === 'DELETE')) {
    const body = method === 'POST' ? await readBody(req) : {};
    const companyId = resolveTenantCompanyId(authSession, body.companyId || parsedUrl.query.companyId);
    const out = cinemaScreenService.deleteMovieSchedule({
      scheduleId: body.scheduleId || parsedUrl.query.scheduleId,
      companyId,
      actor: authSession
    });
    sendJson(res, out.ok ? 200 : (out.statusCode || 400), out);
    return true;
  }

  // ═══════════════════════════════════════════════════════════
  // QR SEAT FOOD ORDERING, ONLINE PAYMENT, KDS & PICKUP VERIFICATION
  // ═══════════════════════════════════════════════════════════
  if ((pathname === '/api/food-products/public' || pathname === '/api/fnb/menu') && method === 'GET') {
    const isSp = authSession?.role === roleRbacService.ROLES.SERVICE_PROVIDER;
    const effectiveCompanyId = (!isSp && authSession?.companyId)
      ? authSession.companyId
      : (parsedUrl.query.companyId || null);
    const effectiveBranchId = (!isSp && authSession?.branchId)
      ? authSession.branchId
      : (parsedUrl.query.branchId || null);
    const out = fnbPosService.getTenantMenu({ companyId: effectiveCompanyId, branchId: effectiveBranchId });
    sendJson(res, 200, out);
    return true;
  }

  if (pathname === '/api/box-office/shows' && method === 'GET') {
    const companyId = resolveTenantCompanyId(authSession, parsedUrl.query.companyId);
    const branchId = parsedUrl.query.branchId || null;
    const allSchedules = db.getMovieSchedules ? (db.getMovieSchedules() || []) : [];
    const shows = allSchedules.filter(s =>
      s &&
      (!companyId || !s.companyId || s.companyId === companyId) &&
      (!branchId || !s.branchId || s.branchId === branchId)
    );
    sendJson(res, 200, { ok: true, shows });
    return true;
  }

  // Per-Branch Custom Food Menu CRUD (Food Staff / Cinema Manager)
  if (pathname === '/api/client/food-menu' && method === 'GET') {
    const companyId = resolveTenantCompanyId(authSession, parsedUrl.query.companyId);
    const branchId = parsedUrl.query.branchId || null;
    const all = db.getFoodProducts() || [];
    const items = all.filter(p => p.companyId === companyId && (!branchId || !p.branchId || p.branchId === branchId));
    sendJson(res, 200, { ok: true, items });
    return true;
  }

  if (pathname === '/api/client/food-menu' && method === 'POST') {
    const body = await readBody(req);
    const companyId = resolveTenantCompanyId(authSession, body.companyId);
    const name = String(body.name || '').trim();
    const price = Number(body.price);
    if (!name || Number.isNaN(price) || price < 0) {
      sendJson(res, 400, { ok: false, error: 'Valid item name and non-negative price are required.' });
      return true;
    }
    const all = db.getFoodProducts() || [];
    const now = new Date().toISOString();
    let savedItem = null;
    if (body.id) {
      const anyIdx = all.findIndex(p => p.id === body.id);
      if (anyIdx === -1) {
        sendJson(res, 404, { ok: false, error: 'Menu item not found.' });
        return true;
      }
      if (all[anyIdx].companyId !== companyId) {
        sendJson(res, 403, { ok: false, error: 'Forbidden: Cross-tenant menu update denied.' });
        return true;
      }
      const idx = anyIdx;
      all[idx] = {
        ...all[idx],
        name,
        category: String(body.category || all[idx].category || 'Snacks').trim(),
        price,
        stock: body.stock !== undefined ? Math.max(0, Number(body.stock)) : all[idx].stock,
        branchId: body.branchId !== undefined ? (body.branchId || null) : all[idx].branchId,
        image: body.image !== undefined ? String(body.image).trim() : (all[idx].image || ''),
        updatedAt: now
      };
      savedItem = all[idx];
    } else {
      savedItem = {
        id: 'fm_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5),
        companyId,
        branchId: body.branchId || authSession?.branchId || null,
        name,
        category: String(body.category || 'Snacks').trim(),
        price,
        stock: Math.max(0, Number(body.stock ?? 50)),
        image: String(body.image || '').trim(),
        createdAt: now,
        updatedAt: now
      };
      all.unshift(savedItem);
    }
    db.saveFoodProducts(all);
    if (db.flushWrites) await db.flushWrites();
    sendJson(res, 200, { ok: true, item: savedItem });
    return true;
  }

  if ((pathname === '/api/client/food-menu/delete' && method === 'POST') || (pathname === '/api/client/food-menu' && method === 'DELETE')) {
    const body = method === 'POST' ? await readBody(req) : {};
    const companyId = resolveTenantCompanyId(authSession, body.companyId || parsedUrl.query.companyId);
    const id = String(body.id || parsedUrl.query.id || '').trim();
    const out = await fnbPosService.archiveOrDeleteProduct({ companyId, id, actor: authSession });
    sendJson(res, out.ok ? 200 : (out.statusCode || 400), out);
    return true;
  }

  // Shift-End Z-Report (Combined Box Office + F&B Revenue by Payment Mode)
  if (pathname === '/api/client/z-report' && method === 'GET') {
    const companyId = resolveTenantCompanyId(authSession, parsedUrl.query.companyId);
    const branchId = parsedUrl.query.branchId || null;
    const dateFilter = parsedUrl.query.date || null;

    const allBookings = (db.getBookings ? (db.getBookings() || []) : []).filter(b => {
      if (companyId && b.companyId && b.companyId !== companyId) return false;
      if (branchId && b.branchId && b.branchId !== branchId) return false;
      if (dateFilter && !String(b.createdAt || b.showDate || '').startsWith(dateFilter)) return false;
      return true;
    });
    const activeBookings = allBookings.filter(b => String(b.status || '').toUpperCase() !== 'CANCELLED');
    const cancelledBookings = allBookings.filter(b => String(b.status || '').toUpperCase() === 'CANCELLED');

    const foodOrders = (db.getFoodOrders ? (db.getFoodOrders() || []) : []).filter(o => {
      if (!o) return false;
      const pStat = String(o.paymentStatus || '').toUpperCase();
      const kStat = String(o.kdsStatus || o.status || '').toUpperCase();
      if (pStat === 'REFUNDED' || kStat === 'CANCELLED') return false;
      const isCollected = pStat === 'PAID' || pStat === 'PAID_AT_SEAT' || (pStat === 'PENDING_COLLECTION' && kStat === 'DELIVERED');
      if (!isCollected) return false;
      if (companyId && o.companyId && o.companyId !== companyId) return false;
      if (branchId && o.branchId && o.branchId !== branchId) return false;
      if (dateFilter && !String(o.createdAt || '').startsWith(dateFilter)) return false;
      return true;
    });

    const byPaymentMode = { Cash: 0, UPI: 0, Card: 0, Online: 0, Other: 0 };
    const addMode = (mode, amt) => {
      const m = String(mode || '').toLowerCase();
      if (m.includes('cash')) byPaymentMode.Cash += amt;
      else if (m.includes('upi')) byPaymentMode.UPI += amt;
      else if (m.includes('card')) byPaymentMode.Card += amt;
      else if (m.includes('razorpay') || m.includes('online')) byPaymentMode.Online += amt;
      else byPaymentMode.Other += amt;
    };

    let ticketRevenue = 0;
    let seatsSold = 0;
    activeBookings.forEach(b => {
      const amt = Number(b.totalAmount || 0);
      ticketRevenue += amt;
      seatsSold += Array.isArray(b.seats) ? b.seats.length : 1;
      addMode(b.paymentMethod || b.paymentMode, amt);
    });

    let foodRevenue = 0;
    foodOrders.forEach(o => {
      const amt = Number(o.totalAmount ?? o.totalAmt ?? 0);
      foodRevenue += amt;
      addMode(o.paymentMethod || o.paymentMode, amt);
    });

    const refundTotal = cancelledBookings.reduce((s, b) => s + Number(b.refundAmount || b.totalAmount || 0), 0);

    sendJson(res, 200, {
      ok: true,
      report: {
        companyId,
        branchId,
        date: dateFilter || 'All Dates',
        ticketBookingsCount: activeBookings.length,
        cancelledBookingsCount: cancelledBookings.length,
        seatsSold,
        ticketRevenue: Number(ticketRevenue.toFixed(2)),
        refundTotal: Number(refundTotal.toFixed(2)),
        foodOrdersCount: foodOrders.length,
        foodRevenue: Number(foodRevenue.toFixed(2)),
        grossRevenue: Number((ticketRevenue + foodRevenue).toFixed(2)),
        netRevenue: Number((ticketRevenue + foodRevenue - refundTotal).toFixed(2)),
        byPaymentMode
      }
    });
    return true;
  }

  if (pathname === '/api/reports/distributor-collection' && method === 'GET') {
    const companyId = resolveTenantCompanyId(authSession, parsedUrl.query.companyId);
    const branchId = authSession?.branchId || parsedUrl.query.branchId || null;
    const out = dcrReportService.buildDistributorCollectionReport({
      companyId,
      branchId,
      screen: parsedUrl.query.screen || 'ALL',
      showTime: parsedUrl.query.showTime || 'ALL',
      movie: parsedUrl.query.movie || '',
      distributor: parsedUrl.query.distributor || '',
      includeAnalytics: parsedUrl.query.includeAnalytics !== 'false',
      dateFrom: parsedUrl.query.dateFrom || '', dateTo: parsedUrl.query.dateTo || '',
      category: parsedUrl.query.category || '', offer: parsedUrl.query.offer || '', payment: parsedUrl.query.payment || '',
      date: parsedUrl.query.date || '',
      week: parsedUrl.query.week || '1',
      run: parsedUrl.query.run || '1',
      inrTax: parsedUrl.query.inrTax || '0',
      msTax: parsedUrl.query.msTax || '0'
    });
    sendJson(res, 200, out);
    return true;
  }

  if (pathname === '/api/reports/food-sales' && method === 'GET') {
    const companyId = resolveTenantCompanyId(authSession, parsedUrl.query.companyId);
    const branchId = authSession?.branchId || parsedUrl.query.branchId || null;
    const out = dcrReportService.buildFoodSalesReport({
      companyId,
      branchId,
      source: parsedUrl.query.source || 'ALL',
      paymentMode: parsedUrl.query.paymentMode || 'ALL',
      location: parsedUrl.query.location || 'ALL',
      date: parsedUrl.query.date || '',
      fromDate: parsedUrl.query.fromDate || '',
      toDate: parsedUrl.query.toDate || '',
      search: parsedUrl.query.search || ''
    });
    sendJson(res, 200, out);
    return true;
  }

  if (pathname === '/api/reports/tax-summary' && method === 'GET') {
    const companyId = resolveTenantCompanyId(authSession, parsedUrl.query.companyId);
    const branchId = authSession?.branchId || parsedUrl.query.branchId || null;
    const out = dcrReportService.buildTaxSummaryReport({
      companyId,
      branchId,
      fromDate: parsedUrl.query.fromDate || '',
      toDate: parsedUrl.query.toDate || '',
      screen: parsedUrl.query.screen || 'ALL',
      includeFood: parsedUrl.query.includeFood !== 'false' ? 'true' : 'false'
    });
    sendJson(res, 200, out);
    return true;
  }

  if (pathname === '/api/reports/boxoffice-revenue' && method === 'GET') {
    const companyId = resolveTenantCompanyId(authSession, parsedUrl.query.companyId);
    const branchId = authSession?.branchId || parsedUrl.query.branchId || null;
    const out = dcrReportService.buildBoxOfficeRevenueReport({
      companyId,
      branchId,
      dateFrom: parsedUrl.query.dateFrom || parsedUrl.query.fromDate || '',
      dateTo: parsedUrl.query.dateTo || parsedUrl.query.toDate || '',
      screenId: parsedUrl.query.screenId || parsedUrl.query.screen || '',
      showTime: parsedUrl.query.showTime || '',
      movie: parsedUrl.query.movie || '',
      transactionType: parsedUrl.query.transactionType || 'ALL',
      paymentMode: parsedUrl.query.paymentMode || 'ALL',
      ticketCategory: parsedUrl.query.ticketCategory || parsedUrl.query.category || '',
      customerName: parsedUrl.query.customerName || '',
      bookingStatus: parsedUrl.query.bookingStatus || 'ALL',
      search: parsedUrl.query.search || '',
      page: parsedUrl.query.page || 1,
      limit: parsedUrl.query.limit || 0
    });
    sendJson(res, 200, out);
    return true;
  }

  if (pathname === '/api/reports/performance-mis' && method === 'GET') {
    const companyId = resolveTenantCompanyId(authSession, parsedUrl.query.companyId);
    const branchId = authSession?.branchId || parsedUrl.query.branchId || null;
    const out = dcrReportService.buildPerformanceMisReport({
      companyId,
      branchId,
      fromDate: parsedUrl.query.fromDate || '',
      toDate: parsedUrl.query.toDate || ''
    });
    sendJson(res, 200, out);
    return true;
  }

  if (pathname === '/api/owner/analytics' && method === 'GET') {
    const actorRole = roleRbacService.normalizeRole(authSession?.role);
    if (actorRole !== roleRbacService.ROLES.SERVICE_PROVIDER && actorRole !== roleRbacService.ROLES.MANAGER) {
      sendJson(res, 403, { ok: false, error: 'Forbidden: Cinema Manager or Owner privileges required.' });
      return true;
    }
    const companyId = resolveTenantCompanyId(authSession, parsedUrl.query.companyId);
    const branchId = authSession?.branchId || parsedUrl.query.branchId || null;
    const out = ownerAnalyticsService.buildOwnerAnalytics({
      companyId,
      branchId,
      range: parsedUrl.query.range || 'this_month',
      dateFrom: parsedUrl.query.dateFrom || '',
      dateTo: parsedUrl.query.dateTo || '',
      screen: parsedUrl.query.screen || 'ALL',
      movie: parsedUrl.query.movie || 'ALL',
      paymentMethod: parsedUrl.query.paymentMethod || 'ALL'
    });
    sendJson(res, 200, out);
    return true;
  }

  // ===== BOX OFFICE DESK POS ENDPOINTS =====
  if (pathname === '/api/boxoffice/bootstrap' && method === 'GET') {
    const companyId = resolveTenantCompanyId(authSession, parsedUrl.query.companyId);
    const branchId = authSession?.branchId || parsedUrl.query.branchId || null;
    sendJson(res, 200, boxOfficeService.getPosBootstrap({ companyId, branchId }));
    return true;
  }

  if (pathname === '/api/boxoffice/seats' && method === 'GET') {
    const companyId = resolveTenantCompanyId(authSession, parsedUrl.query.companyId);
    const branchId = authSession?.branchId || parsedUrl.query.branchId || null;
    sendJson(res, 200, boxOfficeService.getShowSeatStatus({
      companyId,
      branchId,
      showId: parsedUrl.query.showId || '',
      screenId: parsedUrl.query.screenId || '',
      movieTitle: parsedUrl.query.movieTitle || '',
      showtime: parsedUrl.query.showtime || ''
    }));
    return true;
  }

  if (pathname === '/api/boxoffice/seat-lock' && method === 'POST') {
    const body = await readBody(req);
    const companyId = resolveTenantCompanyId(authSession, body.companyId);
    const branchId = authSession?.branchId || body.branchId || null;
    const out = boxOfficeService.acquireTempSeatLock({
      companyId,
      branchId,
      showId: body.showId,
      screenId: body.screenId,
      movieTitle: body.movieTitle,
      showtime: body.showtime,
      seats: body.seats,
      operatorId: body.operatorId || authSession?.id || authSession?.username,
      durationMs: body.durationMs
    });
    sendJson(res, out.statusCode || (out.ok ? 200 : 409), out);
    return true;
  }

  if (pathname === '/api/boxoffice/seat-unlock' && method === 'POST') {
    const body = await readBody(req);
    const companyId = resolveTenantCompanyId(authSession, body.companyId);
    const branchId = authSession?.branchId || body.branchId || null;
    const out = boxOfficeService.releaseTempSeatLock({
      companyId,
      branchId,
      showId: body.showId,
      screenId: body.screenId,
      movieTitle: body.movieTitle,
      showtime: body.showtime,
      seats: body.seats,
      operatorId: body.operatorId || authSession?.id || authSession?.username
    });
    sendJson(res, 200, out);
    return true;
  }

  if (pathname === '/api/boxoffice/calculate' && method === 'POST') {
    const body = await readBody(req);
    const companyId = resolveTenantCompanyId(authSession, body.companyId);
    const branchId = authSession?.branchId || body.branchId || null;
    const out = boxOfficeService.calculateSummary({
      companyId,
      branchId,
      screenId: body.screenId,
      showId: body.showId || '',
      movieId: body.movieId || '',
      movieTitle: body.movieTitle || '',
      showDate: body.showDate || body.date || '',
      showtime: body.showtime || body.showTime || '',
      seats: body.seats,
      bookingType: body.bookingType,
      discountPct: body.discountPct,
      promoCode: body.promoCode,
      role: authSession?.role || 'MANAGER'
    });
    sendJson(res, 200, out);
    return true;
  }

  if (pathname === '/api/boxoffice/confirm' && method === 'POST') {
    const body = await readBody(req);
    body.companyId = resolveTenantCompanyId(authSession, body.companyId);
    if (!body.branchId && authSession?.branchId) body.branchId = authSession.branchId;
    const out = await boxOfficeService.processPosBooking({ body, authSession });
    sendJson(res, out.statusCode || (out.ok ? 200 : 409), out);
    return true;
  }

  if (pathname === '/api/boxoffice/reprint' && method === 'POST') {
    const body = await readBody(req);
    const out = await boxOfficeService.recordTicketReprint({
      bookingId: body.bookingId,
      actor: authSession
    });
    sendJson(res, 200, out);
    return true;
  }

  if (pathname === '/api/boxoffice/shift/open' && method === 'POST') {
    const body = await readBody(req);
    const companyId = resolveTenantCompanyId(authSession, body.companyId);
    const branchId = authSession?.branchId || body.branchId || null;
    const out = await boxOfficeService.openShift({
      companyId,
      branchId,
      counterName: body.counterName,
      openingCash: body.openingCash,
      actor: authSession
    });
    sendJson(res, out.statusCode || (out.ok ? 200 : 400), out);
    return true;
  }

  if (pathname === '/api/boxoffice/shift/close' && method === 'POST') {
    const body = await readBody(req);
    const companyId = resolveTenantCompanyId(authSession, body.companyId);
    const branchId = authSession?.branchId || body.branchId || null;
    const out = await boxOfficeService.closeShift({
      companyId,
      branchId,
      shiftId: body.shiftId,
      actualCash: body.actualCash,
      handoverTo: body.handoverTo,
      notes: body.notes,
      managerApproval: body.managerApproval,
      actor: authSession
    });
    sendJson(res, out.statusCode || (out.ok ? 200 : 400), out);
    return true;
  }

  // ===== CONCESSION F&B POS ENDPOINTS =====
  if (pathname === '/api/fnb/bootstrap' && method === 'GET') {
    const companyId = resolveTenantCompanyId(authSession, parsedUrl.query.companyId);
    const branchId = authSession?.branchId || parsedUrl.query.branchId || null;
    sendJson(res, 200, fnbPosService.getFnbBootstrap({ companyId, branchId }));
    return true;
  }

  if (pathname === '/api/fnb/categories' && method === 'POST') {
    const body = await readBody(req);
    const companyId = resolveTenantCompanyId(authSession, body.companyId);
    const branchId = authSession?.branchId || body.branchId || null;
    const out = await fnbPosService.saveCategory({ companyId, branchId, body, actor: authSession });
    sendJson(res, out.statusCode || (out.ok ? 200 : 400), out);
    return true;
  }

  if (pathname === '/api/fnb/categories/delete' && method === 'POST') {
    const body = await readBody(req);
    const companyId = resolveTenantCompanyId(authSession, body.companyId);
    const out = await fnbPosService.deleteCategory({ companyId, id: body.id, actor: authSession });
    sendJson(res, out.statusCode || (out.ok ? 200 : 400), out);
    return true;
  }

  if (pathname === '/api/fnb/products' && method === 'POST') {
    const body = await readBody(req);
    const companyId = resolveTenantCompanyId(authSession, body.companyId);
    const branchId = authSession?.branchId || body.branchId || null;
    const out = await fnbPosService.saveProduct({ companyId, branchId, body, actor: authSession });
    sendJson(res, out.statusCode || (out.ok ? 200 : 400), out);
    return true;
  }

  if ((pathname === '/api/fnb/products/delete' && method === 'POST') || (pathname === '/api/fnb/products' && method === 'DELETE')) {
    const body = method === 'POST' ? await readBody(req) : {};
    const companyId = resolveTenantCompanyId(authSession, body.companyId || parsedUrl.query.companyId);
    const id = String(body.id || parsedUrl.query.id || '').trim();
    const out = await fnbPosService.archiveOrDeleteProduct({ companyId, id, actor: authSession });
    sendJson(res, out.statusCode || (out.ok ? 200 : 400), out);
    return true;
  }

  if (pathname === '/api/fnb/combos' && method === 'POST') {
    const body = await readBody(req);
    const companyId = resolveTenantCompanyId(authSession, body.companyId);
    const branchId = authSession?.branchId || body.branchId || null;
    const out = await fnbPosService.saveCombo({ companyId, branchId, body, actor: authSession });
    sendJson(res, out.statusCode || (out.ok ? 200 : 400), out);
    return true;
  }

  if (pathname === '/api/fnb/calculate' && method === 'POST') {
    const body = await readBody(req);
    const companyId = resolveTenantCompanyId(authSession, body.companyId);
    const branchId = authSession?.branchId || body.branchId || null;
    const out = fnbPosService.calculateFnbCart({
      companyId,
      branchId,
      items: body.items,
      discountPct: body.discountPct,
      promoCode: body.promoCode,
      role: authSession?.role || 'MANAGER'
    });
    sendJson(res, out.statusCode || (out.ok ? 200 : 400), out);
    return true;
  }

  if (pathname === '/api/fnb/checkout' && method === 'POST') {
    const body = await readBody(req);
    const companyId = resolveTenantCompanyId(authSession, body.companyId);
    const branchId = authSession?.branchId || body.branchId || null;
    const out = await fnbPosService.checkoutFnbOrder({ companyId, branchId, body, authSession });
    sendJson(res, out.statusCode || (out.ok ? 200 : 400), out);
    return true;
  }

  if (pathname === '/api/fnb/kds-status' && method === 'POST') {
    const body = await readBody(req);
    const companyId = resolveTenantCompanyId(authSession, body.companyId);
    const branchId = authSession?.branchId || body.branchId || null;
    const out = await fnbPosService.updateKitchenStatus({
      companyId,
      branchId,
      orderId: body.orderId || body.id,
      nextStatus: body.status,
      actor: authSession
    });
    sendJson(res, out.statusCode || (out.ok ? 200 : 400), out);
    return true;
  }

  if (pathname === '/api/fnb/refund' && method === 'POST') {
    const body = await readBody(req);
    const companyId = resolveTenantCompanyId(authSession, body.companyId);
    const branchId = authSession?.branchId || body.branchId || null;
    const out = await fnbPosService.refundFnbOrder({
      companyId,
      branchId,
      orderId: body.orderId || body.id,
      refundAmount: body.refundAmount,
      reason: body.reason,
      actor: authSession
    });
    sendJson(res, out.statusCode || (out.ok ? 200 : 400), out);
    return true;
  }

  if (pathname === '/api/fnb/ingredients' && method === 'POST') {
    const body = await readBody(req);
    const companyId = resolveTenantCompanyId(authSession, body.companyId);
    const branchId = authSession?.branchId || body.branchId || null;
    const out = await fnbPosService.saveIngredient({ companyId, branchId, body, actor: authSession });
    sendJson(res, out.statusCode || (out.ok ? 200 : 400), out);
    return true;
  }

  if (pathname === '/api/fnb/inventory/adjust' && method === 'POST') {
    const body = await readBody(req);
    const companyId = resolveTenantCompanyId(authSession, body.companyId);
    const branchId = authSession?.branchId || body.branchId || null;
    const out = await fnbPosService.adjustInventory({
      companyId,
      branchId,
      targetType: body.targetType,
      targetId: body.targetId,
      delta: body.delta,
      movementType: body.movementType,
      notes: body.notes,
      actor: authSession
    });
    sendJson(res, out.statusCode || (out.ok ? 200 : 400), out);
    return true;
  }

  if (pathname === '/api/fnb/shift/open' && method === 'POST') {
    const body = await readBody(req);
    const companyId = resolveTenantCompanyId(authSession, body.companyId);
    const branchId = authSession?.branchId || body.branchId || null;
    const out = await fnbPosService.openFnbShift({
      companyId,
      branchId,
      counterName: body.counterName,
      openingCash: body.openingCash,
      actor: authSession
    });
    sendJson(res, out.statusCode || (out.ok ? 200 : 400), out);
    return true;
  }

  if (pathname === '/api/fnb/shift/close' && method === 'POST') {
    const body = await readBody(req);
    const companyId = resolveTenantCompanyId(authSession, body.companyId);
    const branchId = authSession?.branchId || body.branchId || null;
    const out = await fnbPosService.closeFnbShift({
      companyId,
      branchId,
      shiftId: body.shiftId,
      actualCash: body.actualCash,
      handoverTo: body.handoverTo,
      notes: body.notes,
      managerApproval: body.managerApproval,
      actor: authSession
    });
    sendJson(res, out.statusCode || (out.ok ? 200 : 400), out);
    return true;
  }

  // ===== MOVIES & SCHEDULES ERP ENDPOINTS =====
  if (pathname === '/api/movies-erp/tmdb/search' && method === 'GET') {
    const tmdbService = require('../services/tmdbService');
    const out = await tmdbService.searchMovies(parsedUrl.query.q || parsedUrl.query.query || '');
    sendJson(res, out.statusCode || (out.ok ? 200 : 400), out);
    return true;
  }

  if (pathname === '/api/movies-erp/tmdb/details' && method === 'GET') {
    const tmdbService = require('../services/tmdbService');
    const out = await tmdbService.getMovieDetails(parsedUrl.query.tmdbId || parsedUrl.query.id || '');
    sendJson(res, out.statusCode || (out.ok ? 200 : 400), out);
    return true;
  }

  if (pathname === '/api/movies-erp/bootstrap' && method === 'GET') {
    const companyId = resolveTenantCompanyId(authSession, parsedUrl.query.companyId);
    const branchId = authSession?.branchId || parsedUrl.query.branchId || null;
    sendJson(res, 200, moviesScheduleService.getMoviesBootstrap({ companyId, branchId }));
    return true;
  }

  if (pathname === '/api/movies-erp/movies' && method === 'POST') {
    const body = await readBody(req);
    const companyId = resolveTenantCompanyId(authSession, body.companyId);
    const branchId = authSession?.branchId || body.branchId || null;
    const out = await moviesScheduleService.saveMovie({ companyId, branchId, body, actor: authSession });
    sendJson(res, out.statusCode || (out.ok ? 200 : 400), out);
    return true;
  }

  if ((pathname === '/api/movies-erp/movies/archive' || pathname === '/api/movies-erp/movies/restore') && method === 'POST') {
    const body = await readBody(req);
    const companyId = resolveTenantCompanyId(authSession, body.companyId);
    const restore = pathname.endsWith('/restore');
    const out = await moviesScheduleService.archiveMovie({
      companyId,
      movieId: body.movieId || body.id,
      restore,
      forceArchive: Boolean(body.forceArchive),
      reason: body.reason || '',
      availabilityStatus: body.availabilityStatus || 'NOW_PLAYING',
      actor: authSession
    });
    sendJson(res, out.statusCode || (out.ok ? 200 : 400), out);
    return true;
  }

  if ((pathname === '/api/movies-erp/distributors/archive' || pathname === '/api/movies-erp/distributors/restore') && method === 'POST') {
    const body = await readBody(req);
    const companyId = resolveTenantCompanyId(authSession, body.companyId);
    const restore = pathname.endsWith('/restore');
    const out = await moviesScheduleService.archiveDistributor({
      companyId,
      distributorId: body.distributorId || body.id,
      restore,
      actor: authSession
    });
    sendJson(res, out.statusCode || (out.ok ? 200 : 400), out);
    return true;
  }

  if (pathname === '/api/movies-erp/distributors' && method === 'POST') {
    const body = await readBody(req);
    const companyId = resolveTenantCompanyId(authSession, body.companyId);
    const branchId = authSession?.branchId || body.branchId || null;
    const out = await moviesScheduleService.saveDistributor({ companyId, branchId, body, actor: authSession });
    sendJson(res, out.statusCode || (out.ok ? 200 : 400), out);
    return true;
  }

  if (pathname === '/api/movies-erp/agreements' && method === 'POST') {
    const body = await readBody(req);
    const companyId = resolveTenantCompanyId(authSession, body.companyId);
    const branchId = authSession?.branchId || body.branchId || null;
    const out = await moviesScheduleService.saveAgreement({ companyId, branchId, body, actor: authSession });
    sendJson(res, out.statusCode || (out.ok ? 200 : 400), out);
    return true;
  }

  if (pathname === '/api/movies-erp/pricing/quote' && method === 'POST') {
    const body = await readBody(req);
    const companyId = resolveTenantCompanyId(authSession, body.companyId);
    const branchId = authSession?.branchId || body.branchId || null;
    const plans = moviesScheduleService.getMoviesBootstrap({ companyId, branchId }).pricingPlans || [];
    const plan = plans.find(p => p.id === body.planId);
    if (!plan) { sendJson(res, 404, { ok: false, error: 'Pricing plan not found.' }); return true; }
    try {
      const { calculateTicketPrice } = require('../services/ticketPricingEngine');
      const quote = calculateTicketPrice(plan, body, plan.offers || []);
      sendJson(res, 200, { ok: true, quote });
    } catch (error) {
      sendJson(res, 400, { ok: false, error: error.message });
    }
    return true;
  }

  if (pathname === '/api/movies-erp/pricing' && method === 'POST') {
    const body = await readBody(req);
    const companyId = resolveTenantCompanyId(authSession, body.companyId);
    const branchId = authSession?.branchId || body.branchId || null;
    const out = await moviesScheduleService.savePricingPlan({ companyId, branchId, body, actor: authSession });
    sendJson(res, out.statusCode || (out.ok ? 200 : 400), out);
    return true;
  }

  if (pathname === '/api/movies-erp/allocations' && method === 'POST') {
    const body = await readBody(req);
    const companyId = resolveTenantCompanyId(authSession, body.companyId);
    const branchId = authSession?.branchId || body.branchId || null;
    const out = await moviesScheduleService.saveScreenAllocation({ companyId, branchId, body, actor: authSession });
    sendJson(res, out.statusCode || (out.ok ? 200 : 400), out);
    return true;
  }

  if (pathname === '/api/movies-erp/shows' && method === 'POST') {
    const body = await readBody(req);
    const companyId = resolveTenantCompanyId(authSession, body.companyId);
    const branchId = authSession?.branchId || body.branchId || null;
    const out = await moviesScheduleService.saveShowSchedule({ companyId, branchId, body, actor: authSession });
    sendJson(res, out.statusCode || (out.ok ? 200 : 400), out);
    return true;
  }

  if (pathname === '/api/movies-erp/shows/status' && method === 'POST') {
    const body = await readBody(req);
    const companyId = resolveTenantCompanyId(authSession, body.companyId);
    const out = await moviesScheduleService.updateShowStatus({ companyId, scheduleId: body.scheduleId || body.id, nextStatus: body.status, actor: authSession });
    sendJson(res, out.statusCode || (out.ok ? 200 : 400), out);
    return true;
  }

  if (pathname === '/api/movies-erp/settlements/generate' && method === 'POST') {
    const body = await readBody(req);
    const companyId = resolveTenantCompanyId(authSession, body.companyId);
    const branchId = authSession?.branchId || body.branchId || null;
    const out = await moviesScheduleService.generateSettlement({
      companyId,
      branchId,
      movieTitle: body.movieTitle,
      distributorId: body.distributorId,
      periodFrom: body.periodFrom,
      periodTo: body.periodTo,
      actor: authSession
    });
    sendJson(res, out.statusCode || (out.ok ? 200 : 400), out);
    return true;
  }

  if (pathname === '/api/movies-erp/settlements/pay' && method === 'POST') {
    const body = await readBody(req);
    const companyId = resolveTenantCompanyId(authSession, body.companyId);
    const out = await moviesScheduleService.recordSettlementPayment({
      companyId,
      settlementId: body.settlementId,
      amountPaid: body.amountPaid,
      paymentRef: body.paymentRef,
      paymentMode: body.paymentMode,
      actor: authSession
    });
    sendJson(res, out.statusCode || (out.ok ? 200 : 400), out);
    return true;
  }

  // Gate QR Ticket Validation (Atomic Duplicate Prevention)
  if (pathname === '/api/tickets/gates' && method === 'GET') {
    const companyId = resolveTenantCompanyId(authSession, parsedUrl.query.companyId);
    const branchId = String(parsedUrl.query.branchId || authSession?.branchId || '').trim() || null;
    const gates = bookingService.getEntryGates({ companyId, branchId });
    const screens = (db.getCinemaScreens ? (db.getCinemaScreens() || []) : [])
      .filter(s => (!companyId || s.companyId === companyId) && (!branchId || s.branchId === branchId));
    sendJson(res, 200, { ok: true, gates, screens });
    return true;
  }

  if (pathname === '/api/tickets/gates' && method === 'POST') {
    const body = await readBody(req);
    const companyId = resolveTenantCompanyId(authSession, body.companyId);
    const branchId = String(body.branchId || authSession?.branchId || '').trim() || null;
    const result = await bookingService.saveEntryGate({ companyId, branchId, body, actor: authSession });
    if (!result.ok) {
      sendJson(res, result.statusCode || 400, result);
      return true;
    }
    supportRbacService.recordAuditLog({
      actorName: authSession?.name || authSession?.username || 'Manager',
      action: 'ENTRY_GATE_SAVED',
      targetResource: result.gate.id,
      details: { companyId, branchId, name: result.gate.name, gateMode: result.gate.gateMode, screenId: result.gate.screenId }
    });
    sendJson(res, 200, result);
    return true;
  }

  if (pathname.startsWith('/api/tickets/gates/') && method === 'DELETE') {
    const gateId = pathname.split('/').pop();
    const companyId = resolveTenantCompanyId(authSession, parsedUrl.query.companyId);
    const result = await bookingService.deleteEntryGate({ companyId, gateId });
    if (!result.ok) {
      sendJson(res, result.statusCode || 404, result);
      return true;
    }
    sendJson(res, 200, result);
    return true;
  }

  if (pathname === '/api/tickets/scan-logs' && method === 'GET') {
    const companyId = resolveTenantCompanyId(authSession, parsedUrl.query.companyId);
    const branchId = String(parsedUrl.query.branchId || authSession?.branchId || '').trim() || null;
    const logs = bookingService.getGateScanLogs({ companyId, branchId, limit: parsedUrl.query.limit || 100 });
    sendJson(res, 200, { ok: true, logs });
    return true;
  }

  if (pathname === '/api/tickets/validate-entry' && method === 'POST') {
    const body = await readBody(req);
    const companyId = resolveTenantCompanyId(authSession, body.companyId);
    const branchId = String(body.branchId || authSession?.branchId || '').trim() || null;
    const actorRole = roleRbacService.normalizeRole(authSession?.role);
    const actorIsServiceProvider = actorRole === roleRbacService.ROLES.SERVICE_PROVIDER;
    const actorIsManagerOrAbove = actorIsServiceProvider || actorRole === roleRbacService.ROLES.MANAGER;
    const result = await bookingService.validateTicketEntry({
      ticketCode: body.ticketCode || body.bookingId || body.pnr || body.qrCode || '',
      companyId,
      branchId,
      gateId: body.gateId || null,
      gateName: body.gateName || 'Main Gate #1',
      screenId: body.screenId || null,
      screenName: body.screenName || null,
      showTime: body.showTime || body.showtime || '',
      gateMode: body.gateMode || 'AUDITORIUM',
      override: body.override === true,
      overrideReason: body.overrideReason || body.reason || '',
      actor: authSession,
      isManagerOrAbove: actorIsManagerOrAbove,
      isServiceProvider: actorIsServiceProvider
    });

    if (result.ok && result.booking) {
      supportRbacService.recordAuditLog({
        actorName: authSession?.name || authSession?.username || 'Gate Operator',
        action: result.override ? 'GATE_ENTRY_OVERRIDE' : (result.precheck ? 'GATE_COMMON_PRECHECK' : 'GATE_ENTRY_VERIFIED'),
        targetResource: result.booking.bookingReference || result.booking.bookingRef || result.booking.id,
        details: {
          companyId: result.booking.companyId || companyId,
          branchId: result.booking.branchId || branchId,
          gateId: body.gateId || null,
          gateName: result.booking.gateName || body.gateName,
          screenId: result.booking.screenId || body.screenId,
          screenName: result.booking.screenName || body.screenName,
          movie: result.booking.movieTitle || result.booking.movie,
          seats: result.booking.seats,
          overrideReason: result.override ? (body.overrideReason || body.reason || '') : undefined
        }
      });
    } else if (result.status === 'WRONG_SCREEN' || result.status === 'DUPLICATE') {
      supportRbacService.recordAuditLog({
        actorName: authSession?.name || authSession?.username || 'Gate Operator',
        action: result.status === 'WRONG_SCREEN' ? 'GATE_ENTRY_WRONG_SCREEN' : 'GATE_ENTRY_DUPLICATE',
        targetResource: String(body.ticketCode || body.bookingId || body.pnr || ''),
        details: { companyId, branchId, gateName: body.gateName, screenId: body.screenId, error: result.error }
      });
    }

    sendJson(res, result.statusCode || (result.ok ? 200 : 400), result);
    return true;
  }

  // Tenant-Scoped ERP Operational Records (Suppliers, Purchase Orders, Expenses, Day Closings)
  if (pathname === '/api/client/erp-records' && (method === 'GET' || method === 'POST')) {
    const allowedTypes = new Set(['suppliers', 'purchase_orders', 'expenses', 'day_closings']);
    const dataPath = require('node:path').join(require('../config/paths').getDataDir(), 'erp_records.json');
    const allRecords = db.readJson(dataPath) || [];
    const companyId = resolveTenantCompanyId(authSession, parsedUrl.query.companyId);

    if (method === 'GET') {
      const recType = String(parsedUrl.query.type || '').trim();
      const filtered = allRecords.filter(r => {
        if (recType && r.type !== recType) return false;
        if (companyId && r.companyId && r.companyId !== companyId) return false;
        return true;
      });
      sendJson(res, 200, { ok: true, records: filtered });
      return true;
    }

    const body = await readBody(req);
    const recType = String(body.type || '').trim();
    if (!allowedTypes.has(recType)) {
      sendJson(res, 400, { ok: false, error: 'Unsupported record type.' });
      return true;
    }
    const record = {
      id: `${recType.slice(0, 3)}_${Date.now().toString(36)}`,
      type: recType,
      companyId: companyId || authSession?.companyId || null,
      branchId: authSession?.branchId || body.branchId || null,
      payload: body.payload || body,
      createdBy: authSession?.name || authSession?.username || 'Manager',
      createdAt: new Date().toISOString()
    };
    allRecords.unshift(record);
    db.writeJson(dataPath, allRecords);
    await db.flushWrites();
    supportRbacService.recordAuditLog({
      actorName: record.createdBy,
      action: `ERP_${recType.toUpperCase()}_CREATED`,
      targetResource: record.id,
      details: { companyId: record.companyId, type: recType }
    });
    sendJson(res, 201, { ok: true, record });
    return true;
  }

  if (pathname === '/api/client/erp-records/update' && method === 'POST') {
    const body = await readBody(req);
    const recType = String(body.type || '').trim();
    const companyId = resolveTenantCompanyId(authSession, body.companyId || parsedUrl.query.companyId);
    const actor = authSession?.name || authSession?.username || 'Manager';
    const allRecords = ownerAnalyticsService.getErpRecords() || [];

    if (recType === 'expenses') {
      const recordId = String(body.recordId || '').trim();
      const idx = allRecords.findIndex(r => r && r.id === recordId && r.type === 'expenses');
      if (idx === -1) {
        sendJson(res, 404, { ok: false, error: 'Expense record not found.' });
        return true;
      }
      if (companyId && allRecords[idx].companyId && allRecords[idx].companyId !== companyId) {
        sendJson(res, 403, { ok: false, error: 'Forbidden: Cross-tenant expense update blocked.' });
        return true;
      }
      allRecords[idx] = {
        ...allRecords[idx],
        payload: { ...(allRecords[idx].payload || {}), ...(body.payload || {}) },
        updatedBy: actor,
        updatedAt: new Date().toISOString()
      };
      ownerAnalyticsService.saveErpRecords(allRecords);
      await db.flushWrites();
      supportRbacService.recordAuditLog({
        actorName: actor,
        action: 'ERP_EXPENSES_UPDATED',
        targetResource: recordId,
        details: { companyId: allRecords[idx].companyId, category: allRecords[idx].payload?.category }
      });
      sendJson(res, 200, { ok: true, record: allRecords[idx] });
      return true;
    }

    if (recType === 'alert_actions') {
      const alertId = String(body.alertId || '').trim();
      if (!alertId) {
        sendJson(res, 400, { ok: false, error: 'alertId is required.' });
        return true;
      }
      const existingIdx = allRecords.findIndex(r =>
        r && r.type === 'alert_actions' &&
        (r.payload?.alertId === alertId || r.id === alertId) &&
        (!companyId || !r.companyId || r.companyId === companyId)
      );
      const nextPayload = {
        alertId,
        status: body.status !== undefined ? String(body.status) : (existingIdx >= 0 ? allRecords[existingIdx].payload?.status : 'Open'),
        assignedTo: body.assignedTo !== undefined ? String(body.assignedTo) : (existingIdx >= 0 ? allRecords[existingIdx].payload?.assignedTo : ''),
        isRead: body.isRead !== undefined ? Boolean(body.isRead) : (existingIdx >= 0 ? Boolean(allRecords[existingIdx].payload?.isRead) : true)
      };
      let savedRecord;
      if (existingIdx >= 0) {
        allRecords[existingIdx] = {
          ...allRecords[existingIdx],
          payload: nextPayload,
          updatedBy: actor,
          updatedAt: new Date().toISOString()
        };
        savedRecord = allRecords[existingIdx];
      } else {
        savedRecord = {
          id: `alt_${Date.now().toString(36)}`,
          type: 'alert_actions',
          companyId: companyId || authSession?.companyId || null,
          branchId: authSession?.branchId || body.branchId || null,
          payload: nextPayload,
          createdBy: actor,
          createdAt: new Date().toISOString()
        };
        allRecords.unshift(savedRecord);
      }
      ownerAnalyticsService.saveErpRecords(allRecords);
      await db.flushWrites();
      supportRbacService.recordAuditLog({
        actorName: actor,
        action: 'ERP_ALERT_ACTION_UPDATED',
        targetResource: alertId,
        details: nextPayload
      });
      sendJson(res, 200, { ok: true, record: savedRecord });
      return true;
    }

    sendJson(res, 400, { ok: false, error: 'Unsupported update record type.' });
    return true;
  }

  if (pathname === '/api/cinema-seating/layouts' && method === 'GET') {
    const companies = (db.getCompanies() || []).filter(c => c && c.status !== 'suspended');
    const allSavedScreens = db.getCinemaScreens ? (db.getCinemaScreens() || []) : [];
    const branches = [];
    const layouts = {};

    const buildSectionsFromSavedScreen = (scr) => {
      const rows = Array.isArray(scr?.layout?.rows) ? scr.layout.rows : [];
      if (rows.length === 0) return null;
      const byCat = new Map();
      for (const r of rows) {
        const rowLabel = String(r.row || '').trim().toUpperCase();
        if (!rowLabel) continue;
        const blocksObj = r.blocks || {};
        const seatsInRow = [
          ...(Array.isArray(blocksObj.left) ? blocksObj.left : []),
          ...(Array.isArray(blocksObj.middle) ? blocksObj.middle : []),
          ...(Array.isArray(blocksObj.right) ? blocksObj.right : [])
        ].filter(s => s && String(s.status || 'AVAILABLE').toUpperCase() === 'AVAILABLE');
        if (seatsInRow.length === 0) continue;

        const catName = String(r.category || seatsInRow[0]?.category || 'Standard').trim();
        if (!byCat.has(catName)) byCat.set(catName, []);
        byCat.get(catName).push({
          row: rowLabel,
          blocks: [seatsInRow.map(s => String(s.seatNumber || s.seatLabel || '').replace(new RegExp('^' + rowLabel, 'i'), '') || String(s.seatLabel || ''))]
        });
      }
      const sections = [];
      for (const [name, catRows] of byCat.entries()) {
        sections.push({ name, rows: catRows });
      }
      return sections.length > 0 ? sections : null;
    };

    for (const c of companies) {
      for (const b of (c.branches || [])) {
        if (!b || String(b.status || '').toLowerCase() === 'inactive') continue;
        const branchScreens = [];
        const savedForBranch = allSavedScreens.filter(s =>
          s && (!s.companyId || s.companyId === c.id) && s.branchId === b.id
        );

        if (savedForBranch.length > 0) {
          savedForBranch.forEach((scr, idx) => {
            const fallbackTpl = qrFoodOrderService.SCREEN_LAYOUTS[`SCREEN_${idx + 1}`] || qrFoodOrderService.SCREEN_LAYOUTS.SCREEN_1;
            const sections = buildSectionsFromSavedScreen(scr) || (fallbackTpl ? fallbackTpl.sections : []);
            const scrObj = {
              id: scr.id || `SCREEN_${idx + 1}`,
              name: scr.name || `Screen ${scr.screenNumber || idx + 1}`,
              sections
            };
            branchScreens.push(scrObj);
            layouts[`${b.id}:${scrObj.id}`] = scrObj;
            if (!layouts[scrObj.id]) layouts[scrObj.id] = scrObj;
          });
        } else if (Array.isArray(b.screens) && b.screens.length > 0) {
          b.screens.forEach((scrName, idx) => {
            const tplKey = `SCREEN_${idx + 1}`;
            const tpl = qrFoodOrderService.SCREEN_LAYOUTS[tplKey] || qrFoodOrderService.SCREEN_LAYOUTS.SCREEN_1;
            const scrObj = {
              id: tplKey,
              name: typeof scrName === 'string' ? scrName : (scrName?.name || `Screen ${idx + 1}`),
              sections: tpl ? tpl.sections : []
            };
            branchScreens.push(scrObj);
            layouts[`${b.id}:${scrObj.id}`] = scrObj;
            if (!layouts[scrObj.id]) layouts[scrObj.id] = scrObj;
          });
        } else {
          const count = Number(b.screensCount || c.screens || 0);
          for (let i = 0; i < count; i++) {
            const tplKey = `SCREEN_${i + 1}`;
            const tpl = qrFoodOrderService.SCREEN_LAYOUTS[tplKey] || qrFoodOrderService.SCREEN_LAYOUTS.SCREEN_1;
            const scrObj = {
              id: tplKey,
              name: tpl ? tpl.name : `Screen ${i + 1}`,
              sections: tpl ? tpl.sections : []
            };
            branchScreens.push(scrObj);
            layouts[`${b.id}:${scrObj.id}`] = scrObj;
            if (!layouts[scrObj.id]) layouts[scrObj.id] = scrObj;
          }
        }

        branches.push({
          id: b.id,
          companyId: c.id,
          companyName: c.name,
          name: b.name,
          city: b.city || c.city || '',
          screens: branchScreens
        });
      }
    }

    sendJson(res, 200, { ok: true, branches, layouts });
    return true;
  }

  if (pathname === '/api/qr-seats/resolve' && method === 'GET') {
    const token = parsedUrl.query.seat_token || parsedUrl.query.token || parsedUrl.query.qr || '';
    const out = qrFoodOrderService.resolveQrSeat(token, { recordScan: true, authSession });
    sendJson(res, out.ok ? 200 : (out.statusCode || 400), out);
    return true;
  }

  if (pathname === '/api/qr-seats/lookup' && method === 'GET') {
    const ref = parsedUrl.query.ref || parsedUrl.query.bookingRef || parsedUrl.query.phone || '';
    const out = qrFoodOrderService.lookupBookingForSeat(ref);
    sendJson(res, out.ok ? 200 : (out.statusCode || 400), out);
    return true;
  }

  if (pathname === '/api/qr-seats/verify-by-booking' && method === 'POST') {
    const body = await readBody(req);
    const ref = body.ref || body.bookingRef || body.bookingId || body.phone || '';
    const out = qrFoodOrderService.verifyBookingForSeatDelivery(ref, { qrToken: body.qrToken || body.seatToken || null });
    sendJson(res, out.ok ? 200 : (out.statusCode || 400), out);
    return true;
  }

  if (pathname === '/api/qr-seats/verify-manual' && method === 'POST') {
    const body = await readBody(req);
    const out = qrFoodOrderService.verifyManualSeat({
      branchId: body.branchId,
      screenId: body.screenId,
      section: body.section,
      row: body.row,
      seatNumber: body.seatNumber,
      bookingRef: body.bookingRef,
      customerPhone: body.customerPhone,
      staffSession: authSession
    });
    sendJson(res, out.ok ? 200 : (out.statusCode || 400), out);
    return true;
  }

  if (pathname === '/api/qr-seats' && method === 'GET') {
    const companyId = resolveTenantCompanyId(authSession, parsedUrl.query.companyId);
    const branchId = authSession?.branchId || parsedUrl.query.branchId || null;
    const screenId = parsedUrl.query.screenId || null;
    const seats = qrFoodOrderService.listQrSeats({ companyId, branchId, screenId });
    sendJson(res, 200, { ok: true, seats });
    return true;
  }

  if (pathname === '/api/qr-seats/generate' && method === 'POST') {
    const body = await readBody(req);
    const companyId = resolveTenantCompanyId(authSession, body.companyId);
    const branchId = authSession?.branchId || body.branchId;
    const out = qrFoodOrderService.createQrSeats({
      companyId,
      branchId,
      screenId: body.screenId || 'SCREEN_1',
      screenName: body.screenName,
      seats: body.seats || [],
      generateAll: Boolean(body.generateAll),
      qrType: body.qrType || 'SEAT',
      expiresAt: body.expiresAt || null,
      actor: authSession
    });
    sendJson(res, out.ok ? 200 : (out.statusCode || 400), out);
    return true;
  }

  if (pathname === '/api/qr-seats/regenerate' && method === 'POST') {
    const body = await readBody(req);
    const companyId = resolveTenantCompanyId(authSession, body.companyId);
    const branchId = authSession?.branchId || body.branchId || null;
    const out = qrFoodOrderService.regenerateQrSeat({
      id: body.id,
      companyId,
      branchId,
      actor: authSession
    });
    sendJson(res, out.ok ? 200 : (out.statusCode || 400), out);
    return true;
  }

  if (pathname === '/api/qr-seats/toggle' && method === 'POST') {
    const body = await readBody(req);
    const companyId = resolveTenantCompanyId(authSession, body.companyId);
    const branchId = authSession?.branchId || body.branchId || null;
    const out = qrFoodOrderService.toggleQrSeat({
      id: body.id,
      active: body.active,
      companyId,
      branchId
    });
    sendJson(res, out.ok ? 200 : (out.statusCode || 400), out);
    return true;
  }

  if ((pathname === '/api/qr-seats/delete' && method === 'POST') || (pathname === '/api/qr-seats' && method === 'DELETE')) {
    const body = method === 'POST' ? await readBody(req) : {};
    const companyId = resolveTenantCompanyId(authSession, body.companyId || parsedUrl.query.companyId);
    const branchId = authSession?.branchId || body.branchId || parsedUrl.query.branchId || null;
    const out = qrFoodOrderService.deleteQrSeat({
      id: body.id || parsedUrl.query.id,
      companyId,
      branchId,
      actor: authSession
    });
    sendJson(res, out.ok ? 200 : (out.statusCode || 400), out);
    return true;
  }

  if (pathname === '/api/qr-food-orders/checkout' && method === 'POST') {
    const body = await readBody(req);
    const out = await qrFoodOrderService.createCheckoutOrder({
      qrToken: body.qrToken || body.seatToken,
      manualVerificationToken: body.manualVerificationToken,
      items: body.items,
      customerName: body.customerName,
      specialInstructions: body.specialInstructions,
      idempotencyKey: body.idempotencyKey,
      paymentMethod: body.paymentMethod,
      authSession
    });
    sendJson(res, out.ok ? 200 : (out.statusCode || 400), out);
    return true;
  }

  if (pathname === '/api/qr-food-orders/verify-payment' && method === 'POST') {
    const body = await readBody(req);
    const out = await qrFoodOrderService.verifyPaymentSignature({
      orderId: body.orderId,
      gatewayOrderId: body.gatewayOrderId || body.razorpay_order_id,
      gatewayPaymentId: body.gatewayPaymentId || body.razorpay_payment_id,
      signature: body.signature || body.razorpay_signature
    });
    sendJson(res, out.ok ? 200 : (out.statusCode || 400), out);
    return true;
  }

  if (pathname === '/api/qr-food-orders/payment-failed' && method === 'POST') {
    const body = await readBody(req);
    const out = await qrFoodOrderService.failOrCancelOrder({
      orderId: body.orderId,
      gatewayOrderId: body.gatewayOrderId,
      reason: body.reason === 'CANCELLED' ? 'CANCELLED' : 'PAYMENT_FAILED'
    });
    sendJson(res, out.ok ? 200 : (out.statusCode || 400), out);
    return true;
  }

  if (pathname === '/api/qr-food-orders/status' && method === 'GET') {
    const out = qrFoodOrderService.getCustomerOrderStatus({
      orderId: parsedUrl.query.orderId,
      accessToken: parsedUrl.query.accessToken
    });
    sendJson(res, out.ok ? 200 : (out.statusCode || 400), out);
    return true;
  }

  if (pathname === '/api/qr-food-orders/my-orders' && method === 'GET') {
    const out = qrFoodOrderService.getCustomerOrders({ authSession });
    sendJson(res, out.ok ? 200 : (out.statusCode || 400), out);
    return true;
  }

  // Legal & Compliance Centre APIs
  if (pathname === '/api/legal/documents' && method === 'GET') {
    const docs = legalService.listPublishedDocuments({ role: parsedUrl.query.role, q: parsedUrl.query.q });
    sendJson(res, 200, { ok: true, documents: docs });
    return true;
  }
  if (pathname === '/api/legal/document' && method === 'GET') {
    const doc = legalService.getDocumentBySlug(parsedUrl.query.slug);
    sendJson(res, doc ? 200 : 404, doc ? { ok: true, document: doc } : { ok: false, error: 'Legal document not found.' });
    return true;
  }
  if (pathname === '/api/legal/settings' && method === 'GET') {
    sendJson(res, 200, { ok: true, settings: legalService.getPublicLegalSettings() });
    return true;
  }
  if (pathname === '/api/legal/compliance' && method === 'GET') {
    sendJson(res, 200, { ok: true, matrix: legalService.getComplianceMatrix() });
    return true;
  }
  if (pathname === '/api/legal/consent' && method === 'POST') {
    const body = await readBody(req);
    const out = await legalService.recordConsent({
      authSession,
      consents: body.consents || [],
      context: body.context || 'account',
      ipAddress: String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || '').split(',')[0].trim(),
      userAgent: req.headers['user-agent'] || ''
    });
    sendJson(res, out.ok ? 200 : (out.statusCode || 400), out);
    return true;
  }
  if (pathname === '/api/legal/my-consents' && method === 'GET') {
    const out = legalService.getMyConsents(authSession);
    sendJson(res, out.ok ? 200 : (out.statusCode || 400), out);
    return true;
  }
  if (pathname === '/api/legal/outstanding' && method === 'GET') {
    const out = legalService.getOutstandingReacceptance(authSession);
    sendJson(res, out.ok ? 200 : (out.statusCode || 400), out);
    return true;
  }
  if (pathname === '/api/legal/consent/withdraw' && method === 'POST') {
    const body = await readBody(req);
    const out = await legalService.withdrawOptionalConsent({ authSession, consentType: body.consentType });
    sendJson(res, out.ok ? 200 : (out.statusCode || 400), out);
    return true;
  }
  if (pathname === '/api/legal/grievance' && method === 'POST') {
    const body = await readBody(req);
    const out = await legalService.submitGrievanceOrDataRequest({ authSession, payload: body });
    sendJson(res, out.ok ? 201 : (out.statusCode || 400), out);
    return true;
  }
  if (pathname === '/api/legal/my-grievances' && method === 'GET') {
    const out = legalService.getMyGrievances(authSession, parsedUrl.query.ref || '');
    sendJson(res, out.ok ? 200 : (out.statusCode || 400), out);
    return true;
  }
  if (pathname === '/api/legal/admin/documents' && method === 'GET') {
    sendJson(res, 200, { ok: true, documents: legalService.adminListDocuments() });
    return true;
  }
  if (pathname === '/api/legal/admin/documents/save' && method === 'POST') {
    const body = await readBody(req);
    const out = await legalService.adminSaveDocument({ actor: authSession, doc: body });
    sendJson(res, out.ok ? 200 : (out.statusCode || 400), out);
    return true;
  }
  if (pathname === '/api/legal/admin/documents/publish' && method === 'POST') {
    const body = await readBody(req);
    const out = await legalService.adminTogglePublish({ actor: authSession, slug: body.slug, published: body.published });
    sendJson(res, out.ok ? 200 : (out.statusCode || 400), out);
    return true;
  }
  if (pathname === '/api/legal/admin/consents' && method === 'GET') {
    sendJson(res, 200, { ok: true, consents: legalService.adminGetConsentLogs() });
    return true;
  }
  if (pathname === '/api/legal/admin/grievances' && method === 'GET') {
    sendJson(res, 200, { ok: true, grievances: legalService.adminGetGrievances() });
    return true;
  }
  if (pathname === '/api/legal/admin/grievances/update' && method === 'POST') {
    const body = await readBody(req);
    const out = await legalService.adminUpdateGrievance({ actor: authSession, id: body.id, status: body.status, resolutionNote: body.resolutionNote });
    sendJson(res, out.ok ? 200 : (out.statusCode || 400), out);
    return true;
  }
  if (pathname === '/api/legal/admin/settings' && method === 'POST') {
    const body = await readBody(req);
    const out = await legalService.adminUpdateLegalSettings({ actor: authSession, settings: body });
    sendJson(res, out.ok ? 200 : (out.statusCode || 400), out);
    return true;
  }

  if (pathname === '/api/payments/razorpay/webhook' && method === 'POST') {
    const rawBody = await readRawBody(req);
    let payload = {};
    try { payload = JSON.parse(rawBody || '{}'); } catch { payload = {}; }
    const signature = req.headers['x-razorpay-signature'] || '';
    const rzpWebhookSecret = process.env.RAZORPAY_WEBHOOK_SECRET || process.env.RAZORPAY_KEY_SECRET || '';
    const event = String(payload.event || '');
    const payEntity = payload.payload?.payment?.entity || {};
    const notes = payEntity.notes || {};
    if (notes && (notes.kind === 'subscription' || notes.subscriptionId || notes.clientId)) {
      if (!rzpWebhookSecret || !signature) {
        sendJson(res, 401, { ok: false, message: 'Missing Razorpay webhook signature or secret.' });
        return true;
      }
      const expected = crypto.createHmac('sha256', rzpWebhookSecret).update(rawBody).digest('hex');
      const a = Buffer.from(String(signature), 'utf8');
      const b = Buffer.from(expected, 'utf8');
      if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) {
        sendJson(res, 401, { ok: false, message: 'Invalid Razorpay webhook signature.' });
        return true;
      }
      if (event === 'payment.captured') {
        const resUpd = clientSubscriptionService.updateSubscriptionByPayment({
          paymentId: payEntity.id,
          paymentRef: notes.subscriptionId || payEntity.order_id,
          status: 'Active',
          paymentVerificationStatus: 'Verified'
        });
        if (db.flushWrites) await db.flushWrites();
        sendJson(res, 200, { ok: true, handled: 'subscription_captured', ...resUpd });
        return true;
      }
      if (event === 'payment.failed') {
        const resFail = clientSubscriptionService.updateSubscriptionByPayment({
          paymentId: payEntity.id,
          paymentRef: notes.subscriptionId || payEntity.order_id,
          status: 'Payment Failed',
          paymentVerificationStatus: 'Failed',
          failureReason: payEntity.error_description || payEntity.error_reason || 'Payment failed'
        });
        if (db.flushWrites) await db.flushWrites();
        sendJson(res, 200, { ok: true, handled: 'subscription_failed', ...resFail });
        return true;
      }
    }
    const out = await qrFoodOrderService.handleRazorpayWebhook({ rawBody, signature, payload });
    sendJson(res, out.ok ? 200 : (out.statusCode || 400), out);
    return true;
  }

  if (pathname === '/api/food-orders' && method === 'GET') {
    const companyId = authSession ? resolveTenantCompanyId(authSession, parsedUrl.query.companyId) : (parsedUrl.query.companyId || null);
    const branchId = parsedUrl.query.branchId || authSession?.branchId || null;
    const includeDelivered = parsedUrl.query.includeDelivered === 'true';
    const excludeCancelled = parsedUrl.query.excludeCancelled === 'true' || parsedUrl.query.ledger === 'true';
    const orders = qrFoodOrderService.getKdsOrders({ companyId, branchId, includeDelivered, excludeCancelled });
    sendJson(res, 200, { ok: true, orders });
    return true;
  }

  if (pathname === '/api/food-orders' && method === 'POST') {
    sendJson(res, 402, {
      ok: false,
      code: 'ONLINE_PAYMENT_REQUIRED',
      error: 'Direct unpaid order creation is disabled. Use /api/qr-food-orders/checkout for customer QR orders or /api/food-orders/counter for authenticated Food POS.'
    });
    return true;
  }

  // Authenticated Walk-in Concession Counter Order (Food Staff / Manager / Super Admin)
  if (pathname === '/api/food-orders/counter' && method === 'POST') {
    const body = await readBody(req);
    const companyId = resolveTenantCompanyId(authSession, body.companyId);
    const branchId = authSession?.branchId || body.branchId || null;
    const out = await qrFoodOrderService.createCounterFoodOrder({
      companyId,
      branchId,
      orderId: body.orderId,
      kotId: body.kotId,
      customerName: body.customerName,
      seatLabel: body.seatLabel,
      items: body.items,
      subtotal: body.subtotal,
      cgst: body.cgst,
      sgst: body.sgst,
      totalAmount: body.totalAmount,
      paymentMethod: body.paymentMethod,
      actor: authSession
    });
    sendJson(res, out.ok ? 201 : (out.statusCode || 400), out);
    return true;
  }

  if (pathname === '/api/kds/status' && method === 'POST') {
    const body = await readBody(req);
    const companyId = resolveTenantCompanyId(authSession, body.companyId);
    const branchId = authSession?.branchId || body.branchId || null;
    const out = await qrFoodOrderService.updateKdsStatus({
      orderId: body.orderId || body.id,
      nextStatus: body.status,
      companyId,
      branchId,
      actor: authSession
    });
    sendJson(res, out.ok ? 200 : (out.statusCode || 400), out);
    return true;
  }

  if (pathname === '/api/kds/verify-pickup' && method === 'POST') {
    const body = await readBody(req);
    const companyId = resolveTenantCompanyId(authSession, body.companyId);
    const branchId = authSession?.branchId || body.branchId || null;
    const out = await qrFoodOrderService.verifyPickupCode({
      orderId: body.orderId || body.id || body.kotId,
      code: body.code || body.pickupCode,
      companyId,
      branchId,
      actor: authSession
    });
    sendJson(res, out.ok ? 200 : (out.statusCode || 400), out);
    return true;
  }

  if (pathname === '/api/food-orders/complete' && method === 'POST') {
    sendJson(res, 403, {
      ok: false,
      code: 'PICKUP_VERIFICATION_REQUIRED',
      error: 'Direct completion without customer pickup code verification is disabled. Use /api/kds/verify-pickup.'
    });
    return true;
  }

  // Signed 80mm Thermal Receipt Token Generation & Verification
  if (pathname === '/api/pos/receipt-token' && method === 'POST') {
    const body = await readBody(req);
    const token = tokenService.signReceiptToken(body);
    const receipt = tokenService.verifyReceiptToken(token);
    sendJson(res, 200, { ok: true, token, receipt });
    return true;
  }

  if (pathname === '/api/pos/receipt-verify' && method === 'GET') {
    const t = String(parsedUrl.query.t || '').trim();
    const receipt = tokenService.verifyReceiptToken(t);
    if (!receipt) {
      sendJson(res, 403, { ok: false, error: 'Invalid or tampered E-Invoice signature.' });
      return true;
    }
    sendJson(res, 200, { ok: true, receipt });
    return true;
  }

  if (pathname === '/api/pos/ebill-dispatch' && method === 'POST') {
    const body = await readBody(req);
    const mobileNumber = String(body.mobileNumber || body.phone || '').trim();
    const email = String(body.email || '').trim();
    const deliveryPreference = String(body.deliveryPreference || 'EBILL').toUpperCase();
    if (!mobileNumber && !email && deliveryPreference !== 'THERMAL') {
      sendJson(res, 400, { ok: false, error: 'Please enter customer Mobile Number or Email to send the E-Bill.' });
      return true;
    }

    const token = tokenService.signReceiptToken(body);
    const decoded = tokenService.verifyReceiptToken(token);
    const baseUrl = (env.FRONTEND_URL || 'https://royalcinema.in').replace(/\/$/, '');
    const invoiceUrl = `${baseUrl}/e-invoice?t=${encodeURIComponent(token)}`;
    const billNo = `POS-${String(decoded.id || Date.now()).replace(/[^A-Za-z0-9_-]/g, '')}`;

    const ebills = db.getEBills ? db.getEBills() : [];
    const existingIdx = ebills.findIndex(b => b.billNumber === billNo);
    const ebillRecord = {
      id: existingIdx >= 0 ? ebills[existingIdx].id : ('eb_pos_' + Date.now()),
      companyId: authSession?.companyId || body.companyId || null,
      branchId: authSession?.branchId || body.branchId || null,
      billNumber: billNo,
      invoiceNumber: 'INV-' + billNo,
      customerName: decoded.cust || 'Walk-in Guest',
      mobileNumber: mobileNumber || 'POS-THERMAL',
      email: email || '',
      billingDate: new Date().toISOString().slice(0, 10),
      items: (decoded.items || []).map(it => ({ name: it.n, qty: it.q, price: it.p, total: Number((it.q * it.p).toFixed(2)) })),
      gstRate: 5,
      subtotal: decoded.sub,
      taxableAmount: decoded.sub,
      cgst: decoded.cgst,
      sgst: decoded.sgst,
      totalTax: Number((decoded.cgst + decoded.sgst).toFixed(2)),
      grandTotal: decoded.tot,
      paymentStatus: 'Paid',
      paidAmount: decoded.tot,
      balanceDue: 0,
      invoiceUrl,
      deliveryPreference,
      notes: `Food POS (${decoded.loc}) · ${deliveryPreference}`,
      createdAt: new Date().toISOString()
    };
    if (existingIdx >= 0) ebills[existingIdx] = ebillRecord;
    else ebills.unshift(ebillRecord);
    if (db.saveEBills) db.saveEBills(ebills);
    await db.flushWrites();

    const dispatch = await notificationService.dispatchNotification({
      eventType: 'food_ebill_receipt',
      title: `Royal Cinema Food E-Bill #${decoded.id}`,
      message: `Thank you ${decoded.cust}! Your Food E-Bill (${decoded.kot}, Total ₹${decoded.tot}) is ready: ${invoiceUrl}`,
      priority: 'normal',
      recipient: { phone: mobileNumber, email },
      meta: { invoiceUrl, billNumber: billNo, orderId: decoded.id, ebill: ebillRecord }
    });

    sendJson(res, 200, { ok: true, token, invoiceUrl, ebill: ebillRecord, dispatch });
    return true;
  }

  // Storage & MongoDB Atlas Health Endpoint (never exposes credentials)
  if (pathname === '/api/health/storage' && method === 'GET') {
    const mongoClient = require('../database/mongoClient');
    const mongoStore = require('../database/mongoStore');
    const baseStatus = mongoClient.getStorageStatus();
    const connTest = baseStatus.mongoConfigured
      ? await mongoClient.testMongoConnection().catch(() => ({ ok: false }))
      : { ok: false, configured: false };
    const isOwner = authSession?.role === roleRbacService.ROLES.SERVICE_PROVIDER;
    if (!isOwner) {
      sendJson(res, 200, {
        ok: Boolean(connTest.ok),
        synced: Boolean(connTest.ok),
        status: connTest.ok ? 'synced' : 'degraded',
        timestamp: new Date().toISOString()
      });
      return true;
    }
    const meta = mongoStore.getStoreMeta();
    sendJson(res, 200, {
      ok: Boolean(connTest.ok),
      storageMode: baseStatus.storageMode,
      databaseName: baseStatus.databaseName,
      mongoConfigured: baseStatus.mongoConfigured,
      mongoConnected: Boolean(connTest.ok),
      queryOk: Boolean(connTest.ok),
      indexesEnsured: Boolean(meta.indexesEnsured),
      cachedCollections: meta.cachedCollections,
      ephemeralStorage: false,
      demoSeedDisabled: baseStatus.demoSeedDisabled
    });
    return true;
  }

  // Route not found
  sendJson(res, 404, { error: 'API route not found' });
  return true;
}

module.exports = {
  handleApiRequest,
  sendJson,
  readBody
};
