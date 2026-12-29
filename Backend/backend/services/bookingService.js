const path = require('node:path');
const { randomUUID } = require('node:crypto');
const db = require('../database/db');
const { getBookings, flushWrites } = db;
const { getDataDir } = require('../config/paths');
const cinemaScreenService = require('./cinemaScreenService');

// Per-show async mutex so concurrent requests for the same show serialize atomically
const showLocks = new Map();

function withShowLock(showKey, fn) {
  const prev = showLocks.get(showKey) || Promise.resolve();
  let release;
  const next = new Promise(resolve => { release = resolve; });
  const queued = prev.then(() => next, () => next);
  showLocks.set(showKey, queued);
  return prev.then(fn, fn).finally(() => {
    release();
    if (showLocks.get(showKey) === queued) showLocks.delete(showKey);
  });
}

function normalizeSeats(bookingData) {
  if (Array.isArray(bookingData.seats)) {
    return bookingData.seats.map(s => String(s).trim().toUpperCase()).filter(Boolean);
  }
  if (bookingData.seat) {
    return String(bookingData.seat).split(',').map(s => s.trim().toUpperCase()).filter(Boolean);
  }
  return [];
}

function resolveShowKey(bookingData) {
  return String(
    bookingData.showId ||
    `${bookingData.companyId || 'default'}::${bookingData.branchId || 'default'}::${bookingData.showDate || 'default'}::${bookingData.movieTitle || bookingData.movie || 'default'}::${bookingData.showtime || bookingData.showTime || 'default'}::${bookingData.screenId || bookingData.screen || 'audi1'}`
  ).trim().toLowerCase();
}

function normalizedShowTime(value) {
  const text = String(value || '').trim().toUpperCase();
  const match = text.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)?$/);
  if (!match) return text;
  let hour = Number(match[1]);
  if (match[3]) hour = hour % 12 + (match[3] === 'PM' ? 12 : 0);
  return String(hour).padStart(2, '0') + ':' + match[2];
}

function matchesScheduledShow(booking, show) {
  return Boolean(show.screenId && show.branchId && show.showDate && show.movieTitle &&
    booking.screenId === show.screenId && booking.branchId === show.branchId &&
    String(booking.showDate || '').slice(0, 10) === String(show.showDate).slice(0, 10) &&
    String(booking.movieTitle || booking.movie || '').trim().toLowerCase() === String(show.movieTitle).trim().toLowerCase() &&
    normalizedShowTime(booking.showtime || booking.showTime) === normalizedShowTime(show.showTime || show.showtime));
}

function bookedSeatsForSchedule(show) {
  return [...new Set((getBookings() || []).filter(booking =>
    !['cancelled', 'canceled', 'failed', 'released'].includes(String(booking.status || '').toLowerCase()) &&
    matchesScheduledShow(booking, show)
  ).flatMap(normalizeSeats))];
}

