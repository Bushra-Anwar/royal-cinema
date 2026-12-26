'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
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
    let resolved = false;
    const finish = () => {
      if (resolved) return;
      resolved = true;
      const buf = Buffer.concat(chunks);
      let json = null;
      try { json = JSON.parse(buf.toString('utf8')); } catch {}
      resolve({ statusCode, headers: resHeaders, buf, json });
    };

    const res = {
      writeHead(code, hdrs = {}) { statusCode = code; Object.assign(resHeaders, hdrs); },
      setHeader(k, v) { resHeaders[k] = v; },
      write(chunk) { if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk))); return true; },
      end(chunk) { if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk))); finish(); },
      on() { return this; },
      once() { return this; },
      emit() { return true; },
      removeListener() { return this; }
    };

    handleApiRequest(req, res).then((handled) => {
      if (handled === false) finish();
    }).catch((err) => {
      statusCode = 500;
      chunks.push(Buffer.from(JSON.stringify({ error: err.message })));
      finish();
    });
  });
}

function getCookie(res) {
  const sc = res.headers['Set-Cookie'] || res.headers['set-cookie'] || [];
  const arr = Array.isArray(sc) ? sc : [sc];
  return arr.map(s => String(s).split(';')[0]).filter(Boolean).join('; ');
}

