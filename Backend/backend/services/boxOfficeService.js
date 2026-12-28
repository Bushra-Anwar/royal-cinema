const path = require('node:path');
const crypto = require('node:crypto');
const db = require('../database/db');
const { getDataDir } = require('../config/paths');
const cinemaScreenService = require('./cinemaScreenService');
const bookingService = require('./bookingService');
const syncService = require('./syncService');
const supportRbacService = require('./supportRbacService');

function round2(n) {
  return Number((Number(n) || 0).toFixed(2));
}

function getErpRecordsPath() {
  return path.join(getDataDir(), 'erp_records.json');
}

function getErpRecords() {
  return db.readJson(getErpRecordsPath()) || [];
}

function saveErpRecords(records) {
  db.writeJson(getErpRecordsPath(), Array.isArray(records) ? records : []);
}

function belongsToTenant(rec, companyId, branchId) {
  if (!rec || typeof rec !== 'object') return false;
  if (companyId && rec.companyId && rec.companyId !== companyId) return false;
  if (branchId && rec.branchId && rec.branchId !== branchId) return false;
  return true;
}

function normalizeSeatList(seats) {
  if (Array.isArray(seats)) {
    return seats.map(s => String(s).trim().toUpperCase()).filter(Boolean);
  }
  if (typeof seats === 'string') {
    return seats.split(',').map(s => s.trim().toUpperCase()).filter(Boolean);
  }
  return [];
}

function buildShowKey({ showId, movieTitle, showtime, screen }) {
  return String(
    showId ||
    `${movieTitle || 'default'}::${showtime || 'default'}::${screen || 'audi1'}`
  ).trim().toLowerCase();
}

function getTenantTaxConfig(companyId) {
  const companies = db.getCompanies ? (db.getCompanies() || []) : [];
  const comp = companies.find(c => c && c.id === companyId);
  const taxCfg = comp?.taxConfig || {};
  const highRate = Number(taxCfg.highTicketGstPct ?? 18);
  const lowRate = Number(taxCfg.lowTicketGstPct ?? 12);
  const threshold = Number(taxCfg.gstThreshold ?? 100);
  const bookingFee = Number(taxCfg.counterBookingFee ?? 0);
  const cancellationFeePct = Number(taxCfg.cancellationFeePct ?? 10);
  return { highRate, lowRate, threshold, bookingFee, cancellationFeePct };
}

function buildDefaultSeatLayout(screen) {
  if (screen?.layout && Array.isArray(screen.layout.rows) && screen.layout.rows.length > 0) {
    return screen.layout;
  }
  const total = Number(screen?.totalCapacity || 48);
  const cols = total <= 36 ? 6 : (total <= 64 ? 8 : 10);
  const rowCount = Math.max(4, Math.min(10, Math.ceil(total / cols)));
  const letters = 'ABCDEFGHIJ'.split('').slice(0, rowCount);
  const basePrice = Number(screen?.ticketPrice || 150);
  const rows = letters.map((rowLabel, idx) => {
    const isVip = idx >= rowCount - 2;
    const isAccessibleRow = idx === 0;
    const category = isVip ? 'Gold Recliner' : 'Silver Standard';
    const price = isVip ? basePrice + 50 : basePrice;
    const seats = [];
    for (let c = 1; c <= cols; c++) {
      const code = `${rowLabel}${c}`;
      const accessible = isAccessibleRow && (c === 1 || c === cols);
      seats.push({
        code,
        row: rowLabel,
        number: c,
        category: accessible ? 'Accessible' : category,
        price,
        accessible,
        blocked: false
      });
    }
    return { rowLabel, category, price, seats };
  });
  return { rows, cols, totalCapacity: rows.reduce((s, r) => s + r.seats.length, 0) };
}

