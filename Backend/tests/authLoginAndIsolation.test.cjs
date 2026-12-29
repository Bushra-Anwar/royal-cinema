'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { Readable } = require('node:stream');

process.env.NODE_ENV = 'test';
process.env.MONGODB_DB_NAME = `royalcinema_test_auth_${process.pid}`;
process.env.APP_SECRET_KEY = 'test-secret-key-for-auth-regression-123456';
process.env.QR_PICKUP_SECRET = 'test-qr-secret-key-for-auth-regression-654321';

const db = require('../backend/database/db');
const mongoStore = require('../backend/database/mongoStore');
const mongoClient = require('../backend/database/mongoClient');
const passwordService = require('../backend/services/passwordService');
const otpService = require('../backend/services/otpService');
const authService = require('../backend/services/authService');
const { handleApiRequest } = require('../backend/routes/apiRouter');

function makeReqRes(method, urlPath, { body = null, headers = {}, ip = '127.0.0.1' } = {}) {
  return new Promise((resolve) => {
    const payload = body ? JSON.stringify(body) : null;
    const req = Readable.from(payload ? [Buffer.from(payload)] : []);
    req.method = method;
    req.url = urlPath;
    const normalizedHeaders = {};
    for (const [k, v] of Object.entries(headers)) normalizedHeaders[k.toLowerCase()] = v;
    req.headers = { host: '127.0.0.1:3000', ...normalizedHeaders };
    req.socket = { remoteAddress: ip };

    const chunks = [];
    let statusCode = 200;
    const resHeaders = {};
    let resolved = false;
    const finish = () => {
      if (resolved) return;
      resolved = true;
      const raw = Buffer.concat(chunks).toString('utf8');
      let json = null;
      try { json = JSON.parse(raw); } catch {}
      resolve({ statusCode, headers: resHeaders, raw, json });
    };

    const res = {
      writeHead(code, hdrs = {}) { statusCode = code; Object.assign(resHeaders, hdrs); },
      setHeader(k, v) { resHeaders[k] = v; },
      end(chunk) {
        if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
        finish();
      }
    };

    handleApiRequest(req, res).then(finish).catch((err) => {
      statusCode = 500;
      resolve({ statusCode, headers: resHeaders, raw: err.message, json: { ok: false, error: err.message } });
    });
  });
}

