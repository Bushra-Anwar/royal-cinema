'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { Readable } = require('node:stream');

const db = require('../backend/database/db');
const mongoStore = require('../backend/database/mongoStore');
const passwordService = require('../backend/services/passwordService');

let handleApiRequest;

function makeReqRes(method, urlPath, { body = null, headers = {} } = {}) {
  return new Promise((resolve) => {
    const payload = body ? JSON.stringify(body) : null;
    const req = Readable.from(payload ? [Buffer.from(payload)] : []);
    req.method = method;
    req.url = urlPath;
    req.headers = { host: '127.0.0.1:3000', ...headers };
    req.socket = { remoteAddress: '127.0.0.1' };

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

    const okOwner = await makeReqRes('POST', '/api/auth/login', {
      body: { identifier: envCfg.SUPER_ADMIN_EMAIL, password: process.env.SUPER_ADMIN_PASSWORD }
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
  } finally {
    await mongoStore.clearLoginRateLimit(key);
  }
});