function getPosBootstrap({ companyId, branchId }) {
  const screens = cinemaScreenService.listScreens({ companyId, branchId }) || [];
  const schedules = cinemaScreenService.listMovieSchedules({ companyId, branchId }) || [];
  const allBookings = db.getBookings ? (db.getBookings() || []) : [];
  const bookings = allBookings.filter(b => belongsToTenant(b, companyId, branchId));

  const erpRecords = getErpRecords().filter(r => belongsToTenant(r, companyId, branchId));
  const shifts = erpRecords.filter(r => r.type === 'cashier_shifts' || r.type === 'day_closings');
  const transactions = erpRecords.filter(r => r.type === 'boxoffice_transactions');
  const openShift = shifts.find(s => s.type === 'cashier_shifts' && s.payload?.status === 'OPEN') || null;

  // Build unique active movies from schedules
  const movieMap = new Map();
  for (const sc of schedules) {
    const title = String(sc.movieTitle || sc.movie || '').trim();
    if (!title) continue;
    if (!movieMap.has(title)) {
      movieMap.set(title, {
        title,
        language: sc.language || 'Hindi',
        genre: sc.genre || 'Drama / Feature',
        duration: sc.duration || '2h 18m',
        certification: sc.certification || 'UA',
        format: sc.format || '2D / Digital',
        showsCount: 0
      });
    }
    movieMap.get(title).showsCount += 1;
  }

  const normalizedScreens = screens.map(s => ({
    ...s,
    layout: buildDefaultSeatLayout(s)
  }));

  return {
    ok: true,
    screens: normalizedScreens,
    schedules,
    movies: Array.from(movieMap.values()),
    bookings,
    shifts,
    openShift,
    transactions,
    taxConfig: getTenantTaxConfig(companyId),
    generatedAt: new Date().toISOString()
  };
}

function getShowSeatStatus({ companyId, branchId, showId, screenId, movieTitle, showtime }) {
  const screens = cinemaScreenService.listScreens({ companyId, branchId }) || [];
  const screen = screens.find(s => s.id === screenId || String(s.screenNumber) === String(screenId)) || screens[0] || null;
  const layout = buildDefaultSeatLayout(screen);
  const blockedInScreen = screen ? cinemaScreenService.getBlockedSeatsForScreen(screen.id) : new Set();

  const showKey = buildShowKey({
    showId,
    movieTitle,
    showtime,
    screen: screen?.name || screenId || 'audi1'
  });

  const bookings = (db.getBookings ? (db.getBookings() || []) : []).filter(b => belongsToTenant(b, companyId, branchId));
  const bookedSeats = new Set();
  for (const b of bookings) {
    const st = String(b.status || '').toLowerCase();
    if (st === 'cancelled' || st === 'failed' || st === 'released') continue;
    const bKey = buildShowKey({
      showId: b.showId,
      movieTitle: b.movieTitle || b.movie,
      showtime: b.showtime || b.showTime,
      screen: b.screen || b.screenName
    });
    if (bKey !== showKey) continue;
    for (const seat of normalizeSeatList(b.seats || b.seat)) bookedSeats.add(seat);
  }

  // Prune expired seat leases and collect active locks
  const leases = syncService.getSeatLeases() || {};
  const leaseKey = `${companyId || 'org-default'}_${branchId || 'branch-default'}_${showKey}`;
  const showLeases = leases[leaseKey] || {};
  const now = Date.now();
  const lockedSeats = {};
  let pruned = false;

  for (const [seatCode, info] of Object.entries(showLeases)) {
    if (!info || info.expiresAt <= now) {
      delete showLeases[seatCode];
      pruned = true;
    } else {
      lockedSeats[seatCode] = {
        deviceId: info.deviceId,
        leasedAt: info.leasedAt,
        expiresAt: info.expiresAt
      };
    }
  }
  if (pruned) {
    leases[leaseKey] = showLeases;
    syncService.saveSeatLeases(leases);
  }

  return {
    ok: true,
    showKey,
    leaseKey,
    screen: screen ? { id: screen.id, name: screen.name, auditoriumType: screen.auditoriumType, technology: screen.technology } : null,
    layout,
    bookedSeats: Array.from(bookedSeats),
    lockedSeats,
    blockedSeats: Array.from(blockedInScreen),
    serverTime: now
  };
}

