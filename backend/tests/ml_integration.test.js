/**
 * IN-COAST GIS - Coastal India Climate Risk Observatory
 * CNN-LSTM Model Integration Test Suite
 *
 * Starts a mock ML inference service (same JSON contract as ml_service/server.py)
 * and verifies that the Express prediction API serves the live model output,
 * falls back correctly when the model is down, exposes model status/refresh,
 * and persists each forecast issue to MongoDB exactly once.
 */

const http = require('http');
const config = require('../config/env');
const dbManager = require('../config/db');
const mlService = require('../services/mlService');
const app = require('../server');

const ISSUE_1 = '2026-12-11T10:00:00+00:00';
const ISSUE_2 = '2026-12-11T11:00:00+00:00';

function mockForecast(issuedAt) {
  const mk = (state, isCoastal, flood, drought) => ({
    state,
    isCoastal,
    region: isCoastal ? 'Malabar Coast' : 'Inland / Island Region',
    spatial: { latitude: 10.5, longitude: 76.2 },
    prediction: { floodProbability: flood, droughtProbability: drought, modelVersion: 'cnn-lstm-spi3-v1-demo', climatePhase: 'El Niño (ONI +0.65)' },
    environmental: { rainfall: 154.3 },
    observed: { month: '2026-11', rainfallMm: 154.3, rainfall3mMm: 600.1, spi3: -0.4 },
    forecast: [
      { lead: 1, targetMonth: '2026-12', spi3Mean: 0.2, spi3Std: 0.6, wetProbability: flood, dryProbability: drought },
      { lead: 2, targetMonth: '2027-01', spi3Mean: 0.3, spi3Std: 0.8, wetProbability: 20.1, dryProbability: 5.2 },
      { lead: 3, targetMonth: '2027-02', spi3Mean: 0.5, spi3Std: 0.9, wetProbability: 29.0, dryProbability: 3.9 }
    ]
  });
  return {
    issuedAt,
    dataThrough: '2026-11',
    oni: 0.65,
    oniSource: 'synthetic ONI (offline)',
    trainingMode: 'synthetic',
    isDemo: true,
    modelVersion: 'cnn-lstm-spi3-v1',
    states: [mk('Kerala', true, 20.8, 10.1), mk('Tamil Nadu', true, 51.9, 0.2), mk('Rajasthan', false, 3.0, 30.0)]
  };
}

