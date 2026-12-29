'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { Readable } = require('node:stream');

process.env.NODE_ENV = 'test';
process.env.MONGODB_DB_NAME = 'royalcinema_test';
process.env.APP_SECRET_KEY = 'test-secret-key-for-offers-sync-123456';
process.env.QR_PICKUP_SECRET = 'test-qr-secret-key-for-offers-sync-654321';

const db = require('../backend/database/db');
const mongoStore = require('../backend/database/mongoStore');
const tokenService = require('../backend/services/tokenService');
const { handleApiRequest } = require('../backend/routes/apiRouter');

function makeReqRes(method, urlPath, { body = null, headers = {} } = {}) {
  return new Promise((resolve) => {
    const payload = body ? JSON.stringify(body) : null;
    const req = Readable.from(payload ? [Buffer.from(payload)] : []);
    req.method = method;
    req.url = urlPath;
    const normalizedHeaders = {};
    for (const [k, v] of Object.entries(headers)) normalizedHeaders[k.toLowerCase()] = v;
    req.headers = { host: '127.0.0.1:3000', ...normalizedHeaders };
    req.socket = { remoteAddress: '127.0.0.1' };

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

test('Movie Manager Offers -> /api/public/offers sync, poster, expiry, disable, delete & tenant isolation', async () => {
  await db.initStorage();

  const runId = Date.now().toString(36);
  const cmpA = `cmp_ofr_a_${runId}`;
  const cmpB = `cmp_ofr_b_${runId}`;
  const brA1 = `br_ofr_a1_${runId}`;
  const brA2 = `br_ofr_a2_${runId}`;

  db.saveCompanies([
    {
      id: cmpA,
      name: 'Offer Cinema A',
      status: 'active',
      branches: [
        { id: brA1, name: 'Branch A1', screensCount: 2, status: 'active' },
        { id: brA2, name: 'Branch A2', screensCount: 1, status: 'active' }
      ],
      subscription: { planName: '2 Screens', status: 'Active', validTill: '2028-12-31' }
    },
    {
      id: cmpB,
      name: 'Offer Cinema B',
      status: 'active',
      branches: [{ id: `br_b1_${runId}`, name: 'Branch B1', screensCount: 1, status: 'active' }],
      subscription: { planName: '1 Screen', status: 'Active', validTill: '2028-12-31' }
    }
  ]);

  const tokenA = tokenService.signSessionToken({
    userId: `mgr_${runId}`,
    username: `mgr_${runId}@example.test`,
    email: `mgr_${runId}@example.test`,
    name: 'Tenant A Manager',
    role: 'MANAGER',
    companyId: cmpA,
    branchId: brA1
  }).token;

  const tokenB = tokenService.signSessionToken({
    userId: `mgr_b_${runId}`,
    username: `mgr_b_${runId}@example.test`,
    email: `mgr_b_${runId}@example.test`,
    name: 'Tenant B Manager',
    role: 'MANAGER',
    companyId: cmpB,
    branchId: `br_b1_${runId}`
  }).token;

  const samplePoster = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

  // 1. Invalid date range (startDate > endDate) rejected
  const invalidDateRes = await makeReqRes('POST', '/api/movies-erp/pricing', {
    headers: { authorization: `Bearer ${tokenA}` },
    body: {
      name: 'Offer Test Plan',
      defaultPrice: 200,
      regularPrice: 200,
      offers: [{
        id: `ofr_bad_${runId}`,
        name: 'Bad Dates',
        type: 'fixed_price',
        value: 80,
        startDate: '2026-12-31',
        endDate: '2026-12-01'
      }]
    }
  });
  assert.equal(invalidDateRes.statusCode, 400);

  // 2. Create active offer with uploaded poster, branch scope, and expired offer
  const createRes = await makeReqRes('POST', '/api/movies-erp/pricing', {
    headers: { authorization: `Bearer ${tokenA}` },
    body: {
      name: 'Offer Test Plan',
      defaultPrice: 200,
      regularPrice: 200,
      offers: [
        {
          id: `ofr_active_${runId}`,
          name: 'Wednesday Special ₹80',
          description: 'Flat ₹80 on all shows',
          posterUrl: samplePoster,
          type: 'fixed_price',
          value: 80,
          code: 'WED80',
          branchIds: [brA1],
          startDate: '2026-01-01',
          endDate: '2027-12-31',
          active: true,
          paused: false
        },
        {
          id: `ofr_expired_${runId}`,
          name: 'Expired Offer',
          posterUrl: samplePoster,
          type: 'percent',
          value: 50,
          startDate: '2024-01-01',
          endDate: '2024-01-31',
          active: true,
          paused: false
        }
      ]
    }
  });
  assert.equal(createRes.statusCode, 200);
  assert.equal(createRes.json?.ok, true);
  const planId = createRes.json.pricingPlan.id;
  await mongoStore.flushPendingWrites();

  // 3. Public Offers returns ONLY active, non-expired offer for branch A1 with exact posterUrl
  const pubA1 = await makeReqRes('GET', `/api/public/offers?companyId=${cmpA}&branchId=${brA1}`);
  assert.equal(pubA1.statusCode, 200);
  assert.equal(pubA1.json?.ok, true);
  assert.equal(pubA1.json.offers.length, 1);
  assert.equal(pubA1.json.offers[0].id, `ofr_active_${runId}`);
  assert.equal(pubA1.json.offers[0].posterUrl, samplePoster);
  assert.equal(pubA1.json.offers[0].code, 'WED80');

  // 4. Branch isolation: Branch A2 does not receive Branch A1-scoped offer
  const pubA2 = await makeReqRes('GET', `/api/public/offers?companyId=${cmpA}&branchId=${brA2}`);
  assert.equal(pubA2.statusCode, 200);
  assert.equal(pubA2.json.offers.length, 0);

  // 5. Cross-tenant isolation: Tenant B cannot query Tenant A offers (403) and sees 0 offers for Tenant B
  const crossTenant = await makeReqRes('GET', `/api/public/offers?companyId=${cmpA}`, {
    headers: { authorization: `Bearer ${tokenB}` }
  });
  assert.equal(crossTenant.statusCode, 403);
  const pubB = await makeReqRes('GET', `/api/public/offers?companyId=${cmpB}`);
  assert.equal(pubB.statusCode, 200);
  assert.equal(pubB.json.offers.length, 0);

  // 6. Edit offer title & disable it -> disappears from /api/public/offers
  const disableRes = await makeReqRes('POST', '/api/movies-erp/pricing', {
    headers: { authorization: `Bearer ${tokenA}` },
    body: {
      id: planId,
      name: 'Offer Test Plan',
      defaultPrice: 200,
      regularPrice: 200,
      offers: [{
        id: `ofr_active_${runId}`,
        name: 'Wednesday Special Updated',
        posterUrl: samplePoster,
        type: 'fixed_price',
        value: 80,
        code: 'WED80',
        branchIds: [brA1],
        startDate: '2026-01-01',
        endDate: '2027-12-31',
        active: false,
        paused: true
      }]
    }
  });
  assert.equal(disableRes.statusCode, 200);
  const pubAfterDisable = await makeReqRes('GET', `/api/public/offers?companyId=${cmpA}&branchId=${brA1}`);
  assert.equal(pubAfterDisable.statusCode, 200);
  assert.equal(pubAfterDisable.json.offers.length, 0);

  // 7. Re-enable and verify quote engine applies the offer, then delete it -> disappears
  const reEnableRes = await makeReqRes('POST', '/api/movies-erp/pricing', {
    headers: { authorization: `Bearer ${tokenA}` },
    body: {
      id: planId,
      name: 'Offer Test Plan',
      defaultPrice: 200,
      regularPrice: 200,
      offers: [{
        id: `ofr_active_${runId}`,
        name: 'Wednesday Special Updated',
        posterUrl: samplePoster,
        type: 'fixed_price',
        value: 80,
        code: 'WED80',
        branchIds: [brA1],
        startDate: '2026-01-01',
        endDate: '2027-12-31',
        active: true,
        paused: false
      }]
    }
  });
  assert.equal(reEnableRes.statusCode, 200);

  const quoteRes = await makeReqRes('POST', '/api/public/ticket-quote', {
    headers: { authorization: `Bearer ${tokenA}` },
    body: {
      companyId: cmpA,
      branchId: brA1,
      date: '2026-12-30',
      quantity: 2,
      coupon: 'WED80'
    }
  });
  assert.equal(quoteRes.statusCode, 200);
  assert.equal(quoteRes.json?.quote?.total, 160);
  assert.equal(quoteRes.json?.quote?.offerName, 'Wednesday Special Updated');

  // Delete offer
  const deleteRes = await makeReqRes('POST', '/api/movies-erp/pricing', {
    headers: { authorization: `Bearer ${tokenA}` },
    body: { id: planId, name: 'Offer Test Plan', regularPrice: 200, offers: [] }
  });
  assert.equal(deleteRes.statusCode, 200);
  const pubAfterDelete = await makeReqRes('GET', `/api/public/offers?companyId=${cmpA}&branchId=${brA1}`);
  assert.equal(pubAfterDelete.json.offers.length, 0);
});
