const db = require('../database/db');
const path = require('node:path');
const { getDataDir } = require('../config/paths');
const { summarizeTicketSales } = require('./ticketSalesAnalytics');

const MONTHS_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAYS_FULL = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const CINEMA_WEEK_DAYS = [
  { jsDay: 5, label: 'Fri' },
  { jsDay: 6, label: 'Sat' },
  { jsDay: 0, label: 'Sun' },
  { jsDay: 1, label: 'Mon' },
  { jsDay: 2, label: 'Tue' },
  { jsDay: 3, label: 'Wed' },
  { jsDay: 4, label: 'Thu' }
];

const DEFAULT_SHOW_SLOTS = [
  { key: 'matinee', label: 'Matinee', time: '12:15PM' },
  { key: '1st', label: '1st Show', time: '3:15PM' },
  { key: '2nd', label: '2nd Show', time: '6:15PM' },
  { key: '3rd', label: '3rd Show', time: '9:15PM' }
];

function round2(n) {
  return Number((Number(n) || 0).toFixed(2));
}

function normalizedTime(value) {
  const text = String(value || '').trim().toUpperCase();
  const match = text.match(/^(\d{1,2}):(\d{2})\s*(AM|PM)?$/);
  if (!match) return text;
  let hour = Number(match[1]);
  if (match[3]) hour = hour % 12 + (match[3] === 'PM' ? 12 : 0);
  return String(hour).padStart(2, '0') + ':' + match[2];
}

function formatDcrDate(isoDate) {
  const parts = String(isoDate || '').slice(0, 10).split('-');
  if (parts.length !== 3) return isoDate || '';
  const y = parts[0].slice(-2);
  const mIdx = Math.max(0, Math.min(11, parseInt(parts[1], 10) - 1));
  const d = parts[2].padStart(2, '0');
  return `${d}-${MONTHS_SHORT[mIdx]}-${y}`;
}

function getCinemaWeekBounds(isoDate) {
  const dt = new Date(`${isoDate}T00:00:00Z`);
  const jsDay = dt.getUTCDay();
  const offsetFromFri = (jsDay - 5 + 7) % 7;
  const fri = new Date(dt);
  fri.setUTCDate(dt.getUTCDate() - offsetFromFri);
  const days = [];
  for (let i = 0; i < 7; i++) {
    const d = new Date(fri);
    d.setUTCDate(fri.getUTCDate() + i);
    days.push({
      iso: d.toISOString().slice(0, 10),
      dayNum: String(d.getUTCDate()).padStart(2, '0'),
      label: CINEMA_WEEK_DAYS[i].label,
      weekDayNum: i + 1
    });
  }
  return { days, weekDayNum: offsetFromFri + 1, dayName: DAYS_FULL[jsDay] };
}

function classifyShowSlot(showTimeStr) {
  const s = String(showTimeStr || '').toUpperCase();
  if (s.includes('MATINEE') || s.includes('12:') || s.includes('11:') || s.includes('10:')) return DEFAULT_SHOW_SLOTS[0];
  if (s.includes('1ST') || s.includes('15:') || s.includes('03:') || s.includes('3:') || s.includes('2:')) return DEFAULT_SHOW_SLOTS[1];
  if (s.includes('2ND') || s.includes('18:') || s.includes('06:') || s.includes('6:') || s.includes('5:')) return DEFAULT_SHOW_SLOTS[2];
  if (s.includes('3RD') || s.includes('21:') || s.includes('22:') || s.includes('09:') || s.includes('9:')) return DEFAULT_SHOW_SLOTS[3];
  return DEFAULT_SHOW_SLOTS[3];
}

function computeGstSplit(gross, explicitBase, explicitCgst, explicitSgst, ratePerSeat) {
  if (explicitBase > 0 && (explicitCgst > 0 || explicitSgst > 0)) {
    return { nett: round2(explicitBase), cgst: round2(explicitCgst), sgst: round2(explicitSgst) };
  }
  const gstRate = ratePerSeat > 100 ? 0.18 : 0.12;
  const nett = round2(gross / (1 + gstRate));
  const halfTax = round2((gross - nett) / 2);
  return { nett, cgst: halfTax, sgst: round2(gross - nett - halfTax) };
}

function getScreenHousefullNet(screenObj) {
  if (!screenObj) return 0;
  const seats = screenObj.layout && Array.isArray(screenObj.layout.seats) ? screenObj.layout.seats : [];
  if (seats.length > 0) {
    const grossSum = seats.reduce((s, st) => s + Number(st.price || 0), 0);
    return round2(grossSum / 1.18);
  }
  const cap = Number(screenObj.totalCapacity || screenObj.totalSeats || screenObj.capacity || 0);
  if (cap <= 0) return 0;
  const prices = screenObj.layout && screenObj.layout.categoryPrices ? Object.values(screenObj.layout.categoryPrices).map(Number).filter(n => n > 0) : [];
  const avgPrice = prices.length ? prices.reduce((a, b) => a + b, 0) / prices.length : 0;
  return avgPrice > 0 ? round2((cap * avgPrice) / 1.18) : 0;
}

function getScreenBaseClasses(screenObj) {
  const map = new Map();
  const seats = screenObj && screenObj.layout && Array.isArray(screenObj.layout.seats) ? screenObj.layout.seats : [];
  for (const st of seats) {
    const cls = String(st.category || st.className || '').trim();
    const pr = Number(st.price || 0);
    if (cls && !map.has(cls)) {
      map.set(cls, { className: cls, rate: pr, sold: 0, nett: 0, cgst: 0, sgst: 0, gross: 0, serviceCharge: 0 });
    }
  }
  if (map.size === 0 && screenObj && screenObj.layout && screenObj.layout.categoryPrices) {
    for (const [cls, pr] of Object.entries(screenObj.layout.categoryPrices)) {
      if (Number(pr) > 0) {
        map.set(cls, { className: cls, rate: Number(pr), sold: 0, nett: 0, cgst: 0, sgst: 0, gross: 0, serviceCharge: 0 });
      }
    }
  }
  return map;
}