async function run() {
  console.log('=====================================================');
  console.log('RUNNING: CNN-LSTM MODEL INTEGRATION TEST SUITE');
  console.log('=====================================================');
  let passed = 0;
  let failed = 0;
  const assert = (cond, name, details = '') => {
    if (cond) { console.log(`[PASS] ${name}`); passed++; } else { console.error(`[FAIL] ${name} ${details}`); failed++; }
  };

  // ---- Mock ML service -------------------------------------------------------
  let issue = ISSUE_1;
  let forecastCalls = 0;
  let refreshCalls = 0;
  let historyCalls = 0;
  const ml = http.createServer((req, res) => {
    res.setHeader('Content-Type', 'application/json');
    if (req.url === '/forecast') { forecastCalls++; return res.end(JSON.stringify(mockForecast(issue))); }
    if (req.url.startsWith('/history/')) {
      const st = decodeURIComponent(req.url.split('/')[2].split('?')[0]);
      if (st.toLowerCase() !== 'kerala') { res.statusCode = 404; return res.end('{}'); }
      historyCalls++;
      const n = Number(new URL(req.url, 'http://x').searchParams.get('months'));
      const arr = (v) => Array.from({ length: n }, () => v);
      return res.end(JSON.stringify({ state: 'Kerala', months: arr('2026-10'), rainfallMm: arr(100), normalMm: arr(120), spi3: arr(-0.5), oni: arr(1.1), forecast: [], dataThrough: '2026-10' }));
    }
    if (req.url === '/health') return res.end(JSON.stringify({ status: 'ok', modelLoaded: true, trainingMode: 'synthetic', isDemo: true, issuedAt: issue }));
    if (req.url === '/refresh' && req.method === 'POST') { refreshCalls++; issue = ISSUE_2; return res.end(JSON.stringify({ status: 'refreshed', issuedAt: issue })); }
    res.statusCode = 404; res.end('{}');
  });
  await new Promise(r => ml.listen(0, '127.0.0.1', r));

  const saved = { url: config.ML_SERVICE_URL, source: config.PREDICTION_SOURCE, ttl: config.ML_CACHE_TTL_MS };
  config.ML_SERVICE_URL = `http://127.0.0.1:${ml.address().port}`;
  config.PREDICTION_SOURCE = 'auto';
  config.ML_CACHE_TTL_MS = 60000;
  dbManager.setMockConnection(null, null);
  mlService._resetForTests();

  const server = http.createServer(app);
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;

  try {
    // ---- Auth ------------------------------------------------------------------
    const unauth = await fetch(`${base}/api/predictions`);
    assert(unauth.status === 401, '1. Live predictions still require authentication (401)');

    const login = await fetch(`${base}/api/auth/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'admin123' })
    });
    const cookie = (login.headers.get('set-cookie') || '').split(';')[0];
    assert(login.status === 200 && cookie.startsWith('auth_token='), '2. Admin login (in-memory mode) issues session cookie');
    const get = (p) => fetch(`${base}${p}`, { headers: { Cookie: cookie } });

    // ---- Live list ----------------------------------------------------------------
    let r = await get('/api/predictions');
    let body = await r.json();
    assert(r.status === 200 && body.success === true, '3. GET /api/predictions returns 200 with MongoDB disconnected');
    assert(body.source === 'cnn-lstm-live', '4. Response is tagged source=cnn-lstm-live');
    assert(Array.isArray(body.data) && body.data.length === 3, '5. All model states returned');
    const kl = body.data.find(d => d.state === 'Kerala');
    assert(kl && kl.prediction.floodProbability === 20.8 && kl.prediction.droughtProbability === 10.1, '6. Probabilities mapped to prediction.floodProbability / droughtProbability');
    assert(kl && Array.isArray(kl.forecast) && kl.forecast.length === 3, '7. Lead 1-3 forecasts included');
    assert(kl && kl.model && kl.model.isDemo === true && kl.model.issuedAt === ISSUE_1, '8. Model issue metadata included (issuedAt, isDemo)');
    assert(kl && kl._id === undefined, '9. No MongoDB _id leaked');

    r = await get('/api/predictions?isCoastal=true');
    body = await r.json();
    assert(body.data.length === 2 && body.data.every(d => d.isCoastal), '10. isCoastal filter applied to live output');

    // ---- Single state -----------------------------------------------------------
    r = await get('/api/predictions/tamil%20nadu');
    body = await r.json();
    assert(r.status === 200 && body.data.state === 'Tamil Nadu', '11. GET /api/predictions/:state is case-insensitive');
    r = await get('/api/predictions/Atlantis');
    assert(r.status === 404, '12. Unknown state returns 404 (not 503) when the model is up');
    assert(forecastCalls === 1, '13. Forecast cached in backend (1 upstream call for 4 requests)', `calls=${forecastCalls}`);

    // ---- Status + refresh -----------------------------------------------------------
    r = await get('/api/predictions/model/status');
    body = await r.json();
    assert(r.status === 200 && body.data.reachable === true && body.data.isDemo === true, '14. Model status endpoint reports reachable service');
    r = await fetch(`${base}/api/predictions/model/refresh`, { method: 'POST', headers: { Cookie: cookie } });
    body = await r.json();
    assert(r.status === 200 && refreshCalls === 1, '15. Admin can trigger a model refresh');
    r = await get('/api/predictions/Kerala');
    body = await r.json();
    assert(body.data.model.issuedAt === ISSUE_2, '16. Backend cache invalidated after refresh (new issue served)');

    // ---- History for charts --------------------------------------------------------
    r = await get('/api/history/Kerala?months=24');
    body = await r.json();
    assert(r.status === 200 && body.data.months.length === 24 && body.data.rainfallMm.length === 24, '16a. GET /api/history/:state returns the requested window');
    await get('/api/history/Kerala?months=24');
    assert(historyCalls === 1, '16b. History cached in backend', `calls=${historyCalls}`);
    r = await get('/api/history/Atlantis');
    assert(r.status === 404, '16c. Unknown state history -> 404');
    r = await fetch(`${base}/api/history/Kerala`);
    assert(r.status === 401, '16d. History requires authentication');

    // ---- Persistence (unit level, mock MongoDB) ------------------------------------
    const inserted = [];
    const mockDb = { collection: () => ({ insertMany: async (docs) => { inserted.push(...docs); return { insertedCount: docs.length }; } }) };
    dbManager.setMockConnection({}, mockDb);
    mlService._resetForTests();
    const n1 = await mlService.persistForecast(mockForecast(ISSUE_1));
    const n2 = await mlService.persistForecast(mockForecast(ISSUE_1));
    const n3 = await mlService.persistForecast(mockForecast(ISSUE_2));
    assert(n1 === 3 && n2 === 0 && n3 === 3, '17. Each forecast issue persisted once per state', `${n1},${n2},${n3}`);
    assert(inserted.every(d => d.source === 'cnn-lstm-live' && d.createdAt instanceof Date), '18. Persisted docs tagged with source and createdAt');
    dbManager.setMockConnection(null, null);

    // ---- Fallbacks when the model is down -----------------------------------------
    await new Promise(r2 => ml.close(r2));
    mlService._resetForTests();
    r = await get('/api/predictions');
    assert(r.status === 503, '19. Model down + MongoDB down -> 503 (frontend uses local fallback)');
    config.PREDICTION_SOURCE = 'ml';
    r = await get('/api/predictions/Kerala');
    body = await r.json();
    assert(r.status === 503 && body.error === 'Prediction model service unavailable', '20. ML-only mode reports model unavailable');
    r = await get('/api/predictions/model/status');
    body = await r.json();
    assert(body.data.reachable === false, '21. Status endpoint reports unreachable model');
    r = await get('/api/history/Kerala?months=12');
    assert(r.status === 503, '21b. History reports 503 when the model is down');
    config.PREDICTION_SOURCE = 'db';
    assert(mlService.isEnabled() === false, '22. PREDICTION_SOURCE=db disables the model client');
  } finally {
    config.ML_SERVICE_URL = saved.url;
    config.PREDICTION_SOURCE = saved.source;
    config.ML_CACHE_TTL_MS = saved.ttl;
    await new Promise(r => server.close(r));
    if (ml.listening) await new Promise(r => ml.close(r));
  }

  console.log('=====================================================');
  console.log(`ML INTEGRATION TEST RESULTS: ${passed} PASSED, ${failed} FAILED`);
  console.log('=====================================================');
  process.exit(failed > 0 ? 1 : 0);
}

run().catch((err) => {
  console.error('ML integration test crashed:', err);
  process.exit(1);
});
