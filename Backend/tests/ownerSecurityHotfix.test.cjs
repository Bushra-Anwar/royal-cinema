'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { Readable } = require('node:stream');

const db = require('../backend/database/db');
const mongoStore = require('../backend/database/mongoStore');
const passwordService = require('../backend/services/passwordService');

let handleApiRequest;

function makeReqRes(method, urlPath, { body = null, headers = {}, ip = '127.0.0.1' } = {}) {
  return new Promise((resolve) => {
    const payload = body ? JSON.stringify(body) : null;
    const req = Readable.from(payload ? [Buffer.from(payload)] : []);
    req.method = method;
    req.url = urlPath;
    req.headers = { host: '127.0.0.1:3000', ...headers };
    req.socket = { remoteAddress: ip };

    const chunks = [];
    let statusCode = 200;
    const resHeaders = {};
    const res = {
      writeHead(code, hdrs = {}) {
        statusCode = code;
        Object.assign(resHeaders, hdrs);
      },
      setHeader(k, v) { resHeaders[k] = v; },
      end(chunk) {
        if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
        const raw = Buffer.concat(chunks).toString('utf8');
        let json = null;
        try { json = JSON.parse(raw); } catch {}
        resolve({ statusCode, headers: resHeaders, raw, json });
      }
    };

    handleApiRequest(req, res).catch((err) => resolve({ statusCode: 500, error: err.message }));
  });
}

test('P0 security hotfix: 401 on bad password, atomic 429 rate limit, owner RBAC & secret rotation', async () => {
  const memCols = new Map();
  const origMongo = {
    isMongoActive: mongoStore.isMongoActive,
    getCollection: mongoStore.getCollection,
    saveCollection: mongoStore.saveCollection,
    saveCollectionAsync: mongoStore.saveCollectionAsync
  };
  mongoStore.isMongoActive = () => true;
  mongoStore.getCollection = (fp) => memCols.get(fp) ?? null;
  mongoStore.saveCollection = (fp, data) => { memCols.set(fp, data); return true; };
  mongoStore.saveCollectionAsync = async (fp, data) => { memCols.set(fp, data); return true; };

  const origDb = { ensureReady: db.ensureReady, initStorage: db.initStorage };
  db.ensureReady = async () => true;
  db.initStorage = async () => true;

  ({ handleApiRequest } = require('../backend/routes/apiRouter'));
  const envCfg = require('../backend/config/env');
  const origSaEmail = envCfg.SUPER_ADMIN_EMAIL;
  const origSaHash = envCfg.SUPER_ADMIN_PASSWORD_HASH;
  const origSaSalt = envCfg.SUPER_ADMIN_PASSWORD_SALT;

  try {
    const passMgr = await passwordService.hashPassword('MgrPass!2026');
    const passStaff = await passwordService.hashPassword('StaffPass!2026');

    db.saveCompanies([
      {
        id: 'cmp-sec-test',
        name: 'Sec Test Cinema',
        status: 'active',
        adminUsername: 'sec_mgr',
        adminEmail: 'mgr@sectest.local',
        adminSalt: passMgr.salt,
        adminHash: passMgr.hash,
        subscription: { status: 'Active', planName: 'Pro', validTill: '2029-12-31' },
        branches: [{ id: 'br-sec-1', name: 'Main', status: 'active' }]
      }
    ]);
    db.saveUsers([
      {
        id: 'usr-cashier',
        name: 'Cashier',
        username: 'sec_cashier',
        email: 'cashier@sectest.local',
        role: 'CASHIER',
        station: 'ticket',
        companyId: 'cmp-sec-test',
        branchId: 'br-sec-1',
        status: 'active',
        salt: passStaff.salt,
        hash: passStaff.hash
      },
      {
        id: 'usr-food',
        name: 'Food',
        username: 'sec_food',
        email: 'food@sectest.local',
        role: 'FOOD_PROVIDER',
        station: 'food',
        companyId: 'cmp-sec-test',
        branchId: 'br-sec-1',
        status: 'active',
        salt: passStaff.salt,
        hash: passStaff.hash
      }
    ]);

    // 1. Anonymous access blocked
    assert.equal((await makeReqRes('GET', '/api/demo-accounts')).statusCode, 401);
    assert.equal((await makeReqRes('GET', '/api/owner/analytics')).statusCode, 401);

    // 2. Valid subscribed account with wrong password returns HTTP 401 (not 200 or 403)
    const badPw = await makeReqRes('POST', '/api/auth/login', {
      body: { identifier: 'mgr@sectest.local', password: 'WrongPassword!' }
    });
    assert.equal(badPw.statusCode, 401);
    assert.equal(badPw.json.ok, false);

    // 3. Legitimate logins work for Manager, Cashier, Food Staff, and SaaS Owner
    const okMgr = await makeReqRes('POST', '/api/auth/login', {
      body: { identifier: 'mgr@sectest.local', password: 'MgrPass!2026' }
    });
    assert.equal(okMgr.statusCode, 200);
    assert.equal(okMgr.json.ok, true);
    const mgrTok = okMgr.json.token;

    const okCashier = await makeReqRes('POST', '/api/auth/login', {
      body: { identifier: 'sec_cashier', password: 'StaffPass!2026' }
    });
    assert.equal(okCashier.statusCode, 200);

    const okFood = await makeReqRes('POST', '/api/auth/login', {
      body: { identifier: 'sec_food', password: 'StaffPass!2026' }
    });
    assert.equal(okFood.statusCode, 200);

    const testOwnerPass = 'TestOwnerPass!2026';
    const testOwnerCred = await passwordService.hashPassword(testOwnerPass);
    envCfg.SUPER_ADMIN_EMAIL = 'owner@sectest.local';
    envCfg.SUPER_ADMIN_PASSWORD_HASH = testOwnerCred.hash;
    envCfg.SUPER_ADMIN_PASSWORD_SALT = testOwnerCred.salt;

    await mongoStore.clearLoginRateLimit('127.0.0.1|owner@sectest.local');
    const okOwner = await makeReqRes('POST', '/api/auth/login', {
      body: { identifier: envCfg.SUPER_ADMIN_EMAIL, password: testOwnerPass }
    });
    assert.equal(okOwner.statusCode, 200);
    assert.equal(okOwner.json.isServiceProvider, true);

    // 3b. Previously exposed hardcoded passwords must be rejected (401)
    assert.equal((await makeReqRes('POST', '/api/auth/login', {
      body: { identifier: envCfg.SUPER_ADMIN_EMAIL, password: 'Royal@Super2026' }
    })).statusCode, 401);
    assert.equal((await makeReqRes('POST', '/api/auth/login', {
      body: { identifier: 'mgr@sectest.local', password: 'Manager@12345' }
    })).statusCode, 401);

    // 4. Non-owner Manager blocked from SaaS Owner API (403)
    const nonOwnerRes = await makeReqRes('GET', '/api/saas/clients', {
      headers: { authorization: `Bearer ${mgrTok}` }
    });
    assert.equal(nonOwnerRes.statusCode, 403);

    const ownerSaasRes = await makeReqRes('GET', '/api/saas/clients', {
      headers: { authorization: `Bearer ${okOwner.json.token}` }
    });
    assert.equal(ownerSaasRes.statusCode, 200);

    // 5. Parallel brute-force attack (12 concurrent wrong-password attempts on valid account)
    await mongoStore.clearLoginRateLimit('127.0.0.1|mgr@sectest.local');
    const parallelAttempts = Array.from({ length: 12 }, () =>
      makeReqRes('POST', '/api/auth/login', {
        body: { identifier: 'mgr@sectest.local', password: 'BruteForceAttempt!' }
      })
    );
    const results = await Promise.all(parallelAttempts);
    const codes = results.map(r => r.statusCode);
    const count401 = codes.filter(c => c === 401).length;
    const count429 = codes.filter(c => c === 429).length;
    assert.equal(count401, 8, `Expected exactly 8 x 401 before lockout, got ${JSON.stringify(codes)}`);
    assert.equal(count429, 4, `Expected exactly 4 x 429 rate-limited, got ${JSON.stringify(codes)}`);
  } finally {
    envCfg.SUPER_ADMIN_EMAIL = origSaEmail;
    envCfg.SUPER_ADMIN_PASSWORD_HASH = origSaHash;
    envCfg.SUPER_ADMIN_PASSWORD_SALT = origSaSalt;
    Object.assign(mongoStore, origMongo);
    Object.assign(db, origDb);
  }
});