function buildDistributorCollectionReport(params = {}) {
  const companies = db.getCompanies ? (db.getCompanies() || []) : [];
  const company = (params.companyId && companies.find(c => c.id === params.companyId)) || companies[0] || {};
  const branches = Array.isArray(company.branches) ? company.branches : [];
  const branch = (params.branchId && branches.find(b => b.id === params.branchId)) || branches[0] || {};

  const hasDateFilter = /^\d{4}-\d{2}-\d{2}$/.test(String(params.date || '').trim());
  const targetDate = hasDateFilter
    ? String(params.date).trim()
    : new Date().toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });

  const screenFilter = String(params.screen || 'ALL').trim();
  const showTimeFilter = String(params.showTime || 'ALL').trim();
  const movieFilter = String(params.movie || '').trim();
  const distributorFilter = String(params.distributor || '').trim();
  const weekNum = Math.max(1, parseInt(params.week || '1', 10) || 1);
  const runNum = Math.max(1, parseInt(params.run || '1', 10) || 1);
  const inrTax = round2(params.inrTax || 0);
  const msTax = round2(params.msTax || 0);

  const screens = (db.getCinemaScreens ? (db.getCinemaScreens() || []) : []).filter(s => {
    if (company.id && s.companyId && s.companyId !== company.id) return false;
    if (branch.id && s.branchId && s.branchId !== branch.id) return false;
    return true;
  });

  let schedules = (db.getMovieSchedules ? (db.getMovieSchedules() || []) : []).filter(sc => {
    if (company.id && sc.companyId && sc.companyId !== company.id) return false;
    if (branch.id && sc.branchId && sc.branchId !== branch.id) return false;
    return true;
  });

  let allTenantBookings = (db.getBookings ? (db.getBookings() || []) : []).filter(b => {
    if (!b || String(b.status || '').toUpperCase() === 'RELEASED') return false;
    if (company.id && b.companyId && b.companyId !== company.id) return false;
    if (params.branchId && branch.id && b.branchId && b.branchId !== branch.id) {
      const bKnownBranch = branches.some(br => br.id === b.branchId);
      const bNameMatch = branch.name && b.branchName && String(branch.name).toLowerCase() === String(b.branchName).toLowerCase();
      if (bKnownBranch && !bNameMatch) return false;
    }
    const bScr = String(b.screenName || b.screen || b.screenId || '').trim();
    if (screenFilter !== 'ALL' && bScr && bScr !== screenFilter && b.screenId !== screenFilter) {
      const bNum = (bScr.match(/\d+/) || [])[0];
      const fNum = (screenFilter.match(/\d+/) || [])[0];
      if (!bNum || !fNum || bNum !== fNum) return false;
    }
    return true;
  });

  const records = db.readJson(path.join(getDataDir(), 'erp_records.json')) || [];
  const distributors = new Map(records.filter(r => r.type === 'distributors' && (!r.companyId || r.companyId === company.id))
    .map(r => [r.id, r.payload?.companyName || '']));
  const catalog = records.filter(r => r.type === 'movies_catalog' && (!r.companyId || r.companyId === company.id));
  const movieDistributors = new Map();
  for (const r of catalog) {
    const p = r.payload || {};
    const name = distributors.get(p.distributorId) || p.distributorName || '';
    if (name) movieDistributors.set(String(p.title || '').trim().toLowerCase(), name);
  }
  const distributorOf = item => {
    const title = String(item.movieTitle || item.movie || '').trim().toLowerCase();
    return distributors.get(item.distributorId) || item.distributorName ||
      (typeof item.distributor === 'string' ? item.distributor : item.distributor?.name) ||
      movieDistributors.get(title) || '';
  };
  const availableDistributors = Array.from(new Set([
    ...distributors.values(), ...movieDistributors.values(),
    ...schedules.map(distributorOf), ...allTenantBookings.map(distributorOf)
  ].filter(Boolean))).sort((a, b) => a.localeCompare(b));
  if (distributorFilter) {
    const matches = item => distributorOf(item).toLowerCase() === distributorFilter.toLowerCase();
    schedules = schedules.filter(matches);
    allTenantBookings = allTenantBookings.filter(matches);
  }

  const movieSet = new Set();
  screens.forEach(s => {
    const mv = s.movieName || s.movieTitle || s.currentMovie || s.movie;
    if (mv) movieSet.add(String(mv).trim());
  });
  schedules.forEach(s => { if (s.movieTitle || s.movie) movieSet.add(String(s.movieTitle || s.movie).trim()); });
  allTenantBookings.forEach(b => {
    const mv = b.movieTitle || b.movie;
    if (mv) movieSet.add(String(mv).trim());
  });
  const availableMovies = Array.from(movieSet);

  const selectedMovie = movieFilter
    || (availableMovies.length === 1 ? availableMovies[0] : (availableMovies.length > 1 ? `All Movies (${availableMovies.join(', ')})` : 'All Movies'));
  let filteredBookings = movieFilter
    ? allTenantBookings.filter(b => String(b.movieTitle || b.movie || '').toLowerCase() === movieFilter.toLowerCase())
    : allTenantBookings;

  filteredBookings = filteredBookings.filter(b => !['CANCELLED','REFUNDED'].includes(String(b.status || '').toUpperCase()));
  if (params.category) filteredBookings = filteredBookings.filter(b =>
    (b.pricingSnapshot?.quotes || []).some(q => String(q.categoryId || '').toLowerCase() === String(params.category).toLowerCase()) ||
    String(b.ticketCategory || b.category || '').toLowerCase() === String(params.category).toLowerCase());
  if (params.offer) filteredBookings = filteredBookings.filter(b =>
    (b.pricingSnapshot?.quotes || []).some(q => String(q.offerName || '').toLowerCase() === String(params.offer).toLowerCase()));
  if (params.payment) filteredBookings = filteredBookings.filter(b =>
    String(b.paymentStatus || '').toLowerCase() === String(params.payment).toLowerCase());
  const analytics = params.includeAnalytics === false ? undefined : summarizeTicketSales(allTenantBookings, {
    from: params.dateFrom || targetDate, to: params.dateTo || targetDate,
    movie: movieFilter, distributor: distributorFilter, screen: screenFilter,
    showTime: showTimeFilter, category: params.category || '', offer: params.offer || '', payment: params.payment || ''
  }, distributorOf);

  if (showTimeFilter && showTimeFilter !== 'ALL') {
    const targetSlotKey = classifyShowSlot(showTimeFilter).key;
    filteredBookings = filteredBookings.filter(b => {
      const bTime = String(b.showTime || b.showtime || b.slot || '').trim();
      return bTime.toLowerCase() === showTimeFilter.toLowerCase() || classifyShowSlot(bTime).key === targetSlotKey;
    });
  }

  const matchingSchedule = schedules.find(s => String(s.movieTitle || s.movie || '').toLowerCase() === selectedMovie.toLowerCase()) || schedules[0] || {};
  const distributorName = distributorFilter || movieDistributors.get(selectedMovie.toLowerCase()) || distributorOf(matchingSchedule) || '-';

  // Build real screen list from cinema_screens -> branch.screens -> fallback Screen 1
  const branchScreenNames = Array.isArray(branch.screens) ? branch.screens : [];
  let resolvedScreens = screens.length > 0
    ? screens
    : (branchScreenNames.length > 0
        ? branchScreenNames.map((nm, i) => ({ name: nm, screenNumber: i + 1 }))
        : [{ name: 'Screen 1', screenNumber: 1 }]);
  if (!screens.length && !branchScreenNames.length) {
    const recorded = new Map();
    for (const item of [...schedules, ...allTenantBookings]) {
      const name = String(item.screenName || item.screen || '').trim();
      const id = String(item.screenId || '').trim();
      if (name || id) recorded.set(id || name, { id, name: name || id });
    }
    if (recorded.size) resolvedScreens = [...recorded.values()];
  }

  const activeScreens = screenFilter === 'ALL'
    ? resolvedScreens
    : resolvedScreens.filter(s => (s.name || `Screen ${s.screenNumber || 1}`) === screenFilter);
  const screenEntries = activeScreens.length > 0 ? activeScreens : [{ name: screenFilter === 'ALL' ? 'Screen 1' : screenFilter, screenNumber: 1 }];

  // Use real showtimes from movie schedules if available for this movie/branch
  const scheduleSlots = [];
  const seenSlotTimes = new Set();
  [...schedules, ...filteredBookings]
    .filter(sc => !movieFilter || String(sc.movieTitle || sc.movie || '').toLowerCase() === selectedMovie.toLowerCase())
    .forEach((sc, idx) => {
      const tm = String(sc.showTime || sc.showtime || sc.time || '').trim();
      if (tm && !seenSlotTimes.has(normalizedTime(tm))) {
        seenSlotTimes.add(normalizedTime(tm));
        const cls = classifyShowSlot(tm);
        scheduleSlots.push({ key: `${cls.key}_${idx}`, matchKey: cls.key, label: sc.showLabel || cls.label, time: tm });
      }
    });
  let showSlots = scheduleSlots.length > 0
    ? scheduleSlots
    : DEFAULT_SHOW_SLOTS.map(s => ({ ...s, matchKey: s.key }));
  if (showTimeFilter && showTimeFilter !== 'ALL') {
    const targetSlotKey = classifyShowSlot(showTimeFilter).key;
    const matchedSlots = showSlots.filter(s => s.time.toLowerCase() === showTimeFilter.toLowerCase() || s.matchKey === targetSlotKey);
    if (matchedSlots.length > 0) showSlots = matchedSlots;
  }

  const { days: weekDays, weekDayNum, dayName } = getCinemaWeekBounds(targetDate);
  const weekStartIso = weekDays[0].iso;
  const bookingDateOf = (b) => {
    const rawShow = String(b.showDate || '').trim();
    if (/^\d{4}-\d{2}-\d{2}/.test(rawShow)) return rawShow.slice(0, 10);
    const rawCreated = String(b.date || b.confirmedAt || b.createdAt || '').trim();
    if (!rawCreated) return '';
    try {
      const dt = new Date(rawCreated);
      if (!Number.isNaN(dt.getTime())) {
        return dt.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
      }
    } catch (_) {}
    return rawCreated.slice(0, 10);
  };
  const extractScreenNum = (txt) => {
    const m = String(txt || '').match(/\d+/);
    return m ? m[0] : '';
  };

  const housefullPerShow = screenEntries.reduce((sum, sc) => sum + getScreenHousefullNet(sc), 0);

  let todayAdmits = 0;
  let todayNett = 0;
  let todayCgst = 0;
  let todaySgst = 0;
  let todayGross = 0;
  let todayServiceCharge = 0;

  let prevAdmits = 0;
  let prevNett = 0;
  let prevCgst = 0;
  let prevSgst = 0;
  let prevGross = 0;
  let prevServiceCharge = 0;

  let runningTicketNo = 1001;
  const shows = [];

  for (let scrIdx = 0; scrIdx < screenEntries.length; scrIdx++) {
    const scrObj = screenEntries[scrIdx];
    const scrName = scrObj.name || `Screen ${scrObj.screenNumber || 1}`;
    const scrNum = extractScreenNum(scrName) || String(scrObj.screenNumber || '');
    for (const slot of showSlots) {
      const slotBookings = filteredBookings.filter(b => {
        if (bookingDateOf(b) !== targetDate) return false;
        const bScreen = String(b.screenName || b.screen || b.screenId || 'Screen 1').trim();
        if (scrObj.id && b.screenId) {
          if (String(scrObj.id) !== String(b.screenId)) return false;
        } else if (screenEntries.length > 1) {
          const exactMatch = bScreen.toLowerCase() === scrName.toLowerCase();
          const bNum = extractScreenNum(bScreen);
          const numMatch = Boolean(scrNum && bNum && bNum === scrNum);
          const anyScreenMatches = screenEntries.some(se => {
            const seNm = String(se.name || '').toLowerCase();
            const seNum = extractScreenNum(se.name) || String(se.screenNumber || '');
            return seNm === bScreen.toLowerCase() || (seNum && bNum && seNum === bNum);
          });
          if (!exactMatch && !numMatch && (anyScreenMatches || scrIdx !== 0)) return false;
        }
        const bTime = String(b.showTime || b.showtime || b.slot || '').trim();
        return Boolean(bTime) && normalizedTime(bTime) === normalizedTime(slot.time);
      });

      const classMap = getScreenBaseClasses(scrObj);
      if (classMap.size === 0 && slotBookings.length === 0) {
        classMap.set('Standard', { className: 'Standard', rate: 0, sold: 0, nett: 0, cgst: 0, sgst: 0, gross: 0, serviceCharge: 0 });
      }

      for (const b of slotBookings) {
        const seatsCount = Array.isArray(b.seats) && b.seats.length > 0 ? b.seats.length : 1;
        const gross = round2(Number(b.totalAmount || 0) - Number(b.foodTotal || 0));
        const rate = seatsCount > 0 ? round2(gross / seatsCount) : 0;
        const clsName = String(b.seatClass || b.category || 'Standard').trim() || 'Standard';
        const split = computeGstSplit(gross, Number(b.baseAmount || 0), Number(b.cgst || 0), Number(b.sgst || 0), rate);
        const svc = Number(b.serviceCharge || b.convenienceFee || 0) > 0
          ? round2(b.serviceCharge || b.convenienceFee)
          : round2(gross * 0.12);

        if (!classMap.has(clsName)) {
          classMap.set(clsName, { className: clsName, rate, sold: 0, nett: 0, cgst: 0, sgst: 0, gross: 0, serviceCharge: 0 });
        }
        const entry = classMap.get(clsName);
        if (rate > 0) entry.rate = rate;
        entry.sold += seatsCount;
        entry.nett = round2(entry.nett + split.nett);
        entry.cgst = round2(entry.cgst + split.cgst);
        entry.sgst = round2(entry.sgst + split.sgst);
        entry.gross = round2(entry.gross + gross);
        entry.serviceCharge = round2(entry.serviceCharge + svc);
      }

      const slotMovies = Array.from(new Set(
        slotBookings.map(b => String(b.movieTitle || b.movie || '').trim()).filter(Boolean)
      ));
      if (slotMovies.length === 0) {
        const scrMovie = String(scrObj.movieName || scrObj.movieTitle || scrObj.currentMovie || scrObj.movie || '').trim();
        const schedMatch = schedules.find(sc => {
          const scTime = String(sc.showTime || sc.time || '').trim();
          const scScr = String(sc.screenName || sc.screen || '').trim();
          const timeOk = !scTime || scTime.toLowerCase() === slot.time.toLowerCase() || classifyShowSlot(scTime).key === slot.matchKey;
          const scrOk = !scScr || scScr.toLowerCase() === scrName.toLowerCase() || (scrNum && extractScreenNum(scScr) === scrNum);
          return timeOk && scrOk;
        });
        if (schedMatch && (schedMatch.movieTitle || schedMatch.movie)) {
          slotMovies.push(String(schedMatch.movieTitle || schedMatch.movie).trim());
        } else if (scrMovie) {
          slotMovies.push(scrMovie);
        } else if (movieFilter) {
          slotMovies.push(movieFilter);
        }
      }
      const slotMovieName = slotMovies.length > 0 ? slotMovies.join(', ') : '-';

      const classes = [];
      let showSold = 0;
      let showNett = 0;
      let showCgst = 0;
      let showSgst = 0;
      let showGross = 0;
      let showSvc = 0;

      for (const c of classMap.values()) {
        let openNo = '0000000';
        let clNo = '0000000';
        if (c.sold > 0) {
          openNo = String(runningTicketNo).padStart(6, '0');
          clNo = String(runningTicketNo + c.sold - 1).padStart(6, '0');
          runningTicketNo += c.sold;
        }
        classes.push({
          className: c.className,
          rate: round2(c.rate),
          openNo,
          clNo,
          totalSold: c.sold,
          nett: round2(c.nett),
          cgst: round2(c.cgst),
          sgst: round2(c.sgst),
          grossReceipts: round2(c.gross),
          serviceCharge: round2(c.serviceCharge)
        });
        showSold += c.sold;
        showNett = round2(showNett + c.nett);
        showCgst = round2(showCgst + c.cgst);
        showSgst = round2(showSgst + c.sgst);
        showGross = round2(showGross + c.gross);
        showSvc = round2(showSvc + c.serviceCharge);
      }

      todayAdmits += showSold;
      todayNett = round2(todayNett + showNett);
      todayCgst = round2(todayCgst + showCgst);
      todaySgst = round2(todaySgst + showSgst);
      todayGross = round2(todayGross + showGross);
      todayServiceCharge = round2(todayServiceCharge + showSvc);

      shows.push({
        screenNumber: scrObj.screenNumber || extractScreenNum(scrName) || (scrIdx + 1),
        screenName: scrName,
        showLabel: slot.label,
        showTime: slot.time,
        movieName: slotMovieName,
        classes,
        totals: {
          totalSold: showSold,
          nett: showNett,
          cgst: showCgst,
          sgst: showSgst,
          grossReceipts: showGross,
          serviceCharge: showSvc
        }
      });
    }
  }

  if (hasDateFilter) {
    for (const b of filteredBookings) {
      const bd = bookingDateOf(b);
      if (bd >= weekStartIso && bd < targetDate) {
        const seatsCount = Array.isArray(b.seats) && b.seats.length > 0 ? b.seats.length : 1;
        const gross = round2(Number(b.totalAmount || 0) - Number(b.foodTotal || 0));
        const rate = seatsCount > 0 ? round2(gross / seatsCount) : 0;
        const split = computeGstSplit(gross, Number(b.baseAmount || 0), Number(b.cgst || 0), Number(b.sgst || 0), rate);
        const svc = Number(b.serviceCharge || b.convenienceFee || 0) > 0
          ? round2(b.serviceCharge || b.convenienceFee)
          : round2(gross * 0.12);
        prevAdmits += seatsCount;
        prevNett = round2(prevNett + split.nett);
        prevCgst = round2(prevCgst + split.cgst);
        prevSgst = round2(prevSgst + split.sgst);
        prevGross = round2(prevGross + gross);
        prevServiceCharge = round2(prevServiceCharge + svc);
      }
    }
  }

  const grandTotals = {
    totalSold: todayAdmits + prevAdmits,
    nett: round2(todayNett + prevNett),
    cgst: round2(todayCgst + prevCgst),
    sgst: round2(todaySgst + prevSgst),
    grossReceipts: round2(todayGross + prevGross),
    serviceCharge: round2(todayServiceCharge + prevServiceCharge)
  };

  let weekShowsTotal = 0;
  let weekAdmitsTotal = 0;
  let weekHousefullTotal = 0;
  let weekNetTotal = 0;

  const daysBreakdown = weekDays.map(d => {
    const dayBookings = filteredBookings.filter(b => bookingDateOf(b) === d.iso);
    const activeShowKeys = new Set(dayBookings.map(b => classifyShowSlot(b.showTime || b.showtime || b.slot || '').key));
    const showsCount = activeShowKeys.size;
    let admits = 0;
    let net = 0;
    for (const b of dayBookings) {
      const seatsCount = Array.isArray(b.seats) && b.seats.length > 0 ? b.seats.length : 1;
      const gross = round2(Number(b.totalAmount || 0) - Number(b.foodTotal || 0));
      const rate = seatsCount > 0 ? round2(gross / seatsCount) : 0;
      const split = computeGstSplit(gross, Number(b.baseAmount || 0), Number(b.cgst || 0), Number(b.sgst || 0), rate);
      admits += seatsCount;
      net = round2(net + split.nett);
    }
    const hfNet = (showsCount > 0 && housefullPerShow > 0) ? round2(showsCount * housefullPerShow) : 0;
    const pct = hfNet > 0 ? round2((net / hfNet) * 100) : 0;

    weekShowsTotal += showsCount;
    weekAdmitsTotal += admits;
    weekHousefullTotal = round2(weekHousefullTotal + hfNet);
    weekNetTotal = round2(weekNetTotal + net);

    return {
      dayLabel: `${d.label} : ${d.dayNum}`,
      iso: d.iso,
      shows: showsCount,
      admits,
      housefullNet: hfNet,
      net,
      pct
    };
  });

  const weekOccupancyPct = weekHousefullTotal > 0 ? round2((weekNetTotal / weekHousefullTotal) * 100) : 0;
  const weeksBreakdown = Array.from({ length: 7 }, (_, idx) => {
    const wk = idx + 1;
    if (wk === weekNum) {
      return {
        week: wk,
        shows: weekShowsTotal,
        admits: weekAdmitsTotal,
        housefullNet: weekHousefullTotal,
        net: weekNetTotal,
        pct: weekOccupancyPct
      };
    }
    return { week: wk, shows: 0, admits: 0, housefullNet: 0, net: 0, pct: 0 };
  });

  const totalDeduction = round2(inrTax + msTax);
  const finalTotal = round2(grandTotals.nett - totalDeduction);

  const now = new Date();
  const printedDate = formatDcrDate(now.toISOString().slice(0, 10));
  const printedTime = now.toLocaleTimeString('en-IN', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: true }).toUpperCase();

  return {
    ok: true,
    report: {
      header: {
        companyId: company.id || '',
        companyName: company.name || '',
        branchId: branch.id || '',
        branchName: branch.name || '',
        cinemaName: branch.name || company.name || 'Cinema',
        address: [branch.address || company.address, branch.city || company.city, branch.state || company.state, (branch.pincode || company.pincode) ? `Pincode: ${branch.pincode || company.pincode}` : ''].filter(Boolean).join(', '),
        phone: branch.phone || company.phone || company.mobile || '',
        gstin: branch.gstin || company.gstin || '',
        screenLabel: screenFilter === 'ALL' ? 'All Screen' : screenFilter,
        movieName: selectedMovie,
        distributorName,
        date: targetDate,
        dateLabel: formatDcrDate(targetDate),
        dayName,
        week: weekNum,
        weekDay: weekDayNum,
        run: runNum
      },
      shows,
      analytics,
      todaysTotal: {
        totalSold: todayAdmits,
        nett: todayNett,
        cgst: todayCgst,
        sgst: todaySgst,
        grossReceipts: todayGross,
        serviceCharge: todayServiceCharge
      },
      previousTotal: {
        totalSold: prevAdmits,
        nett: prevNett,
        cgst: prevCgst,
        sgst: prevSgst,
        grossReceipts: prevGross,
        serviceCharge: prevServiceCharge
      },
      grandTotal: grandTotals,
      daysBreakdown,
      daysTotals: {
        shows: weekShowsTotal,
        admits: weekAdmitsTotal,
        housefullNet: weekHousefullTotal,
        net: weekNetTotal,
        pct: weekOccupancyPct
      },
      weeksBreakdown,
      weeksTotals: {
        shows: weekShowsTotal,
        admits: weekAdmitsTotal,
        housefullNet: weekHousefullTotal,
        net: weekNetTotal,
        pct: weekOccupancyPct
      },
      deductions: {
        inrTax,
        msTax,
        totalNett: grandTotals.nett,
        totalDeduction,
        finalTotal
      },
      printedOn: `${printedDate} ${printedTime}`
    },
    availableFilters: {
      branches: branches.map(b => ({ id: b.id, name: b.name })),
      screens: resolvedScreens.map(s => s.name || `Screen ${s.screenNumber || 1}`),
      movies: availableMovies,
      distributors: availableDistributors
    }
  };
}

