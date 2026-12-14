/**
 * Royal Cinema ERP — Global Standard Lucide Icon System
 * Single source of truth for icon names, sizes, stroke widths, and dynamic hydration.
 */
(function initRoyalIcons(global) {
  'use strict';

  const MAP = {
    kiosk: 'monitor-smartphone',
    foodPos: 'utensils',
    foodMenu: 'chef-hat',
    boxOffice: 'ticket',
    ebill: 'receipt',
    subscription: 'credit-card',
    saasConsole: 'layout-dashboard',
    publicWebsite: 'globe',
    profile: 'user-round',
    myTickets: 'ticket-check',
    myOrders: 'shopping-bag',
    orderTracking: 'package-search',
    support: 'headset',
    settings: 'settings',
    notifications: 'bell',
    search: 'search',
    add: 'plus',
    edit: 'pencil',
    delete: 'trash-2',
    save: 'save',
    download: 'download',
    upload: 'upload',
    close: 'x',
    back: 'arrow-left',
    forward: 'arrow-right',
    logout: 'log-out',
    refresh: 'refresh-cw',
    filter: 'filter',
    calendar: 'calendar',
    location: 'map-pin',
    branch: 'building-2',
    payment: 'wallet',
    security: 'shield-check',
    legal: 'scale',
    reports: 'chart-no-axes-combined'
  };

  const SIZES = {
    sidebar: 20,
    header: 18,
    button: 16,
    table: 16,
    close: 20,
    feature: 22
  };

  function icon(nameOrKey, sizeKeyOrPx, extraClass) {
    const iconName = MAP[nameOrKey] || nameOrKey;
    const px = typeof sizeKeyOrPx === 'number' ? sizeKeyOrPx : (SIZES[sizeKeyOrPx] || 16);
    const cls = extraClass ? `rc-icon ${extraClass}` : 'rc-icon';
    return `<i data-lucide="${iconName}" class="${cls}" style="width:${px}px;height:${px}px;" aria-hidden="true"></i>`;
  }

  let renderTimer = null;
  function renderAll() {
    if (!global.lucide || typeof global.lucide.createIcons !== 'function') return;
    if (renderTimer) clearTimeout(renderTimer);
    renderTimer = setTimeout(() => {
      try {
        global.lucide.createIcons({ attrs: { 'stroke-width': '1.9' } });
      } catch (_) {}
    }, 16);
  }

  function ensureLucideLoaded() {
    if (global.lucide && typeof global.lucide.createIcons === 'function') {
      renderAll();
      return;
    }
    if (document.querySelector('script[data-royal-lucide="1"]')) return;
    const s = document.createElement('script');
    s.src = 'https://unpkg.com/lucide@latest/dist/umd/lucide.min.js';
    s.defer = true;
    s.setAttribute('data-royal-lucide', '1');
    s.onload = renderAll;
    document.head.appendChild(s);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', ensureLucideLoaded);
  } else {
    ensureLucideLoaded();
  }

  if (typeof MutationObserver !== 'undefined') {
    const obs = new MutationObserver((mutations) => {
      for (const m of mutations) {
        if (m.addedNodes && m.addedNodes.length) {
          for (const n of m.addedNodes) {
            if (n.nodeType === 1 && (n.hasAttribute?.('data-lucide') || n.querySelector?.('[data-lucide]'))) {
              renderAll();
              return;
            }
          }
        }
      }
    });
    if (document.body) {
      obs.observe(document.body, { childList: true, subtree: true });
    } else {
      document.addEventListener('DOMContentLoaded', () => {
        if (document.body) obs.observe(document.body, { childList: true, subtree: true });
      });
    }
  }

  global.RoyalIcons = { MAP, SIZES, icon, renderAll };
})(window);