test('Auth Login, Email Normalization, Client Recovery & Tenant Isolation', async (t) => {
  await db.initStorage();
  const mongoDb = await mongoClient.getDatabase();

  t.after(async () => {
    try {
      await mongoDb.dropDatabase();
    } catch (_) {}
  });

  // 1. Guardrail: never connect to live 'royalcinema' during tests
  assert.notEqual(mongoClient.getMongoDbName(), 'royalcinema');
  assert.ok(mongoClient.getMongoDbName().startsWith('royalcinema_test_'));

  const { salt: cmpSalt, hash: cmpHash } = await passwordService.hashPassword('ArtyssaPass@2026');
  const { salt: expSalt, hash: expHash } = await passwordService.hashPassword('ExpiredPass@2026');

  db.saveCompanies([
    {
      id: 'cmp_auth_a',
      name: 'Alpha Cinema',
      adminUsername: 'alpha_admin@example.test',
      adminEmail: 'alpha_admin@example.test',
      adminSalt: cmpSalt,
      adminHash: cmpHash,
      status: 'active',
      branches: [{ id: 'br_a1', name: 'Alpha Main', screensCount: 2, screens: ['Screen 1', 'Screen 2'], status: 'active' }],
      subscription: { planName: '2 Screens', status: 'Active', validTill: '2028-12-31' }
    },
    {
      id: 'cmp_auth_expired',
      name: 'Expired Cinema',
      adminUsername: 'expired@example.test',
      adminEmail: 'expired@example.test',
      adminSalt: expSalt,
      adminHash: expHash,
      status: 'active',
      branches: [{ id: 'br_e1', name: 'Expired Main', screensCount: 1, screens: ['Screen 1'], status: 'expired' }],
      subscription: { planName: '1 Screen', status: 'Expired', validTill: '2025-01-01' }
    }
  ]);

  db.saveUsers([]);
  db.saveClients([
    {
      id: 'cli-test-artyssa',
      companyId: 'cmp-test-artyssa',
      companyName: 'Artyssa Test Cinema',
      ownerName: 'Artyssa Owner',
      email: 'artyssa_recovery@example.test',
      accountStatus: 'Active',
      createdAt: '2026-12-07T00:00:00.000Z'
    }
  ]);
  db.saveSubscriptions([
    {
      id: 'sub-test-artyssa',
      clientId: 'cli-test-artyssa',
      companyId: 'cmp-test-artyssa',
      companyName: 'Artyssa Test Cinema',
      planName: '2 Screens',
      billingCycle: 'Yearly',
      finalPayableAmount: 60000,
      status: 'Active',
      expiryDate: '2027-12-31'
    }
  ]);
  await mongoStore.flushPendingWrites();

  // 2. Valid login with uppercase + whitespace normalization
  const loginOk = await makeReqRes('POST', '/api/auth/login', {
    body: { identifier: '  ALPHA_ADMIN@EXAMPLE.TEST  ', password: 'ArtyssaPass@2026', rememberMe: true }
  });
  assert.equal(loginOk.statusCode, 200);
  assert.equal(loginOk.json?.ok, true);
  assert.ok(loginOk.json?.token);
  assert.equal(loginOk.json?.user?.companyId, 'cmp_auth_a');
  assert.ok(String(loginOk.headers['Set-Cookie'] || '').includes('rc_session='));

  // 3. Session persistence check (/api/auth/session)
  const meRes = await makeReqRes('GET', '/api/auth/session', {
    headers: { authorization: `Bearer ${loginOk.json.token}` }
  });
  assert.equal(meRes.statusCode, 200);
  assert.equal(meRes.json?.ok, true);
  assert.equal(meRes.json?.user?.companyId, 'cmp_auth_a');

  // 4. Wrong password
  const wrongPass = await makeReqRes('POST', '/api/auth/login', {
    body: { identifier: 'alpha_admin@example.test', password: 'WrongPassword123' }
  });
  assert.equal(wrongPass.statusCode, 401);
  assert.equal(wrongPass.json?.ok, false);

  // 5. Unknown email
  const unknownUser = await makeReqRes('POST', '/api/auth/login', {
    body: { identifier: 'nobody_unknown@example.test', password: 'AnyPassword123' }
  });
  assert.equal(unknownUser.statusCode, 401);
  assert.equal(unknownUser.json?.ok, false);
  assert.equal(unknownUser.json?.message, 'Invalid username/email or password.');

  // 6. Expired subscription preserved (403 SUBSCRIPTION_INACTIVE)
  const expiredRes = await makeReqRes('POST', '/api/auth/login', {
    body: { identifier: 'expired@example.test', password: 'ExpiredPass@2026' }
  });
  assert.equal(expiredRes.statusCode, 403);
  assert.equal(expiredRes.json?.code, 'SUBSCRIPTION_INACTIVE');

  // 7. Client exists in clients+subscriptions without companies credential -> clear recovery guidance
  const missingCompanyLogin = await authService.authenticateUser('artyssa_recovery@example.test', 'SomePass@123');
  assert.equal(missingCompanyLogin.ok, false);
  assert.equal(missingCompanyLogin.forcePasswordReset, true);

  // Verify otpService can reset password for that client and restore companies record
  const otpCode = '654321';
  const { salt: otpSalt, hash: otpHash } = await passwordService.hashPassword(otpCode);
  db.saveEmailOtps([
    {
      id: 'otp-test-1',
      email: 'artyssa_recovery@example.test',
      purpose: 'password_reset',
      otpSalt,
      otpHash,
      attempts: 0,
      maxAttempts: 5,
      consumed: false,
      verified: false,
      expiresAtMs: Date.now() + 600000,
      createdAtMs: Date.now()
    }
  ]);
  const resetRes = await otpService.resetPasswordWithOtp({
    email: 'artyssa_recovery@example.test',
    otp: otpCode,
    newPassword: 'RecoveredPass@2026'
  });
  assert.equal(resetRes.ok, true);

  // Now login with the newly set password must succeed and return cmp-test-artyssa
  const recoveredLogin = await makeReqRes('POST', '/api/auth/login', {
    body: { identifier: 'Artyssa_Recovery@Example.Test', password: 'RecoveredPass@2026' }
  });
  assert.equal(recoveredLogin.statusCode, 200);
  assert.equal(recoveredLogin.json?.ok, true);
  assert.equal(recoveredLogin.json?.user?.companyId, 'cmp-test-artyssa');
  assert.equal(recoveredLogin.json?.user?.companyName, 'Artyssa Test Cinema');

  // 8. Cross-tenant isolation: Alpha Cinema token cannot fetch Artyssa company portal or other tenant data
  const crossTenantRes = await makeReqRes('GET', '/api/client-portal/profile?companyId=cmp-test-artyssa', {
    headers: { Authorization: `Bearer ${loginOk.json.token}` }
  });
  if (crossTenantRes.statusCode === 200) {
    assert.notEqual(crossTenantRes.json?.client?.companyId, 'cmp-test-artyssa');
  } else {
    assert.ok([401, 403, 404].includes(crossTenantRes.statusCode));
  }
});