function buildFoodSalesReport(params = {}) {
  const companies = db.getCompanies ? (db.getCompanies() || []) : [];
  const company = companies.find(c => c && c.id === params.companyId) || companies[0] || { id: 'comp-citylite', name: 'Royal Cinema' };
  const branches = (company && Array.isArray(company.branches) && company.branches.length > 0)
    ? company.branches
    : [{ id: 'br-main', name: company.name || 'Main Branch', address: company.city || '', phone: company.phone || '' }];
  const branch = branches.find(b => b && b.id === params.branchId) || branches[0];

  const sourceFilter = String(params.source || 'ALL').trim().toUpperCase();
  const paymentFilter = String(params.paymentMode || 'ALL').trim().toUpperCase();
  const locationFilter = String(params.location || 'ALL').trim();
  const singleDate = String(params.date || '').trim();
  const fromDate = String(params.fromDate || singleDate || '').trim();
  const toDate = String(params.toDate || singleDate || '').trim();
  const searchQuery = String(params.search || '').trim().toLowerCase();

  const normalizePayMode = (raw) => {
    const m = String(raw || '').toLowerCase();
    if (m.includes('cash')) return 'CASH';
    if (m.includes('card') || m.includes('credit') || m.includes('debit')) return 'CARD';
    if (m.includes('upi') || m.includes('razorpay') || m.includes('online') || m.includes('gpay') || m.includes('phonepe') || m.includes('paytm')) return 'ONLINE';
    return 'OTHER';
  };

  const classifySource = (o) => {
    const src = String(o.source || o.orderType || o.channel || '').toLowerCase();
    if (
      o.qrToken || o.manualVerificationToken || o.seatLabel || o.tableNumber || o.tableName ||
      src.includes('qr') || src.includes('seat') || src.includes('table') || src.includes('menu') || src.includes('app') || src.includes('mobile')
    ) {
      return 'SEAT_QR';
    }
    return 'COUNTER';
  };

  const formatIstTimestamp = (rawTs) => {
    if (!rawTs) return { isoDate: '', isoTime: '00:00:00', displayDate: '-', displayTime: '-', display: '-', timestampMs: 0 };
    try {
      const dt = new Date(rawTs);
      if (Number.isNaN(dt.getTime())) {
        const s = String(rawTs);
        return { isoDate: s.slice(0, 10), isoTime: '00:00:00', displayDate: s.slice(0, 10), displayTime: '-', display: s, timestampMs: 0 };
      }
      const isoDate = dt.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
      const isoTime = dt.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false, timeZone: 'Asia/Kolkata' });
      const displayDate = dt.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
      const displayTime = dt.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' });
      return { isoDate, isoTime, displayDate, displayTime, display: `${displayDate} ${displayTime}`, timestampMs: dt.getTime() };
    } catch (_) {
      const s = String(rawTs);
      return { isoDate: s.slice(0, 10), isoTime: '00:00:00', displayDate: s.slice(0, 10), displayTime: '-', display: s, timestampMs: 0 };
    }
  };

  const recordedOrders = db.getFoodOrders ? (db.getFoodOrders() || []) : [];
  const orderBookingRefs = new Set(recordedOrders.map(o => o.bookingReference || o.bookingRef).filter(Boolean));
  const bundledFood = (db.getBookings ? (db.getBookings() || []) : []).filter(b =>
    b && Number(b.foodTotal) > 0 && Array.isArray(b.foodItems) && b.foodItems.length &&
    !['CANCELLED', 'CANCELED', 'REFUNDED', 'RELEASED', 'FAILED'].includes(String(b.status || '').toUpperCase()) &&
    !orderBookingRefs.has(b.bookingReference)
  ).map(b => ({
    id: b.bookingReference, orderId: b.bookingReference, companyId: b.companyId, branchId: b.branchId,
    customerName: b.customerName, customerPhone: b.customerMobile || b.phone, screenName: b.screenName,
    items: b.foodItems, totalAmount: b.foodTotal, paymentStatus: b.paymentStatus,
    paymentMethod: b.paymentMethod, source: b.bookingChannel || 'TICKET_BUNDLE',
    createdAt: b.confirmedAt || b.createdAt
  }));
  const rawOrders = [...recordedOrders, ...bundledFood].filter(o => {
    if (!o) return false;
    const pStat = String(o.paymentStatus || '').toUpperCase();
    const kStat = String(o.kdsStatus || o.status || '').toUpperCase();
    if (kStat === 'CANCELLED' || pStat === 'FAILED' || pStat === 'REFUNDED') return false;
    const isCollected = pStat === 'PAID' || pStat === 'PAID_AT_SEAT' || (pStat === 'PENDING_COLLECTION' && kStat === 'DELIVERED') || kStat === 'COMPLETED' || kStat === 'PREPARING' || kStat === 'READY';
    if (!isCollected) return false;
    if (company.id && o.companyId && o.companyId !== company.id) return false;
    if (params.branchId && branch.id && o.branchId && o.branchId !== branch.id) return false;
    return true;
  });

  const locationSet = new Set();
  const normalizedRows = rawOrders.map(o => {
    const channel = classifySource(o);
    const payCategory = normalizePayMode(o.paymentMethod || o.paymentMode || o.mode);
    const payLabel = String(o.paymentMethod || o.paymentMode || o.mode || payCategory).trim();
    const locParts = [
      o.screenName || o.screen || '',
      o.tableName || (o.tableNumber ? `Table ${o.tableNumber}` : ''),
      o.seatLabel ? `Seat ${o.seatLabel}` : '',
      o.seatOrLocation || ''
    ].filter(Boolean);
    const location = locParts.length > 0
      ? Array.from(new Set(locParts)).join(' · ')
      : (channel === 'COUNTER' ? 'Counter POS' : 'Seat / Table QR');
    locationSet.add(location);

    const ts = formatIstTimestamp(o.createdAt || o.paidAt || o.date);
    const itemsArr = Array.isArray(o.items) ? o.items : [];
    const itemsSummary = itemsArr.length > 0
      ? itemsArr.map(it => `${Number(it.qty || it.quantity || 1)}x ${it.name || it.title || 'Item'}`).join(', ')
      : String(o.itemsSummary || 'Food Order');

    let grandTotal = round2(o.totalAmount || o.grandTotal || o.total || 0);
    const computedSubFromItems = itemsArr.length > 0
      ? round2(itemsArr.reduce((sum, it) => sum + Number(it.qty || it.quantity || 1) * Number(it.unitPrice || it.price || 0), 0))
      : 0;
    const storedTax = round2(o.taxAmount || o.gstAmount || (Number(o.cgst || 0) + Number(o.sgst || 0)));
    let subtotal = (o.subtotal != null && Number(o.subtotal) > 0)
      ? round2(o.subtotal)
      : (computedSubFromItems > 0 ? computedSubFromItems : round2(grandTotal / 1.05));
    if (grandTotal <= 0 && subtotal > 0) grandTotal = round2(subtotal * 1.05);
    const totalGst = storedTax > 0 ? storedTax : round2(grandTotal - subtotal);
    const cgst = o.cgst != null && Number(o.cgst) > 0 ? round2(o.cgst) : round2(totalGst / 2);
    const sgst = o.sgst != null && Number(o.sgst) > 0 ? round2(o.sgst) : round2(totalGst - cgst);

    const screenPart = String(o.screenName || o.screen || '').trim();
    const seatTablePart = [
      o.tableName || (o.tableNumber ? `Table ${o.tableNumber}` : ''),
      o.seatLabel ? `Seat ${o.seatLabel}` : '',
      o.seatOrLocation || ''
    ].filter(Boolean).join(' · ') || (channel === 'COUNTER' ? 'Counter Pickup' : 'Seat / Table');

    return {
      orderId: o.orderId || o.token || o.id || '-',
      kotId: o.kotId || o.pickupCode || '',
      isoDate: ts.isoDate,
      isoTime: ts.isoTime,
      displayDate: ts.displayDate,
      displayTime: ts.displayTime,
      dateTimeDisplay: ts.display,
      timestampMs: ts.timestampMs,
      branchName: branch.name || 'Main Branch',
      screenName: screenPart || (channel === 'COUNTER' ? 'Concessions Counter' : 'Cinema Screen'),
      seatOrTable: seatTablePart,
      customerName: o.customerName || 'Walk-in Guest',
      customerPhone: o.customerPhone || o.phone || '-',
      channel,
      channelLabel: channel === 'COUNTER' ? 'Counter POS' : 'Seat / Table QR Menu',
      location,
      itemsSummary,
      paymentCategory: payCategory,
      paymentMode: payLabel,
      subtotal,
      cgstRate: '2.5%',
      cgst,
      sgstRate: '2.5%',
      sgst,
      totalGst,
      grandTotal
    };
  });

  const filtered = normalizedRows
    .filter(r => {
      if (fromDate && r.isoDate && r.isoDate < fromDate) return false;
      if (toDate && r.isoDate && r.isoDate > toDate) return false;
      if (sourceFilter !== 'ALL' && r.channel !== sourceFilter) return false;
      if (paymentFilter !== 'ALL' && r.paymentCategory !== paymentFilter) return false;
      if (locationFilter !== 'ALL' && r.location !== locationFilter) return false;
      if (searchQuery) {
        const hay = `${r.orderId} ${r.kotId} ${r.customerName} ${r.customerPhone} ${r.itemsSummary} ${r.location}`.toLowerCase();
        if (!hay.includes(searchQuery)) return false;
      }
      return true;
    })
    .sort((a, b) => (b.timestampMs || 0) - (a.timestampMs || 0));

  const makeBucket = () => ({ count: 0, subtotal: 0, cgst: 0, sgst: 0, totalGst: 0, grandTotal: 0 });
  const addToBucket = (b, r) => {
    b.count += 1;
    b.subtotal = round2(b.subtotal + r.subtotal);
    b.cgst = round2(b.cgst + r.cgst);
    b.sgst = round2(b.sgst + r.sgst);
    b.totalGst = round2(b.totalGst + r.totalGst);
    b.grandTotal = round2(b.grandTotal + r.grandTotal);
  };

  const counterBucket = makeBucket();
  const seatQrBucket = makeBucket();
  const combinedBucket = makeBucket();
  const byPaymentMode = {
    CASH: { label: 'Cash', count: 0, subtotal: 0, totalGst: 0, total: 0 },
    ONLINE: { label: 'Online / UPI', count: 0, subtotal: 0, totalGst: 0, total: 0 },
    CARD: { label: 'Card / Credit', count: 0, subtotal: 0, totalGst: 0, total: 0 },
    OTHER: { label: 'Other', count: 0, subtotal: 0, totalGst: 0, total: 0 }
  };
  const dailyMap = new Map();

  filtered.forEach(r => {
    addToBucket(combinedBucket, r);
    if (r.channel === 'COUNTER') addToBucket(counterBucket, r);
    else addToBucket(seatQrBucket, r);
    const pm = byPaymentMode[r.paymentCategory] || byPaymentMode.OTHER;
    pm.count += 1;
    pm.subtotal = round2(pm.subtotal + r.subtotal);
    pm.totalGst = round2(pm.totalGst + r.totalGst);
    pm.total = round2(pm.total + r.grandTotal);

    const dKey = r.isoDate || 'Unknown';
    if (!dailyMap.has(dKey)) {
      dailyMap.set(dKey, {
        isoDate: dKey,
        displayDate: r.displayDate || dKey,
        orders: 0,
        taxableAmount: 0,
        cgst: 0,
        sgst: 0,
        totalGst: 0,
        cash: 0,
        online: 0,
        card: 0,
        totalRevenue: 0
      });
    }
    const dayRow = dailyMap.get(dKey);
    dayRow.orders += 1;
    dayRow.taxableAmount = round2(dayRow.taxableAmount + r.subtotal);
    dayRow.cgst = round2(dayRow.cgst + r.cgst);
    dayRow.sgst = round2(dayRow.sgst + r.sgst);
    dayRow.totalGst = round2(dayRow.totalGst + r.totalGst);
    if (r.paymentCategory === 'CASH') dayRow.cash = round2(dayRow.cash + r.grandTotal);
    else if (r.paymentCategory === 'CARD') dayRow.card = round2(dayRow.card + r.grandTotal);
    else dayRow.online = round2(dayRow.online + r.grandTotal);
    dayRow.totalRevenue = round2(dayRow.totalRevenue + r.grandTotal);
  });

  const dailyBreakdown = Array.from(dailyMap.values()).sort((a, b) => String(b.isoDate).localeCompare(String(a.isoDate)));
  const dailyGrandTotal = {
    orders: combinedBucket.count,
    taxableAmount: combinedBucket.subtotal,
    cgst: combinedBucket.cgst,
    sgst: combinedBucket.sgst,
    totalGst: combinedBucket.totalGst,
    cash: byPaymentMode.CASH.total,
    online: round2(byPaymentMode.ONLINE.total + byPaymentMode.OTHER.total),
    card: byPaymentMode.CARD.total,
    totalRevenue: combinedBucket.grandTotal
  };

  const now = new Date();
  const printedDate = now.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' });
  const printedTime = now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' });
  const formatFoodDisplayDate = (iso) => {
    if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso || '-';
    try {
      const [y, m, d] = iso.split('-').map(Number);
      const dt = new Date(Date.UTC(y, m - 1, d));
      return dt.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });
    } catch (_) {
      return iso;
    }
  };
  const dateRangeLabel = (fromDate && toDate)
    ? (fromDate === toDate ? formatFoodDisplayDate(fromDate) : `${formatFoodDisplayDate(fromDate)} – ${formatFoodDisplayDate(toDate)}`)
    : (fromDate ? `From ${formatFoodDisplayDate(fromDate)}` : (toDate ? `Up to ${formatFoodDisplayDate(toDate)}` : 'All Dates'));

  return {
    ok: true,
    header: {
      companyName: company.name || 'Royal Cinema Complex',
      branchName: branch.name || 'Main',
      cinemaName: `${company.name || 'Royal Cinema'} — ${branch.name || 'Main'}`,
      address: branch.address || company.city || '',
      phone: branch.phone || company.phone || '-',
      gstin: company.gstin || '-',
      fromDate: fromDate || '',
      toDate: toDate || '',
      dateLabel: dateRangeLabel,
      sourceLabel: sourceFilter === 'COUNTER' ? 'Counter POS Only' : (sourceFilter === 'SEAT_QR' ? 'Seat / Table QR Menu Only' : 'Combined (Counter + Seat/Table QR)'),
      paymentLabel: paymentFilter === 'ALL' ? 'All' : paymentFilter,
      locationLabel: locationFilter === 'ALL' ? 'All Screens / Tables / Counter' : locationFilter,
      printedOn: `${printedDate} ${printedTime}`
    },
    summary: {
      counter: counterBucket,
      seatQr: seatQrBucket,
      combined: combinedBucket,
      byPaymentMode
    },
    dailyBreakdown,
    dailyGrandTotal,
    orders: filtered,
    availableFilters: {
      branches: branches.map(b => ({ id: b.id, name: b.name })),
      locations: Array.from(locationSet)
    }
  };
}

