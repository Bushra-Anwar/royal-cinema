/**
 * Google-Style Interactive Animated Feature Showcase & Walkthrough
 * - Central configuration for all 12 Royal Cinema ERP features
 * - Smooth step-by-step animated UI transitions, simulated cursor, click ripple & spotlight
 * - Replay, Step 1/2/3 pills, Previous/Next Feature, Escape, Backdrop click & Focus trap
 */
(function (global) {
  'use strict';

  const DEFAULT_FEATURES = {
    ticket_booking: {
      id: 'ticket_booking',
      title: 'Ticket Booking Management',
      description: 'Interactive 2D & 3D seating matrices with custom tiers, dynamic pricing, and instant seat-locking.',
      routeLabel: 'royalcinema.in/erp · Seat Matrix Builder',
      steps: [
        {
          label: 'Select Show & Tier',
          caption: 'Step 1: Choose Audi 1 · 19:30 Show and highlight Gold (₹250) or Recliner (₹450) seating tiers.',
          cards: [
            { kicker: 'AUDITORIUM', val: 'Audi 1 · Dolby Atmos', sub: '19:30 Evening Show', state: 'spotlight' },
            { kicker: 'SEAT TIERS', val: 'Gold ₹250 · VIP ₹450', sub: '120 Seats Configured', state: '' },
            { kicker: 'LOCK ENGINE', val: 'Atomic Seat Lock', sub: 'Zero Double-Booking', state: '' }
          ],
          chips: ['19:30 Show', 'Gold ₹250', 'VIP ₹450', 'Publish Layout'],
          activeChip: 0,
          cursor: { x: '18%', y: '34%' }
        },
        {
          label: 'Pick & Lock Seats',
          caption: 'Step 2: Click seats G4 & G5 on the live grid — seats immediately lock for checkout.',
          cards: [
            { kicker: 'AUDITORIUM', val: 'Audi 1 · Dolby Atmos', sub: '19:30 Evening Show', state: 'done' },
            { kicker: 'SELECTED SEATS', val: 'G4, G5 (2 Tickets)', sub: 'Locked for 5:00 mins', state: 'spotlight' },
            { kicker: 'TOTAL PAYABLE', val: '₹500.00', sub: 'Incl. GST Breakdown', state: '' }
          ],
          chips: ['G3 Open', 'G4 Locked ✓', 'G5 Locked ✓', 'Proceed to Pay'],
          activeChip: 1,
          cursor: { x: '50%', y: '38%' }
        },
        {
          label: 'Confirm & Issue Pass',
          caption: 'Step 3: Booking confirmed in MongoDB with instant QR entry pass and live occupancy sync.',
          cards: [
            { kicker: 'AUDITORIUM', val: 'Audi 1 · Dolby Atmos', sub: 'Occupancy Updated', state: 'done' },
            { kicker: 'BOOKING REF', val: 'RC-TKT-84920', sub: 'Seats G4, G5 Confirmed', state: 'done' },
            { kicker: 'ADMISSION PASS', val: 'QR + 80mm Ready', sub: 'Saved to Ledger ✓', state: 'spotlight' }
          ],
          chips: ['Confirmed ✓', 'QR Pass Sent', 'Print 80mm Slip'],
          activeChip: 0,
          doneChips: [0, 1],
          cursor: { x: '82%', y: '42%' }
        }
      ]
    },
    online_booking: {
      id: 'online_booking',
      title: 'Online Ticket Booking',
      description: 'Direct branded customer booking web app with UPI/card checkout and scannable QR entry passes.',
      routeLabel: 'royalcinema.in/booking · Customer Web App',
      steps: [
        {
          label: 'Browse Published Shows',
          caption: 'Step 1: Moviegoer picks their cinema branch, movie showtime, and preferred seats on mobile.',
          cards: [
            { kicker: 'LIVE SHOWTIME', val: '19:30 · Hindi 2D', sub: 'Audi 1 · Available', state: 'spotlight' },
            { kicker: 'SEAT MAP', val: 'Real-Time Sync', sub: 'Live Seat Status', state: '' },
            { kicker: 'PASS DELIVERY', val: 'Digital QR Ticket', sub: 'Instant Access', state: '' }
          ],
          chips: ['Select Show', 'Pick Seats', 'Pay via UPI'],
          activeChip: 0,
          cursor: { x: '19%', y: '36%' }
        },
        {
          label: 'UPI / Card Checkout',
          caption: 'Step 2: Complete secure payment with server-side signature verification.',
          cards: [
            { kicker: 'LIVE SHOWTIME', val: '19:30 · Hindi 2D', sub: 'Seats B3, B4', state: 'done' },
            { kicker: 'PAYMENT GATEWAY', val: 'UPI / Razorpay', sub: 'HMAC-SHA256 Verified', state: 'spotlight' },
            { kicker: 'PASS DELIVERY', val: 'Generating QR...', sub: 'Encrypted Token', state: '' }
          ],
          chips: ['UPI Intent', 'Signature Verified ✓', 'Issue Ticket'],
          activeChip: 1,
          cursor: { x: '52%', y: '40%' }
        },
        {
          label: 'Scannable QR Entry Pass',
          caption: 'Step 3: Instant digital ticket & WhatsApp confirmation ready for gate scanning.',
          cards: [
            { kicker: 'TICKET STATUS', val: 'CONFIRMED', sub: 'Seats B3, B4', state: 'done' },
            { kicker: 'PAYMENT', val: '₹500 Paid (UPI)', sub: 'Receipt #INV-2041', state: 'done' },
            { kicker: 'ENTRY QR PASS', val: 'Scan at Gate ✓', sub: 'WhatsApp + Web Ready', state: 'spotlight' }
          ],
          chips: ['Ticket Confirmed ✓', 'Download Pass', 'Gate Ready'],
          activeChip: 0,
          doneChips: [0],
          cursor: { x: '80%', y: '40%' }
        }
      ]
    },
    counter_pos: {
      id: 'counter_pos',
      title: 'Counter POS (Box Office)',
      description: 'Touch-optimized cashier terminal with 80mm thermal slip printing and cash tender tracking.',
      routeLabel: 'royalcinema.in/workspaces/box-office · Counter 01',
      steps: [
        {
          label: 'Fast Seat Selection',
          caption: 'Step 1: Cashier taps walk-in seats on the touch screen for the upcoming show.',
          cards: [
            { kicker: 'COUNTER TERMINAL', val: 'Box Office #01', sub: 'Cashier Active', state: 'spotlight' },
            { kicker: 'WALK-IN SEATS', val: 'D1, D2, D3', sub: '3 × ₹200 = ₹600', state: '' },
            { kicker: 'THERMAL PRINTER', val: '80mm ESC/POS', sub: 'Online Ready', state: '' }
          ],
          chips: ['D1-D3 Selected', 'Cash Tender', 'Print Slip'],
          activeChip: 0,
          cursor: { x: '20%', y: '35%' }
        },
        {
          label: 'Cash Tender & Change',
          caption: 'Step 2: Enter ₹1,000 cash tendered — till automatically calculates ₹400 exact change.',
          cards: [
            { kicker: 'COUNTER TERMINAL', val: 'Box Office #01', sub: '3 Tickets Locked', state: 'done' },
            { kicker: 'CASH TENDERED', val: '₹1,000 → Change ₹400', sub: 'Zero Till Mismatch', state: 'spotlight' },
            { kicker: 'THERMAL PRINTER', val: 'Spooling Slip...', sub: 'Signed QR Token', state: '' }
          ],
          chips: ['₹600 Bill', '₹1,000 Received', 'Change: ₹400 ✓'],
          activeChip: 2,
          cursor: { x: '52%', y: '38%' }
        },
        {
          label: '80mm Slip + Z-Report Sync',
          caption: 'Step 3: 80mm thermal pass prints instantly and Cash till updates in the Command Center Z-Report.',
          cards: [
            { kicker: 'BOOKING SAVED', val: 'MongoDB Synced', sub: 'Audit Logged', state: 'done' },
            { kicker: '80MM SLIP', val: 'Printed & Valid', sub: 'QR Verified', state: 'done' },
            { kicker: 'Z-REPORT TILL', val: '+₹600 Cash', sub: 'Live Shift Total ✓', state: 'spotlight' }
          ],
          chips: ['Printed ✓', 'PNG Pass', 'Shift Synced ✓'],
          activeChip: 0,
          doneChips: [0, 2],
          cursor: { x: '82%', y: '40%' }
        }
      ]
    },
    fnb_pos: {
      id: 'fnb_pos',
      title: 'Food & Beverage POS',
      description: 'Fast concessions terminal with itemized 5% GST billing, KOT kitchen dispatch, and digital e-Invoices.',
      routeLabel: 'royalcinema.in/workspaces/food-pos · Concession #01',
      steps: [
        {
          label: 'Tap Combos & Snacks',
          caption: 'Step 1: Cashier taps Caramel Popcorn & Cold Drink from the custom branch F&B menu.',
          cards: [
            { kicker: 'BRANCH MENU', val: 'Caramel Popcorn ×2', sub: '₹220 each · In Stock', state: 'spotlight' },
            { kicker: 'GST CALCULATION', val: '5% (2.5% + 2.5%)', sub: 'CGST + SGST Auto', state: '' },
            { kicker: 'KDS DISPATCH', val: 'Kitchen Queue', sub: 'Awaiting Order', state: '' }
          ],
          chips: ['+ Popcorn ₹220', '+ Cold Drink ₹120', 'Charge UPI'],
          activeChip: 0,
          cursor: { x: '18%', y: '34%' }
        },
        {
          label: 'Record Payment & KOT',
          caption: 'Step 2: Complete Cash/UPI counter payment — KOT ticket dispatches live to Kitchen Display.',
          cards: [
            { kicker: 'ORDER TOTAL', val: '₹440 (UPI Paid)', sub: 'Saved via Counter API', state: 'done' },
            { kicker: 'KOT GENERATED', val: 'KOT-4082 · PIN 7391', sub: 'Status: PREPARING', state: 'spotlight' },
            { kicker: 'E-INVOICE QR', val: 'FSSAI + GST Ready', sub: 'Scannable Link', state: '' }
          ],
          chips: ['UPI Paid ✓', 'KOT Dispatched', 'Mark Ready'],
          activeChip: 1,
          cursor: { x: '50%', y: '38%' }
        },
        {
          label: 'Verify Pickup & Handover',
          caption: 'Step 3: Verify customer 4-digit pickup PIN and complete handover with live Z-Report sync.',
          cards: [
            { kicker: 'KDS STATUS', val: 'DELIVERED ✓', sub: 'KOT-4082 Closed', state: 'done' },
            { kicker: 'PICKUP PIN', val: '7391 Verified', sub: 'Zero Wrong Handover', state: 'done' },
            { kicker: 'F&B REVENUE', val: '+₹440 in Z-Report', sub: 'Real-Time Ledger ✓', state: 'spotlight' }
          ],
          chips: ['PIN Verified ✓', 'Handover Complete', 'e-Bill Sent'],
          activeChip: 0,
          doneChips: [0],
          cursor: { x: '82%', y: '40%' }
        }
      ]
    },
    pre_food_booking: {
      id: 'pre_food_booking',
      title: 'Pre-Food Booking',
      description: 'Let moviegoers pre-order popcorn and beverages during seat checkout for express pickup.',
      routeLabel: 'royalcinema.in/food-menu · Seat QR & Pre-Order',
      steps: [
        {
          label: 'Scan Seat QR / Pre-Order',
          caption: 'Step 1: Patron scans seat QR or adds snacks while booking tickets online.',
          cards: [
            { kicker: 'SEAT DETECTED', val: 'Audi 1 · Seat G4', sub: 'Verified Seat Token', state: 'spotlight' },
            { kicker: 'EXPRESS MENU', val: 'Live Branch Items', sub: 'Popcorn, Nachos, Drinks', state: '' },
            { kicker: 'PICKUP QUEUE', val: 'Skip Intermission Line', sub: 'Express Counter', state: '' }
          ],
          chips: ['Seat G4 Verified', 'Add Combo', 'Express Pay'],
          activeChip: 0,
          cursor: { x: '20%', y: '36%' }
        },
        {
          label: 'Razorpay Checkout',
          caption: 'Step 2: Instant UPI payment with server-verified order & kitchen priority.',
          cards: [
            { kicker: 'CART ITEMS', val: 'Nacho Combo + Coke', sub: 'Seat G4 Delivery', state: 'done' },
            { kicker: 'PAYMENT', val: '₹350 Verified ✓', sub: 'Signature Checked', state: 'spotlight' },
            { kicker: 'KITCHEN TOKEN', val: 'Queued for Interval', sub: 'Auto-Dispatched', state: '' }
          ],
          chips: ['Paid ✓', 'KOT Queued', 'Track Order'],
          activeChip: 1,
          cursor: { x: '50%', y: '38%' }
        },
        {
          label: 'Express Pickup Ready',
          caption: 'Step 3: Live status updates on patron phone with 4-digit pickup PIN.',
          cards: [
            { kicker: 'ORDER STATUS', val: 'READY FOR PICKUP', sub: 'Counter #01 Express', state: 'done' },
            { kicker: 'PICKUP PIN', val: '4829', sub: 'Show at Express Lane', state: 'spotlight' },
            { kicker: 'ORDER BOOST', val: '+35% Avg F&B Spend', sub: 'Zero Queue Friction', state: 'done' }
          ],
          chips: ['Ready ✓', 'PIN: 4829', 'Delivered'],
          activeChip: 1,
          doneChips: [0],
          cursor: { x: '80%', y: '40%' }
        }
      ]
    },
    screen_management: {
      id: 'screen_management',
      title: 'Screen & Show Management',
      description: 'Multi-auditorium daily scheduler with seat layout publishing and showtime control.',
      routeLabel: 'royalcinema.in/client-portal · Screens & Schedules',
      steps: [
        {
          label: 'Create & Design Screen',
          caption: 'Step 1: Add Audi 1, configure rows/aisles/categories, and publish the seat layout.',
          cards: [
            { kicker: 'NEW SCREEN', val: 'Audi 1 · 4K Laser', sub: '120 Seats · Draft', state: 'spotlight' },
            { kicker: 'LAYOUT BUILDER', val: 'Rows A-H + Aisles', sub: 'Gold / VIP Pricing', state: '' },
            { kicker: 'SHOW SCHEDULER', val: 'Awaiting Publish', sub: 'Step 2 Next', state: '' }
          ],
          chips: ['Add Screen', 'Edit Seat Grid', 'Publish Layout'],
          activeChip: 2,
          cursor: { x: '20%', y: '36%' }
        },
        {
          label: 'Publish & Schedule Shows',
          caption: 'Step 2: Once published, schedule Morning, Matinee, Evening, and Night shows in seconds.',
          cards: [
            { kicker: 'SCREEN STATUS', val: 'PUBLISHED ✓', sub: 'Visible to Customers', state: 'done' },
            { kicker: 'SHOWTIMES', val: '10:30 · 14:15 · 19:30', sub: 'Hindi 2D / Dolby Atmos', state: 'spotlight' },
            { kicker: 'PUBLIC PORTAL', val: 'Auto-Synced', sub: 'Bookings Enabled', state: '' }
          ],
          chips: ['Published ✓', 'Add 19:30 Show', 'Live on Web'],
          activeChip: 1,
          cursor: { x: '52%', y: '38%' }
        },
        {
          label: 'Live Telemetry Active',
          caption: 'Step 3: Command Center & Customer Booking Portal reflect live screen capacity immediately.',
          cards: [
            { kicker: 'ACTIVE SCREENS', val: 'All Audis Online', sub: 'Zero Scheduling Overlap', state: 'done' },
            { kicker: 'SHOWTIMES', val: '4 Daily Shows Live', sub: 'Synced Across POS', state: 'done' },
            { kicker: 'CUSTOMER PORTAL', val: '100% Live ✓', sub: 'Ready for Sales', state: 'spotlight' }
          ],
          chips: ['Online ✓', 'POS Synced', 'Customer Live ✓'],
          activeChip: 2,
          doneChips: [0, 1, 2],
          cursor: { x: '82%', y: '40%' }
        }
      ]
    }
  };

  // Reuse clean tailored 3-step flows for remaining modules
  const EXTRA_FEATURES = {
    staff_rbac: {
      id: 'staff_rbac',
      title: 'Staff & Role Management (RBAC)',
      description: 'Granular role-based access routing for Super Admins, Managers, Box Office, and Food Staff.',
      routeLabel: 'royalcinema.in/erp · Staff & RBAC',
      steps: [
        {
          label: 'Create Staff Role',
          caption: 'Step 1: Cinema Owner creates dedicated Ticket Staff or Food Staff accounts per branch.',
          cards: [
            { kicker: 'STAFF ACCOUNT', val: 'Box Office Cashier', sub: 'Role: TICKET_STAFF', state: 'spotlight' },
            { kicker: 'FOOD ACCOUNT', val: 'Concession Staff', sub: 'Role: FOOD_PROVIDER', state: '' },
            { kicker: 'ACCESS SCOPE', val: 'Tenant + Branch Locked', sub: 'Zero Cross-Leak', state: '' }
          ],
          chips: ['+ Add Staff', 'Assign Role', 'Save Credentials'],
          activeChip: 0,
          cursor: { x: '20%', y: '35%' }
        },
        {
          label: 'Enforce Permissions',
          caption: 'Step 2: Server middleware blocks Food Staff from financial ledgers & enforces branch isolation.',
          cards: [
            { kicker: 'JWT + COOKIE AUTH', val: 'HS256 Verified', sub: 'Revocable on Logout', state: 'done' },
            { kicker: 'RBAC GUARD', val: 'Role Checked (403)', sub: 'Ledgers Protected', state: 'spotlight' },
            { kicker: 'RATE LIMITER', val: 'Brute-Force Shield', sub: '20 Auth req/min', state: '' }
          ],
          chips: ['JWT Active ✓', 'RBAC Enforced ✓', 'Logout Revokes'],
          activeChip: 1,
          cursor: { x: '50%', y: '38%' }
        },
        {
          label: 'Audit Trail Sealed',
          caption: 'Step 3: Every login, cancellation, and payout action is logged with operator identity.',
          cards: [
            { kicker: 'STAFF ROUTING', val: 'Auto-Workspace', sub: 'Clean Station UI', state: 'done' },
            { kicker: 'LOGOUT SECURITY', val: 'MongoDB Revoked', sub: 'Session Invalidated', state: 'done' },
            { kicker: 'AUDIT TRAIL', val: '100% Traceable ✓', sub: 'Zero Unauth Access', state: 'spotlight' }
          ],
          chips: ['Verified ✓', 'Audited ✓', 'Secure'],
          activeChip: 0,
          doneChips: [0, 1],
          cursor: { x: '82%', y: '40%' }
        }
      ]
    },
    customer_crm: {
      id: 'customer_crm',
      title: 'Customer Management (CRM)',
      description: 'Lookup patrons by mobile or booking ID, reprint passes in 1 click, and process refunds.',
      routeLabel: 'royalcinema.in/erp · Patron Lookup & Refunds',
      steps: [
        {
          label: 'Search Patron Booking',
          caption: 'Step 1: Search any booking instantly by mobile number or booking reference ID.',
          cards: [
            { kicker: 'SEARCH QUERY', val: '+91 98765 43210', sub: 'Matches Found: 2', state: 'spotlight' },
            { kicker: 'LATEST BOOKING', val: 'Seats G4, G5 · ₹500', sub: 'Audi 1 · 19:30 Show', state: '' },
            { kicker: 'ACTIONS', val: 'Reprint / Cancel', sub: '1-Click Control', state: '' }
          ],
          chips: ['Search Mobile', 'View History', 'Open Receipt'],
          activeChip: 0,
          cursor: { x: '20%', y: '35%' }
        },
        {
          label: 'Reprint or Cancel/Refund',
          caption: 'Step 2: Reprint a 1-click e-Invoice or cancel & refund with automatic seat release.',
          cards: [
            { kicker: 'PATRON RECORD', val: 'Verified Booking', sub: 'Paid via UPI', state: 'done' },
            { kicker: 'CANCEL / REFUND', val: 'Seats Released ✓', sub: 'Refund ₹500 Logged', state: 'spotlight' },
            { kicker: 'AUDIT LOG', val: 'Manager Approved', sub: 'Timestamp Recorded', state: '' }
          ],
          chips: ['Reprint Pass', 'Cancel & Refund ✓', 'Release Seats'],
          activeChip: 1,
          cursor: { x: '52%', y: '38%' }
        },
        {
          label: 'Synced Across Portals',
          caption: 'Step 3: Released seats immediately become bookable again and Z-Report reflects net revenue.',
          cards: [
            { kicker: 'SEAT MATRIX', val: 'Seats Reopened ✓', sub: 'Bookable Immediately', state: 'done' },
            { kicker: 'Z-REPORT', val: 'Refund Deducted', sub: 'Accurate Net Cash', state: 'done' },
            { kicker: 'CRM STATUS', val: '100% Synced ✓', sub: 'Zero Revenue Leakage', state: 'spotlight' }
          ],
          chips: ['Synced ✓', 'Net Accurate ✓'],
          activeChip: 0,
          doneChips: [0, 1],
          cursor: { x: '82%', y: '40%' }
        }
      ]
    },
    inventory_management: {
      id: 'inventory_management',
      title: 'Inventory Management',
      description: 'Real-time concession stock tracking with per-branch menu CRUD and low-stock warnings.',
      routeLabel: 'royalcinema.in/client-portal · F&B Menu & Stock',
      steps: [
        {
          label: 'Manage Branch Menu',
          caption: 'Step 1: Add custom snacks, set branch pricing, and define opening stock quantities.',
          cards: [
            { kicker: 'MENU ITEM', val: 'Caramel Popcorn', sub: '₹220 · Stock: 50', state: 'spotlight' },
            { kicker: 'BRANCH SCOPE', val: 'Isolated Per Branch', sub: 'Instant Public Sync', state: '' },
            { kicker: 'STOCK MONITOR', val: 'Healthy (>15 units)', sub: 'Auto-Tracked', state: '' }
          ],
          chips: ['+ Add Item', 'Set Price ₹220', 'Save Menu'],
          activeChip: 0,
          cursor: { x: '20%', y: '35%' }
        },
        {
          label: 'Low-Stock Threshold Alert',
          caption: 'Step 2: When stock drops to <=15 units, Command Center flags a replenishment alert.',
          cards: [
            { kicker: 'MENU ITEM', val: 'Caramel Popcorn', sub: 'Stock: 12 units left', state: 'done' },
            { kicker: 'LOW-STOCK ALERT', val: 'Reorder Warning !', sub: 'Visible in Command Center', state: 'spotlight' },
            { kicker: 'COUNTER POS', val: 'Live Availability', sub: 'Auto-Updates Menu', state: '' }
          ],
          chips: ['12 Left !', 'Restock +40', 'Update Stock'],
          activeChip: 1,
          cursor: { x: '52%', y: '38%' }
        },
        {
          label: 'Replenished & Live',
          caption: 'Step 3: One-click stock update clears alerts and keeps customer & counter menus accurate.',
          cards: [
            { kicker: 'STOCK UPDATED', val: '52 Units Available', sub: 'Alert Cleared ✓', state: 'done' },
            { kicker: 'CUSTOMER MENU', val: 'In Stock ✓', sub: 'QR Ordering Active', state: 'done' },
            { kicker: 'INVENTORY SYNC', val: '100% Real-Time ✓', sub: 'MongoDB Persisted', state: 'spotlight' }
          ],
          chips: ['Alert Cleared ✓', 'Menu Synced ✓'],
          activeChip: 0,
          doneChips: [0, 1],
          cursor: { x: '82%', y: '40%' }
        }
      ]
    },
    reports_analytics: {
      id: 'reports_analytics',
      title: 'Reports & Live Analytics',
      description: 'Live box office & F&B Z-Reports, payment mode split, and occupancy telemetry.',
      routeLabel: 'royalcinema.in/workspaces/command-center · Live Z-Report',
      steps: [
        {
          label: 'Aggregate Ticket + F&B',
          caption: 'Step 1: Command Center pulls live ticket bookings and paid F&B orders from MongoDB.',
          cards: [
            { kicker: 'BOX OFFICE', val: '₹500.00 (2 Seats)', sub: 'Active Bookings', state: 'spotlight' },
            { kicker: 'CONCESSIONS F&B', val: '₹440.00 (1 Order)', sub: 'Paid Counter + QR', state: '' },
            { kicker: 'GROSS REVENUE', val: '₹940.00', sub: 'Live Z-Report', state: '' }
          ],
          chips: ['Fetch Z-Report', 'Filter Branch', 'Filter Date'],
          activeChip: 0,
          cursor: { x: '20%', y: '35%' }
        },
        {
          label: 'Payment Mode Breakdown',
          caption: 'Step 2: Inspect exact Cash, UPI, Card, and Online splits for shift-end cash till tally.',
          cards: [
            { kicker: 'CASH TILL', val: '₹500.00', sub: 'Physical Vault Match', state: 'done' },
            { kicker: 'UPI & ONLINE', val: '₹440.00', sub: 'Bank Settled', state: 'spotlight' },
            { kicker: 'REFUNDS', val: '₹0.00', sub: 'Net = ₹940.00', state: '' }
          ],
          chips: ['Cash 53%', 'UPI 47%', 'Reconcile Till ✓'],
          activeChip: 2,
          cursor: { x: '52%', y: '38%' }
        },
        {
          label: 'Shift Closed & Verified',
          caption: 'Step 3: Owner verifies shift totals with zero manual Excel reconciliation.',
          cards: [
            { kicker: 'TICKET + FOOD', val: '100% Reconciled', sub: 'Zero Discrepancy', state: 'done' },
            { kicker: 'SPH METRIC', val: '₹220.00 / Patron', sub: 'Auto-Computed', state: 'done' },
            { kicker: 'EOD STATUS', val: 'SHIFT VERIFIED ✓', sub: 'Audit Ready', state: 'spotlight' }
          ],
          chips: ['Verified ✓', 'Export Report'],
          activeChip: 0,
          doneChips: [0],
          cursor: { x: '82%', y: '40%' }
        }
      ]
    },
    multi_branch: {
      id: 'multi_branch',
      title: 'Multi-Branch Management',
      description: 'Centralized multi-property administration with strict tenant isolation and per-branch billing.',
      routeLabel: 'royalcinema.in/client-portal · Multi-Branch HQ',
      steps: [
        {
          label: 'Add New Branch',
          caption: 'Step 1: Onboard a new cinema location under your organization with independent screens.',
          cards: [
            { kicker: 'BRANCH 01', val: 'Ahmedabad Main', sub: 'Active · 2 Screens', state: 'done' },
            { kicker: 'NEW BRANCH 02', val: 'Surat Multiplex', sub: '2 Screens · Pro Plan', state: 'spotlight' },
            { kicker: 'TENANT ISOLATION', val: 'Strict Org Scope', sub: 'Protected Data', state: '' }
          ],
          chips: ['+ Add Branch', 'Select Plan', 'Activate'],
          activeChip: 0,
          cursor: { x: '50%', y: '35%' }
        },
        {
          label: 'Independent Operations',
          caption: 'Step 2: Each branch manages its own screens, showtimes, staff, and concession menu.',
          cards: [
            { kicker: 'AHMEDABAD', val: 'Independent Shows', sub: 'Staff & POS Scoped', state: 'done' },
            { kicker: 'SURAT', val: 'Independent Menu', sub: 'Custom Pricing', state: 'spotlight' },
            { kicker: 'SUBSCRIPTION', val: 'Per-Branch Validity', sub: 'Auto-Invoiced', state: '' }
          ],
          chips: ['Switch Branch', 'Manage Staff', 'View Screens'],
          activeChip: 0,
          cursor: { x: '50%', y: '38%' }
        },
        {
          label: 'Unified HQ Rollup',
          caption: 'Step 3: Corporate HQ & Super Admin see combined multi-branch health and revenue.',
          cards: [
            { kicker: 'TOTAL BRANCHES', val: '2 Active Properties', sub: 'Ahmedabad, Surat', state: 'done' },
            { kicker: 'SAAS ANALYTICS', val: 'Live MRR Updated', sub: 'Zero Dummy Data', state: 'done' },
            { kicker: 'HQ CONTROL', val: '100% Unified ✓', sub: 'Instant Switching', state: 'spotlight' }
          ],
          chips: ['HQ Synced ✓', 'All Branches Live'],
          activeChip: 0,
          doneChips: [0],
          cursor: { x: '82%', y: '40%' }
        }
      ]
    },
    financial_reports: {
      id: 'financial_reports',
      title: 'Business & Financial Reports',
      description: 'Statutory GST breakup (CGST + SGST), SAC 999632 tax invoicing, and audit-ready exports.',
      routeLabel: 'royalcinema.in/workspaces/command-center · Statutory GST Ledger',
      steps: [
        {
          label: 'Auto-Compute GST Slabs',
          caption: 'Step 1: Revenue splits automatically across 12% / 18% ticket slabs and 5% F&B HSN 996331.',
          cards: [
            { kicker: 'HSN 999611 (TICKETS)', val: 'CGST 9% + SGST 9%', sub: 'Live Taxable Base', state: 'spotlight' },
            { kicker: 'HSN 996331 (F&B)', val: 'CGST 2.5% + SGST 2.5%', sub: 'Restaurant Slab', state: '' },
            { kicker: 'SAC 999632', val: 'Tax Invoice Ready', sub: 'GSTIN Linked', state: '' }
          ],
          chips: ['View Slabs', 'Adjust Base', 'Export GSTR-1'],
          activeChip: 0,
          cursor: { x: '20%', y: '35%' }
        },
        {
          label: 'Generate GSTR-1 JSON',
          caption: 'Step 2: Export statutory GSTR-1 ledger JSON for Chartered Accountant filing in 1 click.',
          cards: [
            { kicker: 'TAXABLE BASE', val: 'Synced from Z-Report', sub: 'Zero Manual Entry', state: 'done' },
            { kicker: 'GSTR-1 EXPORT', val: 'JSON Generated ✓', sub: 'CA Filing Format', state: 'spotlight' },
            { kicker: 'AUDIT LOG', val: 'Export Timestamped', sub: 'Compliant Ledger', state: '' }
          ],
          chips: ['Slabs Verified ✓', 'Download GSTR-1 JSON ✓'],
          activeChip: 1,
          cursor: { x: '52%', y: '38%' }
        },
        {
          label: 'Audit-Ready Compliance',
          caption: 'Step 3: Tax invoices, GST breakups, and settlement sheets remain archived in MongoDB.',
          cards: [
            { kicker: 'CGST + SGST', val: 'Balanced 100%', sub: 'Tickets & F&B', state: 'done' },
            { kicker: 'TAX INVOICES', val: 'RC-INV Archived', sub: 'Downloadable Anytime', state: 'done' },
            { kicker: 'COMPLIANCE', val: 'AUDIT READY ✓', sub: 'Statutory Verified', state: 'spotlight' }
          ],
          chips: ['Compliant ✓', 'Archived ✓'],
          activeChip: 0,
          doneChips: [0],
          cursor: { x: '82%', y: '40%' }
        }
      ]
    }
  };

  let featuresMap = Object.assign({}, DEFAULT_FEATURES, EXTRA_FEATURES);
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
            <span class="fvm-badge"><span class="fvm-badge-dot"></span> Interactive Product Walkthrough</span>
            <h3 class="fvm-title" id="fvmModalTitle">Feature Showcase</h3>
            <p class="fvm-desc" id="fvmModalDesc"></p>
          </div>
          <button type="button" class="fvm-close" id="fvmCloseBtn" aria-label="Close feature showcase">&times;</button>
        </div>

        <div class="fvm-stage">
          <div class="fvm-browser-frame">
            <div class="fvm-browser-bar">
              <div class="fvm-dots"><span></span><span></span><span></span></div>
              <span id="fvmRouteLabel">royalcinema.in</span>
              <span style="color:#ea580c;font-weight:700;">LIVE UI FLOW</span>
            </div>
            <div class="fvm-canvas" id="fvmCanvas">
              <div id="fvmCardsHost"></div>
              <div class="fvm-cursor" id="fvmCursor"><div class="fvm-cursor-dot"></div></div>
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
    canvasEl = modalEl.querySelector('#fvmCardsHost');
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

    const cardsHtml = (step.cards || []).map(function (c) {
      const cls = c.state === 'spotlight' ? 'is-spotlight' : (c.state === 'done' ? 'is-done' : '');
      return `
        <div class="fvm-ui-card ${cls}">
          <div class="fvm-ui-kicker">${escapeHtml(c.kicker)}</div>
          <div class="fvm-ui-val">${escapeHtml(c.val)}</div>
          <div class="fvm-ui-sub">${escapeHtml(c.sub)}</div>
        </div>
      `;
    }).join('');

    const chipsHtml = (step.chips || []).map(function (ch, idx) {
      const isDone = Array.isArray(step.doneChips) && step.doneChips.indexOf(idx) !== -1;
      const cls = isDone ? 'is-ok' : (idx === step.activeChip ? 'is-active' : '');
      return `<span class="fvm-ui-chip ${cls}">${escapeHtml(ch)}</span>`;
    }).join('');

    canvasEl.innerHTML = `<div class="fvm-ui-row">${cardsHtml}</div><div class="fvm-ui-chip-bar">${chipsHtml}</div>`;

    calloutStepEl.textContent = `STEP ${activeStepIndex + 1} OF ${feature.steps.length} · ${String(step.label || '').toUpperCase()}`;
    calloutTextEl.textContent = step.caption || '';

    if (cursorEl && step.cursor) {
      cursorEl.style.left = step.cursor.x;
      cursorEl.style.top = step.cursor.y;
      cursorEl.classList.remove('is-clicking');
      void cursorEl.offsetWidth;
      cursorEl.classList.add('is-clicking');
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
    routeEl.textContent = feature.routeLabel || 'royalcinema.in';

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
