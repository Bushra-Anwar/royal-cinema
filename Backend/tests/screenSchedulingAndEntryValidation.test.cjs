'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const http = require('node:http');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rc-screen-entry-test-'));
process.env.ROYAL_CINEMA_DATA_DIR = tmpDir;
process.env.RC_DISABLE_DEMO_SEED = '1';
process.env.NODE_ENV = 'test';
process.env.APP_SECRET_KEY = process.env.APP_SECRET_KEY || 'test-secret-key-for-screen-entry-tests';

const db = require('../backend/database/db');
const { handleApiRequest } = require('../backend/routes/apiRouter');
const tokenService = require('../backend/services/tokenService');
const roleRbacService = require('../backend/services/roleRbacService');

let server;
let baseUrl;

function request(method, reqPath, { body, cookie } = {}) {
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
        ...(cookie ? { Cookie: cookie } : {})
      }
    }, (res) => {
      let raw = '';
      res.on('data', (chunk) => { raw += chunk; });
      res.on('end', () => {
        let json = {};
        try { json = JSON.parse(raw || '{}'); } catch (_) {}
        resolve({ status: res.statusCode, json, raw });
      });
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

function makeSessionCookie(user) {
  const { token } = tokenService.signSessionToken({ ...user, userId: user.userId || user.id });
  return `rc_session=${token}`;
}

const runId = Date.now().toString(36);
const CMP_A = `cmp_alpha_${runId}`;
const CMP_B = `cmp_beta_${runId}`;
const BR_A1 = `br_alpha_1_${runId}`;
const BR_A2 = `br_alpha_2_${runId}`;
const BR_B1 = `br_beta_1_${runId}`;
const SCR_A1 = `scr_a1_${runId}`;
const SCR_A2 = `scr_a2_${runId}`;
const SCR_B1 = `scr_b1_${runId}`;

test.before(async () => {
  await db.initStorage();
  const companies = (db.getCompanies() || []).filter(c => c && !String(c.id).startsWith('cmp_alpha_') && !String(c.id).startsWith('cmp_beta_'));
  companies.push(
    {
      id: CMP_A,
      name: 'Alpha Cinemas',
      companyName: 'Alpha Cinemas',
      subscription: { status: 'Active', screenLimit: 4 },
      branches: [
        { id: BR_A1, name: 'Alpha Main', branchName: 'Alpha Main' },
        { id: BR_A2, name: 'Alpha West', branchName: 'Alpha West' }
      ]
    },
    {
      id: CMP_B,
      name: 'Beta Multiplex',
      companyName: 'Beta Multiplex',
      subscription: { status: 'Active', screenLimit: 2 },
      branches: [
        { id: BR_B1, name: 'Beta Central', branchName: 'Beta Central' }
      ]
    }
  );
  db.saveCompanies(companies);

  const screens = (db.getCinemaScreens() || []).filter(s => s && !String(s.companyId).startsWith('cmp_alpha_') && !String(s.companyId).startsWith('cmp_beta_'));
  screens.push(
    {
      id: SCR_A1,
      companyId: CMP_A,
      branchId: BR_A1,
      name: 'Screen 1',
      status: 'ACTIVE',
      layout: {
        rows: [
          { row: 'G', category: 'GOLD', blocks: { left: [], middle: [{ seatNumber: '5', seatLabel: 'G5', category: 'GOLD', status: 'AVAILABLE' }, { seatNumber: '6', seatLabel: 'G6', category: 'GOLD', status: 'AVAILABLE' }], right: [] } },
          { row: 'S', category: 'SILVER', blocks: { left: [], middle: [{ seatNumber: '1', seatLabel: 'S1', category: 'SILVER', status: 'AVAILABLE' }], right: [] } }
        ]
      }
    },
    {
      id: SCR_A2,
      companyId: CMP_A,
      branchId: BR_A1,
      name: 'Screen 2',
      status: 'ACTIVE',
      layout: { rows: [{ row: 'G', category: 'GOLD', blocks: { left: [], middle: [{ seatNumber: '5', seatLabel: 'G5', category: 'GOLD', status: 'AVAILABLE' }], right: [] } }] }
    },
    {
      id: SCR_B1,
      companyId: CMP_B,
      branchId: BR_B1,
      name: 'Screen 1',
      status: 'ACTIVE',
      layout: { rows: [{ row: 'A', category: 'PLATINUM', blocks: { left: [], middle: [{ seatNumber: '1', seatLabel: 'A1', category: 'PLATINUM', status: 'AVAILABLE' }], right: [] } }] }
    }
  );
  db.saveCinemaScreens(screens);
  await db.flushWrites();

  server = http.createServer((req, res) => {
    handleApiRequest(req, res).catch((err) => {
      res.statusCode = 500;
      res.end(JSON.stringify({ ok: false, error: err.message }));
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

test.after(async () => {
  try {
    const isTestCmp = (id) => id === CMP_A || id === CMP_B;
    if (db.getCompanies && db.saveCompanies) {
      db.saveCompanies((db.getCompanies() || []).filter(c => c && !isTestCmp(c.id)));
    }
    if (db.getCinemaScreens && db.saveCinemaScreens) {
      db.saveCinemaScreens((db.getCinemaScreens() || []).filter(s => s && !isTestCmp(s.companyId)));
    }
    if (db.getMovieSchedules && db.saveMovieSchedules) {
      db.saveMovieSchedules((db.getMovieSchedules() || []).filter(s => s && !isTestCmp(s.companyId)));
    }
    if (db.getBookings && db.saveBookings) {
      db.saveBookings((db.getBookings() || []).filter(b => b && !isTestCmp(b.companyId)));
    }
    await db.flushWrites();
  } catch (_) {}
  if (server) await new Promise((resolve) => server.close(resolve));
  try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch (_) {}
});

test('12-Scenario Screen-Wise Scheduling, Ticket Screen Info, and Atomic Entry Validation', async () => {
  const managerAlphaCookie = makeSessionCookie({
    id: 'usr_mgr_a',
    username: 'mgr_alpha',
    name: 'Alpha Manager',
    role: roleRbacService.ROLES.MANAGER,
    companyId: CMP_A,
    branchId: BR_A1
  });
  const cashierAlphaCookie = makeSessionCookie({
    id: 'usr_csh_a',
    username: 'cashier_alpha',
    name: 'Alpha Gate Staff',
    role: roleRbacService.ROLES.CASHIER,
    companyId: CMP_A,
    branchId: BR_A1
  });
  const managerBetaCookie = makeSessionCookie({
    id: 'usr_mgr_b',
    username: 'mgr_beta',
    name: 'Beta Manager',
    role: roleRbacService.ROLES.MANAGER,
    companyId: CMP_B,
    branchId: BR_B1
  });

  const showDate = new Date(Date.now() + 86400000).toISOString().slice(0, 10);

  // 1. Schedule Movie A on Screen 1 and Screen 2; reject overlap on same screen
  const sch1 = await request('POST', '/api/movies-erp/shows', {
    cookie: managerAlphaCookie,
    body: {
      companyId: CMP_A,
      branchId: BR_A1,
      screenId: SCR_A1,
      movieTitle: 'Movie A',
      showDate,
      showTime: '18:30',
      durationMinutes: 140,
      bufferMinutes: 20,
      status: 'SCHEDULED'
    }
  });
  assert.equal(sch1.status, 200, JSON.stringify(sch1.json));
  assert.equal(sch1.json.schedule.screenId, SCR_A1);
  assert.equal(sch1.json.schedule.screenName, 'Screen 1');

  const sch2 = await request('POST', '/api/movies-erp/shows', {
    cookie: managerAlphaCookie,
    body: {
      companyId: CMP_A,
      branchId: BR_A1,
      screenId: SCR_A2,
      movieTitle: 'Movie A',
      showDate,
      showTime: '18:30',
      durationMinutes: 140,
      bufferMinutes: 20,
      status: 'SCHEDULED'
    }
  });
  assert.equal(sch2.status, 200);
  assert.equal(sch2.json.schedule.screenId, SCR_A2);

  const overlap = await request('POST', '/api/movies-erp/shows', {
    cookie: managerAlphaCookie,
    body: {
      companyId: CMP_A,
      branchId: BR_A1,
      screenId: SCR_A1,
      movieTitle: 'Movie B',
      showDate,
      showTime: '19:00',
      durationMinutes: 120,
      bufferMinutes: 20,
      status: 'SCHEDULED'
    }
  });
  assert.equal(overlap.status, 409);

  // 2. Book Screen 1 ticket and verify screenId, screenName, seatClasses, ticketNumber
  const book1 = await request('POST', '/api/bookings/confirm', {
    cookie: cashierAlphaCookie,
    body: {
      companyId: CMP_A,
      branchId: BR_A1,
      screenId: SCR_A1,
      showId: sch1.json.schedule.id,
      movieTitle: 'Movie A',
      showDate,
      showtime: '06:30 PM',
      seats: ['G5'],
      paymentMethod: 'CASH',
      paymentStatus: 'PAID',
      ticketSubtotal: 250,
      totalAmount: 250
    }
  });
  assert.equal(book1.status, 200, JSON.stringify(book1.json));
  const bk1 = book1.json.booking;
  assert.equal(bk1.screenId, SCR_A1);
  assert.equal(bk1.screenName, 'Screen 1');
  assert.equal(bk1.seatClasses.G5, 'GOLD');
  assert.ok(bk1.ticketNumber.startsWith('TKT-'));

  // 3. Configure Screen 1 Gate, Screen 2 Gate, and Common Entrance Gate
  const g1 = await request('POST', '/api/tickets/gates', {
    cookie: managerAlphaCookie,
    body: { companyId: CMP_A, branchId: BR_A1, name: 'Screen 1 Gate', gateMode: 'AUDITORIUM', screenId: SCR_A1 }
  });
  assert.equal(g1.status, 200);
  const g2 = await request('POST', '/api/tickets/gates', {
    cookie: managerAlphaCookie,
    body: { companyId: CMP_A, branchId: BR_A1, name: 'Screen 2 Gate', gateMode: 'AUDITORIUM', screenId: SCR_A2 }
  });
  assert.equal(g2.status, 200);
  const gCommon = await request('POST', '/api/tickets/gates', {
    cookie: managerAlphaCookie,
    body: { companyId: CMP_A, branchId: BR_A1, name: 'Main Lobby Entrance', gateMode: 'COMMON_ENTRANCE' }
  });
  assert.equal(gCommon.status, 200);

  // 4. Scan Screen 1 ticket at Screen 2 Gate -> DENY WRONG_SCREEN
  const wrongScreenScan = await request('POST', '/api/tickets/validate-entry', {
    cookie: cashierAlphaCookie,
    body: { ticketCode: bk1.bookingReference, gateId: g2.json.gate.id }
  });
  assert.equal(wrongScreenScan.status, 403, JSON.stringify(wrongScreenScan.json));
  assert.equal(wrongScreenScan.json.status, 'WRONG_SCREEN');
  assert.match(wrongScreenScan.json.error, /Screen 1/i);

  // 4b. Scan Screen 1 ticket (06:30 PM) at Screen 1 Gate enforcing 09:30 PM showtime -> DENY WRONG_SHOWTIME
  const wrongTimeScan = await request('POST', '/api/tickets/validate-entry', {
    cookie: cashierAlphaCookie,
    body: { ticketCode: bk1.bookingReference, gateId: g1.json.gate.id, showTime: '09:30 PM' }
  });
  assert.equal(wrongTimeScan.status, 403);
  assert.equal(wrongTimeScan.json.status, 'WRONG_SHOWTIME');
  assert.match(wrongTimeScan.json.error, /Wrong Showtime/i);

  // 5. Scan Screen 1 ticket at Common Entrance -> PRECHECK_VALID (does not lock auditorium entry)
  const commonScan = await request('POST', '/api/tickets/validate-entry', {
    cookie: cashierAlphaCookie,
    body: { ticketCode: bk1.ticketNumber, gateId: gCommon.json.gate.id }
  });
  assert.equal(commonScan.status, 200);
  assert.equal(commonScan.json.status, 'PRECHECK_VALID');

  // 6. Scan Screen 1 ticket at Screen 1 Gate -> ALLOW
  const validScan = await request('POST', '/api/tickets/validate-entry', {
    cookie: cashierAlphaCookie,
    body: { ticketCode: bk1.bookingReference, gateId: g1.json.gate.id }
  });
  assert.equal(validScan.status, 200);
  assert.equal(validScan.json.status, 'VALID');

  // 7. Re-scan Screen 1 ticket at Screen 1 Gate -> DENY DUPLICATE
  const dupScan = await request('POST', '/api/tickets/validate-entry', {
    cookie: cashierAlphaCookie,
    body: { ticketCode: bk1.bookingReference, gateId: g1.json.gate.id }
  });
  assert.equal(dupScan.status, 409);
  assert.equal(dupScan.json.status, 'DUPLICATE');
  assert.match(dupScan.json.error, /Already Used/i);

  // 8. Manager exceptional re-entry override
  const cashierOverride = await request('POST', '/api/tickets/validate-entry', {
    cookie: cashierAlphaCookie,
    body: { ticketCode: bk1.bookingReference, gateId: g1.json.gate.id, override: true, overrideReason: 'Washroom' }
  });
  assert.equal(cashierOverride.status, 403);

  const mgrNoReason = await request('POST', '/api/tickets/validate-entry', {
    cookie: managerAlphaCookie,
    body: { ticketCode: bk1.bookingReference, gateId: g1.json.gate.id, override: true, overrideReason: '' }
  });
  assert.equal(mgrNoReason.status, 400);

  const mgrOverride = await request('POST', '/api/tickets/validate-entry', {
    cookie: managerAlphaCookie,
    body: { ticketCode: bk1.bookingReference, gateId: g1.json.gate.id, override: true, overrideReason: 'Guest stepped out for phone call' }
  });
  assert.equal(mgrOverride.status, 200);
  assert.equal(mgrOverride.json.status, 'OVERRIDE_VALID');

  // 9. Two simultaneous scans on a fresh ticket -> only 1 succeeds
  const book2 = await request('POST', '/api/bookings/confirm', {
    cookie: cashierAlphaCookie,
    body: {
      companyId: CMP_A,
      branchId: BR_A1,
      screenId: SCR_A1,
      showId: sch1.json.schedule.id,
      movieTitle: 'Movie A',
      showDate,
      showtime: '06:30 PM',
      seats: ['G6'],
      paymentMethod: 'UPI',
      paymentStatus: 'PAID',
      ticketSubtotal: 250,
      totalAmount: 250
    }
  });
  assert.equal(book2.status, 200, JSON.stringify(book2.json));
  const [race1, race2] = await Promise.all([
    request('POST', '/api/tickets/validate-entry', {
      cookie: cashierAlphaCookie,
      body: { ticketCode: book2.json.booking.bookingReference, gateId: g1.json.gate.id }
    }),
    request('POST', '/api/tickets/validate-entry', {
      cookie: cashierAlphaCookie,
      body: { ticketCode: book2.json.booking.bookingReference, gateId: g1.json.gate.id }
    })
  ]);
  const statuses = [race1.status, race2.status].sort((a, b) => a - b);
  assert.deepEqual(statuses, [200, 409]);

  // 10. Cancelled & Unpaid bookings -> DENIED
  const bookings = db.getBookings();
  bookings.push(
    {
      id: `bk_cancelled_${runId}`,
      bookingReference: `RCCANC_${runId}`,
      ticketNumber: `TKT-CANC-${runId}`,
      companyId: CMP_A,
      branchId: BR_A1,
      screenId: SCR_A1,
      screenName: 'Screen 1',
      movieTitle: 'Movie A',
      showDate,
      status: 'cancelled',
      paymentStatus: 'REFUNDED'
    },
    {
      id: `bk_unpaid_${runId}`,
      bookingReference: `RCUNPD_${runId}`,
      ticketNumber: `TKT-UNPD-${runId}`,
      companyId: CMP_A,
      branchId: BR_A1,
      screenId: SCR_A1,
      screenName: 'Screen 1',
      movieTitle: 'Movie A',
      showDate,
      status: 'pending',
      paymentStatus: 'UNPAID'
    },
    {
      id: `bk_other_branch_${runId}`,
      bookingReference: `RCBR2_${runId}`,
      ticketNumber: `TKT-BR2-${runId}`,
      companyId: CMP_A,
      branchId: BR_A2,
      branchName: 'Alpha West',
      screenId: SCR_A1,
      screenName: 'Screen 1',
      movieTitle: 'Movie A',
      showDate,
      status: 'confirmed',
      paymentStatus: 'PAID'
    },
    {
      id: `bk_legacy_noscreen_${runId}`,
      bookingReference: `RCLEG_${runId}`,
      ticketNumber: `TKT-LEG-${runId}`,
      companyId: CMP_A,
      branchId: BR_A1,
      movieTitle: 'Legacy Movie',
      showDate,
      status: 'confirmed',
      paymentStatus: 'PAID'
    }
  );
  db.saveBookings(bookings);
  await db.flushWrites();

  const cancScan = await request('POST', '/api/tickets/validate-entry', {
    cookie: cashierAlphaCookie,
    body: { ticketCode: `RCCANC_${runId}`, gateId: g1.json.gate.id }
  });
  assert.equal(cancScan.status, 400);
  assert.equal(cancScan.json.status, 'CANCELLED');

  const unpaidScan = await request('POST', '/api/tickets/validate-entry', {
    cookie: cashierAlphaCookie,
    body: { ticketCode: `RCUNPD_${runId}`, gateId: g1.json.gate.id }
  });
  assert.equal(unpaidScan.status, 402);
  assert.equal(unpaidScan.json.status, 'UNPAID');

  // 11. Other branch ticket -> DENIED
  const branchScan = await request('POST', '/api/tickets/validate-entry', {
    cookie: cashierAlphaCookie,
    body: { ticketCode: `RCBR2_${runId}`, gateId: g1.json.gate.id }
  });
  assert.equal(branchScan.status, 403);
  assert.equal(branchScan.json.status, 'WRONG_BRANCH');

  // 12. Backward compatibility (legacy ticket without screenId) + Tenant isolation
  const legacyScan = await request('POST', '/api/tickets/validate-entry', {
    cookie: cashierAlphaCookie,
    body: { ticketCode: `RCLEG_${runId}`, gateId: g1.json.gate.id }
  });
  assert.equal(legacyScan.status, 200);
  assert.equal(legacyScan.json.status, 'VALID');

  const crossTenantScan = await request('POST', '/api/tickets/validate-entry', {
    cookie: managerBetaCookie,
    body: { ticketCode: bk1.bookingReference, screenId: SCR_B1 }
  });
  assert.equal(crossTenantScan.status, 403);
  assert.equal(crossTenantScan.json.status, 'TENANT_DENIED');
});