function formatShortDateDisplay(iso) {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso || '-';
  try {
    const [y, m, d] = iso.split('-').map(Number);
    const dt = new Date(Date.UTC(y, m - 1, d));
    return dt.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'UTC' });
  } catch (_) {
    return iso;
  }
}

function toIstIsoDate(value) {
  if (!value) return '';
  if (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value.trim())) return value.trim();
  const dt = new Date(value);
  if (Number.isNaN(dt.getTime())) return String(value).slice(0, 10);
  try {
    return dt.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
  } catch (_) {
    return dt.toISOString().slice(0, 10);
  }
}

function buildTaxSummaryReport(params = {}) {
  const companies = db.getCompanies ? (db.getCompanies() || []) : [];
  const company = companies.find(c => c && c.id === params.companyId) || companies[0] || { id: 'comp-citylite', name: 'Royal Cinema' };
  const branches = (company && Array.isArray(company.branches) && company.branches.length > 0)
    ? company.branches
    : [{ id: 'br-main', name: company.name || 'Main Branch', address: company.city || '', phone: company.phone || '' }];
  const branch = branches.find(b => b && b.id === params.branchId) || branches[0];

  const fromDate = String(params.fromDate || '').trim();
  const toDate = String(params.toDate || '').trim();
  const screenFilter = String(params.screen || 'ALL').trim();
  const includeFood = params.includeFood !== 'false';

  const allScreens = db.getCinemaScreens ? (db.getCinemaScreens() || []) : [];
  const branchScreens = allScreens.filter(s => s && s.companyId === company.id && (!branch || !s.branchId || s.branchId === branch.id));

  const allBookings = db.getBookings ? (db.getBookings() || []) : [];
  const activeBookings = allBookings.filter(b => {
    if (!b || b.companyId !== company.id) return false;
    if (params.branchId && b.branchId && b.branchId !== params.branchId) return false;
    const st = String(b.status || b.paymentStatus || '').toUpperCase();
    if (st === 'CANCELLED' || st === 'REFUNDED' || st === 'FAILED') return false;
    const iso = toIstIsoDate(b.showDate || b.date || b.createdAt);
    if (fromDate && iso < fromDate) return false;
    if (toDate && iso > toDate) return false;
    const scr = String(b.screenName || b.screen || 'Screen 1').trim();
    if (screenFilter !== 'ALL' && scr !== screenFilter) return false;
    return true;
  });

  const groupMap = new Map();
  const addEntry = ({ item, percentage, screen, isoDate, admit, netAmount, cgstAmount, sgstAmount, grossSale, threeDNet = 0, threeDTax = 0, threeDGross = 0 }) => {
    const key = `${item}||${screen}||${isoDate}`;
    if (!groupMap.has(key)) {
      groupMap.set(key, {
        item,
        percentage,
        screen,
        isoDate,
        date: formatShortDateDisplay(isoDate),
        admit: 0,
        netAmount: 0,
        cgstAmount: 0,
        sgstAmount: 0,
        grossSale: 0,
        threeDNet: 0,
        threeDTax: 0,
        threeDGross: 0,
        finalNet: 0,
        finalTax: 0,
        finalGross: 0
      });
    }
    const row = groupMap.get(key);
    row.admit += Number(admit || 0);
    row.netAmount = round2(row.netAmount + netAmount);
    row.cgstAmount = round2(row.cgstAmount + cgstAmount);
    row.sgstAmount = round2(row.sgstAmount + sgstAmount);
    row.grossSale = round2(row.grossSale + grossSale);
    row.threeDNet = round2(row.threeDNet + threeDNet);
    row.threeDTax = round2(row.threeDTax + threeDTax);
    row.threeDGross = round2(row.threeDGross + threeDGross);
    row.finalNet = round2(row.netAmount + row.threeDNet);
    row.finalTax = round2(row.cgstAmount + row.sgstAmount + row.threeDTax);
    row.finalGross = round2(row.grossSale + row.threeDGross);
  };

  activeBookings.forEach(b => {
    const admit = Array.isArray(b.seats) && b.seats.length > 0 ? b.seats.length : Math.max(1, Number(b.seatCount || b.seatsCount || 1));
    const gross = round2(b.ticketRevenue || b.ticketTotal || b.baseTicketTotal || b.totalAmount || 0);
    const ratePerSeat = admit > 0 ? gross / admit : gross;
    const gstRate = ratePerSeat > 100 ? 0.18 : 0.12;
    const split = computeGstSplit(gross, Number(b.baseAmount || 0), Number(b.cgst || 0), Number(b.sgst || 0), ratePerSeat);
    const is3D = String(b.format || b.movieFormat || '').toUpperCase().includes('3D') || Number(b.glassCharge3D || 0) > 0;
    const g3d = round2(b.glassCharge3D || 0);
    const n3d = g3d > 0 ? round2(g3d / 1.18) : 0;
    const t3d = g3d > 0 ? round2(g3d - n3d) : 0;

    addEntry({
      item: gstRate === 0.18 ? 'Sale @ 18%' : 'Sale @ 12%',
      percentage: gstRate === 0.18 ? '9%' : '6%',
      screen: String(b.screenName || b.screen || 'Screen 1').trim(),
      isoDate: toIstIsoDate(b.showDate || b.date || b.createdAt),
      admit,
      netAmount: split.nett,
      cgstAmount: split.cgst,
      sgstAmount: split.sgst,
      grossSale: gross,
      threeDNet: is3D ? n3d : 0,
      threeDTax: is3D ? t3d : 0,
      threeDGross: is3D ? g3d : 0
    });
  });

  if (includeFood) {
    const allFoodOrders = db.getFoodOrders ? (db.getFoodOrders() || []) : [];
    allFoodOrders.forEach(o => {
      if (!o || o.companyId !== company.id) return;
      if (params.branchId && o.branchId && o.branchId !== params.branchId) return;
      const st = String(o.status || '').toUpperCase();
      if (st === 'CANCELLED' || st === 'REFUNDED' || st === 'FAILED') return;
      const iso = toIstIsoDate(o.createdAt || o.paidAt || o.date);
      if (fromDate && iso < fromDate) return;
      if (toDate && iso > toDate) return;
      const scr = String(o.screenName || o.screen || 'Concessions F&B').trim();
      if (screenFilter !== 'ALL' && scr !== screenFilter) return;

      const gross = round2(o.totalAmount || o.grandTotal || o.total || 0);
      const nett = (o.subtotal != null && Number(o.subtotal) > 0) ? round2(o.subtotal) : round2(gross / 1.05);
      const taxTotal = round2(gross - nett);
      const cgst = o.cgst != null && Number(o.cgst) > 0 ? round2(o.cgst) : round2(taxTotal / 2);
      const sgst = o.sgst != null && Number(o.sgst) > 0 ? round2(o.sgst) : round2(taxTotal - cgst);
      const qty = Array.isArray(o.items) ? o.items.reduce((s, it) => s + Number(it.qty || it.quantity || 1), 0) : 1;

      addEntry({
        item: 'Sale @ 5% (F&B)',
        percentage: '2.5%',
        screen: scr,
        isoDate: iso,
        admit: qty,
        netAmount: nett,
        cgstAmount: cgst,
        sgstAmount: sgst,
        grossSale: gross
      });
    });
  }

  const rows = Array.from(groupMap.values()).sort((a, b) => {
    if (b.isoDate !== a.isoDate) return b.isoDate.localeCompare(a.isoDate);
    if (a.screen !== b.screen) return a.screen.localeCompare(b.screen);
    return b.item.localeCompare(a.item);
  });

  const sumRows = (list) => list.reduce((acc, r) => ({
    admit: acc.admit + r.admit,
    netAmount: round2(acc.netAmount + r.netAmount),
    cgstAmount: round2(acc.cgstAmount + r.cgstAmount),
    sgstAmount: round2(acc.sgstAmount + r.sgstAmount),
    grossSale: round2(acc.grossSale + r.grossSale),
    threeDNet: round2(acc.threeDNet + r.threeDNet),
    threeDTax: round2(acc.threeDTax + r.threeDTax),
    threeDGross: round2(acc.threeDGross + r.threeDGross),
    finalNet: round2(acc.finalNet + r.finalNet),
    finalTax: round2(acc.finalTax + r.finalTax),
    finalGross: round2(acc.finalGross + r.finalGross)
  }), { admit: 0, netAmount: 0, cgstAmount: 0, sgstAmount: 0, grossSale: 0, threeDNet: 0, threeDTax: 0, threeDGross: 0, finalNet: 0, finalTax: 0, finalGross: 0 });

  const totals = sumRows(rows);

  const screenMap = new Map();
  const slabMap = new Map();
  rows.forEach(r => {
    const sKey = `${r.screen}||${r.percentage}`;
    if (!screenMap.has(sKey)) {
      screenMap.set(sKey, { screen: r.screen, percentage: r.percentage, admit: 0, netAmount: 0, cgstAmount: 0, sgstAmount: 0, grossSale: 0, threeDNet: 0, threeDTax: 0, threeDGross: 0, finalNet: 0, finalTax: 0, finalGross: 0 });
    }
    const sr = screenMap.get(sKey);
    sr.admit += r.admit;
    sr.netAmount = round2(sr.netAmount + r.netAmount);
    sr.cgstAmount = round2(sr.cgstAmount + r.cgstAmount);
    sr.sgstAmount = round2(sr.sgstAmount + r.sgstAmount);
    sr.grossSale = round2(sr.grossSale + r.grossSale);
    sr.threeDNet = round2(sr.threeDNet + r.threeDNet);
    sr.threeDTax = round2(sr.threeDTax + r.threeDTax);
    sr.threeDGross = round2(sr.threeDGross + r.threeDGross);
    sr.finalNet = round2(sr.finalNet + r.finalNet);
    sr.finalTax = round2(sr.finalTax + r.finalTax);
    sr.finalGross = round2(sr.finalGross + r.finalGross);

    const iKey = `${r.item}||${r.percentage}`;
    if (!slabMap.has(iKey)) {
      slabMap.set(iKey, { item: r.item, percentage: r.percentage, admit: 0, netAmount: 0, cgstAmount: 0, sgstAmount: 0, grossSale: 0, threeDNet: 0, threeDTax: 0, threeDGross: 0, finalNet: 0, finalTax: 0, finalGross: 0 });
    }
    const ir = slabMap.get(iKey);
    ir.admit += r.admit;
    ir.netAmount = round2(ir.netAmount + r.netAmount);
    ir.cgstAmount = round2(ir.cgstAmount + r.cgstAmount);
    ir.sgstAmount = round2(ir.sgstAmount + r.sgstAmount);
    ir.grossSale = round2(ir.grossSale + r.grossSale);
    ir.threeDNet = round2(ir.threeDNet + r.threeDNet);
    ir.threeDTax = round2(ir.threeDTax + r.threeDTax);
    ir.threeDGross = round2(ir.threeDGross + r.threeDGross);
    ir.finalNet = round2(ir.finalNet + r.finalNet);
    ir.finalTax = round2(ir.finalTax + r.finalTax);
    ir.finalGross = round2(ir.finalGross + r.finalGross);
  });

  const screenSummary = Array.from(screenMap.values()).sort((a, b) => a.screen.localeCompare(b.screen) || b.percentage.localeCompare(a.percentage));
  const slabSummary = Array.from(slabMap.values()).sort((a, b) => b.item.localeCompare(a.item));

  const now = new Date();
  const printedOn = `${now.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })} ${now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' })}`;
  const dateLabel = (fromDate && toDate)
    ? (fromDate === toDate ? formatShortDateDisplay(fromDate) : `${formatShortDateDisplay(fromDate)} – ${formatShortDateDisplay(toDate)}`)
    : (fromDate ? `From ${formatShortDateDisplay(fromDate)}` : (toDate ? `Up to ${formatShortDateDisplay(toDate)}` : 'All Dates'));

  return {
    ok: true,
    header: {
      companyName: company.name || 'Royal Cinema',
      branchName: branch.name || 'Main',
      cinemaName: `${company.name || 'Royal Cinema'} — ${branch.name || 'Main'}`,
      address: branch.address || company.city || '',
      phone: branch.phone || company.phone || '-',
      gstin: company.gstin || '-',
      fromDate,
      toDate,
      dateLabel,
      screenFilter,
      includeFood,
      printedOn
    },
    rows,
    totals,
    screenSummary,
    slabSummary,
    availableFilters: {
      branches: branches.map(b => ({ id: b.id, name: b.name })),
      screens: Array.from(new Set([
        ...branchScreens.map(s => s.name || `Screen ${s.screenNumber || 1}`),
        ...rows.map(r => r.screen)
      ])).filter(Boolean)
    }
  };
}

