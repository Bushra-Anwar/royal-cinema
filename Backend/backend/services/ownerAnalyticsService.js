const path = require('node:path');
const db = require('../database/db');
const { getDataDir } = require('../config/paths');

function round2(n) {
  return Number((Number(n) || 0).toFixed(2));
}

function getErpRecordsPath() {
  return path.join(getDataDir(), 'erp_records.json');
}

function getErpRecords() {
  return db.readJson(getErpRecordsPath()) || [];
}

function saveErpRecords(records) {
  return db.writeJson(getErpRecordsPath(), records);
}

function resolveDateRange(range, dateFrom, dateTo) {
  const now = new Date();
  const todayIso = now.toISOString().slice(0, 10);
  const r = String(range || 'all').toLowerCase();

  if (r === 'custom' && (dateFrom || dateTo)) {
    return { from: dateFrom || '2000-01-01', to: dateTo || todayIso, label: `${dateFrom || '...'} to ${dateTo || todayIso}` };
  }
  if (r === 'today') {
    return { from: todayIso, to: todayIso, label: 'Today' };
  }
  if (r === 'yesterday') {
    const y = new Date(now);
    y.setUTCDate(now.getUTCDate() - 1);
    const yIso = y.toISOString().slice(0, 10);
    return { from: yIso, to: yIso, label: 'Yesterday' };
  }
  if (r === 'week') {
    const w = new Date(now);
    w.setUTCDate(now.getUTCDate() - 6);
    return { from: w.toISOString().slice(0, 10), to: todayIso, label: 'Last 7 Days' };
  }
  if (r === 'month') {
    const m = new Date(now);
    m.setUTCDate(1);
    return { from: m.toISOString().slice(0, 10), to: todayIso, label: 'This Month' };
  }
  return { from: '2000-01-01', to: '2099-12-31', label: 'All Time' };
}

function inDateRange(isoStr, bounds) {
  const d = String(isoStr || '').slice(0, 10);
  if (!d || !/^\d{4}-\d{2}-\d{2}$/.test(d)) return bounds.label === 'All Time';
  return d >= bounds.from && d <= bounds.to;
}

function computeTicketTax(gross, ratePerSeat, explicitBase, explicitCgst, explicitSgst) {
  if (explicitBase > 0 && (explicitCgst > 0 || explicitSgst > 0)) {
    return { base: round2(explicitBase), tax: round2(explicitCgst + explicitSgst) };
  }
  const gstRate = ratePerSeat > 100 ? 0.18 : 0.12;
  const base = round2(gross / (1 + gstRate));
  return { base, tax: round2(gross - base) };
}

