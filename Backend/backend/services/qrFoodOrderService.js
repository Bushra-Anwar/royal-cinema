const crypto = require('node:crypto');
const https = require('node:https');
const db = require('../database/db');
const env = require('../config/env');
const supportRbacService = require('./supportRbacService');
const { SCREEN_LAYOUTS, validateSeatInLayout, getAllSeatsForScreen } = require('../config/seatingLayouts');

const PICKUP_ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ';
const MAX_PICKUP_ATTEMPTS = 5;
const PICKUP_LOCK_MS = 5 * 60 * 1000;
const GST_RATE = 0.05;

function getSecret() {
  const s = String(process.env.QR_PICKUP_SECRET || env.QR_PICKUP_SECRET || '').trim();
  if (!s) throw new Error('[Security Guard] QR_PICKUP_SECRET is not configured.');
  const appSecret = String(process.env.APP_SECRET_KEY || env.APP_SECRET_KEY || '').trim();
  if (appSecret && s === appSecret) {
    throw new Error('[Security Guard] QR_PICKUP_SECRET must be distinct from APP_SECRET_KEY.');
  }
  return s;
}

function getRazorpayConfig() {
  return {
    keyId: (process.env.RAZORPAY_KEY_ID || env.RAZORPAY_KEY_ID || '').trim(),
    keySecret: (process.env.RAZORPAY_KEY_SECRET || env.RAZORPAY_KEY_SECRET || '').trim(),
    webhookSecret: (process.env.RAZORPAY_WEBHOOK_SECRET || env.RAZORPAY_WEBHOOK_SECRET || '').trim()
  };
}

function hmacHex(value, secret = getSecret()) {
  return crypto.createHmac('sha256', String(secret)).update(String(value)).digest('hex');
}

function timingSafeHexEqual(a, b) {
  if (!a || !b) return false;
  const bufA = Buffer.from(String(a), 'utf8');
  const bufB = Buffer.from(String(b), 'utf8');
  if (bufA.length !== bufB.length) return false;
  return crypto.timingSafeEqual(bufA, bufB);
}

function generatePickupCode() {
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += PICKUP_ALPHABET[crypto.randomInt(0, PICKUP_ALPHABET.length)];
  }
  return out;
}

function generateQrToken() {
  return 'rcqr_' + crypto.randomBytes(16).toString('hex');
}

function resolveBranchContext(companyId, branchId) {
  const companies = db.getCompanies() || [];
  for (const c of companies) {
    if (companyId && c.id !== companyId) continue;
    const branches = Array.isArray(c.branches) ? c.branches : [];
    const foundBranch = branches.find(b => b.id === branchId);
    if (foundBranch) {
      return { company: c, branch: foundBranch };
    }
    if (c.id === companyId && !branchId && branches[0]) {
      return { company: c, branch: branches[0] };
    }
  }
  return { company: null, branch: null };
}

function lookupBookingForSeat(refOrPhone) {
  const raw = String(refOrPhone || '').trim();
  if (!raw) {
    return { ok: false, statusCode: 400, code: 'INVALID_INPUT', error: 'Please enter a valid Booking ID or 10-digit Mobile Number.' };
  }
  const normRef = raw.toUpperCase();
  const refDigits = raw.replace(/\D+/g, '').slice(-10);
  const looksLikePhoneOnly = /^\+?\d[\d\s-]{4,}$/.test(raw) && !/^RC|^BK/i.test(raw);
  if (looksLikePhoneOnly && refDigits.length < 10) {
    return { ok: false, statusCode: 400, code: 'INVALID_MOBILE', error: 'Invalid mobile number. Please enter a 10-digit registered mobile number.' };
  }

  const bookings = (db.getBookings ? (db.getBookings() || []) : []).slice().reverse();

  const match = bookings.find(b => {
    if (!b) return false;
    const candidateRefs = [b.id, b.bookingId, b.bookingRef, b.bookingReference, b.ticketCode, b.ref]
      .filter(Boolean)
      .map(v => String(v).toUpperCase().trim());
    const bPhone = String(b.phone || b.mobile || b.customerPhone || b.customerMobile || '').replace(/\D+/g, '').slice(-10);
    return candidateRefs.includes(normRef) || (refDigits.length >= 10 && bPhone && bPhone === refDigits);
  });

  if (!match) {
    return { ok: false, statusCode: 404, code: 'BOOKING_NOT_FOUND', error: 'Booking not found. Please check your Booking ID or registered mobile number.' };
  }

  const statusUpper = String(match.status || 'CONFIRMED').toUpperCase();
  const payUpper = String(match.paymentStatus || '').toUpperCase();
  if (statusUpper === 'CANCELLED') {
    return { ok: false, statusCode: 403, code: 'BOOKING_CANCELLED', error: 'This booking has been cancelled and is not eligible for Seat Delivery.' };
  }
  if (statusUpper === 'REFUNDED' || payUpper === 'REFUNDED') {
    return { ok: false, statusCode: 403, code: 'BOOKING_REFUNDED', error: 'This ticket has been refunded and is not eligible for Seat Delivery.' };
  }
  if (statusUpper === 'RELEASED') {
    return { ok: false, statusCode: 403, code: 'BOOKING_RELEASED', error: 'This seat reservation was released or expired.' };
  }
  if (statusUpper === 'PENDING' || statusUpper === 'FAILED' || payUpper === 'PENDING' || payUpper === 'FAILED') {
    return { ok: false, statusCode: 402, code: 'PAYMENT_PENDING', error: 'Payment for this ticket is pending or failed. Complete ticket payment first.' };
  }

  const rawSeats = Array.isArray(match.seats) && match.seats.length
    ? match.seats.map(s => String(s).toUpperCase().trim()).filter(Boolean)
    : Array.isArray(match.seatCodes) && match.seatCodes.length
      ? match.seatCodes.map(s => String(s).toUpperCase().trim()).filter(Boolean)
      : String(match.seatCode || match.seat || '').split(',').map(s => s.trim().toUpperCase()).filter(Boolean);

  if (rawSeats.length === 0) {
    return { ok: false, statusCode: 400, code: 'SEAT_DETAILS_UNAVAILABLE', error: 'Seat details are unavailable on this booking.' };
  }

  const firstSeat = rawSeats[0] || '';
  const seatMatch = firstSeat.match(/^([A-Z]+)(\d+)$/);
  const row = seatMatch ? seatMatch[1] : String(match.row || 'A').toUpperCase();
  const seatNumber = seatMatch ? seatMatch[2] : String(match.seatNumber || firstSeat.replace(/^[A-Z]+/, '') || '1');

  const companies = db.getCompanies ? (db.getCompanies() || []) : [];
  let company = companies.find(c => c && c.id === match.companyId) || null;
  let branch = company && Array.isArray(company.branches)
    ? company.branches.find(br => br.id === match.branchId) || company.branches[0]
    : null;
  if (!branch) {
    for (const c of companies) {
      const foundB = (c.branches || []).find(br =>
        (match.branchId && br.id === match.branchId) ||
        (match.branchName && String(br.name || '').toLowerCase().includes(String(match.branchName).toLowerCase()))
      );
      if (foundB) { company = c; branch = foundB; break; }
    }
  }

  const savedScreens = db.getCinemaScreens ? (db.getCinemaScreens() || []) : [];
  const bId = branch ? branch.id : (match.branchId || '');
  const scr = savedScreens.find(s =>
    s && (!bId || s.branchId === bId) &&
    (s.id === match.screenId || String(s.name || '').toLowerCase() === String(match.screenName || match.screen || '').toLowerCase())
  );

  let section = match.section || match.category || match.seatCategory || '';
  if (!section && scr && Array.isArray(scr.layout?.rows)) {
    const rObj = scr.layout.rows.find(r => String(r.row || '').toUpperCase() === row);
    if (rObj) section = rObj.category || '';
  }

  return {
    ok: true,
    booking: {
      bookingId: match.bookingRef || match.bookingReference || match.id || match.bookingId || normRef,
      companyId: company ? company.id : (match.companyId || ''),
      branchId: bId,
      branchName: branch ? branch.name : (match.branchName || ''),
      screenId: scr ? scr.id : (match.screenId || 'SCREEN_1'),
      screenName: scr ? scr.name : (match.screenName || match.screen || ''),
      section: section || 'Recliner',
      row,
      seatNumber,
      seatLabel: firstSeat || `${row}${seatNumber}`,
      seats: rawSeats,
      customerName: match.customerName || 'Guest',
      movieName: match.movieName || match.movieTitle || 'Now Showing',
      showDate: match.showDate || '',
      showTime: match.showTime || match.showtime || '',
      ticketStatus: statusUpper
    }
  };
}