function buildPerformanceMisReport(params = {}) {
  const companies = db.getCompanies ? (db.getCompanies() || []) : [];
  const company = companies.find(c => c && c.id === params.companyId) || companies[0] || { id: 'comp-citylite', name: 'Royal Cinema' };
  const branches = (company && Array.isArray(company.branches) && company.branches.length > 0)
    ? company.branches
    : [{ id: 'br-main', name: company.name || 'Main Branch', address: company.city || '', phone: company.phone || '' }];
  const branch = branches.find(b => b && b.id === params.branchId) || branches[0];

  const fromDate = String(params.fromDate || '').trim();
  const toDate = String(params.toDate || '').trim();

  const allScreens = db.getCinemaScreens ? (db.getCinemaScreens() || []) : [];
  const branchScreens = allScreens.filter(s => s && s.companyId === company.id && (!branch || !s.branchId || s.branchId === branch.id));
  const seatsInCinema = branchScreens.reduce((s, scr) => s + Number(scr.totalSeats || scr.capacity || 100), 0) || 120;

  const allBookings = db.getBookings ? (db.getBookings() || []) : [];
  const activeBookings = allBookings.filter(b => {
    if (!b || b.companyId !== company.id) return false;
    if (params.branchId && b.branchId && b.branchId !== params.branchId) return false;
    const st = String(b.status || b.paymentStatus || '').toUpperCase();
    if (st === 'CANCELLED' || st === 'REFUNDED' || st === 'FAILED') return false;
    const iso = toIstIsoDate(b.showDate || b.date || b.createdAt);
    if (fromDate && iso < fromDate) return false;
    if (toDate && iso > toDate) return false;
    return true;
  });

  const allFoodOrders = db.getFoodOrders ? (db.getFoodOrders() || []) : [];
  const activeFoodOrders = allFoodOrders.filter(o => {
    if (!o || o.companyId !== company.id) return false;
    if (params.branchId && o.branchId && o.branchId !== params.branchId) return false;
    const st = String(o.status || '').toUpperCase();
    if (st === 'CANCELLED' || st === 'REFUNDED' || st === 'FAILED') return false;
    const iso = toIstIsoDate(o.createdAt || o.paidAt || o.date);
    if (fromDate && iso < fromDate) return false;
    if (toDate && iso > toDate) return false;
    return true;
  });

  const foodProducts = db.getFoodProducts ? (db.getFoodProducts() || []) : [];
  const productCostMap = new Map();
  foodProducts.forEach(p => {
    if (!p) return;
    const key = String(p.id || p.name || '').toLowerCase();
    const cost = Number(p.costPrice || p.stdCost || (Number(p.price || 0) * 0.22));
    productCostMap.set(key, { cost, category: p.category || 'CONCESSIONS' });
    if (p.name) productCostMap.set(String(p.name).toLowerCase(), { cost, category: p.category || 'CONCESSIONS' });
  });

  let boxAdmits = 0;
  let comps = 0;
  let boxNet = 0;
  let boxCgst = 0;
  let boxSgst = 0;
  let boxGross = 0;
  let threeDNet = 0;
  let threeDCgst = 0;
  let threeDSgst = 0;
  let threeDGross = 0;
  let svcNet = 0;
  let svcCgst = 0;
  let svcSgst = 0;
  let svcGross = 0;

  const movieMap = new Map();
  const sourceMap = new Map();
  const sessionKeys = new Set();

  const addSource = (src, txns, units, net, gross) => {
    if (!sourceMap.has(src)) sourceMap.set(src, { source: src, transactions: 0, units: 0, net: 0, gross: 0 });
    const s = sourceMap.get(src);
    s.transactions += txns;
    s.units += units;
    s.net = round2(s.net + net);
    s.gross = round2(s.gross + gross);
  };

  activeBookings.forEach(b => {
    const seats = Array.isArray(b.seats) && b.seats.length > 0 ? b.seats.length : Math.max(1, Number(b.seatCount || b.seatsCount || 1));
    const isComp = Boolean(b.isComplimentary || String(b.paymentMethod || '').toUpperCase() === 'COMP');
    if (isComp) comps += seats;
    boxAdmits += seats;

    const gross = round2(b.ticketRevenue || b.ticketTotal || b.baseTicketTotal || b.totalAmount || 0);
    const ratePerSeat = seats > 0 ? gross / seats : gross;
    const split = computeGstSplit(gross, Number(b.baseAmount || 0), Number(b.cgst || 0), Number(b.sgst || 0), ratePerSeat);

    boxNet = round2(boxNet + split.nett);
    boxCgst = round2(boxCgst + split.cgst);
    boxSgst = round2(boxSgst + split.sgst);
    boxGross = round2(boxGross + gross);

    const svcRaw = round2(b.serviceCharge || b.convenienceFee || 0);
    if (svcRaw > 0) {
      const sNet = round2(svcRaw / 1.18);
      const sTax = round2(svcRaw - sNet);
      svcNet = round2(svcNet + sNet);
      svcCgst = round2(svcCgst + round2(sTax / 2));
      svcSgst = round2(svcSgst + round2(sTax - round2(sTax / 2)));
      svcGross = round2(svcGross + svcRaw);
    }

    const g3d = round2(b.glassCharge3D || 0);
    if (g3d > 0) {
      const n3 = round2(g3d / 1.18);
      const t3 = round2(g3d - n3);
      threeDNet = round2(threeDNet + n3);
      threeDCgst = round2(threeDCgst + round2(t3 / 2));
      threeDSgst = round2(threeDSgst + round2(t3 - round2(t3 / 2)));
      threeDGross = round2(threeDGross + g3d);
    }

    const mName = String(b.movieTitle || b.movie || 'Feature Film').trim();
    const sDate = toIstIsoDate(b.showDate || b.date || b.createdAt);
    const sTime = String(b.showtime || b.showTime || 'Show').trim();
    const sScr = String(b.screenName || b.screen || 'Screen 1').trim();
    const sessKey = `${mName}||${sScr}||${sDate}||${sTime}`;
    sessionKeys.add(sessKey);

    if (!movieMap.has(mName)) {
      movieMap.set(mName, { movieName: mName, sessionsSet: new Set(), admits: 0, comps: 0, net: 0, gross: 0 });
    }
    const mv = movieMap.get(mName);
    mv.sessionsSet.add(sessKey);
    mv.admits += seats;
    if (isComp) mv.comps += seats;
    mv.net = round2(mv.net + split.nett);
    mv.gross = round2(mv.gross + gross);

    const ch = String(b.bookingChannel || b.source || 'COUNTER').toUpperCase();
    const srcLabel = ch.includes('ONLINE') || ch.includes('WEB') || ch.includes('KIOSK') ? 'Online / Customer Kiosk' : 'Box Office Counter POS';
    addSource(srcLabel, 1, seats, split.nett, gross);
  });

  let concQty = 0;
  let concStdCost = 0;
  let concNet = 0;
  let concCgst = 0;
  let concSgst = 0;
  let concGross = 0;
  const concCatMap = new Map();

  activeFoodOrders.forEach(o => {
    const gross = round2(o.totalAmount || o.grandTotal || o.total || 0);
    const nett = (o.subtotal != null && Number(o.subtotal) > 0) ? round2(o.subtotal) : round2(gross / 1.05);
    const taxTotal = round2(gross - nett);
    const cgst = o.cgst != null && Number(o.cgst) > 0 ? round2(o.cgst) : round2(taxTotal / 2);
    const sgst = o.sgst != null && Number(o.sgst) > 0 ? round2(o.sgst) : round2(taxTotal - cgst);

    concNet = round2(concNet + nett);
    concCgst = round2(concCgst + cgst);
    concSgst = round2(concSgst + sgst);
    concGross = round2(concGross + gross);

    const itemsArr = Array.isArray(o.items) ? o.items : [];
    let orderQty = 0;
    if (itemsArr.length > 0) {
      itemsArr.forEach(it => {
        const qty = Number(it.qty || it.quantity || 1);
        const unitPrice = Number(it.unitPrice || it.price || 0);
        const itemGross = round2(qty * unitPrice);
        const itemNet = round2(itemGross / 1.05);
        const itemTax = round2(itemGross - itemNet);
        const prodInfo = productCostMap.get(String(it.productId || it.name || '').toLowerCase());
        const itemCost = round2(qty * (prodInfo ? prodInfo.cost : unitPrice * 0.22));
        const cat = String(it.category || (prodInfo && prodInfo.category) || 'CONCESSIONS').toUpperCase();

        orderQty += qty;
        concStdCost = round2(concStdCost + itemCost);

        if (!concCatMap.has(cat)) concCatMap.set(cat, { category: cat, qtySold: 0, net: 0, tax: 0, gross: 0, stdCost: 0 });
        const cRow = concCatMap.get(cat);
        cRow.qtySold += qty;
        cRow.net = round2(cRow.net + itemNet);
        cRow.tax = round2(cRow.tax + itemTax);
        cRow.gross = round2(cRow.gross + itemGross);
        cRow.stdCost = round2(cRow.stdCost + itemCost);
      });
    } else {
      orderQty = 1;
      const fallbackCost = round2(nett * 0.22);
      concStdCost = round2(concStdCost + fallbackCost);
      if (!concCatMap.has('CONCESSIONS')) concCatMap.set('CONCESSIONS', { category: 'CONCESSIONS', qtySold: 0, net: 0, tax: 0, gross: 0, stdCost: 0 });
      const cRow = concCatMap.get('CONCESSIONS');
      cRow.qtySold += 1;
      cRow.net = round2(cRow.net + nett);
      cRow.tax = round2(cRow.tax + taxTotal);
      cRow.gross = round2(cRow.gross + gross);
      cRow.stdCost = round2(cRow.stdCost + fallbackCost);
    }
    concQty += orderQty;

    const src = String(o.source || o.channel || '').toUpperCase();
    const srcLabel = (src.includes('QR') || src.includes('SEAT') || src.includes('TABLE') || o.seatLabel || o.tableNumber)
      ? 'Seat / Table QR Menu'
      : 'F&B Counter POS';
    addSource(srcLabel, 1, orderQty, nett, gross);
  });

  const totalBoxNet = round2(boxNet + threeDNet + svcNet);
  const totalBoxCgst = round2(boxCgst + threeDCgst + svcCgst);
  const totalBoxSgst = round2(boxSgst + threeDSgst + svcSgst);
  const totalBoxGross = round2(boxGross + threeDGross + svcGross);

  const grandNet = round2(totalBoxNet + concNet);
  const grandCgst = round2(totalBoxCgst + concCgst);
  const grandSgst = round2(totalBoxSgst + concSgst);
  const grandGross = round2(totalBoxGross + concGross);

  const ticketTxns = activeBookings.length;
  const concTxns = activeFoodOrders.length;
  const paidAdmits = Math.max(0, boxAdmits - comps);
  const totalSessions = Math.max(sessionKeys.size, 1);
  const occupancyRatePct = seatsInCinema > 0 ? round2((boxAdmits / (totalSessions * seatsInCinema)) * 100) : 0;

  const profitAtStdCost = round2(concNet - concStdCost);
  const averageProfitPct = concNet > 0 ? round2((profitAtStdCost / concNet) * 100) : 0;
  const averageProfitPerItem = concQty > 0 ? round2(profitAtStdCost / concQty) : 0;
  const profitPerHead = boxAdmits > 0 ? round2(profitAtStdCost / boxAdmits) : 0;

  const moviesBreakdown = Array.from(movieMap.values()).map(mv => {
    const sessions = mv.sessionsSet.size || 1;
    const cap = sessions * seatsInCinema;
    return {
      movieName: mv.movieName,
      sessions,
      admits: mv.admits,
      comps: mv.comps,
      net: mv.net,
      gross: mv.gross,
      occupPct: cap > 0 ? round2((mv.admits / cap) * 100) : 0,
      atp: mv.admits > 0 ? round2(mv.gross / mv.admits) : 0
    };
  }).sort((a, b) => b.gross - a.gross);

  const concessionsBreakdown = Array.from(concCatMap.values()).map(c => {
    const profit = round2(c.net - c.stdCost);
    return {
      ...c,
      profit,
      profitPct: c.net > 0 ? round2((profit / c.net) * 100) : 0
    };
  }).sort((a, b) => b.gross - a.gross);

  const now = new Date();
  const printedOn = `${now.toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: 'numeric', timeZone: 'Asia/Kolkata' })} ${now.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: true, timeZone: 'Asia/Kolkata' })}`;
  const dateLabel = (fromDate && toDate)
    ? (fromDate === toDate ? formatShortDateDisplay(fromDate) : `${formatShortDateDisplay(fromDate)} – ${formatShortDateDisplay(toDate)}`)
    : (fromDate ? `From ${formatShortDateDisplay(fromDate)}` : (toDate ? `Up to ${formatShortDateDisplay(toDate)}` : 'All Dates'));

  return {
    ok: true,
    header: {
      companyName: company.name || 'Royal Cinema',
      branchName: branch.name || 'Main',
      cinemaName: `${company.name || 'Royal Cinema'} — ${branch.name || 'Main'}`,
      address: branch.address || company.city || '',
      phone: branch.phone || company.phone || '-',
      gstin: company.gstin || '-',
      fromDate,
      toDate,
      dateLabel,
      printedOn
    },
    baseInfo: {
      boxOfficeAdmitsInclComps: boxAdmits,
      comps,
      transactionsWithTickets: ticketTxns,
      transactionsWithConcessions: concTxns,
      seatsInCinema,
      quantityOfItemsSold: concQty,
      concessionsStdCost: concStdCost,
      rows: [
        { label: 'Box Office Sales', net: boxNet, cgst: boxCgst, sgst: boxSgst, gross: boxGross },
        { label: '3D Amount', net: threeDNet, cgst: threeDCgst, sgst: threeDSgst, gross: threeDGross },
        { label: 'Service Charge', net: svcNet, cgst: svcCgst, sgst: svcSgst, gross: svcGross },
        { label: 'Voucher Sales', net: 0, cgst: 0, sgst: 0, gross: 0 },
        { label: 'Box Office Sundries', net: 0, cgst: 0, sgst: 0, gross: 0 }
      ],
      totalBoxOfficeSales: { net: totalBoxNet, cgst: totalBoxCgst, sgst: totalBoxSgst, gross: totalBoxGross },
      concessionsSales: { net: concNet, cgst: concCgst, sgst: concSgst, gross: concGross },
      grandTotal: { net: grandNet, cgst: grandCgst, sgst: grandSgst, gross: grandGross }
    },
    indicators: {
      itemsPerHead: boxAdmits > 0 ? round2(concQty / boxAdmits) : 0,
      itemsPerTransaction: concTxns > 0 ? round2(concQty / concTxns) : 0,
      occupancyRatePct,
      admissionsStrikeRatePct: boxAdmits > 0 ? round2((concTxns / boxAdmits) * 100) : 0,
      transactionStrikeRatePct: ticketTxns > 0 ? round2((concTxns / ticketTxns) * 100) : 0,
      spendPerHead: { net: boxAdmits > 0 ? round2(concNet / boxAdmits) : 0, gross: boxAdmits > 0 ? round2(concGross / boxAdmits) : 0 },
      avgPricePerConcession: { net: concQty > 0 ? round2(concNet / concQty) : 0, gross: concQty > 0 ? round2(concGross / concQty) : 0 },
      avgValuePerConcTrans: { net: concTxns > 0 ? round2(concNet / concTxns) : 0, gross: concTxns > 0 ? round2(concGross / concTxns) : 0 },
      atpInclComps: { net: boxAdmits > 0 ? round2(boxNet / boxAdmits) : 0, gross: boxAdmits > 0 ? round2(boxGross / boxAdmits) : 0 },
      atpNotInclComps: { net: paidAdmits > 0 ? round2(boxNet / paidAdmits) : 0, gross: paidAdmits > 0 ? round2(boxGross / paidAdmits) : 0 },
      boxRevenuePerSeat: { net: seatsInCinema > 0 ? round2(totalBoxNet / seatsInCinema) : 0, gross: seatsInCinema > 0 ? round2(totalBoxGross / seatsInCinema) : 0 },
      totalRevenuePerSeat: { net: seatsInCinema > 0 ? round2(grandNet / seatsInCinema) : 0, gross: seatsInCinema > 0 ? round2(grandGross / seatsInCinema) : 0 }
    },
    concessionProfit: {
      profitAtStdCost,
      averageProfitPct,
      averageProfitPerItem,
      profitPerHead
    },
    moviesBreakdown,
    moviesGrandTotal: {
      sessions: sessionKeys.size,
      admits: boxAdmits,
      comps,
      net: boxNet,
      gross: boxGross,
      occupPct: occupancyRatePct,
      atp: boxAdmits > 0 ? round2(boxGross / boxAdmits) : 0
    },
    concessionsBreakdown,
    bookingSourceSummary: Array.from(sourceMap.values()),
    availableFilters: {
      branches: branches.map(b => ({ id: b.id, name: b.name }))
    }
  };
}

