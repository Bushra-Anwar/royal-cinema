const path = require('node:path');
const crypto = require('node:crypto');
const db = require('../database/db');
const { getDataDir } = require('../config/paths');
const supportRbacService = require('./supportRbacService');
const { summarizeTicketSales } = require('./ticketSalesAnalytics');

function round2(n) {
  return Number((Number(n) || 0).toFixed(2));
}

function getErpRecordsPath() {
  return path.join(getDataDir(), 'erp_records.json');
}

function getErpRecords() {
  return structuredClone(db.readJson(getErpRecordsPath()) || []);
}

async function saveErpRecords(records) {
  await db.writeJsonAsync(getErpRecordsPath(), Array.isArray(records) ? records : []);
}

function movieMediaPath(id) {
  return path.join(getDataDir(), 'movie_media_' + id + '.json');
}

async function persistMovieImage(value, companyId) {
  const text = String(value || '').trim();
  if (!text.startsWith('data:')) return text;
  const match = text.match(/^data:(image\/(?:png|jpeg|webp|gif));base64,([A-Za-z0-9+/=]+)$/i);
  if (!match) throw new Error('Choose a PNG, JPEG, WebP or GIF image.');
  const bytes = Buffer.from(match[2], 'base64');
  if (!bytes.length || bytes.length > 2 * 1024 * 1024) throw new Error('Movie images must be under 2 MB.');
  const id = crypto.createHash('sha256').update(String(companyId || '')).update(bytes).digest('hex');
  await db.writeJsonAsync(movieMediaPath(id), { contentType: match[1].toLowerCase(), bytes });
  return 'movie-media:' + id;
}

function displayMovieImage(value) {
  const ref = String(value || '');
  if (!/^movie-media:[a-f0-9]{64}$/.test(ref)) return ref;
  const media = db.readJson(movieMediaPath(ref.slice('movie-media:'.length)));
  if (!media?.bytes) return '';
  const bytes = Buffer.isBuffer(media.bytes) ? media.bytes :
    Buffer.from(typeof media.bytes.value === 'function' ? media.bytes.value() : (media.bytes.buffer || media.bytes));
  return 'data:' + media.contentType + ';base64,' + bytes.toString('base64');
}

function displayMovieMedia(movie) {
  return { ...movie, posterUrl: displayMovieImage(movie.posterUrl),
    posterStorageRef: String(movie.posterUrl || '').startsWith('movie-media:') ? movie.posterUrl : '',
    backdropStorageRef: String(movie.backdropUrl || '').startsWith('movie-media:') ? movie.backdropUrl : '',
    additionalImageRefs: Array.isArray(movie.additionalImages) ? movie.additionalImages : [],
    backdropUrl: displayMovieImage(movie.backdropUrl), bannerUrl: displayMovieImage(movie.bannerUrl),
    directorImage: displayMovieImage(movie.directorImage),
    castMembers: Array.isArray(movie.castMembers)
      ? movie.castMembers.map(cm => ({ ...cm, profileUrl: displayMovieImage(cm.profileUrl) }))
      : [],
    additionalImages: (Array.isArray(movie.additionalImages) ? movie.additionalImages : []).map(displayMovieImage) };
}

function movieActivity(record) {
  if (Array.isArray(record.activity)) return [...record.activity];
  const entries = [];
  if (record.updatedAt && record.createdAt && record.updatedAt !== record.createdAt) {
    entries.push({ action:'Edited', at:record.updatedAt, actor:record.updatedBy || '',
      branchId:record.branchId || null });
  }
  if (record.createdAt) entries.push({ action:'Created', at:record.createdAt,
    actor:record.createdBy || '', branchId:record.branchId || null });
  return entries;
}

function isMovieArchived({ movieId, movieTitle, companyId }) {
  const title = String(movieTitle || '').trim().toLowerCase();
  return getErpRecords().some(r => r.type === 'movies_catalog' && belongsToTenant(r, companyId, null) &&
    ((movieId && r.id === movieId) || (title && String(r.payload?.title || '').trim().toLowerCase() === title)) &&
    String(r.payload?.availabilityStatus || r.payload?.status || '').toUpperCase() === 'ARCHIVED');
}

function belongsToTenant(rec, companyId, branchId) {
  if (!rec || typeof rec !== 'object') return false;
  if (companyId && rec.companyId && rec.companyId !== companyId) return false;
  if (branchId && rec.branchId && rec.branchId !== branchId) return false;
  return true;
}

function parseTimeMinutes(timeStr) {
  const m = String(timeStr || '12:00').trim().match(/(\d{1,2}):(\d{2})\s*(AM|PM)?/i);
  if (!m) return 720;
  let hh = parseInt(m[1], 10);
  const mm = parseInt(m[2], 10);
  const ap = (m[3] || '').toUpperCase();
  if (ap === 'PM' && hh < 12) hh += 12;
  if (ap === 'AM' && hh === 12) hh = 0;
  return hh * 60 + mm;
}

