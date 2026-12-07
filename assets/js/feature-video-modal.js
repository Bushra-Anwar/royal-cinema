/**
 * Realistic Web-App Capture Interactive Feature Showcase
 * Renders genuine miniature Royal Cinema web-app screens (sidebar, topbar,
 * seat matrix, F&B POS + KDS, Command Center Z-Report, GSTR-1, RBAC, Multi-Branch)
 * with a realistic pointer cursor clicking through each step.
 */
(function (global) {
  'use strict';

  function buildSeatScene(opts) {
    const picked = new Set(opts.picked || []);
    const sold = new Set(opts.sold || ['A2', 'A3', 'C4']);
    const confirmed = Boolean(opts.confirmed);
    const seats = ['A1','A2','A3','A4','A5','A6','B1','B2','B3','B4','B5','B6','C1','C2','C3','C4','C5','C6'];
    const seatHtml = seats.map(s => {
      let cls = '';
      if (picked.has(s)) cls = confirmed ? 'is-confirmed' : 'is-picked';
      else if (sold.has(s)) cls = 'is-sold';
      return `<div class="fvm-seat ${cls}">${s}</div>`;
    }).join('');

    return `
      <div class="fvm-app-sidebar">
        <div class="fvm-app-brand"><span class="fvm-app-logo">R</span>Royal Cinema</div>
        <div class="fvm-nav-item ${opts.nav === 'screens' ? 'is-active' : ''}">Screens &amp; Layout</div>
        <div class="fvm-nav-item ${opts.nav === 'pos' ? 'is-active' : ''}">Box Office POS</div>
        <div class="fvm-nav-item ${opts.nav === 'online' ? 'is-active' : ''}">Online Booking</div>
        <div class="fvm-nav-item">My Bookings</div>
      </div>
      <div class="fvm-app-main">
        <div class="fvm-app-topbar">
          <div class="fvm-app-heading">${opts.heading}</div>
          <span class="fvm-app-pill">${opts.pill}</span>
        </div>
        <div class="fvm-split-layout">
          <div class="fvm-panel">
            <div class="fvm-panel-title">${opts.gridTitle}</div>
            <div class="fvm-screen-arc"></div>
            <div class="fvm-seat-grid">${seatHtml}</div>
          </div>
          <div class="fvm-panel">
            <div class="fvm-panel-title">${opts.summaryTitle}</div>
            <div style="font-size:11.5px;color:#334155;line-height:1.55;">
              <div><strong>Show:</strong> ${opts.showInfo}</div>
              <div><strong>Seats:</strong> ${opts.seatsLabel}</div>
              <div><strong>Amount:</strong> ${opts.amountLabel}</div>
            </div>
            <div class="fvm-app-btn ${opts.btnClass || ''}">${opts.btnText}</div>
            ${opts.receipt ? `<div class="fvm-receipt-box">${opts.receipt}</div>` : ''}
          </div>
        </div>
      </div>
    `;
  }

  function buildFoodScene(opts) {
    const items = [
      { id: 'pop', name: 'Caramel Popcorn', price: '₹220', stock: opts.lowStock ? '12 left' : '48 in stock' },
      { id: 'nac', name: 'Cheese Nachos', price: '₹180', stock: '35 in stock' },
      { id: 'cok', name: 'Cold Drink (L)', price: '₹120', stock: '60 in stock' },
      { id: 'sam', name: 'Samosa Combo', price: '₹150', stock: '28 in stock' }
    ];
    const picked = new Set(opts.picked || []);
    const menuHtml = items.map(it => `
      <div class="fvm-menu-item ${picked.has(it.id) ? 'is-picked' : ''}">
        <div style="font-weight:700;color:#0f172a;">${it.name}</div>
        <div style="color:#ea580c;font-weight:800;margin-top:2px;">${it.price}</div>
        <div style="font-size:9.5px;color:#64748b;">${it.stock}</div>
      </div>
    `).join('');

    return `
      <div class="fvm-app-sidebar">
        <div class="fvm-app-brand"><span class="fvm-app-logo">R</span>F&amp;B Counter</div>
        <div class="fvm-nav-item ${opts.nav === 'menu' ? 'is-active' : ''}">Concession POS</div>
        <div class="fvm-nav-item ${opts.nav === 'kds' ? 'is-active' : ''}">Kitchen (KDS)</div>
        <div class="fvm-nav-item ${opts.nav === 'stock' ? 'is-active' : ''}">Menu &amp; Stock</div>
      </div>
      <div class="fvm-app-main">
        <div class="fvm-app-topbar">
          <div class="fvm-app-heading">${opts.heading}</div>
          <span class="fvm-app-pill">${opts.pill}</span>
        </div>
        <div class="fvm-split-layout">
          <div class="fvm-panel">
            <div class="fvm-panel-title">Live Branch Concession Menu</div>
            <div class="fvm-menu-grid">${menuHtml}</div>
          </div>
          <div class="fvm-panel">
            <div class="fvm-panel-title">${opts.rightTitle}</div>
            <div style="font-size:11.5px;color:#334155;line-height:1.55;">
              <div><strong>Order:</strong> ${opts.orderLine}</div>
              <div><strong>GST (5%):</strong> ${opts.gstLine}</div>
              <div><strong>Total:</strong> ${opts.totalLine}</div>
            </div>
            <div class="fvm-app-btn ${opts.btnClass || ''}">${opts.btnText}</div>
            ${opts.receipt ? `<div class="fvm-receipt-box">${opts.receipt}</div>` : ''}
          </div>
        </div>
      </div>
    `;
  }

  function buildDashboardScene(opts) {
    const rowsHtml = (opts.rows || []).map(r => `
      <tr class="${r.spotlight ? 'is-spotlight' : ''}">
        <td><strong>${r.c1}</strong></td>
        <td>${r.c2}</td>
        <td><span style="font-weight:700;color:${r.ok ? '#15803d' : '#c2410c'};">${r.c3}</span></td>
      </tr>
    `).join('');

    return `
      <div class="fvm-app-sidebar">
        <div class="fvm-app-brand"><span class="fvm-app-logo">R</span>Command ERP</div>
        <div class="fvm-nav-item ${opts.nav === 'zrep' ? 'is-active' : ''}">Live Z-Report</div>
        <div class="fvm-nav-item ${opts.nav === 'gst' ? 'is-active' : ''}">GST &amp; Invoices</div>
        <div class="fvm-nav-item ${opts.nav === 'branch' ? 'is-active' : ''}">Multi-Branch</div>
        <div class="fvm-nav-item ${opts.nav === 'rbac' ? 'is-active' : ''}">Staff &amp; CRM</div>
      </div>
      <div class="fvm-app-main">
        <div class="fvm-app-topbar">
          <div class="fvm-app-heading">${opts.heading}</div>
          <span class="fvm-app-pill">${opts.pill}</span>
        </div>
        <div class="fvm-panel">
          <div class="fvm-panel-title">${opts.tableTitle}</div>
          <table class="fvm-mini-table">
            <thead><tr><th>${opts.h1}</th><th>${opts.h2}</th><th>${opts.h3}</th></tr></thead>
            <tbody>${rowsHtml}</tbody>
          </table>
          <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;margin-top:8px;">
            <div style="font-size:11px;color:#475569;">${opts.footerNote}</div>
            <div class="fvm-app-btn ${opts.btnClass || ''}" style="width:auto;margin-top:0;padding:7px 12px;">${opts.btnText}</div>
          </div>
          ${opts.receipt ? `<div class="fvm-receipt-box">${opts.receipt}</div>` : ''}
        </div>
      </div>
    `;
  }

  const FEATURES = {
    ticket_booking: {
      id: 'ticket_booking',
      title: 'Ticket Booking Management',
      description: 'See how a cashier or operator picks live seats, locks them atomically, and issues a pass.',
      routeLabel: 'https://royalcinema.in/workspaces/box-office',
      steps: [
        {
          label: 'Pick Show & Seats',
          caption: 'User opens Audi 1 (19:30) and clicks open seats B3 & B4 on the interactive seat grid.',
          cursor: { x: '44%', y: '56%' },
          render: () => buildSeatScene({
            nav: 'pos', heading: 'Audi 1 · 19:30 Show', pill: 'LIVE SEAT MATRIX',
            gridTitle: 'Select Seats (Screen Front)', picked: ['B3', 'B4'],
            summaryTitle: 'Booking Summary', showInfo: 'Audi 1 · 19:30',
            seatsLabel: 'B3, B4 (2 Gold)', amountLabel: '₹500.00',
            btnText: 'Confirm & Lock Seats', btnClass: ''
          })
        },
        {
          label: 'Confirm Payment',
          caption: 'User clicks "Confirm & Lock Seats" — seats lock in MongoDB to prevent double booking.',
          cursor: { x: '78%', y: '68%' },
          render: () => buildSeatScene({
            nav: 'pos', heading: 'Audi 1 · 19:30 Show', pill: 'SEATS LOCKED',
            gridTitle: 'Select Seats (Screen Front)', picked: ['B3', 'B4'],
            summaryTitle: 'Checkout · Cash / UPI', showInfo: 'Audi 1 · 19:30',
            seatsLabel: 'B3, B4 (Locked)', amountLabel: '₹500.00 (Paid)',
            btnText: 'Processing Booking...', btnClass: 'is-spotlight'
          })
        },
        {
          label: 'Pass Issued',
          caption: 'Booking confirmed! Seats turn green and the 80mm thermal slip + QR pass is ready.',
          cursor: { x: '78%', y: '82%' },
          render: () => buildSeatScene({
            nav: 'pos', heading: 'Audi 1 · 19:30 Show', pill: 'CONFIRMED ✓',
            gridTitle: 'Live Occupancy Updated', picked: ['B3', 'B4'], confirmed: true,
            summaryTitle: 'Admission Issued', showInfo: 'Audi 1 · 19:30',
            seatsLabel: 'B3, B4 (Confirmed)', amountLabel: '₹500.00 Paid',
            btnText: 'Print 80mm Pass ✓', btnClass: 'is-done',
            receipt: '✓ Ref #RC-84920 saved · QR Pass Ready'
          })
        }
      ]
    },
    online_booking: {
      id: 'online_booking',
      title: 'Online Ticket Booking',
      description: 'Watch how a moviegoer selects seats on web/mobile, pays via UPI, and gets a QR pass.',
      routeLabel: 'https://royalcinema.in/booking',
      steps: [
        {
          label: 'Select Seats Online',
          caption: 'Customer opens the cinema booking page and taps seats C2 & C3.',
          cursor: { x: '38%', y: '70%' },
          render: () => buildSeatScene({
            nav: 'online', heading: 'Book Tickets Online', pill: 'PUBLISHED SHOW',
            gridTitle: 'Pick Your Seats', picked: ['C2', 'C3'],
            summaryTitle: 'Your Cart', showInfo: '19:30 · Hindi 2D',
            seatsLabel: 'C2, C3 (2 Seats)', amountLabel: '₹500.00',
            btnText: 'Pay ₹500 via UPI'
          })
        },
        {
          label: 'UPI Verification',
          caption: 'Customer clicks "Pay ₹500 via UPI" — server verifies Razorpay HMAC signature.',
          cursor: { x: '78%', y: '68%' },
          render: () => buildSeatScene({
            nav: 'online', heading: 'Book Tickets Online', pill: 'VERIFYING UPI',
            gridTitle: 'Seats Reserved', picked: ['C2', 'C3'],
            summaryTitle: 'Razorpay Secure Pay', showInfo: '19:30 · Hindi 2D',
            seatsLabel: 'C2, C3 (Locked)', amountLabel: '₹500.00',
            btnText: 'Verifying Signature...', btnClass: 'is-spotlight'
          })
        },
        {
          label: 'QR Entry Pass',
          caption: 'Ticket confirmed! Customer receives a scannable QR entry pass immediately.',
          cursor: { x: '78%', y: '82%' },
          render: () => buildSeatScene({
            nav: 'online', heading: 'My Ticket Pass', pill: 'QR READY ✓',
            gridTitle: 'Seats Confirmed', picked: ['C2', 'C3'], confirmed: true,
            summaryTitle: 'Digital Entry Pass', showInfo: '19:30 · Hindi 2D',
            seatsLabel: 'C2, C3', amountLabel: '₹500.00 Paid',
            btnText: 'Download QR Pass ✓', btnClass: 'is-done',
            receipt: '✓ Scannable QR Pass active for Gate Entry'
          })
        }
      ]
    },
    counter_pos: {
      id: 'counter_pos',
      title: 'Counter POS (Box Office)',
      description: 'Fast cashier terminal workflow: select walk-in seats, compute cash change, and print.',
      routeLabel: 'https://royalcinema.in/workspaces/box-office',
      steps: [
        {
          label: 'Walk-in Seat Tap',
          caption: 'Box office cashier taps A4 & A5 for a walk-in patron.',
          cursor: { x: '48%', y: '44%' },
          render: () => buildSeatScene({
            nav: 'pos', heading: 'Counter #01 · Walk-in POS', pill: 'CASHIER ACTIVE',
            gridTitle: 'Quick Seat Grid', picked: ['A4', 'A5'],
            summaryTitle: 'Cash Tender', showInfo: 'Audi 1 · 19:30',
            seatsLabel: 'A4, A5 (₹500)', amountLabel: 'Tendered: ₹1,000',
            btnText: 'Calculate Change'
          })
        },
        {
          label: 'Tender & Print',
          caption: 'Cashier clicks "Collect ₹500 (Change ₹500)" — zero manual math errors.',
          cursor: { x: '78%', y: '68%' },
          render: () => buildSeatScene({
            nav: 'pos', heading: 'Counter #01 · Walk-in POS', pill: 'CHANGE: ₹500',
            gridTitle: 'Quick Seat Grid', picked: ['A4', 'A5'],
            summaryTitle: 'Cash Tender', showInfo: 'Audi 1 · 19:30',
            seatsLabel: 'A4, A5 (₹500)', amountLabel: 'Return Change: ₹500',
            btnText: 'Collect & Print 80mm', btnClass: 'is-spotlight'
          })
        },
        {
          label: 'Slip Printed & Synced',
          caption: '80mm thermal slip prints and ₹500 Cash updates the live Z-Report till.',
          cursor: { x: '78%', y: '82%' },
          render: () => buildSeatScene({
            nav: 'pos', heading: 'Counter #01 · Walk-in POS', pill: 'SYNCED ✓',
            gridTitle: 'Quick Seat Grid', picked: ['A4', 'A5'], confirmed: true,
            summaryTitle: 'Shift Till Updated', showInfo: 'Audi 1 · 19:30',
            seatsLabel: 'A4, A5 Confirmed', amountLabel: '+₹500 Cash Till',
            btnText: '80mm Slip Printed ✓', btnClass: 'is-done',
            receipt: '✓ Cash Till +₹500 · Z-Report Updated'
          })
        }
      ]
    },
    fnb_pos: {
      id: 'fnb_pos',
      title: 'Food & Beverage POS',
      description: 'Cashier adds snacks, dispatches KOT to Kitchen Display, and verifies pickup PIN.',
      routeLabel: 'https://royalcinema.in/workspaces/food-pos',
      steps: [
        {
          label: 'Tap Concession Items',
          caption: 'Food staff taps Caramel Popcorn (₹220) and Cold Drink (₹120) on the POS grid.',
          cursor: { x: '36%', y: '45%' },
          render: () => buildFoodScene({
            nav: 'menu', heading: 'Concession Counter #01', pill: 'WALK-IN POS',
            picked: ['pop', 'cok'], rightTitle: 'Current Bill',
            orderLine: 'Popcorn + Cold Drink', gstLine: '₹17.00 (5% GST)', totalLine: '₹357.00',
            btnText: 'Charge UPI & Send KOT'
          })
        },
        {
          label: 'Dispatch KOT to KDS',
          caption: 'Staff clicks "Charge UPI & Send KOT" — order saves to MongoDB & appears on Kitchen screen.',
          cursor: { x: '78%', y: '68%' },
          render: () => buildFoodScene({
            nav: 'kds', heading: 'Kitchen Display (KDS)', pill: 'KOT-4082 · PREPARING',
            picked: ['pop', 'cok'], rightTitle: 'Active Kitchen Ticket',
            orderLine: 'KOT-4082 · Counter Pickup', gstLine: 'Paid via UPI', totalLine: 'Pickup PIN: 7391',
            btnText: 'Verify Pickup PIN (7391)', btnClass: 'is-spotlight'
          })
        },
        {
          label: 'Handover Verified',
          caption: 'Customer shows PIN 7391 — staff completes handover and F&B revenue syncs to Z-Report.',
          cursor: { x: '78%', y: '82%' },
          render: () => buildFoodScene({
            nav: 'kds', heading: 'Kitchen Display (KDS)', pill: 'DELIVERED ✓',
            picked: ['pop', 'cok'], rightTitle: 'Order Completed',
            orderLine: 'KOT-4082 Handed Over', gstLine: 'e-Invoice Generated', totalLine: '+₹357.00 Synced',
            btnText: 'Completed ✓', btnClass: 'is-done',
            receipt: '✓ PIN 7391 Verified · Added to Z-Report'
          })
        }
      ]
    },
    pre_food_booking: {
      id: 'pre_food_booking',
      title: 'Pre-Food Booking',
      description: 'Patron scans Seat QR, pre-orders combos, and collects with a 4-digit pickup PIN.',
      routeLabel: 'https://royalcinema.in/food-menu?seat=G4',
      steps: [
        {
          label: 'Scan Seat QR',
          caption: 'Patron scans QR on Seat G4 and taps Cheese Nachos & Cold Drink on their phone.',
          cursor: { x: '48%', y: '45%' },
          render: () => buildFoodScene({
            nav: 'menu', heading: 'Seat G4 · Express Ordering', pill: 'SEAT VERIFIED ✓',
            picked: ['nac', 'cok'], rightTitle: 'Pre-Order Cart',
            orderLine: 'Nachos + Cold Drink', gstLine: '₹15.00 (5% GST)', totalLine: '₹315.00',
            btnText: 'Pay ₹315 Online'
          })
        },
        {
          label: 'Online Payment',
          caption: 'Patron completes Razorpay checkout — KOT automatically queues for intermission.',
          cursor: { x: '78%', y: '68%' },
          render: () => buildFoodScene({
            nav: 'kds', heading: 'Seat G4 · Order Queued', pill: 'PREPARING',
            picked: ['nac', 'cok'], rightTitle: 'Live Order Tracker',
            orderLine: 'Preparing for Seat G4', gstLine: 'Payment Verified ✓', totalLine: 'Your PIN: 4829',
            btnText: 'Ready for Pickup', btnClass: 'is-spotlight'
          })
        },
        {
          label: 'Express Pickup',
          caption: 'Order ready! Patron skips the queue using Pickup PIN 4829.',
          cursor: { x: '78%', y: '82%' },
          render: () => buildFoodScene({
            nav: 'kds', heading: 'Express Counter Pickup', pill: 'READY ✓',
            picked: ['nac', 'cok'], rightTitle: 'Pickup Pass',
            orderLine: 'Cheese Nachos + Cold Drink', gstLine: 'Paid ₹315', totalLine: 'PIN: 4829',
            btnText: 'Picked Up ✓', btnClass: 'is-done',
            receipt: '✓ Zero Queue Wait · +35% Higher F&B Spend'
          })
        }
      ]
    },
    screen_management: {
      id: 'screen_management',
      title: 'Screen & Show Management',
      description: 'Create an auditorium, publish its seat layout, and schedule daily showtimes.',
      routeLabel: 'https://royalcinema.in/client-portal',
      steps: [
        {
          label: 'Publish Screen Layout',
          caption: 'Manager designs rows A–C and clicks "Publish Layout" so customers can book.',
          cursor: { x: '78%', y: '68%' },
          render: () => buildSeatScene({
            nav: 'screens', heading: 'Screen Builder · Audi 1', pill: 'READY TO PUBLISH',
            gridTitle: 'Configured Seat Matrix', picked: ['A1', 'A2', 'B1', 'B2'],
            summaryTitle: 'Screen Details', showInfo: '4K Laser · Dolby Atmos',
            seatsLabel: '18 Configured Seats', amountLabel: 'Gold ₹250 · VIP ₹450',
            btnText: 'Publish Screen Layout', btnClass: 'is-spotlight'
          })
        },
        {
          label: 'Schedule Showtime',
          caption: 'Manager schedules 19:30 Evening Show on the newly published screen.',
          cursor: { x: '56%', y: '56%' },
          render: () => buildDashboardScene({
            nav: 'zrep', heading: 'Daily Show Scheduler', pill: 'SCREEN PUBLISHED ✓',
            tableTitle: 'Audi 1 Showtimes', h1: 'Showtime', h2: 'Movie & Format', h3: 'Status',
            rows: [
              { c1: '14:15 Matinee', c2: 'Hindi · 2D', c3: 'Scheduled', ok: true },
              { c1: '19:30 Evening', c2: 'Hindi · Dolby Atmos', c3: 'Publishing...', ok: false, spotlight: true }
            ],
            footerNote: 'Synced to Box Office & Customer Web App', btnText: 'Save Schedule', btnClass: 'is-spotlight'
          })
        },
        {
          label: 'Live on All Portals',
          caption: 'Showtime is immediately live across Box Office POS and Customer Online Booking.',
          cursor: { x: '78%', y: '75%' },
          render: () => buildDashboardScene({
            nav: 'zrep', heading: 'Daily Show Scheduler', pill: 'LIVE ON WEB ✓',
            tableTitle: 'Audi 1 Showtimes', h1: 'Showtime', h2: 'Movie & Format', h3: 'Status',
            rows: [
              { c1: '14:15 Matinee', c2: 'Hindi · 2D', c3: 'Live ✓', ok: true },
              { c1: '19:30 Evening', c2: 'Hindi · Dolby Atmos', c3: 'Live ✓', ok: true, spotlight: true }
            ],
            footerNote: 'Bookings open for patrons & cashiers', btnText: 'Published ✓', btnClass: 'is-done',
            receipt: '✓ Screen & Shows Live on Customer Portal'
          })
        }
      ]
    },
    staff_rbac: {
      id: 'staff_rbac',
      title: 'Staff & Role Management (RBAC)',
      description: 'Create Ticket/Food staff accounts and enforce strict role & tenant isolation.',
      routeLabel: 'https://royalcinema.in/erp · Staff & RBAC',
      steps: [
        {
          label: 'Add Staff Account',
          caption: 'Owner creates dedicated Box Office and Food Staff logins from the ERP portal.',
          cursor: { x: '45%', y: '48%' },
          render: () => buildDashboardScene({
            nav: 'rbac', heading: 'Staff & Role Access', pill: 'TENANT SCOPED',
            tableTitle: 'Branch Operators', h1: 'Operator', h2: 'Role', h3: 'Permissions',
            rows: [
              { c1: 'Ticket Cashier #1', c2: 'TICKET_STAFF', c3: 'Box Office Only', ok: true, spotlight: true },
              { c1: 'Food Staff #1', c2: 'FOOD_PROVIDER', c3: 'F&B + KDS Only', ok: true }
            ],
            footerNote: 'Isolated to Ahmedabad Main Branch', btnText: '+ Add Staff User', btnClass: 'is-spotlight'
          })
        },
        {
          label: 'Enforce Role Guard',
          caption: 'Server blocks Food Staff from financial ledgers (403) and enforces rate limiting.',
          cursor: { x: '52%', y: '58%' },
          render: () => buildDashboardScene({
            nav: 'rbac', heading: 'RBAC & Security Guard', pill: 'JWT + RATE LIMIT',
            tableTitle: 'Active Security Checks', h1: 'Control', h2: 'Scope', h3: 'Status',
            rows: [
              { c1: 'Role Isolation', c2: 'Admin vs Counter Staff', c3: 'Enforced (403)', ok: true, spotlight: true },
              { c1: 'API Throttling', c2: '20 Auth / 180 API rpm', c3: 'Active ✓', ok: true }
            ],
            footerNote: 'Zero cross-tenant or privilege leaks', btnText: 'Test Logout Revoke', btnClass: 'is-spotlight'
          })
        },
        {
          label: 'Logout Invalidates Token',
          caption: 'Logging out revokes the JWT hash in MongoDB so old tokens return 401 immediately.',
          cursor: { x: '78%', y: '75%' },
          render: () => buildDashboardScene({
            nav: 'rbac', heading: 'Session Security', pill: '5/5 AUDIT PASS ✓',
            tableTitle: 'Verified Controls', h1: 'Check', h2: 'Implementation', h3: 'Result',
            rows: [
              { c1: 'Logout Revocation', c2: 'MongoDB revoked_tokens', c3: '401 Blocked ✓', ok: true, spotlight: true },
              { c1: 'Audit Trail', c2: 'All staff actions logged', c3: 'Traceable ✓', ok: true }
            ],
            footerNote: 'Enterprise security verified live', btnText: 'Secure ✓', btnClass: 'is-done',
            receipt: '✓ RBAC + Persistent Logout Revocation Active'
          })
        }
      ]
    },
    customer_crm: {
      id: 'customer_crm',
      title: 'Customer Management (CRM)',
      description: 'Search bookings by phone, reprint passes, or cancel/refund with automatic seat release.',
      routeLabel: 'https://royalcinema.in/erp · Bookings & Refunds',
      steps: [
        {
          label: 'Lookup Booking',
          caption: 'Manager searches patron mobile number to view confirmed seats and payment.',
          cursor: { x: '45%', y: '48%' },
          render: () => buildDashboardScene({
            nav: 'rbac', heading: 'Patron Bookings CRM', pill: 'SEARCH BY MOBILE',
            tableTitle: 'Matching Bookings', h1: 'Ref & Patron', h2: 'Seats & Amount', h3: 'Status',
            rows: [
              { c1: 'RC-84920 · +91 98765...', c2: 'B3, B4 · ₹500', c3: 'CONFIRMED', ok: true, spotlight: true }
            ],
            footerNote: '1-Click Reprint Pass or Cancel/Refund', btnText: 'Cancel & Refund', btnClass: 'is-spotlight'
          })
        },
        {
          label: 'Cancel & Release Seats',
          caption: 'Manager clicks "Cancel & Refund" — booking marks CANCELLED and seats B3, B4 reopen.',
          cursor: { x: '78%', y: '70%' },
          render: () => buildDashboardScene({
            nav: 'rbac', heading: 'Refund & Seat Release', pill: 'PROCESSING REFUND',
            tableTitle: 'Matching Bookings', h1: 'Ref & Patron', h2: 'Seats & Amount', h3: 'Status',
            rows: [
              { c1: 'RC-84920 · +91 98765...', c2: 'B3, B4 · Refund ₹500', c3: 'CANCELLED', ok: false, spotlight: true }
            ],
            footerNote: 'Audit log recorded with manager ID', btnText: 'Release Seats ✓', btnClass: 'is-spotlight'
          })
        },
        {
          label: 'Z-Report & Grid Synced',
          caption: 'Refund updates net Z-Report revenue and seats B3, B4 are immediately bookable again.',
          cursor: { x: '78%', y: '80%' },
          render: () => buildDashboardScene({
            nav: 'zrep', heading: 'Refund Synced', pill: 'SEATS REOPENED ✓',
            tableTitle: 'Ledger Impact', h1: 'Action', h2: 'Update', h3: 'Status',
            rows: [
              { c1: 'Seat Matrix', c2: 'B3, B4 Open Again', c3: 'Available ✓', ok: true },
              { c1: 'Z-Report Net', c2: 'Refund ₹500 Deducted', c3: 'Balanced ✓', ok: true, spotlight: true }
            ],
            footerNote: 'Complete cancellation audit trail saved', btnText: 'Completed ✓', btnClass: 'is-done',
            receipt: '✓ Refunded ₹500 & Released Seats B3, B4'
          })
        }
      ]
    },
    inventory_management: {
      id: 'inventory_management',
      title: 'Inventory Management',
      description: 'Manage branch concession stock, catch low-stock alerts, and restock in 1 click.',
      routeLabel: 'https://royalcinema.in/workspaces/food-pos',
      steps: [
        {
          label: 'Low-Stock Warning',
          caption: 'Command Center & POS highlight Caramel Popcorn when stock drops to 12 units.',
          cursor: { x: '34%', y: '44%' },
          render: () => buildFoodScene({
            nav: 'stock', heading: 'Concession Inventory Alert', pill: 'LOW STOCK !',
            picked: ['pop'], lowStock: true, rightTitle: 'Stock Monitor',
            orderLine: 'Caramel Popcorn: 12 left', gstLine: 'Threshold: <= 15 units', totalLine: 'Reorder Suggested',
            btnText: 'Restock +40 Units', btnClass: 'is-spotlight'
          })
        },
        {
          label: 'One-Click Restock',
          caption: 'Staff clicks "Restock +40 Units" — saved to MongoDB food_products immediately.',
          cursor: { x: '78%', y: '68%' },
          render: () => buildFoodScene({
            nav: 'stock', heading: 'Updating Branch Stock...', pill: 'SAVING TO DB',
            picked: ['pop'], rightTitle: 'Stock Update',
            orderLine: 'Caramel Popcorn: 12 -> 52', gstLine: 'Branch: Ahmedabad Main', totalLine: 'Alert Clearing...',
            btnText: 'Saving Stock...', btnClass: 'is-spotlight'
          })
        },
        {
          label: 'Stock Healthy & Live',
          caption: 'Alert clears and customer QR food menu reflects live stock availability.',
          cursor: { x: '78%', y: '82%' },
          render: () => buildFoodScene({
            nav: 'stock', heading: 'Concession Inventory Healthy', pill: '52 IN STOCK ✓',
            picked: ['pop'], rightTitle: 'Inventory Synced',
            orderLine: 'Caramel Popcorn: 52 units', gstLine: 'Customer Menu: In Stock', totalLine: 'Zero Stockouts',
            btnText: 'Stock Healthy ✓', btnClass: 'is-done',
            receipt: '✓ Restocked & Synced to Customer Menu'
          })
        }
      ]
    },
    reports_analytics: {
      id: 'reports_analytics',
      title: 'Reports & Live Analytics',
      description: 'Inspect live Ticket + F&B Z-Reports and payment-mode splits in Command Center.',
      routeLabel: 'https://royalcinema.in/workspaces/command-center',
      steps: [
        {
          label: 'Open Live Z-Report',
          caption: 'Owner opens Command Center to see real-time Box Office + F&B totals from MongoDB.',
          cursor: { x: '42%', y: '46%' },
          render: () => buildDashboardScene({
            nav: 'zrep', heading: 'Shift-End Live Z-Report', pill: 'LIVE MONGODB DATA',
            tableTitle: 'Revenue Summary', h1: 'Stream', h2: 'Volume', h3: 'Net Total',
            rows: [
              { c1: 'Box Office Tickets', c2: '2 Seats Sold', c3: '₹500.00', ok: true, spotlight: true },
              { c1: 'Concessions F&B', c2: '1 Paid Order', c3: '₹440.00', ok: true }
            ],
            footerNote: 'Gross Revenue: ₹940.00 · Zero Dummy Data', btnText: 'View Payment Split', btnClass: 'is-spotlight'
          })
        },
        {
          label: 'Payment Mode Split',
          caption: 'Inspect Cash vs UPI vs Card totals to verify the physical cash till at shift close.',
          cursor: { x: '52%', y: '58%' },
          render: () => buildDashboardScene({
            nav: 'zrep', heading: 'Payment Mode Reconciliation', pill: 'CASH + UPI MATCHED',
            tableTitle: 'Tender Breakdown', h1: 'Payment Mode', h2: 'Share', h3: 'Collected',
            rows: [
              { c1: 'Cash Till (Vault)', c2: '53% of Shift', c3: '₹500.00', ok: true, spotlight: true },
              { c1: 'UPI / Razorpay', c2: '47% of Shift', c3: '₹440.00', ok: true }
            ],
            footerNote: 'Refunds: ₹0.00 · Net = ₹940.00', btnText: 'Verify Shift EOD', btnClass: 'is-spotlight'
          })
        },
        {
          label: 'Shift Verified',
          caption: 'Shift EOD closes cleanly with 100% accuracy between Counter POS and Owner HQ.',
          cursor: { x: '78%', y: '78%' },
          render: () => buildDashboardScene({
            nav: 'zrep', heading: 'Shift EOD Reconciled', pill: 'SHIFT CLOSED ✓',
            tableTitle: 'Final Audit Summary', h1: 'Metric', h2: 'Verified Value', h3: 'Status',
            rows: [
              { c1: 'Combined Gross', c2: 'Ticket ₹500 + F&B ₹440', c3: '₹940.00 ✓', ok: true, spotlight: true },
              { c1: 'Physical Till', c2: 'Exact Cash Match', c3: 'Verified ✓', ok: true }
            ],
            footerNote: 'Saved in MongoDB Ledger', btnText: 'Shift Verified ✓', btnClass: 'is-done',
            receipt: '✓ Live Z-Report Reconciled (₹940.00)'
          })
        }
      ]
    },
    multi_branch: {
      id: 'multi_branch',
      title: 'Multi-Branch Management',
      description: 'Add branches, switch properties, and track unified HQ analytics in real time.',
      routeLabel: 'https://royalcinema.in/client-portal',
      steps: [
        {
          label: 'Add New Branch',
          caption: 'Owner clicks "+ Add Branch" to onboard Surat Multiplex under the same organization.',
          cursor: { x: '76%', y: '68%' },
          render: () => buildDashboardScene({
            nav: 'branch', heading: 'Multi-Branch Management', pill: 'ORG TENANT',
            tableTitle: 'Registered Cinema Branches', h1: 'Branch Name', h2: 'City · Screens', h3: 'Plan Status',
            rows: [
              { c1: 'Ahmedabad Main', c2: 'Ahmedabad · 2 Screens', c3: 'Active ✓', ok: true },
              { c1: 'Surat Multiplex', c2: 'Surat · 2 Screens', c3: 'Adding...', ok: false, spotlight: true }
            ],
            footerNote: 'Strict tenant isolation per branch', btnText: '+ Add Branch', btnClass: 'is-spotlight'
          })
        },
        {
          label: 'Per-Branch Independence',
          caption: 'Each branch runs its own screens, showtimes, staff, and F&B menu independently.',
          cursor: { x: '48%', y: '56%' },
          render: () => buildDashboardScene({
            nav: 'branch', heading: 'Branch Operations Scoped', pill: '2 BRANCHES ACTIVE',
            tableTitle: 'Branch Entitlements', h1: 'Branch', h2: 'Active Plan', h3: 'Validity',
            rows: [
              { c1: 'Ahmedabad Main', c2: 'Professional (Yearly)', c3: 'Active ✓', ok: true },
              { c1: 'Surat Multiplex', c2: 'Professional (Monthly)', c3: 'Active ✓', ok: true, spotlight: true }
            ],
            footerNote: 'Automated GST Tax Invoice generated', btnText: 'Open HQ Rollup', btnClass: 'is-spotlight'
          })
        },
        {
          label: 'HQ Analytics Synced',
          caption: 'Super Admin & Corporate HQ reflect live branch count, cities, and MRR instantly.',
          cursor: { x: '78%', y: '78%' },
          render: () => buildDashboardScene({
            nav: 'branch', heading: 'Corporate HQ Overview', pill: 'HQ SYNCED ✓',
            tableTitle: 'Live Rollup', h1: 'Organization', h2: 'Cities', h3: 'Total Branches',
            rows: [
              { c1: 'Galaxy Multiplex Pvt. Ltd.', c2: 'Ahmedabad, Surat', c3: '2 Active ✓', ok: true, spotlight: true }
            ],
            footerNote: '100% live MongoDB SaaS analytics', btnText: 'All Synced ✓', btnClass: 'is-done',
            receipt: '✓ Multi-Branch HQ Live & Tenant-Isolated'
          })
        }
      ]
    },
    financial_reports: {
      id: 'financial_reports',
      title: 'Business & Financial Reports',
      description: 'Auto-split CGST + SGST slabs and export GSTR-1 JSON for Chartered Accountants.',
      routeLabel: 'https://royalcinema.in/workspaces/command-center',
      steps: [
        {
          label: 'Auto-Compute GST Slabs',
          caption: 'Command Center automatically calculates CGST + SGST across ticket & F&B HSN codes.',
          cursor: { x: '46%', y: '48%' },
          render: () => buildDashboardScene({
            nav: 'gst', heading: 'Statutory GST Ledger', pill: 'SAC 999632 / HSN 999611',
            tableTitle: 'Tax Slab Breakup', h1: 'Category', h2: 'CGST + SGST', h3: 'Base',
            rows: [
              { c1: 'Cinema Tickets (>₹100)', c2: '9% + 9% (18%)', c3: '₹500.00', ok: true, spotlight: true },
              { c1: 'F&B Concessions', c2: '2.5% + 2.5% (5%)', c3: '₹440.00', ok: true }
            ],
            footerNote: 'Live taxable base from Z-Report', btnText: 'Export GSTR-1 JSON', btnClass: 'is-spotlight'
          })
        },
        {
          label: 'Click Export GSTR-1',
          caption: 'Owner clicks "Export GSTR-1 JSON" — packages statutory ledger & GSTIN details.',
          cursor: { x: '78%', y: '70%' },
          render: () => buildDashboardScene({
            nav: 'gst', heading: 'Generating GSTR-1 Dispatch', pill: 'PACKAGING JSON...',
            tableTitle: 'Tax Slab Breakup', h1: 'Category', h2: 'Tax Liability', h3: 'Status',
            rows: [
              { c1: 'Cinema Tickets (18%)', c2: '₹90.00', c3: 'Included ✓', ok: true },
              { c1: 'F&B Concessions (5%)', c2: '₹22.00', c3: 'Included ✓', ok: true, spotlight: true }
            ],
            footerNote: 'Total Statutory Tax: ₹112.00', btnText: 'Downloading JSON...', btnClass: 'is-spotlight'
          })
        },
        {
          label: 'CA-Ready Export Complete',
          caption: 'GSTR-1 ledger downloaded and tax invoices remain archived for audit anytime.',
          cursor: { x: '78%', y: '80%' },
          render: () => buildDashboardScene({
            nav: 'gst', heading: 'GSTR-1 Export Complete', pill: 'AUDIT READY ✓',
            tableTitle: 'Compliance Archive', h1: 'Document', h2: 'Format', h3: 'Status',
            rows: [
              { c1: 'GSTR-1 Ledger', c2: 'JSON (CA Filing)', c3: 'Downloaded ✓', ok: true, spotlight: true },
              { c1: 'SAC 999632 Invoices', c2: 'PDF / e-Invoice', c3: 'Archived ✓', ok: true }
            ],
            footerNote: 'Zero manual spreadsheet work', btnText: 'Exported ✓', btnClass: 'is-done',
            receipt: '✓ GSTR-1 JSON Ready for CA Filing'
          })
        }
      ]
    }
  };

  let featuresMap = Object.assign({}, FEATURES);
  let featureOrder = Object.keys(featuresMap);
  let modalEl = null;
  let closeBtnEl = null;
  let titleEl = null;
  let descEl = null;
  let routeEl = null;
  let canvasEl = null;
  let calloutStepEl = null;
  let calloutTextEl = null;
  let stepPillsEl = null;
  let cursorEl = null;
  let lastFocusedEl = null;
  let activeFeatureId = null;
  let activeStepIndex = 0;
  let autoTimer = null;
  let isInitialized = false;

  const CURSOR_SVG = `
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M4 3L20 11.5L12.5 13.8L9.8 21L4 3Z" fill="#0f172a" stroke="#ffffff" stroke-width="1.8" stroke-linejoin="round"/>
    </svg>
    <span class="fvm-cursor-ring"></span>
  `;

  function ensureModalDom() {
    if (modalEl) return;

    modalEl = document.createElement('div');
    modalEl.className = 'fvm-backdrop';
    modalEl.id = 'featureVideoModal';
    modalEl.setAttribute('role', 'dialog');
    modalEl.setAttribute('aria-modal', 'true');
    modalEl.setAttribute('aria-labelledby', 'fvmModalTitle');
    modalEl.setAttribute('aria-describedby', 'fvmModalDesc');
    modalEl.setAttribute('aria-hidden', 'true');

    modalEl.innerHTML = `
      <div class="fvm-dialog" tabindex="-1">
        <div class="fvm-header">
          <div>
            <span class="fvm-badge"><span class="fvm-badge-dot"></span> Live Product Walkthrough</span>
            <h3 class="fvm-title" id="fvmModalTitle">Feature Walkthrough</h3>
            <p class="fvm-desc" id="fvmModalDesc"></p>
          </div>
          <button type="button" class="fvm-close" id="fvmCloseBtn" aria-label="Close feature showcase">&times;</button>
        </div>

        <div class="fvm-stage">
          <div class="fvm-browser-frame">
            <div class="fvm-browser-bar">
              <div class="fvm-dots"><span></span><span></span><span></span></div>
              <div class="fvm-url-pill" id="fvmRouteLabel">https://royalcinema.in</div>
              <span style="color:#ea580c;font-weight:800;font-size:10px;">● REC DEMO</span>
            </div>
            <div class="fvm-canvas" id="fvmCanvas">
              <div id="fvmSceneHost" style="display:contents;"></div>
              <div class="fvm-cursor" id="fvmCursor">${CURSOR_SVG}</div>
            </div>
          </div>

          <div class="fvm-callout" aria-live="polite">
            <div>
              <div class="fvm-callout-step" id="fvmCalloutStep">STEP 1 OF 3</div>
              <div class="fvm-callout-text" id="fvmCalloutText"></div>
            </div>
            <button type="button" class="fvm-ctrl-btn primary" id="fvmReplayBtn">↻ Replay</button>
          </div>
        </div>

        <div class="fvm-footer">
          <div class="fvm-step-pills" id="fvmStepPills"></div>
          <div class="fvm-nav-group">
            <button type="button" class="fvm-ctrl-btn" id="fvmPrevFeatureBtn">← Prev Feature</button>
            <button type="button" class="fvm-ctrl-btn" id="fvmNextFeatureBtn">Next Feature →</button>
          </div>
        </div>
      </div>
    `;

    document.body.appendChild(modalEl);

    closeBtnEl = modalEl.querySelector('#fvmCloseBtn');
    titleEl = modalEl.querySelector('#fvmModalTitle');
    descEl = modalEl.querySelector('#fvmModalDesc');
    routeEl = modalEl.querySelector('#fvmRouteLabel');
    canvasEl = modalEl.querySelector('#fvmSceneHost');
    calloutStepEl = modalEl.querySelector('#fvmCalloutStep');
    calloutTextEl = modalEl.querySelector('#fvmCalloutText');
    stepPillsEl = modalEl.querySelector('#fvmStepPills');
    cursorEl = modalEl.querySelector('#fvmCursor');

    modalEl.addEventListener('click', function (e) {
      if (e.target === modalEl) close();
    });
    closeBtnEl.addEventListener('click', close);

    modalEl.querySelector('#fvmReplayBtn').addEventListener('click', function () {
      startStepSequence(0);
    });
    modalEl.querySelector('#fvmPrevFeatureBtn').addEventListener('click', function () {
      stepFeature(-1);
    });
    modalEl.querySelector('#fvmNextFeatureBtn').addEventListener('click', function () {
      stepFeature(1);
    });

    document.addEventListener('keydown', function (e) {
      if (!modalEl || !modalEl.classList.contains('is-open')) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        close();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        stepFeature(1);
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        stepFeature(-1);
      } else if (e.key === 'Tab') {
        const focusables = modalEl.querySelectorAll('button:not([disabled]), [tabindex]:not([tabindex="-1"])');
        const visible = Array.prototype.filter.call(focusables, function (el) { return el.offsetParent !== null; });
        if (!visible.length) return;
        const first = visible[0];
        const last = visible[visible.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    });
  }

  function clearAutoTimer() {
    if (autoTimer) {
      clearTimeout(autoTimer);
      autoTimer = null;
    }
  }

  function escapeHtml(str) {
    return String(str || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  function renderStep(stepIdx) {
    const feature = featuresMap[activeFeatureId];
    if (!feature || !Array.isArray(feature.steps) || !feature.steps.length) return;

    activeStepIndex = Math.max(0, Math.min(feature.steps.length - 1, stepIdx));
    const step = feature.steps[activeStepIndex];

    canvasEl.innerHTML = typeof step.render === 'function' ? step.render() : '';

    calloutStepEl.textContent = `STEP ${activeStepIndex + 1} OF ${feature.steps.length} · ${String(step.label || '').toUpperCase()}`;
    calloutTextEl.textContent = step.caption || '';

    if (cursorEl && step.cursor) {
      cursorEl.style.left = step.cursor.x;
      cursorEl.style.top = step.cursor.y;
      cursorEl.classList.remove('is-clicking');
      void cursorEl.offsetWidth;
      setTimeout(function () {
        if (cursorEl) cursorEl.classList.add('is-clicking');
      }, 360);
    }

    stepPillsEl.innerHTML = feature.steps.map(function (s, idx) {
      return `<button type="button" class="fvm-step-pill ${idx === activeStepIndex ? 'is-active' : ''}" data-fvm-step="${idx}">${idx + 1}. ${escapeHtml(s.label)}</button>`;
    }).join('');

    stepPillsEl.querySelectorAll('[data-fvm-step]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        clearAutoTimer();
        renderStep(Number(btn.getAttribute('data-fvm-step')));
      });
    });
  }

  function startStepSequence(startIdx) {
    clearAutoTimer();
    const feature = featuresMap[activeFeatureId];
    if (!feature || !Array.isArray(feature.steps)) return;
    renderStep(startIdx);

    function scheduleNext(curr) {
      if (!modalEl || !modalEl.classList.contains('is-open')) return;
      if (curr + 1 >= feature.steps.length) return;
      autoTimer = setTimeout(function () {
        renderStep(curr + 1);
        scheduleNext(curr + 1);
      }, 2800);
    }
    scheduleNext(startIdx);
  }

  function stepFeature(delta) {
    if (!featureOrder.length) return;
    const idx = featureOrder.indexOf(activeFeatureId);
    const nextIdx = (idx + delta + featureOrder.length) % featureOrder.length;
    open(featureOrder[nextIdx]);
  }

  function open(featureId) {
    const feature = featuresMap[featureId];
    if (!feature) return;

    ensureModalDom();
    if (!modalEl.classList.contains('is-open')) {
      lastFocusedEl = document.activeElement;
    }
    activeFeatureId = featureId;

    titleEl.textContent = feature.title || 'Feature Walkthrough';
    descEl.textContent = feature.description || '';
    routeEl.textContent = feature.routeLabel || 'https://royalcinema.in';

    modalEl.classList.add('is-open');
    modalEl.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';

    startStepSequence(0);

    setTimeout(function () {
      if (closeBtnEl) closeBtnEl.focus();
    }, 30);
  }

  function close() {
    if (!modalEl || !modalEl.classList.contains('is-open')) return;
    clearAutoTimer();
    activeFeatureId = null;
    modalEl.classList.remove('is-open');
    modalEl.setAttribute('aria-hidden', 'true');
    document.body.style.overflow = '';

    if (lastFocusedEl && typeof lastFocusedEl.focus === 'function') {
      try { lastFocusedEl.focus(); } catch (_) {}
    }
    lastFocusedEl = null;
  }

  function registerFeatures(customMap) {
    if (customMap && typeof customMap === 'object') {
      featuresMap = Object.assign({}, featuresMap, customMap);
      featureOrder = Object.keys(featuresMap);
    }
  }

  function init() {
    if (isInitialized) return;
    isInitialized = true;
    ensureModalDom();

    document.addEventListener('click', function (e) {
      const trigger = e.target && e.target.closest ? e.target.closest('[data-feature]') : null;
      if (!trigger) return;
      const fid = trigger.getAttribute('data-feature');
      if (fid && featuresMap[fid]) {
        e.preventDefault();
        open(fid);
      }
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }

  global.FeatureVideoModal = {
    open: open,
    close: close,
    registerFeatures: registerFeatures,
    getFeatures: function () { return Object.assign({}, featuresMap); }
  };
})(window);