function verifyBookingForSeatDelivery(refOrPhone, { qrToken = null } = {}) {
  const res = lookupBookingForSeat(refOrPhone);
  if (!res.ok) return res;
  const bk = res.booking;

  if (qrToken) {
    const qrRes = resolveQrSeat(qrToken, { recordScan: false });
    if (!qrRes.ok) return qrRes;
    const scannedLabel = String(qrRes.seat.seatLabel || '').trim().toUpperCase();
    const bookedSeats = Array.isArray(bk.seats) && bk.seats.length
      ? bk.seats.map(s => String(s).trim().toUpperCase())
      : [String(bk.seatLabel || '').trim().toUpperCase()];
    if (scannedLabel && !bookedSeats.includes(scannedLabel)) {
      return {
        ok: false,
        statusCode: 409,
        code: 'SEAT_MISMATCH',
        error: `Booking ${bk.bookingId} is for seat(s) ${bookedSeats.join(', ')}, which does not match scanned seat QR (${scannedLabel}).`
      };
    }
  }
  const companies = db.getCompanies ? (db.getCompanies() || []) : [];
  const comp = companies.find(c => c && c.id === bk.companyId) || companies[0] || { id: 'comp-citylite', name: 'Royal Cinema' };

  const payload = {
    id: 'manual_' + crypto.randomBytes(6).toString('hex'),
    companyId: bk.companyId || comp.id,
    companyName: comp.name || 'Royal Cinema',
    branchId: bk.branchId || 'br-comp-citylite-01',
    branchName: bk.branchName || 'Main Branch',
    city: comp.city || '',
    screenId: bk.screenId || 'SCREEN_1',
    screenName: bk.screenName || 'Screen 1',
    section: bk.section || 'Standard',
    row: bk.row,
    seatNumber: bk.seatNumber,
    seatLabel: bk.seatLabel,
    bookingId: bk.bookingId,
    customerName: bk.customerName,
    activeShow: bk.movieName,
    showDate: bk.showDate,
    showTime: bk.showTime,
    ticketStatus: bk.ticketStatus,
    identificationMethod: 'BOOKING_AUTO_DETECT',
    exp: Date.now() + 30 * 60 * 1000
  };

  supportRbacService.recordAuditLog({
    actorName: bk.customerName || 'Customer',
    action: 'SEAT_VERIFIED_BOOKING_AUTO',
    targetResource: `${payload.branchId}:${payload.screenId}:${payload.seatLabel}`,
    details: { bookingId: bk.bookingId }
  });

  return {
    ok: true,
    identificationMethod: 'BOOKING_AUTO_DETECT',
    manualVerificationToken: signManualSeatToken(payload),
    seat: payload,
    booking: bk
  };
}

function findActiveBookingForSeat({ companyId, branchId, screenId, screenName, seatLabel, bookingRef, customerPhone }) {
  const bookings = db.getBookings ? db.getBookings() : [];
  const normSeat = String(seatLabel || '').toUpperCase().trim();
  const normRef = String(bookingRef || '').toUpperCase().trim();
  const normPhone = String(customerPhone || '').replace(/\D+/g, '').slice(-10);

  return bookings.find(b => {
    if (!b) return false;
    const status = String(b.status || 'CONFIRMED').toUpperCase();
    const paySt = String(b.paymentStatus || '').toUpperCase();
    if (status === 'CANCELLED' || status === 'RELEASED' || status === 'REFUNDED' || status === 'PENDING' || status === 'FAILED' || paySt === 'PENDING' || paySt === 'FAILED' || paySt === 'REFUNDED') return false;
    if (companyId && b.companyId && b.companyId !== companyId) return false;
    if (branchId && b.branchId && b.branchId !== branchId) return false;

    const seatList = Array.isArray(b.seats) && b.seats.length
      ? b.seats.map(s => String(s).toUpperCase().trim())
      : Array.isArray(b.seatCodes) && b.seatCodes.length
        ? b.seatCodes.map(s => String(s).toUpperCase().trim())
        : String(b.seatCode || b.seat || '').split(',').map(s => s.trim().toUpperCase()).filter(Boolean);
    if (!seatList.includes(normSeat)) return false;

    const bScreen = String(b.screenId || b.screenName || b.screen || '').toLowerCase();
    if (bScreen && screenId && !bScreen.includes(screenId.toLowerCase().replace('_', ' ')) && !bScreen.includes(screenId.toLowerCase()) && !bScreen.includes(String(screenName || '').toLowerCase().split('—')[0].trim())) {
      return false;
    }

    if (normRef) {
      const candidateRefs = [b.id, b.bookingId, b.bookingRef, b.bookingReference, b.ticketCode, b.ref]
        .filter(Boolean)
        .map(v => String(v).toUpperCase().trim());
      const bPhone = String(b.phone || b.mobile || b.customerPhone || b.customerMobile || '').replace(/\D+/g, '').slice(-10);
      const refDigits = normRef.replace(/\D+/g, '').slice(-10);
      const idMatches = candidateRefs.includes(normRef);
      const phoneMatches = refDigits.length >= 10 && bPhone && bPhone === refDigits;
      if (!idMatches && !phoneMatches) return false;
    }
    if (normPhone) {
      const bPhone = String(b.phone || b.mobile || b.customerPhone || b.customerMobile || '').replace(/\D+/g, '').slice(-10);
      if (bPhone && bPhone !== normPhone) return false;
    }
    return true;
  }) || null;
}

function parseSeatInput(item, screenId) {
  if (item && typeof item === 'object') {
    return validateSeatInLayout({
      screenId: item.screenId || screenId,
      section: item.section,
      row: item.row,
      seatNumber: item.seatNumber || item.seatLabel
    });
  }
  const label = String(item || '').trim().toUpperCase();
  const match = label.match(/^([A-Z]+)\s*-?\s*(\d+)$/);
  if (!match) return { ok: false, error: `Invalid seat label "${item}".` };
  const row = match[1];
  const seatNumber = match[2];
  const screen = SCREEN_LAYOUTS[String(screenId || '').toUpperCase()];
  if (!screen) return { ok: false, error: 'Invalid cinema screen selected.' };
  const sec = screen.sections.find(s => s.rows.some(r => r.row === row));
  return validateSeatInLayout({ screenId: screen.id, section: sec ? sec.name : '', row, seatNumber });
}

function createQrSeats({ companyId, branchId, screenId = 'SCREEN_1', screenName, seats = [], generateAll = false, qrType = 'SEAT', expiresAt = null, actor = null }) {
  const { company, branch } = resolveBranchContext(companyId, branchId);
  if (!company || !branch) {
    return { ok: false, statusCode: 404, error: 'Cinema branch not found for QR generation.' };
  }
  const resolvedScreenId = String(screenId || '').toUpperCase()
    || (String(screenName || '').toLowerCase().includes('2') ? 'SCREEN_2' : 'SCREEN_1');
  if (!SCREEN_LAYOUTS[resolvedScreenId]) {
    return { ok: false, statusCode: 400, error: 'Invalid screen selected. Must be SCREEN_1 or SCREEN_2.' };
  }

  let validatedSeats = [];
  if (generateAll) {
    validatedSeats = getAllSeatsForScreen(resolvedScreenId);
  } else {
    const rawList = Array.isArray(seats) ? seats : [seats];
    if (rawList.length === 0) {
      return { ok: false, statusCode: 400, error: 'At least one seat is required.' };
    }
    for (const item of rawList) {
      const v = parseSeatInput(item, resolvedScreenId);
      if (!v.ok) return { ok: false, statusCode: 400, error: v.error };
      validatedSeats.push(v);
    }
  }

  const allSeats = db.getQrSeats();
  const created = [];
  for (const v of validatedSeats) {
    const existing = allSeats.find(
      s => s.branchId === branch.id && (s.screenId || 'SCREEN_1') === v.screenId && s.seatLabel.toUpperCase() === v.seatLabel.toUpperCase()
    );
    if (existing) {
      created.push(existing);
      continue;
    }
    const qrToken = generateQrToken();
    const record = {
      id: 'qrs_' + crypto.randomBytes(8).toString('hex'),
      companyId: company.id,
      companyName: company.name,
      branchId: branch.id,
      branchName: branch.name,
      city: branch.city || company.city || '',
      screenId: v.screenId,
      screenName: v.screenName,
      section: v.section,
      row: v.row,
      seatNumber: v.seatNumber,
      seatLabel: v.seatLabel,
      qrType: qrType === 'TABLE' ? 'TABLE' : 'SEAT',
      qrToken,
      tokenHash: hmacHex(qrToken),
      active: true,
      scanCount: 0,
      lastScannedAt: null,
      revokedAt: null,
      expiresAt: expiresAt || null,
      createdBy: actor?.id || actor?.username || 'staff',
      createdAt: new Date().toISOString()
    };
    allSeats.push(record);
    created.push(record);
  }
  db.saveQrSeats(allSeats);
  return { ok: true, seats: created };
}

