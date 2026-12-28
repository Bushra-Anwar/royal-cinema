const crypto = require('node:crypto');
const db = require('../database/db');
const supportRbacService = require('./supportRbacService');

const ALLOWED_CATEGORIES = ['Recliner', 'Gold', 'Silver', 'Premium', 'Standard'];
const ALLOWED_STATUSES = ['AVAILABLE', 'BLOCKED', 'DISABLED'];

function getCompanyAndBranch(companyId, branchId) {
  const companies = db.getCompanies() || [];
  for (const c of companies) {
    if (companyId && c.id !== companyId) continue;
    const branches = Array.isArray(c.branches) ? c.branches : [];
    const b = branchId ? branches.find(br => br.id === branchId) : branches[0];
    if (b || !branchId) {
      return { company: c, branch: b || null };
    }
  }
  return { company: null, branch: null };
}

function resolvePurchasedScreenLimit(company) {
  if (!company) return 1;
  const explicit = Number(
    company.screenLimit ??
    company.maxScreens ??
    company.subscription?.screenLimit ??
    company.subscription?.maxScreens ??
    company.subscription?.screenCount ??
    company.screens
  );
  if (Number.isFinite(explicit) && explicit > 0) return explicit;
  const pn = String(company.subscription?.planName || company.planName || '').toLowerCase();
  if (pn.includes('single') || pn.includes('starter') || pn.includes('1 screen')) return 1;
  if (pn.includes('twin') || pn.includes('2 screen') || pn.includes('professional')) return 2;
  if (pn.includes('4 screen') || pn.includes('four')) return 4;
  return 1;
}

function getScreenEntitlement({ companyId, branchId = null }) {
  const { company, branch } = getCompanyAndBranch(companyId, branchId);
  if (!company) {
    return { ok: false, maxScreens: 0, usedScreens: 0, remainingScreens: 0 };
  }
  const maxScreens = resolvePurchasedScreenLimit(company);
  const allCompanyScreens = db.getCinemaScreens().filter(s => s.companyId === company.id);
  const usedScreens = allCompanyScreens.length;
  return {
    ok: true,
    companyId: company.id,
    branchId: branch ? branch.id : null,
    planName: company.subscription?.planName || branch?.subscription?.planName || 'Active Plan',
    maxScreens,
    usedScreens,
    remainingScreens: Math.max(0, maxScreens - usedScreens)
  };
}

function listScreens({ companyId, branchId = null, publishedOnly = false }) {
  const raw = db.getCinemaScreens();
  const seen = new Set();
  let screens = [];
  for (const s of raw) {
    if (!s || !s.id || seen.has(s.id)) continue;
    seen.add(s.id);
    screens.push(s);
  }
  if (companyId) screens = screens.filter(s => s.companyId === companyId);
  if (branchId) screens = screens.filter(s => s.branchId === branchId);
  if (publishedOnly) screens = screens.filter(s => s.status === 'PUBLISHED');
  return screens;
}

