#!/usr/bin/env node
/**
 * End-to-end check of the full stack with the REAL trained model:
 *   Python CNN-LSTM service  ->  Express backend  ->  dashboard JavaScript (jsdom)
 *
 *   npm run test:e2e
 *
 * Uses spare ports (8765 / 3765) so it can run while the normal servers are up.
 */
const { spawn } = require('child_process');
const path = require('path');
const { JSDOM } = require('jsdom');
const { resolvePython, ML_DIR } = require('./ml');

const ROOT = path.resolve(__dirname, '..');
const ML_PORT = 8765;
const WEB_PORT = 3765;
const ML_URL = `http://127.0.0.1:${ML_PORT}`;
const WEB_URL = `http://127.0.0.1:${WEB_PORT}`;
const procs = [];
let passed = 0;
let failed = 0;

function assert(cond, name, details = '') {
  if (cond) { console.log(`[PASS] ${name}`); passed++; } else { console.error(`[FAIL] ${name} ${details}`); failed++; }
}

async function waitFor(url, timeoutMs, check = (r) => r.ok) {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    try { const r = await fetch(url); if (await check(r)) return true; } catch (e) { /* not up yet */ }
    await new Promise((r) => setTimeout(r, 1000));
  }
  return false;
}

function cleanup() { procs.forEach((p) => { try { p.kill(); } catch (e) { /* gone */ } }); }