function regenerateQrSeat({ id, companyId, branchId, actor = null }) {
  const seats = db.getQrSeats();
  const idx = seats.findIndex(s => s.id === id);
  if (idx === -1) return { ok: false, statusCode: 404, error: 'QR seat not found.' };
  if (companyId && seats[idx].companyId !== companyId) {
    return { ok: false, statusCode: 403, error: 'Cross-tenant QR regeneration denied.' };
  }
  if (branchId && seats[idx].branchId !== branchId) {
    return { ok: false, statusCode: 403, error: 'Cross-branch QR regeneration denied.' };
  }
  const qrToken = generateQrToken();
  const now = new Date().toISOString();
  seats[idx].qrToken = qrToken;
  seats[idx].tokenHash = hmacHex(qrToken);
  seats[idx].active = true;
  seats[idx].revokedAt = null;
  seats[idx].regeneratedAt = now;
  seats[idx].regeneratedBy = actor?.id || actor?.username || 'staff';
  db.saveQrSeats(seats);
  supportRbacService.recordAuditLog({
    actorName: actor?.name || actor?.username || 'Manager',
    action: 'QR_SEAT_REGENERATED',
    targetResource: seats[idx].id,
    details: { branchId: seats[idx].branchId, screenId: seats[idx].screenId, seatLabel: seats[idx].seatLabel }
  });
  return { ok: true, seat: seats[idx] };
}

function listQrSeats({ companyId, branchId, screenId }) {
  let seats = db.getQrSeats();
  if (companyId) seats = seats.filter(s => s.companyId === companyId);
  if (branchId) seats = seats.filter(s => s.branchId === branchId);
  if (screenId) seats = seats.filter(s => (s.screenId || 'SCREEN_1') === screenId);
  return seats;
}

function toggleQrSeat({ id, active, companyId, branchId }) {
  const seats = db.getQrSeats();
  const idx = seats.findIndex(s => s.id === id);
  if (idx === -1) return { ok: false, statusCode: 404, error: 'QR seat not found.' };
  if (companyId && seats[idx].companyId !== companyId) {
    return { ok: false, statusCode: 403, error: 'Cross-tenant QR modification denied.' };
  }
  if (branchId && seats[idx].branchId !== branchId) {
    return { ok: false, statusCode: 403, error: 'Cross-branch QR modification denied.' };
  }
  seats[idx].active = Boolean(active);
  seats[idx].revokedAt = active ? null : new Date().toISOString();
  seats[idx].updatedAt = new Date().toISOString();
  db.saveQrSeats(seats);
  return { ok: true, seat: seats[idx] };
}

function deleteQrSeat({ id, companyId, branchId, actor = null }) {
  const seats = db.getQrSeats();
  const idx = seats.findIndex(s => s.id === id);
  if (idx === -1) return { ok: false, statusCode: 404, error: 'QR seat not found.' };
  if (companyId && seats[idx].companyId !== companyId) {
    return { ok: false, statusCode: 403, error: 'Cross-tenant QR deletion denied.' };
  }
  if (branchId && seats[idx].branchId !== branchId) {
    return { ok: false, statusCode: 403, error: 'Cross-branch QR deletion denied.' };
  }
  const removed = seats.splice(idx, 1)[0];
  db.saveQrSeats(seats);
  supportRbacService.recordAuditLog({
    actorName: actor?.name || actor?.username || 'Manager',
    action: 'QR_SEAT_DELETED',
    targetResource: id,
    details: { branchId: removed.branchId, screenId: removed.screenId, seatLabel: removed.seatLabel }
  });
  return { ok: true };
}

function resolveQrSeat(token, { recordScan = true, authSession = null } = {}) {
  const clean = String(token || '').trim();
  if (!clean) {
    return { ok: false, statusCode: 400, code: 'QR_MISSING', error: 'QR token is required.' };
  }
  const hash = hmacHex(clean);
  const seats = db.getQrSeats();
  const idx = seats.findIndex(s => timingSafeHexEqual(s.tokenHash, hash) || s.qrToken === clean);
  if (idx === -1) {
    return { ok: false, statusCode: 404, code: 'QR_INVALID', error: 'Invalid or unrecognized cinema seat QR code.' };
  }
  const seat = seats[idx];
  if (!seat.active) {
    return { ok: false, statusCode: 403, code: 'QR_DISABLED', error: 'This seat QR code has been disabled or revoked by cinema staff.' };
  }
  if (seat.expiresAt && new Date(seat.expiresAt).getTime() < Date.now()) {
    return { ok: false, statusCode: 410, code: 'QR_EXPIRED', error: 'This QR code has expired. Please scan a current seat QR.' };
  }

  if (recordScan) {
    seat.scanCount = Number(seat.scanCount || 0) + 1;
    seat.lastScannedAt = new Date().toISOString();
    seats[idx] = seat;
    db.saveQrSeats(seats);
  }

  const activeBooking = findActiveBookingForSeat({
    companyId: seat.companyId,
    branchId: seat.branchId,
    screenId: seat.screenId,
    screenName: seat.screenName,
    seatLabel: seat.seatLabel
  });

  const authUserId = String(authSession?.userId || authSession?.id || '').trim();
  const authEmail = String(authSession?.email || '').trim().toLowerCase();
  const authPhone = String(authSession?.phone || authSession?.mobile || '').replace(/\D/g, '').slice(-10);
  const bookingOwnedByUser = Boolean(
    activeBooking && authSession && (
      (authUserId && (activeBooking.customerId === authUserId || activeBooking.userId === authUserId)) ||
      (authEmail && activeBooking.customerEmail && String(activeBooking.customerEmail).trim().toLowerCase() === authEmail) ||
      (authPhone.length >= 10 && String(activeBooking.customerMobile || activeBooking.customerPhone || '').replace(/\D/g, '').slice(-10) === authPhone)
    )
  );

  return {
    ok: true,
    identificationMethod: 'QR_SCAN',
    authenticated: Boolean(authSession),
    seat: {
      id: seat.id,
      companyId: seat.companyId,
      companyName: seat.companyName,
      branchId: seat.branchId,
      branchName: seat.branchName,
      city: seat.city || '',
      screenId: seat.screenId || 'SCREEN_1',
      screenName: seat.screenName,
      section: seat.section || 'General',
      row: seat.row || '',
      seatNumber: seat.seatNumber || '',
      seatLabel: seat.seatLabel,
      qrType: seat.qrType,
      bookingId: (authSession && activeBooking) ? activeBooking.id : null,
      bookingRef: (authSession && activeBooking) ? (activeBooking.bookingRef || activeBooking.id) : null,
      bookingVerified: Boolean(activeBooking),
      bookingOwnedByUser,
      movieName: activeBooking ? (activeBooking.movieName || activeBooking.showTitle || null) : null,
      showDate: activeBooking ? (activeBooking.showDate || null) : null,
      activeShow: activeBooking ? (activeBooking.movieName || activeBooking.showTitle || activeBooking.showId || null) : (seat.activeShow || null),
      showTime: activeBooking ? (activeBooking.showTime || null) : null
    }
  };
}

function signManualSeatToken(payload) {
  const data = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  const sig = hmacHex(data);
  return `rcman_${data}.${sig}`;
}

function verifyManualSeatToken(token) {
  const clean = String(token || '').trim();
  if (!clean.startsWith('rcman_')) {
    return { ok: false, statusCode: 400, error: 'Invalid manual seat verification token.' };
  }
  const body = clean.slice(6);
  const dot = body.indexOf('.');
  if (dot === -1) return { ok: false, statusCode: 400, error: 'Malformed seat verification token.' };
  const data = body.slice(0, dot);
  const sig = body.slice(dot + 1);
  if (!timingSafeHexEqual(hmacHex(data), sig)) {
    return { ok: false, statusCode: 403, error: 'Tampered seat verification token rejected.' };
  }
  try {
    const parsed = JSON.parse(Buffer.from(data, 'base64url').toString('utf8'));
    if (!parsed.exp || Date.now() > parsed.exp) {
      return { ok: false, statusCode: 410, error: 'Seat verification expired. Please verify your seat again.' };
    }
    return { ok: true, identificationMethod: parsed.identificationMethod || 'MANUAL_ENTRY', seat: parsed };
  } catch {
    return { ok: false, statusCode: 400, error: 'Invalid seat verification payload.' };
  }
}

