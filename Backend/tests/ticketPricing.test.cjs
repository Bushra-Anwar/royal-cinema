const test = require('node:test');
const assert = require('node:assert/strict');
const { calculateTicketPrice: quote } = require('../backend/services/ticketPricingEngine');
const { summarizeTicketSales } = require('../backend/services/ticketSalesAnalytics');
const base = { date:'2026-12-23', time:'15:00', quantity:2, categoryId:'REGULAR',
  screenId:'S2', movieId:'M1', showId:'SHOW1' };
const plan = { defaultPrice:150, weekdayPrice:150, weekendPrice:180, dayPrices:{3:120},
  screenPrices:{S2:{REGULAR:170}}, moviePrices:{M1:{REGULAR:200}} };

test('weekday, weekend and movie precedence', () => {
  assert.equal(quote(plan, base).unitPrice, 200);
  assert.equal(quote({...plan, moviePrices:{}}, base).unitPrice, 120);
  assert.equal(quote({...plan, moviePrices:{}}, {...base,date:'2026-12-26'}).unitPrice, 180);
});
test('scheduled offers, priority, quantity and coupon', () => {
  const offers = [
    {id:'a',name:'Wednesday',type:'fixed_price',value:99,weekdays:[3],priority:2},
    {id:'b',name:'Coupon',type:'percent',value:20,code:'SAVE',priority:3},
    {id:'c',name:'Expired',type:'percent',value:90,endDate:'2026-12-01',priority:9}
  ];
  assert.equal(quote(plan, base, offers).total, 198);
  assert.equal(quote(plan, {...base,coupon:'save'}, offers).total, 320);
  assert.equal(quote(plan, {...base,quantity:1}, [{id:'g',name:'Group',type:'group_price',value:100,minTickets:4}]).discount, 0);
});
test('discount types and usage limits', () => {
  assert.equal(quote({defaultPrice:150}, {...base,quantity:4}, [{id:'g',name:'Family',type:'group_price',value:500,minTickets:4}]).total, 500);
  assert.equal(quote({defaultPrice:150}, {...base,quantity:3}, [{id:'b',name:'Three',type:'buy_x_get_y',value:1,buy:2,get:1}]).total, 300);
  assert.equal(quote(plan, base, [{id:'x',name:'Limited',type:'fixed_amount',value:50,maxUsage:1,usage:1}]).discount, 0);
});
test('invalid dates and missing prices are rejected', () => {
  assert.throws(()=>quote(plan, {...base,date:'2026-02-31'}));
  assert.throws(()=>quote({}, base));
});
test('sales summaries use stored snapshots and filter date ranges', () => {
  const bookings = [{showDate:base.date, movieTitle:'Film', status:'confirmed', seats:['A1','A2'],
    pricingSnapshot:{quotes:[{categoryId:'REGULAR',quantity:2,originalTotal:300,discount:60,total:240,offerName:'Wednesday'}]}}];
  const result = summarizeTicketSales(bookings,{from:'2026-12-22',to:'2026-12-24',offer:'Wednesday'});
  assert.equal(result.totals.net, 240);
  assert.equal(result.totals.offerTickets, 2);
  assert.equal(summarizeTicketSales(bookings,{from:'2026-12-24'}).totals.tickets, 0);
});