function acquireTempSeatLock({ companyId, branchId, showId, screenId, movieTitle, showtime, seats, operatorId, durationMs }) {
  const targetSeats = normalizeSeatList(seats);
  if (!targetSeats.length) {
    return { ok: false, statusCode: 400, error: 'At least one seat must be selected to lock.' };
  }
  const status = getShowSeatStatus({ companyId, branchId, showId, screenId, movieTitle, showtime });
  const bookedSet = new Set(status.bookedSeats);
  const blockedSet = new Set(status.blockedSeats);

  const unavailable = targetSeats.filter(s => bookedSet.has(s) || blockedSet.has(s));
  if (unavailable.length) {
    return {
      ok: false,
      statusCode: 409,
      error: `Seat(s) already booked or blocked: ${unavailable.join(', ')}`,
      conflictingSeats: unavailable
    };
  }

  const devId = String(operatorId || 'counter-pos-01');
  const leaseDuration = (typeof durationMs === 'number' && durationMs > 0) ? durationMs : (5 * 60 * 1000);
  const result = syncService.acquireSeatLease({
    organizationId: companyId || 'org-default',
    branchId: branchId || 'branch-default',
    showId: status.showKey,
    deviceId: devId,
    requestedSeats: targetSeats,
    durationMs: leaseDuration
  });

  if (!result.ok) {
    return {
      ok: false,
      statusCode: 409,
      error: `Seat(s) temporarily locked by another counter/session: ${(result.conflicts || []).map(c => c.seat).join(', ')}`,
      conflicts: result.conflicts
    };
  }

  return {
    ok: true,
    showKey: status.showKey,
    lockedSeats: result.allocated,
    expiresAt: Date.now() + leaseDuration,
    operatorId: devId
  };
}

function releaseTempSeatLock({ companyId, branchId, showId, screenId, movieTitle, showtime, seats, operatorId }) {
  const targetSeats = normalizeSeatList(seats);
  const showKey = buildShowKey({ showId, movieTitle, showtime, screen: screenId || 'audi1' });
  const leaseKey = `${companyId || 'org-default'}_${branchId || 'branch-default'}_${showKey}`;
  const leases = syncService.getSeatLeases() || {};
  const showLeases = leases[leaseKey] || {};
  const devId = String(operatorId || 'counter-pos-01');
  let released = 0;

  for (const [seatCode, info] of Object.entries(showLeases)) {
    const seatMatch = targetSeats.length === 0 || targetSeats.includes(seatCode);
    const ownerMatch = !operatorId || info?.deviceId === devId;
    if (seatMatch && ownerMatch) {
      delete showLeases[seatCode];
      released++;
    }
  }
  leases[leaseKey] = showLeases;
  syncService.saveSeatLeases(leases);
  return { ok: true, released };
}