function verifyManualSeat({ branchId, screenId, section, row, seatNumber, bookingRef = '', customerPhone = '', staffSession = null }) {
  const { company, branch } = resolveBranchContext(staffSession?.companyId || null, branchId);
  if (!company || !branch) {
    return { ok: false, statusCode: 404, error: 'Selected cinema branch not found.' };
  }

  let validated = null;
  const savedScreens = db.getCinemaScreens ? (db.getCinemaScreens() || []) : [];
  const savedScr = savedScreens.find(s =>
    s && (!s.companyId || s.companyId === company.id) && s.branchId === branch.id &&
    (s.id === screenId || String(s.screenNumber) === String(screenId).replace(/\D+/g, ''))
  );
  if (savedScr && Array.isArray(savedScr.layout?.rows) && savedScr.layout.rows.length > 0) {
    const normRow = String(row || '').trim().toUpperCase();
    const normNum = String(seatNumber || '').trim().toUpperCase();
    const rowObj = savedScr.layout.rows.find(r => String(r.row || '').trim().toUpperCase() === normRow);
    if (!rowObj) {
      return { ok: false, statusCode: 400, code: 'INVALID_SEAT_LAYOUT', error: `Row ${normRow} does not exist in ${savedScr.name}.` };
    }
    const allRowSeats = [
      ...(rowObj.blocks?.left || []),
      ...(rowObj.blocks?.middle || []),
      ...(rowObj.blocks?.right || [])
    ];
    const seatObj = allRowSeats.find(s =>
      String(s.seatNumber || '').toUpperCase() === normNum ||
      String(s.seatLabel || '').toUpperCase() === `${normRow}${normNum}`
    );
    if (!seatObj || String(seatObj.status || 'AVAILABLE').toUpperCase() !== 'AVAILABLE') {
      return { ok: false, statusCode: 400, code: 'INVALID_SEAT_LAYOUT', error: `Seat ${normRow}${normNum} is unavailable or does not exist in ${savedScr.name}.` };
    }
    validated = {
      ok: true,
      screenId: savedScr.id,
      screenName: savedScr.name,
      section: section || seatObj.category || rowObj.category || 'Standard',
      row: normRow,
      seatNumber: String(seatObj.seatNumber || normNum),
      seatLabel: String(seatObj.seatLabel || `${normRow}${normNum}`)
    };
  } else {
    validated = validateSeatInLayout({ screenId, section, row, seatNumber });
    if (!validated.ok) {
      return { ok: false, statusCode: 400, code: 'INVALID_SEAT_LAYOUT', error: validated.error };
    }
  }

  const booking = findActiveBookingForSeat({
    companyId: company.id,
    branchId: branch.id,
    screenId: validated.screenId,
    screenName: validated.screenName,
    seatLabel: validated.seatLabel,
    bookingRef,
    customerPhone
  });

  const isStaffAssisted = Boolean(
    staffSession && ['FOOD_PROVIDER', 'MANAGER', 'SERVICE_PROVIDER', 'TICKETING_STAFF'].includes(staffSession.role)
  );

  if (!booking && !isStaffAssisted) {
    supportRbacService.recordAuditLog({
      actorName: customerPhone || bookingRef || 'Customer',
      action: 'MANUAL_SEAT_VERIFICATION_REJECTED',
      targetResource: `${branch.id}:${validated.screenId}:${validated.seatLabel}`,
      details: { reason: 'No active booking found for seat' }
    });
    return {
      ok: false,
      statusCode: 403,
      code: 'BOOKING_NOT_VERIFIED',
      error: `No active ticket booking found for ${validated.screenName} · ${validated.section} · Row ${validated.row} · Seat ${validated.seatNumber}. Please scan your seat QR or ask cinema staff for assisted verification.`
    };
  }

  const method = isStaffAssisted && !booking ? 'STAFF_ASSISTED' : 'MANUAL_ENTRY';
  const payload = {
    id: 'manual_' + crypto.randomBytes(6).toString('hex'),
    companyId: company.id,
    companyName: company.name,
    branchId: branch.id,
    branchName: branch.name,
    city: branch.city || company.city || '',
    screenId: validated.screenId,
    screenName: validated.screenName,
    section: validated.section,
    row: validated.row,
    seatNumber: validated.seatNumber,
    seatLabel: validated.seatLabel,
    bookingId: booking ? (booking.bookingReference || booking.bookingRef || booking.id || booking.bookingId || null) : null,
    activeShow: booking ? (booking.movieName || booking.showTitle || booking.showId || null) : null,
    showTime: booking ? (booking.showTime || null) : null,
    identificationMethod: method,
    exp: Date.now() + 30 * 60 * 1000
  };

  supportRbacService.recordAuditLog({
    actorName: staffSession?.username || booking?.customerName || 'Customer',
    action: 'SEAT_VERIFIED_' + method,
    targetResource: `${branch.id}:${validated.screenId}:${validated.seatLabel}`,
    details: { bookingId: payload.bookingId, method }
  });

  return {
    ok: true,
    identificationMethod: method,
    manualVerificationToken: signManualSeatToken(payload),
    seat: payload
  };
}

function createRazorpayGatewayOrder({ amountPaise, receipt, notes }) {
  const { keyId, keySecret } = getRazorpayConfig();
  if (!keyId || !keySecret) {
    return Promise.resolve({
      ok: false,
      statusCode: 503,
      code: 'PAYMENT_GATEWAY_NOT_CONFIGURED',
      error: 'Online payment gateway (Razorpay) is not configured on this server.'
    });
  }

  // In automated integration tests using a local test key prefix (`rzp_test_local_`),
  // create a deterministic local order ID without external network dependency,
  // while still enforcing full HMAC-SHA256 signature & webhook verification.
  if (keyId.startsWith('rzp_test_local_')) {
    return Promise.resolve({
      ok: true,
      gatewayOrder: {
        id: 'order_' + crypto.randomBytes(8).toString('hex'),
        amount: amountPaise,
        currency: 'INR',
        receipt,
        status: 'created'
      },
      keyId
    });
  }

  const payload = JSON.stringify({
    amount: amountPaise,
    currency: 'INR',
    receipt,
    payment_capture: 1,
    notes: notes || {}
  });

  const auth = Buffer.from(`${keyId}:${keySecret}`).toString('base64');
  return new Promise((resolve) => {
    const req = https.request(
      {
        hostname: 'api.razorpay.com',
        path: '/v1/orders',
        method: 'POST',
        headers: {
          Authorization: `Basic ${auth}`,
          'Content-Type': 'application/json',
          'Content-Length': Buffer.byteLength(payload)
        },
        timeout: 10000
      },
      (res) => {
        let raw = '';
        res.on('data', chunk => { raw += chunk; });
        res.on('end', () => {
          try {
            const parsed = JSON.parse(raw || '{}');
            if (res.statusCode >= 200 && res.statusCode < 300 && parsed.id) {
              resolve({ ok: true, gatewayOrder: parsed, keyId });
            } else {
              resolve({
                ok: false,
                statusCode: 502,
                code: 'GATEWAY_ORDER_FAILED',
                error: parsed.error?.description || 'Failed to create Razorpay order.'
              });
            }
          } catch {
            resolve({ ok: false, statusCode: 502, code: 'GATEWAY_BAD_RESPONSE', error: 'Invalid response from payment gateway.' });
          }
        });
      }
    );
    req.on('error', (err) => {
      resolve({ ok: false, statusCode: 502, code: 'GATEWAY_NETWORK_ERROR', error: err.message });
    });
    req.write(payload);
    req.end();
  });
}

