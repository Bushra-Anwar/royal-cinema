'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rc-bo-filter-test-'));
process.env.ROYAL_CINEMA_DATA_DIR = tmpDir;
process.env.RC_DISABLE_DEMO_SEED = '1';
process.env.NODE_ENV = 'test';
process.env.APP_SECRET_KEY = process.env.APP_SECRET_KEY || 'test-secret-key-for-bo-report-filtering';

const db = require('../backend/database/db');
const { handleApiRequest } = require('../backend/routes/apiRouter');
const tokenService = require('../backend/services/tokenService');
const roleRbacService = require('../backend/services/roleRbacService');

const runId = Date.now().toString(36);
const CMP_A = `cmp_flt_a_${runId}`;
const CMP_B = `cmp_flt_b_${runId}`;
const BR_A1 = `br_flt_a1_${runId}`;
const BR_A2 = `br_flt_a2_${runId}`;
const BR_B1 = `br_flt_b1_${runId}`;
const SCR_1 = `scr_flt_1_${runId}`;
const SCR_2 = `scr_flt_2_${runId}`;

let server;
let baseUrl;

function request(method, reqPath, { cookie } = {}) {
  return new Promise((resolve, reject) => {
    const url = new URL(reqPath, baseUrl);
    const req = http.request({
      hostname: url.hostname,
      port: url.port,
      path: url.pathname + url.search,
      method,
      headers: cookie ? { Cookie: cookie } : {}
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
    req.end();
  });
}

function makeCookie(user) {
  const { token } = tokenService.signSessionToken({ ...user, userId: user.userId || user.id });
  return `rc_session=${token}`;
}

test.before(async () => {
  await db.initStorage();

  const companies = (db.getCompanies() || []).filter(c => c && !String(c.id).startsWith('cmp_flt_'));
  companies.push(
    {
      id: CMP_A,
      name: 'Filter Alpha Cinemas',
      subscription: { status: 'Active', screenLimit: 4 },
      branches: [{ id: BR_A1, name: 'Main Branch' }, { id: BR_A2, name: 'West Branch' }]
    },
    {
      id: CMP_B,
      name: 'Filter Beta Cinemas',
      subscription: { status: 'Active', screenLimit: 2 },
      branches: [{ id: BR_B1, name: 'Beta Branch' }]
    }
  );
  db.saveCompanies(companies);

  const screens = (db.getCinemaScreens() || []).filter(s => s && !String(s.companyId).startsWith('cmp_flt_'));
  screens.push(
    { id: SCR_1, companyId: CMP_A, branchId: BR_A1, name: 'Screen 1', status: 'ACTIVE' },
    { id: SCR_2, companyId: CMP_A, branchId: BR_A1, name: 'Screen 2', status: 'ACTIVE' }
  );
  db.saveCinemaScreens(screens);

  const bookings = (db.getBookings() || []).filter(b => b && !String(b.companyId).startsWith('cmp_flt_'));
  bookings.push(
    {
      id: `bk_1_${runId}`,
      bookingReference: `RCFLT1_${runId}`,
      companyId: CMP_A,
      branchId: BR_A1,
      screenId: SCR_1,
      screenName: 'Screen 1',
      movieTitle: 'Adventure',
      showtime: '03:00 PM',
      seats: ['A7', 'B9'],
      seatClassSummary: 'GOLD',
      customerName: 'Rohan Sharma',
      paymentMethod: 'CASH',
      status: 'confirmed',
      totalAmount: 861.40,
      confirmedAt: '2026-12-29T11:49:00.000Z' // 2026-12-29 17:19 IST
    },
    {
      id: `bk_2_${runId}`,
      bookingReference: `RCFLT2_${runId}`,
      companyId: CMP_A,
      branchId: BR_A1,
      screenId: SCR_2,
      screenName: 'Screen 2',
      movieTitle: 'King',
      showtime: '07:00 PM',
      seats: ['C1'],
      seatClassSummary: 'SILVER',
      customerName: 'Priya Patel',
      paymentMethod: 'UPI',
      status: 'confirmed',
      totalAmount: 400.00,
      confirmedAt: '2026-12-28T13:30:00.000Z' // 2026-12-28 19:00 IST
    },
    {
      id: `bk_3_${runId}`,
      bookingReference: `RCFLT3_${runId}`,
      companyId: CMP_A,
      branchId: BR_A1,
      screenId: SCR_1,
      screenName: 'Screen 1',
      movieTitle: 'Adventure',
      showtime: '03:00 PM',
      seats: ['D1'],
      seatClassSummary: 'GOLD',
      customerName: 'Cancelled Guest',
      paymentMethod: 'CASH',
      status: 'cancelled',
      totalAmount: 300.00,
      cancelledAt: '2026-12-29T10:00:00.000Z'
    },
    {
      id: `bk_other_cmp_${runId}`,
      bookingReference: `RCFLTB_${runId}`,
      companyId: CMP_B,
      branchId: BR_B1,
      screenId: SCR_1,
      screenName: 'Screen 1',
      movieTitle: 'Other Tenant Film',
      paymentMethod: 'CASH',
      status: 'confirmed',
      totalAmount: 9999.00,
      confirmedAt: '2026-12-29T11:00:00.000Z'
    }
  );
  db.saveBookings(bookings);

  const foodOrders = (db.getFoodOrders() || []).filter(o => o && !String(o.companyId).startsWith('cmp_flt_'));
  foodOrders.push(
    {
      id: `fo_1_${runId}`,
      kotNumber: `KOT-1051-${runId}`,
      companyId: CMP_A,
      branchId: BR_A1,
      screenId: SCR_1,
      screenName: 'Screen 1',
      customerName: 'Walk-in Guest',
      paymentMethod: 'Cash',
      paymentStatus: 'PAID',
      kdsStatus: 'DELIVERED',
      totalAmount: 399.00,
      items: [{ name: 'Blockbuster Combo 1', qty: 1, price: 399 }],
      createdAt: '2026-12-23T16:25:00.000Z' // 2026-12-23 21:55 IST
    },
    {
      id: `fo_2_${runId}`,
      kotNumber: `KOT-1052-${runId}`,
      companyId: CMP_A,
      branchId: BR_A1,
      screenId: SCR_2,
      screenName: 'Screen 2',
      customerName: 'Amit Verma',
      paymentMethod: 'Card',
      paymentStatus: 'PAID',
      kdsStatus: 'DELIVERED',
      totalAmount: 250.00,
      items: [{ name: 'Tub Butter Popcorn', qty: 1, price: 250 }],
      createdAt: '2026-12-29T12:00:00.000Z' // 2026-12-29 17:30 IST
    }
  );
  db.saveFoodOrders(foodOrders);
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
    const isTestCmp = (id) => id === CMP_A || id === CMP_B;
    db.saveCompanies((db.getCompanies() || []).filter(c => c && !isTestCmp(c.id)));
    db.saveCinemaScreens((db.getCinemaScreens() || []).filter(s => s && !isTestCmp(s.companyId)));
    db.saveBookings((db.getBookings() || []).filter(b => b && !isTestCmp(b.companyId)));
    db.saveFoodOrders((db.getFoodOrders() || []).filter(o => o && !isTestCmp(o.companyId)));
    await db.flushWrites();
  } catch (_) {}
  if (server) await new Promise((resolve) => server.close(resolve));
  try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (_) {}
});

test('12-Scenario Box Office Report Server-Side Filtering, Totals, Exports & Tenant Isolation', async () => {
  const mgrCookie = makeCookie({
    id: `mgr_${runId}`,
    username: 'mgr_flt',
    name: 'Filter Manager',
    role: roleRbacService.ROLES.MANAGER,
    companyId: CMP_A,
    branchId: BR_A1
  });

  // 1. All transactions
  const rAll = await request('GET', '/api/reports/boxoffice-revenue', { cookie: mgrCookie });
  assert.equal(rAll.status, 200);
  assert.equal(rAll.json.summary.ticketRevenue, 1261.40);
  assert.equal(rAll.json.summary.foodRevenue, 649.00);
  assert.equal(rAll.json.summary.grossRevenue, 1910.40);
  assert.equal(rAll.json.summary.cashCollected, 1260.40);
  assert.equal(rAll.json.summary.digitalCollected, 650.00);
  assert.equal(rAll.json.totalRecords, 4);

  // 2. One-day IST date filter (2026-12-29)
  const rOneDay = await request('GET', '/api/reports/boxoffice-revenue?dateFrom=2026-12-29&dateTo=2026-12-29', { cookie: mgrCookie });
  assert.equal(rOneDay.status, 200);
  assert.equal(rOneDay.json.summary.ticketRevenue, 861.40);
  assert.equal(rOneDay.json.summary.foodRevenue, 250.00);
  assert.equal(rOneDay.json.summary.grossRevenue, 1111.40);
  assert.equal(rOneDay.json.totalRecords, 2);

  // 3. Custom date range (2026-12-28 to 2026-12-29)
  const rRange = await request('GET', '/api/reports/boxoffice-revenue?dateFrom=2026-12-28&dateTo=2026-12-29', { cookie: mgrCookie });
  assert.equal(rRange.status, 200);
  assert.equal(rRange.json.summary.grossRevenue, 1511.40);
  assert.equal(rRange.json.totalRecords, 3);

  // 4. Screen 1 only
  const rScr1 = await request('GET', `/api/reports/boxoffice-revenue?screenId=${SCR_1}`, { cookie: mgrCookie });
  assert.equal(rScr1.status, 200);
  assert.equal(rScr1.json.summary.ticketRevenue, 861.40);
  assert.equal(rScr1.json.summary.foodRevenue, 399.00);
  assert.equal(rScr1.json.totalRecords, 2);

  // 5. One movie only (Adventure)
  const rMovie = await request('GET', '/api/reports/boxoffice-revenue?movie=Adventure', { cookie: mgrCookie });
  assert.equal(rMovie.status, 200);
  assert.equal(rMovie.json.summary.ticketRevenue, 861.40);
  assert.equal(rMovie.json.summary.foodRevenue, 0);
  assert.equal(rMovie.json.totalRecords, 1);

  // 6. Ticket transactions only
  const rTicketOnly = await request('GET', '/api/reports/boxoffice-revenue?transactionType=TICKET', { cookie: mgrCookie });
  assert.equal(rTicketOnly.status, 200);
  assert.equal(rTicketOnly.json.summary.ticketRevenue, 1261.40);
  assert.equal(rTicketOnly.json.summary.foodRevenue, 0);
  assert.equal(rTicketOnly.json.totalRecords, 2);

  // 7. Food transactions only
  const rFoodOnly = await request('GET', '/api/reports/boxoffice-revenue?transactionType=FOOD', { cookie: mgrCookie });
  assert.equal(rFoodOnly.status, 200);
  assert.equal(rFoodOnly.json.summary.ticketRevenue, 0);
  assert.equal(rFoodOnly.json.summary.foodRevenue, 649.00);
  assert.equal(rFoodOnly.json.totalRecords, 2);

  // 8. Cash only
  const rCash = await request('GET', '/api/reports/boxoffice-revenue?paymentMode=CASH', { cookie: mgrCookie });
  assert.equal(rCash.status, 200);
  assert.equal(rCash.json.summary.grossRevenue, 1260.40);
  assert.equal(rCash.json.summary.digitalCollected, 0);

  // 9. Digital only
  const rDigital = await request('GET', '/api/reports/boxoffice-revenue?paymentMode=DIGITAL', { cookie: mgrCookie });
  assert.equal(rDigital.status, 200);
  assert.equal(rDigital.json.summary.grossRevenue, 650.00);
  assert.equal(rDigital.json.summary.cashCollected, 0);

  // 10. Combined date + screen + payment + search
  const rCombined = await request('GET', `/api/reports/boxoffice-revenue?dateFrom=2026-12-29&dateTo=2026-12-29&screenId=${SCR_1}&paymentMode=CASH&search=RCFLT1_${runId}`, { cookie: mgrCookie });
  assert.equal(rCombined.status, 200);
  assert.equal(rCombined.json.totalRecords, 1);
  assert.equal(rCombined.json.summary.grossRevenue, 861.40);

  // 11. Pagination + empty search state
  const rPaged = await request('GET', '/api/reports/boxoffice-revenue?page=1&limit=2', { cookie: mgrCookie });
  assert.equal(rPaged.status, 200);
  assert.equal(rPaged.json.transactions.length, 2);
  assert.equal(rPaged.json.totalPages, 2);
  const rEmpty = await request('GET', '/api/reports/boxoffice-revenue?search=NO_SUCH_BOOKING_XYZ', { cookie: mgrCookie });
  assert.equal(rEmpty.status, 200);
  assert.equal(rEmpty.json.totalRecords, 0);
  assert.equal(rEmpty.json.summary.grossRevenue, 0);

  // 12. Tenant isolation (Company A is blocked with 403 if spoofing CMP_B, and rAll never includes CMP_B's 9999 booking)
  const rSpoof = await request('GET', `/api/reports/boxoffice-revenue?companyId=${CMP_B}`, { cookie: mgrCookie });
  assert.equal(rSpoof.status, 403);
  assert.equal(rAll.json.summary.companyId, CMP_A);
  assert.equal(rAll.json.summary.grossRevenue, 1910.40);
});