function calculateSummary({ companyId, branchId, screenId, showId = '', movieId = '', movieTitle = '', showDate = '', showtime = '', seats = [], bookingType = 'Regular', discountPct = 0, promoCode = '', role = 'MANAGER' }) {
  const screens = cinemaScreenService.listScreens({ companyId, branchId }) || [];
  const screen = screens.find(s => s.id === screenId || String(s.screenNumber) === String(screenId)) || screens[0] || null;
  const layout = buildDefaultSeatLayout(screen);
  const seatMetaMap = new Map();
  for (const row of (layout.rows || [])) {
    for (const st of (row.seats || [])) {
      seatMetaMap.set(String(st.code).toUpperCase(), st);
    }
  }

  const normalized = normalizeSeatList(seats);
  const taxCfg = getTenantTaxConfig(companyId);
  const effectiveDate = /^\d{4}-\d{2}-\d{2}$/.test(String(showDate || '')) ? String(showDate) : new Date().toISOString().slice(0, 10);
  const { quoteForShow } = require('./ticketPricingService');

  let baseTotal = 0;
  let planDiscount = 0;
  let appliedOfferName = null;
  let appliedOfferId = null;

  // Group seats by category for engine quote when a pricing plan exists
  const groups = {};
  const seatMetaByCode = {};
  for (const code of normalized) {
    const meta = seatMetaMap.get(code);
    const cat = String(meta?.category || 'Silver');
    seatMetaByCode[code] = meta;
    groups[cat] = (groups[cat] || 0) + 1;
  }

  let usedPricingEngine = false;
  if (normalized.length > 0 && (movieId || movieTitle || showId || screen?.id)) {
    try {
      const catQuotes = {};
      let allMatched = true;
      for (const [cat, qty] of Object.entries(groups)) {
        const q = quoteForShow({
          companyId,
          branchId,
          screenId: screen?.id || screenId,
          showId,
          movieId,
          movieTitle,
          date: effectiveDate,
          time: showtime || '18:30',
          categoryId: cat,
          quantity: qty,
          coupon: promoCode || ''
        });
        if (!q) { allMatched = false; break; }
        catQuotes[cat] = q;
      }
      if (allMatched && Object.keys(catQuotes).length > 0) {
        usedPricingEngine = true;
        const seenFlatOffers = new Set();
        for (const q of Object.values(catQuotes)) {
          baseTotal += Number(q.originalTotal || 0);
          if (q.offerId && seenFlatOffers.has(q.offerId)) continue;
          planDiscount += Number(q.discount || 0);
          if (q.offerId) seenFlatOffers.add(q.offerId);
          if (q.offerName && !appliedOfferName) {
            appliedOfferName = q.offerName;
            appliedOfferId = q.offerId || null;
          }
        }
      }
    } catch (_) {
      usedPricingEngine = false;
    }
  }

  const itemBreakdown = normalized.map(code => {
    const meta = seatMetaByCode[code];
    const price = Number(meta?.price || screen?.ticketPrice || 150);
    if (!usedPricingEngine) baseTotal += price;
    return {
      seat: code,
      category: meta?.category || 'Standard',
      price
    };
  });

  // Enforce discount cap for cashiers vs managers
  const maxCashierDiscount = 10;
  let requestedDisc = Math.max(0, Math.min(100, Number(discountPct || 0)));
  if (!usedPricingEngine && bookingType === 'Promotional' && promoCode && String(promoCode).trim().toUpperCase() === 'ROYAL10' && requestedDisc === 0) {
    requestedDisc = 10;
  }
  const isCashierOnly = String(role || '').toUpperCase() === 'CASHIER';
  const appliedDiscountPct = isCashierOnly ? Math.min(requestedDisc, maxCashierDiscount) : requestedDisc;

  const manualDiscount = round2((Math.max(0, baseTotal - planDiscount) * appliedDiscountPct) / 100);
  const discountAmount = round2(Math.min(baseTotal, planDiscount + manualDiscount));
  const discountedBase = Math.max(0, round2(baseTotal - discountAmount));
  const avgPrice = normalized.length ? discountedBase / normalized.length : 0;
  const gstPct = avgPrice > taxCfg.threshold ? taxCfg.highRate : taxCfg.lowRate;
  const feesTotal = round2(normalized.length * taxCfg.bookingFee);
  const taxableAmount = round2(discountedBase + feesTotal);
  // Ticket prices in Indian exhibition are inclusive or additive; follow existing ERP rule: compute statutory CGST/SGST breakdown cleanly
  const totalTax = round2((taxableAmount * gstPct) / (100 + gstPct));
  const cgst = round2(totalTax / 2);
  const sgst = round2(totalTax - cgst);
  const totalPayable = round2(taxableAmount);

  return {
    ok: true,
    quantity: normalized.length,
    seats: normalized,
    itemBreakdown,
    baseTotal: round2(baseTotal),
    discountPct: appliedDiscountPct,
    discountAmount,
    offerId: appliedOfferId,
    offerName: appliedOfferName,
    usedPricingEngine,
    feesTotal,
    gstPct,
    cgst,
    sgst,
    totalTax,
    totalPayable
  };
}