async function confirmBooking(bookingData = {}) {
  const showKey = resolveShowKey(bookingData);
  return withShowLock(showKey, async () => {
    if (require('./moviesScheduleService').isMovieArchived({
      movieId: bookingData.movieId, movieTitle: bookingData.movieTitle || bookingData.movie,
      companyId: bookingData.companyId
    })) {
      return { ok: false, success: false, statusCode: 409, error: 'This movie has been archived and cannot be booked.' };
    }
    const requestedSeats = normalizeSeats(bookingData);
    const bookings = [...(getBookings() || [])];
    const requestedReference = String(bookingData.bookingReference || '').trim();
    const previous = requestedReference && bookings.find(b => b.bookingReference === requestedReference);
    if (previous) {
      const sameSeats = normalizeSeats(previous).sort().join(',') === [...requestedSeats].sort().join(',');
      if (resolveShowKey(previous) === showKey && sameSeats && String(previous.status).toLowerCase() === 'confirmed') {
        return { ok: true, success: true, statusCode: 200, booking: previous };
      }
      return { ok: false, success: false, statusCode: 409, error: 'This booking reference belongs to a different or cancelled booking.' };
    }

    if (requestedSeats.length > 0) {
      if (bookingData.screenId) {
        const blocked = cinemaScreenService.getBlockedSeatsForScreen(bookingData.screenId);
        const blockedHits = requestedSeats.filter(s => blocked.has(s));
        if (blockedHits.length > 0) {
          return {
            ok: false,
            success: false,
            conflict: true,
            statusCode: 409,
            error: `Seat(s) unavailable/disabled in screen layout: ${blockedHits.join(', ')}`,
            conflictingSeats: blockedHits
          };
        }
      }
      const occupied = new Set();
      for (const b of bookings) {
        if (!b || typeof b !== 'object') continue;
        const st = String(b.status || '').toLowerCase();
        if (st === 'cancelled' || st === 'failed' || st === 'released') continue;
        const hasScheduleIdentity = bookingData.screenId && bookingData.branchId && bookingData.showDate;
        if (hasScheduleIdentity ? !matchesScheduledShow(b, bookingData) : resolveShowKey(b) !== showKey) continue;
        for (const s of normalizeSeats(b)) occupied.add(s);
      }

      const conflicts = requestedSeats.filter(s => occupied.has(s));
      if (conflicts.length > 0) {
        return {
          ok: false,
          success: false,
          conflict: true,
          statusCode: 409,
          error: `Seat(s) already booked or reserved: ${conflicts.join(', ')}`,
          conflictingSeats: conflicts
        };
      }
    }

    const payStat = String(bookingData.paymentStatus || '').trim().toLowerCase();
    if (payStat === 'failed' || payStat === 'pending' || payStat === 'unpaid') {
      return {
        ok: false,
        success: false,
        released: true,
        statusCode: 402,
        error: payStat === 'failed'
          ? 'Payment failed; temporary seat reservation released.'
          : 'Payment has not been verified; ticket cannot be issued.'
      };
    }

    const payMethodUpper = String(bookingData.paymentMethod || '').trim().toUpperCase();
    if (payMethodUpper === 'CASH') {
      if (bookingData.cashierVerified === false) {
        return { ok: false, success: false, statusCode: 400, error: 'Cash collection must be confirmed before issuing the ticket.' };
      }
      const totalDue = Number(bookingData.totalAmount || 0);
      if (bookingData.cashTendered !== undefined && totalDue > 0 && Number(bookingData.cashTendered) + 0.001 < totalDue) {
        return { ok: false, success: false, statusCode: 400, error: 'Cash tendered is less than the payable amount.' };
      }
    }

    const ref = String(bookingData.bookingReference || '').trim() || ('RC' + Date.now().toString().slice(-8) + Math.floor(10 + Math.random() * 90));
    let resolvedCompanyId = bookingData.companyId || null;
    if (!resolvedCompanyId && (bookingData.screenId || bookingData.branchId)) {
      const allScreens = cinemaScreenService.listScreens({}) || [];
      const matchedScreen = bookingData.screenId
        ? allScreens.find(s => s.id === bookingData.screenId)
        : allScreens.find(s => bookingData.branchId && s.branchId === bookingData.branchId);
      if (matchedScreen && matchedScreen.companyId) {
        resolvedCompanyId = matchedScreen.companyId;
      }
    }

    // Resolve categories and prices from the selected screen, even when the
    // kiosk did not receive a preview quote.
    let pricingSnapshot = null;
    const screen = bookingData.screenId
      ? cinemaScreenService.listScreens({ companyId: resolvedCompanyId }).find(s => s.id === bookingData.screenId)
      : null;
    let allSchedules = [];
    try { allSchedules = db.getMovieSchedules ? (db.getMovieSchedules() || []) : []; } catch (_) { allSchedules = []; }
    const matchedShow = (bookingData.showId ? allSchedules.find(s => s.id === bookingData.showId) : null) ||
      allSchedules.find(s => s.screenId === bookingData.screenId && s.showDate === bookingData.showDate &&
        String(s.showTime || '').replace(/\s/g, '').toLowerCase() === String(bookingData.showTime || bookingData.showtime || '').replace(/\s/g, '').toLowerCase() &&
        String(s.movieTitle || '').toLowerCase() === String(bookingData.movieTitle || bookingData.movie || '').toLowerCase());
    if (matchedShow && String(matchedShow.status || '').toUpperCase() === 'CANCELLED') {
      return { ok: false, success: false, statusCode: 409, error: 'This show has been cancelled and is not accepting bookings.' };
    }
    const rows = Array.isArray(screen?.layout?.rows) ? screen.layout.rows : [];
    if (bookingData.screenId && !screen && !['S1', 'S2'].includes(bookingData.screenId)) {
      return { ok: false, success: false, statusCode: 404, error: 'Selected screen was not found.' };
    }
    if (rows.length && requestedSeats.length) {
      const available = new Set();
      for (const row of rows) {
        const label = String(row.rowLabel || row.row || '').toUpperCase();
        const seats = Array.isArray(row.seats) ? row.seats :
          Object.values(row.blocks || {}).flat().filter(Boolean);
        for (const seat of seats) {
          if (String(seat.status || 'AVAILABLE').toUpperCase() !== 'AVAILABLE' || seat.blocked) continue;
          const number = seat.seatNumber || seat.number;
          const code = String(seat.seatLabel || seat.code || (number ? label + number : '')).toUpperCase();
          if (code) available.add(code);
        }
      }
      const invalid = requestedSeats.filter(seat => !available.has(seat));
      if (invalid.length) return { ok: false, success: false, conflict: true, statusCode: 409,
        conflictingSeats: invalid, error: 'Seats are not available on the selected screen: ' + invalid.join(', ') };
      const { quoteForShow } = require('./ticketPricingService');
      const groups = {};
      for (const seat of requestedSeats) {
        const row = rows.find(r => String(r.rowLabel || r.row || '').toUpperCase() === seat.replace(/\d+$/, ''));
        const category = String(row?.category || 'STANDARD').toUpperCase();
        groups[category] = (groups[category] || 0) + 1;
      }
      const entries = Object.entries(groups).map(([categoryId, quantity]) => [categoryId, quoteForShow({
          companyId: resolvedCompanyId, branchId: bookingData.branchId, screenId: bookingData.screenId,
          movieId: bookingData.movieId, movieTitle: bookingData.movieTitle, date: bookingData.showDate,
          time: bookingData.showtime, showId: bookingData.showId, categoryId, quantity, coupon: bookingData.coupon
      })]);
      const quotes = entries.map(([, quote]) => quote).filter(Boolean);
      if (quotes.length === entries.length) {
        const serverQuotes = Object.fromEntries(entries);
        const total = Number(quotes.reduce((n, q) => n + q.total, 0).toFixed(2));
        if (Math.abs(total - Number(bookingData.ticketSubtotal || 0)) > 0.01) {
          return { ok: false, success: false, statusCode: 409, priceChanged: true, pricingQuotes: serverQuotes,
            error: 'Ticket price changed. Review the updated total before confirming.' };
        }
        pricingSnapshot = {
          quotes, ticketTotal: Number(quotes.reduce((n, q) => n + q.total, 0).toFixed(2)),
          discount: Number(quotes.reduce((n, q) => n + q.discount, 0).toFixed(2)),
          calculatedAt: new Date().toISOString()
        };
      }
    }

    let resolvedCompanyMeta = null;
    let resolvedBranchMeta = null;
    try {
      const companies = (typeof db.getCompanies === 'function' ? db.getCompanies() : []) || [];
      if (resolvedCompanyId) {
        resolvedCompanyMeta = companies.find(c => c && c.id === resolvedCompanyId) || null;
      }
      if (!resolvedCompanyMeta && bookingData.branchId) {
        resolvedCompanyMeta = companies.find(c => c && Array.isArray(c.branches) && c.branches.some(b => b && b.id === bookingData.branchId)) || null;
        if (resolvedCompanyMeta && !resolvedCompanyId) resolvedCompanyId = resolvedCompanyMeta.id;
      }
      if (resolvedCompanyMeta && bookingData.branchId && Array.isArray(resolvedCompanyMeta.branches)) {
        resolvedBranchMeta = resolvedCompanyMeta.branches.find(b => b && b.id === bookingData.branchId) || null;
      }
    } catch (_) {}

    let resolvedScreenMeta = null;
    let resolvedShowMeta = null;
    try {
      const schedules = (typeof db.getMovieSchedules === 'function' ? db.getMovieSchedules() : []) || [];
      if (bookingData.showId) {
        resolvedShowMeta = schedules.find(s => s && s.id === bookingData.showId) || null;
      }
      const targetScreenId = bookingData.screenId || (resolvedShowMeta && resolvedShowMeta.screenId) || null;
      const screens = (typeof db.getCinemaScreens === 'function' ? db.getCinemaScreens() : []) || [];
      if (targetScreenId) {
        resolvedScreenMeta = screens.find(s => s && s.id === targetScreenId) || null;
      }
      if (!resolvedScreenMeta && resolvedBranchMeta && bookingData.screenName) {
        resolvedScreenMeta = screens.find(s => s && s.branchId === resolvedBranchMeta.id &&
          String(s.name || '').trim().toLowerCase() === String(bookingData.screenName || '').trim().toLowerCase()) || null;
      }
    } catch (_) {}

    const resolvedScreenId = (resolvedScreenMeta && resolvedScreenMeta.id) || (resolvedShowMeta && resolvedShowMeta.screenId) || bookingData.screenId || null;
    const resolvedScreenName = (resolvedScreenMeta && resolvedScreenMeta.name) || (resolvedShowMeta && resolvedShowMeta.screenName) || bookingData.screenName || bookingData.screen || '';
    const seatListForClasses = requestedSeats.length ? requestedSeats : normalizeSeats(bookingData);
    const seatClasses = { ...(bookingData.seatClasses && typeof bookingData.seatClasses === 'object' ? bookingData.seatClasses : {}) };
    const rowCatMap = {};
    if (resolvedScreenMeta && resolvedScreenMeta.layout && Array.isArray(resolvedScreenMeta.layout.rows)) {
      for (const r of resolvedScreenMeta.layout.rows) {
        const rl = r && (r.row || r.label);
        if (rl && r.category) rowCatMap[String(rl).trim().toUpperCase()] = String(r.category).trim().toUpperCase();
      }
    }
    for (const sCode of seatListForClasses) {
      if (!seatClasses[sCode]) {
        const rowMatch = String(sCode).match(/^([A-Z]+)/i);
        const rowLbl = rowMatch ? rowMatch[1].toUpperCase() : '';
        if (rowLbl && rowCatMap[rowLbl]) seatClasses[sCode] = rowCatMap[rowLbl];
        else if (bookingData.seatClass) seatClasses[sCode] = String(bookingData.seatClass).trim().toUpperCase();
      }
    }
    const uniqueSeatClasses = [...new Set(Object.values(seatClasses).filter(Boolean))];
    const seatClassSummary = bookingData.seatClassSummary || uniqueSeatClasses.join(', ') || (bookingData.seatClass ? String(bookingData.seatClass).trim().toUpperCase() : '');

    const ticketNumber = String(bookingData.ticketNumber || '').trim() || ('TKT-' + ref.replace(/^RC/i, '').slice(0, 10));
    const qrPayload = JSON.stringify({
      ref,
      ticketNumber,
      companyId: resolvedCompanyId || bookingData.companyId || null,
      branchId: bookingData.branchId || null,
      screenId: resolvedScreenId,
      screenName: resolvedScreenName || null,
      showDate: bookingData.showDate || null,
      seats: requestedSeats.length ? requestedSeats : bookingData.seats
    });

    const newBooking = {
      ...bookingData,
      id: 'booking_' + randomUUID(),
      ticketNumber,
      qrCode: bookingData.qrCode || qrPayload,
      screenId: resolvedScreenId,
      screenName: resolvedScreenName,
      seatClasses,
      seatClassSummary,
      companyName: (resolvedCompanyMeta && (resolvedCompanyMeta.name || resolvedCompanyMeta.companyName)) || bookingData.companyName || '',
      branchName: (resolvedBranchMeta && (resolvedBranchMeta.name || resolvedBranchMeta.branchName)) || bookingData.branchName || '',
      branchAddress: (resolvedBranchMeta && resolvedBranchMeta.address) || bookingData.branchAddress || '',
      gstin: (resolvedBranchMeta && resolvedBranchMeta.gstin) || (resolvedCompanyMeta && resolvedCompanyMeta.gstin) || bookingData.gstin || '',
      legalEntityName: (resolvedBranchMeta && resolvedBranchMeta.legalEntityName) || (resolvedCompanyMeta && (resolvedCompanyMeta.legalEntityName || resolvedCompanyMeta.name)) || bookingData.legalEntityName || '',
      pricingSnapshot,
      ...(pricingSnapshot ? {
        ticketSubtotal: pricingSnapshot.ticketTotal,
        discountAmount: pricingSnapshot.discount,
        totalAmount: Number((pricingSnapshot.ticketTotal + Number(bookingData.convenienceFee || 0) +
          Number(bookingData.cgst || 0) + Number(bookingData.sgst || 0) + Number(bookingData.foodTotal || 0)).toFixed(2))
      } : {}),
      companyId: resolvedCompanyId || bookingData.companyId || null,
      showId: bookingData.showId || showKey,
      seats: requestedSeats.length ? requestedSeats : bookingData.seats,
      bookingReference: ref,
      status: bookingData.status === 'pending' ? 'pending' : 'confirmed',
      confirmedAt: new Date().toISOString()
    };

    try {
      await db.async.insertBooking(newBooking);

      // Auto-record E-Bill / Invoice so every ticket booking appears in E-Bill & Invoices
      if (typeof db.getEBills === 'function' && typeof db.saveEBills === 'function') {
        const ebills = db.getEBills() || [];
        if (!ebills.some(eb => eb && eb.bookingReference === ref)) {
          const billingDate = new Date().toISOString().slice(0, 10);
          const dateCompact = billingDate.replaceAll('-', '');
          const seq = String(ebills.length + 1).padStart(3, '0');
          const randSuffix = String(Date.now()).slice(-4);
          const grandTotal = Number(Number(newBooking.totalAmount || newBooking.amount || 0).toFixed(2));
          const cgst = Number(Number(newBooking.cgst || 0).toFixed(2));
          const sgst = Number(Number(newBooking.sgst || 0).toFixed(2));
          const totalTax = Number((cgst + sgst).toFixed(2));
          const taxableAmount = Number(Math.max(0, grandTotal - totalTax).toFixed(2));
          const seatLabel = requestedSeats.length ? requestedSeats.join(', ') : String(newBooking.seat || 'Seat');
          const items = [{
            name: `${newBooking.movieTitle || newBooking.movie || 'Movie Ticket'} (${seatLabel})`,
            qty: Math.max(1, requestedSeats.length || 1),
            price: Number((taxableAmount / Math.max(1, requestedSeats.length || 1)).toFixed(2))
          }];
          if (Array.isArray(newBooking.foodItems)) {
            for (const fi of newBooking.foodItems) {
              if (fi && fi.name) {
                items.push({
                  name: String(fi.name),
                  qty: Math.max(1, Number(fi.quantity || fi.qty || 1)),
                  price: Math.max(0, Number(fi.price || 0))
                });
              }
            }
          }
          const newBill = {
            id: 'eb-' + Date.now() + '-' + randSuffix,
            companyId: newBooking.companyId || null,
            branchId: newBooking.branchId || null,
            bookingReference: ref,
            billNumber: `EB-${dateCompact}-${seq}`,
            invoiceNumber: `RC-INV-${dateCompact.slice(0, 4)}-${1001 + ebills.length}-${randSuffix.slice(-2)}`,
            customerName: String(newBooking.customerName || 'Walk-in Guest').trim(),
            mobileNumber: String(newBooking.customerMobile || newBooking.customerPhone || newBooking.phone || '').trim() || 'N/A',
            customerEmail: String(newBooking.customerEmail || '').trim(),
            billingDate,
            items,
            gstRate: totalTax > 0 && taxableAmount > 0 ? Number(((totalTax / taxableAmount) * 100).toFixed(2)) : 18,
            discountType: 'flat',
            discountValue: Number(newBooking.discountAmount || 0),
            discountAmount: Number(newBooking.discountAmount || 0),
            subtotal: taxableAmount,
            taxableAmount,
            cgst,
            sgst,
            totalTax,
            grandTotal,
            paymentStatus: 'Paid',
            paidAmount: grandTotal,
            balanceDue: 0,
            notes: `Auto-generated from Ticket Booking ${ref}`,
            createdAt: newBooking.confirmedAt
          };
          ebills.unshift(newBill);
          db.saveEBills(ebills);
        }
      }

      // Auto-record Box Office transaction for online/kiosk bookings so Box Office POS ledger stays synced
      if (newBooking.channel !== 'Box Office' && typeof db.readJson === 'function' && typeof db.writeJson === 'function') {
        const erpPath = path.join(getDataDir(), 'erp_records.json');
        const erpRecords = db.readJson(erpPath) || [];
        if (!erpRecords.some(r => r && r.type === 'boxoffice_transactions' && r.payload?.bookingRef === ref)) {
          erpRecords.unshift({
            id: 'btx_' + Date.now().toString(36),
            type: 'boxoffice_transactions',
            companyId: newBooking.companyId || null,
            branchId: newBooking.branchId || null,
            createdBy: newBooking.customerName || 'Online Customer',
            createdAt: newBooking.confirmedAt,
            payload: {
              bookingRef: ref,
              movieTitle: newBooking.movieTitle || newBooking.movie || 'Movie Ticket',
              seats: requestedSeats,
              paymentMethod: String(newBooking.paymentMethod || newBooking.paymentMode || 'ONLINE').toUpperCase(),
              amount: Number(newBooking.totalAmount || 0),
              channel: newBooking.bookingChannel || newBooking.channel || 'ONLINE_KIOSK',
              status: 'SUCCESS'
            }
          });
          db.writeJson(erpPath, erpRecords);
        }
      }

      if (typeof flushWrites === 'function') await flushWrites();
    } catch (err) {
      console.error('[BookingService] Failed to persist booking to database:', err.message);
      return { ok: false, success: false, statusCode: 500, error: 'Failed to persist booking.' };
    }

    return {
      ok: true,
      success: true,
      statusCode: 200,
      booking: newBooking
    };
  });
}

