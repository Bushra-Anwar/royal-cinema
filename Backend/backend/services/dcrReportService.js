const db = require('../database/db');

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
  const distributorOverride = String(params.distributor || '').trim();
  const weekNum = Math.max(1, parseInt(params.week || '1', 10) || 1);
  const runNum = Math.max(1, parseInt(params.run || '1', 10) || 1);
  const inrTax = round2(params.inrTax || 0);
  const msTax = round2(params.msTax || 0);

  const screens = (db.getCinemaScreens ? (db.getCinemaScreens() || []) : []).filter(s => {
    if (company.id && s.companyId && s.companyId !== company.id) return false;
    if (branch.id && s.branchId && s.branchId !== branch.id) return false;
    return true;
  });

  const schedules = (db.getMovieSchedules ? (db.getMovieSchedules() || []) : []).filter(sc => {
    if (company.id && sc.companyId && sc.companyId !== company.id) return false;
    if (branch.id && sc.branchId && sc.branchId !== branch.id) return false;
    return true;
  });

  const allTenantBookings = (db.getBookings ? (db.getBookings() || []) : []).filter(b => {
    if (!b || String(b.status || '').toUpperCase() === 'CANCELLED' || String(b.status || '').toUpperCase() === 'RELEASED') return false;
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

  const movieSet = new Set();
  schedules.forEach(s => { if (s.movieTitle || s.movie) movieSet.add(s.movieTitle || s.movie); });
  allTenantBookings.forEach(b => {
    const mv = b.movieTitle || b.movie;
    if (mv) movieSet.add(mv);
  });
  const availableMovies = Array.from(movieSet);

  const selectedMovie = movieFilter
    || (availableMovies.length === 1 ? availableMovies[0] : (availableMovies.length > 1 ? `All Movies (${availableMovies.join(', ')})` : 'All Movies'));
  const allTenantFoodOrders = (db.getFoodOrders ? (db.getFoodOrders() || []) : []).filter(o => {
    if (!o) return false;
    const pStat = String(o.paymentStatus || '').toUpperCase();
    const kStat = String(o.kdsStatus || o.status || '').toUpperCase();
    const isCollected = pStat === 'PAID' || pStat === 'PAID_AT_SEAT' || (pStat === 'PENDING_COLLECTION' && kStat === 'DELIVERED');
    if (!isCollected) return false;
    if (company.id && o.companyId && o.companyId !== company.id) return false;
    if (params.branchId && branch.id && o.branchId && o.branchId !== branch.id) return false;
    return true;
  });
  const bookingsWithInlineFood = new Set(
    allTenantBookings
      .filter(b => Number(b.foodTotal || b.fnbTotal || b.foodAmount || b.snacksTotal || 0) > 0)
      .map(b => String(b.bookingId || b.id || ''))
      .filter(Boolean)
  );
  let filteredBookings = movieFilter
    ? allTenantBookings.filter(b => String(b.movieTitle || b.movie || '').toLowerCase() === movieFilter.toLowerCase())
    : allTenantBookings;

  if (showTimeFilter && showTimeFilter !== 'ALL') {
    const targetSlotKey = classifyShowSlot(showTimeFilter).key;
    filteredBookings = filteredBookings.filter(b => {
      const bTime = String(b.showTime || b.showtime || b.slot || '').trim();
      return bTime.toLowerCase() === showTimeFilter.toLowerCase() || classifyShowSlot(bTime).key === targetSlotKey;
    });
  }

  const matchingSchedule = schedules.find(s => String(s.movieTitle || s.movie || '').toLowerCase() === selectedMovie.toLowerCase()) || schedules[0] || {};
  const distributorName = distributorOverride || matchingSchedule.distributor || '-';

  // Build real screen list from cinema_screens -> branch.screens -> fallback Screen 1
  const branchScreenNames = Array.isArray(branch.screens) ? branch.screens : [];
  const resolvedScreens = screens.length > 0
    ? screens
    : (branchScreenNames.length > 0
        ? branchScreenNames.map((nm, i) => ({ name: nm, screenNumber: i + 1 }))
        : [{ name: 'Screen 1', screenNumber: 1 }]);

  const activeScreens = screenFilter === 'ALL'
    ? resolvedScreens
    : resolvedScreens.filter(s => (s.name || `Screen ${s.screenNumber || 1}`) === screenFilter);
  const screenEntries = activeScreens.length > 0 ? activeScreens : [{ name: screenFilter === 'ALL' ? 'Screen 1' : screenFilter, screenNumber: 1 }];

  // Use real showtimes from movie schedules if available for this movie/branch
  const scheduleSlots = [];
  const seenSlotTimes = new Set();
  schedules
    .filter(sc => !movieFilter || String(sc.movieTitle || sc.movie || '').toLowerCase() === selectedMovie.toLowerCase())
    .forEach((sc, idx) => {
      const tm = String(sc.showTime || sc.time || '').trim();
      if (tm && !seenSlotTimes.has(tm)) {
        seenSlotTimes.add(tm);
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
        if (hasDateFilter && bookingDateOf(b) !== targetDate) return false;
        const bScreen = String(b.screenName || b.screen || b.screenId || 'Screen 1').trim();
        if (screenEntries.length > 1) {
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
        if (scheduleSlots.length > 0 && bTime) {
          return bTime.toLowerCase() === slot.time.toLowerCase() || classifyShowSlot(bTime).key === slot.matchKey;
        }
        return classifyShowSlot(bTime).key === slot.matchKey;
      });

      const classMap = getScreenBaseClasses(scrObj);
      if (classMap.size === 0 && slotBookings.length === 0) {
        classMap.set('Standard', { className: 'Standard', rate: 0, sold: 0, nett: 0, cgst: 0, sgst: 0, gross: 0, serviceCharge: 0 });
      }

      for (const b of slotBookings) {
        const seatsCount = Array.isArray(b.seats) && b.seats.length > 0 ? b.seats.length : 1;
        const gross = Number(b.totalAmount || 0);
        const rate = seatsCount > 0 ? round2(gross / seatsCount) : 0;
        const clsName = String(b.seatClass || b.category || 'Standard').trim() || 'Standard';
        const split = computeGstSplit(gross, Number(b.baseAmount || 0), Number(b.cgst || 0), Number(b.sgst || 0), rate);
        const foodAmt = Number(b.foodTotal || b.fnbTotal || b.foodAmount || b.snacksTotal || 0);
        const svc = round2((b.serviceCharge || b.convenienceFee || 0) + foodAmt);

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

      // Include standalone Food / QR F&B orders in Service Charge for this screen & show
      const slotMovies = Array.from(new Set(
        slotBookings.map(b => String(b.movieTitle || b.movie || '').trim()).filter(Boolean)
      ));
      if (slotMovies.length === 0) {
        const schedMatch = schedules.find(sc => {
          const scTime = String(sc.showTime || sc.time || '').trim();
          const scScr = String(sc.screenName || sc.screen || '').trim();
          const timeOk = !scTime || scTime.toLowerCase() === slot.time.toLowerCase() || classifyShowSlot(scTime).key === slot.matchKey;
          const scrOk = !scScr || scScr.toLowerCase() === scrName.toLowerCase() || (scrNum && extractScreenNum(scScr) === scrNum);
          return timeOk && scrOk;
        });
        if (schedMatch && (schedMatch.movieTitle || schedMatch.movie)) {
          slotMovies.push(String(schedMatch.movieTitle || schedMatch.movie).trim());
        } else if (movieFilter) {
          slotMovies.push(movieFilter);
        }
      }
      const slotMovieName = slotMovies.length > 0 ? slotMovies.join(', ') : '-';

      const matchedFoodOrders = allTenantFoodOrders.filter(fo => {
        if (fo.bookingId && bookingsWithInlineFood.has(String(fo.bookingId))) return false;
        const foDate = String(fo.showDate || fo.date || fo.createdAt || '').slice(0, 10);
        if (hasDateFilter && foDate && foDate !== targetDate) return false;
        const foScr = String(fo.screenName || fo.screen || fo.screenId || '').trim();
        const foNum = extractScreenNum(foScr);
        if (screenEntries.length > 1) {
          if (foScr) {
            if (foScr.toLowerCase() !== scrName.toLowerCase() && (!scrNum || !foNum || foNum !== scrNum)) return false;
          } else if (scrIdx !== 0) {
            return false;
          }
        }
        const foTime = String(fo.showTime || fo.showtime || fo.slot || '').trim();
        if (foTime) {
          return foTime.toLowerCase() === slot.time.toLowerCase() || classifyShowSlot(foTime).key === slot.matchKey;
        }
        return slot.matchKey === (showSlots[0] && showSlots[0].matchKey);
      });
      const foodOrderSvc = round2(matchedFoodOrders.reduce((s, fo) => s + Number(fo.totalAmount || fo.grandTotal || fo.total || 0), 0));
      if (foodOrderSvc > 0) {
        const firstCls = classMap.values().next().value;
        if (firstCls) firstCls.serviceCharge = round2(firstCls.serviceCharge + foodOrderSvc);
      }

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
        const gross = Number(b.totalAmount || 0);
        const rate = seatsCount > 0 ? round2(gross / seatsCount) : 0;
        const split = computeGstSplit(gross, Number(b.baseAmount || 0), Number(b.cgst || 0), Number(b.sgst || 0), rate);
        const foodAmt = Number(b.foodTotal || b.fnbTotal || b.foodAmount || b.snacksTotal || 0);
        const svc = round2((b.serviceCharge || b.convenienceFee || 0) + foodAmt);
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
      const gross = Number(b.totalAmount || 0);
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
      movies: availableMovies
    }
  };
}

module.exports = {
  buildDistributorCollectionReport
};
