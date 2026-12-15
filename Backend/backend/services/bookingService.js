const path = require('node:path');
const db = require('../database/db');
const { getBookings, saveBookings, flushWrites } = db;
const { getDataDir } = require('../config/paths');
const cinemaScreenService = require('./cinemaScreenService');

// Per-show async mutex so concurrent requests for the same show serialize atomically
const showLocks = new Map();

function withShowLock(showKey, fn) {
  const prev = showLocks.get(showKey) || Promise.resolve();
  let release;
  const next = new Promise(resolve => { release = resolve; });
  showLocks.set(showKey, prev.then(() => next, () => next));
  return prev.then(fn, fn).finally(() => {
    release();
    if (showLocks.get(showKey) === next) showLocks.delete(showKey);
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
    `${bookingData.movieTitle || bookingData.movie || 'default'}::${bookingData.showtime || bookingData.showTime || 'default'}::${bookingData.screen || 'audi1'}`
  ).trim().toLowerCase();
}

async function confirmBooking(bookingData = {}) {
  const showKey = resolveShowKey(bookingData);
  return withShowLock(showKey, async () => {
    const requestedSeats = normalizeSeats(bookingData);
    const bookings = getBookings();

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
        if (resolveShowKey(b) !== showKey) continue;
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

    if (String(bookingData.paymentStatus || '').toLowerCase() === 'failed') {
      return {
        ok: false,
        success: false,
        released: true,
        statusCode: 402,
        error: 'Payment failed; temporary seat reservation released.'
      };
    }

    const ref = String(bookingData.bookingReference || '').trim() || ('RC' + Date.now().toString().slice(-8) + Math.floor(10 + Math.random() * 90));
    let resolvedCompanyId = bookingData.companyId || null;
    if (!resolvedCompanyId && (bookingData.screenId || bookingData.branchId)) {
      const allScreens = cinemaScreenService.listScreens({}) || [];
      const matchedScreen = allScreens.find(s =>
        (bookingData.screenId && s.id === bookingData.screenId) ||
        (bookingData.branchId && s.branchId === bookingData.branchId)
      );
      if (matchedScreen && matchedScreen.companyId) {
        resolvedCompanyId = matchedScreen.companyId;
      }
    }

    const newBooking = {
      ...bookingData,
      companyId: resolvedCompanyId || bookingData.companyId || null,
      showId: bookingData.showId || showKey,
      seats: requestedSeats.length ? requestedSeats : bookingData.seats,
      bookingReference: ref,
      status: bookingData.status === 'pending' ? 'pending' : 'confirmed',
      confirmedAt: new Date().toISOString()
    };

    try {
      bookings.unshift(newBooking);
      saveBookings(bookings.slice(0, 500));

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

  for (const b of bookings) {
    if (!b || typeof b !== 'object') continue;
    if (bookingReference && b.bookingReference === bookingReference) {
      b.status = 'released';
      b.releasedAt = new Date().toISOString();
      updated++;
    } else if (showId && resolveShowKey(b) === String(showId).trim().toLowerCase() && targetSeats.length > 0) {
      const bSeats = normalizeSeats(b);
      if (bSeats.some(s => targetSeats.includes(s)) && b.status !== 'released') {
        b.status = 'released';
        b.releasedAt = new Date().toISOString();
        updated++;
      }
    }
  }
  if (updated > 0) {
    saveBookings(bookings);
    if (typeof flushWrites === 'function') await flushWrites();
  }
  return { ok: true, releasedCount: updated };
}

module.exports = {
  confirmBooking,
  releaseBooking
};
