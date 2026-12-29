// Pure calculation functions. Monetary inputs are rupees, rounded to paise.
const paise = value => Math.round(Number(value) * 100);
const rupees = value => value / 100;
const has = value => value !== undefined && value !== null && value !== '' && Number.isFinite(Number(value)) && Number(value) >= 0;
const matches = (values, value) => !Array.isArray(values) || values.length === 0 ||
  values.some(v => String(v).toLowerCase() === String(value || '').toLowerCase());

function weekday(date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date))) throw new Error('A valid show date is required.');
  const d = new Date(date + 'T12:00:00Z');
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== date) throw new Error('A valid show date is required.');
  return d.getUTCDay();
}

function timeMinutes(time) {
  const m = String(time || '').trim().match(/^(\d{1,2}):(\d{2})\s*(AM|PM)?$/i);
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2]), period = (m[3] || '').toUpperCase();
  if (min > 59 || h > (period ? 12 : 23) || (period && h < 1)) return null;
  if (period) h = h % 12 + (period === 'PM' ? 12 : 0);
  return h * 60 + min;
}

function eligible(offer, context, day, quantity) {
  if (!offer || offer.deleted || offer.paused || offer.status === 'Paused' || offer.status === 'Draft' || offer.active === false) return false;
  if (offer.startDate && context.date < offer.startDate || offer.endDate && context.date > offer.endDate) return false;
  if (!matches(offer.weekdays, day) || !matches(offer.branchIds, context.branchId) || !matches(offer.movieIds, context.movieId) ||
      !matches(offer.distributorIds, context.distributorId) || !matches(offer.screenIds, context.screenId) ||
      !matches(offer.categoryIds, context.categoryId) || !matches(offer.showIds, context.showId)) return false;
  if (quantity < Number(offer.minTickets || 1) || quantity > Number(offer.maxTickets || Infinity)) return false;
  if (offer.maxUsage && Number(offer.usage || 0) >= Number(offer.maxUsage)) return false;
  if (offer.code && String(offer.code).toUpperCase() !== String(context.coupon || '').toUpperCase()) return false;
  const now = timeMinutes(context.time);
  const start = timeMinutes(offer.startTime), end = timeMinutes(offer.endTime);
  if ((start !== null || end !== null) && now === null) return false;
  if (start !== null && end !== null && start > end) return now >= start || now <= end;
  return (start === null || now >= start) && (end === null || now <= end);
}

function calculateTicketPrice(plan = {}, context = {}, offers = []) {
  const day = weekday(context.date);
  const quantity = Number(context.quantity);
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 100) throw new Error('Invalid ticket quantity.');
  let price, rule;
  const apply = (value, name) => { if (has(value)) { price = paise(value); rule = name; } };
  apply(plan.defaultPrice ?? plan.regularPrice, 'Default');
  apply(plan.categoryPrices?.[context.categoryId], 'Seat category');
  apply(plan.screenPrices?.[context.screenId]?.[context.categoryId] ?? plan.screenPrices?.[context.screenId]?.default, 'Screen');
  apply((day === 0 || day === 6) ? plan.weekendPrice : plan.weekdayPrice, 'Day type');
  apply(plan.dayPrices?.[day], 'Weekday');
  apply(plan.holidayPrices?.[context.date], 'Holiday');
  const movieRule = plan.moviePrices?.[context.movieId];
  const dayKey = (day === 0 || day === 6) ? 'weekend' : 'weekday';
  apply(movieRule?.default, 'Movie');
  apply(movieRule?.[context.categoryId], 'Movie');
  apply(movieRule?.[dayKey]?.[context.categoryId] ?? movieRule?.[dayKey]?.default, 'Movie');
  apply(plan.showPrices?.[context.showId]?.[context.categoryId] ?? plan.showPrices?.[context.showId]?.default, 'Show');
  if (price === undefined) throw new Error('No ticket price configured.');
  const original = price * quantity;
  let selected = null, discount = 0;
  // One offer wins. Priority is descending, with ID as a stable tie breaker.
  const candidates = offers.filter(o => eligible(o, context, day, quantity))
    .sort((a, b) => Number(b.priority || 0) - Number(a.priority || 0) || String(a.id || '').localeCompare(String(b.id || '')));
  for (const offer of candidates) {
    if (!has(offer.value)) continue;
    const value = Number(offer.value);
    let amount = 0;
    if (offer.type === 'fixed_price') amount = original - paise(value) * quantity;
    else if (offer.type === 'percent') amount = Math.round(original * Math.min(100, value) / 100);
    else if (offer.type === 'fixed_amount') amount = paise(value);
    else if (offer.type === 'group_price') amount = original - paise(value);
    else if (offer.type === 'buy_x_get_y') {
      const x = Number(offer.buy), y = Number(offer.get);
      if (!Number.isInteger(x) || !Number.isInteger(y) || x < 1 || y < 1) continue;
      amount = Math.floor(quantity / (x + y)) * y * price;
    } else continue;
    if (has(offer.maxDiscount) && Number(offer.maxDiscount) > 0) {
      amount = Math.min(amount, paise(offer.maxDiscount));
    }
    discount = Math.max(0, Math.min(original, amount));
    if (discount > 0) { selected = offer; break; }
  }
  return { quantity, categoryId: context.categoryId || null, rule, unitPrice: rupees(price), originalTotal: rupees(original),
    discount: rupees(discount), offerId: selected?.id || null, offerName: selected?.name || null,
    total: rupees(original - discount) };
}

module.exports = { calculateTicketPrice, eligible, weekday, timeMinutes };
