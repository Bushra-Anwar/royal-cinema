// Requires mongodb-memory-server and playwright-core in RC_TEST_TOOLS.
// This runner always starts its own MongoDB and never uses the configured database.
const assert = require('node:assert/strict');
const path = require('node:path');
const net = require('node:net');
const { spawn } = require('node:child_process');
const { MongoClient } = require('mongodb');
const tools = process.env.RC_TEST_TOOLS;
if (!tools) throw Error('Set RC_TEST_TOOLS to the temporary test tools directory.');
const { MongoMemoryServer } = require(path.join(tools, 'node_modules/mongodb-memory-server'));
const { chromium } = require(path.join(tools, 'node_modules/playwright-core'));
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const port = () => new Promise((resolve, reject) => {
  const server = net.createServer();
  server.once('error', reject);
  server.listen(0, '127.0.0.1', () => { const p = server.address().port; server.close(() => resolve(p)); });
});

(async () => {
  let mongo, client, app, browser;
  try {
    mongo = await MongoMemoryServer.create({ binary: { version: '7.0.14' } });
    const uri = mongo.getUri();
    assert.match(uri, /^mongodb:\/\/127\.0\.0\.1:/);
    client = await MongoClient.connect(uri);
    const name = 'royal_booking_e2e';
    const db = client.db(name);
    const now = new Date();
    const date = [now.getFullYear(), String(now.getMonth()+1).padStart(2,'0'), String(now.getDate()).padStart(2,'0')].join('-');
    const screen = (id, number, count, category) => ({
      id, screenNumber:number, name:'Screen '+number, companyId:'e2e-company', branchId:'e2e-branch',
      branchName:'Test Cinema', technology:'Laser', status:'PUBLISHED', totalCapacity:count,
      layout:{rows:[{row:'A',category,blocks:{left:Array.from({length:count},(_,i)=>({
        seatNumber:i+1,seatLabel:'A'+(i+1),status:'AVAILABLE',price:240
      }))}}]}
    });
    const screens = [screen('e2e-s1',1,2,'GOLD'),screen('e2e-s2',2,3,'SILVER')];
    const shows = screens.map((s,i)=>({id:'e2e-show'+i,companyId:s.companyId,branchId:s.branchId,
      screenId:s.id,screenName:s.name,movieTitle:'Test Film',showDate:date,showTime:'3:00 PM',status:'ACTIVE'}));
    shows.push({...shows[0],id:'e2e-later',showTime:'6:15 PM'});
    await db.collection('cinema_screens').insertMany(screens.map(s=>({...s,_rcKey:s.id})));
    await db.collection('cinema_movie_schedules').insertMany(shows.map(s=>({...s,_rcKey:s.id})));
    await db.collection('erp_collections').insertOne({collection_key:'erp_records.json',payload:[{
      id:'e2e-film',type:'movies_catalog',companyId:'e2e-company',branchId:'e2e-branch',
      payload:{title:'Test Film',availabilityStatus:'NOW_PLAYING',durationMinutes:100}
    },{id:'e2e-plan',type:'pricing_plans',companyId:'e2e-company',branchId:'e2e-branch',
      payload:{name:'Test pricing',defaultPrice:240,offers:[{id:'e2e-offer',name:'Test offer',type:'percent',value:10}]}
    }]});
    const {hashPassword}=require('../backend/services/passwordService');
    const password='isolated-e2e-only';
    const {salt,hash}=await hashPassword(password);
    await db.collection('companies').insertOne({id:'e2e-company',_rcKey:'e2e-company',name:'Test Cinema',
      adminUsername:'e2e-admin',adminEmail:'e2e@example.test',adminSalt:salt,adminHash:hash,status:'active',
      subscription:{status:'Active',validTill:'2099-12-31'},
      branches:[{id:'e2e-branch',name:'Test Cinema',status:'active',screensCount:2}]});
    const p = await port();
    const origin = 'http://127.0.0.1:'+p;
    let output = '';
    app = spawn(process.execPath, ['Backend/server.cjs'], {cwd:process.cwd(),windowsHide:true,env:{
      ...process.env, NODE_ENV:'test', RC_DISABLE_DEMO_SEED:'true', MONGODB_URI:uri,
      MONGODB_DB_NAME:name, PORT:String(p), RC_DATA_DIR:path.join(require('node:os').tmpdir(),'royal-cinema-e2e-data')
    }});
    app.stdout.on('data',x=>{output+=x;});
    app.stderr.on('data',x=>{output+=x;});
    let ready = false;
    for(let i=0;i<90;i++){
      if(app.exitCode !== null) throw Error('App exited: '+output.slice(-1200));
      try { const r=await fetch(origin+'/api/public/movies'); if(r.ok){ready=true;break;} } catch {}
      await sleep(1000);
    }
    assert.ok(ready,'Local app did not start: '+output.slice(-1200));
    browser=await chromium.launch({executablePath:process.env.RC_TEST_BROWSER,headless:true});
    const page=await browser.newPage();
    const bookingResponses=[];
    page.on('response', response => {
      if (response.url().includes('/api/bookings/confirm') || response.url().includes('/api/public/ticket-quote')) {
        response.json().then(body=>bookingResponses.push({path:new URL(response.url()).pathname,status:response.status(),
          error:body.error,priceChanged:body.priceChanged,quote:body.quote?.total})).catch(()=>{});
      }
    });
    const request=page.context().request;
    const login=async()=>{
      const response=await request.post(origin+'/api/auth/login',{data:{identifier:'e2e-admin',password}});
      assert.equal((await response.json()).ok,true,'Isolated test login failed');
    };
    await page.route('**/*',route=>new URL(route.request().url()).origin===origin ? route.continue() : route.abort());
    await page.goto(origin+'/booking',{waitUntil:'domcontentloaded'});
    await page.waitForFunction(()=>typeof MOVIES!=='undefined' && MOVIES.some(m=>m.id==='e2e-film') &&
      activeScreen.id==='e2e-s1',null,{timeout:60000});
    await page.evaluate(()=>selectMovieForDetail('e2e-film'));
    const legacyCounts=await page.evaluate(()=>{
      const saved=activeScreen;
      const count=(id,name)=>{
        activeScreen={id,name};
        return getActiveSeatLayout().reduce((n,row)=>n+getRowSeatEntries(row).length,0);
      };
      const counts=[count('S1','Screen 1'),count('S2','Screen 2')];
      activeScreen=saved;
      return counts;
    });
    assert.deepEqual(legacyCounts,[324,92]);
    assert.deepEqual(await page.evaluate(()=>[cashPaise(831.9000000000001),cashPaise(831.90),cashPaise(831.89)]),[83190,83190,83189]);
    assert.equal(await page.locator('nav[aria-label="Main navigation"] a').filter({hasText:'Help & Support'}).count(),0);
    let delayedQuote = false;
    await page.route('**/api/public/ticket-quote', async route => {
      if (!delayedQuote) {
        delayedQuote = true;
        await sleep(5500);
        await route.abort().catch(()=>{});
      } else await route.continue();
    });
    const book = async screenId => {
      await page.evaluate(id=>{pickScreen(id);goToSeatsScreen();},screenId);
      assert.equal(await page.evaluate(()=>activeScreen.id),screenId);
      assert.equal(await page.evaluate(()=>getActiveSeatLayout()[0].customEntries.length),screenId==='e2e-s1'?2:3);
      const seat=page.locator('#seatMap2DContainer button[aria-label^="Seat A1 ·"]');
      await seat.waitFor();
      assert.equal(await seat.isDisabled(),false);
      await seat.click();
      assert.equal(await page.locator('#btnProceedToPay').isEnabled(),true,'Proceed must remain available while a quote loads');
      await page.locator('#btnProceedToPay').click({timeout:30000});
      await page.locator('#screen-payment.active').waitFor({timeout:30000});
      let total=await page.evaluate(()=>calculateInvoice().total);
      if (screenId==='e2e-s2') {
        assert.equal(await page.locator('#inputCashGiven').inputValue(),total.toFixed(2),'New checkout must show its own amount');
        assert.equal(await page.locator('#chkCashReceived').isChecked(),false,'Cash confirmation must reset');
      }
      const pricingDebug=await page.evaluate(()=>({quotes:pricingQuotes,key:pricingQuoteKey,current:pricingSelectionKey(),
        category:getSeatCategory('A'),pending:pricingQuotePending}));
      await page.locator('#inputCashGiven').fill((total + (screenId==='e2e-s1'?50:0)).toFixed(2));
      await page.locator('#chkCashReceived').check();
      await page.getByRole('button',{name:/Confirm Cash Received & Issue Ticket/i}).click();
      await page.waitForFunction(()=>document.getElementById('screen-ticket').classList.contains('active') ||
        (document.getElementById('screen-payment').classList.contains('active') && Object.keys(pricingQuotes).length > 0),null,{timeout:10000});
      if (!(await page.locator('#screen-ticket.active').count())) {
        total=await page.evaluate(()=>calculateInvoice().total);
        await page.locator('#inputCashGiven').fill((total + (screenId==='e2e-s1'?50:0)).toFixed(2));
        await page.locator('#chkCashReceived').check();
        await page.getByRole('button',{name:/Confirm Cash Received & Issue Ticket/i}).click();
      }
      try { await page.locator('#screen-ticket.active').waitFor({timeout:10000}); }
      catch(error) { throw Error('Ticket screen did not open. Booking responses: '+JSON.stringify(bookingResponses)+
        '; pricing: '+JSON.stringify(pricingDebug)+'; invoice: '+JSON.stringify(await page.evaluate(()=>calculateInvoice()))+'; '+error.message); }
      const record=await db.collection('bookings').findOne({screenId});
      assert.ok(record,'Booking missing from MongoDB');
      assert.deepEqual(record.seats,['A1']);
      assert.equal(record.showDate,date);
      assert.equal(record.showtime,'3:00 PM');
      assert.equal(record.totalAmount,total);
      assert.equal(record.pricingSnapshot.quotes[0].offerName,'Test offer');
      assert.equal(record.pricingSnapshot.ticketTotal,216);
      return record;
    };
    const first=await book('e2e-s1');
    await page.evaluate(()=>selectMovieForDetail('e2e-film'));
    const second=await book('e2e-s2');
    assert.notEqual(first.bookingReference,second.bookingReference);
    assert.equal(await db.collection('bookings').countDocuments({}),2);
    const duplicate=await fetch(origin+'/api/bookings/confirm',{method:'POST',headers:{'content-type':'application/json'},
      body:JSON.stringify({...first,bookingReference:'e2e-duplicate'})});
    assert.equal(duplicate.status,409);
    await page.reload({waitUntil:'domcontentloaded'});
    await page.waitForFunction(()=>typeof MOVIES!=='undefined' && MOVIES.some(m=>m.id==='e2e-film'),null,{timeout:60000});
    const publicData=await (await fetch(origin+'/api/public/cinema-screens')).json();
    assert.deepEqual(publicData.schedules.find(s=>s.screenId==='e2e-s1').bookedSeats,['A1']);
    assert.deepEqual(publicData.schedules.find(s=>s.screenId==='e2e-s2').bookedSeats,['A1']);
    assert.deepEqual(publicData.schedules.find(s=>s.id==='e2e-later').bookedSeats,[]);
    await login();
    let history=await (await request.get(origin+'/api/bookings')).json();
    assert.equal(history.bookings.filter(b=>b.companyId==='e2e-company').length,2);
    await page.context().clearCookies();
    await login();
    history=await (await request.get(origin+'/api/bookings')).json();
    assert.equal(history.bookings.filter(b=>b.companyId==='e2e-company').length,2);
    const pos=await (await request.get(origin+'/api/boxoffice/bootstrap')).json();
    assert.deepEqual(pos.bookings.filter(b=>b.companyId==='e2e-company').map(b=>b.screenId).sort(),['e2e-s1','e2e-s2']);
    const report=await (await request.get(origin+'/api/movies-erp/bootstrap')).json();
    assert.equal(report.movieReportRows.reduce((n,r)=>n+r.tickets,0),2);
    assert.deepEqual(report.movieReportRows.map(r=>r.screenId).sort(),['e2e-s1','e2e-s2']);
    assert.ok(report.movieReportRows.every(r=>r.showtime==='3:00 PM'));
    const dcrPage=page;
    await dcrPage.goto(origin+'/dcr-report.html',{waitUntil:'domcontentloaded'});
    await dcrPage.locator('#dcrSheet .dcr-top').waitFor({timeout:30000});
    assert.match(await dcrPage.locator('#dcrSheet').innerText(),/Test Film/);
    const cancelled=await request.post(origin+'/api/bookings/cancel',{data:{bookingRef:first.bookingReference,reason:'E2E test'}});
    assert.equal((await cancelled.json()).ok,true,'Cancellation failed');
    const after=await (await request.get(origin+'/api/public/cinema-screens')).json();
    assert.deepEqual(after.schedules.find(s=>s.screenId==='e2e-s1').bookedSeats,[]);
    assert.deepEqual(after.schedules.find(s=>s.screenId==='e2e-s2').bookedSeats,['A1']);
    console.log('PASS: both browser bookings, MongoDB persistence, duplicate rejection, refresh, login, history, POS, report and cancellation');
  } finally {
    if(browser) await browser.close();
    if(app) app.kill();
    if(client) await client.close();
    if(mongo) await mongo.stop();
  }
})().catch(error=>{console.error(error.stack);process.exitCode=1;});