test('Shared MongoDB rate limiting across separate backend instances', async () => {
  await mongoStore.initMongoStore();
  const key = `127.0.0.1|cross_inst_${Date.now()}`;
  try {
    // Simulate 5 failed attempts on Instance A
    for (let i = 0; i < 5; i++) {
      const r = await mongoStore.consumeLoginRateLimitSlot(key, 60000, 8);
      assert.equal(r.blocked, false);
    }
    // Simulate fresh Instance B (re-require mongoStore cleanly, zero shared memory)
    delete require.cache[require.resolve('../backend/database/mongoStore')];
    const storeB = require('../backend/database/mongoStore');
    await storeB.initMongoStore();
    for (let i = 0; i < 3; i++) {
      const r = await storeB.consumeLoginRateLimitSlot(key, 60000, 8);
      assert.equal(r.blocked, false);
    }
    // 9th & 10th attempts on Instance B must be blocked by shared MongoDB counter
    const r9 = await storeB.consumeLoginRateLimitSlot(key, 60000, 8);
    const r10 = await storeB.consumeLoginRateLimitSlot(key, 60000, 8);
    assert.equal(r9.blocked, true);
    assert.equal(r10.blocked, true);

    // Verify TTL index exists on login_rate_limits
    const mongoClient = require('../backend/database/mongoClient');
    const database = await mongoClient.getDatabase();
    const indexes = await database.collection('login_rate_limits').indexes();
    const ttlIdx = indexes.find((ix) => ix.key && ix.key.expiresAtDate === 1 && ix.expireAfterSeconds === 0);
    assert.ok(ttlIdx, 'Expected login_rate_limits to have TTL index on expiresAtDate with expireAfterSeconds=0');
  } finally {
    await mongoStore.clearLoginRateLimit(key);
  }
});

test('Production startup guard enforces independent APP_SECRET_KEY, QR_PICKUP_SECRET, and SUPER_ADMIN hash', () => {
  const { spawnSync } = require('node:child_process');
  const path = require('node:path');
  const envPath = path.resolve(__dirname, '../backend/config/env.js');

  const runGuard = (extraEnv) => spawnSync(
    process.execPath,
    ['-e', `require(${JSON.stringify(envPath)})`],
    {
      env: {
        PATH: process.env.PATH,
        NODE_ENV: 'production',
        RC_IGNORE_DOTENV: '1',
        ...extraEnv
      },
      encoding: 'utf8'
    }
  );

  // Missing APP_SECRET_KEY
  const r1 = runGuard({
    QR_PICKUP_SECRET: 'qr-secret-independent-32-chars-minimum',
    SUPER_ADMIN_PASSWORD_HASH: 'a'.repeat(128),
    SUPER_ADMIN_PASSWORD_SALT: 'b'.repeat(32)
  });
  assert.notEqual(r1.status, 0);

  // Missing QR_PICKUP_SECRET
  const r2 = runGuard({
    APP_SECRET_KEY: 'app-secret-independent-32-chars-minimum',
    SUPER_ADMIN_PASSWORD_HASH: 'a'.repeat(128),
    SUPER_ADMIN_PASSWORD_SALT: 'b'.repeat(32)
  });
  assert.notEqual(r2.status, 0);

  // Identical APP_SECRET_KEY and QR_PICKUP_SECRET
  const r3 = runGuard({
    APP_SECRET_KEY: 'same-secret-value-must-be-rejected-1234',
    QR_PICKUP_SECRET: 'same-secret-value-must-be-rejected-1234',
    SUPER_ADMIN_PASSWORD_HASH: 'a'.repeat(128),
    SUPER_ADMIN_PASSWORD_SALT: 'b'.repeat(32)
  });
  assert.notEqual(r3.status, 0);

  // Missing SUPER_ADMIN_PASSWORD_HASH
  const r4 = runGuard({
    APP_SECRET_KEY: 'app-secret-independent-32-chars-minimum',
    QR_PICKUP_SECRET: 'qr-secret-independent-32-chars-minimum'
  });
  assert.notEqual(r4.status, 0);

  // All valid & independent
  const r5 = runGuard({
    APP_SECRET_KEY: 'app-secret-independent-32-chars-minimum',
    QR_PICKUP_SECRET: 'qr-secret-independent-32-chars-minimum',
    SUPER_ADMIN_PASSWORD_HASH: 'a'.repeat(128),
    SUPER_ADMIN_PASSWORD_SALT: 'b'.repeat(32)
  });
  assert.equal(r5.status, 0, `Expected valid prod env to start cleanly, stderr: ${r5.stderr}`);
});