function toIstDateIso(value) {
  const s = String(value || '').trim();
  if (!s) return '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
  try {
    const d = new Date(s);
    if (Number.isNaN(d.getTime())) return s.slice(0, 10);
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit'
    }).format(d);
  } catch (_) {
    return s.slice(0, 10);
  }
}

function normalizePaymentBucket(mode) {
  const m = String(mode || '').trim().toLowerCase();
  if (!m || m.includes('cash')) return 'CASH';
  if (m.includes('upi')) return 'UPI';
  if (m.includes('card') || m.includes('credit') || m.includes('debit')) return 'CARD';
  if (m.includes('razorpay') || m.includes('online') || m.includes('netbank') || m.includes('wallet')) return 'ONLINE';
  return 'OTHER';
}

function buildBoxOfficeRevenueReport({
  companyId,
  branchId = null,
  dateFrom = '',
  dateTo = '',
  screenId = '',
  showTime = '',
  movie = '',
  transactionType = 'ALL',
  paymentMode = 'ALL',
  ticketCategory = '',
  customerName = '',
  bookingStatus = 'ALL',
  search = '',
  page = 1,
  limit = 0
} = {}) {
  const companies = (typeof db.getCompanies === 'function' ? db.getCompanies() : []) || [];
  const company = companyId ? companies.find(c => c && c.id === companyId) : null;
  const branches = company && Array.isArray(company.branches) ? company.branches : [];
  const allScreens = (typeof db.getCinemaScreens === 'function' ? db.getCinemaScreens() : []) || [];
  const tenantScreens = allScreens.filter(s => (!companyId || s.companyId === companyId) && (!branchId || s.branchId === branchId));

  const cleanDateFrom = String(dateFrom || '').trim().slice(0, 10);
  const cleanDateTo = String(dateTo || '').trim().slice(0, 10);
  const cleanScreenId = String(screenId || '').trim();
  const cleanShowTime = String(showTime || '').trim().toLowerCase();
  const cleanMovie = String(movie || '').trim().toLowerCase();
  const cleanTxType = String(transactionType || 'ALL').trim().toUpperCase();
  const cleanPayMode = String(paymentMode || 'ALL').trim().toUpperCase();
  const cleanCat = String(ticketCategory || '').trim().toLowerCase();
  const cleanCust = String(customerName || '').trim().toLowerCase();
  const cleanStatus = String(bookingStatus || 'ALL').trim().toUpperCase();
  const cleanSearch = String(search || '').trim().toLowerCase();

  const rawBookings = (typeof db.getBookings === 'function' ? db.getBookings() : []) || [];
  const rawFoodOrders = (typeof db.getFoodOrders === 'function' ? db.getFoodOrders() : []) || [];

  const tenantBookings = rawBookings.filter(b => {
    if (!b) return false;
    if (companyId && b.companyId && b.companyId !== companyId) return false;
    if (branchId && b.branchId && b.branchId !== branchId) return false;
    return true;
  });

  const tenantFoodOrders = rawFoodOrders.filter(o => {
    if (!o) return false;
    const pStat = String(o.paymentStatus || '').toUpperCase();
    const kStat = String(o.kdsStatus || o.status || '').toUpperCase();
    if (pStat === 'REFUNDED' || kStat === 'CANCELLED') return false;
    const isCollected = pStat === 'PAID' || pStat === 'PAID_AT_SEAT' || (pStat === 'PENDING_COLLECTION' && kStat === 'DELIVERED');
    if (!isCollected) return false;
    if (companyId && o.companyId && o.companyId !== companyId) return false;
    if (branchId && o.branchId && o.branchId !== branchId) return false;
    return true;
  });

  const matchesDateRange = (iso) => {
    if (!cleanDateFrom && !cleanDateTo) return true;
    const d = toIstDateIso(iso);
    if (!d) return false;
    if (cleanDateFrom && d < cleanDateFrom) return false;
    if (cleanDateTo && d > cleanDateTo) return false;
    return true;
  };

  const matchesPay = (mode) => {
    if (!cleanPayMode || cleanPayMode === 'ALL') return true;
    const bucket = normalizePaymentBucket(mode);
    if (cleanPayMode === 'DIGITAL') return bucket === 'UPI' || bucket === 'CARD' || bucket === 'ONLINE';
    return bucket === cleanPayMode || String(mode || '').trim().toUpperCase() === cleanPayMode;
  };

  // Build filter options from tenant's dataset
  const movieSet = new Set();
  const showTimeSet = new Set();
  const catSet = new Set();
  tenantBookings.forEach(b => {
    const mv = String(b.movieTitle || b.movie || '').trim();
    if (mv) movieSet.add(mv);
    const st = String(b.showtime || b.showTime || '').trim();
    if (st) showTimeSet.add(st);
    if (b.seatClassSummary) {
      String(b.seatClassSummary).split(',').forEach(c => { if (c.trim()) catSet.add(c.trim().toUpperCase()); });
    }
    if (b.seatClasses && typeof b.seatClasses === 'object') {
      Object.values(b.seatClasses).forEach(c => { if (c) catSet.add(String(c).trim().toUpperCase()); });
    }
  });

  const filteredBookings = (cleanTxType === 'FOOD') ? [] : tenantBookings.filter(b => {
    const bStat = String(b.status || 'CONFIRMED').toUpperCase();
    if (bStat === 'RELEASED') return false;
    const isCanc = bStat === 'CANCELLED' || bStat === 'CANCELED';
    if (cleanStatus === 'ACTIVE' && isCanc) return false;
    if (cleanStatus === 'CANCELLED' && !isCanc) return false;
    if (cleanStatus === 'ALL' && isCanc) return false;

    const txIso = b.confirmedAt || b.createdAt || b.showDate || '';
    if (!matchesDateRange(txIso)) return false;

    if (cleanScreenId && cleanScreenId !== 'ALL') {
      const bScrId = String(b.screenId || '').trim();
      const bScrName = String(b.screenName || b.screen || '').trim().toLowerCase();
      const targetScr = tenantScreens.find(s => s.id === cleanScreenId);
      const targetName = targetScr ? String(targetScr.name || '').trim().toLowerCase() : cleanScreenId.toLowerCase();
      if (bScrId !== cleanScreenId && bScrName !== targetName) return false;
    }
    if (cleanShowTime && cleanShowTime !== 'all') {
      if (String(b.showtime || b.showTime || '').trim().toLowerCase() !== cleanShowTime) return false;
    }
    if (cleanMovie && cleanMovie !== 'all') {
      if (String(b.movieTitle || b.movie || '').trim().toLowerCase() !== cleanMovie) return false;
    }
    if (!matchesPay(b.paymentMethod || b.paymentMode || 'Cash')) return false;
    if (cleanCat) {
      const cats = [
        String(b.seatClassSummary || ''),
        ...Object.values(b.seatClasses || {}),
        String(b.category || '')
      ].join(',').toLowerCase();
      if (!cats.includes(cleanCat)) return false;
    }
    if (cleanCust) {
      if (!String(b.customerName || 'Guest').toLowerCase().includes(cleanCust)) return false;
    }
    if (cleanSearch) {
      const hay = [
        b.bookingReference, b.bookingRef, b.id, b.ticketNumber, b.transactionId, b.utr,
        b.customerName, b.movieTitle, b.movie, b.screenName,
        ...(Array.isArray(b.seats) ? b.seats : [b.seat])
      ].filter(Boolean).join(' ').toLowerCase();
      if (!hay.includes(cleanSearch)) return false;
    }
    return true;
  });

  const cancelledMatching = tenantBookings.filter(b => {
    const bStat = String(b.status || '').toUpperCase();
    if (bStat !== 'CANCELLED' && bStat !== 'CANCELED') return false;
    if (!matchesDateRange(b.cancelledAt || b.createdAt || b.showDate || '')) return false;
    if (cleanScreenId && cleanScreenId !== 'ALL') {
      const bScrId = String(b.screenId || '').trim();
      const bScrName = String(b.screenName || b.screen || '').trim().toLowerCase();
      const targetScr = tenantScreens.find(s => s.id === cleanScreenId);
      const targetName = targetScr ? String(targetScr.name || '').trim().toLowerCase() : cleanScreenId.toLowerCase();
      if (bScrId !== cleanScreenId && bScrName !== targetName) return false;
    }
    if (cleanMovie && cleanMovie !== 'all' && String(b.movieTitle || b.movie || '').trim().toLowerCase() !== cleanMovie) return false;
    return true;
  });

  const filteredFoodOrders = (cleanTxType === 'TICKET' || cleanMovie && cleanMovie !== 'all' || cleanShowTime && cleanShowTime !== 'all' || cleanCat || cleanStatus === 'CANCELLED')
    ? []
    : tenantFoodOrders.filter(o => {
      if (!matchesDateRange(o.createdAt || '')) return false;
      if (cleanScreenId && cleanScreenId !== 'ALL') {
        const oScrId = String(o.screenId || '').trim();
        const oScrName = String(o.screenName || o.seatLabel || '').trim().toLowerCase();
        const targetScr = tenantScreens.find(s => s.id === cleanScreenId);
        const targetName = targetScr ? String(targetScr.name || '').trim().toLowerCase() : cleanScreenId.toLowerCase();
        if (oScrId !== cleanScreenId && !oScrName.includes(targetName)) return false;
      }
      if (!matchesPay(o.paymentMethod || o.paymentMode || 'Cash')) return false;
      if (cleanCust) {
        if (!String(o.customerName || 'Guest').toLowerCase().includes(cleanCust)) return false;
      }
      if (cleanSearch) {
        const hay = [
          o.kotNumber, o.kotId, o.id, o.transactionId, o.utr, o.customerName, o.seatLabel,
          ...(Array.isArray(o.items) ? o.items.map(i => i.name) : [])
        ].filter(Boolean).join(' ').toLowerCase();
        if (!hay.includes(cleanSearch)) return false;
      }
      return true;
    });

  const byPaymentMode = { Cash: 0, UPI: 0, Card: 0, Online: 0, Other: 0 };
  const addPay = (mode, amt) => {
    const b = normalizePaymentBucket(mode);
    if (b === 'CASH') byPaymentMode.Cash += amt;
    else if (b === 'UPI') byPaymentMode.UPI += amt;
    else if (b === 'CARD') byPaymentMode.Card += amt;
    else if (b === 'ONLINE') byPaymentMode.Online += amt;
    else byPaymentMode.Other += amt;
  };

  let ticketRevenue = 0;
  let seatsSold = 0;
  filteredBookings.forEach(b => {
    const amt = Number(b.totalAmount || 0);
    ticketRevenue += amt;
    seatsSold += Array.isArray(b.seats) && b.seats.length ? b.seats.length : 1;
    addPay(b.paymentMethod || b.paymentMode || 'Cash', amt);
  });

  let foodRevenue = 0;
  filteredFoodOrders.forEach(o => {
    const amt = Number(o.totalAmount ?? o.totalAmt ?? 0);
    foodRevenue += amt;
    addPay(o.paymentMethod || o.paymentMode || 'Cash', amt);
  });

  ticketRevenue = round2(ticketRevenue);
  foodRevenue = round2(foodRevenue);
  const grossRevenue = round2(ticketRevenue + foodRevenue);
  const ticketGst = round2(ticketRevenue - ticketRevenue / 1.18);
  const foodGst = round2(foodRevenue - foodRevenue / 1.05);
  const totalGst = round2(ticketGst + foodGst);
  const netExclGst = round2(grossRevenue - totalGst);
  const cashCollected = round2(byPaymentMode.Cash);
  const digitalCollected = round2(byPaymentMode.UPI + byPaymentMode.Card + byPaymentMode.Online);
  const refundTotal = round2(cancelledMatching.reduce((s, b) => s + Number(b.refundAmount || b.totalAmount || 0), 0));

  const transactions = [
    ...filteredBookings.map(b => ({
      id: b.id,
      ref: b.bookingReference || b.bookingRef || b.id || '-',
      ticketNumber: b.ticketNumber || '',
      type: 'TICKET',
      movie: b.movieTitle || b.movie || 'Movie',
      screenId: b.screenId || null,
      screenName: b.screenName || b.screen || 'Screen 1',
      showTime: b.showtime || b.showTime || '-',
      seatClass: b.seatClassSummary || '',
      details: `${b.movieTitle || b.movie || 'Movie'} (${Array.isArray(b.seats) ? b.seats.join(', ') : (b.seat || 'Seat')})`,
      customer: b.customerName || 'Guest',
      mode: String(b.paymentMethod || b.paymentMode || 'CASH').toUpperCase(),
      paymentBucket: normalizePaymentBucket(b.paymentMethod || b.paymentMode),
      at: b.confirmedAt || b.createdAt || b.showDate || '',
      istDate: toIstDateIso(b.confirmedAt || b.createdAt || b.showDate || ''),
      status: String(b.status || 'CONFIRMED').toUpperCase(),
      amount: round2(b.totalAmount || 0)
    })),
    ...filteredFoodOrders.map(o => ({
      id: o.id,
      ref: o.kotNumber || o.kotId || o.id || '-',
      ticketNumber: '',
      type: 'FOOD',
      movie: '',
      screenId: o.screenId || null,
      screenName: o.screenName || o.seatLabel || 'Counter',
      showTime: '',
      seatClass: '',
      details: Array.isArray(o.items) ? o.items.map(i => `${i.qty || i.quantity || 1}x ${i.name}`).join(', ') : 'Food Order',
      customer: `${o.customerName || 'Guest'} (${o.seatLabel || (o.row && o.seatNumber ? `${o.row}${o.seatNumber}` : 'Counter')})`,
      mode: String(o.paymentMethod || o.paymentMode || 'CASH').toUpperCase(),
      paymentBucket: normalizePaymentBucket(o.paymentMethod || o.paymentMode),
      at: o.createdAt || '',
      istDate: toIstDateIso(o.createdAt || ''),
      status: String(o.paymentStatus || o.kdsStatus || 'PAID').toUpperCase(),
      amount: round2(o.totalAmount ?? o.totalAmt ?? 0)
    }))
  ].sort((a, b) => String(b.at).localeCompare(String(a.at)));

  const totalRecords = transactions.length;
  const pageNum = Math.max(1, Number(page) || 1);
  const pageSize = Math.max(0, Number(limit) || 0);
  const pagedTransactions = pageSize > 0
    ? transactions.slice((pageNum - 1) * pageSize, pageNum * pageSize)
    : transactions;

  return {
    ok: true,
    summary: {
      companyId: companyId || null,
      branchId: branchId || null,
      ticketBookingsCount: filteredBookings.length,
      cancelledBookingsCount: cancelledMatching.length,
      seatsSold,
      foodOrdersCount: filteredFoodOrders.length,
      ticketRevenue,
      foodRevenue,
      grossRevenue,
      ticketGst,
      foodGst,
      totalGst,
      netExclGst,
      cashCollected,
      digitalCollected,
      refundTotal,
      byPaymentMode: {
        Cash: round2(byPaymentMode.Cash),
        UPI: round2(byPaymentMode.UPI),
        Card: round2(byPaymentMode.Card),
        Online: round2(byPaymentMode.Online),
        Other: round2(byPaymentMode.Other)
      }
    },
    transactions: pagedTransactions,
    allTransactions: pageSize > 0 ? undefined : transactions,
    totalRecords,
    page: pageNum,
    limit: pageSize,
    totalPages: pageSize > 0 ? Math.max(1, Math.ceil(totalRecords / pageSize)) : 1,
    bookings: filteredBookings,
    cancelledBookings: cancelledMatching,
    foodOrders: filteredFoodOrders,
    filterOptions: {
      branches: branches.map(b => ({ id: b.id, name: b.name || b.branchName })),
      screens: tenantScreens.map(s => ({ id: s.id, name: s.name })),
      movies: Array.from(movieSet).sort(),
      showTimes: Array.from(showTimeSet).sort(),
      categories: Array.from(catSet).sort(),
      paymentModes: ['ALL', 'CASH', 'DIGITAL', 'UPI', 'CARD', 'ONLINE']
    }
  };
}

module.exports = {
  buildDistributorCollectionReport,
  buildFoodSalesReport,
  buildTaxSummaryReport,
  buildPerformanceMisReport,
  buildBoxOfficeRevenueReport
};
