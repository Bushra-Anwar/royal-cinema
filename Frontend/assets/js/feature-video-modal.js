/**
 * Real Live Web-App 16:9 Capture Interactive Showcase
 * Loads the genuine Royal Cinema web pages at 1280x720 inside a scaled 16:9
 * viewport, executes real UI navigation steps via same-origin iframe APIs,
 * animates pointer cursor + click ripples, and lets users toggle Live Interactive Mode.
 */
(function (global) {
  'use strict';

  function callWinFn(win, fnName) {
    try {
      const args = Array.prototype.slice.call(arguments, 2);
      if (win && typeof win[fnName] === 'function') {
        win[fnName].apply(win, args);
      }
    } catch (_) {}
  }

  const FEATURES = {
    ticket_booking: {
      id: 'ticket_booking',
      title: 'Ticket Booking Management',
      description: 'Live 2D/3D auditorium seat matrix with tier pricing and atomic seat locking.',
      pageUrl: '/workspaces/city_lite_cinema_erp_multi_counter_role_login',
      routeLabel: 'https://royalcinema.in/workspaces/city_lite_cinema_erp_multi_counter_role_login',
      steps: [
        {
          label: 'Open Seat Matrix',
          caption: 'Step 1: Operator opens the Box Office terminal to view live auditorium seat availability.',
          cursor: { x: '34%', y: '44%' },
          run: (win) => callWinFn(win, 'openModule', 'boxoffice')
        },
        {
          label: 'Configure Screens',
          caption: 'Step 2: Switch to Screens & Audi management to inspect seat capacities and pricing tiers.',
          cursor: { x: '62%', y: '52%' },
          run: (win) => callWinFn(win, 'openModule', 'screens')
        },
        {
          label: 'Live Revenue Sync',
          caption: 'Step 3: Every ticket sale updates the Executive Command Center KPIs in real time.',
          cursor: { x: '78%', y: '36%' },
          run: (win) => callWinFn(win, 'openModule', 'owner')
        }
      ]
    },
    online_booking: {
      id: 'online_booking',
      title: 'Online Ticket Booking',
      description: 'Direct branded customer booking portal with live seat maps and QR admission passes.',
      pageUrl: '/workspaces/customer-ticket-booking',
      routeLabel: 'https://royalcinema.in/workspaces/customer-ticket-booking',
      steps: [
        {
          label: 'Browse Live Shows',
          caption: 'Step 1: Moviegoer views published shows and selects their preferred showtime.',
          cursor: { x: '28%', y: '42%' },
          run: () => {}
        },
        {
          label: 'Select Seats on Grid',
          caption: 'Step 2: Patron picks seats on the interactive grid with instant price calculation.',
          cursor: { x: '52%', y: '58%' },
          run: (win) => { try { win.scrollTo({ top: 340, behavior: 'smooth' }); } catch (_) {} }
        },
        {
          label: 'Confirm & QR Pass',
          caption: 'Step 3: Instant UPI checkout issues a scannable QR pass for gate entry.',
          cursor: { x: '75%', y: '72%' },
          run: (win) => { try { win.scrollTo({ top: 680, behavior: 'smooth' }); } catch (_) {} }
        }
      ]
    },
    counter_pos: {
      id: 'counter_pos',
      title: 'Counter POS (Box Office)',
      description: 'Touch-optimized box office terminal with cash tender calculation and 80mm thermal slips.',
      pageUrl: '/workspaces/city_lite_cinema_erp_multi_counter_role_login',
      routeLabel: 'https://royalcinema.in/workspaces/city_lite_cinema_erp_multi_counter_role_login',
      steps: [
        {
          label: 'Launch Counter POS',
          caption: 'Step 1: Cashier opens the live Box Office POS counter view.',
          cursor: { x: '36%', y: '46%' },
          run: (win) => callWinFn(win, 'openModule', 'boxoffice')
        },
        {
          label: 'Check Bookings Log',
          caption: 'Step 2: Review issued tickets, payment modes, and instant reprint options.',
          cursor: { x: '54%', y: '54%' },
          run: (win) => callWinFn(win, 'openModule', 'bookings')
        },
        {
          label: 'Sync Shift Totals',
          caption: 'Step 3: Cash and UPI collections reflect automatically in the Command Center.',
          cursor: { x: '76%', y: '38%' },
          run: (win) => callWinFn(win, 'openModule', 'owner')
        }
      ]
    },
    fnb_pos: {
      id: 'fnb_pos',
      title: 'Food & Beverage POS',
      description: 'Fast concessions terminal with 5% GST billing, Kitchen Display (KDS), and QR invoices.',
      pageUrl: '/workspaces/city_lite_f_b_counter_pos_role_login',
      routeLabel: 'https://royalcinema.in/workspaces/city_lite_f_b_counter_pos_role_login',
      steps: [
        {
          label: 'Browse Concession Grid',
          caption: 'Step 1: Cashier taps popcorn, nachos, and cold drinks from the F&B POS menu.',
          cursor: { x: '38%', y: '48%' },
          run: (win) => { try { win.scrollTo({ top: 0, behavior: 'smooth' }); } catch (_) {} }
        },
        {
          label: 'Review Cart & GST',
          caption: 'Step 2: Cart computes 5% GST (2.5% CGST + 2.5% SGST) and prepares KOT dispatch.',
          cursor: { x: '78%', y: '54%' },
          run: (win) => { try { win.scrollTo({ top: 240, behavior: 'smooth' }); } catch (_) {} }
        },
        {
          label: 'Kitchen KDS & Pickup',
          caption: 'Step 3: Order syncs to Kitchen Display with 4-digit pickup PIN verification.',
          cursor: { x: '62%', y: '68%' },
          run: (win) => { try { win.scrollTo({ top: 520, behavior: 'smooth' }); } catch (_) {} }
        }
      ]
    },
    pre_food_booking: {
      id: 'pre_food_booking',
      title: 'Pre-Food Booking',
      description: 'Moviegoers scan Seat QR or pre-order snacks online for express counter pickup.',
      pageUrl: '/food-menu',
      routeLabel: 'https://royalcinema.in/food-menu',
      steps: [
        {
          label: 'Customer Menu & 3D View',
          caption: 'Step 1: Patron browses live branch snacks and combos directly on mobile or web.',
          cursor: { x: '34%', y: '48%' },
          run: (win) => { try { win.scrollTo({ top: 0, behavior: 'smooth' }); } catch (_) {} }
        },
        {
          label: 'Select Combos',
          caption: 'Step 2: Patron adds Caramel Popcorn & beverages to their express pickup cart.',
          cursor: { x: '56%', y: '60%' },
          run: (win) => { try { win.scrollTo({ top: 320, behavior: 'smooth' }); } catch (_) {} }
        },
        {
          label: 'UPI Checkout & PIN',
          caption: 'Step 3: Online payment generates an express pickup PIN to skip intermission queues.',
          cursor: { x: '78%', y: '74%' },
          run: (win) => { try { win.scrollTo({ top: 620, behavior: 'smooth' }); } catch (_) {} }
        }
      ]
    },
    screen_management: {
      id: 'screen_management',
      title: 'Screen & Show Management',
      description: 'Manage multiple auditoriums, seat layouts, daily showtimes, and telemetry.',
      pageUrl: '/workspaces/city_lite_cinema_erp_command_center_role_login',
      routeLabel: 'https://royalcinema.in/workspaces/city_lite_cinema_erp_command_center_role_login',
      steps: [
        {
          label: 'Auditorium Telemetry',
          caption: 'Step 1: Inspect live screen configurations, capacity, and active showtimes.',
          cursor: { x: '42%', y: '48%' },
          run: (win) => callWinFn(win, 'switchSidebarModule', 'telemetry')
        },
        {
          label: 'Statutory Tax Mapping',
          caption: 'Step 2: Verify ticket tax slabs mapped automatically per auditorium.',
          cursor: { x: '58%', y: '56%' },
          run: (win) => callWinFn(win, 'switchSidebarModule', 'gst')
        },
        {
          label: 'Full Command View',
          caption: 'Step 3: Return to the unified Command Center overview across all screens.',
          cursor: { x: '22%', y: '34%' },
          run: (win) => callWinFn(win, 'switchSidebarModule', 'command')
        }
      ]
    },
    staff_rbac: {
      id: 'staff_rbac',
      title: 'Staff & Role Management (RBAC)',
      description: 'Role-isolated logins for Super Admin, Manager, Box Office, and Food Staff.',
      pageUrl: '/workspaces/city_lite_cinema_erp_command_center_role_login',
      routeLabel: 'https://royalcinema.in/workspaces/city_lite_cinema_erp_command_center_role_login',
      steps: [
        {
          label: 'Security Audit Trail',
          caption: 'Step 1: Inspect RBAC-enforced operator logs and session verification status.',
          cursor: { x: '44%', y: '52%' },
          run: (win) => callWinFn(win, 'switchSidebarModule', 'audit')
        },
        {
          label: 'Support & Escalations',
          caption: 'Step 2: Review branch-level escalations scoped strictly to authorized staff.',
          cursor: { x: '62%', y: '56%' },
          run: (win) => callWinFn(win, 'switchSidebarModule', 'tickets')
        },
        {
          label: 'Executive Overview',
          caption: 'Step 3: Only authorized Manager/Owner roles access full financial ledgers.',
          cursor: { x: '22%', y: '34%' },
          run: (win) => callWinFn(win, 'switchSidebarModule', 'command')
        }
      ]
    },
    customer_crm: {
      id: 'customer_crm',
      title: 'Customer Management (CRM)',
      description: 'Search bookings by phone or ref ID, reprint passes, and process refunds.',
      pageUrl: '/workspaces/city_lite_cinema_erp_multi_counter_role_login',
      routeLabel: 'https://royalcinema.in/workspaces/city_lite_cinema_erp_multi_counter_role_login',
      steps: [
        {
          label: 'Open Bookings Ledger',
          caption: 'Step 1: Search patron bookings by mobile number or booking reference ID.',
          cursor: { x: '42%', y: '44%' },
          run: (win) => callWinFn(win, 'openModule', 'bookings')
        },
        {
          label: 'Reprint or Cancel',
          caption: 'Step 2: Reprint thermal/PNG passes or cancel with automatic seat release.',
          cursor: { x: '64%', y: '54%' },
          run: (win) => callWinFn(win, 'openModule', 'boxoffice')
        },
        {
          label: 'Net Revenue Synced',
          caption: 'Step 3: Cancelled refunds reconcile immediately in the shift summary.',
          cursor: { x: '76%', y: '38%' },
          run: (win) => callWinFn(win, 'openModule', 'owner')
        }
      ]
    },
    inventory_management: {
      id: 'inventory_management',
      title: 'Inventory Management',
      description: 'Track concession stock levels, low-stock alerts, and 1-click replenishment.',
      pageUrl: '/workspaces/city_lite_f_b_counter_pos_role_login',
      routeLabel: 'https://royalcinema.in/workspaces/city_lite_f_b_counter_pos_role_login',
      steps: [
        {
          label: 'Inspect Menu Stock',
          caption: 'Step 1: View real-time stock quantities alongside every concession item.',
          cursor: { x: '36%', y: '46%' },
          run: (win) => { try { win.scrollTo({ top: 0, behavior: 'smooth' }); } catch (_) {} }
        },
        {
          label: 'Monitor Low Stock',
          caption: 'Step 2: Items <=15 units trigger automated low-stock alerts in Command Center.',
          cursor: { x: '58%', y: '56%' },
          run: (win) => { try { win.scrollTo({ top: 280, behavior: 'smooth' }); } catch (_) {} }
        },
        {
          label: 'Instant Restock Sync',
          caption: 'Step 3: Updating stock refreshes both Counter POS and Customer QR Menu.',
          cursor: { x: '76%', y: '68%' },
          run: (win) => { try { win.scrollTo({ top: 0, behavior: 'smooth' }); } catch (_) {} }
        }
      ]
    },
    reports_analytics: {
      id: 'reports_analytics',
      title: 'Reports & Live Analytics',
      description: 'Live Box Office + F&B Z-Reports, payment splits, and occupancy telemetry.',
      pageUrl: '/workspaces/city_lite_cinema_erp_command_center_role_login',
      routeLabel: 'https://royalcinema.in/workspaces/city_lite_cinema_erp_command_center_role_login',
      steps: [
        {
          label: 'Live Z-Report KPIs',
          caption: 'Step 1: View combined Box Office, Concession F&B, and Cash Till EOD in real time.',
          cursor: { x: '48%', y: '34%' },
          run: (win) => callWinFn(win, 'switchSidebarModule', 'command')
        },
        {
          label: 'Screen Occupancy',
          caption: 'Step 2: Drill into per-screen occupancy and showtime revenue telemetry.',
          cursor: { x: '54%', y: '52%' },
          run: (win) => callWinFn(win, 'switchSidebarModule', 'telemetry')
        },
        {
          label: 'Tax & Ledger Split',
          caption: 'Step 3: Inspect payment-mode splits (Cash / UPI / Card) and GST liability.',
          cursor: { x: '68%', y: '58%' },
          run: (win) => callWinFn(win, 'switchSidebarModule', 'gst')
        }
      ]
    },
    multi_branch: {
      id: 'multi_branch',
      title: 'Multi-Branch Management',
      description: 'Manage multiple cinema properties, branch subscriptions, and screens in one portal.',
      pageUrl: '/client-portal',
      routeLabel: 'https://royalcinema.in/client-portal',
      steps: [
        {
          label: 'Branch Overview',
          caption: 'Step 1: View all cinema branches, screen limits, and subscription validity.',
          cursor: { x: '42%', y: '44%' },
          run: (win) => { try { win.scrollTo({ top: 0, behavior: 'smooth' }); } catch (_) {} }
        },
        {
          label: 'Screens & Schedules',
          caption: 'Step 2: Switch to Screens & Schedules to configure each branch independently.',
          cursor: { x: '56%', y: '58%' },
          run: (win) => { try { win.scrollTo({ top: 380, behavior: 'smooth' }); } catch (_) {} }
        },
        {
          label: 'Invoices & Billing',
          caption: 'Step 3: Access per-branch GST tax invoices and instant plan renewals.',
          cursor: { x: '74%', y: '70%' },
          run: (win) => { try { win.scrollTo({ top: 760, behavior: 'smooth' }); } catch (_) {} }
        }
      ]
    },
    financial_reports: {
      id: 'financial_reports',
      title: 'Business & Financial Reports',
      description: 'Statutory GST breakup (CGST + SGST), SAC 999632 invoices, and GSTR-1 exports.',
      pageUrl: '/workspaces/city_lite_cinema_erp_command_center_role_login',
      routeLabel: 'https://royalcinema.in/workspaces/city_lite_cinema_erp_command_center_role_login',
      steps: [
        {
          label: 'Statutory GST Ledger',
          caption: 'Step 1: Inspect CGST + SGST slabs across ticket admissions (HSN 999611) & F&B (996331).',
          cursor: { x: '48%', y: '50%' },
          run: (win) => callWinFn(win, 'switchSidebarModule', 'gst')
        },
        {
          label: 'Distributor Settlements',
          caption: 'Step 2: Track distributor revenue shares and settlement status.',
          cursor: { x: '60%', y: '56%' },
          run: (win) => callWinFn(win, 'switchSidebarModule', 'distributors')
        },
        {
          label: 'Export GSTR-1 JSON',
          caption: 'Step 3: Export Chartered Accountant-ready GSTR-1 ledger JSON in one click.',
          cursor: { x: '84%', y: '24%' },
          run: (win) => callWinFn(win, 'switchSidebarModule', 'gst')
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
  let viewportEl = null;
  let iframeEl = null;
  let loadingEl = null;
  let calloutStepEl = null;
  let calloutTextEl = null;
  let stepPillsEl = null;
  let cursorEl = null;
  let interactBtnEl = null;
  let lastFocusedEl = null;
  let activeFeatureId = null;
  let activeStepIndex = 0;
  let autoTimer = null;
  let isInteractive = false;
  let isInitialized = false;

  const CURSOR_SVG = `
    <svg width="22" height="22" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M4 3L20 11.5L12.5 13.8L9.8 21L4 3Z" fill="#0f172a" stroke="#ffffff" stroke-width="1.8" stroke-linejoin="round"/>
    </svg>
    <span class="fvm-cursor-ring"></span>
  `;

  function updateIframeScale() {
    if (!viewportEl || !iframeEl) return;
    const w = viewportEl.clientWidth || 840;
    const h = viewportEl.clientHeight || (w * 9 / 16);
    const scale = Math.min(w / 1280, h / 720);
    const scaledW = 1280 * scale;
    const offsetX = Math.max(0, (w - scaledW) / 2);
    iframeEl.style.left = `${offsetX}px`;
    iframeEl.style.transform = `scale(${scale})`;
  }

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
            <span class="fvm-badge"><span class="fvm-badge-dot"></span> Live App Capture Walkthrough</span>
            <h3 class="fvm-title" id="fvmModalTitle">Feature Showcase</h3>
            <p class="fvm-desc" id="fvmModalDesc"></p>
          </div>
          <button type="button" class="fvm-close" id="fvmCloseBtn" aria-label="Close feature showcase">&times;</button>
        </div>

        <div class="fvm-stage">
          <div class="fvm-browser-frame">
            <div class="fvm-browser-bar">
              <div class="fvm-dots"><span></span><span></span><span></span></div>
              <div class="fvm-url-pill" id="fvmRouteLabel">https://royalcinema.in</div>
              <button type="button" class="fvm-ctrl-btn" id="fvmInteractBtn" style="padding:3px 10px;font-size:10.5px;color:#0f172a;background:#ffffff;border-color:#cbd5e1;">Try Live Click</button>
            </div>
            <div class="fvm-live-viewport" id="fvmViewport">
              <iframe class="fvm-live-iframe" id="fvmLiveIframe" title="Live Royal Cinema Feature Preview"></iframe>
              <div class="fvm-loading-overlay" id="fvmLoadingOverlay">
                <div class="fvm-spinner"></div>
                <span>Loading live Royal Cinema screen...</span>
              </div>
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
            <button type="button" class="fvm-ctrl-btn" id="fvmPrevStepBtn">‹ Prev Step</button>
            <button type="button" class="fvm-ctrl-btn" id="fvmNextStepBtn">Next Step ›</button>
            <button type="button" class="fvm-ctrl-btn" id="fvmPrevFeatureBtn">← Prev Feature</button>
            <button type="button" class="fvm-ctrl-btn" id="fvmNextFeatureBtn">Next Feature →</button>
            <button type="button" class="fvm-ctrl-btn primary" id="fvmFinishBtn">Finish / Skip</button>
          </div>
        </div>
      </div>
    `;

    document.body.appendChild(modalEl);

    closeBtnEl = modalEl.querySelector('#fvmCloseBtn');
    titleEl = modalEl.querySelector('#fvmModalTitle');
    descEl = modalEl.querySelector('#fvmModalDesc');
    routeEl = modalEl.querySelector('#fvmRouteLabel');
    viewportEl = modalEl.querySelector('#fvmViewport');
    iframeEl = modalEl.querySelector('#fvmLiveIframe');
    loadingEl = modalEl.querySelector('#fvmLoadingOverlay');
    calloutStepEl = modalEl.querySelector('#fvmCalloutStep');
    calloutTextEl = modalEl.querySelector('#fvmCalloutText');
    stepPillsEl = modalEl.querySelector('#fvmStepPills');
    cursorEl = modalEl.querySelector('#fvmCursor');
    interactBtnEl = modalEl.querySelector('#fvmInteractBtn');

    if (typeof ResizeObserver === 'function') {
      new ResizeObserver(updateIframeScale).observe(viewportEl);
    }
    window.addEventListener('resize', updateIframeScale);

    iframeEl.addEventListener('load', function () {
      if (loadingEl) loadingEl.classList.add('is-hidden');
      updateIframeScale();
      if (activeFeatureId && modalEl.classList.contains('is-open')) {
        startStepSequence(0);
      }
    });

    interactBtnEl.addEventListener('click', function () {
      isInteractive = !isInteractive;
      viewportEl.classList.toggle('is-interactive', isInteractive);
      interactBtnEl.textContent = isInteractive ? '✓ Interactive On' : 'Try Live Click';
      interactBtnEl.style.background = isInteractive ? '#ea580c' : '#ffffff';
      interactBtnEl.style.color = isInteractive ? '#ffffff' : '#0f172a';
      if (cursorEl) cursorEl.style.opacity = isInteractive ? '0' : '1';
      if (isInteractive) clearAutoTimer();
    });

    modalEl.addEventListener('click', function (e) {
      if (e.target === modalEl) close();
    });
    closeBtnEl.addEventListener('click', close);

    modalEl.querySelector('#fvmReplayBtn').addEventListener('click', function () {
      isInteractive = false;
      viewportEl.classList.remove('is-interactive');
      interactBtnEl.textContent = 'Try Live Click';
      interactBtnEl.style.background = '#ffffff';
      interactBtnEl.style.color = '#0f172a';
      if (cursorEl) cursorEl.style.opacity = '1';
      startStepSequence(0);
    });
    modalEl.querySelector('#fvmPrevStepBtn').addEventListener('click', function () {
      clearAutoTimer();
      renderStep(activeStepIndex - 1);
    });
    modalEl.querySelector('#fvmNextStepBtn').addEventListener('click', function () {
      clearAutoTimer();
      const feature = featuresMap[activeFeatureId];
      if (feature && activeStepIndex + 1 < feature.steps.length) {
        renderStep(activeStepIndex + 1);
      } else {
        stepFeature(1);
      }
    });
    modalEl.querySelector('#fvmPrevFeatureBtn').addEventListener('click', function () { stepFeature(-1); });
    modalEl.querySelector('#fvmNextFeatureBtn').addEventListener('click', function () { stepFeature(1); });
    modalEl.querySelector('#fvmFinishBtn').addEventListener('click', close);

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

    try {
      if (typeof step.run === 'function' && iframeEl && iframeEl.contentWindow) {
        step.run(iframeEl.contentWindow);
      }
    } catch (_) {}

    calloutStepEl.textContent = `STEP ${activeStepIndex + 1} OF ${feature.steps.length} · ${String(step.label || '').toUpperCase()}`;
    calloutTextEl.textContent = step.caption || '';

    if (cursorEl && step.cursor && !isInteractive) {
      cursorEl.style.left = step.cursor.x;
      cursorEl.style.top = step.cursor.y;
      cursorEl.classList.remove('is-clicking');
      void cursorEl.offsetWidth;
      setTimeout(function () {
        if (cursorEl) cursorEl.classList.add('is-clicking');
      }, 380);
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
      if (!modalEl || !modalEl.classList.contains('is-open') || isInteractive) return;
      if (curr + 1 >= feature.steps.length) return;
      autoTimer = setTimeout(function () {
        renderStep(curr + 1);
        scheduleNext(curr + 1);
      }, 3200);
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
    clearAutoTimer();
    isInteractive = false;
    viewportEl.classList.remove('is-interactive');
    interactBtnEl.textContent = 'Try Live Click';
    interactBtnEl.style.background = '#ffffff';
    interactBtnEl.style.color = '#0f172a';
    if (cursorEl) cursorEl.style.opacity = '1';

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
    updateIframeScale();

    const currentSrc = iframeEl.getAttribute('data-loaded-url');
    if (currentSrc !== feature.pageUrl) {
      loadingEl.classList.remove('is-hidden');
      iframeEl.setAttribute('data-loaded-url', feature.pageUrl);
      iframeEl.src = feature.pageUrl;
    } else {
      loadingEl.classList.add('is-hidden');
      startStepSequence(0);
    }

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