function createScreen({ companyId, branchId, name, screenNumber, auditoriumType = 'Standard', technology = '4K Laser', totalCapacity = 0, description = '', actor = null }) {
  const { company, branch } = getCompanyAndBranch(companyId, branchId);
  if (!company || !branch) {
    return { ok: false, statusCode: 404, error: 'Cinema branch not found for this organization.' };
  }
  const ent = getScreenEntitlement({ companyId: company.id, branchId: branch.id });
  if (ent.usedScreens >= ent.maxScreens) {
    return {
      ok: false,
      statusCode: 403,
      code: 'SCREEN_LIMIT_EXCEEDED',
      limit: ent.maxScreens,
      usedScreens: ent.usedScreens,
      error: `Your current subscription allows only ${ent.maxScreens} screen(s). Upgrade your plan to add more screens and continue.`
    };
  }

  const cleanName = String(name || '').trim();
  const cleanNum = Number(screenNumber || (ent.usedScreens + 1));
  if (!cleanName) {
    return { ok: false, statusCode: 400, error: 'Screen name is required.' };
  }

  const screens = db.getCinemaScreens();
  if (screens.some(s => s.branchId === branch.id && Number(s.screenNumber) === cleanNum)) {
    return { ok: false, statusCode: 409, error: `Screen #${cleanNum} already exists in ${branch.name}.` };
  }

  const now = new Date().toISOString();
  const screen = {
    id: 'scr_' + crypto.randomBytes(8).toString('hex'),
    companyId: company.id,
    companyName: company.name,
    branchId: branch.id,
    branchName: branch.name,
    screenNumber: cleanNum,
    name: cleanName,
    auditoriumType: String(auditoriumType || 'Standard').trim(),
    technology: String(technology || '4K Laser').trim(),
    totalCapacity: Math.max(0, Number(totalCapacity || 0)),
    description: String(description || '').trim(),
    status: 'DRAFT',
    layout: {
      aisleGap: 18,
      categoryPrices: { Recliner: 450, Gold: 300, Silver: 200, Premium: 350, Standard: 180 },
      rows: []
    },
    createdBy: actor?.username || actor?.email || 'client',
    createdAt: now,
    updatedAt: now
  };

  screens.push(screen);
  db.saveCinemaScreens(screens);
  supportRbacService.recordAuditLog({
    actorName: actor?.name || actor?.username || 'Client Admin',
    action: 'CINEMA_SCREEN_CREATED',
    targetResource: screen.id,
    details: { companyId: company.id, branchId: branch.id, name: screen.name, screenNumber: cleanNum }
  });
  return { ok: true, screen, entitlement: getScreenEntitlement({ companyId: company.id, branchId: branch.id }) };
}

function normalizeAndValidateLayout(rawLayout) {
  const rows = Array.isArray(rawLayout?.rows) ? rawLayout.rows : [];
  const categoryPrices = {
    Recliner: 450, Gold: 300, Silver: 200, Premium: 350, Standard: 180,
    ...(rawLayout?.categoryPrices || {})
  };
  const seenSeats = new Set();
  const normalizedRows = [];
  let availableCount = 0;
  let totalCount = 0;

  for (const r of rows) {
    const rowLabel = String(r.row || '').trim().toUpperCase();
    if (!rowLabel) {
      return { ok: false, error: 'Every row must have a row label (e.g. A, B, C).' };
    }
    const category = ALLOWED_CATEGORIES.includes(r.category) ? r.category : 'Standard';
    const blocks = ['left', 'middle', 'right'];
    const normBlocks = {};
    for (const blk of blocks) {
      const list = Array.isArray(r.blocks?.[blk]) ? r.blocks[blk] : [];
      normBlocks[blk] = [];
      for (const s of list) {
        const seatNumber = String(s.seatNumber ?? s.number ?? '').trim().toUpperCase();
        if (!seatNumber) {
          return { ok: false, error: `Row ${rowLabel} contains a seat with an empty seat number.` };
        }
        const seatLabel = seatNumber.startsWith(rowLabel) ? seatNumber : `${rowLabel}${seatNumber}`;
        if (seenSeats.has(seatLabel)) {
          return { ok: false, code: 'DUPLICATE_SEAT_NUMBER', error: `Duplicate seat number detected: ${seatLabel}` };
        }
        seenSeats.add(seatLabel);
        const st = ALLOWED_STATUSES.includes(String(s.status || 'AVAILABLE').toUpperCase())
          ? String(s.status || 'AVAILABLE').toUpperCase()
          : 'AVAILABLE';
        const seatCat = ALLOWED_CATEGORIES.includes(s.category) ? s.category : category;
        const price = Number(s.price ?? categoryPrices[seatCat] ?? 200);
        if (Number.isNaN(price) || price < 0) {
          return { ok: false, error: `Invalid price for seat ${seatLabel}.` };
        }
        totalCount += 1;
        if (st === 'AVAILABLE') availableCount += 1;
        normBlocks[blk].push({
          seatNumber,
          seatLabel,
          category: seatCat,
          price,
          status: st
        });
      }
    }
    normalizedRows.push({ row: rowLabel, category, blocks: normBlocks });
  }

  return {
    ok: true,
    totalCount,
    availableCount,
    seatLabels: seenSeats,
    layout: {
      aisleGap: Number(rawLayout?.aisleGap || 18),
      categoryPrices,
      rows: normalizedRows
    }
  };
}