async function processPosBooking({ body = {}, authSession }) {
  const companyId = body.companyId || authSession?.companyId || null;
  const branchId = body.branchId || authSession?.branchId || null;
  const operatorName = authSession?.name || authSession?.username || 'Box Office Cashier';
  const operatorId = authSession?.id || authSession?.username || 'counter-pos-01';
  const idempotencyKey = String(body.idempotencyKey || '').trim();

  // 1. Idempotency check
  const erpRecords = getErpRecords();
  if (idempotencyKey) {
    const existingTx = erpRecords.find(r => r.type === 'boxoffice_transactions' && r.payload?.idempotencyKey === idempotencyKey && r.payload?.status === 'SUCCESS');
    if (existingTx) {
      const bookings = db.getBookings ? (db.getBookings() || []) : [];
      const existingBooking = bookings.find(b => (b.bookingReference || b.id) === existingTx.payload.bookingRef);
      return {
        ok: true,
        duplicatePrevented: true,
        booking: existingBooking || null,
        transaction: existingTx
      };
    }
  }

  const seats = normalizeSeatList(body.seats);
  if (!seats.length) {
    return { ok: false, statusCode: 400, error: 'Please select at least one seat.' };
  }

  // 2. Authoritative backend summary calculation
  const calc = calculateSummary({
    companyId,
    branchId,
    screenId: body.screenId,
    showId: body.showId || '',
    movieId: body.movieId || '',
    movieTitle: body.movieTitle || '',
    showDate: body.showDate || body.date || '',
    showtime: body.showtime || body.showTime || '',
    seats,
    bookingType: body.bookingType || 'Regular',
    discountPct: body.discountPct || 0,
    promoCode: body.promoCode || '',
    role: authSession?.role || 'MANAGER'
  });

  const paymentMethod = String(body.paymentMethod || 'CASH').toUpperCase();
  const paymentRef = String(body.paymentRef || ('TXN' + Date.now().toString().slice(-8))).trim();
  const simulateFail = Boolean(body.simulateFailure) || String(body.paymentStatus || '').toUpperCase() === 'FAILED';
  const amountReceived = Number(body.amountReceived ?? calc.totalPayable);

  if (!simulateFail && paymentMethod === 'CASH' && amountReceived < calc.totalPayable) {
    return { ok: false, statusCode: 400, error: `Insufficient cash received. Payable: ₹${calc.totalPayable}` };
  }

  // 3. Handle failed payment cleanly without confirming booking
  if (simulateFail) {
    releaseTempSeatLock({
      companyId,
      branchId,
      showId: body.showId,
      screenId: body.screenId,
      movieTitle: body.movieTitle,
      showtime: body.showtime,
      seats,
      operatorId
    });
    const failedTx = {
      id: 'btx_' + Date.now().toString(36),
      type: 'boxoffice_transactions',
      companyId,
      branchId,
      createdBy: operatorName,
      createdAt: new Date().toISOString(),
      payload: {
        idempotencyKey: idempotencyKey || null,
        bookingRef: null,
        movieTitle: body.movieTitle,
        seats,
        paymentMethod,
        paymentRef,
        amount: calc.totalPayable,
        status: 'FAILED',
        reason: body.failureReason || 'Payment declined / cancelled at terminal'
      }
    };
    erpRecords.unshift(failedTx);
    saveErpRecords(erpRecords);
    await db.flushWrites();
    supportRbacService.recordAuditLog({
      actorName: operatorName,
      action: 'BOXOFFICE_PAYMENT_FAILED',
      targetResource: paymentRef,
      details: { companyId, amount: calc.totalPayable, paymentMethod, seats }
    });
    return { ok: false, statusCode: 402, error: 'Payment verification failed; temporary seat locks released.', transaction: failedTx };
  }

  // 4. Confirm booking atomically
  const ticketIds = seats.map((s, idx) => `TKT-${Date.now().toString().slice(-6)}-${idx + 1}-${s}`);
  const bookingPayload = {
    companyId,
    branchId,
    showId: body.showId || null,
    screenId: body.screenId || null,
    screen: body.screenName || body.screen || 'Screen 1',
    screenName: body.screenName || body.screen || 'Screen 1',
    movie: body.movieTitle,
    movieTitle: body.movieTitle,
    showDate: body.showDate || new Date().toISOString().slice(0, 10),
    showtime: body.showtime,
    showTime: body.showtime,
    seats,
    ticketIds,
    seatBreakdown: calc.itemBreakdown,
    bookingType: body.bookingType || 'Regular',
    customerName: String(body.customerName || 'Walk-in Guest').trim(),
    customerPhone: String(body.customerPhone || '').trim(),
    customerEmail: String(body.customerEmail || '').trim(),
    baseAmount: calc.baseTotal,
    discountAmount: calc.discountAmount,
    feesTotal: calc.feesTotal,
    cgst: calc.cgst,
    sgst: calc.sgst,
    taxAmount: calc.totalTax,
    totalAmount: calc.totalPayable,
    paymentMethod,
    paymentMode: paymentMethod,
    paymentRef,
    splitBreakdown: body.splitBreakdown || null,
    amountReceived: round2(amountReceived),
    changeDue: paymentMethod === 'CASH' ? round2(Math.max(0, amountReceived - calc.totalPayable)) : 0,
    channel: 'Box Office',
    counterName: body.counterName || 'Counter #01',
    cashierName: operatorName,
    reprintCount: 0,
    idempotencyKey
  };

  const result = await bookingService.confirmBooking(bookingPayload);
  if (!result.ok) {
    return result;
  }

  // Release temporary locks after confirmed persistence
  releaseTempSeatLock({
    companyId,
    branchId,
    showId: body.showId,
    screenId: body.screenId,
    movieTitle: body.movieTitle,
    showtime: body.showtime,
    seats,
    operatorId
  });

  const bookingRef = result.booking.bookingReference;
  const txRecord = {
    id: 'btx_' + Date.now().toString(36) + crypto.randomBytes(2).toString('hex'),
    type: 'boxoffice_transactions',
    companyId,
    branchId,
    createdBy: operatorName,
    createdAt: new Date().toISOString(),
    payload: {
      idempotencyKey: idempotencyKey || null,
      bookingRef,
      movieTitle: body.movieTitle,
      seats,
      paymentMethod,
      paymentRef,
      splitBreakdown: body.splitBreakdown || null,
      amount: calc.totalPayable,
      status: 'SUCCESS'
    }
  };
  erpRecords.unshift(txRecord);
  saveErpRecords(erpRecords);
  await db.flushWrites();

  supportRbacService.recordAuditLog({
    actorName: operatorName,
    action: 'BOXOFFICE_BOOKING_CONFIRMED',
    targetResource: bookingRef,
    details: { companyId, seats, amount: calc.totalPayable, paymentMethod, paymentRef }
  });

  return {
    ok: true,
    booking: result.booking,
    transaction: txRecord,
    summary: calc
  };
}

