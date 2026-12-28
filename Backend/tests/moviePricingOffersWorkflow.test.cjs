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
});
