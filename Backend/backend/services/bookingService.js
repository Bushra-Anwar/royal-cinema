const { getBookings, saveBookings, flushWrites } = require('../database/db');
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
    const newBooking = {
      ...bookingData,
      showId: bookingData.showId || showKey,
      seats: requestedSeats.length ? requestedSeats : bookingData.seats,
      bookingReference: ref,
      status: bookingData.status === 'pending' ? 'pending' : 'confirmed',
      confirmedAt: new Date().toISOString()
    };

    try {
      bookings.unshift(newBooking);
      saveBookings(bookings.slice(0, 500));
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
