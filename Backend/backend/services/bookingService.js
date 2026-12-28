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

    const ticketNumber = String(bookingData.ticketNumber || '').trim() || ('TKT-' + ref.replace(/^RC/i, '').slice(0, 10));
    const qrPayload = JSON.stringify({
      ref,
      ticketNumber,
      companyId: resolvedCompanyId || bookingData.companyId || null,
      branchId: bookingData.branchId || null,
      showDate: bookingData.showDate || null,
      seats: requestedSeats.length ? requestedSeats : bookingData.seats
    });

    const newBooking = {
      ...bookingData,
      id: 'booking_' + randomUUID(),
      ticketNumber,
      qrCode: bookingData.qrCode || qrPayload,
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

module.exports = {
  confirmBooking,
  releaseBooking,
  bookedSeatsForSchedule
};
