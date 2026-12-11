/**
 * IN-COAST GIS - Coastal India Climate Risk Observatory
 * ML Service Client
 *
 * Bridges the Express backend and the Python CNN-LSTM inference service
 * (ml_service/, FastAPI). Forecasts are fetched over HTTP, cached briefly,
 * mapped to the Prediction document shape the frontend already understands,
 * and (when MongoDB is connected) persisted once per model issue so the
 * database keeps a history of every live forecast.
 */

const config = require('../config/env');
const dbManager = require('../config/db');
const Prediction = require('../models/Prediction');

const SOURCE_TAG = 'cnn-lstm-live';

let cache = { data: null, fetchedAt: 0 };
const persistedIssues = new Map(); // state -> issuedAt already stored

function isEnabled() {
  return config.PREDICTION_SOURCE !== 'db' && Boolean(config.ML_SERVICE_URL);
}

function baseUrl() {
  return String(config.ML_SERVICE_URL || '').replace(/\/+$/, '');
}

async function requestJson(path, { method = 'GET', timeoutMs = config.ML_SERVICE_TIMEOUT_MS } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${baseUrl()}${path}`, {
      method,
      signal: controller.signal,
      headers: config.ML_SERVICE_TOKEN ? { 'x-ml-token': config.ML_SERVICE_TOKEN } : {}
    });
    if (!res.ok) {
      const err = new Error(`ML service responded ${res.status}`);
      err.statusCode = res.status;
      throw err;
    }
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Converts one ML-service state entry to the Prediction document shape.
 */
function toPredictionDoc(item, forecast) {
  return {
    state: item.state,
    isCoastal: Boolean(item.isCoastal),
    region: item.region || null,
    prediction: {
      floodProbability: Number(item.prediction.floodProbability),
      droughtProbability: Number(item.prediction.droughtProbability),
      climatePhase: item.prediction.climatePhase,
      modelVersion: item.prediction.modelVersion
    },
    environmental: { ...(item.environmental || {}) },
    spatial: item.spatial || null,
    observed: item.observed || null,
    forecast: Array.isArray(item.forecast) ? item.forecast : [],
    source: SOURCE_TAG,
    model: {
      issuedAt: forecast.issuedAt,
      dataThrough: forecast.dataThrough,
      trainingMode: forecast.trainingMode,
      isDemo: Boolean(forecast.isDemo),
      oni: forecast.oni,
      oniSource: forecast.oniSource
    },
    createdAt: forecast.issuedAt
  };
}

/**
 * Returns the full live forecast (cached for ML_CACHE_TTL_MS).
 * @returns {Promise<{issuedAt:string, states:object[]}>}
 */
async function getForecast({ force = false } = {}) {
  const now = Date.now();
  if (!force && cache.data && now - cache.fetchedAt < config.ML_CACHE_TTL_MS) {
    return cache.data;
  }
  const data = await requestJson('/forecast');
  if (!data || !Array.isArray(data.states)) {
    throw new Error('ML service returned an invalid forecast payload');
  }
  cache = { data, fetchedAt: now };
  persistForecast(data).catch(() => {}); // best effort, never blocks a response
  return data;
}

async function getPredictions({ state, isCoastal, limit } = {}) {
  const forecast = await getForecast();
  let docs = forecast.states.map((s) => toPredictionDoc(s, forecast));
  if (typeof state === 'string' && state.trim()) {
    const key = state.trim().toLowerCase();
    docs = docs.filter((d) => d.state.toLowerCase() === key);
  }
  if (isCoastal !== undefined) {
    const want = String(isCoastal).toLowerCase() === 'true';
    if (['true', 'false'].includes(String(isCoastal).toLowerCase())) {
      docs = docs.filter((d) => d.isCoastal === want);
    }
  }
  const n = parseInt(limit, 10);
  if (Number.isFinite(n) && n > 0) docs = docs.slice(0, Math.min(n, 100));
  return docs;
}

async function getPredictionByState(state) {
  const docs = await getPredictions({ state });
  return docs[0] || null;
}

/**
 * Monthly history for one state: rainfall, its monthly normal, SPI-3 and ONI.
 * Cached per state + window for ML_CACHE_TTL_MS.
 */
const historyCache = new Map();
async function getHistory(state, months = 60) {
  const n = Math.max(1, Math.min(parseInt(months, 10) || 60, 600));
  const key = `${String(state).trim().toLowerCase()}|${n}`;
  const hit = historyCache.get(key);
  if (hit && Date.now() - hit.at < config.ML_CACHE_TTL_MS) return hit.data;
  try {
    const data = await requestJson(`/history/${encodeURIComponent(String(state).trim())}?months=${n}`);
    historyCache.set(key, { at: Date.now(), data });
    return data;
  } catch (err) {
    if (err.statusCode === 404) return null;
    throw err;
  }
}

async function getStatus() {
  if (!isEnabled()) return { enabled: false, reachable: false };
  try {
    const health = await requestJson('/health', { timeoutMs: Math.min(config.ML_SERVICE_TIMEOUT_MS, 3000) });
    return { enabled: true, reachable: true, url: baseUrl(), ...health };
  } catch (err) {
    return { enabled: true, reachable: false, url: baseUrl(), error: err.name === 'AbortError' ? 'timeout' : err.message };
  }
}

async function triggerRefresh() {
  const result = await requestJson('/refresh', { method: 'POST', timeoutMs: Math.max(config.ML_SERVICE_TIMEOUT_MS, 120000) });
  cache = { data: null, fetchedAt: 0 };
  historyCache.clear();
  return result;
}

/**
 * Stores each new forecast issue in MongoDB (one document per state per issue).
 */
async function persistForecast(forecast) {
  if (!dbManager.isConnected()) return 0;
  const db = dbManager.getDb();
  if (!db) return 0;
  const col = db.collection(Prediction.COLLECTION_NAME || 'predictions');
  const docs = [];
  for (const item of forecast.states) {
    if (persistedIssues.get(item.state) === forecast.issuedAt) continue;
    const doc = toPredictionDoc(item, forecast);
    if (!Prediction.validatePrediction(doc).valid) continue;
    docs.push({ ...doc, createdAt: new Date(forecast.issuedAt), updatedAt: new Date() });
    persistedIssues.set(item.state, forecast.issuedAt);
  }
  if (docs.length) await col.insertMany(docs, { ordered: false });
  return docs.length;
}

function _resetForTests() {
  cache = { data: null, fetchedAt: 0 };
  historyCache.clear();
  persistedIssues.clear();
}

module.exports = {
  SOURCE_TAG,
  isEnabled,
  getForecast,
  getPredictions,
  getPredictionByState,
  getStatus,
  getHistory,
  triggerRefresh,
  persistForecast,
  toPredictionDoc,
  _resetForTests
};
