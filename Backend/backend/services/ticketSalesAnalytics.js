const round = n => Math.round((Number(n) || 0) * 100) / 100;

function bookingDay(b) {
  return String(b.showDate || b.confirmedAt || b.createdAt || '').slice(0, 10);
}
function bookingOffers(b) {
  return (b.pricingSnapshot?.quotes || []).filter(q => q.offerName).map(q => q.offerName);
}
function bookingCategories(b) {
  return (b.pricingSnapshot?.quotes || []).map(q => q.categoryId).filter(Boolean)
    .concat(Array.isArray(b.ticketCategory) ? b.ticketCategory : [b.ticketCategory || b.category].filter(Boolean));
}
function summarizeTicketSales(bookings, filters = {}, distributorOf = () => '') {
  const rows = bookings.filter(b => {
    if (!b) return false;
    const day = bookingDay(b);
    if (filters.from && day < filters.from || filters.to && day > filters.to) return false;
    if (filters.movie && String(b.movieTitle || b.movie || '').toLowerCase() !== filters.movie.toLowerCase()) return false;
    if (filters.distributor && distributorOf(b).toLowerCase() !== filters.distributor.toLowerCase()) return false;
    if (filters.screen && filters.screen !== 'ALL' && ![b.screenId, b.screenName, b.screen].includes(filters.screen)) return false;
    if (filters.showTime && filters.showTime !== 'ALL' && String(b.showtime || b.showTime || '').toLowerCase() !== filters.showTime.toLowerCase()) return false;
    if (filters.category && !bookingCategories(b).some(c => String(c).toLowerCase() === filters.category.toLowerCase())) return false;
    if (filters.offer && !bookingOffers(b).includes(filters.offer)) return false;
    if (filters.payment && String(b.paymentStatus || '').toLowerCase() !== filters.payment.toLowerCase()) return false;
    return true;
  });
  const totals = { tickets:0, offerTickets:0, regularTickets:0, gross:0, discounts:0, refunds:0, tax:0, net:0 };
  const breakdowns = { movie:{}, distributor:{}, day:{}, screen:{}, category:{}, offer:{} };
  for (const b of rows) {
    const status = String(b.status || '').toLowerCase();
    if (['failed','released','pending'].includes(status)) continue;
    if (['cancelled','refunded'].includes(status)) { totals.refunds += Number(b.refundAmount || b.totalAmount || 0); continue; }
    const quotes = b.pricingSnapshot?.quotes || [];
    const count = Array.isArray(b.seats) ? b.seats.length : 1;
    const gross = quotes.length ? quotes.reduce((n,q)=>n+Number(q.originalTotal || 0),0) : Number(b.ticketSubtotal || b.totalAmount || 0);
    const discount = quotes.length ? quotes.reduce((n,q)=>n+Number(q.discount || 0),0) : Number(b.discountAmount || 0);
    const offered = quotes.length ? quotes.filter(q=>q.offerName).reduce((n,q)=>n+Number(q.quantity || 0),0) : 0;
    totals.tickets += count; totals.offerTickets += offered; totals.regularTickets += count - offered;
    totals.gross += gross; totals.discounts += discount; totals.tax += Number(b.cgst || 0) + Number(b.sgst || 0);
    const keys = { movie:b.movieTitle || b.movie || 'Unknown', distributor:distributorOf(b) || 'Unknown',
      day:bookingDay(b), screen:b.screenName || b.screenId || 'Unknown' };
    for (const [kind, key] of Object.entries(keys)) {
      const entry = breakdowns[kind][key] ||= { tickets:0, gross:0, discount:0, net:0 };
      entry.tickets += count; entry.gross += gross; entry.discount += discount; entry.net += gross - discount;
    }
    for (const q of quotes) {
      for (const [kind,key] of [['category',q.categoryId || 'Unknown'],['offer',q.offerName || 'Regular']]) {
        const entry = breakdowns[kind][key] ||= { tickets:0, gross:0, discount:0, net:0 };
        entry.tickets += Number(q.quantity || 0); entry.gross += Number(q.originalTotal || 0);
        entry.discount += Number(q.discount || 0); entry.net += Number(q.total || 0);
      }
    }
  }
  totals.net = totals.gross - totals.discounts - totals.refunds;
  for (const key of Object.keys(totals)) totals[key] = round(totals[key]);
  return { totals, breakdowns };
}
module.exports = { summarizeTicketSales };
