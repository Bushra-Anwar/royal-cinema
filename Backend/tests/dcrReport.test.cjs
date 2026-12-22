const test = require('node:test');
const assert = require('node:assert/strict');
const db = require('../backend/database/db');
const report = require('../backend/services/dcrReportService');

test('DCR and food reports include recorded sales on the correct screen and show', () => {
  const original = { ...db };
  const common = { companyId: 'c1', branchId: 'b1', showDate: '2026-12-19', status: 'confirmed' };
  try {
    Object.assign(db, {
      getCompanies: () => [{ id:'c1', name:'Cinema', branches:[{id:'b1',name:'Main'}] }],
      getCinemaScreens: () => [{id:'s1',name:'Screen 1'},{id:'s2',name:'Screen 2'}],
      getMovieSchedules: () => [], readJson: () => [],
      getBookings: () => [
        {...common,bookingReference:'r1',screenId:'s1',screenName:'Screen 1',showtime:'3:00 PM',movieTitle:'Film',seats:['A1'],totalAmount:300,foodTotal:60,foodItems:[{name:'Popcorn',quantity:1,price:60}],paymentStatus:'PAID',paymentMethod:'CASH',confirmedAt:'2026-12-19T10:00:00Z'},
        {...common,bookingReference:'r2',screenId:'s2',screenName:'Screen 2',showtime:'3:30 PM',movieTitle:'Film',seats:['A1'],totalAmount:240,paymentStatus:'PAID'},
        {...common,bookingReference:'r3',screenId:'s1',screenName:'Screen 1',showtime:'3:00 PM',showDate:'2026-12-20',movieTitle:'Film',seats:['A2'],totalAmount:240}
      ],
      getFoodOrders: () => [{id:'f1',companyId:'c1',branchId:'b1',paymentStatus:'PAID',totalAmount:100,createdAt:'2026-12-19T10:00:00Z',source:'COUNTER_POS'}]
    });
    const dcr = report.buildDistributorCollectionReport({companyId:'c1',branchId:'b1',date:'2026-12-19',includeAnalytics:false}).report;
    assert.equal(dcr.todaysTotal.totalSold,2);
    assert.equal(dcr.todaysTotal.grossReceipts,480);
    assert.equal(dcr.shows.find(s=>s.screenName==='Screen 1' && s.showTime==='3:00 PM').totals.totalSold,1);
    assert.equal(dcr.shows.find(s=>s.screenName==='Screen 2' && s.showTime==='3:30 PM').totals.totalSold,1);
    const food = report.buildFoodSalesReport({companyId:'c1',branchId:'b1',fromDate:'2026-12-19',toDate:'2026-12-19'});
    assert.equal(food.orders.length,2);
    assert.equal(food.orders.reduce((sum,o)=>sum+o.grandTotal,0),160);
  } finally { Object.assign(db,original); }
});