function formatMinutesToTime(mins) {
  const total = ((mins % 1440) + 1440) % 1440;
  const hh = String(Math.floor(total / 60)).padStart(2, '0');
  const mm = String(total % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

function detectScheduleConflicts({ companyId, branchId, movies, agreements, screens, schedules }) {
  const conflicts = [];
  const activeShows = (schedules || []).filter(s => String(s.status || '').toUpperCase() !== 'CANCELLED');
  const movieDurMap = new Map((movies || []).map(m => [String(m.title || '').toLowerCase(), Number(m.durationMinutes || 140)]));
  const screenMap = new Map((screens || []).map(s => [s.id, s]));

  // 1. Maintenance & Agreement expiry checks
  for (const sh of activeShows) {
    const scr = screenMap.get(sh.screenId);
    if (scr && String(scr.status || '').toUpperCase() === 'MAINTENANCE') {
      conflicts.push({
        id: `cnf_maint_${sh.id}`,
        severity: 'Critical',
        type: 'SCREEN_MAINTENANCE',
        movie: sh.movieTitle,
        screen: scr.name || sh.screenId,
        date: sh.showDate,
        time: sh.showTime,
        scheduleId: sh.id,
        reason: `Screen "${scr.name}" is marked under MAINTENANCE.`
      });
    }
    const agr = (agreements || []).find(a =>
      String(a.movieTitle || '').toLowerCase() === String(sh.movieTitle || '').toLowerCase()
    );
    if (agr && agr.endDate && sh.showDate && sh.showDate > agr.endDate) {
      conflicts.push({
        id: `cnf_rights_${sh.id}`,
        severity: 'High',
        type: 'RIGHTS_EXPIRED',
        movie: sh.movieTitle,
        screen: scr?.name || sh.screenId,
        date: sh.showDate,
        time: sh.showTime,
        scheduleId: sh.id,
        reason: `Screening rights expired on ${agr.endDate} (Show scheduled on ${sh.showDate}).`
      });
    }
  }

  // 2. Overlap & turnaround buffer checks per screen + date
  const byScreenDate = new Map();
  for (const sh of activeShows) {
    const key = `${sh.screenId}::${sh.showDate}`;
    if (!byScreenDate.has(key)) byScreenDate.set(key, []);
    byScreenDate.get(key).push(sh);
  }

  for (const [, list] of byScreenDate.entries()) {
    list.sort((a, b) => parseTimeMinutes(a.showTime) - parseTimeMinutes(b.showTime));
    for (let i = 0; i < list.length - 1; i++) {
      const cur = list[i];
      const nxt = list[i + 1];
      const curStart = parseTimeMinutes(cur.showTime);
      const curDur = Number(cur.durationMinutes || movieDurMap.get(String(cur.movieTitle || '').toLowerCase()) || 140);
      const buf = Number(cur.bufferMinutes ?? 20);
      const curEndWithBuf = curStart + curDur + buf;
      const nxtStart = parseTimeMinutes(nxt.showTime);
      const scr = screenMap.get(cur.screenId);

      if (nxtStart < curStart + curDur) {
        conflicts.push({
          id: `cnf_ovl_${cur.id}_${nxt.id}`,
          severity: 'Critical',
          type: 'SHOW_OVERLAP',
          movie: `${cur.movieTitle} vs ${nxt.movieTitle}`,
          screen: scr?.name || cur.screenId,
          date: cur.showDate,
          time: `${cur.showTime} / ${nxt.showTime}`,
          scheduleId: nxt.id,
          reason: `Overlapping showtimes on ${scr?.name || cur.screenId} (${cur.showTime} ends ${formatMinutesToTime(curStart + curDur)}, next starts ${nxt.showTime}).`
        });
      } else if (nxtStart < curEndWithBuf) {
        conflicts.push({
          id: `cnf_buf_${cur.id}_${nxt.id}`,
          severity: 'Warning',
          type: 'INSUFFICIENT_BUFFER',
          movie: `${cur.movieTitle} -> ${nxt.movieTitle}`,
          screen: scr?.name || cur.screenId,
          date: cur.showDate,
          time: `${cur.showTime} / ${nxt.showTime}`,
          scheduleId: nxt.id,
          reason: `Turnaround buffer below ${buf} mins (${nxtStart - (curStart + curDur)} mins gap).`
        });
      }
    }
  }

  return conflicts;
}

function getMoviesBootstrap({ companyId, branchId }) {
  const screens = (db.getCinemaScreens ? (db.getCinemaScreens() || []) : []).filter(s => belongsToTenant(s, companyId, branchId));
  const schedules = (db.getMovieSchedules ? (db.getMovieSchedules() || []) : []).filter(s => belongsToTenant(s, companyId, branchId));
  const bookings = (db.getBookings ? (db.getBookings() || []) : []).filter(b => belongsToTenant(b, companyId, branchId));
  const erpTenant = getErpRecords().filter(r => belongsToTenant(r, companyId, null));
  const erp = erpTenant.filter(r => belongsToTenant(r, companyId, branchId));

  let movies = erpTenant
    .filter(r => r.type === 'movies_catalog')
    .filter(r => {
      if (!branchId) return true;
      const p = r.payload || {};
      const bIds = Array.isArray(p.branchIds) ? p.branchIds : [];
      if (p.applyToAllBranches === true) return true;
      if (bIds.length > 0) return bIds.includes(branchId);
      if (r.branchId && r.branchId !== branchId) return false;
      return true;
    })
    .map(r => displayMovieMedia({
      id: r.id, ...r.payload, companyId: r.companyId, branchId: r.branchId,
      createdAt: r.createdAt, createdBy: r.createdBy, updatedAt: r.updatedAt, updatedBy: r.updatedBy,
      activity: movieActivity(r)
    }));
  // Auto-include any movie titles from existing schedules that aren't in movies_catalog yet
  const titleSet = new Set(movies.map(m => String(m.title || '').toLowerCase()));
  for (const sc of schedules) {
    const t = String(sc.movieTitle || sc.movie || '').trim();
    if (!t || titleSet.has(t.toLowerCase())) continue;
    titleSet.add(t.toLowerCase());
    movies.push({
      id: 'mv_auto_' + t.toLowerCase().replace(/[^a-z0-9]+/g, '_'),
      title: t,
      language: sc.language || 'Hindi',
      genre: 'Feature Film',
      certification: 'UA',
      durationMinutes: Number(sc.durationMinutes || 140),
      formats: [sc.format || '2D'],
      status: 'RUNNING',
      autoDerived: true
    });
  }

  const distributors = erpTenant.filter(r => r.type === 'distributors').map(r => ({ id: r.id, ...r.payload, createdAt: r.createdAt }));
  const distributorNames = new Map(distributors.map(d => [d.id, d.companyName]));
  for (const movie of movies) if (movie.distributorId && distributorNames.has(movie.distributorId))
    movie.distributorName = distributorNames.get(movie.distributorId);
  const agreements = erpTenant.filter(r => r.type === 'movie_agreements').map(r => ({ id: r.id, ...r.payload, createdAt: r.createdAt }));
  const pricingPlans = erpTenant.filter(r => r.type === 'pricing_plans').map(r => ({ id: r.id, ...r.payload, createdAt: r.createdAt }));
  const allocations = erp.filter(r => r.type === 'screen_allocations').map(r => ({ id: r.id, ...r.payload, createdAt: r.createdAt }));
  const settlements = erp.filter(r => r.type === 'distributor_settlements').map(r => ({ id: r.id, ...r.payload, createdAt: r.createdAt }));

  // Performance metrics from real bookings
  const perfByMovie = {};
  for (const b of bookings) {
    const mv = String(b.movieTitle || b.movie || 'Unknown').trim();
    if (!perfByMovie[mv]) perfByMovie[mv] = { movie: mv, bookings: 0, ticketsSold: 0, gross: 0, refunds: 0, net: 0 };
    const st = String(b.status || '').toUpperCase();
    const amt = Number(b.totalAmount || b.amount || 0);
    const tix = Array.isArray(b.seats) ? b.seats.length : 1;
    if (st === 'CANCELLED') {
      perfByMovie[mv].refunds += Number(b.refundAmount || amt);
    } else {
      perfByMovie[mv].bookings += 1;
      perfByMovie[mv].ticketsSold += tix;
      perfByMovie[mv].gross += amt;
    }
    perfByMovie[mv].net = round2(perfByMovie[mv].gross - perfByMovie[mv].refunds);
  }

  const movieReportRows = new Map();
  const distNames = new Map(distributors.map(d => [d.id, d.companyName]));
  for (const booking of bookings) {
    const movie = movies.find(m => m.id === booking.movieId ||
      String(m.title || '').toLowerCase() === String(booking.movieTitle || booking.movie || '').toLowerCase());
    const distributor = booking.distributorName || distNames.get(movie?.distributorId) || movie?.distributorName || '';
    const day = String(booking.showDate || booking.confirmedAt || booking.createdAt || '').slice(0,10);
    if (!day) continue;
    const key = [day, movie?.id || booking.movieTitle || '', distributor, booking.branchId || '',
      booking.screenId || booking.screenName || '', booking.showtime || booking.showTime || ''].join('|');
    const row = movieReportRows.get(key) || { date:day, movie:movie?.title || booking.movieTitle || 'Unknown',
      distributor:distributor || 'Unassigned', branchId:booking.branchId || null,
      screenId:booking.screenId || '', screen:booking.screenName || booking.screenId || '',
      showtime:booking.showtime || booking.showTime || '', tickets:0, gross:0, discount:0, refunds:0, tax:0, net:0 };
    const totals = summarizeTicketSales([booking]).totals;
    for (const field of ['tickets','gross','discount','refunds','tax','net'])
      row[field] = Math.round((row[field] + (field === 'discount' ? totals.discounts : totals[field] || 0)) * 100) / 100;
    movieReportRows.set(key,row);
  }

  const conflicts = detectScheduleConflicts({ companyId, branchId, movies, agreements, screens, schedules });

  const companies = (db.getCompanies ? (db.getCompanies() || []) : []);
  const company = companyId ? companies.find(c => c && c.id === companyId) : null;
  const branches = company && Array.isArray(company.branches)
    ? company.branches.map(b => ({ id: b.id, name: b.name || b.branchName || b.id }))
    : [];
  const allCompanyScreens = (db.getCinemaScreens ? (db.getCinemaScreens() || []) : []).filter(s => belongsToTenant(s, companyId, null));
  const allCompanySchedules = (db.getMovieSchedules ? (db.getMovieSchedules() || []) : []).filter(s => belongsToTenant(s, companyId, null));

  return {
    ok: true,
    movies,
    branches,
    screens,
    allScreens: allCompanyScreens,
    schedules,
    allSchedules: allCompanySchedules,
    allocations,
    distributors,
    agreements,
    pricingPlans,
    settlements,
    conflicts,
    performance: Object.values(perfByMovie),
    movieReportRows: Array.from(movieReportRows.values()).sort((a,b)=>b.date.localeCompare(a.date)),
    generatedAt: new Date().toISOString()
  };
}

async function saveMovie({ companyId, branchId, body = {}, actor }) {
  const title = String(body.title || '').trim();
  if (!title) return { ok: false, statusCode: 400, error: 'Movie title is required.' };
  const erp = getErpRecords();
  const actorName = actor?.name || actor?.username || 'Manager';

  if (!body.id) {
    const dup = erp.find(r => r.type === 'movies_catalog' && belongsToTenant(r, companyId, null) && String(r.payload?.title || '').toLowerCase() === title.toLowerCase());
    if (dup) return { ok: false, statusCode: 409, error: `Movie "${title}" already exists in the library.` };
  } else if (String(body.id).startsWith('mv_auto_')) {
    const existingByTitle = erp.find(r => r.type === 'movies_catalog' && belongsToTenant(r, companyId, null) && String(r.payload?.title || '').toLowerCase() === title.toLowerCase());
    if (existingByTitle) body.id = existingByTitle.id;
  } else {
    const dupOther = erp.find(r => r.type === 'movies_catalog' && r.id !== body.id && belongsToTenant(r, companyId, null) && String(r.payload?.title || '').toLowerCase() === title.toLowerCase());
    if (dupOther) return { ok: false, statusCode: 409, error: `Movie "${title}" already exists in the library.` };
  }

  // Resolve or auto-create distributor if distributorName is supplied
  let distributorId = body.distributorId || null;
  let distributorName = String(body.distributorName || '').trim();
  if (!distributorId && distributorName) {
    const existingDist = erp.find(r => r.type === 'distributors' && belongsToTenant(r, companyId, null) && String(r.payload?.companyName || '').toLowerCase() === distributorName.toLowerCase());
    if (existingDist) {
      distributorId = existingDist.id;
      distributorName = existingDist.payload.companyName;
    } else {
      const newDist = {
        id: 'dst_' + Date.now().toString(36) + crypto.randomBytes(2).toString('hex'),
        type: 'distributors',
        companyId: companyId || null,
        branchId: body.branchId || branchId || null,
        createdBy: actorName,
        createdAt: new Date().toISOString(),
        payload: {
          companyName: distributorName,
          contactPerson: String(body.distributorContactPerson || '').trim(),
          phone: String(body.distributorPhone || '').trim(),
          email: String(body.distributorEmail || '').trim(),
          address: String(body.distributorAddress || '').trim(),
          gstin: String(body.distributorGstin || '').trim(),
          status: 'ACTIVE',
          active: true
        }
      };
      erp.unshift(newDist);
      distributorId = newDist.id;
    }
  } else if (distributorId) {
    const distRec = erp.find(r => r.id === distributorId && r.type === 'distributors');
    if (distRec) distributorName = distRec.payload?.companyName || distributorName;
  }

  const rawAvail = String(body.availabilityStatus || body.status || 'NOW_PLAYING').trim().toUpperCase().replace(/\s+/g, '_');
  const availabilityStatus = ['NOW_PLAYING', 'COMING_SOON', 'NOT_AVAILABLE', 'ARCHIVED'].includes(rawAvail) ? rawAvail : 'NOW_PLAYING';
  const formatsArr = Array.isArray(body.formats)
    ? body.formats
    : String(body.format || body.formats || '2D').split(',').map(x => x.trim()).filter(Boolean);

  const posterUrl = await persistMovieImage(body.posterUrl, companyId);
  const backdropUrl = await persistMovieImage(body.backdropUrl || body.bannerUrl, companyId);
  const directorImage = await persistMovieImage(body.directorImage, companyId);
  const rawCastMembers = Array.isArray(body.castMembers) ? body.castMembers : [];
  const seenCastNames = new Set();
  const castMembers = [];
  for (const cm of rawCastMembers) {
    const name = String(cm?.name || '').trim();
    if (!name) continue;
    const key = name.toLowerCase();
    if (seenCastNames.has(key)) continue;
    seenCastNames.add(key);
    const profileUrl = await persistMovieImage(cm?.profileUrl || '', companyId);
    castMembers.push({ name, character: String(cm?.character || '').trim(), profileUrl });
  }
  const additionalImages = await Promise.all((Array.isArray(body.additionalImages) ? body.additionalImages : [])
    .map(image => persistMovieImage(image, companyId)));
  const payload = {
    title,
    originalTitle: String(body.originalTitle || '').trim(),
    tmdbId: body.tmdbId ? Number(body.tmdbId) : undefined,
    additionalImages: additionalImages.filter(Boolean),
    synopsis: String(body.synopsis || '').trim(),
    durationMinutes: Math.max(30, Number(body.durationMinutes || 140)),
    releaseDate: String(body.releaseDate || '').trim(),
    language: String(body.language || 'Hindi').trim(),
    audioLanguages: String(body.audioLanguages || body.language || 'Hindi').trim(),
    genre: String(body.genre || 'Drama').trim(),
    certification: String(body.certificate || body.certification || 'UA').trim(),
    rating: String(body.rating || '8.5').trim(),
    trailerUrl: String(body.trailerUrl || '').trim(),
    country: String(body.country || 'India').trim(),
    productionCompany: String(body.productionCompany || '').trim(),
    director: String(body.director || '').trim(),
    directorImage,
    castMembers,
    cast: castMembers.length ? castMembers.map(c => c.name).join(', ') : String(body.cast || '').trim(),
    subtitles: Boolean(body.subtitles),
    formats: formatsArr.length ? formatsArr : ['2D'],
    format: formatsArr[0] || '2D',
    soundFormat: String(body.soundFormat || 'Dolby Atmos').trim(),
    posterUrl,
    backdropUrl,
    bannerUrl: backdropUrl,
    branchId: (body.applyToAllBranches === true || body.branchId === 'ALL' || body.branchId === '')
      ? null
      : ((Array.isArray(body.branchIds) && body.branchIds[0]) || (body.branchId && body.branchId !== 'ALL' ? String(body.branchId).trim() : null) || branchId || null),
    branchIds: (body.applyToAllBranches === true || body.branchId === 'ALL' || body.branchId === '')
      ? []
      : (Array.isArray(body.branchIds) ? body.branchIds.map(x => String(x || '').trim()).filter(x => x && x !== 'ALL') : []),
    applyToAllBranches: body.applyToAllBranches === true || body.branchId === 'ALL' || body.branchId === '',
    screenId: body.screenId || null,
    distributorId,
    distributorName,
    distributorSharePct: Math.max(0, Math.min(100, Number(body.distributorSharePct ?? 50))),
    basePrice: body.basePrice != null && body.basePrice !== '' ? Math.max(0, Number(body.basePrice)) : null,
    availabilityStatus,
    status: availabilityStatus === 'ARCHIVED' ? 'ARCHIVED' : 'PUBLISHED',
    archivedAt: availabilityStatus === 'ARCHIVED' ? new Date().toISOString() : null
  };

  let saved, wasArchived = false, previousArchive = {};
  if (body.id && !String(body.id).startsWith('mv_auto_')) {
    const idx = erp.findIndex(r => r.id === body.id && r.type === 'movies_catalog' && belongsToTenant(r, companyId, null));
    if (idx === -1) return { ok: false, statusCode: 404, error: 'Movie not found for your cinema.' };
    erp[idx].activity = movieActivity(erp[idx]);
    wasArchived = erp[idx].payload?.availabilityStatus === 'ARCHIVED';
    if (wasArchived) previousArchive = {
      archivedAt:erp[idx].payload.archivedAt, archivedBy:erp[idx].payload.archivedBy,
      archiveBranchId:erp[idx].payload.archiveBranchId, archiveReason:erp[idx].payload.archiveReason
    };
    erp[idx].payload = { ...erp[idx].payload, ...payload };
    erp[idx].branchId = payload.branchId;
    erp[idx].updatedBy = actorName;
    erp[idx].updatedAt = new Date().toISOString();
    saved = erp[idx];
  } else {
    saved = {
      id: 'mov_' + Date.now().toString(36) + crypto.randomBytes(2).toString('hex'),
      type: 'movies_catalog',
      companyId: companyId || null,
      branchId: payload.branchId || null,
      createdBy: actorName,
      updatedBy: actorName,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      payload
    };
    erp.unshift(saved);
  }
  saved.activity = body.id && !String(body.id).startsWith('mv_auto_') ? movieActivity(saved) : [];
  if (availabilityStatus === 'ARCHIVED' && wasArchived) Object.assign(saved.payload, previousArchive);
  if (availabilityStatus === 'ARCHIVED' && !wasArchived) {
    saved.payload.archivedBy = actorName;
    saved.payload.archiveBranchId = actor?.branchId || payload.branchId || branchId || null;
    saved.payload.archiveReason = String(body.archiveReason || '').trim();
  }
  saved.activity.unshift({ action: availabilityStatus === 'ARCHIVED' && !wasArchived ? 'Archived' : body.id && !String(body.id).startsWith('mv_auto_') ? 'Edited' : 'Created',
    at: new Date().toISOString(), actor: actorName, branchId: payload.branchId || branchId || null,
    screenId: payload.screenId || null, reason: availabilityStatus === 'ARCHIVED' ? String(body.archiveReason || '') : '' });
  await saveErpRecords(erp);
  await db.flushWrites();
  supportRbacService.recordAuditLog({ actorName, action: body.id ? 'MOVIE_UPDATED' : 'MOVIE_CREATED', targetResource: saved.id, details: { title, availabilityStatus } });
  return { ok: true, movie: { id: saved.id, companyId: saved.companyId, branchId: saved.branchId, ...saved.payload } };
}

async function archiveMovie({ companyId, movieId, restore = false, forceArchive = false, availabilityStatus = 'NOW_PLAYING', reason = '', actor }) {
  if (!movieId) return { ok: false, statusCode: 400, error: 'Movie ID is required.' };
  const erp = getErpRecords();
  const idx = erp.findIndex(r => r.id === movieId && r.type === 'movies_catalog' && belongsToTenant(r, companyId, null));
  if (idx === -1) return { ok: false, statusCode: 404, error: 'Movie not found for your cinema.' };
  const actorName = actor?.name || actor?.username || 'Manager';
  const now = new Date().toISOString();
  const todayStr = now.slice(0, 10);
  if (!restore && !forceArchive) {
    const movieTitleLower = String(erp[idx].payload?.title || '').trim().toLowerCase();
    const { listMovieSchedules } = require('./cinemaScreenService');
    const activeShows = listMovieSchedules({ companyId }).filter(s => {
      if (!s) return false;
      const st = String(s.status || 'ACTIVE').toUpperCase();
      if (['CANCELLED', 'CANCELED', 'INACTIVE', 'ARCHIVED', 'COMPLETED'].includes(st)) return false;
      const sameMovie = s.movieId === movieId || (movieTitleLower && String(s.movieTitle || '').trim().toLowerCase() === movieTitleLower);
      if (!sameMovie) return false;
      return !s.showDate || String(s.showDate).slice(0, 10) >= todayStr;
    });
    const allBookings = (typeof db.getBookings === 'function' ? db.getBookings() : []) || [];
    const unresolvedBookings = allBookings.filter(b => {
      if (!b || (companyId && b.companyId && b.companyId !== companyId)) return false;
      const st = String(b.status || '').toUpperCase();
      if (['CANCELLED', 'CANCELED', 'RELEASED', 'FAILED'].includes(st)) return false;
      const sameMovie = b.movieId === movieId || (movieTitleLower && String(b.movieTitle || b.movie || '').trim().toLowerCase() === movieTitleLower);
      if (!sameMovie) return false;
      return !b.showDate || String(b.showDate).slice(0, 10) >= todayStr;
    });
    if (activeShows.length > 0 || unresolvedBookings.length > 0) {
      return {
        ok: false,
        statusCode: 409,
        requiresConfirmation: true,
        activeShowsCount: activeShows.length,
        upcomingBookingsCount: unresolvedBookings.length,
        error: `This movie has ${activeShows.length} active upcoming show(s) and ${unresolvedBookings.length} unresolved booking(s). Confirm archive override to proceed without deleting historical records.`
      };
    }
  }
  if (restore) {
    erp[idx].payload.availabilityStatus = availabilityStatus || 'NOW_PLAYING';
    erp[idx].payload.status = 'PUBLISHED';
    erp[idx].payload.archivedAt = null;
  } else {
    erp[idx].payload.availabilityStatus = 'ARCHIVED';
    erp[idx].payload.status = 'ARCHIVED';
    erp[idx].payload.archivedAt = now;
    erp[idx].payload.archivedBy = actorName;
    erp[idx].payload.archiveBranchId = actor?.branchId || erp[idx].branchId || null;
    erp[idx].payload.archiveReason = String(reason || '').trim();
  }
  const previousActivity = movieActivity(erp[idx]);
  erp[idx].activity = [{ action:restore ? 'Restored' : 'Archived', at:now, actor:actorName,
    branchId:actor?.branchId || erp[idx].branchId || null, reason:String(reason || '').trim() }, ...previousActivity];
  erp[idx].updatedBy = actorName;
  erp[idx].updatedAt = now;
  await saveErpRecords(erp);
  await db.flushWrites();
  supportRbacService.recordAuditLog({ actorName, action: restore ? 'MOVIE_RESTORED' : 'MOVIE_ARCHIVED', targetResource: movieId, details: { title: erp[idx].payload.title } });
  return { ok: true, movie: { id: erp[idx].id, ...erp[idx].payload } };
}

async function saveDistributor({ companyId, branchId, body = {}, actor }) {
  const companyName = String(body.companyName || body.name || '').trim();
  if (!companyName) return { ok: false, statusCode: 400, error: 'Distributor name is required.' };
  const erp = getErpRecords();
  const actorName = actor?.name || actor?.username || 'Manager';
  if (!body.id) {
    const dup = erp.find(r => r.type === 'distributors' && belongsToTenant(r, companyId, null) && String(r.payload?.companyName || '').toLowerCase() === companyName.toLowerCase());
    if (dup) return { ok: false, statusCode: 409, error: `Distributor "${companyName}" already exists.` };
  }
  const status = String(body.status || (body.active === false ? 'ARCHIVED' : 'ACTIVE')).toUpperCase();
  const payload = {
    companyName,
    contactPerson: String(body.contactPerson || '').trim(),
    address: String(body.address || '').trim(),
    phone: String(body.phone || '').trim(),
    email: String(body.email || '').trim(),
    gstin: String(body.gstin || '').trim(),
    bankAccount: String(body.bankAccount || '').trim(),
    notes: String(body.notes || '').trim(),
    status,
    active: status !== 'ARCHIVED',
    archivedAt: status === 'ARCHIVED' ? new Date().toISOString() : null
  };
  let saved;
  if (body.id) {
    const idx = erp.findIndex(r => r.id === body.id && r.type === 'distributors' && belongsToTenant(r, companyId, null));
    if (idx === -1) return { ok: false, statusCode: 404, error: 'Distributor not found for your cinema.' };
    erp[idx].payload = { ...erp[idx].payload, ...payload };
    erp[idx].updatedBy = actorName;
    erp[idx].updatedAt = new Date().toISOString();
    saved = erp[idx];
  } else {
    saved = {
      id: 'dst_' + Date.now().toString(36) + crypto.randomBytes(2).toString('hex'),
      type: 'distributors',
      companyId: companyId || null,
      branchId: branchId || null,
      createdBy: actorName,
      updatedBy: actorName,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      payload
    };
    erp.unshift(saved);
  }
  await saveErpRecords(erp);
  await db.flushWrites();
  supportRbacService.recordAuditLog({ actorName, action: 'DISTRIBUTOR_SAVED', targetResource: saved.id, details: { companyName } });
  return { ok: true, distributor: { id: saved.id, ...saved.payload } };
}

async function archiveDistributor({ companyId, distributorId, restore = false, actor }) {
  if (!distributorId) return { ok: false, statusCode: 400, error: 'Distributor ID is required.' };
  const erp = getErpRecords();
  const idx = erp.findIndex(r => r.id === distributorId && r.type === 'distributors' && belongsToTenant(r, companyId, null));
  if (idx === -1) return { ok: false, statusCode: 404, error: 'Distributor not found.' };
  const now = new Date().toISOString();
  const actorName = actor?.name || actor?.username || 'Manager';
  erp[idx].payload.status = restore ? 'ACTIVE' : 'ARCHIVED';
  erp[idx].payload.active = restore;
  erp[idx].payload.archivedAt = restore ? null : now;
  erp[idx].updatedBy = actorName;
  erp[idx].updatedAt = now;
  await saveErpRecords(erp);
  await db.flushWrites();
  supportRbacService.recordAuditLog({ actorName, action: restore ? 'DISTRIBUTOR_RESTORED' : 'DISTRIBUTOR_ARCHIVED', targetResource: distributorId, details: { companyName: erp[idx].payload.companyName } });
  return { ok: true, distributor: { id: erp[idx].id, ...erp[idx].payload } };
}

function getPublicMovies({ companyId, branchId, strictTenant = false } = {}) {
  const erp = getErpRecords();
  const distMap = new Map();
  erp.filter(r => r && r.type === 'distributors' && (!companyId || (strictTenant ? r.companyId === companyId : (!r.companyId || r.companyId === companyId))))
    .forEach(d => distMap.set(d.id, { id: d.id, ...d.payload }));
  const movies = erp
    .filter(r => r && r.type === 'movies_catalog' && (strictTenant && companyId ? r.companyId === companyId : belongsToTenant(r, companyId, null)))
    .filter(r => {
      const avail = String(r.payload?.availabilityStatus || r.payload?.status || 'NOW_PLAYING').toUpperCase();
      if (avail === 'ARCHIVED' || avail === 'NOT_AVAILABLE') return false;
      const bIds = Array.isArray(r.payload?.branchIds) ? r.payload.branchIds : [];
      if (branchId) {
        if (bIds.length > 0) {
          if (!bIds.includes(branchId)) return false;
        } else if (r.branchId && r.branchId !== branchId) {
          return false;
        }
      }
      return true;
    })
    .map(r => {
      const p = r.payload || {};
      const dist = p.distributorId ? distMap.get(p.distributorId) : null;
      return displayMovieMedia({
        id: r.id,
        companyId: r.companyId,
        branchId: r.branchId || p.branchId || null,
        branchIds: Array.isArray(p.branchIds) ? p.branchIds : [],
        screenId: p.screenId || null,
        title: p.title,
        synopsis: p.synopsis || '',
        durationMinutes: Number(p.durationMinutes || 140),
        releaseDate: p.releaseDate || '',
        language: p.language || 'Hindi',
        genre: p.genre || 'Drama',
        certificate: p.certification || 'UA',
        rating: p.rating || '8.5',
        trailerUrl: p.trailerUrl || '',
        formats: Array.isArray(p.formats) ? p.formats : [p.format || '2D'],
        soundFormat: p.soundFormat || 'Dolby Atmos',
        posterUrl: p.posterUrl || '',
        backdropUrl: p.backdropUrl || p.bannerUrl || '',
        director: p.director || '',
        directorImage: p.directorImage || '',
        cast: p.cast || '',
        castMembers: Array.isArray(p.castMembers) ? p.castMembers : [],
        tmdbId: p.tmdbId || null,
        availabilityStatus: String(p.availabilityStatus || 'NOW_PLAYING').toUpperCase(),
        distributorName: dist?.companyName || p.distributorName || '',
        distributor: dist ? {
          name: dist.companyName,
          contactPerson: dist.contactPerson || '',
          phone: dist.phone || '',
          email: dist.email || ''
        } : (p.distributorName ? { name: p.distributorName } : null)
      });
    });
  // Older cinemas may have scheduled titles without a catalogue record.
  // Keep those real schedules visible while respecting archived catalogue titles.
  const catalogTitles = new Set(erp.filter(r => r.type === 'movies_catalog')
    .map(r => String(r.payload?.title || '').trim().toLowerCase()));
  const schedules = (db.getMovieSchedules ? db.getMovieSchedules() : []) || [];
  for (const show of schedules) {
    if (strictTenant && companyId) {
      if (show.companyId !== companyId) continue;
      if (branchId && show.branchId && show.branchId !== branchId) continue;
    } else if (!belongsToTenant(show, companyId, branchId)) {
      continue;
    }
    if (['CANCELLED', 'CANCELED', 'INACTIVE', 'ARCHIVED'].includes(String(show.status || '').toUpperCase())) continue;
    const title = String(show.movieTitle || show.movie || '').trim();
    const key = title.toLowerCase();
    if (!title || catalogTitles.has(key)) continue;
    catalogTitles.add(key);
    movies.push({
      id: 'mv_auto_' + key.replace(/[^a-z0-9]+/g, '_'),
      companyId: show.companyId || companyId || null,
      branchId: show.branchId || null,
      screenId: show.screenId || null,
      title,
      durationMinutes: Number(show.durationMinutes || 140),
      language: show.language || 'Hindi',
      genre: show.genre || 'Feature Film',
      certificate: show.certificate || 'UA',
      posterUrl: show.posterUrl || '',
      trailerUrl: show.trailerUrl || '',
      formats: [show.format || '2D'],
      availabilityStatus: 'NOW_PLAYING',
      distributorName: show.distributorName || ''
    });
  }
  return { ok: true, movies };
}

async function saveAgreement({ companyId, branchId, body = {}, actor }) {
  const movieTitle = String(body.movieTitle || '').trim();
  const distributorId = String(body.distributorId || '').trim();
  if (!movieTitle || !distributorId) return { ok: false, statusCode: 400, error: 'Movie and distributor are required for an agreement.' };
  const erp = getErpRecords();
  const dist = erp.find(r => r.id === distributorId && r.type === 'distributors');
  const distShare = Math.max(0, Math.min(100, Number(body.distributorSharePct ?? 50)));
  const payload = {
    movieTitle,
    distributorId,
    distributorName: dist?.payload?.companyName || String(body.distributorName || 'Distributor'),
    reference: String(body.reference || ('AGR-' + Date.now().toString().slice(-6))).trim(),
    startDate: String(body.startDate || '').trim(),
    endDate: String(body.endDate || '').trim(),
    allowedFormats: String(body.allowedFormats || '2D, 3D').trim(),
    model: String(body.model || 'REVENUE_SHARE').toUpperCase(),
    distributorSharePct: distShare,
    cinemaSharePct: round2(100 - distShare),
    minimumGuarantee: Math.max(0, Number(body.minimumGuarantee || 0)),
    fixedRental: Math.max(0, Number(body.fixedRental || 0)),
    deductionsPct: Math.max(0, Number(body.deductionsPct || 0)),
    settlementFrequency: String(body.settlementFrequency || 'Weekly').trim(),
    status: String(body.status || 'ACTIVE').toUpperCase()
  };
  let saved;
  if (body.id) {
    const idx = erp.findIndex(r => r.id === body.id && r.type === 'movie_agreements');
    if (idx === -1) return { ok: false, statusCode: 404, error: 'Agreement not found.' };
    erp[idx].payload = { ...erp[idx].payload, ...payload };
    saved = erp[idx];
  } else {
    saved = {
      id: 'agr_' + Date.now().toString(36),
      type: 'movie_agreements',
      companyId: companyId || null,
      branchId: branchId || null,
      createdBy: actor?.name || 'Manager',
      createdAt: new Date().toISOString(),
      payload
    };
    erp.unshift(saved);
  }
  await saveErpRecords(erp);
  await db.flushWrites();
  supportRbacService.recordAuditLog({ actorName: actor?.name || 'Manager', action: 'MOVIE_AGREEMENT_SAVED', targetResource: saved.id, details: payload });
  return { ok: true, agreement: { id: saved.id, ...saved.payload } };
}

function normalizeOfferPosterUrl(raw) {
  const val = String(raw || '').trim();
  if (!val) return '';
  if (/^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(val) || /^https?:\/\//i.test(val) || val.startsWith('/')) {
    return val;
  }
  return '';
}

function normalizeOffersList(offers = []) {
  if (!Array.isArray(offers)) return [];
  const nowIso = new Date().toISOString();
  return offers.filter(Boolean).map((o) => {
    const startDate = String(o.startDate || '').trim();
    const endDate = String(o.endDate || '').trim();
    if (startDate && endDate && startDate > endDate) {
      throw new Error(`Offer "${o.name || 'Offer'}" start date cannot be after expiry date.`);
    }
    return {
      ...o,
      id: String(o.id || ('ofr_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6))),
      name: String(o.name || '').trim(),
      description: String(o.description || '').trim(),
      posterUrl: normalizeOfferPosterUrl(o.posterUrl || o.image || ''),
      code: String(o.code || '').trim().toUpperCase(),
      startDate,
      endDate,
      movieIds: Array.isArray(o.movieIds) ? o.movieIds.filter(Boolean) : [],
      branchIds: Array.isArray(o.branchIds) ? o.branchIds.filter(Boolean) : [],
      showTimes: Array.isArray(o.showTimes) ? o.showTimes.filter(Boolean) : [],
      weekdays: Array.isArray(o.weekdays) ? o.weekdays.map(Number).filter(n => Number.isInteger(n) && n >= 0 && n <= 6) : [],
      active: o.active !== false,
      paused: Boolean(o.paused),
      deleted: Boolean(o.deleted),
      createdAt: o.createdAt || nowIso,
      updatedAt: nowIso
    };
  });
}

async function savePricingPlan({ companyId, branchId, body = {}, actor }) {
  const name = String(body.name || '').trim();
  if (!name) return { ok: false, statusCode: 400, error: 'Pricing plan name is required.' };
  let normalizedOffers = [];
  try {
    normalizedOffers = normalizeOffersList(body.offers);
  } catch (err) {
    return { ok: false, statusCode: 400, error: err.message || 'Invalid offer configuration.' };
  }
  const erp = getErpRecords();
  const payload = {
    name,
    regularPrice: body.defaultPrice != null ? (body.regularPrice == null || body.regularPrice === '' ? null : Math.max(0, Number(body.regularPrice))) : Math.max(0, Number(body.regularPrice ?? 150)),
    premiumPrice: body.defaultPrice != null ? (body.premiumPrice == null || body.premiumPrice === '' ? null : Math.max(0, Number(body.premiumPrice))) : Math.max(0, Number(body.premiumPrice ?? 220)),
    reclinerPrice: body.defaultPrice != null ? (body.reclinerPrice == null || body.reclinerPrice === '' ? null : Math.max(0, Number(body.reclinerPrice))) : Math.max(0, Number(body.reclinerPrice ?? 350)),
    weekdayPrice: body.defaultPrice != null ? (body.weekdayPrice == null || body.weekdayPrice === '' ? null : Math.max(0, Number(body.weekdayPrice))) : Math.max(0, Number(body.weekdayPrice ?? 150)),
    weekendPrice: body.defaultPrice != null ? (body.weekendPrice == null || body.weekendPrice === '' ? null : Math.max(0, Number(body.weekendPrice))) : Math.max(0, Number(body.weekendPrice ?? 200)),
    morningPrice: body.defaultPrice != null ? (body.morningPrice == null || body.morningPrice === '' ? null : Math.max(0, Number(body.morningPrice))) : Math.max(0, Number(body.morningPrice ?? 120)),
    eveningPrice: body.defaultPrice != null ? (body.eveningPrice == null || body.eveningPrice === '' ? null : Math.max(0, Number(body.eveningPrice))) : Math.max(0, Number(body.eveningPrice ?? 190)),
    bookingFee: Math.max(0, Number(body.bookingFee || 0)),
    validityFrom: String(body.validityFrom || '').trim(),
    validityTo: String(body.validityTo || '').trim(),
    defaultPrice: body.defaultPrice == null ? undefined : Number(body.defaultPrice),
    categoryPrices: body.categoryPrices || {},
    screenPrices: body.screenPrices || {},
    dayPrices: body.dayPrices || {},
    holidayPrices: body.holidayPrices || {},
    showPrices: body.showPrices || {},
    moviePrices: body.moviePrices || {},
    offers: normalizedOffers
  };
  let saved;
  if (body.id) {
    const idx = erp.findIndex(r => r.id === body.id && r.type === 'pricing_plans' && belongsToTenant(r, companyId, null));
    if (idx === -1) return { ok: false, statusCode: 404, error: 'Pricing plan not found.' };
    erp[idx].payload = { ...erp[idx].payload, ...payload };
    saved = erp[idx];
  } else {
    saved = {
      id: 'prc_' + Date.now().toString(36),
      type: 'pricing_plans',
      companyId: companyId || null,
      branchId: branchId || null,
      createdBy: actor?.name || 'Manager',
      createdAt: new Date().toISOString(),
      payload
    };
    erp.unshift(saved);
  }
  await saveErpRecords(erp);
  await db.flushWrites();
  supportRbacService.recordAuditLog({ actorName: actor?.name || 'Manager', action: 'PRICING_PLAN_SAVED', targetResource: saved.id, details: payload });
  return { ok: true, pricingPlan: { id: saved.id, ...saved.payload } };
}

async function saveScreenAllocation({ companyId, branchId, body = {}, actor }) {
  const screenId = String(body.screenId || '').trim();
  const movieTitle = String(body.movieTitle || '').trim();
  if (!screenId || !movieTitle) return { ok: false, statusCode: 400, error: 'Screen and movie are required.' };
  const erp = getErpRecords();
  const payload = {
    screenId,
    movieTitle,
    fromDate: String(body.fromDate || '').trim(),
    toDate: String(body.toDate || '').trim(),
    bufferMinutes: Math.max(5, Number(body.bufferMinutes || 20)),
    formats: String(body.formats || '2D').trim()
  };
  const saved = {
    id: 'alc_' + Date.now().toString(36),
    type: 'screen_allocations',
    companyId: companyId || null,
    branchId: branchId || null,
    createdBy: actor?.name || 'Manager',
    createdAt: new Date().toISOString(),
    payload
  };
  erp.unshift(saved);
  await saveErpRecords(erp);
  await db.flushWrites();
  return { ok: true, allocation: { id: saved.id, ...saved.payload } };
}

async function saveShowSchedule({ companyId, branchId, body = {}, actor }) {
  const screenId = String(body.screenId || '').trim();
  const movieTitle = String(body.movieTitle || '').trim();
  const showDate = String(body.showDate || '').trim();
  const showTime = String(body.showTime || '').trim();
  if (!screenId || !movieTitle || !showDate || !showTime) {
    return { ok: false, statusCode: 400, error: 'Screen, movie, date, and start time are required.' };
  }

  const screens = (db.getCinemaScreens ? (db.getCinemaScreens() || []) : []).filter(s => belongsToTenant(s, companyId, branchId));
  const screen = screens.find(s => s.id === screenId);
  if (!screen) return { ok: false, statusCode: 404, error: 'Selected screen not found.' };
  if (String(screen.status || '').toUpperCase() === 'MAINTENANCE') {
    return { ok: false, statusCode: 409, error: `Screen "${screen.name}" is currently under MAINTENANCE.` };
  }

  const erp = getErpRecords().filter(r => belongsToTenant(r, companyId, null));
  const movies = erp.filter(r => r.type === 'movies_catalog').map(r => ({ id: r.id, ...r.payload }));
  const mvMeta = movies.find(m => (body.movieId && m.id === body.movieId) || String(m.title || '').toLowerCase() === movieTitle.toLowerCase());
  if (String(mvMeta?.availabilityStatus || mvMeta?.status || '').toUpperCase() === 'ARCHIVED') {
    return { ok: false, statusCode: 409, error: 'Archived movies cannot be scheduled. Restore the movie first.' };
  }
  const todayIso = new Date().toISOString().slice(0, 10);
  if (!body.allowPast && showDate < todayIso) {
    return { ok: false, statusCode: 400, error: `Cannot schedule show in the past (${showDate}).` };
  }
  const durationMinutes = Number(body.durationMinutes || mvMeta?.durationMinutes || 140);
  const bufferMinutes = Number(body.bufferMinutes ?? 20);
  const status = String(body.status || 'SCHEDULED').toUpperCase();

  // Check screening rights validity if publishing
  const agreements = erp.filter(r => r.type === 'movie_agreements').map(r => r.payload);
  const agr = agreements.find(a => String(a.movieTitle || '').toLowerCase() === movieTitle.toLowerCase());
  if (status !== 'DRAFT' && agr && agr.endDate && showDate > agr.endDate) {
    return { ok: false, statusCode: 409, error: `Screening rights for "${movieTitle}" expired on ${agr.endDate}. Cannot publish show on ${showDate}.` };
  }

  const schedules = db.getMovieSchedules ? (db.getMovieSchedules() || []) : [];

  // Protect confirmed bookings on existing show edit
  if (body.id) {
    const existing = schedules.find(s => s.id === body.id);
    if (!existing) return { ok: false, statusCode: 404, error: 'Show schedule not found.' };
    const bookings = (db.getBookings ? (db.getBookings() || []) : []).filter(b =>
      String(b.status || '').toUpperCase() !== 'CANCELLED' &&
      (b.showId === existing.id || (String(b.movieTitle || b.movie || '').toLowerCase() === String(existing.movieTitle || '').toLowerCase() && (b.showTime || b.showtime) === existing.showTime))
    );
    if (bookings.length > 0 && !body.forceReschedule && (existing.showTime !== showTime || existing.showDate !== showDate || existing.screenId !== screenId)) {
      return { ok: false, statusCode: 409, error: `Show has ${bookings.length} confirmed booking(s). Explicit reschedule confirmation is required.` };
    }
  }

  // Overlap & buffer validation against other shows on same screen + date
  const newStart = parseTimeMinutes(showTime);
  const newEndWithBuf = newStart + durationMinutes + bufferMinutes;
  for (const other of schedules) {
    if (body.id && other.id === body.id) continue;
    if (other.screenId !== screenId || other.showDate !== showDate) continue;
    if (String(other.status || '').toUpperCase() === 'CANCELLED') continue;
    const oStart = parseTimeMinutes(other.showTime);
    const oDur = Number(other.durationMinutes || 140);
    const oBuf = Number(other.bufferMinutes ?? 20);
    const oEndWithBuf = oStart + oDur + oBuf;
    if (newStart < oEndWithBuf && oStart < newEndWithBuf) {
      return {
        ok: false,
        statusCode: 409,
        error: `Schedule conflict with "${other.movieTitle}" (${other.showTime} + ${oDur}m + ${oBuf}m buffer) on ${screen.name}.`
      };
    }
  }

  const expectedEndTime = String(body.endTime || '').trim() || formatMinutesToTime(newStart + durationMinutes);
  const overridePrice = body.overridePrice != null && body.overridePrice !== '' ? Math.max(0, Number(body.overridePrice)) : null;
  const movieId = body.movieId || mvMeta?.id || null;
  const actorName = actor?.name || actor?.username || 'Manager';
  let saved;
  if (body.id) {
    const idx = schedules.findIndex(s => s.id === body.id && belongsToTenant(s, companyId, null));
    if (idx === -1) return { ok: false, statusCode: 404, error: 'Show schedule not found.' };
    schedules[idx] = {
      ...schedules[idx],
      screenId,
      screenName: screen.name,
      movieId: movieId || schedules[idx].movieId || null,
      movieTitle,
      language: String(body.language || schedules[idx].language || 'Hindi').trim(),
      format: String(body.format || schedules[idx].format || '2D').trim(),
      showDate,
      showTime,
      expectedEndTime,
      durationMinutes,
      bufferMinutes,
      overridePrice: overridePrice !== null ? overridePrice : (schedules[idx].overridePrice ?? null),
      pricingPlanId: body.pricingPlanId || schedules[idx].pricingPlanId || null,
      status,
      updatedAt: new Date().toISOString()
    };
    saved = schedules[idx];
  } else {
    saved = {
      id: 'sch_' + crypto.randomBytes(6).toString('hex'),
      companyId: screen.companyId,
      branchId: screen.branchId,
      screenId,
      screenName: screen.name,
      movieId,
      movieTitle,
      language: String(body.language || 'Hindi').trim(),
      format: String(body.format || '2D').trim(),
      showDate,
      showTime,
      expectedEndTime,
      durationMinutes,
      bufferMinutes,
      overridePrice,
      pricingPlanId: body.pricingPlanId || null,
      status,
      createdBy: actorName,
      createdAt: new Date().toISOString()
    };
    schedules.unshift(saved);
  }
  db.saveMovieSchedules(schedules);
  await db.flushWrites();
  supportRbacService.recordAuditLog({ actorName, action: body.id ? 'SHOW_UPDATED' : 'SHOW_CREATED', targetResource: saved.id, details: { movieTitle, screenName: screen.name, showDate, showTime, status } });
  return { ok: true, schedule: saved };
}

async function updateShowStatus({ companyId, scheduleId, nextStatus, actor }) {
  const schedules = db.getMovieSchedules ? (db.getMovieSchedules() || []) : [];
  const idx = schedules.findIndex(s => s.id === scheduleId && (!companyId || s.companyId === companyId));
  if (idx === -1) return { ok: false, statusCode: 404, error: 'Show not found.' };
  schedules[idx].status = String(nextStatus || 'PUBLISHED').toUpperCase();
  schedules[idx].updatedAt = new Date().toISOString();
  db.saveMovieSchedules(schedules);
  await db.flushWrites();
  supportRbacService.recordAuditLog({ actorName: actor?.name || 'Manager', action: 'SHOW_STATUS_UPDATED', targetResource: scheduleId, details: { status: schedules[idx].status } });
  return { ok: true, schedule: schedules[idx] };
}

async function generateSettlement({ companyId, branchId, movieTitle, distributorId, periodFrom, periodTo, actor }) {
  const erp = getErpRecords();
  const agr = erp.find(r => r.type === 'movie_agreements' && belongsToTenant(r, companyId, branchId) && String(r.payload?.movieTitle || '').toLowerCase() === String(movieTitle || '').toLowerCase() && (!distributorId || r.payload?.distributorId === distributorId));
  if (!agr) return { ok: false, statusCode: 404, error: `No active distributor agreement found for "${movieTitle}". Create an agreement first.` };

  const dup = erp.find(r => r.type === 'distributor_settlements' && belongsToTenant(r, companyId, branchId) && r.payload?.movieTitle === movieTitle && r.payload?.periodFrom === periodFrom && r.payload?.periodTo === periodTo);
  if (dup) return { ok: false, statusCode: 409, error: 'Settlement already generated for this movie and period.' };

  const bookings = (db.getBookings ? (db.getBookings() || []) : []).filter(b =>
    belongsToTenant(b, companyId, branchId) &&
    String(b.movieTitle || b.movie || '').toLowerCase() === String(movieTitle || '').toLowerCase()
  );

  let grossSales = 0; let discounts = 0; let refunds = 0; let taxes = 0;
  for (const b of bookings) {
    const dt = String(b.showDate || b.confirmedAt || b.createdAt || '').slice(0, 10);
    if (periodFrom && dt < periodFrom) continue;
    if (periodTo && dt > periodTo) continue;
    const amt = Number(b.totalAmount || b.amount || 0);
    if (String(b.status || '').toUpperCase() === 'CANCELLED') {
      refunds += Number(b.refundAmount || amt);
    } else {
      grossSales += amt;
      discounts += Number(b.discountAmount || 0);
      taxes += Number(b.taxAmount || 0);
    }
  }

  const netCollection = Math.max(0, round2(grossSales - refunds - taxes));
  const deductions = round2((netCollection * Number(agr.payload.deductionsPct || 0)) / 100);
  const settlementBase = Math.max(0, round2(netCollection - deductions));

  let distributorPayable = 0;
  const model = String(agr.payload.model || 'REVENUE_SHARE').toUpperCase();
  if (model === 'FIXED_RENTAL') {
    distributorPayable = round2(agr.payload.fixedRental || 0);
  } else if (model === 'MINIMUM_GUARANTEE') {
    const pctShare = round2((settlementBase * Number(agr.payload.distributorSharePct || 50)) / 100);
    distributorPayable = Math.max(pctShare, round2(agr.payload.minimumGuarantee || 0));
  } else {
    distributorPayable = round2((settlementBase * Number(agr.payload.distributorSharePct || 50)) / 100);
  }

  const record = {
    id: 'stl_' + Date.now().toString(36),
    type: 'distributor_settlements',
    companyId: companyId || null,
    branchId: branchId || null,
    createdBy: actor?.name || 'Manager',
    createdAt: new Date().toISOString(),
    payload: {
      movieTitle,
      distributorId: agr.payload.distributorId,
      distributorName: agr.payload.distributorName,
      agreementRef: agr.payload.reference,
      model,
      periodFrom: periodFrom || 'All',
      periodTo: periodTo || 'All',
      grossSales: round2(grossSales),
      discounts: round2(discounts),
      refunds: round2(refunds),
      taxes: round2(taxes),
      deductions,
      settlementBase,
      distributorPayable,
      amountPaid: 0,
      outstanding: distributorPayable,
      status: 'PENDING_APPROVAL'
    }
  };
  erp.unshift(record);
  await saveErpRecords(erp);
  await db.flushWrites();
  supportRbacService.recordAuditLog({ actorName: actor?.name || 'Manager', action: 'DISTRIBUTOR_SETTLEMENT_GENERATED', targetResource: record.id, details: record.payload });
  return { ok: true, settlement: { id: record.id, ...record.payload } };
}

async function recordSettlementPayment({ companyId, settlementId, amountPaid, paymentRef, paymentMode, actor }) {
  const erp = getErpRecords();
  const idx = erp.findIndex(r => r.id === settlementId && r.type === 'distributor_settlements' && (!companyId || !r.companyId || r.companyId === companyId));
  if (idx === -1) return { ok: false, statusCode: 404, error: 'Settlement not found.' };
  const s = erp[idx].payload;
  const pay = round2(amountPaid || s.outstanding || 0);
  if (pay <= 0 || pay > s.outstanding + 0.01) {
    return { ok: false, statusCode: 400, error: `Invalid payment amount. Outstanding balance: ₹${s.outstanding}` };
  }
  s.amountPaid = round2(Number(s.amountPaid || 0) + pay);
  s.outstanding = Math.max(0, round2(Number(s.distributorPayable || 0) - s.amountPaid));
  s.status = s.outstanding === 0 ? 'PAID' : 'PARTIAL_PAID';
  s.paymentRef = String(paymentRef || ('UTR-' + Date.now().toString().slice(-6))).trim();
  s.paymentMode = String(paymentMode || 'RTGS/NEFT').trim();
  s.paidAt = new Date().toISOString();
  await saveErpRecords(erp);
  await db.flushWrites();
  supportRbacService.recordAuditLog({ actorName: actor?.name || 'Manager', action: 'DISTRIBUTOR_SETTLEMENT_PAID', targetResource: settlementId, details: { pay, paymentRef: s.paymentRef } });
  return { ok: true, settlement: { id: erp[idx].id, ...s } };
}

function getPublicOffers({ companyId, branchId, movieId = '' }) {
  if (!companyId) return [];
  const erp = getErpRecords();
  const todayIst = new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  const movies = erp.filter(r => r.type === 'movies_catalog' && belongsToTenant(r, companyId, null));
  const movieTitleById = new Map(movies.map(m => [m.id, m.payload?.title || '']));
  const plans = erp.filter(r => r.type === 'pricing_plans' && belongsToTenant(r, companyId, null) &&
    (!branchId || !r.branchId || r.branchId === branchId));
  const byId = new Map();
  for (const plan of plans) {
    const offers = Array.isArray(plan.payload?.offers) ? plan.payload.offers : [];
    for (const o of offers) {
      if (!o || o.deleted || o.paused || o.active === false) continue;
      if (String(o.status || '').toLowerCase() === 'paused' || String(o.status || '').toLowerCase() === 'draft') continue;
      if (o.startDate && o.startDate > todayIst) continue;
      if (o.endDate && o.endDate < todayIst) continue;
      if (branchId && Array.isArray(o.branchIds) && o.branchIds.length > 0 && !o.branchIds.includes(branchId)) continue;
      if (movieId && Array.isArray(o.movieIds) && o.movieIds.length > 0 && !o.movieIds.includes(movieId)) continue;
      const movieIds = Array.isArray(o.movieIds) ? o.movieIds : [];
      const movieNames = movieIds.map(id => movieTitleById.get(id)).filter(Boolean);
      const item = {
        ...o,
        posterUrl: normalizeOfferPosterUrl(o.posterUrl || o.image || ''),
        movieNames,
        planId: plan.id,
        branchId: o.branchIds?.length ? o.branchIds[0] : (plan.branchId || branchId || null)
      };
      if (!byId.has(item.id)) byId.set(item.id, item);
    }
  }
  return Array.from(byId.values()).sort((a, b) => String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')));
}

module.exports = {
  isMovieArchived,
  getMoviesBootstrap,
  getPublicMovies,
  getPublicOffers,
  saveMovie,
  archiveMovie,
  saveDistributor,
  archiveDistributor,
  saveAgreement,
  savePricingPlan,
  saveScreenAllocation,
  saveShowSchedule,
  updateShowStatus,
  generateSettlement,
  recordSettlementPayment,
  detectScheduleConflicts
};