async function recordTicketReprint({ bookingId, actor }) {
  const bookings = db.getBookings ? (db.getBookings() || []) : [];
  const idx = bookings.findIndex(b => b && (b.id === bookingId || b.bookingReference === bookingId || b.bookingRef === bookingId));
  if (idx !== -1) {
    bookings[idx].reprintCount = Number(bookings[idx].reprintCount || 0) + 1;
    bookings[idx].lastReprintedAt = new Date().toISOString();
    if (db.saveBookings) db.saveBookings(bookings);
    if (db.flushWrites) await db.flushWrites();
  }
  const actorName = actor?.name || actor?.username || 'Box Office Cashier';
  supportRbacService.recordAuditLog({
    actorName,
    action: 'TICKET_REPRINTED',
    targetResource: bookingId,
    details: { reprintCount: idx !== -1 ? bookings[idx].reprintCount : 1 }
  });
  return { ok: true, reprintCount: idx !== -1 ? bookings[idx].reprintCount : 1 };
}

async function openShift({ companyId, branchId, counterName, openingCash, actor }) {
  const erpRecords = getErpRecords();
  const existingOpen = erpRecords.find(r =>
    r.type === 'cashier_shifts' &&
    belongsToTenant(r, companyId, branchId) &&
    r.payload?.status === 'OPEN'
  );
  if (existingOpen) {
    return { ok: false, statusCode: 400, error: 'An active shift is already open for this counter/branch.', shift: existingOpen };
  }
  const actorName = actor?.name || actor?.username || 'Cashier';
  const shift = {
    id: 'shf_' + Date.now().toString(36),
    type: 'cashier_shifts',
    companyId: companyId || null,
    branchId: branchId || null,
    createdBy: actorName,
    createdAt: new Date().toISOString(),
    payload: {
      cashier: actorName,
      counterName: String(counterName || 'Counter #01').trim(),
      openingCash: round2(openingCash || 0),
      startTime: new Date().toISOString(),
      status: 'OPEN'
    }
  };
  erpRecords.unshift(shift);
  saveErpRecords(erpRecords);
  await db.flushWrites();
  supportRbacService.recordAuditLog({
    actorName,
    action: 'BOXOFFICE_SHIFT_OPENED',
    targetResource: shift.id,
    details: shift.payload
  });
  return { ok: true, shift };
}

