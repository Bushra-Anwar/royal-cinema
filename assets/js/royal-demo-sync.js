/**
 * Royal Cinema ERP — Cross-Page Demo Persistence & Live Sync Engine
 * Ensures all demo actions (bookings, food orders, catalog changes, command center updates)
 * persist across reloads in localStorage and sync live across open tabs/iframes.
 */
(function (global) {
  'use strict';

  const CHANNEL_NAME = 'royal_cinema_erp_sync_v1';
  const KEYS = {
    COMMAND_CENTER: 'rc_demo_command_center_v1',
    BOX_OFFICE: 'rc_demo_box_office_v1',
    FOOD_POS: 'rc_demo_food_pos_v1',
    SEAT_OCCUPANCY: 'royalCinemaSeatOccupancy',
    BOOKINGS: 'royalCinemaBookings',
    SAVED_BOOKINGS: 'royal_saved_bookings'
  };

  let bc = null;
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      bc = new BroadcastChannel(CHANNEL_NAME);
    }
  } catch (_) {}

  const listeners = new Set();

  function notifyListeners(topic, payload) {
    listeners.forEach((fn) => {
      try { fn(topic, payload); } catch (_) {}
    });
  }

  if (bc) {
    bc.onmessage = function (ev) {
      if (ev && ev.data && ev.data.topic) {
        notifyListeners(ev.data.topic, ev.data.payload);
      }
    };
  }

  global.addEventListener('storage', function (ev) {
    if (!ev || !ev.key) return;
    if (ev.key === KEYS.COMMAND_CENTER) notifyListeners('command_center', null);
    else if (ev.key === KEYS.BOX_OFFICE) notifyListeners('box_office', null);
    else if (ev.key === KEYS.FOOD_POS) notifyListeners('food_pos', null);
    else if (ev.key === KEYS.SEAT_OCCUPANCY || ev.key === KEYS.BOOKINGS) notifyListeners('bookings_updated', null);
  });

  function safeParse(raw, fallback) {
    if (!raw) return fallback;
    try {
      const parsed = JSON.parse(raw);
      return parsed !== null && parsed !== undefined ? parsed : fallback;
    } catch (_) {
      return fallback;
    }
  }

  function load(key, fallback) {
    try {
      return safeParse(localStorage.getItem(key), fallback);
    } catch (_) {
      return fallback;
    }
  }

  function save(key, value, topic) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
      if (bc && topic) {
        bc.postMessage({ topic: topic, ts: Date.now() });
      }
      return true;
    } catch (_) {
      return false;
    }
  }

  function broadcast(topic, payload) {
    try {
      if (bc) bc.postMessage({ topic: topic, payload: payload || null, ts: Date.now() });
    } catch (_) {}
  }

  function onSync(fn) {
    if (typeof fn === 'function') listeners.add(fn);
    return function () { listeners.delete(fn); };
  }

  function getSeatOccupancyMap() {
    return load(KEYS.SEAT_OCCUPANCY, {});
  }

  function markSeatsOccupied(showKey, seatCodes, bookingRecord) {
    const map = getSeatOccupancyMap();
    const key = String(showKey || 'default');
    const existing = Array.isArray(map[key]) ? map[key] : [];
    const merged = Array.from(new Set(existing.concat(seatCodes || [])));
    map[key] = merged;
    save(KEYS.SEAT_OCCUPANCY, map, 'bookings_updated');

    if (bookingRecord) {
      const bookings = load(KEYS.BOOKINGS, []);
      bookings.unshift(bookingRecord);
      save(KEYS.BOOKINGS, bookings.slice(0, 100), 'bookings_updated');
    }
    return merged;
  }

  function getBookings() {
    return load(KEYS.BOOKINGS, []);
  }

  function getFoodPosState() {
    return load(KEYS.FOOD_POS, null);
  }

  function saveFoodPosState(foodState, topic) {
    return save(KEYS.FOOD_POS, foodState, topic || 'food_pos');
  }

  function pushFoodOrder(order) {
    if (!order) return;
    const current = load(KEYS.FOOD_POS, { products: null, kdsOrders: [], ledger: [], alerts: [] }) || {};
    const orders = Array.isArray(current.kdsOrders) ? current.kdsOrders : [];
    if (!orders.some((o) => o && o.id === order.id)) {
      orders.unshift(order);
    }
    current.kdsOrders = orders.slice(0, 80);
    save(KEYS.FOOD_POS, current, 'food_order_added');
    broadcast('food_order_added', order);
  }

  global.RoyalDemoSync = {
    KEYS: KEYS,
    load: load,
    save: save,
    broadcast: broadcast,
    onSync: onSync,
    getSeatOccupancyMap: getSeatOccupancyMap,
    markSeatsOccupied: markSeatsOccupied,
    getBookings: getBookings,
    getFoodPosState: getFoodPosState,
    saveFoodPosState: saveFoodPosState,
    pushFoodOrder: pushFoodOrder
  };
})(window);