function buildOwnerAnalytics(params = {}) {
  const companies = db.getCompanies ? (db.getCompanies() || []) : [];
  const company = (params.companyId && companies.find(c => c.id === params.companyId)) || companies[0] || {};
  const companyId = params.companyId || company.id || null;
  const branchId = params.branchId && params.branchId !== 'ALL' ? params.branchId : null;
  const screenFilter = params.screen && params.screen !== 'ALL' ? String(params.screen).trim() : null;
  const movieFilter = params.movie && params.movie !== 'ALL' ? String(params.movie).trim() : null;
  const paymentFilter = params.paymentMethod && params.paymentMethod !== 'ALL' ? String(params.paymentMethod).trim().toLowerCase() : null;
  const bounds = resolveDateRange(params.range, params.dateFrom, params.dateTo);

  const branches = Array.isArray(company.branches) ? company.branches : [];
  const screens = (db.getCinemaScreens ? (db.getCinemaScreens() || []) : []).filter(s => {
    if (companyId && s.companyId && s.companyId !== companyId) return false;
    if (branchId && s.branchId && s.branchId !== branchId) return false;
    return true;
  });
  const schedules = (db.getMovieSchedules ? (db.getMovieSchedules() || []) : []).filter(sc => {
    if (companyId && sc.companyId && sc.companyId !== companyId) return false;
    if (branchId && sc.branchId && sc.branchId !== branchId) return false;
    return true;
  });
  const products = (db.getFoodProducts ? (db.getFoodProducts() || []) : []).filter(p => {
    if (companyId && p.companyId && p.companyId !== companyId) return false;
    if (branchId && p.branchId && p.branchId !== branchId) return false;
    return true;
  });

  const allBookings = (db.getBookings ? (db.getBookings() || []) : []).filter(b => {
    if (!b) return false;
    if (companyId && b.companyId && b.companyId !== companyId) return false;
    if (branchId && b.branchId && b.branchId !== branchId) return false;
    if (screenFilter && String(b.screenName || b.screenId || '') !== screenFilter) return false;
    if (movieFilter && String(b.movie || '').toLowerCase() !== movieFilter.toLowerCase()) return false;
    if (paymentFilter && !String(b.paymentMethod || b.paymentMode || '').toLowerCase().includes(paymentFilter)) return false;
    return inDateRange(b.showDate || b.date || b.createdAt, bounds);
  });

  const activeBookings = allBookings.filter(b => String(b.status || '').toUpperCase() !== 'CANCELLED');
  const cancelledBookings = allBookings.filter(b => String(b.status || '').toUpperCase() === 'CANCELLED');

  const foodOrders = (db.getFoodOrders ? (db.getFoodOrders() || []) : []).filter(o => {
    if (!o) return false;
    const pStat = String(o.paymentStatus || '').toUpperCase();
    const kStat = String(o.kdsStatus || o.status || '').toUpperCase();
    const isCollected = pStat === 'PAID' || pStat === 'PAID_AT_SEAT' || (pStat === 'PENDING_COLLECTION' && kStat === 'DELIVERED');
    if (!isCollected) return false;
    if (companyId && o.companyId && o.companyId !== companyId) return false;
    if (branchId && o.branchId && o.branchId !== branchId) return false;
    if (paymentFilter && !String(o.paymentMethod || o.paymentMode || '').toLowerCase().includes(paymentFilter)) return false;
    return inDateRange(o.createdAt, bounds);
  });

  const erpRecords = getErpRecords().filter(r => !companyId || !r.companyId || r.companyId === companyId);
  const expenses = erpRecords.filter(r => r.type === 'expenses' && (!branchId || !r.branchId || r.branchId === branchId) && inDateRange(r.payload?.date || r.createdAt, bounds));
  const alertActionsMap = new Map();
  erpRecords.filter(r => r.type === 'alert_actions').forEach(a => {
    const aid = a.payload?.alertId;
    if (aid && !alertActionsMap.has(aid)) alertActionsMap.set(aid, a.payload);
  });

  let ticketRevenue = 0;
  let ticketTax = 0;
  let ticketDiscounts = 0;
  let totalTickets = 0;
  let boxOfficeRevenue = 0;
  let onlineRevenue = 0;
  let kioskRevenue = 0;

  const paymentTotals = { Cash: 0, UPI: 0, Card: 0, Online: 0, Other: 0 };
  const addPayMode = (mode, amt) => {
    const m = String(mode || '').toLowerCase();
    if (m.includes('cash')) paymentTotals.Cash = round2(paymentTotals.Cash + amt);
    else if (m.includes('upi')) paymentTotals.UPI = round2(paymentTotals.UPI + amt);
    else if (m.includes('card')) paymentTotals.Card = round2(paymentTotals.Card + amt);
    else if (m.includes('online') || m.includes('razorpay')) paymentTotals.Online = round2(paymentTotals.Online + amt);
    else paymentTotals.Other = round2(paymentTotals.Other + amt);
  };

  const trendMap = new Map();
  const hourlyMap = new Map();
  const byMovieMap = new Map();
  const byScreenMap = new Map();
  const byShowMap = new Map();
  const byCategoryMap = new Map();
  const byBranchMap = new Map();
  const byCashierMap = new Map();
  const recentTransactions = [];

  branches.forEach(br => {
    byBranchMap.set(br.id, { branchId: br.id, branchName: br.name, ticketRevenue: 0, fnbRevenue: 0, totalRevenue: 0, bookings: 0 });
  });

  activeBookings.forEach(b => {
    const gross = Number(b.totalAmount || 0);
    const seatsCount = Array.isArray(b.seats) && b.seats.length > 0 ? b.seats.length : 1;
    const rate = seatsCount > 0 ? gross / seatsCount : gross;
    const split = computeTicketTax(gross, rate, Number(b.baseAmount || 0), Number(b.cgst || 0), Number(b.sgst || 0));
    const disc = Number(b.discountAmount || 0);
    const mode = b.paymentMethod || b.paymentMode || 'UPI';
    const dt = String(b.showDate || b.date || b.createdAt || '').slice(0, 10) || new Date().toISOString().slice(0, 10);
    const hr = String(b.createdAt || '').slice(11, 13) || '18';

    ticketRevenue = round2(ticketRevenue + gross);
    ticketTax = round2(ticketTax + split.tax);
    ticketDiscounts = round2(ticketDiscounts + disc);
    totalTickets += seatsCount;
    addPayMode(mode, gross);

    const src = String(b.source || '').toLowerCase();
    if (src.includes('kiosk')) kioskRevenue = round2(kioskRevenue + gross);
    else if (src.includes('online') || src.includes('web')) onlineRevenue = round2(onlineRevenue + gross);
    else boxOfficeRevenue = round2(boxOfficeRevenue + gross);

    const tr = trendMap.get(dt) || { date: dt, ticket: 0, fnb: 0, total: 0 };
    tr.ticket = round2(tr.ticket + gross);
    tr.total = round2(tr.total + gross);
    trendMap.set(dt, tr);

    const hRow = hourlyMap.get(hr) || { hour: `${hr}:00`, ticket: 0, fnb: 0, total: 0 };
    hRow.ticket = round2(hRow.ticket + gross);
    hRow.total = round2(hRow.total + gross);
    hourlyMap.set(hr, hRow);

    const mv = b.movie || 'Unassigned Movie';
    const mRow = byMovieMap.get(mv) || { movie: mv, tickets: 0, bookings: 0, revenue: 0 };
    mRow.tickets += seatsCount;
    mRow.bookings += 1;
    mRow.revenue = round2(mRow.revenue + gross);
    byMovieMap.set(mv, mRow);

    const scName = b.screenName || b.screenId || 'Screen 1';
    const sRow = byScreenMap.get(scName) || { screen: scName, tickets: 0, bookings: 0, revenue: 0 };
    sRow.tickets += seatsCount;
    sRow.bookings += 1;
    sRow.revenue = round2(sRow.revenue + gross);
    byScreenMap.set(scName, sRow);

    const showKey = `${scName} · ${mv} · ${b.showTime || 'Show'}`;
    const shRow = byShowMap.get(showKey) || { showKey, screen: scName, movie: mv, showTime: b.showTime || 'Show', showDate: dt, tickets: 0, revenue: 0, seatsList: [], bookings: [] };
    shRow.tickets += seatsCount;
    shRow.revenue = round2(shRow.revenue + gross);
    if (Array.isArray(b.seats)) shRow.seatsList.push(...b.seats);
    shRow.bookings.push({ id: b.bookingRef || b.id, customer: b.customerName || 'Guest', seats: b.seats || [], amount: gross, paymentMode: mode });
    byShowMap.set(showKey, shRow);

    const cat = b.seatClass || b.category || 'Standard';
    const cRow = byCategoryMap.get(cat) || { category: cat, tickets: 0, revenue: 0 };
    cRow.tickets += seatsCount;
    cRow.revenue = round2(cRow.revenue + gross);
    byCategoryMap.set(cat, cRow);

    if (b.branchId && byBranchMap.has(b.branchId)) {
      const br = byBranchMap.get(b.branchId);
      br.ticketRevenue = round2(br.ticketRevenue + gross);
      br.totalRevenue = round2(br.totalRevenue + gross);
      br.bookings += 1;
    }

    const actor = b.createdBy || b.cashier || 'Counter';
    const ca = byCashierMap.get(actor) || { cashier: actor, tickets: 0, foodOrders: 0, total: 0 };
    ca.tickets += seatsCount;
    ca.total = round2(ca.total + gross);
    byCashierMap.set(actor, ca);

    recentTransactions.push({
      id: b.bookingRef || b.id,
      type: 'TICKET',
      date: dt,
      createdAt: b.createdAt || dt,
      customer: b.customerName || 'Walk-in Guest',
      summary: `${mv} (${scName}) • ${Array.isArray(b.seats) ? b.seats.join(', ') : seatsCount + ' seats'}`,
      paymentMode: mode,
      base: split.base,
      tax: split.tax,
      amount: gross,
      status: b.status || 'CONFIRMED',
      raw: b
    });
  });

  const refundsTotal = round2(cancelledBookings.reduce((s, b) => s + Number(b.refundAmount || b.totalAmount || 0), 0));

  let fnbRevenue = 0;
  let fnbTax = 0;
  const fnbByProduct = new Map();
  const fnbByCategory = new Map();
  const fnbByCounter = new Map();

  foodOrders.forEach(o => {
    const gross = Number(o.totalAmount ?? o.totalAmt ?? 0);
    const base = round2(gross / 1.05);
    const tax = round2(gross - base);
    const mode = o.paymentMethod || o.paymentMode || 'Cash';
    const dt = String(o.createdAt || '').slice(0, 10) || new Date().toISOString().slice(0, 10);
    const hr = String(o.createdAt || '').slice(11, 13) || '19';

    fnbRevenue = round2(fnbRevenue + gross);
    fnbTax = round2(fnbTax + tax);
    addPayMode(mode, gross);

    const tr = trendMap.get(dt) || { date: dt, ticket: 0, fnb: 0, total: 0 };
    tr.fnb = round2(tr.fnb + gross);
    tr.total = round2(tr.total + gross);
    trendMap.set(dt, tr);

    const hRow = hourlyMap.get(hr) || { hour: `${hr}:00`, ticket: 0, fnb: 0, total: 0 };
    hRow.fnb = round2(hRow.fnb + gross);
    hRow.total = round2(hRow.total + gross);
    hourlyMap.set(hr, hRow);

    const src = o.source === 'COUNTER_POS' ? 'Counter POS' : 'QR Seat Menu';
    const cnt = fnbByCounter.get(src) || { counter: src, orders: 0, revenue: 0 };
    cnt.orders += 1;
    cnt.revenue = round2(cnt.revenue + gross);
    fnbByCounter.set(src, cnt);

    const actor = o.createdBy || 'Food Staff';
    const ca = byCashierMap.get(actor) || { cashier: actor, tickets: 0, foodOrders: 0, total: 0 };
    ca.foodOrders += 1;
    ca.total = round2(ca.total + gross);
    byCashierMap.set(actor, ca);

    (o.items || []).forEach(it => {
      const nm = it.name || it.label || 'Item';
      const qty = Number(it.qty || 1);
      const amt = Number(it.lineTotal || (qty * Number(it.unitPrice || it.price || 0)));
      const pRow = fnbByProduct.get(nm) || { product: nm, qty: 0, revenue: 0 };
      pRow.qty += qty;
      pRow.revenue = round2(pRow.revenue + amt);
      fnbByProduct.set(nm, pRow);

      const matchedProd = products.find(p => p.name === nm);
      const cat = (matchedProd && matchedProd.category) || 'F&B';
      const cRow = fnbByCategory.get(cat) || { category: cat, qty: 0, revenue: 0 };
      cRow.qty += qty;
      cRow.revenue = round2(cRow.revenue + amt);
      fnbByCategory.set(cat, cRow);
    });

    if (o.branchId && byBranchMap.has(o.branchId)) {
      const br = byBranchMap.get(o.branchId);
      br.fnbRevenue = round2(br.fnbRevenue + gross);
      br.totalRevenue = round2(br.totalRevenue + gross);
    }

    recentTransactions.push({
      id: o.kotNumber || o.id,
      type: 'FOOD',
      date: dt,
      createdAt: o.createdAt || dt,
      customer: o.customerName || 'Walk-in Guest',
      summary: (o.items || []).map(i => `${i.qty || 1}x ${i.name || 'Item'}`).join(', '),
      paymentMode: mode,
      base,
      tax,
      amount: gross,
      status: o.kdsStatus || 'PAID',
      raw: o
    });
  });

  recentTransactions.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));

  const grossRevenue = round2(ticketRevenue + fnbRevenue);
  const taxCollected = round2(ticketTax + fnbTax);
  const netRevenue = round2(grossRevenue - ticketDiscounts - refundsTotal - taxCollected);
  const txCount = activeBookings.length + foodOrders.length;
  const avgTransactionValue = txCount > 0 ? round2(grossRevenue / txCount) : 0;

  // Occupancy
  let totalCapacity = 0;
  let sellableCapacity = 0;
  let blockedSeats = 0;
  const screenOccList = screens.map(sc => {
    const seats = sc.layout && Array.isArray(sc.layout.seats) ? sc.layout.seats : [];
    const cap = seats.length > 0 ? seats.length : Number(sc.totalCapacity || 0);
    const blk = seats.filter(s => s.blocked || s.maintenance || String(s.status || '').toLowerCase() === 'blocked').length;
    const sellable = Math.max(0, cap - blk);
    const scName = sc.name || `Screen ${sc.screenNumber || 1}`;
    const sold = (byScreenMap.get(scName) || {}).tickets || 0;
    totalCapacity += cap;
    sellableCapacity += sellable;
    blockedSeats += blk;
    return {
      screenId: sc.id,
      screen: scName,
      totalCapacity: cap,
      sellableCapacity: sellable,
      blockedSeats: blk,
      seatsSold: sold,
      availableSeats: Math.max(0, sellable - sold),
      occupancyPct: sellable > 0 ? round2((sold / sellable) * 100) : 0,
      seatsLayout: seats
    };
  });
  const overallOccPct = sellableCapacity > 0 ? round2((totalTickets / sellableCapacity) * 100) : 0;

  // Profit & Expenses
  const expensesByCategory = {};
  let totalOperatingExpenses = 0;
  expenses.forEach(ex => {
    const cat = ex.payload?.category || 'Misc Operational';
    const amt = Number(ex.payload?.amount || 0);
    expensesByCategory[cat] = round2((expensesByCategory[cat] || 0) + amt);
    totalOperatingExpenses = round2(totalOperatingExpenses + amt);
  });
  const distributorPayable = round2(Math.max(0, (ticketRevenue - ticketTax)) * 0.50);
  const operatingProfit = round2(netRevenue - totalOperatingExpenses - distributorPayable);
  const incompleteCostWarning = expenses.length === 0
    ? 'No operating expenses or food purchase costs recorded for this period. Add expenses below for an accurate P&L calculation.'
    : null;

  // Real Rule-Based Alerts
  const alerts = [];
  products.forEach(p => {
    const st = Number(p.stock ?? 0);
    if (st <= 0) {
      alerts.push({ id: `alt_oos_${p.id}`, category: 'Out of Stock', severity: 'CRITICAL', title: `${p.name} is Out of Stock`, description: `0 units remaining in ${p.category || 'F&B'}.`, relatedRecord: p.id, targetModule: 'inventory', createdAt: new Date().toISOString() });
    } else if (st <= 5) {
      alerts.push({ id: `alt_low_${p.id}`, category: 'Low Inventory', severity: 'HIGH', title: `Low Stock: ${p.name} (${st} left)`, description: `Reorder recommended for ${p.name}.`, relatedRecord: p.id, targetModule: 'inventory', createdAt: new Date().toISOString() });
    }
  });
  branches.forEach(br => {
    if (String(br.status || '').toLowerCase() === 'expired' || String(br.subscription?.status || '').toLowerCase() === 'expired') {
      alerts.push({ id: `alt_sub_${br.id}`, category: 'Subscription Expiry', severity: 'CRITICAL', title: `Subscription Expired: ${br.name}`, description: `Valid till ${br.subscription?.validTill || 'Expired'}. Renew to restore full access.`, relatedRecord: br.id, targetModule: 'subscription', createdAt: new Date().toISOString() });
    }
  });
  cancelledBookings.slice(0, 5).forEach(cb => {
    alerts.push({ id: `alt_ref_${cb.id}`, category: 'Refund / Cancellation', severity: 'MEDIUM', title: `Cancelled Booking: ${cb.bookingRef || cb.id}`, description: `${cb.movie || 'Ticket'} — ${round2(cb.refundAmount || cb.totalAmount || 0)} INR`, relatedRecord: cb.id, targetModule: 'boxoffice', createdAt: cb.cancelledAt || cb.createdAt });
  });
  // Schedule conflict check
  const seenSched = new Set();
  schedules.forEach(sc => {
    const key = `${sc.screenId || sc.screenName}_${sc.showDate}_${sc.showTime}`;
    if (seenSched.has(key)) {
      alerts.push({ id: `alt_sch_${sc.id}`, category: 'Schedule Conflict', severity: 'HIGH', title: `Duplicate Showtime on ${sc.screenName || sc.screenId}`, description: `${sc.movieTitle} at ${sc.showDate} ${sc.showTime}`, relatedRecord: sc.id, targetModule: 'movies', createdAt: sc.createdAt || new Date().toISOString() });
    }
    seenSched.add(key);
  });

  const enrichedAlerts = alerts.map(al => {
    const st = alertActionsMap.get(al.id) || {};
    return {
      ...al,
      status: st.status || 'OPEN',
      assignedTo: st.assignedTo || '',
      isRead: Boolean(st.isRead)
    };
  });

  const movieOptions = Array.from(new Set([
    ...schedules.map(s => s.movieTitle || s.movie).filter(Boolean),
    ...allBookings.map(b => b.movie).filter(Boolean)
  ]));

  return {
    ok: true,
    generatedAt: new Date().toISOString(),
    rangeLabel: bounds.label,
    revenue: {
      grossRevenue,
      ticketRevenue,
      fnbRevenue,
      otherIncome: 0,
      discounts: ticketDiscounts,
      refunds: refundsTotal,
      taxCollected,
      netRevenue,
      avgTransactionValue,
      transactionCount: txCount,
      trendSeries: Array.from(trendMap.values()).sort((a, b) => a.date.localeCompare(b.date)),
      hourlySeries: Array.from(hourlyMap.values()).sort((a, b) => a.hour.localeCompare(b.hour)),
      paymentBreakdown: paymentTotals,
      branchBreakdown: Array.from(byBranchMap.values()),
      recentTransactions: recentTransactions.slice(0, 60)
    },
    sales: {
      tickets: {
        totalTickets,
        totalBookings: activeBookings.length,
        cancelledCount: cancelledBookings.length,
        boxOfficeRevenue,
        onlineRevenue,
        kioskRevenue,
        avgTicketPrice: totalTickets > 0 ? round2(ticketRevenue / totalTickets) : 0,
        byMovie: Array.from(byMovieMap.values()),
        byScreen: Array.from(byScreenMap.values()),
        byShow: Array.from(byShowMap.values()),
        byCategory: Array.from(byCategoryMap.values()),
        cancellations: cancelledBookings.map(b => ({ id: b.bookingRef || b.id, movie: b.movie, amount: b.refundAmount || b.totalAmount || 0, reason: b.cancelReason || 'Cancelled', date: String(b.cancelledAt || b.createdAt || '').slice(0, 10) }))
      },
      food: {
        totalOrders: foodOrders.length,
        fnbRevenue,
        avgOrderValue: foodOrders.length > 0 ? round2(fnbRevenue / foodOrders.length) : 0,
        byProduct: Array.from(fnbByProduct.values()).sort((a, b) => b.revenue - a.revenue),
        byCategory: Array.from(fnbByCategory.values()),
        byCounter: Array.from(fnbByCounter.values())
      },
      byCashier: Array.from(byCashierMap.values())
    },
    occupancy: {
      totalCapacity,
      sellableCapacity,
      blockedSeats,
      seatsSold: totalTickets,
      availableSeats: Math.max(0, sellableCapacity - totalTickets),
      occupancyPct: overallOccPct,
      byScreen: screenOccList,
      byMovie: Array.from(byMovieMap.values()),
      byShow: Array.from(byShowMap.values())
    },
    profit: {
      grossSales: grossRevenue,
      discounts: ticketDiscounts,
      refunds: refundsTotal,
      netSales: netRevenue,
      taxes: taxCollected,
      distributorPayable,
      totalOperatingExpenses,
      operatingProfit,
      expensesByCategory,
      expensesList: expenses,
      incompleteCostWarning
    },
    alerts: enrichedAlerts,
    availableFilters: {
      branches: branches.map(b => ({ id: b.id, name: b.name })),
      screens: screens.map(s => s.name || `Screen ${s.screenNumber || 1}`),
      movies: movieOptions
    }
  };
}

module.exports = {
  buildOwnerAnalytics,
  getErpRecords,
  saveErpRecords
};
