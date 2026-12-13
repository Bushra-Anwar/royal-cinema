/**
 * Royal Cinema ERP — Repeatable Concurrency & Load Test Suite
 *
 * Usage:
 *   node Backend/scripts/load-test.cjs              # In-process router benchmark (50, 200, 500, 1000 concurrent)
 *   node Backend/scripts/load-test.cjs --url http://localhost:3000  # Live HTTP server benchmark
 */
const { EventEmitter } = require('node:events');
const http = require('node:http');
const https = require('node:https');

const args = process.argv.slice(2);
const urlIdx = args.indexOf('--url');
const targetBaseUrl = urlIdx >= 0 ? String(args[urlIdx + 1] || '').replace(/\/+$/, '') : '';
const levels = [50, 200, 500, 1000];

function percentile(sorted, p) {
  if (!sorted.length) return 0;
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return Number(sorted[idx].toFixed(2));
}

function setupInProcessRouter() {
  const db = require('../backend/database/db');
  db.readJson = () => [];
  db.writeJson = () => {};
  db.initStorage = async () => {};
  db.flushWrites = async () => {};
  db.getCompanies = () => [{ id: 'comp_1', name: 'Royal Cinema', status: 'active', branches: [{ id: 'br_1', name: 'Main' }], subscription: { planName: 'Enterprise', status: 'Active' } }];
  db.getUsers = () => [];
  db.getFoodProducts = () => [{ id: 'fp_1', name: 'Popcorn', price: 220, stock: 50, category: 'POPCORN' }];
  db.getFoodOrders = () => [];
  db.getBookings = () => [];
  db.getAuditLogs = () => [];
  db.saveAuditLogs = () => {};
  db.getCinemaScreens = () => [];
  db.getCinemaLayouts = () => [];

  const tokenService = require('../backend/services/tokenService');
  const { handleApiRequest } = require('../backend/routes/apiRouter');
  const custToken = tokenService.signSessionToken({ userId: 'cust_load_1', role: 'CUSTOMER', email: 'load@royalcinema.in' }).token;

  return {
    custToken,
    dispatch(path, token) {
      return new Promise((resolve) => {
        const start = process.hrtime.bigint();
        const req = new EventEmitter();
        req.method = 'GET';
        req.url = path;
        req.headers = { host: 'localhost:3000', 'x-forwarded-for': '127.0.0.' + ((Math.random() * 250) | 0) };
        if (token) req.headers.authorization = 'Bearer ' + token;
        req.socket = { remoteAddress: '127.0.0.1' };
        const res = {
          statusCode: 200,
          headers: {},
          setHeader(k, v) { this.headers[k] = v; },
          writeHead(code, h) { this.statusCode = code; Object.assign(this.headers, h || {}); },
          end() {
            const ms = Number(process.hrtime.bigint() - start) / 1e6;
            resolve({ status: this.statusCode, ms });
          }
        };
        handleApiRequest(req, res).catch(() => {
          const ms = Number(process.hrtime.bigint() - start) / 1e6;
          resolve({ status: 500, ms });
        });
        req.emit('end');
      });
    }
  };
}

function httpDispatch(fullUrl, token) {
  return new Promise((resolve) => {
    const start = process.hrtime.bigint();
    const lib = fullUrl.startsWith('https://') ? https : http;
    const req = lib.request(fullUrl, {
      method: 'GET',
      headers: token ? { Authorization: 'Bearer ' + token } : {}
    }, (res) => {
      res.on('data', () => {});
      res.on('end', () => {
        const ms = Number(process.hrtime.bigint() - start) / 1e6;
        resolve({ status: res.statusCode, ms });
      });
    });
    req.on('error', () => {
      const ms = Number(process.hrtime.bigint() - start) / 1e6;
      resolve({ status: 599, ms });
    });
    req.end();
  });
}

async function runBatch(concurrency, runner, custToken) {
  const endpoints = [
    { path: '/api/health', token: null },
    { path: '/api/food-products/public', token: null },
    { path: '/api/qr-food-orders/my-orders', token: custToken }
  ];
  const t0 = process.hrtime.bigint();
  const tasks = Array.from({ length: concurrency }, (_, i) => {
    const ep = endpoints[i % endpoints.length];
    return runner(ep.path, ep.token);
  });
  const results = await Promise.all(tasks);
  const totalMs = Number(process.hrtime.bigint() - t0) / 1e6;
  const latencies = results.map(r => r.ms).sort((a, b) => a - b);
  const errors = results.filter(r => r.status >= 500 || r.status === 429).length;
  const mem = process.memoryUsage();
  return {
    concurrency,
    totalMs: Number(totalMs.toFixed(1)),
    rps: Math.round((concurrency / totalMs) * 1000),
    errorCount: errors,
    errorRatePct: Number(((errors / concurrency) * 100).toFixed(2)),
    p50Ms: percentile(latencies, 50),
    p95Ms: percentile(latencies, 95),
    p99Ms: percentile(latencies, 99),
    maxMs: percentile(latencies, 100),
    heapUsedMb: Math.round(mem.heapUsed / 1048576),
    rssMb: Math.round(mem.rss / 1048576)
  };
}

(async () => {
  const mode = targetBaseUrl ? `LIVE_HTTP (${targetBaseUrl})` : 'IN_PROCESS_ROUTER (mocked DB)';
  console.log(`Royal Cinema ERP Load Test — Mode: ${mode}`);

  let runner;
  let custToken = '';
  if (targetBaseUrl) {
    runner = (p, t) => httpDispatch(targetBaseUrl + p, t);
  } else {
    const inProc = setupInProcessRouter();
    custToken = inProc.custToken;
    runner = inProc.dispatch;
  }

  const summary = [];
  for (const c of levels) {
    const stats = await runBatch(c, runner, custToken);
    summary.push(stats);
    console.log(JSON.stringify(stats));
  }
  console.log('LOAD TEST COMPLETE');
  process.exit(0);
})();
