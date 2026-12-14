/**
 * Royal Cinema ERP — Shared Zero-Reload Cross-Tab & Visibility-Aware Live Sync Utility
 * Security: Never transmits auth tokens, passwords, or sensitive customer PII.
 */
(function (global) {
  if (global.RoyalLiveSync) return;

  const SENDER_ID = 'tab_' + Math.random().toString(36).slice(2, 10);
  const CHANNEL_NAME = 'royal_cinema_sync';
  const STORAGE_PING_KEY = 'rc_sync_ping';
  const listeners = new Map();

  let bc = null;
  try {
    if (typeof BroadcastChannel === 'function') {
      bc = new BroadcastChannel(CHANNEL_NAME);
      bc.addEventListener('message', (ev) => {
        dispatchIncoming(ev && ev.data);
      });
    }
  } catch (_) {}

  try {
    global.addEventListener('storage', (ev) => {
      if (ev.key === STORAGE_PING_KEY && ev.newValue) {
        try {
          dispatchIncoming(JSON.parse(ev.newValue));
        } catch (_) {}
      }
    });
  } catch (_) {}

  function dispatchIncoming(msg) {
    if (!msg || typeof msg !== 'object' || msg.senderId === SENDER_ID) return;
    const topic = String(msg.topic || '');
    const set = listeners.get(topic);
    if (set) {
      set.forEach((fn) => {
        try { fn(msg.meta || {}); } catch (_) {}
      });
    }
    const wild = listeners.get('*');
    if (wild) {
      wild.forEach((fn) => {
        try { fn(topic, msg.meta || {}); } catch (_) {}
      });
    }
  }

  function emit(topic, meta = {}) {
    const payload = {
      senderId: SENDER_ID,
      topic: String(topic || ''),
      meta: {
        ts: Date.now(),
        action: meta.action || null,
        entityId: meta.entityId || null
      }
    };
    try { if (bc) bc.postMessage(payload); } catch (_) {}
    try { localStorage.setItem(STORAGE_PING_KEY, JSON.stringify(payload)); } catch (_) {}
  }

  function on(topic, handler) {
    if (typeof handler !== 'function') return () => {};
    if (!listeners.has(topic)) listeners.set(topic, new Set());
    listeners.get(topic).add(handler);
    return () => {
      const s = listeners.get(topic);
      if (s) s.delete(handler);
    };
  }

  function debounce(fn, delayMs = 220) {
    let timer = null;
    return function (...args) {
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        fn.apply(this, args);
      }, delayMs);
    };
  }

  function createPoller({ fn, intervalMs = 15000, shouldPoll = () => true }) {
    let timerId = null;
    let running = false;
    let inFlight = false;

    async function tick() {
      if (!running || inFlight || document.hidden) return;
      try {
        if (typeof shouldPoll === 'function' && !shouldPoll()) return;
      } catch (_) {
        return;
      }
      inFlight = true;
      try {
        await fn();
      } catch (_) {
        // Silently ignore transient poll errors; never trigger full page reload
      } finally {
        inFlight = false;
      }
    }

    function onVisChange() {
      if (!document.hidden && running) tick();
    }

    return {
      start() {
        if (running) return;
        running = true;
        document.addEventListener('visibilitychange', onVisChange);
        timerId = setInterval(tick, Math.max(5000, intervalMs));
      },
      stop() {
        running = false;
        if (timerId) { clearInterval(timerId); timerId = null; }
        document.removeEventListener('visibilitychange', onVisChange);
      },
      trigger() {
        return tick();
      }
    };
  }

  global.RoyalLiveSync = { emit, on, debounce, createPoller };
})(window);
