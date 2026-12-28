const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const isolatedDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rc-movie-pricing-'));
process.env.RC_DATA_DIR = isolatedDir;
process.env.MONGODB_URI = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/royalcinema_test_movie_pricing';
process.env.MONGODB_DB_NAME = `royalcinema_test_mp_${process.pid}`;
process.env.APP_SECRET_KEY = 'test-secret-movie-pricing-workflow';
process.env.QR_PICKUP_SECRET = 'test-qr-movie-pricing-workflow';

const db = require('../backend/database/db');
const cinemaScreenService = require('../backend/services/cinemaScreenService');
const bookingService = require('../backend/services/bookingService');
const moviesScheduleService = require('../backend/services/moviesScheduleService');
const { calculateTicketPrice } = require('../backend/services/ticketPricingEngine');
const { quoteForShow } = require('../backend/services/ticketPricingService');
const boxOfficeService = require('../backend/services/boxOfficeService');

test('Movie edit, seat-class weekday/weekend/show pricing hierarchy, offer CRUD/expiry, Box Office & tenant isolation', async (t) => {
  t.after(() => {
    try { fs.rmSync(isolatedDir, { recursive: true, force: true }); } catch (_) {}
  });

  await db.initStorage();
  const tenantA = 'cmp-tenant-a-' + Date.now();
  const tenantB = 'cmp-tenant-b-' + Date.now();
  const companies = db.getCompanies ? (db.getCompanies() || []) : [];
  companies.push({
    id: tenantA,
    name: 'Cinema A',
    status: 'active',
    screenLimit: 4,
    screens: 4,
    maxScreens: 4,
    branches: [{ id: 'br-a1', name: 'Main Branch', screensCount: 4, screenLimit: 4, maxScreens: 4, status: 'Active' }],
    subscription: { status: 'Active', planName: '4 Screens', screenCount: 4, screenLimit: 4, maxScreens: 4 }
  });
  if (db.saveCompanies) db.saveCompanies(companies);
  const actorA = { id: 'usr-a', name: 'Manager A', role: 'MANAGER', companyId: tenantA };
  const actorB = { id: 'usr-b', name: 'Manager B', role: 'MANAGER', companyId: tenantB };

  // 1. Movie Create -> Edit -> Save -> Reload Persistence
  const created = await moviesScheduleService.saveMovie({
    companyId: tenantA,
    body: {
      title: 'King',
      language: 'Hindi',
      genre: 'Drama',
      durationMinutes: 180,
      certificate: 'UA',
      distributorName: 'August Private Limited',
      distributorSharePct: 50,
      basePrice: 200
    },
    actor: actorA
  });
  assert.equal(created.ok, true);
  const movieId = created.movie.id;

  const edited = await moviesScheduleService.saveMovie({
    companyId: tenantA,
    body: {
      id: movieId,
      title: 'King (Director Cut)',
      language: 'Hindi',
      genre: 'Action',
      durationMinutes: 185,
      certificate: 'UA',
      distributorName: 'August Private Limited',
      distributorSharePct: 55,
      basePrice: 220
    },
    actor: actorA
  });
  assert.equal(edited.ok, true);
  assert.equal(edited.movie.title, 'King (Director Cut)');
  assert.equal(edited.movie.distributorSharePct, 55);
  assert.equal(edited.movie.basePrice, 220);

  const bootA = moviesScheduleService.getMoviesBootstrap({ companyId: tenantA });
  const reloadedMovie = bootA.movies.find(m => m.id === movieId);
  assert.equal(reloadedMovie.title, 'King (Director Cut)');

  // 2. Pricing Hierarchy (Show -> Movie -> Default) & Weekday/Weekend Matrix + Offers CRUD
  const savedPlan = await moviesScheduleService.savePricingPlan({
    companyId: tenantA,
    body: {
      name: 'Tenant A Standard Plan',
      defaultPrice: 150,
      categoryPrices: { Silver: 150, Gold: 200, Platinum: 300, VIP: 400 },
      moviePrices: {
        [movieId]: {
          default: 220,
          weekday: { Silver: 150, Gold: 200, Platinum: 300, VIP: 400 },
          weekend: { Silver: 180, Gold: 250, Platinum: 350, VIP: 500 }
        }
      },
      showPrices: {
        'show-vip-premiere': { default: 600 }
      },
      offers: [
        { id: 'ofr-flat50', name: 'Flat 50', type: 'fixed_amount', value: 50, code: 'FLAT50', movieIds: [movieId], active: true, paused: false },
        { id: 'ofr-expired', name: 'Expired', type: 'percent', value: 30, code: 'OLD30', endDate: '2020-01-01', active: true, paused: false },
        { id: 'ofr-disabled', name: 'Disabled', type: 'percent', value: 40, code: 'OFF40', active: false, paused: true },
        { id: 'ofr-bogo', name: 'BOGO', type: 'buy_x_get_y', value: 1, buy: 1, get: 1, code: 'BOGO', active: true, paused: false }
      ]
    },
    actor: actorA
  });
  assert.equal(savedPlan.ok, true);
  const plan = savedPlan.pricingPlan;

  // Weekday (2026-12-28 is Monday) vs Weekend (2026-12-27 is Sunday)
  const wdGold = calculateTicketPrice(plan, { date: '2026-12-28', movieId, categoryId: 'Gold', quantity: 2 }, plan.offers);
  assert.equal(wdGold.unitPrice, 200);
  assert.equal(wdGold.originalTotal, 400);

  const weVip = calculateTicketPrice(plan, { date: '2026-12-27', movieId, categoryId: 'VIP', quantity: 1 }, plan.offers);
  assert.equal(weVip.unitPrice, 500);

  // Show-specific override beats movie-specific price
  const showOverride = calculateTicketPrice(plan, { date: '2026-12-28', movieId, showId: 'show-vip-premiere', categoryId: 'Silver', quantity: 1 }, plan.offers);
  assert.equal(showOverride.unitPrice, 600);
  assert.equal(showOverride.rule, 'Show');

  // Promo codes: valid FLAT50, BOGO, expired OLD30, disabled OFF40
  const flat50 = calculateTicketPrice(plan, { date: '2026-12-28', movieId, categoryId: 'Silver', quantity: 1, coupon: 'FLAT50' }, plan.offers);
  assert.equal(flat50.discount, 50);
  assert.equal(flat50.total, 100);

  const bogo = calculateTicketPrice(plan, { date: '2026-12-28', movieId, categoryId: 'Silver', quantity: 2, coupon: 'BOGO' }, plan.offers);
  assert.equal(bogo.discount, 150);
  assert.equal(bogo.total, 150);

  const expired = calculateTicketPrice(plan, { date: '2026-12-28', movieId, categoryId: 'Silver', quantity: 1, coupon: 'OLD30' }, plan.offers);
  assert.equal(expired.discount, 0);

  const disabled = calculateTicketPrice(plan, { date: '2026-12-28', movieId, categoryId: 'Silver', quantity: 1, coupon: 'OFF40' }, plan.offers);
  assert.equal(disabled.discount, 0);

  // 3. Real quoteForShow & Box Office POS integration
  const qShow = quoteForShow({ companyId: tenantA, date: '2026-12-28', movieId, categoryId: 'Silver', quantity: 2, coupon: 'FLAT50' });
  assert.equal(qShow.originalTotal, 300);
  assert.equal(qShow.discount, 50);
  assert.equal(qShow.total, 250);

  const posCalc = boxOfficeService.calculateSummary({
    companyId: tenantA,
    movieId,
    showDate: '2026-12-28',
    seats: ['A1', 'A2'],
    promoCode: 'FLAT50',
    role: 'MANAGER'
  });
  assert.equal(posCalc.usedPricingEngine, true);
  assert.equal(posCalc.discountAmount, 50);

  // 4. Tenant Isolation: Tenant B cannot overwrite Tenant A's pricing plan
  const crossAttempt = await moviesScheduleService.savePricingPlan({
    companyId: tenantB,
    body: { id: plan.id, name: 'Hacked Plan', defaultPrice: 1 },
    actor: actorB
  });
  assert.equal(crossAttempt.ok, false);
  assert.equal(crossAttempt.statusCode, 404);

  // 5. Show Scheduling: create screens, prevent past date, prevent overlap, allow different screens, cancelled show blocks booking
  const scr1 = cinemaScreenService.createScreen({ companyId: tenantA, branchId: 'br-a1', name: 'Audi 1', screenNumber: 1, totalCapacity: 150, actor: actorA });
  const scr2 = cinemaScreenService.createScreen({ companyId: tenantA, branchId: 'br-a1', name: 'Audi 2', screenNumber: 2, totalCapacity: 280, actor: actorA });
  assert.equal(scr1.ok, true);
  assert.equal(scr2.ok, true);

  // Branch-filtered bootstrap still returns tenant movie with applyToAllBranches
  const bootBr = moviesScheduleService.getMoviesBootstrap({ companyId: tenantA, branchId: 'br-a1' });
  assert.ok(bootBr.movies.some(m => m.id === movieId));

  // Past date rejected
  const pastShow = await moviesScheduleService.saveShowSchedule({
    companyId: tenantA, branchId: 'br-a1',
    body: { movieId, movieTitle: 'King (Director Cut)', screenId: scr1.screen.id, showDate: '2020-01-01', showTime: '18:30' },
    actor: actorA
  });
  assert.equal(pastShow.ok, false);
  assert.equal(pastShow.statusCode, 400);

  // Future show on Audi 1 with show-level overridePrice
  const futureDate = '2027-01-15';
  const show1 = await moviesScheduleService.saveShowSchedule({
    companyId: tenantA, branchId: 'br-a1',
    body: { movieId, movieTitle: 'King (Director Cut)', screenId: scr1.screen.id, showDate: futureDate, showTime: '18:30', durationMinutes: 180, bufferMinutes: 20, overridePrice: 450, status: 'SCHEDULED' },
    actor: actorA
  });
  assert.equal(show1.ok, true);
  assert.equal(show1.schedule.overridePrice, 450);

  // Overlapping show on Audi 1 rejected (409)
  const overlap = await moviesScheduleService.saveShowSchedule({
    companyId: tenantA, branchId: 'br-a1',
    body: { movieId, movieTitle: 'King (Director Cut)', screenId: scr1.screen.id, showDate: futureDate, showTime: '19:30', durationMinutes: 180 },
    actor: actorA
  });
  assert.equal(overlap.ok, false);
  assert.equal(overlap.statusCode, 409);

  // Simultaneous show on Audi 2 allowed (200)
  const show2 = await moviesScheduleService.saveShowSchedule({
    companyId: tenantA, branchId: 'br-a1',
    body: { movieId, movieTitle: 'King (Director Cut)', screenId: scr2.screen.id, showDate: futureDate, showTime: '18:30', durationMinutes: 180 },
    actor: actorA
  });
  assert.equal(show2.ok, true);

  // Show override price applied via quoteForShow
  const qOverride = quoteForShow({ companyId: tenantA, branchId: 'br-a1', showId: show1.schedule.id, date: futureDate, movieId, categoryId: 'Silver', quantity: 1 });
  assert.equal(qOverride.unitPrice, 450);

  // Cancel show1 and verify new booking is rejected (409)
  const cancelledShow = await moviesScheduleService.updateShowStatus({ companyId: tenantA, scheduleId: show1.schedule.id, nextStatus: 'CANCELLED', actor: actorA });
  assert.equal(cancelledShow.ok, true);
  const blockedBooking = await bookingService.confirmBooking({
    companyId: tenantA, branchId: 'br-a1', showId: show1.schedule.id, screenId: scr1.screen.id,
    movieTitle: 'King (Director Cut)', showDate: futureDate, showTime: '18:30', seats: ['A1']
  });
  assert.equal(blockedBooking.ok, false);
  assert.equal(blockedBooking.statusCode, 409);
});
