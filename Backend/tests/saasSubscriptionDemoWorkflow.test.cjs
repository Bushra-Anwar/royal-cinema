const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const isolatedDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rc-saas-workflow-'));
process.env.RC_DATA_DIR = isolatedDataDir;
process.env.MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/royalcinema_test_saas_workflow';
process.env.MONGODB_DB_NAME = `royalcinema_test_saas_${process.pid}`;
process.env.SUPER_ADMIN_EMAIL = 'owner.test@royalcinema.in';
process.env.SUPER_ADMIN_PASSWORD = 'OwnerTestPassword!2026';
process.env.APP_SECRET_KEY = 'test-app-secret-key-for-saas-workflow';
process.env.QR_PICKUP_SECRET = 'test-qr-pickup-secret-for-saas-workflow';

const { handleApiRequest } = require('../backend/routes/apiRouter');
const db = require('../backend/database/db');

function startTestServer() {
  const server = http.createServer(async (req, res) => {
    const handled = await handleApiRequest(req, res);
    if (!handled) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: false, message: 'Not found' }));
    }
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      resolve({ server, baseUrl: `http://127.0.0.1:${addr.port}` });
    });
  });
}

async function reqJson(baseUrl, pathname, { method = 'GET', body, token } = {}) {
  const r = await fetch(baseUrl + pathname, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {})
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {})
  });
  const data = await r.json().catch(() => ({}));
  return { status: r.status, data };
}