test('Secret isolation & rotation invalidates old JWTs, cookies, owner sessions, and download tokens', async () => {
  const crypto = require('node:crypto');
  const envCfg = require('../backend/config/env');
  const tokenService = require('../backend/services/tokenService');
  const qrFoodOrderService = require('../backend/services/qrFoodOrderService');

  const origAppSecret = envCfg.APP_SECRET_KEY;
  const origEnvAppSecret = process.env.APP_SECRET_KEY;
  const origQrSecret = envCfg.QR_PICKUP_SECRET;
  const origEnvQrSecret = process.env.QR_PICKUP_SECRET;
  const origSaEmail = envCfg.SUPER_ADMIN_EMAIL;
  const origSaHash = envCfg.SUPER_ADMIN_PASSWORD_HASH;
  const origSaSalt = envCfg.SUPER_ADMIN_PASSWORD_SALT;

  const oldAppSecret = crypto.randomBytes(32).toString('hex');
  const newAppSecret = crypto.randomBytes(32).toString('hex');
  const qrSecret = crypto.randomBytes(32).toString('hex');

  const memCols = new Map();
  const origMongo = {
    isMongoActive: mongoStore.isMongoActive,
    getCollection: mongoStore.getCollection,
    saveCollection: mongoStore.saveCollection,
    saveCollectionAsync: mongoStore.saveCollectionAsync
  };
  mongoStore.isMongoActive = () => true;
  mongoStore.getCollection = (fp) => memCols.get(fp) ?? null;
  mongoStore.saveCollection = (fp, data) => { memCols.set(fp, data); return true; };
  mongoStore.saveCollectionAsync = async (fp, data) => { memCols.set(fp, data); return true; };
  const origDb = { ensureReady: db.ensureReady, initStorage: db.initStorage };
  db.ensureReady = async () => true;
  db.initStorage = async () => true;

  try {
    envCfg.APP_SECRET_KEY = oldAppSecret;
    process.env.APP_SECRET_KEY = oldAppSecret;
    envCfg.QR_PICKUP_SECRET = qrSecret;
    process.env.QR_PICKUP_SECRET = qrSecret;
    ({ handleApiRequest } = require('../backend/routes/apiRouter'));

    const passMgr = await passwordService.hashPassword('MgrRotate!2026');
    db.saveCompanies([{
      id: 'cmp-rot',
      name: 'Rotate Cinema',
      status: 'active',
      adminUsername: 'rot_mgr',
      adminEmail: 'rot@sectest.local',
      adminSalt: passMgr.salt,
      adminHash: passMgr.hash,
      subscription: { status: 'Active', planName: 'Pro', validTill: '2029-12-31' },
      branches: [{ id: 'br-rot-1', name: 'Main', status: 'active' }]
    }]);

    const testIp = '10.0.0.99';
    await mongoStore.clearLoginRateLimit(`${testIp}|rot@sectest.local`);
    await mongoStore.clearLoginRateLimit(`${testIp}|owner-rot@sectest.local`);

    // Authenticate under OLD APP_SECRET_KEY (Manager + Owner)
    const mgrLogin = await makeReqRes('POST', '/api/auth/login', {
      ip: testIp,
      body: { identifier: 'rot@sectest.local', password: 'MgrRotate!2026' }
    });
    assert.equal(mgrLogin.statusCode, 200);
    const oldMgrToken = mgrLogin.json.token;

    const testOwnerPass = 'OwnerRotatePass!2026';
    const testOwnerCred = await passwordService.hashPassword(testOwnerPass);
    envCfg.SUPER_ADMIN_EMAIL = 'owner-rot@sectest.local';
    envCfg.SUPER_ADMIN_PASSWORD_HASH = testOwnerCred.hash;
    envCfg.SUPER_ADMIN_PASSWORD_SALT = testOwnerCred.salt;

    const ownerLogin = await makeReqRes('POST', '/api/auth/login', {
      ip: testIp,
      body: { identifier: envCfg.SUPER_ADMIN_EMAIL, password: testOwnerPass }
    });
    assert.equal(ownerLogin.statusCode, 200);
    const oldOwnerToken = ownerLogin.json.token;

    // Issue desktop download token under OLD APP_SECRET_KEY (requires SERVICE_PROVIDER + active release)
    db.saveReleases([{ id: 'rel-rot-1', version: 'v0.3.2', status: 'Active' }]);
    const dlTokRes = await makeReqRes('POST', '/api/saas/releases/download-token', {
      ip: testIp,
      headers: { authorization: `Bearer ${oldOwnerToken}` },
      body: { version: 'v0.3.2' }
    });
    assert.equal(dlTokRes.statusCode, 200);
    const oldDownloadToken = dlTokRes.json.downloadToken;
    assert.ok(oldDownloadToken);

    // QR_PICKUP_SECRET must NOT validate auth JWTs
    const fakeHeader = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'JWT' })).toString('base64url');
    const fakeBody = Buffer.from(JSON.stringify({ username: 'rot_mgr', role: 'ADMIN', exp: Date.now() + 60000 })).toString('base64url');
    const qrSignedSig = crypto.createHmac('sha256', qrSecret).update(`${fakeHeader}.${fakeBody}`).digest('base64url');
    assert.equal(tokenService.verifySessionToken(`${fakeHeader}.${fakeBody}.${qrSignedSig}`), null);

    // Rotate APP_SECRET_KEY (without touching QR_PICKUP_SECRET)
    envCfg.APP_SECRET_KEY = newAppSecret;
    process.env.APP_SECRET_KEY = newAppSecret;

    // All old JWTs, cookies, owner sessions, and download tokens must be rejected
    assert.equal(tokenService.verifySessionToken(oldMgrToken), null);
    assert.equal(tokenService.verifySessionToken(oldOwnerToken), null);
    assert.equal((await makeReqRes('GET', '/api/auth/session', {
      ip: testIp,
      headers: { authorization: `Bearer ${oldMgrToken}` }
    })).statusCode, 401);
    assert.equal((await makeReqRes('GET', '/api/auth/session', {
      ip: testIp,
      headers: { cookie: `rc_session=${oldMgrToken}` }
    })).statusCode, 401);
    assert.equal((await makeReqRes('GET', '/api/saas/clients', {
      ip: testIp,
      headers: { authorization: `Bearer ${oldOwnerToken}` }
    })).statusCode, 401);
    assert.equal((await makeReqRes('GET', `/api/saas/releases/download?token=${encodeURIComponent(oldDownloadToken)}`, { ip: testIp })).statusCode, 401);

    // QR pickup/order access uses ONLY QR_PICKUP_SECRET and remains unaffected by APP_SECRET_KEY rotation
    const qrOrderTok = 'qr-access-rot-1';
    const qrOrderHash = crypto.createHmac('sha256', qrSecret).update(qrOrderTok).digest('hex');
    db.saveFoodOrders([{ id: 'ORD-ROT-1', companyId: 'cmp-rot', status: 'Pending', customerAccessTokenHash: qrOrderHash, items: [] }]);
    const qrStatusRes = qrFoodOrderService.getCustomerOrderStatus({ orderId: 'ORD-ROT-1', accessToken: qrOrderTok });
    assert.equal(qrStatusRes.ok, true);
    assert.equal(qrStatusRes.order.id, 'ORD-ROT-1');

    // Newly authenticated session under NEW APP_SECRET_KEY works
    const newMgrLogin = await makeReqRes('POST', '/api/auth/login', {
      ip: testIp,
      body: { identifier: 'rot@sectest.local', password: 'MgrRotate!2026' }
    });
    assert.equal(newMgrLogin.statusCode, 200);
    assert.equal((await makeReqRes('GET', '/api/auth/session', {
      ip: testIp,
      headers: { authorization: `Bearer ${newMgrLogin.json.token}` }
    })).statusCode, 200);
  } finally {
    envCfg.APP_SECRET_KEY = origAppSecret;
    if (origEnvAppSecret === undefined) delete process.env.APP_SECRET_KEY;
    else process.env.APP_SECRET_KEY = origEnvAppSecret;
    envCfg.QR_PICKUP_SECRET = origQrSecret;
    if (origEnvQrSecret === undefined) delete process.env.QR_PICKUP_SECRET;
    else process.env.QR_PICKUP_SECRET = origEnvQrSecret;
    envCfg.SUPER_ADMIN_EMAIL = origSaEmail;
    envCfg.SUPER_ADMIN_PASSWORD_HASH = origSaHash;
    envCfg.SUPER_ADMIN_PASSWORD_SALT = origSaSalt;
    Object.assign(mongoStore, origMongo);
    Object.assign(db, origDb);
  }
});

