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
  const jsDay = dt.getUTCDay(); // 0=Sun..6=Sat
  // Cinema week runs Friday (5) -> Thursday (4)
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
  if (s.includes('3RD') || s.includes('21:') || s.includes('22:') || s.includes('09:') || s.includes('9:') || s.includes('10:')) return DEFAULT_SHOW_SLOTS[3];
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

function buildDistributorCollectionReport(params = {}) {
  const companies = db.getCompanies ? (db.getCompanies() || []) : [];
  const company = (params.companyId && companies.find(c => c.id === params.companyId)) || companies[0] || {};
  const branches = Array.isArray(company.branches) ? company.branches : [];
  const branch = (params.branchId && branches.find(b => b.id === params.branchId)) || branches[0] || {};

  const targetDate = /^\d{4}-\d{2}-\d{2}$/.test(String(params.date || ''))
    ? String(params.date)
    : new Date().toISOString().slice(0, 10);

  const screenFilter = String(params.screen || 'ALL').trim();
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
    if (!b || String(b.status || '').toUpperCase() === 'CANCELLED') return false;
    if (company.id && b.companyId && b.companyId !== company.id) return false;
    if (branch.id && b.branchId && b.branchId !== branch.id) return false;
    if (screenFilter !== 'ALL' && b.screenName && b.screenName !== screenFilter && b.screenId !== screenFilter) return false;
    return true;
  });

  const movieSet = new Set();
  schedules.forEach(s => { if (s.movieTitle || s.movie) movieSet.add(s.movieTitle || s.movie); });
  allTenantBookings.forEach(b => { if (b.movie) movieSet.add(b.movie); });
  const availableMovies = Array.from(movieSet);

  const selectedMovie = movieFilter || availableMovies[0] || 'All Movies';
  const filteredBookings = movieFilter
    ? allTenantBookings.filter(b => String(b.movie || '').toLowerCase() === movieFilter.toLowerCase())
    : (selectedMovie !== 'All Movies'
        ? allTenantBookings.filter(b => String(b.movie || '').toLowerCase() === selectedMovie.toLowerCase())
        : allTenantBookings);

  const matchingSchedule = schedules.find(s => String(s.movieTitle || s.movie || '').toLowerCase() === selectedMovie.toLowerCase()) || schedules[0] || {};
  const distributorName = distributorOverride || matchingSchedule.distributor || 'Direct / Studio Distributor';

  const screenList = screenFilter === 'ALL'
    ? (screens.length > 0 ? screens.map(s => s.name || `Screen ${s.screenNumber || 1}`) : ['Screen 1'])
    : [screenFilter];

  const { days: weekDays, weekDayNum, dayName } = getCinemaWeekBounds(targetDate);
  const weekStartIso = weekDays[0].iso;

  const bookingDateOf = (b) => String(b.showDate || b.date || b.createdAt || '').slice(0, 10);

  // Compute housefull net per screen from configured screens or default 150 seats @ 80
  const housefullPerShow = screens.reduce((sum, sc) => {
    const cap = Number(sc.totalSeats || sc.capacity || 0);
    return sum + (cap > 0 ? cap * 80 : 12000);
  }, 0) || 12000;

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

  for (const scrName of screenList) {
    for (const slot of DEFAULT_SHOW_SLOTS) {
      const slotBookings = filteredBookings.filter(b => {
        if (bookingDateOf(b) !== targetDate) return false;
        const bScreen = b.screenName || b.screenId || 'Screen 1';
        if (screenList.length > 1 && bScreen !== scrName) return false;
        return classifyShowSlot(b.showTime || b.slot || '').key === slot.key;
      });

      const classMap = new Map([
        ['Gold', { className: 'Gold', rate: 80, sold: 0, nett: 0, cgst: 0, sgst: 0, gross: 0, serviceCharge: 0 }],
        ['Silver', { className: 'Silver', rate: 80, sold: 0, nett: 0, cgst: 0, sgst: 0, gross: 0, serviceCharge: 0 }]
      ]);

      for (const b of slotBookings) {
        const seatsCount = Array.isArray(b.seats) && b.seats.length > 0 ? b.seats.length : 1;
        const gross = Number(b.totalAmount || 0);
        const rate = seatsCount > 0 ? round2(gross / seatsCount) : 80;
        const clsName = String(b.seatClass || b.category || 'Gold').trim() || 'Gold';
        const split = computeGstSplit(gross, Number(b.baseAmount || 0), Number(b.cgst || 0), Number(b.sgst || 0), rate);
        const svc = round2(b.serviceCharge || b.convenienceFee || 0);

        if (!classMap.has(clsName)) {
          classMap.set(clsName, { className: clsName, rate, sold: 0, nett: 0, cgst: 0, sgst: 0, gross: 0, serviceCharge: 0 });
        }
        const entry = classMap.get(clsName);
        entry.rate = rate || entry.rate;
        entry.sold += seatsCount;
        entry.nett = round2(entry.nett + split.nett);
        entry.cgst = round2(entry.cgst + split.cgst);
        entry.sgst = round2(entry.sgst + split.sgst);
        entry.gross = round2(entry.gross + gross);
        entry.serviceCharge = round2(entry.serviceCharge + svc);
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
        screenName: scrName,
        showLabel: slot.label,
        showTime: slot.time,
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

  // Previous days in current cinema week (before targetDate)
  for (const b of filteredBookings) {
    const bd = bookingDateOf(b);
    if (bd >= weekStartIso && bd < targetDate) {
      const seatsCount = Array.isArray(b.seats) && b.seats.length > 0 ? b.seats.length : 1;
      const gross = Number(b.totalAmount || 0);
      const rate = seatsCount > 0 ? round2(gross / seatsCount) : 80;
      const split = computeGstSplit(gross, Number(b.baseAmount || 0), Number(b.cgst || 0), Number(b.sgst || 0), rate);
      const svc = round2(b.serviceCharge || b.convenienceFee || 0);
      prevAdmits += seatsCount;
      prevNett = round2(prevNett + split.nett);
      prevCgst = round2(prevCgst + split.cgst);
      prevSgst = round2(prevSgst + split.sgst);
      prevGross = round2(prevGross + gross);
      prevServiceCharge = round2(prevServiceCharge + svc);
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

  // Days Breakdown (Fri - Thu)
  let weekShowsTotal = 0;
  let weekAdmitsTotal = 0;
  let weekHousefullTotal = 0;
  let weekNetTotal = 0;

  const daysBreakdown = weekDays.map(d => {
    const dayBookings = filteredBookings.filter(b => bookingDateOf(b) === d.iso);
    const activeShowKeys = new Set(dayBookings.map(b => classifyShowSlot(b.showTime || b.slot || '').key));
    const showsCount = activeShowKeys.size;
    let admits = 0;
    let net = 0;
    for (const b of dayBookings) {
      const seatsCount = Array.isArray(b.seats) && b.seats.length > 0 ? b.seats.length : 1;
      const gross = Number(b.totalAmount || 0);
      const rate = seatsCount > 0 ? round2(gross / seatsCount) : 80;
      const split = computeGstSplit(gross, Number(b.baseAmount || 0), Number(b.cgst || 0), Number(b.sgst || 0), rate);
      admits += seatsCount;
      net = round2(net + split.nett);
    }
    const hfNet = showsCount > 0 ? round2(showsCount * housefullPerShow) : 0;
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
        cinemaName: branch.name || company.name || 'Royal Cinema',
        address: [branch.address, branch.city, branch.state, branch.pincode ? `Pincode: ${branch.pincode}` : ''].filter(Boolean).join(', ') || `${branch.city || ''}, ${branch.state || ''}`.replace(/^,\s*|,\s*$/g, ''),
        phone: branch.phone || company.phone || '',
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
      screens: screens.map(s => s.name || `Screen ${s.screenNumber || 1}`),
      movies: availableMovies
    }
  };
}

module.exports = {
  buildDistributorCollectionReport
};