async function createCheckoutOrder({ qrToken, manualVerificationToken, items, customerName = 'QR Guest', specialInstructions = '', idempotencyKey, paymentMethod = 'RAZORPAY', authSession = null }) {
  const resolved = manualVerificationToken
    ? verifyManualSeatToken(manualVerificationToken)
    : resolveQrSeat(qrToken, { recordScan: false });
  if (!resolved.ok) return resolved;
  const seat = resolved.seat;
  const identificationMethod = resolved.identificationMethod || seat.identificationMethod || 'QR_SCAN';

  const cleanItems = Array.isArray(items) ? items : [];
  if (cleanItems.length === 0) {
    return { ok: false, statusCode: 400, error: 'Cart is empty. Please add at least one item.' };
  }

  const normalizedPayMode = String(paymentMethod || 'RAZORPAY').toUpperCase();
  const isDirectSeatPay = normalizedPayMode === 'UPI_QR' || normalizedPayMode === 'PAY_AT_SEAT';

  const idemKey = String(idempotencyKey || '').trim() || ('idem_' + crypto.randomBytes(12).toString('hex'));
  const existingOrders = db.getFoodOrders();
  const duplicateOrder = existingOrders.find(o => o.idempotencyKey === idemKey);
  if (duplicateOrder) {
    if (duplicateOrder.paymentStatus === 'PAID' || duplicateOrder.paymentStatus === 'PENDING_COLLECTION') {
      return {
        ok: true,
        idempotentReplay: true,
        instantConfirmed: true,
        order: sanitizeCustomerOrder(duplicateOrder),
        pickupCode: duplicateOrder.pickupCode
      };
    }
    const { keyId } = getRazorpayConfig();
    return {
      ok: true,
      idempotentReplay: true,
      order: sanitizeCustomerOrder(duplicateOrder),
      payment: {
        gateway: 'razorpay',
        keyId,
        gatewayOrderId: duplicateOrder.paymentOrderId,
        amountPaise: Math.round(Number(duplicateOrder.totalAmt) * 100),
        currency: 'INR'
      }
    };
  }

  const catalog = db.getFoodProducts();
  const lineItems = [];
  for (const reqItem of cleanItems) {
    const qty = Math.floor(Number(reqItem.qty || 0));
    if (qty <= 0 || qty > 50) {
      return { ok: false, statusCode: 400, error: 'Invalid item quantity.' };
    }
    const product = catalog.find(p => p.id === reqItem.id && (!p.companyId || !seat.companyId || p.companyId === seat.companyId));
    if (!product) {
      return { ok: false, statusCode: 404, error: `Food product "${reqItem.id}" not found for this cinema.` };
    }
    if (product.active === false || product.available === false || product.archived === true) {
      return { ok: false, statusCode: 409, error: `${product.name} is currently unavailable.` };
    }
    if (Number(product.stock ?? 0) < qty) {
      return { ok: false, statusCode: 409, error: `Insufficient stock for ${product.name} (${product.stock} left).` };
    }
    lineItems.push({
      id: product.id,
      name: product.name,
      qty,
      unitPrice: Number(product.price),
      lineTotal: Number((Number(product.price) * qty).toFixed(2)),
      label: `${qty}x ${product.name}`
    });
  }

  const subtotal = Number(lineItems.reduce((s, it) => s + it.lineTotal, 0).toFixed(2));
  const taxAmount = Number((subtotal * GST_RATE).toFixed(2));
  const cgst = Number((taxAmount / 2).toFixed(2));
  const sgst = Number((taxAmount - cgst).toFixed(2));
  const totalAmt = Number((subtotal + taxAmount).toFixed(2));
  const amountPaise = Math.round(totalAmt * 100);

  let gwRes = null;
  if (!isDirectSeatPay) {
    const receiptRef = 'rcf_' + Date.now();
    gwRes = await createRazorpayGatewayOrder({
      amountPaise,
      receipt: receiptRef,
      notes: {
        branchId: seat.branchId,
        screenName: seat.screenName,
        seatLabel: seat.seatLabel
      }
    });
    if (!gwRes.ok) return gwRes;
  }

  // Reserve/deduct stock atomically in catalog
  for (const li of lineItems) {
    const prod = catalog.find(p => p.id === li.id);
    prod.stock = Math.max(0, Number(prod.stock || 0) - li.qty);
  }
  db.saveFoodProducts(catalog);

  const kotNum = 1051 + existingOrders.length;
  const orderId = 'qr_' + crypto.randomBytes(8).toString('hex');
  const customerAccessToken = 'cust_' + crypto.randomBytes(16).toString('hex');
  const now = new Date().toISOString();
  const directPickupCode = isDirectSeatPay ? generatePickupCode() : null;
  const directPayLabel = normalizedPayMode === 'PAY_AT_SEAT' ? 'Cash / Card on Seat' : 'UPI QR (Seat Delivery)';
  const authUserId = authSession?.userId || authSession?.id || null;
  const authEmail = authSession?.email ? String(authSession.email).trim().toLowerCase() : null;
  const authMobile = authSession?.phone || authSession?.mobile || seat.customerMobile || null;
  const cleanReqName = String(customerName || '').trim();
  const resolvedCustomerName = (cleanReqName && cleanReqName !== 'QR Guest')
    ? cleanReqName.slice(0, 80)
    : String(authSession?.name || seat.customerName || 'QR Guest').trim().slice(0, 80);

  const newOrder = {
    id: orderId,
    kotId: `KOT #${kotNum}`,
    source: 'SEAT_DELIVERY',
    companyId: seat.companyId,
    companyName: seat.companyName,
    branchId: seat.branchId,
    branchName: seat.branchName,
    screenId: seat.screenId || 'SCREEN_1',
    screenName: seat.screenName,
    section: seat.section || 'General',
    row: seat.row || '',
    seatNumber: seat.seatNumber || '',
    seatLabel: seat.seatLabel,
    tableOrSeat: `${seat.screenName} · ${seat.section || ''} · ${seat.seatLabel}`.replace(/\s+·\s+·\s+/g, ' · '),
    qrSeatId: seat.id,
    identificationMethod,
    bookingId: seat.bookingId || null,
    activeShow: seat.activeShow || null,
    movieName: seat.movieName || (typeof seat.activeShow === 'string' ? seat.activeShow : (seat.activeShow?.movieTitle || seat.activeShow?.movieName || null)),
    showDate: seat.showDate || seat.activeShow?.showDate || null,
    showTime: seat.showTime || seat.activeShow?.showTime || null,
    customerId: authUserId,
    userId: authUserId,
    customerEmail: authEmail,
    customerMobile: authMobile,
    customerName: resolvedCustomerName,
    specialInstructions: String(specialInstructions || '').trim().slice(0, 240),
    items: lineItems,
    subtotal,
    cgst,
    sgst,
    taxAmount,
    totalAmt,
    totalAmount: totalAmt,
    paymentMethod: isDirectSeatPay ? directPayLabel : 'Razorpay Online',
    paymentStatus: isDirectSeatPay ? (normalizedPayMode === 'PAY_AT_SEAT' ? 'PENDING_COLLECTION' : 'PAID') : 'PENDING',
    paymentOrderId: isDirectSeatPay ? ('seat_' + normalizedPayMode.toLowerCase() + '_' + Date.now()) : gwRes.gatewayOrder.id,
    paymentId: isDirectSeatPay ? ('pay_' + crypto.randomBytes(6).toString('hex')) : null,
    idempotencyKey: idemKey,
    kdsStatus: isDirectSeatPay ? 'NEW' : 'PENDING_PAYMENT',
    status: isDirectSeatPay ? 'NEW' : 'PENDING_PAYMENT',
    stockReserved: true,
    stockDeducted: isDirectSeatPay,
    pickupCode: directPickupCode,
    pickupCodeHash: directPickupCode ? hmacHex(directPickupCode) : null,
    pickupCodeStatus: isDirectSeatPay ? 'ACTIVE' : null,
    pickupFailedAttempts: 0,
    pickupLockedUntil: null,
    customerAccessTokenHash: hmacHex(customerAccessToken),
    statusHistory: [
      isDirectSeatPay
        ? { from: null, to: 'NEW', at: now, note: `Seat Delivery order confirmed via ${directPayLabel}` }
        : { from: null, to: 'PENDING_PAYMENT', at: now, note: 'Pending mandatory online payment' }
    ],
    confirmedAt: isDirectSeatPay ? now : null,
    createdAt: now,
    updatedAt: now
  };

  existingOrders.unshift(newOrder);
  db.saveFoodOrders(existingOrders);

  const payments = db.getFoodPayments();
  payments.unshift({
    id: 'fpay_' + crypto.randomBytes(8).toString('hex'),
    orderId,
    companyId: seat.companyId,
    branchId: seat.branchId,
    gateway: isDirectSeatPay ? normalizedPayMode.toLowerCase() : 'razorpay',
    gatewayOrderId: newOrder.paymentOrderId,
    gatewayPaymentId: newOrder.paymentId,
    idempotencyKey: idemKey,
    amount: totalAmt,
    currency: 'INR',
    status: isDirectSeatPay ? (normalizedPayMode === 'PAY_AT_SEAT' ? 'PENDING_COLLECTION' : 'CAPTURED') : 'CREATED',
    createdAt: now
  });
  db.saveFoodPayments(payments);
  await db.flushWrites();

  if (isDirectSeatPay) {
    return {
      ok: true,
      instantConfirmed: true,
      order: sanitizeCustomerOrder(newOrder),
      pickupCode: directPickupCode,
      customerAccessToken
    };
  }

  return {
    ok: true,
    order: sanitizeCustomerOrder(newOrder),
    customerAccessToken,
    payment: {
      gateway: 'razorpay',
      keyId: gwRes.keyId,
      gatewayOrderId: gwRes.gatewayOrder.id,
      amountPaise,
      currency: 'INR'
    }
  };
}

function sanitizeCustomerOrder(order, { includePickupCode = false } = {}) {
  const taxTotal = Number(order.taxAmount || 0);
  const cgst = order.cgst !== undefined && order.cgst !== null ? Number(order.cgst) : Number((taxTotal / 2).toFixed(2));
  const sgst = order.sgst !== undefined && order.sgst !== null ? Number(order.sgst) : Number((taxTotal - cgst).toFixed(2));
  const out = {
    id: order.id,
    kotId: order.kotId || order.kotNumber || order.id,
    source: order.source || (order.tableOrSeat === 'Counter Pickup' ? 'COUNTER_POS' : 'SEAT_DELIVERY'),
    companyName: order.companyName,
    branchId: order.branchId,
    branchName: order.branchName,
    screenName: order.screenName,
    section: order.section || null,
    row: order.row || null,
    seatNumber: order.seatNumber || null,
    seatLabel: order.seatLabel,
    tableOrSeat: order.tableOrSeat,
    bookingId: order.bookingId || null,
    movieName: order.movieName || (typeof order.activeShow === 'string' ? order.activeShow : (order.activeShow?.movieTitle || order.activeShow?.movieName || null)),
    showDate: order.showDate || order.activeShow?.showDate || null,
    showTime: order.showTime || order.activeShow?.showTime || null,
    customerName: order.customerName,
    items: order.items,
    subtotal: order.subtotal,
    cgst,
    sgst,
    taxAmount: taxTotal,
    totalAmt: order.totalAmt !== undefined ? order.totalAmt : order.totalAmount,
    paymentMethod: order.paymentMethod || 'Online',
    paymentStatus: order.paymentStatus,
    kdsStatus: order.kdsStatus,
    status: order.status,
    pickupCodeStatus: order.pickupCodeStatus,
    acceptedAt: order.acceptedAt || null,
    preparingAt: order.preparingAt || null,
    readyAt: order.readyAt || null,
    dispatchedAt: order.dispatchedAt || null,
    deliveredAt: order.deliveredAt || null,
    createdAt: order.createdAt,
    confirmedAt: order.confirmedAt || null,
    updatedAt: order.updatedAt || order.createdAt
  };
  if (includePickupCode && (order.paymentStatus === 'PAID' || order.paymentStatus === 'PENDING_COLLECTION')) {
    out.pickupCode = order.pickupCode || null;
  }
  return out;
}