test('forcePasswordReset enforcement & OTP recovery for company admin, manager, cashier, and food staff', async () => {
  const emailService = require('../backend/services/emailService');
  const origSendOtpEmail = emailService.sendOtpEmail;
  const capturedOtps = new Map();
  emailService.sendOtpEmail = async ({ to, email, otp }) => {
    capturedOtps.set(String(to || email).toLowerCase(), otp);
    return { ok: true };
  };

  const memCols = new Map();
  const origMongo = {
    isMongoActive: mongoStore.isMongoActive,
    getCollection: mongoStore.getCollection,
    saveCollection: mongoStore.saveCollection,
    saveCollectionAsync: mongoStore.saveCollectionAsync
  };
  mongoStore.isMongoActive = () => true;
  mongoStore.getCollection = (fp) => memCols.get(fp) ?? null;
  mongoStore.saveCollection = (fp, data) => { memCols.set(fp, data); return true; };
  mongoStore.saveCollectionAsync = async (fp, data) => { memCols.set(fp, data); return true; };
  const origDb = { ensureReady: db.ensureReady, initStorage: db.initStorage };
  db.ensureReady = async () => true;
  db.initStorage = async () => true;

  try {
    ({ handleApiRequest } = require('../backend/routes/apiRouter'));
    const rotatedCred = await passwordService.hashPassword('RotatedSecret!2026');
    const legitCred = await passwordService.hashPassword('LegitClient!2026');

    db.saveCompanies([
      {
        id: 'cmp-rec-1',
        name: 'Rotated Cinema',
        status: 'active',
        adminUsername: 'rec_admin',
        adminEmail: 'admin.rec@sectest.local',
        adminSalt: rotatedCred.salt,
        adminHash: rotatedCred.hash,
        forcePasswordReset: true,
        subscription: { status: 'Active', planName: 'Pro', validTill: '2029-12-31' },
        branches: [{ id: 'br-rec-1', name: 'Main', status: 'active' }]
      },
      {
        id: 'cmp-legit-1',
        name: 'Legit Cinema',
        status: 'active',
        adminUsername: 'legit_admin',
        adminEmail: 'legit@sectest.local',
        adminSalt: legitCred.salt,
        adminHash: legitCred.hash,
        subscription: { status: 'Active', planName: 'Pro', validTill: '2029-12-31' },
        branches: [{ id: 'br-legit-1', name: 'Main', status: 'active' }]
      }
    ]);

    db.saveUsers([
      {
        id: 'usr-rec-mgr',
        name: 'Rec Manager',
        username: 'rec_mgr',
        email: 'mgr.rec@sectest.local',
        role: 'MANAGER',
        station: 'manager',
        companyId: 'cmp-rec-1',
        branchId: 'br-rec-1',
        status: 'active',
        salt: rotatedCred.salt,
        hash: rotatedCred.hash,
        forcePasswordReset: true
      },
      {
        id: 'usr-rec-cashier',
        name: 'Rec Cashier',
        username: 'rec_cashier',
        email: 'cashier.rec@sectest.local',
        role: 'CASHIER',
        station: 'ticket',
        companyId: 'cmp-rec-1',
        branchId: 'br-rec-1',
        status: 'active',
        salt: rotatedCred.salt,
        hash: rotatedCred.hash,
        forcePasswordReset: true
      },
      {
        id: 'usr-rec-food',
        name: 'Rec Food',
        username: 'rec_food',
        email: 'food.rec@sectest.local',
        role: 'FOOD_PROVIDER',
        station: 'food',
        companyId: 'cmp-rec-1',
        branchId: 'br-rec-1',
        status: 'active',
        salt: rotatedCred.salt,
        hash: rotatedCred.hash,
        forcePasswordReset: true
      }
    ]);

    const testIp = '10.0.0.77';
    const accounts = [
      { id: 'admin.rec@sectest.local', newPw: 'NewAdminPass!2026' },
      { id: 'mgr.rec@sectest.local', newPw: 'NewMgrPass!2026' },
      { id: 'cashier.rec@sectest.local', newPw: 'NewCashierPass!2026' },
      { id: 'food.rec@sectest.local', newPw: 'NewFoodPass!2026' }
    ];

    // 1. Legitimate non-rotated client account is NOT locked out
    const legitLogin = await makeReqRes('POST', '/api/auth/login', {
      ip: testIp,
      body: { identifier: 'legit@sectest.local', password: 'LegitClient!2026' }
    });
    assert.equal(legitLogin.statusCode, 200);

    for (let idx = 0; idx < accounts.length; idx++) {
      const acc = accounts[idx];
      const accIp = `10.0.1.${10 + idx}`;
      await mongoStore.clearLoginRateLimit(`${accIp}|${acc.id}`);
      // 2. Old compromised password fails (401)
      const oldRes = await makeReqRes('POST', '/api/auth/login', {
        ip: accIp,
        body: { identifier: acc.id, password: 'Manager@12345' }
      });
      assert.equal(oldRes.statusCode, 401);

      // 3. Even with the rotated secret, forcePasswordReset blocks login (403) until user resets via OTP
      const forcedRes = await makeReqRes('POST', '/api/auth/login', {
        ip: accIp,
        body: { identifier: acc.id, password: 'RotatedSecret!2026' }
      });
      assert.equal(forcedRes.statusCode, 403);
      assert.equal(forcedRes.json.forcePasswordReset, true);

      // 4. Send OTP & reset password
      const sendRes = await makeReqRes('POST', '/api/auth/forgot-password/send', {
        ip: accIp,
        body: { email: acc.id }
      });
      assert.equal(sendRes.statusCode, 200);
      const otp = capturedOtps.get(acc.id);
      assert.ok(otp && otp.length === 6);

      const resetRes = await makeReqRes('POST', '/api/auth/forgot-password/reset', {
        ip: accIp,
        body: { email: acc.id, otp, newPassword: acc.newPw }
      });
      assert.equal(resetRes.statusCode, 200);

      // 5. Old password still fails (401), new password succeeds (200) and forcePasswordReset is cleared
      const postOld = await makeReqRes('POST', '/api/auth/login', {
        ip: accIp,
        body: { identifier: acc.id, password: 'RotatedSecret!2026' }
      });
      assert.equal(postOld.statusCode, 401);

      const postNew = await makeReqRes('POST', '/api/auth/login', {
        ip: accIp,
        body: { identifier: acc.id, password: acc.newPw }
      });
      assert.equal(postNew.statusCode, 200);
      assert.equal(postNew.json.ok, true);
    }
  } finally {
    emailService.sendOtpEmail = origSendOtpEmail;
    Object.assign(mongoStore, origMongo);
    Object.assign(db, origDb);
  }
});