async function releaseBooking({ bookingReference, showId, seats } = {}) {
  const bookings = getBookings();
  let updated = 0;
  const targetSeats = Array.isArray(seats) ? seats.map(s => String(s).trim().toUpperCase()) : [];

  for (const b of [...bookings]) {
    if (!b || typeof b !== 'object') continue;
    if (bookingReference && b.bookingReference === bookingReference) {
      await db.async.updateBooking(b, { status: 'released', releasedAt: new Date().toISOString() });
      updated++;
    } else if (showId && resolveShowKey(b) === String(showId).trim().toLowerCase() && targetSeats.length > 0) {
      const bSeats = normalizeSeats(b);
      if (bSeats.some(s => targetSeats.includes(s)) && b.status !== 'released') {
        await db.async.updateBooking(b, { status: 'released', releasedAt: new Date().toISOString() });
        updated++;
      }
    }
  }
  return { ok: true, releasedCount: updated };
}

const ticketEntryLocks = new Map();

function withTicketEntryLock(lockKey, fn) {
  const key = String(lockKey || 'default').trim().toLowerCase();
  const prev = ticketEntryLocks.get(key) || Promise.resolve();
  let release;
  const next = new Promise(resolve => { release = resolve; });
  const queued = prev.then(() => next, () => next);
  ticketEntryLocks.set(key, queued);
  return prev.then(fn, fn).finally(() => {
    release();
    if (ticketEntryLocks.get(key) === queued) ticketEntryLocks.delete(key);
  });
}