function sanitizeKdsOrder(order) {
  // CRITICAL: Never expose pickupCode, pickupCodeHash, or customerAccessTokenHash to KDS!
  return {
    id: order.id,
    orderId: order.orderId || order.id,
    kotId: order.kotId || order.kotNumber,
    source: order.source || (order.tableOrSeat === 'Counter Pickup' ? 'COUNTER_POS' : 'SEAT_DELIVERY'),
    companyId: order.companyId,
    branchId: order.branchId,
    branchName: order.branchName,
    screenName: order.screenName,
    section: order.section || '',
    row: order.row || '',
    seatNumber: order.seatNumber || '',
    seatLabel: order.seatLabel,
    tableOrSeat: order.tableOrSeat || order.seatLabel || 'Counter Pickup',
    bookingId: order.bookingId || null,
    customerName: order.customerName,
    specialInstructions: order.specialInstructions || '',
    items: order.items,
    subtotal: order.subtotal,
    cgst: order.cgst,
    sgst: order.sgst,
    taxAmount: order.taxAmount ?? ((order.cgst !== undefined || order.sgst !== undefined) ? Number((Number(order.cgst || 0) + Number(order.sgst || 0)).toFixed(2)) : undefined),
    totalAmt: order.totalAmt ?? order.totalAmount,
    totalAmount: order.totalAmount ?? order.totalAmt,
    paymentMethod: order.paymentMethod || 'online',
    paymentStatus: order.paymentStatus,
    kdsStatus: order.kdsStatus,
    status: order.kdsStatus,
    pickupCodeStatus: order.pickupCodeStatus,
    acceptedAt: order.acceptedAt || null,
    preparingAt: order.preparingAt || null,
    readyAt: order.readyAt || null,
    dispatchedAt: order.dispatchedAt || null,
    deliveredAt: order.deliveredAt || null,
    createdAt: order.createdAt,
    confirmedAt: order.confirmedAt || order.createdAt
  };
}

async function confirmPaidOrder({ orderId, gatewayOrderId, gatewayPaymentId, method = 'online', webhookEventId = null }) {
  const orders = db.getFoodOrders();
  const idx = orders.findIndex(o => (orderId && o.id === orderId) || (gatewayOrderId && o.paymentOrderId === gatewayOrderId));
  if (idx === -1) {
    return { ok: false, statusCode: 404, error: 'Order not found for payment confirmation.' };
  }

  const order = orders[idx];
  const payments = db.getFoodPayments();

  // Duplicate webhook event guard
  if (webhookEventId && payments.some(p => p.webhookEventId === webhookEventId)) {
    return { ok: true, idempotentReplay: true, order: sanitizeCustomerOrder(order), pickupCode: order.pickupCode };
  }

  // Already confirmed guard -> never duplicate KDS ticket, stock deduction, or E-Bill
  if (order.paymentStatus === 'PAID' && order.stockDeducted) {
    return { ok: true, idempotentReplay: true, order: sanitizeCustomerOrder(order), pickupCode: order.pickupCode };
  }

  const now = new Date().toISOString();
  const pickupCode = generatePickupCode();
  order.paymentStatus = 'PAID';
  order.paymentId = gatewayPaymentId || order.paymentId;
  order.kdsStatus = 'NEW';
  order.status = 'NEW';
  order.stockDeducted = true;
  order.pickupCode = pickupCode;
  order.pickupCodeHash = hmacHex(pickupCode);
  order.pickupCodeStatus = 'ACTIVE';
  order.confirmedAt = now;
  order.updatedAt = now;
  order.statusHistory = Array.isArray(order.statusHistory) ? order.statusHistory : [];
  order.statusHistory.push({
    from: 'PENDING_PAYMENT',
    to: 'CONFIRMED_NEW',
    at: now,
    note: `Verified payment ${gatewayPaymentId || ''} via ${method}`
  });
  orders[idx] = order;
  db.saveFoodOrders(orders);

  const pIdx = payments.findIndex(p => p.gatewayOrderId === order.paymentOrderId);
  if (pIdx !== -1) {
    payments[pIdx].gatewayPaymentId = gatewayPaymentId || payments[pIdx].gatewayPaymentId;
    payments[pIdx].method = method;
    payments[pIdx].status = 'CAPTURED';
    payments[pIdx].webhookEventId = webhookEventId || payments[pIdx].webhookEventId;
    payments[pIdx].verifiedAt = now;
    db.saveFoodPayments(payments);
  }

  // Record E-Bill / Sales Ledger entry once (idempotent on billNumber)
  const ebills = db.getEBills ? db.getEBills() : [];
  const billNo = `FNB-${order.kotId.replace(/[^A-Z0-9]/gi, '')}-${order.id.slice(-4).toUpperCase()}`;
  if (!ebills.some(b => b.billNumber === billNo)) {
    ebills.unshift({
      id: 'eb_qr_' + order.id,
      companyId: order.companyId,
      branchId: order.branchId,
      billNumber: billNo,
      invoiceNumber: 'INV-' + billNo,
      customerName: order.customerName,
      mobileNumber: 'QR-SEAT',
      billingDate: now.slice(0, 10),
      items: (order.items || []).map(it => ({
        name: it.name,
        qty: it.qty,
        price: it.unitPrice,
        total: it.lineTotal
      })),
      gstRate: 5,
      subtotal: order.subtotal,
      taxableAmount: order.subtotal,
      totalTax: order.taxAmount,
      grandTotal: order.totalAmt,
      paymentStatus: 'Paid',
      paidAmount: order.totalAmt,
      balanceDue: 0,
      notes: `QR Seat Order ${order.tableOrSeat} (${method})`,
      createdAt: now
    });
    if (db.saveEBills) db.saveEBills(ebills);
  }

  supportRbacService.recordAuditLog({
    actorName: 'Payment Verification Engine',
    action: 'QR_FOOD_ORDER_CONFIRMED',
    targetResource: order.id,
    details: { branchId: order.branchId, kotId: order.kotId, totalAmt: order.totalAmt, gatewayPaymentId }
  });

  await db.flushWrites();
  return { ok: true, order: sanitizeCustomerOrder(order), pickupCode };
}

async function verifyPaymentSignature({ orderId, gatewayOrderId, gatewayPaymentId, signature }) {
  const { keySecret } = getRazorpayConfig();
  if (!keySecret) {
    return { ok: false, statusCode: 503, error: 'Payment gateway secret is not configured.' };
  }
  if (!gatewayOrderId || !gatewayPaymentId || !signature) {
    return { ok: false, statusCode: 400, error: 'Missing payment verification parameters.' };
  }
  const expected = hmacHex(`${gatewayOrderId}|${gatewayPaymentId}`, keySecret);
  if (!timingSafeHexEqual(expected, signature)) {
    return { ok: false, statusCode: 400, code: 'INVALID_PAYMENT_SIGNATURE', error: 'Payment signature verification failed.' };
  }
  return confirmPaidOrder({ orderId, gatewayOrderId, gatewayPaymentId, method: 'razorpay_checkout' });
}

async function failOrCancelOrder({ orderId, gatewayOrderId, reason = 'PAYMENT_FAILED' }) {
  const orders = db.getFoodOrders();
  const idx = orders.findIndex(o => (orderId && o.id === orderId) || (gatewayOrderId && o.paymentOrderId === gatewayOrderId));
  if (idx === -1) return { ok: false, statusCode: 404, error: 'Order not found.' };

  const order = orders[idx];
  if (order.paymentStatus === 'PAID') {
    return { ok: false, statusCode: 409, error: 'Cannot cancel a paid order via failure callback.' };
  }

  if (order.stockReserved && !order.stockDeducted) {
    const catalog = db.getFoodProducts();
    for (const li of order.items || []) {
      const prod = catalog.find(p => p.id === li.id);
      if (prod) prod.stock = Number(prod.stock || 0) + Number(li.qty || 0);
    }
    db.saveFoodProducts(catalog);
    order.stockReserved = false;
  }

  const now = new Date().toISOString();
  order.paymentStatus = reason === 'CANCELLED' ? 'CANCELLED' : 'FAILED';
  order.kdsStatus = reason === 'CANCELLED' ? 'CANCELLED' : 'PAYMENT_FAILED';
  order.status = order.kdsStatus;
  order.updatedAt = now;
  order.statusHistory = Array.isArray(order.statusHistory) ? order.statusHistory : [];
  order.statusHistory.push({ from: 'PENDING_PAYMENT', to: order.status, at: now, note: reason });
  orders[idx] = order;
  db.saveFoodOrders(orders);

  const payments = db.getFoodPayments();
  const pIdx = payments.findIndex(p => p.gatewayOrderId === order.paymentOrderId);
  if (pIdx !== -1) {
    payments[pIdx].status = order.paymentStatus;
    db.saveFoodPayments(payments);
  }
  await db.flushWrites();
  return { ok: true, order: sanitizeCustomerOrder(order) };
}