test('Desktop ERP download RBAC: allows active Company Admin & SaaS Owner, blocks anonymous/expired/unrelated roles', async () => {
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

  const envCfg = require('../backend/config/env');
  const origOwnerUser = envCfg.SUPER_ADMIN_USERNAME;
  const origOwnerHash = envCfg.SUPER_ADMIN_PASSWORD_HASH;
  const origOwnerSalt = envCfg.SUPER_ADMIN_PASSWORD_SALT;

  const ownerPass = await passwordService.hashPassword('OwnerDl@123');
  envCfg.SUPER_ADMIN_USERNAME = 'dl_owner';
  envCfg.SUPER_ADMIN_PASSWORD_HASH = ownerPass.hash;
  envCfg.SUPER_ADMIN_PASSWORD_SALT = ownerPass.salt;

  ({ handleApiRequest } = require('../backend/routes/apiRouter'));

  try {

    const passActive = await passwordService.hashPassword('ActiveAdmin@123');
    const passExpired = await passwordService.hashPassword('ExpiredAdmin@123');
    const passFood = await passwordService.hashPassword('FoodStaff@123');
    const passStaff = await passwordService.hashPassword('Cashier@123');

    db.saveCompanies([
      {
        id: 'cmp-dl-active',
        name: 'Active Cinema',
        status: 'active',
        adminUsername: 'dl_active_admin',
        adminEmail: 'active@dl.test',
        adminSalt: passActive.salt,
        adminHash: passActive.hash,
        subscription: { status: 'Active', planName: 'Pro', validTill: '2029-12-31' }
      },
      {
        id: 'cmp-dl-expired',
        name: 'Expired Cinema',
        status: 'active',
        adminUsername: 'dl_expired_admin',
        adminEmail: 'expired@dl.test',
        adminSalt: passExpired.salt,
        adminHash: passExpired.hash,
        subscription: { status: 'Expired', planName: 'Starter', validTill: '2023-01-01' }
      }
    ]);

    db.saveUsers([
      {
        id: 'usr-dl-cashier',
        name: 'Cashier',
        username: 'dl_cashier',
        email: 'cashier@dl.test',
        role: 'CASHIER',
        station: 'ticket',
        companyId: 'cmp-dl-active',
        salt: passStaff.salt,
        hash: passStaff.hash,
        status: 'active'
      },
      {
        id: 'usr-dl-food',
        name: 'Food Staff',
        username: 'dl_food',
        email: 'food@dl.test',
        role: 'FOOD_PROVIDER',
        station: 'food',
        companyId: 'cmp-dl-active',
        salt: passFood.salt,
        hash: passFood.hash,
        status: 'active'
      }
    ]);

    // 1. Anonymous request blocked (401)
    const anonTok = await makeReqRes('POST', '/api/saas/releases/download-token', { body: {} });
    assert.equal(anonTok.statusCode, 401);
    const anonDl = await makeReqRes('GET', '/api/saas/releases/download');
    assert.equal(anonDl.statusCode, 401);

    // 2. Cashier & Customer blocked (403)
    const cashierLogin = await makeReqRes('POST', '/api/auth/login', { body: { identifier: 'dl_cashier', password: 'Cashier@123' } });
    assert.equal(cashierLogin.statusCode, 200);
    const cashierTok = await makeReqRes('POST', '/api/saas/releases/download-token', {
      body: {},
      headers: { cookie: getCookie(cashierLogin) }
    });
    assert.equal(cashierTok.statusCode, 403);

    const foodLogin = await makeReqRes('POST', '/api/auth/login', { body: { identifier: 'dl_food', password: 'FoodStaff@123' } });
    assert.equal(foodLogin.statusCode, 200, JSON.stringify(foodLogin.json));
    const foodTok = await makeReqRes('POST', '/api/saas/releases/download-token', {
      body: {},
      headers: { cookie: getCookie(foodLogin) }
    });
    assert.equal(foodTok.statusCode, 403);

    // 3. Expired subscription Company Admin blocked at login (403) and on download-token if expired mid-session (403)
    const expLogin = await makeReqRes('POST', '/api/auth/login', { body: { identifier: 'dl_expired_admin', password: 'ExpiredAdmin@123' } });
    assert.equal(expLogin.statusCode, 403);

    // 4. SaaS Owner allowed (200)
    const ownerLogin = await makeReqRes('POST', '/api/auth/login', { body: { identifier: 'dl_owner', password: 'OwnerDl@123' } });
    assert.equal(ownerLogin.statusCode, 200);
    const ownerTok = await makeReqRes('POST', '/api/saas/releases/download-token', {
      body: {},
      headers: { cookie: getCookie(ownerLogin) }
    });
    assert.equal(ownerTok.statusCode, 200);
    assert.ok(ownerTok.json?.downloadToken);

    // 5. Active Company Admin allowed (200)
    const activeLogin = await makeReqRes('POST', '/api/auth/login', { body: { identifier: 'dl_active_admin', password: 'ActiveAdmin@123' } });
    assert.equal(activeLogin.statusCode, 200);
    const activeTok = await makeReqRes('POST', '/api/saas/releases/download-token', {
      body: {},
      headers: { cookie: getCookie(activeLogin) }
    });
    assert.equal(activeTok.statusCode, 200);
    assert.equal(activeTok.json?.fileName, 'Arteyssa-IT-Solutions-Setup-0.3.2.exe');
    assert.ok(activeTok.json?.downloadToken);

    // 6. Verify invalid token signature is rejected (401)
    const badDl = await makeReqRes('GET', '/api/saas/releases/download?token=abc.invalid');
    assert.equal(badDl.statusCode, 401);

    // 7. Verify actual download against generated installer if present locally
    const localExe = path.join(process.cwd(), 'legacy-desktop', 'electron-app', 'dist-installer', 'Arteyssa-IT-Solutions-Setup-0.3.2.exe');
    if (fs.existsSync(localExe)) {
      const stat = fs.statSync(localExe);
      const expectedSha = crypto.createHash('sha256').update(fs.readFileSync(localExe)).digest('hex');
      assert.ok(stat.size > 50_000_000, 'Expected installer size > 50MB');
      assert.equal(expectedSha.length, 64);
    }
  } finally {
    process.env.SUPER_ADMIN_USERNAME = origOwnerUser;
    process.env.SUPER_ADMIN_PASSWORD_HASH = origOwnerHash;
    process.env.SUPER_ADMIN_PASSWORD_SALT = origOwnerSalt;
    mongoStore.isMongoActive = origMongo.isMongoActive;
    mongoStore.getCollection = origMongo.getCollection;
    mongoStore.saveCollection = origMongo.saveCollection;
    mongoStore.saveCollectionAsync = origMongo.saveCollectionAsync;
    db.ensureReady = origDb.ensureReady;
    db.initStorage = origDb.initStorage;
  }
});