function getErpRecordsPath() {
  return path.join(getDataDir(), 'erp_records.json');
}

function readErpRecordsSafe() {
  try {
    return (typeof db.readJson === 'function' ? db.readJson(getErpRecordsPath()) : []) || [];
  } catch (_) {
    return [];
  }
}

async function writeErpRecordsSafe(records) {
  if (typeof db.writeJson === 'function') {
    await db.writeJson(getErpRecordsPath(), records);
  }
  if (typeof db.flushWrites === 'function') await db.flushWrites();
}

function normalizeScreenToken(val) {
  return String(val || '').trim().toLowerCase().replace(/[^a-z0-9]/g, '');
}

function extractTicketCode(rawInput) {
  const raw = String(rawInput || '').trim();
  if (!raw) return '';
  if (raw.startsWith('{') && raw.endsWith('}')) {
    try {
      const parsed = JSON.parse(raw);
      return String(parsed.ticketNumber || parsed.ref || parsed.bookingReference || parsed.bookingId || parsed.id || raw).trim();
    } catch (_) {}
  }
  return raw;
}

function getEntryGates({ companyId, branchId } = {}) {
  const records = readErpRecordsSafe();
  return records
    .filter(r => r && r.type === 'entry_gates')
    .filter(r => !companyId || !r.companyId || r.companyId === companyId)
    .filter(r => !branchId || !r.branchId || r.branchId === branchId)
    .map(r => ({ id: r.id, companyId: r.companyId, branchId: r.branchId, ...r.payload, updatedAt: r.updatedAt || r.createdAt }));
}