(async () => {
  console.log('=====================================================');
  console.log('END-TO-END: CNN-LSTM SERVICE -> BACKEND -> DASHBOARD');
  console.log('=====================================================');
  try {
    const py = resolvePython();
    procs.push(spawn(py.cmd, [...py.args, '-m', 'ml_service.server'], {
      cwd: ML_DIR, stdio: 'ignore',
      env: { ...process.env, ML_PORT: String(ML_PORT), ML_FETCH_REMOTE: process.env.ML_FETCH_REMOTE || 'false' }
    }));
    const mlUp = await waitFor(`${ML_URL}/health`, 180000, async (r) => r.ok && (await r.json()).status === 'ok');
    assert(mlUp, '1. Python CNN-LSTM service starts and reports healthy');
    if (!mlUp) throw new Error('ML service not healthy (did you run npm run ml:train?)');

    procs.push(spawn(process.execPath, [path.join(ROOT, 'backend', 'server.js')], {
      cwd: ROOT, stdio: 'ignore',
      env: { ...process.env, PORT: String(WEB_PORT), ML_SERVICE_URL: ML_URL, PREDICTION_SOURCE: 'auto', MONGODB_URI: process.env.E2E_MONGODB_URI || '' }
    }));
    assert(await waitFor(`${WEB_URL}/api/health`, 30000), '2. Express backend starts');

    const login = await fetch(`${WEB_URL}/api/auth/login`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'analyst', password: 'analyst123' })
    });
    const cookie = (login.headers.get('set-cookie') || '').split(';')[0];
    assert(login.ok && cookie, '3. Analyst logs in');
    const api = (p, opt = {}) => fetch(`${WEB_URL}${p}`, { ...opt, headers: { ...(opt.headers || {}), Cookie: cookie } });

    let r = await api('/api/predictions?limit=100');
    let body = await r.json();
    assert(r.ok && body.source === 'cnn-lstm-live', '4. /api/predictions is served by the live model');
    assert(Array.isArray(body.data) && body.data.length === 36, '5. Forecast covers all 36 states / UTs', `got ${body.data && body.data.length}`);
    const inRange = body.data.every((d) => d.prediction.floodProbability >= 0 && d.prediction.floodProbability <= 100
      && d.prediction.droughtProbability >= 0 && d.prediction.droughtProbability <= 100);
    assert(inRange, '6. All probabilities are within 0-100 %');
    assert(body.data.every((d) => d.forecast.length === 3), '7. Every state has lead-1/2/3 SPI-3 forecasts');

    r = await api('/api/predictions/Kerala');
    body = await r.json();
    assert(r.ok && body.data.state === 'Kerala' && body.data.isCoastal === true, '8. Single-state endpoint returns Kerala (coastal)');
    const issued = body.data.model.issuedAt;

    r = await api('/api/predictions/model/status');
    body = await r.json();
    assert(body.data.reachable === true && body.data.modelLoaded === true, '9. Model status endpoint sees the loaded model');

    r = await api('/api/predictions/model/refresh', { method: 'POST' });
    assert(r.ok, '10. Analyst can trigger a live re-forecast');
    r = await api('/api/predictions/Kerala');
    body = await r.json();
    assert(body.data.model.issuedAt >= issued, '11. Backend serves the refreshed forecast issue');

    // ---- Dashboard JavaScript against the live backend -----------------------------
    const html = await (await api('/')).text();
    const dom = new JSDOM(html, {
      url: `${WEB_URL}/`, runScripts: 'dangerously', pretendToBeVisual: true,
      beforeParse(window) {
        window.fetch = (u, o = {}) => fetch(new URL(u, WEB_URL), { ...o, headers: { ...(o.headers || {}), Cookie: cookie } });
        window.scrollTo = () => {};
      }
    });
    const w = dom.window;
    let synced = 0;
    for (let i = 0; i < 20 && synced < 36; i++) {
      await new Promise((res) => setTimeout(res, 500));
      synced = w.IN_COAST ? w.IN_COAST.predictionCache.size : 0;
    }
    assert(synced === 36, '12. Dashboard synchronised all 36 live predictions on load', `cache=${synced}`);
    await w.IN_COAST.updateActiveState('Tamil Nadu');
    const badge = w.document.getElementById('panel-data-source-badge').textContent;
    const flood = w.document.getElementById('panel-flood-val').textContent;
    const apiTN = (await (await api('/api/predictions/Tamil%20Nadu')).json()).data.prediction.floodProbability;
    assert(badge.startsWith('CNN-LSTM live'), '13. Panel badge shows the live CNN-LSTM source', badge);
    assert(flood === `${apiTN.toFixed(1)}%`, '14. Panel flood value equals model output for Tamil Nadu', `${flood} vs ${apiTN}`);
    const rows = [...w.document.querySelectorAll('#risk-ranking-tbody tr')].length;
    assert(rows === 9, '15. Coastal ranking table rebuilt from live data');

    const all = (await (await api('/api/predictions?isCoastal=true')).json()).data;
    const maxFlood = Math.max(...all.map((d) => d.prediction.floodProbability));
    const maxDrought = Math.max(...all.map((d) => d.prediction.droughtProbability));
    const cardFlood = w.document.getElementById('card-flood-val').textContent;
    const cardDrought = w.document.getElementById('card-drought-val').textContent;
    assert(cardFlood === `${maxFlood.toFixed(1)}%`, '16. Top flood card shows the highest live coastal flood probability', `${cardFlood} vs ${maxFlood}`);
    assert(cardDrought === `${maxDrought.toFixed(1)}%`, '17. Top drought card shows the highest live coastal drought probability', `${cardDrought} vs ${maxDrought}`);
    const hdr = w.document.getElementById('hdr-data-date').textContent;
    assert(hdr.startsWith('Data through ') && !hdr.includes('15 September 2026'), '18. Header date replaced by the model data month', hdr);
    const oniCard = w.document.getElementById('card-enso-oni').textContent;
    assert(/^ONI [+-]\d/.test(oniCard), '19. ENSO card shows the live ONI value', oniCard);

    // ---- Live history charts -------------------------------------------------------
    const waitFor2 = async (fn, ms = 10000) => { const t = Date.now(); while (Date.now() - t < ms) { if (fn()) return true; await new Promise((r2) => setTimeout(r2, 200)); } return false; };
    const hasSvg = (id) => !!w.document.querySelector(`#${id} svg`);
    await waitFor2(() => hasSvg('drought-hist-chart'));
    assert(['overview-hist-chart', 'flood-hist-chart', 'drought-hist-chart', 'trends-precip-chart', 'trends-oni-chart'].every(hasSvg), '20. All history charts rendered as live SVG charts');
    const histTN = (await (await api('/api/history/Tamil%20Nadu?months=60')).json()).data;
    assert(histTN.months.length === 60 && histTN.state === 'Tamil Nadu', '21. /api/history returns 60 months for Tamil Nadu');
    const rainTxt = w.document.getElementById('flood-kpi-rain').textContent;
    assert(rainTxt === `${histTN.rainfallMm[59].toFixed(1)} mm`, '22. Flood view rainfall KPI = latest CHIRPS month', `${rainTxt}`);
    const pts = (id) => (w.document.querySelector(`#${id} polyline`).getAttribute('points') || '').trim().split(/\s+/).length;
    const before = pts('flood-hist-chart');
    w.document.querySelector('.flood-range-btn[data-range="60M"]').click();
    const after = pts('flood-hist-chart');
    assert(before === 12 && after === 60, '23. Range buttons change the chart window (12 -> 60 months)', `${before} -> ${after}`);
    await w.IN_COAST.updateActiveState('Gujarat');
    await waitFor2(() => (w.document.getElementById('flood-hist-state').textContent || '').includes('Gujarat'));
    const histGJ = (await (await api('/api/history/Gujarat?months=60')).json()).data;
    assert(w.document.getElementById('flood-kpi-rain').textContent === `${histGJ.rainfallMm[59].toFixed(1)} mm`, '24. Charts and KPIs follow the selected state (Gujarat)');
    assert(w.document.querySelectorAll("#trends-forecast-chart .font-data-tabular").length === 3, '25. Forecast card shows 3 lead months');
    const doc = w.document;
    const gone = ['Sample data', 'ERA5-Land 2m Thermal Anomaly', 'SMAP Soil Moisture Saturation Curve', 'MODIS Canopy NDVI Cycle', 'Root-Zone Moisture', 'Antecedent Saturation', 'Southern Oscillation Index'];
    assert(gone.every(t => !doc.body.innerHTML.includes(t)), '26. Unconnected sample cards removed', gone.filter(t => doc.body.innerHTML.includes(t)).join(', '));
    assert(['flood-k3-spark', 'flood-k4-spark', 'drought-k2-spark', 'drought-k3-spark'].every(id => doc.querySelector(`#${id} svg`)) && doc.querySelectorAll('#drought-k4-spark [title]').length === 12, '27. Replacement KPI cards show live sparklines and a 12-month strip');
    const spiGJ = histGJ.spi3[59];
    assert(doc.getElementById('drought-k2-val').textContent === `${spiGJ >= 0 ? '+' : ''}${spiGJ.toFixed(2)}`, '28. Observed SPI-3 card = latest model SPI-3', doc.getElementById('drought-k2-val').textContent);
    assert(/^r = [+-]\d\.\d\d$/.test(doc.getElementById('tele-corr-val').textContent) && /months/.test(doc.getElementById('tele-run-val').textContent), '29. Teleconnection cards computed from live ONI and SPI-3');
    assert(hasSvg('trends-spi-chart'), '30. Climate Trends SPI-3 chart rendered');
    w.close();
  } catch (err) {
    console.error('E2E error:', err.message);
    failed++;
  } finally {
    cleanup();
  }
  console.log('=====================================================');
  console.log(`E2E RESULTS: ${passed} PASSED, ${failed} FAILED`);
  console.log('=====================================================');
  process.exit(failed ? 1 : 0);
})();