async function closeShift({ companyId, branchId, shiftId, actualCash, handoverTo, notes, managerApproval, actor }) {
  const erpRecords = getErpRecords();
  const idx = erpRecords.findIndex(r => r.id === shiftId && r.type === 'cashier_shifts');
  if (idx === -1) {
    return { ok: false, statusCode: 404, error: 'Open shift record not found.' };
  }
  const shift = erpRecords[idx];
  const startTime = new Date(shift.payload?.startTime || shift.createdAt).getTime();

  const bookings = (db.getBookings ? (db.getBookings() || []) : []).filter(b => belongsToTenant(b, companyId, branchId));
  let cashSales = 0; let upiSales = 0; let cardSales = 0; let refunds = 0;
  for (const b of bookings) {
    const bt = new Date(b.confirmedAt || b.createdAt || 0).getTime();
    if (bt < startTime) continue;
    const st = String(b.status || '').toUpperCase();
    const amt = Number(b.totalAmount || b.amount || 0);
    if (st === 'CANCELLED') {
      refunds += Number(b.refundAmount || amt);
      continue;
    }
    const pm = String(b.paymentMethod || b.paymentMode || 'CASH').toUpperCase();
    if (pm.includes('UPI')) upiSales += amt;
    else if (pm.includes('CARD')) cardSales += amt;
    else cashSales += amt;
  }

  const openingCash = Number(shift.payload?.openingCash || 0);
  const expectedCash = round2(openingCash + cashSales - refunds);
  const actual = round2(actualCash || 0);
  const variance = round2(actual - expectedCash);
  const actorName = actor?.name || actor?.username || 'Cashier';

  shift.payload = {
    ...shift.payload,
    status: 'CLOSED',
    endTime: new Date().toISOString(),
    cashSales: round2(cashSales),
    upiSales: round2(upiSales),
    cardSales: round2(cardSales),
    totalSales: round2(cashSales + upiSales + cardSales),
    refunds: round2(refunds),
    expectedCash,
    actualCash: actual,
    variance,
    handoverTo: String(handoverTo || '').trim(),
    notes: String(notes || '').trim(),
    managerApproval: Boolean(managerApproval),
    closedBy: actorName
  };
  shift.updatedAt = new Date().toISOString();
  saveErpRecords(erpRecords);
  await db.flushWrites();

  supportRbacService.recordAuditLog({
    actorName,
    action: 'BOXOFFICE_SHIFT_CLOSED',
    targetResource: shift.id,
    details: { expectedCash, actualCash: actual, variance, totalSales: shift.payload.totalSales }
  });

  return { ok: true, shift };
}

module.exports = {
  getPosBootstrap,
  getShowSeatStatus,
  acquireTempSeatLock,
  releaseTempSeatLock,
  calculateSummary,
  processPosBooking,
  recordTicketReprint,
  openShift,
  closeShift
};