async function saveEntryGate({ companyId, branchId, body = {}, actor = {} } = {}) {
  const name = String(body.name || '').trim();
  const gateMode = String(body.gateMode || 'AUDITORIUM').toUpperCase() === 'COMMON_ENTRANCE' ? 'COMMON_ENTRANCE' : 'AUDITORIUM';
  const screenId = gateMode === 'COMMON_ENTRANCE' ? null : String(body.screenId || '').trim() || null;
  if (!name) return { ok: false, statusCode: 400, error: 'Gate name is required.' };
  if (gateMode === 'AUDITORIUM' && !screenId) {
    return { ok: false, statusCode: 400, error: 'Auditorium gate must be assigned to a specific screen.' };
  }
  const screens = (typeof db.getCinemaScreens === 'function' ? db.getCinemaScreens() : []) || [];
  let screen = null;
  if (screenId) {
    screen = screens.find(s => s && s.id === screenId && (!companyId || !s.companyId || s.companyId === companyId) && (!branchId || !s.branchId || s.branchId === branchId));
    if (!screen) return { ok: false, statusCode: 404, error: 'Assigned screen not found for this branch.' };
  }
  const records = readErpRecordsSafe();
  const gateId = String(body.id || '').trim() || ('gate_' + randomUUID().slice(0, 8));
  const payload = {
    name,
    gateMode,
    screenId,
    screenName: screen ? screen.name : (gateMode === 'COMMON_ENTRANCE' ? 'Common Entrance' : String(body.screenName || '')),
    active: body.active !== false,
    assignedStaff: String(body.assignedStaff || '').trim(),
    deviceLabel: String(body.deviceLabel || '').trim()
  };
  const now = new Date().toISOString();
  const idx = records.findIndex(r => r && r.type === 'entry_gates' && r.id === gateId && (!companyId || r.companyId === companyId));
  if (idx !== -1) {
    records[idx] = { ...records[idx], branchId: branchId || records[idx].branchId || null, updatedAt: now, updatedBy: actor?.name || 'Manager', payload };
  } else {
    records.unshift({
      id: gateId,
      type: 'entry_gates',
      companyId: companyId || null,
      branchId: branchId || (screen && screen.branchId) || null,
      createdBy: actor?.name || 'Manager',
      createdAt: now,
      updatedAt: now,
      payload
    });
  }
  await writeErpRecordsSafe(records);
  return { ok: true, gate: { id: gateId, companyId: companyId || null, branchId: branchId || (screen && screen.branchId) || null, ...payload } };
}

async function deleteEntryGate({ companyId, gateId } = {}) {
  const records = readErpRecordsSafe();
  const next = records.filter(r => !(r && r.type === 'entry_gates' && r.id === gateId && (!companyId || r.companyId === companyId)));
  if (next.length === records.length) return { ok: false, statusCode: 404, error: 'Gate not found.' };
  await writeErpRecordsSafe(next);
  return { ok: true };
}

function getGateScanLogs({ companyId, branchId, limit = 100 } = {}) {
  const records = readErpRecordsSafe();
  return records
    .filter(r => r && r.type === 'gate_scan_logs')
    .filter(r => !companyId || !r.companyId || r.companyId === companyId)
    .filter(r => !branchId || !r.branchId || r.branchId === branchId)
    .slice(0, Math.max(1, Number(limit) || 100))
    .map(r => ({ id: r.id, companyId: r.companyId, branchId: r.branchId, createdAt: r.createdAt, ...r.payload }));
}

async function appendGateScanLog({ companyId, branchId, payload }) {
  const records = readErpRecordsSafe();
  records.unshift({
    id: 'glog_' + randomUUID().slice(0, 10),
    type: 'gate_scan_logs',
    companyId: companyId || null,
    branchId: branchId || null,
    createdAt: new Date().toISOString(),
    payload
  });
  await writeErpRecordsSafe(records);
}