async function handleRazorpayWebhook({ rawBody, signature, payload }) {
  const { webhookSecret } = getRazorpayConfig();
  if (!webhookSecret) {
    return { ok: false, statusCode: 503, error: 'Razorpay webhook secret is not configured.' };
  }
  const expected = hmacHex(rawBody || JSON.stringify(payload || {}), webhookSecret);
  if (!timingSafeHexEqual(expected, signature)) {
    return { ok: false, statusCode: 401, error: 'Invalid Razorpay webhook signature.' };
  }

  const event = String(payload?.event || '');
  const eventId = String(payload?.id || payload?.payload?.payment?.entity?.id || '') + ':' + event;
  const paymentEntity = payload?.payload?.payment?.entity || {};
  const gatewayOrderId = paymentEntity.order_id || payload?.payload?.order?.entity?.id;
  const gatewayPaymentId = paymentEntity.id;

  if (event === 'payment.captured' || event === 'order.paid') {
    return confirmPaidOrder({
      gatewayOrderId,
      gatewayPaymentId,
      method: paymentEntity.method || 'razorpay_webhook',
      webhookEventId: eventId
    });
  }
  if (event === 'payment.failed') {
    return failOrCancelOrder({ gatewayOrderId, reason: 'PAYMENT_FAILED' });
  }
  return { ok: true, ignoredEvent: event };
}

function getKdsOrders({ companyId, branchId, includeDelivered = false, excludeCancelled = false }) {
  if (!companyId) return [];
  const orders = db.getFoodOrders().filter(o => {
    const pStat = String(o.paymentStatus || '').toUpperCase();
    return pStat === 'PAID' || pStat === 'PAID_AT_SEAT' || (o.source === 'SEAT_DELIVERY' && pStat === 'PENDING_COLLECTION');
  });
  return orders
    .filter(o => {
      if (o.companyId !== companyId) return false;
      if (branchId && o.branchId && o.branchId !== branchId) return false;
      const kStat = String(o.kdsStatus || '').toUpperCase();
      const pStat = String(o.paymentStatus || '').toUpperCase();
      if (pStat === 'REFUNDED') return false;
      if (excludeCancelled && kStat === 'CANCELLED') return false;
      if (!includeDelivered && (kStat === 'DELIVERED' || kStat === 'CANCELLED')) return false;
      return true;
    })
    .map(sanitizeKdsOrder);
}

async function updateKdsStatus({ orderId, nextStatus, companyId, branchId, actor }) {
  const allowed = ['ACCEPTED', 'PREPARING', 'READY', 'DISPATCHED', 'DELIVERED', 'CANCELLED'];
  if (!allowed.includes(nextStatus)) {
    return { ok: false, statusCode: 400, error: 'Invalid KDS status transition.' };
  }
  const orders = db.getFoodOrders();
  const idx = orders.findIndex(o => o.id === orderId);
  if (idx === -1) return { ok: false, statusCode: 404, error: 'Order not found.' };
  const order = orders[idx];
  const isPayOnSeat = order.source === 'SEAT_DELIVERY' && order.paymentStatus === 'PENDING_COLLECTION';
  if (order.paymentStatus !== 'PAID' && !isPayOnSeat) {
    return { ok: false, statusCode: 403, error: 'Unpaid orders cannot enter kitchen preparation.' };
  }
  if (companyId && order.companyId !== companyId) {
    return { ok: false, statusCode: 403, error: 'Cross-tenant KDS update denied.' };
  }
  if (branchId && order.branchId && order.branchId !== branchId) {
    return { ok: false, statusCode: 403, error: 'Cross-branch KDS update denied.' };
  }

  const cur = order.kdsStatus || 'NEW';
  const validTransitions = {
    NEW: ['ACCEPTED', 'PREPARING', 'CANCELLED'],
    ACCEPTED: ['PREPARING', 'READY', 'CANCELLED'],
    PREPARING: ['READY', 'CANCELLED'],
    READY: ['DISPATCHED', 'DELIVERED'],
    DISPATCHED: ['DELIVERED']
  };
  if (!validTransitions[cur] || !validTransitions[cur].includes(nextStatus)) {
    return { ok: false, statusCode: 409, error: `Cannot change status from ${cur} to ${nextStatus}.` };
  }

  const now = new Date().toISOString();
  const prev = cur;
  order.kdsStatus = nextStatus;
  order.status = nextStatus;
  order.updatedAt = now;
  if (nextStatus === 'ACCEPTED') order.acceptedAt = now;
  if (nextStatus === 'PREPARING') order.preparingAt = now;
  if (nextStatus === 'READY') order.readyAt = now;
  if (nextStatus === 'DISPATCHED') order.dispatchedAt = now;
  if (nextStatus === 'DELIVERED') {
    order.deliveredAt = now;
    if (order.paymentStatus === 'PENDING_COLLECTION') {
      order.paymentStatus = 'PAID';
    }
    order.pickupCodeStatus = 'VERIFIED';
  }
  if (nextStatus === 'CANCELLED') order.cancelledAt = now;

  order.statusHistory = Array.isArray(order.statusHistory) ? order.statusHistory : [];
  order.statusHistory.push({
    from: prev,
    to: nextStatus,
    at: now,
    actorId: actor?.id || actor?.username || 'kitchen',
    note: `KDS status updated to ${nextStatus}`
  });
  orders[idx] = order;
  db.saveFoodOrders(orders);
  await db.flushWrites();
  return { ok: true, order: sanitizeKdsOrder(order) };
}

async function verifyPickupCode({ orderId, code, companyId, branchId, actor }) {
  const cleanCode = String(code || '').trim().toUpperCase();
  if (!cleanCode) {
    return { ok: false, statusCode: 400, error: 'Pickup verification code is required.' };
  }
  const orders = db.getFoodOrders();
  const idx = orders.findIndex(o => o.id === orderId || o.kotId === orderId);
  if (idx === -1) return { ok: false, statusCode: 404, error: 'Order not found.' };

  const order = orders[idx];
  if (companyId && order.companyId !== companyId) {
    return { ok: false, statusCode: 403, error: 'Cross-tenant pickup verification denied.' };
  }
  if (branchId && order.branchId && order.branchId !== branchId) {
    return { ok: false, statusCode: 403, error: 'Order belongs to a different cinema branch.' };
  }
  if (order.paymentStatus !== 'PAID') {
    return { ok: false, statusCode: 403, error: 'Order payment is not confirmed.' };
  }
  if (order.pickupCodeStatus === 'USED' || order.kdsStatus === 'DELIVERED') {
    return { ok: false, statusCode: 409, code: 'CODE_ALREADY_USED', error: 'Pickup code has already been used and order is delivered.' };
  }
  if (order.kdsStatus !== 'READY') {
    return { ok: false, statusCode: 409, code: 'ORDER_NOT_READY', error: `Order must be READY before pickup verification (current: ${order.kdsStatus}).` };
  }
  if (order.pickupLockedUntil && new Date(order.pickupLockedUntil).getTime() > Date.now()) {
    return { ok: false, statusCode: 429, code: 'RATE_LIMITED', error: 'Too many incorrect verification attempts. Please wait a few minutes.' };
  }

  const candidateHash = hmacHex(cleanCode);
  if (!timingSafeHexEqual(candidateHash, order.pickupCodeHash)) {
    order.pickupFailedAttempts = Number(order.pickupFailedAttempts || 0) + 1;
    if (order.pickupFailedAttempts >= MAX_PICKUP_ATTEMPTS) {
      order.pickupLockedUntil = new Date(Date.now() + PICKUP_LOCK_MS).toISOString();
    }
    orders[idx] = order;
    db.saveFoodOrders(orders);
    await db.flushWrites();
    return { ok: false, statusCode: 403, code: 'INVALID_PICKUP_CODE', error: 'Incorrect pickup verification code. Handover rejected.' };
  }

  const now = new Date().toISOString();
  order.kdsStatus = 'DELIVERED';
  order.status = 'DELIVERED';
  order.pickupCodeStatus = 'USED';
  order.collectedAt = now;
  order.collectedByStaffId = actor?.id || actor?.username || 'staff';
  order.updatedAt = now;
  order.statusHistory = Array.isArray(order.statusHistory) ? order.statusHistory : [];
  order.statusHistory.push({
    from: 'READY',
    to: 'DELIVERED',
    at: now,
    actorId: order.collectedByStaffId,
    note: 'Pickup code verified and food handed over'
  });
  orders[idx] = order;
  db.saveFoodOrders(orders);

  supportRbacService.recordAuditLog({
    actorName: actor?.name || actor?.username || 'Food Staff',
    action: 'QR_PICKUP_VERIFIED_DELIVERED',
    targetResource: order.id,
    details: { branchId: order.branchId, kotId: order.kotId, staffId: order.collectedByStaffId }
  });

  await db.flushWrites();
  return { ok: true, order: sanitizeKdsOrder(order) };
}

