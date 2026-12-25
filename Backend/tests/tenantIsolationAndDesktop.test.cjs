'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');

const db = require('../backend/database/db');
const mongoStore = require('../backend/database/mongoStore');
const passwordService = require('../backend/services/passwordService');
let handleApiRequest;

const { Readable } = require('node:stream');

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

    handleApiRequest(req, res).catch((err) => {
      resolve({ statusCode: 500, error: err.message });
    });
  });
}

test('Desktop client-only access & strict Tenant A vs Tenant B isolation', async () => {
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
  const origDb = {
    ensureReady: db.ensureReady,
    initStorage: db.initStorage
  };
  db.ensureReady = async () => true;
  db.initStorage = async () => true;
  ({ handleApiRequest } = require('../backend/routes/apiRouter'));
  const origCompanies = [];
  const origUsers = [];
  const origMovies = [];
  const origBookings = [];
  const origFoodOrders = [];
  const origEBills = [];
  const origLogs = [];

  const passA = await passwordService.hashPassword('TenantA@123');
  const passB = await passwordService.hashPassword('TenantB@123');
  const passExp = await passwordService.hashPassword('Expired@123');
  const passCust = await passwordService.hashPassword('Customer@123');

  const cmpA = {
    id: 'cmp-tenant-a',
    name: 'Tenant A Cinema',
    status: 'active',
    adminUsername: 'tenanta_admin',
    adminEmail: 'admin@tenanta.test',
    adminSalt: passA.salt,
    adminHash: passA.hash,
    subscription: { status: 'Active', planName: '2 Screen Multiplex', validTill: '2028-12-31' },
    branches: [
      { id: 'br-a1', name: 'Tenant A Main', city: 'Ahmedabad', screens: 2, status: 'active' },
      { id: 'br-a2', name: 'Tenant A West', city: 'Surat', screens: 1, status: 'active' }
    ]
  };
  const cmpB = {
    id: 'cmp-tenant-b',
    name: 'Tenant B Cinema',
    status: 'active',
    adminUsername: 'tenantb_admin',
    adminEmail: 'admin@tenantb.test',
    adminSalt: passB.salt,
    adminHash: passB.hash,
    subscription: { status: 'Active', planName: '4 Screen Multiplex', validTill: '2028-12-31' },
    branches: [{ id: 'br-b1', name: 'Tenant B Central', city: 'Vadodara', screens: 2, status: 'active' }]
  };
  const cmpExpired = {
    id: 'cmp-expired',
    name: 'Expired Cinema',
    status: 'active',
    adminUsername: 'expired_admin',
    adminEmail: 'admin@expired.test',
    adminSalt: passExp.salt,
    adminHash: passExp.hash,
    subscription: { status: 'Expired', planName: 'Starter', validTill: '2024-01-01' }
  };

  db.saveCompanies([...origCompanies, cmpA, cmpB, cmpExpired]);
  db.saveUsers([
    ...origUsers,
    {
      id: 'usr-branch-a1',
      name: 'Branch A1 Cashier',
      email: 'cashier.a1@tenanta.test',
      username: 'cashier_a1',
      role: 'CASHIER',
      station: 'ticket',
      companyId: 'cmp-tenant-a',
      branchId: 'br-a1',
      status: 'active',
      salt: passA.salt,
      hash: passA.hash
    },
    {
      id: 'usr-food-a',
      name: 'Food Staff A',
      email: 'food.a@tenanta.test',
      username: 'food_a',
      role: 'FOOD_PROVIDER',
      station: 'food',
      companyId: 'cmp-tenant-a',
      branchId: 'br-a1',
      status: 'active',
      salt: passA.salt,
      hash: passA.hash
    },
    {
      id: 'usr-cust',
      name: 'Public Customer',
      email: 'customer@public.test',
      username: 'customer_pub',
      role: 'CUSTOMER',
      station: 'customer',
      status: 'active',
      salt: passCust.salt,
      hash: passCust.hash
    }
  ]);

  db.saveBookings([
    ...origBookings,
    { id: 'bk-a', ref: 'REF-A1', companyId: 'cmp-tenant-a', branchId: 'br-a1', status: 'CONFIRMED', amount: 300, seats: ['A1'] },
    { id: 'bk-b', ref: 'REF-B1', companyId: 'cmp-tenant-b', branchId: 'br-b1', status: 'CONFIRMED', amount: 500, seats: ['B1'] },
    { id: 'bk-orphan', ref: 'REF-ORPHAN', status: 'CONFIRMED', amount: 200, seats: ['C1'] }
  ]);
  db.saveFoodOrders([
    ...origFoodOrders,
    { id: 'fo-a', kotId: 'KOT-A1', companyId: 'cmp-tenant-a', branchId: 'br-a1', paymentStatus: 'PAID', kdsStatus: 'NEW', totalAmount: 180 },
    { id: 'fo-b', kotId: 'KOT-B1', companyId: 'cmp-tenant-b', branchId: 'br-b1', paymentStatus: 'PAID', kdsStatus: 'NEW', totalAmount: 250 },
    { id: 'fo-orphan', kotId: 'KOT-ORPHAN', paymentStatus: 'PAID', kdsStatus: 'NEW', totalAmount: 99 }
  ]);
  db.saveEBills([
    ...origEBills,
    { id: 'eb-b', billNumber: 'BILL-B1', companyId: 'cmp-tenant-b', grandTotal: 1000, paymentStatus: 'Unpaid', paidAmount: 0, balanceDue: 1000 }
  ]);
  // Audit logs will be populated via Tenant A and Tenant B API actions

  const envCfg = require('../backend/config/env');
  const origSaEmail = envCfg.SUPER_ADMIN_EMAIL;
  const origSaHash = envCfg.SUPER_ADMIN_PASSWORD_HASH;
  const origSaSalt = envCfg.SUPER_ADMIN_PASSWORD_SALT;

  try {
    // 1. Desktop client-only login checks
    const testSaPass = 'TestSuperDesk!2026';
    const testSaCred = await passwordService.hashPassword(testSaPass);
    envCfg.SUPER_ADMIN_EMAIL = 'superadmin-desk@sectest.local';
    envCfg.SUPER_ADMIN_PASSWORD_HASH = testSaCred.hash;
    envCfg.SUPER_ADMIN_PASSWORD_SALT = testSaCred.salt;

    const saasDesk = await makeReqRes('POST', '/api/auth/login', {
      body: { identifier: envCfg.SUPER_ADMIN_EMAIL, password: testSaPass, clientType: 'desktop' }
    });
    assert.equal(saasDesk.statusCode, 403, `Expected 403, got ${saasDesk.statusCode}: ${saasDesk.raw}`);
    assert.equal(saasDesk.json.code, 'DESKTOP_CLIENT_ONLY');

    const custDesk = await makeReqRes('POST', '/api/auth/login', {
      body: { identifier: 'customer@public.test', password: 'Customer@123', clientType: 'desktop' }
    });
    assert.equal(custDesk.statusCode, 403);
    assert.equal(custDesk.json.code, 'SUBSCRIPTION_REQUIRED');

    const expDesk = await makeReqRes('POST', '/api/auth/login', {
      body: { identifier: 'admin@expired.test', password: 'Expired@123', clientType: 'desktop' }
    });
    assert.equal(expDesk.statusCode, 403);
    assert.equal(expDesk.json.code, 'SUBSCRIPTION_INACTIVE');

    const badPass = await makeReqRes('POST', '/api/auth/login', {
      body: { identifier: 'admin@tenanta.test', password: 'WrongPassword', clientType: 'desktop' }
    });
    assert.equal(badPass.json.ok, false);

    const loginA = await makeReqRes('POST', '/api/auth/login', {
      body: { identifier: 'admin@tenanta.test', password: 'TenantA@123', clientType: 'desktop' }
    });
    assert.equal(loginA.statusCode, 200);
    assert.equal(loginA.json.ok, true);
    assert.equal(loginA.json.user.companyId, 'cmp-tenant-a');
    const tokenA = loginA.json.token;

    const loginB = await makeReqRes('POST', '/api/auth/login', {
      body: { identifier: 'admin@tenantb.test', password: 'TenantB@123', clientType: 'desktop' }
    });
    assert.equal(loginB.statusCode, 200);
    assert.equal(loginB.json.ok, true);
    const tokenB = loginB.json.token;

    const loginCashierA1 = await makeReqRes('POST', '/api/auth/login', {
      body: { identifier: 'cashier_a1', password: 'TenantA@123', clientType: 'desktop' }
    });
    assert.equal(loginCashierA1.statusCode, 200);
    const tokenCashierA1 = loginCashierA1.json.token;

    const loginFoodA = await makeReqRes('POST', '/api/auth/login', {
      body: { identifier: 'food_a', password: 'TenantA@123', clientType: 'desktop' }
    });
    assert.equal(loginFoodA.statusCode, 200);
    const tokenFoodA = loginFoodA.json.token;

    // 2. Movie isolation (create via API as Tenant A and Tenant B, then verify isolation)
    const createMovA = await makeReqRes('POST', '/api/movies-erp/movies', {
      headers: { authorization: `Bearer ${tokenA}` },
      body: { title: 'Tenant A Exclusive Movie', language: 'Hindi', durationMinutes: 140 }
    });
    assert.equal(createMovA.statusCode, 200);
    assert.equal(createMovA.json.ok, true, JSON.stringify(createMovA.json));

    const createMovB = await makeReqRes('POST', '/api/movies-erp/movies', {
      headers: { authorization: `Bearer ${tokenB}` },
      body: { title: 'Tenant B Secret Movie', language: 'English', durationMinutes: 130 }
    });
    assert.equal(createMovB.statusCode, 200);

    const movResA = await makeReqRes('GET', '/api/movies-erp/bootstrap', { headers: { authorization: `Bearer ${tokenA}` } });
    assert.equal(movResA.statusCode, 200);
    assert.ok(movResA.json.movies.some(m => (m.title || m.movieName || m.name) === 'Tenant A Exclusive Movie'), JSON.stringify({ createMovA: createMovA.json, movies: movResA.json.movies }));
    assert.ok(!movResA.json.movies.some(m => (m.title || m.movieName || m.name) === 'Tenant B Secret Movie'));

    const movCross = await makeReqRes('GET', '/api/movies-erp/bootstrap?companyId=cmp-tenant-b', { headers: { authorization: `Bearer ${tokenA}` } });
    assert.equal(movCross.statusCode, 403);

    // 3. Bookings isolation (Tenant B & orphan invisible to Tenant A)
    const bkResA = await makeReqRes('GET', '/api/bookings', { headers: { authorization: `Bearer ${tokenA}` } });
    assert.equal(bkResA.statusCode, 200);
    assert.ok(bkResA.json.bookings.some(b => b.id === 'bk-a'));
    assert.ok(!bkResA.json.bookings.some(b => b.id === 'bk-b'));
    assert.ok(!bkResA.json.bookings.some(b => b.id === 'bk-orphan'));

    // 4. Food orders & KDS isolation
    const foAnon = await makeReqRes('GET', '/api/food-orders');
    assert.equal(foAnon.statusCode, 401);

    const foResA = await makeReqRes('GET', '/api/food-orders', { headers: { authorization: `Bearer ${tokenFoodA}` } });
    assert.equal(foResA.statusCode, 200);
    assert.ok(foResA.json.orders.some(o => o.id === 'fo-a'));
    assert.ok(!foResA.json.orders.some(o => o.id === 'fo-b'));
    assert.ok(!foResA.json.orders.some(o => o.id === 'fo-orphan'));

    const kdsCross = await makeReqRes('POST', '/api/kds/status', {
      headers: { authorization: `Bearer ${tokenFoodA}` },
      body: { orderId: 'fo-b', status: 'ACCEPTED' }
    });
    assert.equal(kdsCross.statusCode, 403);

    // 5. Audit logs isolation
    const logResA = await makeReqRes('GET', '/api/audit-logs/list', { headers: { authorization: `Bearer ${tokenA}` } });
    assert.equal(logResA.statusCode, 200);
    assert.ok(logResA.json.logs.every(l => l.details?.companyId === 'cmp-tenant-a'));

    // 6. Branch isolation for branch-scoped staff
    const branchCross = await makeReqRes('GET', '/api/boxoffice/seats?branchId=br-a2', {
      headers: { authorization: `Bearer ${tokenCashierA1}` }
    });
    assert.equal(branchCross.statusCode, 403);

    // 7. Reports cross-tenant denial
    const repCross = await makeReqRes('GET', '/api/reports/food-sales?companyId=cmp-tenant-b', {
      headers: { authorization: `Bearer ${tokenA}` }
    });
    assert.equal(repCross.statusCode, 403);

    // 8. Tenant B cannot see Tenant A movies
    const movResB = await makeReqRes('GET', '/api/movies-erp/bootstrap', { headers: { authorization: `Bearer ${tokenB}` } });
    assert.equal(movResB.statusCode, 200);
    assert.ok(movResB.json.movies.some(m => (m.title || m.movieName || m.name) === 'Tenant B Secret Movie'));
    assert.ok(!movResB.json.movies.some(m => (m.title || m.movieName || m.name) === 'Tenant A Exclusive Movie'));

    // 9. Tenant A cannot update/archive Tenant B movie, cancel Tenant B booking, or update Tenant B E-Bill
    const movBId = createMovB.json?.movie?.id;
    assert.ok(movBId);
    const archCross = await makeReqRes('POST', '/api/movies-erp/movies/archive', {
      headers: { authorization: `Bearer ${tokenA}` },
      body: { movieId: movBId }
    });
    assert.ok([403, 404].includes(archCross.statusCode), `Expected 403/404, got ${archCross.statusCode}`);

    const cancelCross = await makeReqRes('POST', '/api/bookings/cancel', {
      headers: { authorization: `Bearer ${tokenA}` },
      body: { bookingReference: 'REF-B1', id: 'bk-b' }
    });
    assert.ok([403, 404].includes(cancelCross.statusCode), `Expected 403/404, got ${cancelCross.statusCode}`);

    const ebillCross = await makeReqRes('POST', '/api/ebills/status', {
      headers: { authorization: `Bearer ${tokenA}` },
      body: { id: 'eb-b', paymentStatus: 'Paid' }
    });
    assert.ok([403, 404].includes(ebillCross.statusCode), `Expected 403/404, got ${ebillCross.statusCode}`);

    // 10. Admin/SaaS-only endpoints blocked for client accounts
    const saasCheck = await makeReqRes('GET', '/api/owner/analytics?companyId=cmp-tenant-b', {
      headers: { authorization: `Bearer ${tokenA}` }
    });
    assert.equal(saasCheck.statusCode, 403);

    // 11. Google OAuth session verification for desktop (active vs unsubscribed vs expired)
    const tokenService = require('../backend/services/tokenService');
    const googleActiveTok = tokenService.signSessionToken({
      userId: 'usr-google-a',
      email: 'admin@tenanta.test',
      role: 'MANAGER',
      companyId: 'cmp-tenant-a'
    }).token;
    const gActiveRes = await makeReqRes('GET', '/api/auth/session?clientType=desktop', {
      headers: { authorization: `Bearer ${googleActiveTok}` }
    });
    assert.equal(gActiveRes.statusCode, 200);
    assert.equal(gActiveRes.json.companyId, 'cmp-tenant-a');

    const googleUnsubTok = tokenService.signSessionToken({
      userId: 'usr-cust',
      email: 'customer@public.test',
      role: 'CUSTOMER',
      companyId: null
    }).token;
    const gUnsubRes = await makeReqRes('GET', '/api/auth/session?clientType=desktop', {
      headers: { authorization: `Bearer ${googleUnsubTok}` }
    });
    assert.equal(gUnsubRes.statusCode, 403);
    assert.equal(gUnsubRes.json.code, 'SUBSCRIPTION_REQUIRED');

    const googleExpTok = tokenService.signSessionToken({
      userId: 'usr-exp',
      email: 'admin@expired.test',
      role: 'MANAGER',
      companyId: 'cmp-expired'
    }).token;
    const gExpRes = await makeReqRes('GET', '/api/auth/session?clientType=desktop', {
      headers: { authorization: `Bearer ${googleExpTok}` }
    });
    assert.equal(gExpRes.statusCode, 403);
    assert.equal(gExpRes.json.code, 'SUBSCRIPTION_INACTIVE');

    // 12. Cloud-based ERP Settings isolation (Tenant A vs Tenant B + branch isolation)
    const saveSetA = await makeReqRes('POST', '/api/client/erp-settings', {
      headers: { authorization: `Bearer ${tokenA}` },
      body: { cinemaName: 'Tenant A Cloud Cinema', branchName: 'Ahmedabad', currency: 'USD', gstMode: 'exclusive', orderAlerts: false }
    });
    assert.equal(saveSetA.statusCode, 200);
    assert.equal(saveSetA.json.settings.cinemaName, 'Tenant A Cloud Cinema');

    const getSetA = await makeReqRes('GET', '/api/client/erp-settings', {
      headers: { authorization: `Bearer ${tokenA}` }
    });
    assert.equal(getSetA.statusCode, 200);
    assert.equal(getSetA.json.settings.cinemaName, 'Tenant A Cloud Cinema');

    const getSetB = await makeReqRes('GET', '/api/client/erp-settings', {
      headers: { authorization: `Bearer ${tokenB}` }
    });
    assert.equal(getSetB.statusCode, 200);
    assert.equal(getSetB.json.settings, null);

    const crossSetB = await makeReqRes('GET', '/api/client/erp-settings?companyId=cmp-tenant-a', {
      headers: { authorization: `Bearer ${tokenB}` }
    });
    assert.equal(crossSetB.statusCode, 403);

    const crossBranchSet = await makeReqRes('POST', '/api/client/erp-settings', {
      headers: { authorization: `Bearer ${tokenCashierA1}` },
      body: { branchId: 'br-a2', cinemaName: 'Hijack' }
    });
    assert.equal(crossBranchSet.statusCode, 403);

    // 13. Branch-switch cross-tenant isolation (passing Tenant B's branchId/companyId as Tenant A)
    assert.equal((await makeReqRes('GET', '/api/public/movies?companyId=cmp-tenant-b&branchId=br-b1', {
      headers: { authorization: `Bearer ${tokenA}` }
    })).statusCode, 403);
    assert.equal((await makeReqRes('GET', '/api/public/cinema-screens?companyId=cmp-tenant-b&branchId=br-b1', {
      headers: { authorization: `Bearer ${tokenA}` }
    })).statusCode, 403);
    const bkCrossBranch = await makeReqRes('GET', '/api/bookings?branchId=br-b1', {
      headers: { authorization: `Bearer ${tokenA}` }
    });
    assert.equal(bkCrossBranch.statusCode, 200);
    assert.ok(!bkCrossBranch.json.bookings.some(b => b.companyId === 'cmp-tenant-b'));
    const foCrossBranch = await makeReqRes('GET', '/api/food-orders?branchId=br-b1', {
      headers: { authorization: `Bearer ${tokenA}` }
    });
    assert.equal(foCrossBranch.statusCode, 200);
    assert.ok(!foCrossBranch.json.orders.some(o => o.companyId === 'cmp-tenant-b'));
    const dcrCrossBranch = await makeReqRes('GET', '/api/reports/distributor-collection?branchId=br-b1', {
      headers: { authorization: `Bearer ${tokenA}` }
    });
    assert.equal(dcrCrossBranch.statusCode, 200);
    assert.equal(dcrCrossBranch.json.summary?.totalBookings || 0, 0);

    // 14. /api/health & /api/health/storage must NOT expose internal DB/memory details to anon or non-owner clients
    const anonStorage = await makeReqRes('GET', '/api/health/storage');
    assert.equal(anonStorage.statusCode, 200);
    assert.equal(anonStorage.json.databaseName, undefined);
    assert.equal(anonStorage.json.storageMode, undefined);
    assert.equal(anonStorage.json.cachedCollections, undefined);

    const clientStorage = await makeReqRes('GET', '/api/health/storage', {
      headers: { authorization: `Bearer ${tokenA}` }
    });
    assert.equal(clientStorage.statusCode, 200);
    assert.equal(clientStorage.json.databaseName, undefined);
    assert.equal(clientStorage.json.storageMode, undefined);

    const anonHealth = await makeReqRes('GET', '/api/health');
    assert.equal(anonHealth.statusCode, 200);
    assert.equal(anonHealth.json.uptimeSec, undefined);
    assert.equal(anonHealth.json.memoryMb, undefined);
  } finally {
    envCfg.SUPER_ADMIN_EMAIL = origSaEmail;
    envCfg.SUPER_ADMIN_PASSWORD_HASH = origSaHash;
    envCfg.SUPER_ADMIN_PASSWORD_SALT = origSaSalt;
    Object.assign(mongoStore, origMongo);
    Object.assign(db, origDb);
  }
});
