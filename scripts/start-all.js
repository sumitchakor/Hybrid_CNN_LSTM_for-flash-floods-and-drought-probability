#!/usr/bin/env node
/**
 * One command to run the whole system:
 *   1. trains the demo CNN-LSTM if no model artifacts exist yet,
 *   2. starts the Python inference service (FastAPI, :8000) and waits until it is healthy,
 *   3. starts the Node/Express backend + dashboard (:3000) pointed at it.
 *
 *   npm run start:all
 */
const { spawn, spawnSync } = require('child_process');
const fs = require('fs');
const path = require('path');
const { resolvePython, ML_DIR } = require('./ml');

const ROOT = path.resolve(__dirname, '..');
const ML_PORT = process.env.ML_PORT || '8000';
const ML_URL = process.env.ML_SERVICE_URL || `http://127.0.0.1:${ML_PORT}`;
const children = [];

function shutdown(code = 0) {
  children.forEach((c) => { try { c.kill(); } catch (e) { /* already gone */ } });
  process.exit(code);
}
process.on('SIGINT', () => shutdown(0));
process.on('SIGTERM', () => shutdown(0));

async function waitForHealth(timeoutMs = 180000) {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    try {
      const r = await fetch(`${ML_URL}/health`);
      if (r.ok) {
        const h = await r.json();
        if (h.status === 'ok') return h;
        if (h.error) throw new Error(h.error);
      }
    } catch (e) {
      if (e.message && !/fetch failed|ECONNREFUSED/i.test(e.message)) throw e;
    }
    await new Promise((r) => setTimeout(r, 1500));
  }
  throw new Error(`ML service did not become healthy at ${ML_URL}`);
}

(async () => {
  const py = resolvePython();
  if (!fs.existsSync(path.join(ML_DIR, 'artifacts', 'model.keras'))) {
    console.log('[start-all] No trained model found - training the demo CNN-LSTM (about 1-3 minutes) ...');
    const r = spawnSync(py.cmd, [...py.args, '-m', 'ml_service.train', '--mode', 'synthetic'], { cwd: ML_DIR, stdio: 'inherit' });
    if (r.status !== 0) shutdown(r.status || 1);
  }

  console.log(`[start-all] Starting CNN-LSTM inference service on ${ML_URL} ...`);
  const mlProc = spawn(py.cmd, [...py.args, '-m', 'ml_service.server'], {
    cwd: ML_DIR, stdio: 'inherit', env: { ...process.env, ML_PORT }
  });
  children.push(mlProc);
  mlProc.on('exit', (code) => { console.error(`[start-all] ML service exited (${code})`); shutdown(code || 1); });

  try {
    const h = await waitForHealth();
    console.log(`[start-all] Model ready: ${h.modelVersion} (${h.trainingMode}${h.isDemo ? ', demo' : ''}), data through ${h.dataThrough}`);
  } catch (err) {
    console.error(`[start-all] ${err.message}`);
    shutdown(1);
  }

  console.log('[start-all] Starting backend + dashboard on http://localhost:' + (process.env.PORT || 3000));
  const web = spawn(process.execPath, [path.join(ROOT, 'backend', 'server.js')], {
    cwd: ROOT, stdio: 'inherit', env: { ...process.env, ML_SERVICE_URL: ML_URL }
  });
  children.push(web);
  web.on('exit', (code) => shutdown(code || 0));
})();
