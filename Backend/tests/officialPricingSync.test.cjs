'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rc-pricing-sync-test-'));
process.env.ROYAL_CINEMA_DATA_DIR = tmpDir;
process.env.RC_DISABLE_DEMO_SEED = '1';
process.env.NODE_ENV = 'test';
process.env.APP_SECRET_KEY = process.env.APP_SECRET_KEY || 'test-secret-key-for-official-pricing-sync';

const db = require('../backend/database/db');
const { handleApiRequest } = require('../backend/routes/apiRouter');
const saasPricingService = require('../backend/services/saasPricingService');
const legalService = require('../backend/services/legalService');
const saasWebsiteService = require('../backend/services/saasWebsiteService');

let server;
let baseUrl;

function request(method, reqPath, { body } = {}) {
  return new Promise((resolve, reject) => {
    const url = new URL(reqPath, baseUrl);
    const payload = body !== undefined ? JSON.stringify(body) : null;
    const req = http.request({
      hostname: url.hostname,
      port: url.port,
      path: url.pathname + url.search,
      method,
      headers: payload ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}
    }, (res) => {
      let raw = '';
      res.on('data', (chunk) => { raw += chunk; });
      res.on('end', () => {
        let json = {};
        try { json = JSON.parse(raw || '{}'); } catch (_) {}
        resolve({ status: res.statusCode, json });
      });
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

test.before(async () => {
  await db.initStorage();
  server = http.createServer((req, res) => {
    handleApiRequest(req, res).catch((err) => {
      res.statusCode = 500;
      res.end(JSON.stringify({ ok: false, error: err.message }));
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
});

test.after(async () => {
  if (server) await new Promise((resolve) => server.close(resolve));
  try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (_) {}
});

test('Official SaaS Pricing (35,000 / 60,000 / Contact for Pricing) across Pricing API, Checkout, Legal & Website', async () => {
  // 1. Centralized pricing config
  const pricingRes = await request('GET', '/api/saas/pricing');
  assert.equal(pricingRes.status, 200);
  const plans = (pricingRes.json.pricing || pricingRes.json.config || pricingRes.json).plans;
  assert.equal(plans.find(p => p.id === 'single_screen').annualPrice, 35000);
  assert.equal(plans.find(p => p.id === 'two_screens').annualPrice, 60000);
  const p4 = plans.find(p => p.id === 'four_screens');
  assert.equal(p4.annualPrice, null);
  assert.equal(p4.contactForPricing, true);

  // 2. Checkout order creation uses 35000 / 60000 and blocks unconfigured 4-screen checkout
  const ord1 = await request('POST', '/api/checkout/create-order', {
    body: { planName: 'Starter', billingCycle: 'Yearly' }
  });
  assert.equal(ord1.status, 200);
  assert.equal(ord1.json.amount, 35000);

  const ord2 = await request('POST', '/api/checkout/create-order', {
    body: { planName: 'Professional', billingCycle: 'Yearly' }
  });
  assert.equal(ord2.status, 200);
  assert.equal(ord2.json.amount, 60000);

  const ord4Blocked = await request('POST', '/api/checkout/create-order', {
    body: { planName: 'Enterprise', billingCycle: 'Yearly' }
  });
  assert.equal(ord4Blocked.status, 400);
  assert.equal(ord4Blocked.json.code, 'CONTACT_FOR_PRICING');

  // 3. Owner configuring 4-screen <= 60000 is rejected; > 60000 succeeds and updates checkout
  const badSave = await saasPricingService.updatePricingConfig({
    plans: [
      { id: 'single_screen', annualPrice: 35000 },
      { id: 'two_screens', annualPrice: 60000 },
      { id: 'four_screens', annualPrice: 55000, contactForPricing: false }
    ]
  }, { name: 'SaaS Owner' });
  assert.equal(badSave.ok, false);

  const goodSave = await saasPricingService.updatePricingConfig({
    plans: [
      { id: 'single_screen', annualPrice: 35000 },
      { id: 'two_screens', annualPrice: 60000 },
      { id: 'four_screens', annualPrice: 85000, contactForPricing: false }
    ]
  }, { name: 'SaaS Owner' });
  assert.equal(goodSave.ok, true);

  const ord4Allowed = await request('POST', '/api/checkout/create-order', {
    body: { planName: 'Four Screens', billingCycle: 'Yearly' }
  });
  assert.equal(ord4Allowed.status, 200);
  assert.equal(ord4Allowed.json.amount, 85000);

  // Restore default 4-screen Contact for Pricing
  await saasPricingService.updatePricingConfig({
    plans: [
      { id: 'single_screen', annualPrice: 35000 },
      { id: 'two_screens', annualPrice: 60000 },
      { id: 'four_screens', annualPrice: null, contactForPricing: true }
    ]
  }, { name: 'SaaS Owner' });

  // 4. Legal & Compliance Centre Subscription & Free Trial Policy
  const subDoc = legalService.getDocumentBySlug('subscription-trial-policy');
  assert.ok(subDoc);
  assert.match(subDoc.contentHtml, /35,000/);
  assert.match(subDoc.contentHtml, /60,000/);
  assert.match(subDoc.contentHtml, /Contact for Pricing/);
  assert.doesNotMatch(subDoc.contentHtml, /9,999|16,999|24,999/);

  // 5. SaaS Website pricing defaults
  const webContent = saasWebsiteService.getDefaultContent ? saasWebsiteService.getDefaultContent() : saasWebsiteService.DEFAULT_CONTENT;
  if (webContent && Array.isArray(webContent.pricing)) {
    const joined = webContent.pricing.map(p => p.price).join(' | ');
    assert.match(joined, /35,000/);
    assert.match(joined, /60,000/);
    assert.match(joined, /Contact for Pricing/);
    assert.doesNotMatch(joined, /9,999|16,999|24,999/);
  }
});