test('Admin/Owner recovery without registered email: Company Admin, Manager, Cashier, Food Staff, RBAC & audit log', async () => {
  const memCols = new Map();
  const origMongo = {
    isMongoActive: mongoStore.isMongoActive,
    getCollection: mongoStore.getCollection,
    saveCollection: mongoStore.saveCollection,
    saveCollectionAsync: mongoStore.saveCollectionAsync
  };
  mongoStore.isMongoActive = () => true;
  mongoStore.getCollection = (fp) => memCols.get(fp) ?? null;
  mongoStore.saveCollection = (fp, data) => { memCols.set(fp, data); return true; };
  mongoStore.saveCollectionAsync = async (fp, data) => { memCols.set(fp, data); return true; };
  const origDb = { ensureReady: db.ensureReady, initStorage: db.initStorage };
  db.ensureReady = async () => true;
  db.initStorage = async () => true;

  ({ handleApiRequest } = require('../backend/routes/apiRouter'));
  const envCfg = require('../backend/config/env');
  const origSaEmail = envCfg.SUPER_ADMIN_EMAIL;
  const origSaHash = envCfg.SUPER_ADMIN_PASSWORD_HASH;
  const origSaSalt = envCfg.SUPER_ADMIN_PASSWORD_SALT;

  try {
    const ownerPass = 'OwnerRecover!2026';
    const ownerCred = await passwordService.hashPassword(ownerPass);
    envCfg.SUPER_ADMIN_EMAIL = 'owner-noemail@sectest.local';
    envCfg.SUPER_ADMIN_PASSWORD_HASH = ownerCred.hash;
    envCfg.SUPER_ADMIN_PASSWORD_SALT = ownerCred.salt;

    const oldCred = await passwordService.hashPassword('OldExposed!2026');
    const mgrACred = await passwordService.hashPassword('MgrAPass!2026');

    db.saveCompanies([
      {
        id: 'cmp-noemail-a',
        name: 'Cinema A',
        status: 'active',
        adminUsername: 'cmp_a_admin',
        adminEmail: '',
        adminSalt: oldCred.salt,
        adminHash: oldCred.hash,
        forcePasswordReset: true,
        subscription: { status: 'Active', planName: 'Pro', validTill: '2029-12-31' },
        branches: [{ id: 'br-a-1', name: 'Main', status: 'active' }]
      },
      {
        id: 'cmp-noemail-b',
        name: 'Cinema B',
        status: 'active',
        adminUsername: 'cmp_b_admin',
        adminEmail: '',
        adminSalt: oldCred.salt,
        adminHash: oldCred.hash,
        subscription: { status: 'Active', planName: 'Pro', validTill: '2029-12-31' },
        branches: [{ id: 'br-b-1', name: 'Main', status: 'active' }]
      }
    ]);

    db.saveUsers([
      {
        id: 'usr-a-mgr-active',
        name: 'Active Manager A',
        username: 'mgr_a_active',
        email: '',
        role: 'MANAGER',
        station: 'manager',
        companyId: 'cmp-noemail-a',
        branchId: 'br-a-1',
        status: 'active',
        salt: mgrACred.salt,
        hash: mgrACred.hash
      },
      {
        id: 'usr-a-mgr-locked',
        name: 'Locked Manager A',
        username: 'mgr_a_locked',
        email: '',
        role: 'MANAGER',
        station: 'manager',
        companyId: 'cmp-noemail-a',
        branchId: 'br-a-1',
        status: 'active',
        salt: oldCred.salt,
        hash: oldCred.hash,
        forcePasswordReset: true
      },
      {
        id: 'usr-a-cashier',
        name: 'Cashier A',
        username: 'cashier_a_noemail',
        email: '',
        role: 'CASHIER',
        station: 'ticket',
        companyId: 'cmp-noemail-a',
        branchId: 'br-a-1',
        status: 'active',
        salt: oldCred.salt,
        hash: oldCred.hash,
        forcePasswordReset: true
      },
      {
        id: 'usr-a-food',
        name: 'Food A',
        username: 'food_a_noemail',
        email: '',
        role: 'FOOD_PROVIDER',
        station: 'food',
        companyId: 'cmp-noemail-a',
        branchId: 'br-a-1',
        status: 'active',
        salt: oldCred.salt,
        hash: oldCred.hash,
        forcePasswordReset: true
      },
      {
        id: 'usr-b-cashier',
        name: 'Cashier B',
        username: 'cashier_b_noemail',
        email: '',
        role: 'CASHIER',
        station: 'ticket',
        companyId: 'cmp-noemail-b',
        branchId: 'br-b-1',
        status: 'active',
        salt: oldCred.salt,
        hash: oldCred.hash
      }
    ]);
    const supportRbacService = require('../backend/services/supportRbacService');
    const initialAuditCount = (supportRbacService.getAuditLogs ? supportRbacService.getAuditLogs().length : 0);

    const ipOwner = '10.0.2.10';
    const ipMgr = '10.0.2.11';
    const ipStaff = '10.0.2.12';
    await mongoStore.clearLoginRateLimit(`${ipOwner}|owner-noemail@sectest.local`);
    await mongoStore.clearLoginRateLimit(`${ipMgr}|mgr_a_active`);

    const ownerLogin = await makeReqRes('POST', '/api/auth/login', {
      ip: ipOwner,
      body: { identifier: envCfg.SUPER_ADMIN_EMAIL, password: ownerPass }
    });
    assert.equal(ownerLogin.statusCode, 200);
    const ownerTok = ownerLogin.json.token;

    const mgrLogin = await makeReqRes('POST', '/api/auth/login', {
      ip: ipMgr,
      body: { identifier: 'mgr_a_active', password: 'MgrAPass!2026' }
    });
    assert.equal(mgrLogin.statusCode, 200);
    const mgrATok = mgrLogin.json.token;

    // 1. Anonymous blocked (401)
    assert.equal((await makeReqRes('POST', '/api/admin/accounts/recover-password', {
      ip: ipOwner,
      body: { identifier: 'cashier_a_noemail' }
    })).statusCode, 401);

    // 2. Cross-tenant & privilege escalation blocked (403)
    assert.equal((await makeReqRes('POST', '/api/admin/accounts/recover-password', {
      ip: ipMgr,
      headers: { authorization: `Bearer ${mgrATok}` },
      body: { identifier: 'cashier_b_noemail' }
    })).statusCode, 403);
    assert.equal((await makeReqRes('POST', '/api/admin/accounts/recover-password', {
      ip: ipMgr,
      headers: { authorization: `Bearer ${mgrATok}` },
      body: { companyId: 'cmp-noemail-b' }
    })).statusCode, 403);

    // 3. SaaS Owner recovers Company Admin (no email) + locked-out Manager (no email)
    const recCmpA = await makeReqRes('POST', '/api/admin/accounts/recover-password', {
      ip: ipOwner,
      headers: { authorization: `Bearer ${ownerTok}` },
      body: { companyId: 'cmp-noemail-a' }
    });
    assert.equal(recCmpA.statusCode, 200);
    assert.equal(recCmpA.json.deliveryMethod, 'DIRECT_ADMIN_HANDOFF');
    assert.equal(recCmpA.json.expiresInMinutes, 20);
    assert.ok(recCmpA.json.temporaryCredential && recCmpA.json.temporaryCredential.length >= 12);
    assert.equal(recCmpA.json.adminHash, undefined);
    assert.equal(recCmpA.json.adminSalt, undefined);

    const recLockedMgr = await makeReqRes('POST', '/api/admin/accounts/recover-password', {
      ip: ipOwner,
      headers: { authorization: `Bearer ${ownerTok}` },
      body: { identifier: 'mgr_a_locked' }
    });
    assert.equal(recLockedMgr.statusCode, 200);

    // 4. Company A Manager recovers Cashier A and Food A (no email)
    const recCashierA = await makeReqRes('POST', '/api/admin/accounts/recover-password', {
      ip: ipMgr,
      headers: { authorization: `Bearer ${mgrATok}` },
      body: { identifier: 'cashier_a_noemail' }
    });
    assert.equal(recCashierA.statusCode, 200);

    const recFoodA = await makeReqRes('POST', '/api/admin/accounts/recover-password', {
      ip: ipMgr,
      headers: { authorization: `Bearer ${mgrATok}` },
      body: { identifier: 'food_a_noemail' }
    });
    assert.equal(recFoodA.statusCode, 200);

    // 5. Verify old passwords fail, temporary credentials are single-use & block ERP APIs until changed
    const targets = [
      { id: 'cmp_a_admin', temp: recCmpA.json.temporaryCredential, finalPw: 'FinalCmpA!2026' },
      { id: 'mgr_a_locked', temp: recLockedMgr.json.temporaryCredential, finalPw: 'FinalMgrA!2026' },
      { id: 'cashier_a_noemail', temp: recCashierA.json.temporaryCredential, finalPw: 'FinalCashierA!2026' },
      { id: 'food_a_noemail', temp: recFoodA.json.temporaryCredential, finalPw: 'FinalFoodA!2026' }
    ];

    for (let i = 0; i < targets.length; i++) {
      const t = targets[i];
      const tIp = `10.0.3.${10 + i}`;
      await mongoStore.clearLoginRateLimit(`${tIp}|${t.id}`);

      assert.equal((await makeReqRes('POST', '/api/auth/login', {
        ip: tIp,
        body: { identifier: t.id, password: 'OldExposed!2026' }
      })).statusCode, 401);

      const tempLogin = await makeReqRes('POST', '/api/auth/login', {
        ip: tIp,
        body: { identifier: t.id, password: t.temp }
      });
      assert.equal(tempLogin.statusCode, 200);
      assert.equal(tempLogin.json.user.tempPasswordPendingChange, true);

      // Single-use: second login with same temporary credential must fail (401)
      const reuseLogin = await makeReqRes('POST', '/api/auth/login', {
        ip: tIp,
        body: { identifier: t.id, password: t.temp }
      });
      assert.equal(reuseLogin.statusCode, 401);

      // Blocked ERP API access before password change (403 PASSWORD_CHANGE_REQUIRED)
      const blockedErp = await makeReqRes('GET', '/api/company/settings', {
        ip: tIp,
        headers: { authorization: `Bearer ${tempLogin.json.token}` }
      });
      assert.equal(blockedErp.statusCode, 403);
      assert.equal(blockedErp.json.code, 'PASSWORD_CHANGE_REQUIRED');

      // Auth session check is allowed (200)
      assert.equal((await makeReqRes('GET', '/api/auth/session', {
        ip: tIp,
        headers: { authorization: `Bearer ${tempLogin.json.token}` }
      })).statusCode, 200);

      // Cashier/Food Staff cannot recover other accounts (403)
      if (t.id.startsWith('cashier') || t.id.startsWith('food')) {
        assert.equal((await makeReqRes('POST', '/api/admin/accounts/recover-password', {
          ip: tIp,
          headers: { authorization: `Bearer ${tempLogin.json.token}` },
          body: { identifier: 'mgr_a_locked' }
        })).statusCode, 403);
      }

      const chRes = await makeReqRes('POST', '/api/auth/change-password', {
        ip: tIp,
        headers: { authorization: `Bearer ${tempLogin.json.token}` },
        body: { currentPassword: t.temp, newPassword: t.finalPw }
      });
      assert.equal(chRes.statusCode, 200);
      assert.ok(chRes.json.token);

      // Fresh token after password change accesses ERP APIs normally (not 403 PASSWORD_CHANGE_REQUIRED)
      const unblockedErp = await makeReqRes('GET', '/api/company/settings', {
        ip: tIp,
        headers: { authorization: `Bearer ${chRes.json.token}` }
      });
      assert.notEqual(unblockedErp.statusCode, 403);

      const finalLogin = await makeReqRes('POST', '/api/auth/login', {
        ip: tIp,
        body: { identifier: t.id, password: t.finalPw }
      });
      assert.equal(finalLogin.statusCode, 200);
      assert.equal(finalLogin.json.user.tempPasswordPendingChange, false);
    }

    // 5b. Existing session invalidation & expired recovery credential rejection
    const ipCashB = '10.0.3.50';
    await mongoStore.clearLoginRateLimit(`${ipCashB}|cashier_b_noemail`);
    const cashBLogin = await makeReqRes('POST', '/api/auth/login', {
      ip: ipCashB,
      body: { identifier: 'cashier_b_noemail', password: 'OldExposed!2026' }
    });
    assert.equal(cashBLogin.statusCode, 200);
    const preRecoveryTok = cashBLogin.json.token;

    // Owner issues recovery for cashier_b_noemail -> preRecoveryTok must be immediately invalidated (401)
    const recCashB = await makeReqRes('POST', '/api/admin/accounts/recover-password', {
      ip: ipOwner,
      headers: { authorization: `Bearer ${ownerTok}` },
      body: { identifier: 'cashier_b_noemail' }
    });
    assert.equal(recCashB.statusCode, 200);
    const postRecSession = await makeReqRes('GET', '/api/company/settings', {
      ip: ipCashB,
      headers: { authorization: `Bearer ${preRecoveryTok}` }
    });
    assert.equal(postRecSession.statusCode, 401);
    assert.equal(postRecSession.json.code, 'SESSION_INVALIDATED');

    // Simulate 20-minute expiry -> expired credential must be rejected (401)
    const usersNow = db.getUsers();
    const cashBRec = usersNow.find((u) => u.username === 'cashier_b_noemail');
    cashBRec.recoveryCredential.expiresAt = Date.now() - 1000;
    db.saveUsers(usersNow);
    const expiredLogin = await makeReqRes('POST', '/api/auth/login', {
      ip: ipCashB,
      body: { identifier: 'cashier_b_noemail', password: recCashB.json.temporaryCredential }
    });
    assert.equal(expiredLogin.statusCode, 401);

    // 5c. Concurrent single-use recovery consumption (2 simultaneous logins -> exactly 1 x 200, 1 x 401)
    const recConc = await makeReqRes('POST', '/api/admin/accounts/recover-password', {
      ip: ipOwner,
      headers: { authorization: `Bearer ${ownerTok}` },
      body: { identifier: 'cashier_a_noemail' }
    });
    assert.equal(recConc.statusCode, 200);
    const ipConc = '10.0.3.60';
    await mongoStore.clearLoginRateLimit(`${ipConc}|cashier_a_noemail`);
    const [c1, c2] = await Promise.all([
      makeReqRes('POST', '/api/auth/login', {
        ip: ipConc,
        body: { identifier: 'cashier_a_noemail', password: recConc.json.temporaryCredential }
      }),
      makeReqRes('POST', '/api/auth/login', {
        ip: ipConc,
        body: { identifier: 'cashier_a_noemail', password: recConc.json.temporaryCredential }
      })
    ]);
    const concCodes = [c1.statusCode, c2.statusCode].sort();
    assert.deepEqual(concCodes, [200, 401], `Expected exactly one 200 and one 401 on concurrent recovery login, got ${JSON.stringify(concCodes)}`);

    // 5d. Manager cannot recover own Company Admin or higher-privileged accounts (403)
    assert.equal((await makeReqRes('POST', '/api/admin/accounts/recover-password', {
      ip: ipMgr,
      headers: { authorization: `Bearer ${mgrATok}` },
      body: { identifier: 'cmp_a_admin' }
    })).statusCode, 403);
    assert.equal((await makeReqRes('POST', '/api/admin/accounts/recover-password', {
      ip: ipMgr,
      headers: { authorization: `Bearer ${mgrATok}` },
      body: { identifier: envCfg.SUPER_ADMIN_EMAIL }
    })).statusCode, 403);

    // 6. Verify audit log recorded recoveries and never logged passwords/hashes
    const logs = supportRbacService.getAuditLogs ? supportRbacService.getAuditLogs() : [];
    const recLogs = logs.filter((l) => l.action === 'ADMIN_ACCOUNT_PASSWORD_RECOVERY');
    assert.ok(recLogs.length >= 6 && logs.length >= initialAuditCount + 6);
    const serialized = JSON.stringify(logs);
    assert.equal(serialized.includes(recCmpA.json.temporaryCredential), false);
    assert.equal(serialized.includes('FinalCmpA!2026'), false);
  } finally {
    envCfg.SUPER_ADMIN_EMAIL = origSaEmail;
    envCfg.SUPER_ADMIN_PASSWORD_HASH = origSaHash;
    envCfg.SUPER_ADMIN_PASSWORD_SALT = origSaSalt;
    Object.assign(mongoStore, origMongo);
    Object.assign(db, origDb);
  }
});