function findActiveBookedSeatsForScreen(screen) {
  const bookings = db.getBookings ? db.getBookings() : [];
  const activeBooked = new Set();
  for (const b of bookings) {
    if (!b) continue;
    const st = String(b.status || '').toLowerCase();
    if (st === 'cancelled' || st === 'failed' || st === 'released' || st === 'refunded') continue;
    const matchesScreen = (b.screenId && b.screenId === screen.id)
      || (b.screen && String(b.screen).toLowerCase() === String(screen.name).toLowerCase());
    if (!matchesScreen) continue;
    const seats = Array.isArray(b.seats)
      ? b.seats
      : String(b.seat || b.seatCode || '').split(',').map(x => x.trim()).filter(Boolean);
    for (const s of seats) activeBooked.add(String(s).trim().toUpperCase());
  }
  return activeBooked;
}

function saveScreenLayout({ screenId, companyId, layout, status = 'DRAFT', actor = null }) {
  const screens = db.getCinemaScreens();
  const idx = screens.findIndex(s => s.id === screenId);
  if (idx === -1) return { ok: false, statusCode: 404, error: 'Cinema screen not found.' };
  const screen = screens[idx];
  if (companyId && screen.companyId !== companyId) {
    return { ok: false, statusCode: 403, error: 'Cross-tenant screen modification denied.' };
  }

  const validated = normalizeAndValidateLayout(layout);
  if (!validated.ok) {
    return { ok: false, statusCode: 400, code: validated.code || 'INVALID_LAYOUT', error: validated.error };
  }
  const targetStatus = status === 'PUBLISHED' ? 'PUBLISHED' : 'DRAFT';
  if (targetStatus === 'PUBLISHED' && validated.availableCount === 0) {
    return { ok: false, statusCode: 400, code: 'INVALID_LAYOUT', error: 'Cannot publish an empty layout. Add at least one available seat first.' };
  }

  // Protect active booked seats from removal or blocking
  const activeBooked = findActiveBookedSeatsForScreen(screen);
  if (activeBooked.size > 0) {
    const newSeatMap = new Map();
    for (const r of validated.layout.rows) {
      for (const blk of ['left', 'middle', 'right']) {
        for (const s of r.blocks[blk]) newSeatMap.set(s.seatLabel, s);
      }
    }
    for (const bookedSeat of activeBooked) {
      const updatedSeat = newSeatMap.get(bookedSeat);
      if (!updatedSeat || updatedSeat.status !== 'AVAILABLE') {
        return {
          ok: false,
          statusCode: 409,
          code: 'ACTIVE_BOOKING_CONFLICT',
          error: `Seat ${bookedSeat} has an active booking and cannot be removed or disabled.`
        };
      }
    }
  }

  const now = new Date().toISOString();
  screen.layout = validated.layout;
  screen.totalCapacity = validated.totalCount;
  screen.status = targetStatus;
  if (targetStatus === 'PUBLISHED') screen.publishedAt = now;
  screen.updatedAt = now;
  screens[idx] = screen;
  db.saveCinemaScreens(screens);

  supportRbacService.recordAuditLog({
    actorName: actor?.name || actor?.username || 'Client Admin',
    action: targetStatus === 'PUBLISHED' ? 'CINEMA_LAYOUT_PUBLISHED' : 'CINEMA_LAYOUT_SAVED_DRAFT',
    targetResource: screen.id,
    details: { totalCapacity: validated.totalCount, availableSeats: validated.availableCount }
  });
  return { ok: true, screen };
}

function listMovieSchedules({ companyId, branchId = null }) {
  let list = db.getMovieSchedules();
  if (companyId) list = list.filter(m => m.companyId === companyId);
  if (branchId) list = list.filter(m => m.branchId === branchId);
  return list;
}

