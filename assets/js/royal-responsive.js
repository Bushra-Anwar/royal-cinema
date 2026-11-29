/* Royal Cinema ERP — Universal Responsive Table & Mobile Drawer Controller */
(function initRoyalResponsive() {
  function wrapTables() {
    document.querySelectorAll('table').forEach((tbl) => {
      if (tbl.closest('.rc-table-scroll') || tbl.closest('.table-scroll-wrap') || tbl.closest('.overflow-x-auto')) {
        return;
      }
      const wrapper = document.createElement('div');
      wrapper.className = 'rc-table-scroll';
      tbl.parentNode.insertBefore(wrapper, tbl);
      wrapper.appendChild(tbl);
    });
  }

  function initSidebarDrawer() {
    const sidebar = document.querySelector('.portal-sidebar, aside.sidebar');
    if (!sidebar) return;
    // Skip if page already has its own sidebar toggle
    if (document.getElementById('sidebarToggle') || document.querySelector('.rc-hamburger-btn')) return;

    const backdrop = document.createElement('div');
    backdrop.className = 'rc-drawer-backdrop';
    document.body.appendChild(backdrop);

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'rc-hamburger-btn';
    btn.setAttribute('aria-label', 'Toggle navigation menu');
    btn.innerHTML = '&#9776;';

    const header = document.querySelector('.portal-header, .topbar, header');
    if (header) {
      header.insertBefore(btn, header.firstChild);
    } else {
      btn.style.position = 'fixed';
      btn.style.top = '12px';
      btn.style.left = '12px';
      btn.style.zIndex = '1000';
      document.body.appendChild(btn);
    }

    function toggleDrawer(force) {
      const open = typeof force === 'boolean' ? force : !sidebar.classList.contains('rc-open');
      sidebar.classList.toggle('rc-open', open);
      backdrop.classList.toggle('open', open);
    }

    btn.addEventListener('click', () => toggleDrawer());
    backdrop.addEventListener('click', () => toggleDrawer(false));

    sidebar.querySelectorAll('a, button, .nav-item').forEach((item) => {
      item.addEventListener('click', () => {
        if (window.innerWidth <= 1024) toggleDrawer(false);
      });
    });
  }

  function initHeaderHamburger() {
    if (document.querySelector('.portal-sidebar, aside.sidebar')) return;
    const header = document.querySelector('header, nav.navbar, .navbar');
    if (!header) return;
    const navLinks = header.querySelector('.nav-links, .header-nav, nav ul');
    if (!navLinks || header.querySelector('.rc-hamburger-btn')) return;

    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'rc-hamburger-btn';
    btn.setAttribute('aria-label', 'Toggle menu');
    btn.innerHTML = '&#9776;';
    header.appendChild(btn);

    btn.addEventListener('click', () => {
      navLinks.classList.toggle('rc-mobile-nav-open');
    });

    navLinks.querySelectorAll('a, button').forEach((el) => {
      el.addEventListener('click', () => navLinks.classList.remove('rc-mobile-nav-open'));
    });
  }

  function runAll() {
    wrapTables();
    initSidebarDrawer();
    initHeaderHamburger();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', runAll);
  } else {
    runAll();
  }
})();