test('Account-specific rotation script ignores generic usernames/@royalcinema.in and enforces allowlist', async () => {
  const { auditCompromisedAccounts, applyApprovedRotation } = require('../scripts/rotateExposedStaffPasswords.cjs');
  const strongCred = await passwordService.hashPassword('UniqueClientStrong!987');
  const exposedCred = await passwordService.hashPassword('SyntheticExposed!2026');

  const users = [
    // Generic username + @royalcinema.in email BUT strong unique password -> MUST NOT be matched
    { id: 'usr-legit-generic', username: 'admin', email: 'owner@royalcinema.in', role: 'MANAGER', companyId: 'cmp-legit', salt: strongCred.salt, hash: strongCred.hash },
    { id: 'usr-legit-cashier', username: 'cashier', email: 'desk@royalcinema.in', role: 'CASHIER', companyId: 'cmp-legit', salt: strongCred.salt, hash: strongCred.hash },
    // Exact exposed credential match -> MUST be matched
    { id: 'usr-exposed-1', username: 'custom_user', email: '', role: 'CASHIER', companyId: 'cmp-a', salt: exposedCred.salt, hash: exposedCred.hash },
    // Known seeded ID -> MUST be matched
    { id: 'usr-demo-food', username: 'demo_food', email: '', role: 'FOOD_PROVIDER', companyId: 'cmp-demo', salt: strongCred.salt, hash: strongCred.hash }
  ];
  const companies = [
    { id: 'cmp-legit-royal', adminUsername: 'manager', adminEmail: 'cine@royalcinema.in', adminSalt: strongCred.salt, adminHash: strongCred.hash }
  ];

  const findings = await auditCompromisedAccounts({ users, companies, saasStaff: [], exposedCandidates: ['SyntheticExposed!2026'] });
  assert.equal(findings.length, 2);
  assert.deepEqual(findings.map((f) => f.accountId).sort(), ['usr-demo-food', 'usr-exposed-1']);

  // Empty allowlist must throw
  await assert.rejects(() => applyApprovedRotation({ db: { collection: () => ({}) }, findings, allowlistIds: new Set() }), /allowlist/i);

  // Only allowlisted ID is updated
  const updatedIds = [];
  const fakeDb = {
    collection: (name) => ({
      updateOne: async (filter) => {
        if (name === 'users') updatedIds.push(filter.$or[0].id);
        return { modifiedCount: 1 };
      },
      deleteMany: async () => ({ deletedCount: 0 })
    })
  };
  const res = await applyApprovedRotation({ db: fakeDb, findings, allowlistIds: new Set(['usr-exposed-1']) });
  assert.equal(res.rotatedCount, 1);
  assert.equal(res.skippedUnapproved, 1);
  assert.deepEqual(updatedIds, ['usr-exposed-1']);
});

