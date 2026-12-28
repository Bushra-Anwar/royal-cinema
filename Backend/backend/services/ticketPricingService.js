const path = require('node:path');
const db = require('../database/db');
const { getDataDir } = require('../config/paths');
const { calculateTicketPrice } = require('./ticketPricingEngine');

function quoteForShow(context) {
  const records = db.readJson(path.join(getDataDir(), 'erp_records.json')) || [];
  const plans = records.filter(r => r.type === 'pricing_plans' &&
    (!r.companyId || r.companyId === context.companyId) &&
    (!r.branchId || r.branchId === context.branchId));
  const schedules = db.getMovieSchedules ? db.getMovieSchedules() || [] : [];
  const schedule = (context.showId ? schedules.find(s => s.id === context.showId) : null) || schedules.find(s => s.screenId === context.screenId &&
    s.showDate === context.date && String(s.movieTitle || '').toLowerCase() === String(context.movieTitle || '').toLowerCase() &&
    String(s.showTime || '').replace(/\s/g, '').toLowerCase() === String(context.time || '').replace(/\s/g, '').toLowerCase());
  const record = schedule?.pricingPlanId
    ? plans.find(p => p.id === schedule.pricingPlanId)
    : plans.find(p => p.payload?.defaultPrice != null &&
      (!p.payload.validityFrom || p.payload.validityFrom <= context.date) &&
      (!p.payload.validityTo || p.payload.validityTo >= context.date));
  if (!record) return null;
  const plan = { ...(record.payload || {}) };
  if (schedule?.id && schedule.overridePrice != null && schedule.overridePrice !== '') {
    plan.showPrices = { ...(plan.showPrices || {}), [schedule.id]: { ...(plan.showPrices?.[schedule.id] || {}), default: Number(schedule.overridePrice) } };
  }
  if (plan.validityFrom && context.date < plan.validityFrom || plan.validityTo && context.date > plan.validityTo) return null;
  const movies = records.filter(r => r.type === 'movies_catalog');
  const movie = movies.find(r => r.id === context.movieId ||
    String(r.payload?.title || '').toLowerCase() === String(context.movieTitle || '').toLowerCase());
  const bookings = db.getBookings ? db.getBookings() || [] : [];
  const offers = (plan.offers || []).map(offer => ({
    ...offer,
    usage: bookings.filter(b => !['cancelled','failed','released'].includes(String(b.status || '').toLowerCase()) &&
      (b.pricingSnapshot?.quotes || []).some(q => q.offerId === offer.id)).length
  }));
  return { planId: record.id, ...calculateTicketPrice(plan, {
    ...context, showId: schedule?.id || context.showId, distributorId: movie?.payload?.distributorId || context.distributorId
  }, offers) };
}

module.exports = { quoteForShow };