async function validateTicketEntry({
  ticketCode,
  companyId,
  branchId,
  gateId,
  gateName,
  screenId,
  screenName,
  showTime,
  gateMode,
  override,
  overrideReason,
  actor,
  isManagerOrAbove,
  isServiceProvider
} = {}) {
  const code = extractTicketCode(ticketCode);
  if (!code) {
    return { ok: false, statusCode: 400, status: 'INVALID', error: 'Ticket code or Booking ID is required.' };
  }

  // Resolve configured gate if gateId provided
  let resolvedGateName = String(gateName || 'Main Gate #1').trim();
  let resolvedGateMode = String(gateMode || 'AUDITORIUM').toUpperCase() === 'COMMON_ENTRANCE' ? 'COMMON_ENTRANCE' : 'AUDITORIUM';
  let resolvedGateScreenId = String(screenId || '').trim() || null;
  let resolvedGateScreenName = String(screenName || '').trim() || null;
  let resolvedGateBranchId = branchId ? String(branchId).trim() : null;

  if (gateId) {
    const gates = getEntryGates({ companyId });
    const g = gates.find(x => x.id === gateId);
    if (!g) {
      return { ok: false, statusCode: 404, status: 'GATE_NOT_FOUND', error: 'Configured entry gate not found for this cinema.' };
    }
    if (g.active === false) {
      return { ok: false, statusCode: 403, status: 'GATE_DISABLED', error: `Gate "${g.name}" is currently inactive.` };
    }
    resolvedGateName = g.name || resolvedGateName;
    resolvedGateMode = g.gateMode || resolvedGateMode;
    resolvedGateScreenId = g.screenId || resolvedGateScreenId;
    resolvedGateScreenName = g.screenName || resolvedGateScreenName;
    resolvedGateBranchId = g.branchId || resolvedGateBranchId;
  }

  if (resolvedGateScreenId && !resolvedGateScreenName) {
    const screens = (typeof db.getCinemaScreens === 'function' ? db.getCinemaScreens() : []) || [];
    const sc = screens.find(s => s && s.id === resolvedGateScreenId && (!companyId || !s.companyId || s.companyId === companyId));
    if (sc) resolvedGateScreenName = sc.name;
  }

  const codeLower = code.toLowerCase();
  const initialList = (typeof db.getBookings === 'function' ? db.getBookings() : []) || [];
  const matchedInitial = initialList.find(b => b && (
    String(b.id || '').toLowerCase() === codeLower ||
    String(b.bookingRef || '').toLowerCase() === codeLower ||
    String(b.bookingReference || '').toLowerCase() === codeLower ||
    String(b.ticketNumber || '').toLowerCase() === codeLower
  ));

  if (!matchedInitial) {
    await appendGateScanLog({
      companyId,
      branchId: resolvedGateBranchId,
      payload: { ticketCode: code, gateName: resolvedGateName, gateMode: resolvedGateMode, screenId: resolvedGateScreenId, status: 'INVALID', reason: 'Ticket not found', staffName: actor?.name || actor?.username || 'Gate Operator' }
    });
    return { ok: false, statusCode: 404, status: 'INVALID', error: `No valid ticket found for "${code}".` };
  }

  // Tenant isolation check
  if (!isServiceProvider && companyId && matchedInitial.companyId && matchedInitial.companyId !== companyId) {
    await appendGateScanLog({
      companyId,
      branchId: resolvedGateBranchId,
      payload: { ticketCode: code, gateName: resolvedGateName, gateMode: resolvedGateMode, screenId: resolvedGateScreenId, status: 'TENANT_DENIED', reason: 'Cross-tenant ticket rejected', staffName: actor?.name || actor?.username || 'Gate Operator' }
    });
    return { ok: false, statusCode: 403, status: 'TENANT_DENIED', error: 'Access denied: Ticket belongs to a different cinema tenant.' };
  }

  const lockKey = matchedInitial.id || matchedInitial.bookingReference || codeLower;
  return withTicketEntryLock(lockKey, async () => {
    const bookings = (typeof db.getBookings === 'function' ? db.getBookings() : []) || [];
    const idx = bookings.findIndex(b => b && b.id === matchedInitial.id);
    if (idx === -1) {
      return { ok: false, statusCode: 404, status: 'INVALID', error: `No valid ticket found for "${code}".` };
    }
    const bk = bookings[idx];
    const staffName = actor?.name || actor?.username || 'Gate Operator';
    const now = new Date().toISOString();
    const bkStatus = String(bk.status || '').toUpperCase();
    const payStatus = String(bk.paymentStatus || '').toUpperCase();

    if (bkStatus === 'CANCELLED' || bkStatus === 'CANCELED' || bkStatus === 'REFUNDED' || bkStatus === 'RELEASED') {
      await appendGateScanLog({
        companyId: bk.companyId || companyId,
        branchId: resolvedGateBranchId || bk.branchId,
        payload: { bookingId: bk.id, bookingReference: bk.bookingReference || bk.bookingRef, ticketNumber: bk.ticketNumber, movie: bk.movieTitle || bk.movie, gateName: resolvedGateName, status: 'CANCELLED', reason: 'Booking cancelled/refunded', staffName }
      });
      return { ok: false, statusCode: 400, status: 'CANCELLED', error: `Ticket ${code} was cancelled/refunded.` };
    }

    if (bkStatus === 'PENDING' || ['FAILED', 'PENDING', 'UNPAID', 'REJECTED'].includes(payStatus)) {
      await appendGateScanLog({
        companyId: bk.companyId || companyId,
        branchId: resolvedGateBranchId || bk.branchId,
        payload: { bookingId: bk.id, bookingReference: bk.bookingReference || bk.bookingRef, ticketNumber: bk.ticketNumber, movie: bk.movieTitle || bk.movie, gateName: resolvedGateName, status: 'UNPAID', reason: 'Payment incomplete or pending', staffName }
      });
      return { ok: false, statusCode: 402, status: 'UNPAID', error: `Ticket ${code} payment is incomplete or pending.` };
    }

    // Branch isolation check
    if (resolvedGateBranchId && bk.branchId && bk.branchId !== resolvedGateBranchId) {
      await appendGateScanLog({
        companyId: bk.companyId || companyId,
        branchId: resolvedGateBranchId,
        payload: { bookingId: bk.id, bookingReference: bk.bookingReference || bk.bookingRef, ticketNumber: bk.ticketNumber, movie: bk.movieTitle || bk.movie, gateName: resolvedGateName, status: 'WRONG_BRANCH', reason: `Ticket belongs to branch ${bk.branchName || bk.branchId}`, staffName }
      });
      return {
        ok: false,
        statusCode: 403,
        status: 'WRONG_BRANCH',
        error: `Wrong Branch — This ticket is valid for ${bk.branchName || bk.branchId} only.`
      };
    }

    // Show date expiry check (reject past dates unless manager override)
    const showDateIso = String(bk.showDate || '').slice(0, 10);
    const todayIso = now.slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(showDateIso) && showDateIso < todayIso && !override) {
      await appendGateScanLog({
        companyId: bk.companyId || companyId,
        branchId: resolvedGateBranchId || bk.branchId,
        payload: { bookingId: bk.id, bookingReference: bk.bookingReference || bk.bookingRef, ticketNumber: bk.ticketNumber, movie: bk.movieTitle || bk.movie, gateName: resolvedGateName, status: 'EXPIRED', reason: `Show date ${showDateIso} has passed`, staffName }
      });
      return {
        ok: false,
        statusCode: 400,
        status: 'EXPIRED',
        error: `Ticket expired — Show date was ${showDateIso}.`
      };
    }

    // Resolve ticket screen (from booking or linked schedule)
    let ticketScreenId = bk.screenId || null;
    let ticketScreenName = bk.screenName || bk.screen || '';
    if ((!ticketScreenId || !ticketScreenName) && bk.showId && typeof db.getMovieSchedules === 'function') {
      const sch = (db.getMovieSchedules() || []).find(s => s && s.id === bk.showId);
      if (sch) {
        if (!ticketScreenId) ticketScreenId = sch.screenId || null;
        if (!ticketScreenName) ticketScreenName = sch.screenName || '';
      }
    }

    // Screen-specific validation for Auditorium gates
    if (resolvedGateMode !== 'COMMON_ENTRANCE' && (resolvedGateScreenId || resolvedGateScreenName)) {
      const hasTicketScreen = Boolean(ticketScreenId || ticketScreenName);
      if (hasTicketScreen) {
        const idMatch = resolvedGateScreenId && ticketScreenId && ticketScreenId === resolvedGateScreenId;
        const nameMatch = resolvedGateScreenName && ticketScreenName &&
          normalizeScreenToken(ticketScreenName) === normalizeScreenToken(resolvedGateScreenName);
        if (!idMatch && !nameMatch) {
          const expectedLabel = ticketScreenName || ticketScreenId;
          await appendGateScanLog({
            companyId: bk.companyId || companyId,
            branchId: resolvedGateBranchId || bk.branchId,
            payload: {
              bookingId: bk.id,
              bookingReference: bk.bookingReference || bk.bookingRef,
              ticketNumber: bk.ticketNumber,
              movie: bk.movieTitle || bk.movie,
              ticketScreenId,
              ticketScreenName: expectedLabel,
              gateId: gateId || null,
              gateName: resolvedGateName,
              gateScreenId: resolvedGateScreenId,
              gateScreenName: resolvedGateScreenName,
              status: 'WRONG_SCREEN',
              reason: `Wrong Screen — valid for ${expectedLabel}`,
              staffName
            }
          });
          return {
            ok: false,
            statusCode: 403,
            status: 'WRONG_SCREEN',
            expectedScreenId: ticketScreenId,
            expectedScreenName: expectedLabel,
            gateScreenId: resolvedGateScreenId,
            gateScreenName: resolvedGateScreenName,
            error: `Wrong Screen — This ticket is valid for ${expectedLabel} only.`,
            booking: bk
          };
        }
      }
    }

    // Showtime-specific validation when gate is enforcing an active showtime
    const cleanGateShowTime = String(showTime || '').trim();
    const ticketShowTime = String(bk.showtime || bk.showTime || '').trim();
    if (cleanGateShowTime && ticketShowTime && normalizedShowTime(cleanGateShowTime) !== normalizedShowTime(ticketShowTime) && !override) {
      await appendGateScanLog({
        companyId: bk.companyId || companyId,
        branchId: resolvedGateBranchId || bk.branchId,
        payload: {
          bookingId: bk.id,
          bookingReference: bk.bookingReference || bk.bookingRef,
          ticketNumber: bk.ticketNumber,
          movie: bk.movieTitle || bk.movie,
          ticketShowTime,
          gateShowTime: cleanGateShowTime,
          gateName: resolvedGateName,
          status: 'WRONG_SHOWTIME',
          reason: `Wrong Showtime — valid for ${ticketShowTime}`,
          staffName
        }
      });
      return {
        ok: false,
        statusCode: 403,
        status: 'WRONG_SHOWTIME',
        expectedShowTime: ticketShowTime,
        gateShowTime: cleanGateShowTime,
        error: `Wrong Showtime — This ticket is valid for ${ticketShowTime} only.`,
        booking: bk
      };
    }

    // One-time scan lock & manager override
    if (bk.gateCheckedIn) {
      if (override === true) {
        if (!isManagerOrAbove) {
          return {
            ok: false,
            statusCode: 403,
            status: 'OVERRIDE_FORBIDDEN',
            error: 'Only a Manager or Admin can authorize an exceptional re-entry override.'
          };
        }
        const cleanReason = String(overrideReason || '').trim();
        if (cleanReason.length < 3) {
          return {
            ok: false,
            statusCode: 400,
            status: 'OVERRIDE_REASON_REQUIRED',
            error: 'An override reason (at least 3 characters) is required for re-entry.'
          };
        }
        const history = Array.isArray(bk.scanHistory) ? [...bk.scanHistory] : [];
        history.push({
          action: 'OVERRIDE_ENTRY',
          gateId: gateId || null,
          gateName: resolvedGateName,
          gateMode: resolvedGateMode,
          screenId: resolvedGateScreenId,
          screenName: resolvedGateScreenName || ticketScreenName,
          staffName,
          reason: cleanReason,
          at: now
        });
        bk.scanHistory = history;
        bk.entryCount = Number(bk.entryCount || 1) + 1;
        bk.lastOverrideAt = now;
        bk.lastOverrideBy = staffName;
        bk.lastOverrideReason = cleanReason;
        bookings[idx] = bk;
        if (db.saveBookings) db.saveBookings(bookings);
        if (db.flushWrites) await db.flushWrites();
        await appendGateScanLog({
          companyId: bk.companyId || companyId,
          branchId: resolvedGateBranchId || bk.branchId,
          payload: {
            bookingId: bk.id,
            bookingReference: bk.bookingReference || bk.bookingRef,
            ticketNumber: bk.ticketNumber,
            movie: bk.movieTitle || bk.movie,
            ticketScreenId,
            ticketScreenName,
            gateName: resolvedGateName,
            gateMode: resolvedGateMode,
            status: 'OVERRIDE_VALID',
            reason: cleanReason,
            staffName
          }
        });
        return { ok: true, statusCode: 200, status: 'OVERRIDE_VALID', override: true, booking: bk };
      }

      await appendGateScanLog({
        companyId: bk.companyId || companyId,
        branchId: resolvedGateBranchId || bk.branchId,
        payload: {
          bookingId: bk.id,
          bookingReference: bk.bookingReference || bk.bookingRef,
          ticketNumber: bk.ticketNumber,
          movie: bk.movieTitle || bk.movie,
          ticketScreenId,
          ticketScreenName,
          gateName: resolvedGateName,
          gateMode: resolvedGateMode,
          status: 'DUPLICATE',
          reason: `Already scanned at ${bk.gateName || 'Gate'} (${bk.gateCheckedInAt || ''})`,
          staffName
        }
      });
      return {
        ok: false,
        statusCode: 409,
        duplicate: true,
        status: 'DUPLICATE',
        firstScannedAt: bk.gateCheckedInAt || null,
        firstScannedGate: bk.gateName || 'Gate',
        firstScannedBy: bk.gateCheckedInBy || null,
        error: `Ticket Already Used — Scanned at ${bk.gateName || 'Gate'} (${bk.gateCheckedInAt || ''})${bk.gateCheckedInBy ? ' by ' + bk.gateCheckedInBy : ''}.`,
        booking: bk
      };
    }

    // Common entrance pre-check (does not lock out auditorium gate, unless already gateCheckedIn)
    if (resolvedGateMode === 'COMMON_ENTRANCE') {
      const history = Array.isArray(bk.scanHistory) ? [...bk.scanHistory] : [];
      history.push({
        action: 'COMMON_ENTRANCE_PRECHECK',
        gateId: gateId || null,
        gateName: resolvedGateName,
        gateMode: resolvedGateMode,
        staffName,
        at: now
      });
      bk.commonEntranceCheckedIn = true;
      bk.commonEntranceAt = now;
      bk.commonEntranceGate = resolvedGateName;
      bk.scanHistory = history;
      bookings[idx] = bk;
      if (db.saveBookings) db.saveBookings(bookings);
      if (db.flushWrites) await db.flushWrites();
      await appendGateScanLog({
        companyId: bk.companyId || companyId,
        branchId: resolvedGateBranchId || bk.branchId,
        payload: {
          bookingId: bk.id,
          bookingReference: bk.bookingReference || bk.bookingRef,
          ticketNumber: bk.ticketNumber,
          movie: bk.movieTitle || bk.movie,
          ticketScreenId,
          ticketScreenName,
          gateName: resolvedGateName,
          gateMode: resolvedGateMode,
          status: 'PRECHECK_VALID',
          staffName
        }
      });
      return { ok: true, statusCode: 200, status: 'PRECHECK_VALID', precheck: true, booking: bk };
    }

    // First-time valid Auditorium entry
    const history = Array.isArray(bk.scanHistory) ? [...bk.scanHistory] : [];
    history.push({
      action: 'ENTRY_VALID',
      gateId: gateId || null,
      gateName: resolvedGateName,
      gateMode: resolvedGateMode,
      screenId: resolvedGateScreenId || ticketScreenId,
      screenName: resolvedGateScreenName || ticketScreenName,
      staffName,
      at: now
    });
    bk.gateCheckedIn = true;
    bk.gateCheckedInAt = now;
    bk.gateName = resolvedGateName;
    bk.gateId = gateId || null;
    bk.gateScreenId = resolvedGateScreenId || ticketScreenId || null;
    bk.gateCheckedInBy = staffName;
    bk.entryCount = Number(bk.entryCount || 0) + 1;
    bk.scanHistory = history;
    bookings[idx] = bk;
    if (db.saveBookings) db.saveBookings(bookings);
    if (db.flushWrites) await db.flushWrites();

    await appendGateScanLog({
      companyId: bk.companyId || companyId,
      branchId: resolvedGateBranchId || bk.branchId,
      payload: {
        bookingId: bk.id,
        bookingReference: bk.bookingReference || bk.bookingRef,
        ticketNumber: bk.ticketNumber,
        movie: bk.movieTitle || bk.movie,
        ticketScreenId,
        ticketScreenName,
        gateName: resolvedGateName,
        gateMode: resolvedGateMode,
        status: 'VALID',
        staffName
      }
    });
    return { ok: true, statusCode: 200, status: 'VALID', booking: bk };
  });
}

module.exports = {
  confirmBooking,
  releaseBooking,
  bookedSeatsForSchedule,
  validateTicketEntry,
  getEntryGates,
  saveEntryGate,
  deleteEntryGate,
  getGateScanLogs
};