function getCustomerOrderStatus({ orderId, accessToken }) {
  const orders = db.getFoodOrders();
  const order = orders.find(o => o.id === orderId);
  if (!order) return { ok: false, statusCode: 404, error: 'Order not found.' };
  const tokenHash = hmacHex(String(accessToken || ''));
  if (!timingSafeHexEqual(tokenHash, order.customerAccessTokenHash)) {
    return { ok: false, statusCode: 403, error: 'Invalid order access token.' };
  }
  return {
    ok: true,
    order: sanitizeCustomerOrder(order),
    pickupCode: (order.paymentStatus === 'PAID' || order.paymentStatus === 'PENDING_COLLECTION') ? order.pickupCode : null
  };
}

function getCustomerOrders({ authSession }) {
  if (!authSession) {
    return { ok: false, statusCode: 401, error: 'Authentication required to view your orders.' };
  }
  const authUserId = String(authSession.userId || authSession.id || '').trim();
  const authEmail = String(authSession.email || '').trim().toLowerCase();
  const authPhone = String(authSession.phone || authSession.mobile || '').replace(/\D/g, '').slice(-10);

  const ownedBookingIds = new Set();
  if (typeof db.getBookings === 'function') {
    const bookings = db.getBookings() || [];
    for (const b of bookings) {
      const bUserId = String(b.customerId || b.userId || '').trim();
      const bEmail = String(b.customerEmail || '').trim().toLowerCase();
      const bPhone = String(b.customerMobile || b.customerPhone || '').replace(/\D/g, '').slice(-10);
      const isOwned =
        (authUserId && bUserId && bUserId === authUserId) ||
        (authEmail && bEmail && bEmail === authEmail) ||
        (authPhone && authPhone.length >= 10 && bPhone === authPhone);
      if (isOwned) {
        if (b.id) ownedBookingIds.add(String(b.id).trim().toUpperCase());
        if (b.bookingRef) ownedBookingIds.add(String(b.bookingRef).trim().toUpperCase());
      }
    }
  }

  const orders = db.getFoodOrders() || [];
  const matching = orders.filter(order => {
    const oUserId = String(order.customerId || order.userId || '').trim();
    const oEmail = String(order.customerEmail || '').trim().toLowerCase();
    const oBooking = String(order.bookingId || '').trim().toUpperCase();
    if (authUserId && oUserId && oUserId === authUserId) return true;
    if (authEmail && oEmail && oEmail === authEmail) return true;
    if (oBooking && ownedBookingIds.has(oBooking)) return true;
    return false;
  });

  matching.sort((a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());

  return {
    ok: true,
    orders: matching.map(o => sanitizeCustomerOrder(o, { includePickupCode: true }))
  };
}

async function createCounterFoodOrder({ companyId, branchId, orderId: rawOrderId, kotId: rawKotId, customerName, seatLabel, items, subtotal: rawSubtotal, cgst: rawCgst, sgst: rawSgst, totalAmount, paymentMethod, actor }) {
  const cleanItems = Array.isArray(items) ? items.filter(i => i && (i.name || i.title) && Number(i.qty || i.quantity || 1) > 0) : [];
  if (cleanItems.length === 0) {
    return { ok: false, statusCode: 400, error: 'At least one food item is required.' };
  }
  const normalizedItems = cleanItems.map(i => {
    const qty = Math.max(1, Number(i.qty || i.quantity || 1));
    const unitPrice = Math.max(0, Number(i.price || i.unitPrice || 0));
    return {
      productId: i.productId || i.id || null,
      name: String(i.name || i.title).trim(),
      qty,
      unitPrice,
      lineTotal: Number((qty * unitPrice).toFixed(2))
    };
  });
  const computedTotal = normalizedItems.reduce((s, i) => s + i.lineTotal, 0);
  const finalTotal = Number(totalAmount) > 0 ? Number(totalAmount) : computedTotal;
  const now = new Date().toISOString();
  const orderId = 'fo_cnt_' + crypto.randomBytes(6).toString('hex');
  const kotNumber = rawKotId ? String(rawKotId).trim() : ('KOT-' + Date.now().toString().slice(-5));
  const pickupCode = String(Math.floor(1000 + Math.random() * 9000));
  const cleanBillSuffix = String(rawOrderId || orderId).replace(/[^A-Za-z0-9_-]/g, '');
  const billNumber = `POS-${cleanBillSuffix}`;
  const subVal = Number(rawSubtotal) > 0 ? Number(rawSubtotal) : Number(computedTotal.toFixed(2));
  const cgstVal = Number(rawCgst) >= 0 && rawCgst !== undefined ? Number(rawCgst) : Number((subVal * 0.025).toFixed(2));
  const sgstVal = Number(rawSgst) >= 0 && rawSgst !== undefined ? Number(rawSgst) : Number((subVal * 0.025).toFixed(2));

  const order = {
    id: orderId,
    orderId: rawOrderId || orderId,
    companyId: companyId || actor?.companyId || null,
    branchId: branchId || actor?.branchId || null,
    customerName: String(customerName || 'Walk-in Guest').trim(),
    seatLabel: String(seatLabel || 'Counter Pickup').trim(),
    tableOrSeat: String(seatLabel || 'Counter Pickup').trim(),
    items: normalizedItems,
    subtotal: subVal,
    cgst: cgstVal,
    sgst: sgstVal,
    taxAmount: Number((cgstVal + sgstVal).toFixed(2)),
    totalAmount: Number(finalTotal.toFixed(2)),
    totalAmt: Number(finalTotal.toFixed(2)),
    paymentMethod: String(paymentMethod || 'Cash').trim(),
    paymentStatus: 'PAID',
    paymentMode: String(paymentMethod || 'Cash').trim(),
    source: 'COUNTER_POS',
    kotNumber,
    pickupCode,
    kdsStatus: 'NEW',
    createdBy: actor?.username || actor?.email || 'food_staff',
    createdAt: now,
    updatedAt: now
  };

  const orders = db.getFoodOrders() || [];
  orders.unshift(order);
  db.saveFoodOrders(orders);

  if (typeof db.getEBills === 'function' && typeof db.saveEBills === 'function') {
    const ebills = db.getEBills() || [];
    if (!ebills.some(b => b.billNumber === billNumber)) {
      ebills.unshift({
        id: 'eb_pos_' + Date.now(),
        companyId: order.companyId,
        branchId: order.branchId,
        billNumber,
        invoiceNumber: 'INV-' + billNumber,
        customerName: order.customerName,
        mobileNumber: 'POS-COUNTER',
        email: '',
        billingDate: now.slice(0, 10),
        items: normalizedItems.map(it => ({ name: it.name, qty: it.qty, price: it.unitPrice, total: it.lineTotal })),
        gstRate: 5,
        subtotal: subVal,
        taxableAmount: subVal,
        cgst: cgstVal,
        sgst: sgstVal,
        totalTax: Number((cgstVal + sgstVal).toFixed(2)),
        grandTotal: order.totalAmount,
        paymentStatus: 'Paid',
        paidAmount: order.totalAmount,
        balanceDue: 0,
        notes: `Food POS (${order.seatLabel}) · ${order.paymentMethod}`,
        createdAt: now
      });
      db.saveEBills(ebills);
    }
  }

  await db.flushWrites();

  supportRbacService.recordAuditLog({
    actorName: actor?.name || actor?.username || 'Food Staff',
    action: 'COUNTER_FOOD_ORDER_CREATED',
    targetResource: order.id,
    details: { companyId: order.companyId, branchId: order.branchId, totalAmount: order.totalAmount, paymentMethod: order.paymentMethod }
  });

  return { ok: true, order: sanitizeKdsOrder(order), pickupCode };
}

module.exports = {
  SCREEN_LAYOUTS,
  createQrSeats,
  regenerateQrSeat,
  listQrSeats,
  toggleQrSeat,
  deleteQrSeat,
  resolveQrSeat,
  verifyManualSeat,
  lookupBookingForSeat,
  verifyBookingForSeatDelivery,
  createCheckoutOrder,
  verifyPaymentSignature,
  failOrCancelOrder,
  handleRazorpayWebhook,
  getKdsOrders,
  updateKdsStatus,
  verifyPickupCode,
  getCustomerOrderStatus,
  getCustomerOrders,
  createCounterFoodOrder
};