test('Desktop session-restore returns tempPasswordPendingChange and blocks workspace until password change', async () => {
  const fs = require('node:fs');
  const path = require('node:path');
  const erpHtml = fs.readFileSync(path.resolve(__dirname, '../../Frontend/erp.html'), 'utf8');
  assert.match(erpHtml, /function openAppShell\(\)\s*\{\s*if \(currentUser\?\.tempPasswordPendingChange\)/);
  assert.match(erpHtml, /if \(currentUser\.tempPasswordPendingChange\)\s*\{\s*hideSessionBootLoader\(\);\s*await promptMandatoryPasswordChange\(''\);/);

  const memCols = new Map();
  const origMongo = {
    isMongoActive: mongoStore.isMongoActive,
    getCollection: mongoStore.getCollection,
    saveCollection: mongoStore.saveCollection,
    saveCollectionAsync: mongoStore.saveCollectionAsync
  };
  mongoStore.isMongoActive = () => true;
  mongoStore.getCollection = (fp) => memCols.get(fp) ?? null;
  mongoStore.saveCollection = (fp, data) => { memCols.set(fp, data); return true; };
  mongoStore.saveCollectionAsync = async (fp, data) => { memCols.set(fp, data); return true; };
  const origDb = { ensureReady: db.ensureReady, initStorage: db.initStorage };
  db.ensureReady = async () => true;
  db.initStorage = async () => true;

  try {
    ({ handleApiRequest } = require('../backend/routes/apiRouter'));
    const envCfg = require('../backend/config/env');
    const origSaEmail = envCfg.SUPER_ADMIN_EMAIL;
    const origSaHash = envCfg.SUPER_ADMIN_PASSWORD_HASH;
    const origSaSalt = envCfg.SUPER_ADMIN_PASSWORD_SALT;

    const ownerPass = 'DesktopRecOwner!2026';
    const ownerCred = await passwordService.hashPassword(ownerPass);
    envCfg.SUPER_ADMIN_EMAIL = 'owner-deskrec@sectest.local';
    envCfg.SUPER_ADMIN_PASSWORD_HASH = ownerCred.hash;
    envCfg.SUPER_ADMIN_PASSWORD_SALT = ownerCred.salt;

    const oldCred = await passwordService.hashPassword('OldDesk!2026');
    db.saveCompanies([{
      id: 'cmp-desk-rec',
      name: 'Desktop Rec Cinema',
      status: 'active',
      adminUsername: 'desk_rec_admin',
      adminEmail: '',
      adminSalt: oldCred.salt,
      adminHash: oldCred.hash,
      subscription: { status: 'Active', planName: 'Pro', validTill: '2029-12-31' },
      branches: [{ id: 'br-desk-1', name: 'Main', status: 'active' }]
    }]);
    db.saveUsers([{
      id: 'usr-desk-cashier',
      name: 'Desk Cashier',
      username: 'desk_cashier',
      email: '',
      role: 'CASHIER',
      station: 'ticket',
      companyId: 'cmp-desk-rec',
      branchId: 'br-desk-1',
      status: 'active',
      salt: oldCred.salt,
      hash: oldCred.hash
    }]);

    try {
      const ipDesk = '10.0.4.10';
      await mongoStore.clearLoginRateLimit(`${ipDesk}|owner-deskrec@sectest.local`);
      await mongoStore.clearLoginRateLimit(`${ipDesk}|desk_cashier`);

      const ownerLogin = await makeReqRes('POST', '/api/auth/login', {
        ip: ipDesk,
        body: { identifier: envCfg.SUPER_ADMIN_EMAIL, password: ownerPass }
      });
      assert.equal(ownerLogin.statusCode, 200);

      const recRes = await makeReqRes('POST', '/api/admin/accounts/recover-password', {
        ip: ipDesk,
        headers: { authorization: `Bearer ${ownerLogin.json.token}` },
        body: { identifier: 'desk_cashier' }
      });
      assert.equal(recRes.statusCode, 200);

      // Electron logs in with one-time credential -> sets rc_session cookie
      const tempLogin = await makeReqRes('POST', '/api/auth/login', {
        ip: ipDesk,
        body: { identifier: 'desk_cashier', password: recRes.json.temporaryCredential }
      });
      assert.equal(tempLogin.statusCode, 200);

      // Electron /erp?desktop=1 calls GET /api/auth/session with cookie -> MUST report tempPasswordPendingChange: true
      const sesRes = await makeReqRes('GET', '/api/auth/session', {
        ip: ipDesk,
        headers: { cookie: `rc_session=${encodeURIComponent(tempLogin.json.token)}` }
      });
      assert.equal(sesRes.statusCode, 200);
      assert.equal(sesRes.json.user.tempPasswordPendingChange, true);

      // ERP API blocked until change-password completes
      assert.equal((await makeReqRes('GET', '/api/company/settings', {
        ip: ipDesk,
        headers: { cookie: `rc_session=${encodeURIComponent(tempLogin.json.token)}` }
      })).statusCode, 403);

      // Permanent password change succeeds and clears tempPasswordPendingChange on /api/auth/session
      const chRes = await makeReqRes('POST', '/api/auth/change-password', {
        ip: ipDesk,
        headers: { cookie: `rc_session=${encodeURIComponent(tempLogin.json.token)}` },
        body: { currentPassword: recRes.json.temporaryCredential, newPassword: 'NewDeskFinal!2026' }
      });
      assert.equal(chRes.statusCode, 200);

      const postSes = await makeReqRes('GET', '/api/auth/session', {
        ip: ipDesk,
        headers: { authorization: `Bearer ${chRes.json.token}` }
      });
      assert.equal(postSes.statusCode, 200);
      assert.equal(postSes.json.user.tempPasswordPendingChange, false);

      // Logout + subsequent login with permanent password succeeds
      assert.equal((await makeReqRes('POST', '/api/auth/logout', {
        ip: ipDesk,
        headers: { authorization: `Bearer ${chRes.json.token}` }
      })).statusCode, 200);
      assert.equal((await makeReqRes('POST', '/api/auth/login', {
        ip: ipDesk,
        body: { identifier: 'desk_cashier', password: 'NewDeskFinal!2026' }
      })).statusCode, 200);
    } finally {
      envCfg.SUPER_ADMIN_EMAIL = origSaEmail;
      envCfg.SUPER_ADMIN_PASSWORD_HASH = origSaHash;
      envCfg.SUPER_ADMIN_PASSWORD_SALT = origSaSalt;
    }
  } finally {
    Object.assign(mongoStore, origMongo);
    Object.assign(db, origDb);
  }
});