test('Centralized SaaS pricing, pending registration, UPI/Bank/Cash payments, Owner approval, demo scheduling, trials & RBAC', async () => {
  await db.initStorage();
  const { server, baseUrl } = await startTestServer();
  try {
    // 1. Login as SaaS Owner
    const ownerLogin = await reqJson(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { identifier: process.env.SUPER_ADMIN_EMAIL, password: process.env.SUPER_ADMIN_PASSWORD, rememberMe: true }
    });
    assert.equal(ownerLogin.status, 200);
    assert.equal(ownerLogin.data.ok, true);
    const ownerToken = ownerLogin.data.token;

    // Reset pricing to clean default state for idempotent repeated runs
    await reqJson(baseUrl, '/api/saas/pricing/config', {
      method: 'POST',
      token: ownerToken,
      body: {
        plans: [
          { id: 'single_screen', annualPrice: 35000 },
          { id: 'two_screens', annualPrice: 60000 },
          { id: 'four_screens', annualPrice: null }
        ],
        gst: { enabled: false, ratePercent: 0, gstin: '' }
      }
    });

    // 2. Verify default centralized pricing: Single Screen 35000, Twin Multiplex 60000, Four Screens Contact for Pricing
    const pubPricing = await reqJson(baseUrl, '/api/saas/pricing');
    assert.equal(pubPricing.status, 200);
    const p1 = pubPricing.data.plans.find((p) => p.id === 'single_screen');
    const p2 = pubPricing.data.plans.find((p) => p.id === 'two_screens');
    const p4 = pubPricing.data.plans.find((p) => p.id === 'four_screens');
    assert.equal(p1.annualPrice, 35000);
    assert.equal(p2.annualPrice, 60000);
    assert.equal(p4.annualPrice, null);
    assert.equal(p4.contactForPricing, true);

    // 3. Four Screens checkout blocked until Owner configures price > 60000
    const uniq = Date.now().toString(36);
    const blockedFour = await reqJson(baseUrl, '/api/saas/register-application', {
      method: 'POST',
      body: {
        companyName: `Four Blocked ${uniq}`,
        phone: '9876500001',
        businessEmail: `four_${uniq}@test.in`,
        loginEmail: `four_${uniq}@test.in`,
        adminUsername: `four_${uniq}`,
        password: 'Password@123',
        planId: 'four_screens'
      }
    });
    assert.equal(blockedFour.status, 400);
    assert.equal(blockedFour.data.contactForPricing, true);

    // Owner configures Four Screens price <= 60000 -> rejected; > 60000 -> accepted
    const badCfg = await reqJson(baseUrl, '/api/saas/pricing/config', {
      method: 'POST',
      token: ownerToken,
      body: { plans: [{ id: 'four_screens', annualPrice: 60000 }] }
    });
    assert.equal(badCfg.status, 400);

    const goodCfg = await reqJson(baseUrl, '/api/saas/pricing/config', {
      method: 'POST',
      token: ownerToken,
      body: { plans: [{ id: 'four_screens', annualPrice: 95000 }] }
    });
    assert.equal(goodCfg.status, 200);
    assert.equal(goodCfg.data.config.plans.find((p) => p.id === 'four_screens').annualPrice, 95000);

    // 4. Configure Business Payment Settings
    const payCfg = await reqJson(baseUrl, '/api/saas/payment-settings', {
      method: 'POST',
      token: ownerToken,
      body: {
        upiId: 'arteyssa@okaxis',
        accountHolderName: 'Arteyssa IT Solutions',
        bankName: 'HDFC Bank',
        accountNumber: '123456789012',
        ifscCode: 'HDFC0001234',
        branch: 'Ahmedabad'
      }
    });
    assert.equal(payCfg.status, 200);

    // 5. Register pending Single Screen (₹35,000/yr) -> ERP must NOT activate automatically
    const reg1 = await reqJson(baseUrl, '/api/saas/register-application', {
      method: 'POST',
      body: {
        companyName: `Single Cinema ${uniq}`,
        phone: '9876500002',
        businessEmail: `single_${uniq}@test.in`,
        loginEmail: `single_${uniq}@test.in`,
        adminUsername: `single_${uniq}`,
        password: 'Password@123',
        planId: 'single_screen'
      }
    });
    assert.equal(reg1.status, 200);
    assert.equal(reg1.data.quote.finalPayableAmount, 35000);
    const payId1 = reg1.data.paymentId;

    // Tampered amount rejected
    const tamperPay = await reqJson(baseUrl, '/api/saas/payments/submit', {
      method: 'POST',
      body: { paymentId: payId1, paymentMethod: 'UPI', transactionRef: `UTR${uniq}1`, amount: 1 }
    });
    assert.equal(tamperPay.status, 400);

    // Invalid receipt rejected
    const badReceipt = await reqJson(baseUrl, '/api/saas/payments/submit', {
      method: 'POST',
      body: { paymentId: payId1, paymentMethod: 'UPI', transactionRef: `UTR${uniq}1`, receiptDataUrl: 'data:text/html;base64,PGh0bWw+' }
    });
    assert.equal(badReceipt.status, 400);

    // Valid UPI submission with source identification (payerName + payerUpiId)
    const upiSub = await reqJson(baseUrl, '/api/saas/payments/submit', {
      method: 'POST',
      body: { paymentId: payId1, paymentMethod: 'UPI', transactionRef: `UTR${uniq}1`, payerName: 'Ramesh Shah', payerUpiId: 'ramesh@okaxis' }
    });
    assert.equal(upiSub.status, 200);
    assert.equal(upiSub.data.payment.status, 'Pending Verification');
    assert.equal(upiSub.data.payment.sourceDetails.payerName, 'Ramesh Shah');
    assert.equal(upiSub.data.payment.sourceDetails.payerUpiId, 'ramesh@okaxis');
    assert.equal(upiSub.data.payment.sourceDetails.receivingUpiId, 'arteyssa@okaxis');

    // Reconciliation summary & bank statement matching (Owner only)
    const reconBefore = await reqJson(baseUrl, `/api/saas/payments/reconciliation?utr=UTR${uniq}1`, { token: ownerToken });
    assert.equal(reconBefore.status, 200);
    assert.equal(reconBefore.data.summary.unmatchedCount, 1);

    const stmtMatch = await reqJson(baseUrl, '/api/saas/payments/match-statement', {
      method: 'POST',
      token: ownerToken,
      body: { paymentId: payId1, statementRef: `STMT-${uniq}` }
    });
    assert.equal(stmtMatch.status, 200);
    assert.equal(stmtMatch.data.payment.reconciliation.matched, true);

    const reconAfter = await reqJson(baseUrl, `/api/saas/payments/reconciliation?utr=UTR${uniq}1`, { token: ownerToken });
    assert.equal(reconAfter.status, 200);
    assert.equal(reconAfter.data.summary.unmatchedCount, 0);

    // Anonymous access to Owner payments blocked (401)
    const anonPay = await reqJson(baseUrl, '/api/saas/payments');
    assert.equal(anonPay.status, 401);

    // 6. Owner approves payment -> activates subscription + creates Invoice/E-Bill
    const approve1 = await reqJson(baseUrl, '/api/saas/payments/approve', {
      method: 'POST',
      token: ownerToken,
      body: { paymentId: payId1 }
    });
    assert.equal(approve1.status, 200);
    assert.ok(approve1.data.invoiceNumber);

    // Duplicate approval blocked (409)
    const dupApprove = await reqJson(baseUrl, '/api/saas/payments/approve', {
      method: 'POST',
      token: ownerToken,
      body: { paymentId: payId1 }
    });
    assert.equal(dupApprove.status, 409);

    // Client login now works and client cannot approve own payment (403)
    const clientLogin = await reqJson(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { identifier: `single_${uniq}@test.in`, password: 'Password@123' }
    });
    assert.equal(clientLogin.status, 200);
    const clientOwnApprove = await reqJson(baseUrl, '/api/saas/payments/approve', {
      method: 'POST',
      token: clientLogin.data.token,
      body: { paymentId: payId1 }
    });
    assert.equal(clientOwnApprove.status, 403);

    // 1-screen plan enforcement: max 1 screen total, 2nd screen & 2nd branch blocked (403)
    const scList1 = await reqJson(baseUrl, '/api/client/screens', { token: clientLogin.data.token });
    assert.equal(scList1.status, 200);
    assert.equal(scList1.data.entitlement.maxScreens, 1);
    if ((scList1.data.screens || []).length === 0) {
      const scr1 = await reqJson(baseUrl, '/api/client/screens', {
        method: 'POST',
        token: clientLogin.data.token,
        body: { name: 'Screen 1', screenNumber: 1, totalCapacity: 100 }
      });
      assert.equal(scr1.status, 200);
    }
    const scr2Blocked = await reqJson(baseUrl, '/api/client/screens', {
      method: 'POST',
      token: clientLogin.data.token,
      body: { name: 'Screen 2', screenNumber: 2, totalCapacity: 100 }
    });
    assert.equal(scr2Blocked.status, 403);
    assert.equal(scr2Blocked.data.code, 'SCREEN_LIMIT_EXCEEDED');
    const br2Blocked = await reqJson(baseUrl, '/api/client/branch/add', {
      method: 'POST',
      token: clientLogin.data.token,
      body: { name: 'Second Branch', city: 'Surat', screensCount: 1 }
    });
    assert.equal(br2Blocked.status, 403);
    assert.equal(br2Blocked.data.code, 'SCREEN_LIMIT_EXCEEDED');

    // 7. Two-screen ₹60,000 + Cash Pending Collection + Confirm Cash
    const reg2 = await reqJson(baseUrl, '/api/saas/register-application', {
      method: 'POST',
      body: {
        companyName: `Twin Cinema ${uniq}`,
        phone: '9876500003',
        businessEmail: `twin_${uniq}@test.in`,
        loginEmail: `twin_${uniq}@test.in`,
        adminUsername: `twin_${uniq}`,
        password: 'Password@123',
        planId: 'two_screens'
      }
    });
    assert.equal(reg2.status, 200);
    assert.equal(reg2.data.quote.finalPayableAmount, 60000);

    const cashSub = await reqJson(baseUrl, '/api/saas/payments/submit', {
      method: 'POST',
      body: { paymentId: reg2.data.paymentId, paymentMethod: 'CASH' }
    });
    assert.equal(cashSub.status, 200);
    assert.equal(cashSub.data.payment.status, 'Pending Collection');

    const cashConfirm = await reqJson(baseUrl, '/api/saas/payments/confirm-cash', {
      method: 'POST',
      token: ownerToken,
      body: { paymentId: reg2.data.paymentId }
    });
    assert.equal(cashConfirm.status, 200);

    // 2-screen plan enforcement: allows 2 screens, blocks 3rd screen (403)
    const twinLogin = await reqJson(baseUrl, '/api/auth/login', {
      method: 'POST',
      body: { identifier: `twin_${uniq}@test.in`, password: 'Password@123' }
    });
    assert.equal(twinLogin.status, 200);
    const scList2 = await reqJson(baseUrl, '/api/client/screens', { token: twinLogin.data.token });
    assert.equal(scList2.status, 200);
    assert.equal(scList2.data.entitlement.maxScreens, 2);
    let curCount = (scList2.data.screens || []).length;
    while (curCount < 2) {
      const addS = await reqJson(baseUrl, '/api/client/screens', {
        method: 'POST',
        token: twinLogin.data.token,
        body: { name: `Screen ${curCount + 1}`, screenNumber: curCount + 1, totalCapacity: 100 }
      });
      assert.equal(addS.status, 200);
      curCount += 1;
    }
    const scr3Blocked = await reqJson(baseUrl, '/api/client/screens', {
      method: 'POST',
      token: twinLogin.data.token,
      body: { name: 'Screen 3', screenNumber: 3, totalCapacity: 100 }
    });
    assert.equal(scr3Blocked.status, 403);
    assert.equal(scr3Blocked.data.code, 'SCREEN_LIMIT_EXCEEDED');

    // 8. Unified Demo Requests (Website + Login Modal) + Rep Conflict Prevention
    const webDemo = await reqJson(baseUrl, '/api/saas/demo-requests', {
      method: 'POST',
      body: {
        source: 'website',
        ownerName: 'Ramesh',
        cinemaName: `Web Cinema ${uniq}`,
        email: `demo1_${uniq}@test.in`,
        phone: `99911${uniq.slice(-5)}`,
        cityState: 'Ahmedabad, Gujarat',
        preferredDate: '2026-12-28',
        preferredTime: '11:00'
      }
    });
    assert.equal(webDemo.status, 200);

    const modalDemo = await reqJson(baseUrl, '/api/saas/demo-requests', {
      method: 'POST',
      body: {
        source: 'login_modal',
        contactName: 'Suresh',
        cinemaName: `Modal Cinema ${uniq}`,
        phone: `99922${uniq.slice(-5)}`,
        city: 'Surat'
      }
    });
    assert.equal(modalDemo.status, 200);

    const confirm1 = await reqJson(baseUrl, '/api/saas/demos/confirm', {
      method: 'POST',
      token: ownerToken,
      body: {
        requestId: webDemo.data.requestId,
        confirmedDate: '2026-12-29',
        confirmedTime: '11:00',
        durationMin: 30,
        assignedRep: `RepA_${uniq}`
      }
    });
    assert.equal(confirm1.status, 200);

    // Overlapping appointment for same rep blocked (409)
    const conflict2 = await reqJson(baseUrl, '/api/saas/demos/confirm', {
      method: 'POST',
      token: ownerToken,
      body: {
        requestId: modalDemo.data.requestId,
        confirmedDate: '2026-12-29',
        confirmedTime: '11:15',
        durationMin: 15,
        assignedRep: `RepA_${uniq}`
      }
    });
    assert.equal(conflict2.status, 409);

    // 9. Controlled Free Trial Grant, Extend & Revoke + Cancellation Requests RBAC
    const trialGrant = await reqJson(baseUrl, '/api/saas/trials', {
      method: 'POST',
      token: ownerToken,
      body: { companyId: reg1.data.companyId, days: 7, screenLimit: 2 }
    });
    assert.equal(trialGrant.status, 200);
    const trialExtend = await reqJson(baseUrl, '/api/saas/trials/extend', {
      method: 'POST',
      token: ownerToken,
      body: { trialId: trialGrant.data.trial.trialId, extraDays: 7 }
    });
    assert.equal(trialExtend.status, 200);
    assert.equal(trialExtend.data.trial.days, 14);
    const trialRevoke = await reqJson(baseUrl, '/api/saas/trials/revoke', {
      method: 'POST',
      token: ownerToken,
      body: { trialId: trialGrant.data.trial.trialId }
    });
    assert.equal(trialRevoke.status, 200);

    const cancelAnon = await reqJson(baseUrl, '/api/saas/cancellation-requests');
    assert.equal(cancelAnon.status, 401);
    const cancelClient = await reqJson(baseUrl, '/api/saas/cancellation-requests', { token: clientLogin.data.token });
    assert.equal(cancelClient.status, 403);
    const cancelOwner = await reqJson(baseUrl, '/api/saas/cancellation-requests', { token: ownerToken });
    assert.equal(cancelOwner.status, 200);
    assert.ok(Array.isArray(cancelOwner.data.requests));
  } finally {
    server.close();
    try {
      fs.rmSync(isolatedDataDir, { recursive: true, force: true });
    } catch (_) {}
  }
});
