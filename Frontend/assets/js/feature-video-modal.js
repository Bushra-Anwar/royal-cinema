/**
 * Reusable Click-to-Open Feature Video Modal
 * - Central feature configuration map
 * - On-demand video loading (zero preloading)
 * - Pause & reset on close (Escape, backdrop click, close button)
 * - Accessible focus trapping & restoration + error fallback
 */
(function (global) {
  'use strict';

  const DEFAULT_FEATURES = {
    ticket_booking: {
      id: 'ticket_booking',
      title: 'Ticket Booking Management',
      description: 'Interactive 2D & 3D seating matrices with custom tiers, dynamic pricing, and instant seat-locking.',
      videoUrl: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4',
      posterUrl: ''
    },
    online_booking: {
      id: 'online_booking',
      title: 'Online Ticket Booking',
      description: 'Direct branded customer booking web app with UPI/card checkout and scannable QR entry passes.',
      videoUrl: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerEscapes.mp4',
      posterUrl: ''
    },
    counter_pos: {
      id: 'counter_pos',
      title: 'Counter POS (Box Office)',
      description: 'Touch-optimized cashier terminal with 80mm thermal slip printing and cash tender tracking.',
      videoUrl: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerFun.mp4',
      posterUrl: ''
    },
    fnb_pos: {
      id: 'fnb_pos',
      title: 'Food & Beverage POS',
      description: 'Fast concessions terminal with itemized 5% GST billing, KOT kitchen dispatch, and digital e-Invoices.',
      videoUrl: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerJoy.mp4',
      posterUrl: ''
    },
    pre_food_booking: {
      id: 'pre_food_booking',
      title: 'Pre-Food Booking',
      description: 'Let moviegoers pre-order popcorn and beverages during seat checkout for express pickup.',
      videoUrl: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerMeltdowns.mp4',
      posterUrl: ''
    },
    screen_management: {
      id: 'screen_management',
      title: 'Screen & Show Management',
      description: 'Multi-auditorium daily scheduler with distributor share tracking and KDM key alerts.',
      videoUrl: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/SubaruOutbackOnStreetAndDirt.mp4',
      posterUrl: ''
    },
    staff_rbac: {
      id: 'staff_rbac',
      title: 'Staff & Role Management (RBAC)',
      description: 'Granular role-based access routing for Super Admins, Managers, Box Office, and Food Staff.',
      videoUrl: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/WeAreGoingOnBullrun.mp4',
      posterUrl: ''
    },
    customer_crm: {
      id: 'customer_crm',
      title: 'Customer Management (CRM)',
      description: 'Lookup patrons by mobile or reference ID, reprint passes in 1 click, and track booking history.',
      videoUrl: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerBlazes.mp4',
      posterUrl: ''
    },
    inventory_management: {
      id: 'inventory_management',
      title: 'Inventory Management',
      description: 'Real-time concession stock tracking with automatic POS deduction and low-stock alerts.',
      videoUrl: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerEscapes.mp4',
      posterUrl: ''
    },
    reports_analytics: {
      id: 'reports_analytics',
      title: 'Reports & Live Analytics',
      description: 'Live box office & F&B Z-Reports, occupancy telemetry, and cashier reconciliation sheets.',
      videoUrl: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerFun.mp4',
      posterUrl: ''
    },
    multi_branch: {
      id: 'multi_branch',
      title: 'Multi-Branch Management',
      description: 'Centralized multi-property administration with strict tenant isolation and per-branch pricing.',
      videoUrl: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerJoy.mp4',
      posterUrl: ''
    },
    financial_reports: {
      id: 'financial_reports',
      title: 'Business & Financial Reports',
      description: 'Statutory GST breakup (CGST + SGST), SAC 999632 tax invoicing, and audit-ready exports.',
      videoUrl: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/ForBiggerMeltdowns.mp4',
      posterUrl: ''
    }
  };

  let featuresMap = Object.assign({}, DEFAULT_FEATURES);
  let modalEl = null;
  let dialogEl = null;
  let closeBtnEl = null;
  let titleEl = null;
  let descEl = null;
  let videoEl = null;
  let iframeEl = null;
  let statusEl = null;
  let statusTextEl = null;
  let retryBtnEl = null;
  let lastFocusedEl = null;
  let activeFeatureId = null;
  let isInitialized = false;

  function isEmbedUrl(url) {
    return /youtube\.com\/embed|youtu\.be|player\.vimeo\.com/i.test(String(url || ''));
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
            <span class="fvm-badge">Feature Walkthrough</span>
            <h3 class="fvm-title" id="fvmModalTitle">Feature Demo</h3>
            <p class="fvm-desc" id="fvmModalDesc"></p>
          </div>
          <button type="button" class="fvm-close" id="fvmCloseBtn" aria-label="Close video modal">&times;</button>
        </div>
        <div class="fvm-stage">
          <video class="fvm-video" id="fvmVideoPlayer" controls playsinline preload="none"></video>
          <iframe class="fvm-iframe" id="fvmIframePlayer" allow="autoplay; encrypted-media; picture-in-picture" allowfullscreen style="display:none;"></iframe>
          <div class="fvm-status" id="fvmStatusOverlay" role="alert">
            <div style="font-weight:700;font-size:15px;">Unable to load feature video</div>
            <div id="fvmStatusMessage" style="font-size:13px;color:#94a3b8;max-width:420px;">Please check your internet connection or try again.</div>
            <button type="button" class="fvm-retry-btn" id="fvmRetryBtn">Retry Video</button>
          </div>
        </div>
      </div>
    `;

    document.body.appendChild(modalEl);

    dialogEl = modalEl.querySelector('.fvm-dialog');
    closeBtnEl = modalEl.querySelector('#fvmCloseBtn');
    titleEl = modalEl.querySelector('#fvmModalTitle');
    descEl = modalEl.querySelector('#fvmModalDesc');
    videoEl = modalEl.querySelector('#fvmVideoPlayer');
    iframeEl = modalEl.querySelector('#fvmIframePlayer');
    statusEl = modalEl.querySelector('#fvmStatusOverlay');
    statusTextEl = modalEl.querySelector('#fvmStatusMessage');
    retryBtnEl = modalEl.querySelector('#fvmRetryBtn');

    // Close on backdrop click
    modalEl.addEventListener('click', function (e) {
      if (e.target === modalEl) close();
    });

    // Close button
    closeBtnEl.addEventListener('click', close);

    // Retry button
    retryBtnEl.addEventListener('click', function () {
      if (activeFeatureId) loadMediaForFeature(featuresMap[activeFeatureId]);
    });

    // Video error fallback
    videoEl.addEventListener('error', function () {
      if (!activeFeatureId) return;
      showError('The video stream could not be loaded. Please try again in a moment.');
    });

    // Escape key & Tab focus trap
    document.addEventListener('keydown', function (e) {
      if (!modalEl || !modalEl.classList.contains('is-open')) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        close();
        return;
      }
      if (e.key === 'Tab') {
        const focusables = modalEl.querySelectorAll('button:not([disabled]), [href], video[controls], iframe, [tabindex]:not([tabindex="-1"])');
        const visible = Array.prototype.filter.call(focusables, function (el) {
          return el.offsetParent !== null;
        });
        if (visible.length === 0) return;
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

  function showError(msg) {
    if (!statusEl) return;
    statusTextEl.textContent = msg || 'Unable to play this video right now.';
    statusEl.classList.add('is-visible');
  }

  function hideError() {
    if (!statusEl) return;
    statusEl.classList.remove('is-visible');
  }

  function resetMedia() {
    if (videoEl) {
      try { videoEl.pause(); } catch (_) {}
      try { videoEl.currentTime = 0; } catch (_) {}
      videoEl.removeAttribute('src');
      videoEl.removeAttribute('poster');
      try { videoEl.load(); } catch (_) {}
      videoEl.style.display = 'none';
    }
    if (iframeEl) {
      iframeEl.removeAttribute('src');
      iframeEl.style.display = 'none';
    }
    hideError();
  }

  function loadMediaForFeature(feature) {
    resetMedia();
    if (!feature || !feature.videoUrl) {
      showError('No video URL configured for this feature yet.');
      return;
    }

    if (isEmbedUrl(feature.videoUrl)) {
      iframeEl.style.display = 'block';
      iframeEl.src = feature.videoUrl;
    } else {
      videoEl.style.display = 'block';
      if (feature.posterUrl) videoEl.setAttribute('poster', feature.posterUrl);
      videoEl.src = feature.videoUrl;
      const playPromise = videoEl.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(function () {
          // Autoplay may be blocked by browser policy; native controls remain ready
        });
      }
    }
  }

  function open(featureId) {
    const feature = featuresMap[featureId];
    if (!feature) return;

    ensureModalDom();
    lastFocusedEl = document.activeElement;
    activeFeatureId = featureId;

    titleEl.textContent = feature.title || 'Feature Walkthrough';
    descEl.textContent = feature.description || '';

    loadMediaForFeature(feature);

    modalEl.classList.add('is-open');
    modalEl.setAttribute('aria-hidden', 'false');
    document.body.style.overflow = 'hidden';

    setTimeout(function () {
      if (closeBtnEl) closeBtnEl.focus();
    }, 30);
  }

  function close() {
    if (!modalEl || !modalEl.classList.contains('is-open')) return;
    activeFeatureId = null;
    resetMedia();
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
