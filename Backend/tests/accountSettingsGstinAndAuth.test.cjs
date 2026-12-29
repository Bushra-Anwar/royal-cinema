'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rc-acct-gstin-test-'));
process.env.ROYAL_CINEMA_DATA_DIR = tmpDir;
process.env.RC_DISABLE_DEMO_SEED = '1';
process.env.NODE_ENV = 'test';
process.env.APP_SECRET_KEY = process.env.APP_SECRET_KEY || 'test-secret-key-for-acct-gstin';

const db = require('../backend/database/db');
const { handleApiRequest } = require('../backend/routes/apiRouter');
const tokenService = require('../backend/services/tokenService');
const passwordService = require('../backend/services/passwordService');
const authService = require('../backend/services/authService');
const roleRbacService = require('../backend/services/roleRbacService');

const runId = Date.now().toString(36);
const CMP_ID = `cmp_gst_${runId}`;
const CMP_OTHER = `cmp_gst_oth_${runId}`;
const BR_ID = `br_gst_${runId}`;

let server;
let baseUrl;

function request(method, reqPath, { body, token } = {}) {
  return new Promise((resolve, reject) => {
    const url = new URL(reqPath, baseUrl);
    const payload = body !== undefined ? JSON.stringify(body) : null;
    const req = http.request({
      hostname: url.hostname,
      port: url.port,
      path: url.pathname + url.search,
      method,
      headers: {
        ...(payload ? { 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(payload) } : {}),
        ...(token ? { Authorization: `Bearer ${token}` } : {})
      }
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
  const { salt, hash } = await passwordService.hashPassword('Pass@1234');
  const companies = (db.getCompanies() || []).filter(c => c && !String(c.id).startsWith('cmp_gst_'));
  companies.push(
    {
      id: CMP_ID,
      name: 'Original Cinema',
      adminEmail: `  Admin_${runId}@Test.IN `,
      adminUsername: `mgr_${runId}`,
      adminSalt: salt,
      adminHash: hash,
      status: 'active',
      subscription: { status: 'Active', screenLimit: 2 },
      branches: [{ id: BR_ID, name: 'Main Branch' }]
    },
    {
      id: CMP_OTHER,
      name: 'Other Cinema',
      status: 'active',
      subscription: { status: 'Active', screenLimit: 1 },
      branches: []
    }
  );
  db.saveCompanies(companies);
  await db.flushWrites();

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
  try {
    db.saveCompanies((db.getCompanies() || []).filter(c => c && c.id !== CMP_ID && c.id !== CMP_OTHER));
    await db.flushWrites();
  } catch (_) {}
  if (server) await new Promise((resolve) => server.close(resolve));
  try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (_) {}
});

test('Account Settings GSTIN persistence, DCR reflection, Bearer auth, and trimmed email login', async () => {
  // 1. Login with trimmed/lowercase email matching stored padded email
  const authRes = await authService.authenticateUser(`admin_${runId}@test.in`, 'Pass@1234');
  assert.equal(authRes.ok, true);
  assert.equal(authRes.user.companyId, CMP_ID);

  const { token } = tokenService.signSessionToken({
    userId: `usr_${runId}`,
    username: `mgr_${runId}`,
    name: 'Test Manager',
    role: roleRbacService.ROLES.MANAGER,
    companyId: CMP_ID,
    branchId: BR_ID
  });

  // 2. Reject invalid GSTIN
  const badGst = await request('POST', '/api/client/account-settings', {
    token,
    body: { gstin: 'BAD_GSTIN' }
  });
  assert.equal(badGst.status, 400);

  // 3. Reject cross-tenant update
  const crossTenant = await request('POST', '/api/client/account-settings', {
    token,
    body: { companyId: CMP_OTHER, companyName: 'Hacked' }
  });
  assert.equal(crossTenant.status, 403);

  // 4. Save valid company & GSTIN settings
  const saveRes = await request('POST', '/api/client/account-settings', {
    token,
    body: {
      companyName: 'Arteyssa Multiplex Pvt Ltd',
      gstin: '24AABCU9603R1ZM',
      ownerName: 'Bushra Anwar',
      mobile: '9876543210',
      address: 'SG Highway, Ahmedabad',
      branchId: BR_ID
    }
  });
  assert.equal(saveRes.status, 200);
  assert.equal(saveRes.json.company.gstin, '24AABCU9603R1ZM');

  // 5. Verify portal-summary and DCR reflect saved GSTIN & company name
  const sumRes = await request('GET', '/api/client/portal-summary', { token });
  assert.equal(sumRes.status, 200);
  assert.equal(sumRes.json.company.gstin, '24AABCU9603R1ZM');
  assert.equal(sumRes.json.company.name, 'Arteyssa Multiplex Pvt Ltd');

  const dcrRes = await request('GET', '/api/reports/distributor-collection', { token });
  assert.equal(dcrRes.status, 200);
  assert.equal(dcrRes.json.report?.header?.gstin, '24AABCU9603R1ZM');
});