function createMovieSchedule({ companyId, branchId, screenId, movieTitle, language = 'Hindi', format = '2D', showDate, showTime, actor = null }) {
  const screen = db.getCinemaScreens().find(s => s.id === screenId);
  if (!screen) return { ok: false, statusCode: 404, error: 'Target screen not found.' };
  if (companyId && screen.companyId !== companyId) {
    return { ok: false, statusCode: 403, error: 'Cross-tenant schedule creation denied.' };
  }
  if (screen.status !== 'PUBLISHED') {
    return { ok: false, statusCode: 400, error: 'Only PUBLISHED screen layouts can be scheduled for movie shows.' };
  }
  if (!movieTitle || !showDate || !showTime) {
    return { ok: false, statusCode: 400, error: 'Movie title, show date, and show time are required.' };
  }
  const schedules = db.getMovieSchedules();
  const sched = {
    id: 'sch_' + crypto.randomBytes(8).toString('hex'),
    companyId: screen.companyId,
    branchId: branchId || screen.branchId,
    screenId: screen.id,
    screenName: screen.name,
    movieTitle: String(movieTitle).trim(),
    language: String(language || 'Hindi').trim(),
    format: String(format || '2D').trim(),
    showDate: String(showDate).trim(),
    showTime: String(showTime).trim(),
    status: 'ACTIVE',
    createdBy: actor?.username || 'client',
    createdAt: new Date().toISOString()
  };
  schedules.unshift(sched);
  db.saveMovieSchedules(schedules);
  return { ok: true, schedule: sched };
}

function getBlockedSeatsForScreen(screenId) {
  const screen = db.getCinemaScreens().find(s => s.id === screenId);
  if (!screen || !screen.layout || !Array.isArray(screen.layout.rows)) return new Set();
  const blocked = new Set();
  for (const r of screen.layout.rows) {
    for (const blk of ['left', 'middle', 'right']) {
      for (const s of (r.blocks?.[blk] || [])) {
        if (s.status !== 'AVAILABLE') blocked.add(s.seatLabel);
      }
    }
  }
  return blocked;
}

function deleteScreen({ screenId, companyId, actor = null }) {
  const screens = db.getCinemaScreens();
  const idx = screens.findIndex(s => s.id === screenId);
  if (idx === -1) return { ok: false, statusCode: 404, error: 'Cinema screen not found.' };
  const screen = screens[idx];
  if (companyId && screen.companyId !== companyId) {
    return { ok: false, statusCode: 403, error: 'Cross-tenant screen deletion denied.' };
  }
  const activeBooked = findActiveBookedSeatsForScreen(screen);
  if (activeBooked.size > 0) {
    return {
      ok: false,
      statusCode: 409,
      code: 'ACTIVE_BOOKING_CONFLICT',
      error: `Cannot delete "${screen.name}" because it has ${activeBooked.size} active booked seat(s).`
    };
  }
  screens.splice(idx, 1);
  db.saveCinemaScreens(screens);
  const schedules = db.getMovieSchedules().filter(m => m.screenId !== screenId);
  db.saveMovieSchedules(schedules);
  supportRbacService.recordAuditLog({
    actorName: actor?.name || actor?.username || 'Client Admin',
    action: 'CINEMA_SCREEN_DELETED',
    targetResource: screenId,
    details: { name: screen.name, branchId: screen.branchId }
  });
  return { ok: true, entitlement: getScreenEntitlement({ companyId: screen.companyId, branchId: screen.branchId }) };
}

function deleteMovieSchedule({ scheduleId, companyId, actor = null }) {
  const schedules = db.getMovieSchedules();
  const idx = schedules.findIndex(m => m.id === scheduleId);
  if (idx === -1) return { ok: false, statusCode: 404, error: 'Schedule not found.' };
  if (companyId && schedules[idx].companyId !== companyId) {
    return { ok: false, statusCode: 403, error: 'Cross-tenant schedule deletion denied.' };
  }
  const removed = schedules.splice(idx, 1)[0];
  db.saveMovieSchedules(schedules);
  supportRbacService.recordAuditLog({
    actorName: actor?.name || actor?.username || 'Client Admin',
    action: 'MOVIE_SCHEDULE_DELETED',
    targetResource: scheduleId,
    details: { movieTitle: removed.movieTitle, screenId: removed.screenId }
  });
  return { ok: true };
}

module.exports = {
  getScreenEntitlement,
  listScreens,
  createScreen,
  deleteScreen,
  saveScreenLayout,
  listMovieSchedules,
  createMovieSchedule,
  deleteMovieSchedule,
  getBlockedSeatsForScreen
};
