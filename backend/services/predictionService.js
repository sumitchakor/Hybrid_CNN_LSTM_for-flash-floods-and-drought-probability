/**
 * IN-COAST GIS - Coastal India Climate Risk Observatory
 * Prediction Service Layer
 *
 * Coordinates climate-risk hydrological prediction persistence, retrieval,
 * query filtering, and validation against MongoDB.
 */

const dbManager = require('../config/db');
const Prediction = require('../models/Prediction');

class DatabaseUnavailableError extends Error {
  constructor(message = 'Database service unavailable') {
    super(message);
    this.name = 'DatabaseUnavailableError';
    this.statusCode = 503;
  }
}

/**
 * Strips MongoDB internal fields (_id) from prediction documents.
 * @param {object} doc
 * @returns {object|null}
 */
function sanitizePrediction(doc) {
  if (!doc || typeof doc !== 'object') return null;
  const { _id, ...clean } = doc;
  return clean;
}

/**
 * Escapes special characters for safe regular expression matching.
 * @param {string} str
 * @returns {string}
 */
function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Builds a sanitized, whitelist-only MongoDB query object.
 * Prevents arbitrary operator injection.
 * @param {object} options
 * @returns {object}
 */
function buildSafeQuery(options = {}) {
  const query = {};

  // Safe state filter
  if (options.state && typeof options.state === 'string') {
    const trimmed = options.state.trim();
    if (trimmed.length > 0 && trimmed.length <= 100) {
      query.state = new RegExp(`^${escapeRegex(trimmed)}$`, 'i');
    }
  }

  // Safe isCoastal filter
  if (options.isCoastal !== undefined) {
    if (typeof options.isCoastal === 'boolean') {
      query.isCoastal = options.isCoastal;
    } else if (typeof options.isCoastal === 'string') {
      const lower = options.isCoastal.toLowerCase().trim();
      if (lower === 'true') query.isCoastal = true;
      else if (lower === 'false') query.isCoastal = false;
    }
  }

  // Safe modelVersion filter
  if (options.modelVersion && typeof options.modelVersion === 'string') {
    const trimmed = options.modelVersion.trim();
    if (trimmed.length > 0 && trimmed.length <= 50) {
      query['prediction.modelVersion'] = trimmed;
    }
  }

  return query;
}

/**
 * Parses and bounds the query limit parameter.
 * Default: 20, Maximum: 100.
 * @param {any} rawLimit
 * @param {number} defaultLimit
 * @param {number} maxLimit
 * @returns {number}
 */
function parseSafeLimit(rawLimit, defaultLimit = 20, maxLimit = 100) {
  if (rawLimit === undefined || rawLimit === null) return defaultLimit;
  const parsed = parseInt(rawLimit, 10);
  if (isNaN(parsed) || parsed <= 0) return defaultLimit;
  return Math.min(parsed, maxLimit);
}

/**
 * Persists a validated prediction document to MongoDB.
 * @param {object} data
 * @returns {Promise<object>}
 */
async function createPrediction(data) {
  if (!dbManager.isConnected()) {
    throw new DatabaseUnavailableError();
  }

  const db = dbManager.getDb();
  if (!db) {
    throw new DatabaseUnavailableError();
  }

  // Validate and normalize via model helper (throws if invalid)
  const doc = Prediction.createPredictionDocument(data);

  try {
    const col = db.collection(Prediction.COLLECTION_NAME);
    await col.insertOne(doc);
    return sanitizePrediction(doc);
  } catch (err) {
    throw new Error('Failed to persist prediction');
  }
}

/**
 * Retrieves the single latest prediction for a specific state.
 * @param {string} state
 * @returns {Promise<object|null>}
 */
async function getLatestPredictionByState(state) {
  if (!dbManager.isConnected()) {
    throw new DatabaseUnavailableError();
  }

  const db = dbManager.getDb();
  if (!db) {
    throw new DatabaseUnavailableError();
  }

  if (!state || typeof state !== 'string' || state.trim() === '') {
    return null;
  }

  const trimmedState = state.trim();
  const query = { state: new RegExp(`^${escapeRegex(trimmedState)}$`, 'i') };

  try {
    const col = db.collection(Prediction.COLLECTION_NAME);
    const doc = await col.findOne(query, {
      sort: { createdAt: -1 },
      projection: { _id: 0 }
    });
    return doc ? sanitizePrediction(doc) : null;
  } catch (err) {
    throw new Error('Failed to retrieve prediction for state');
  }
}

/**
 * Retrieves predictions for a specific state with options (limit, modelVersion).
 * @param {string} state
 * @param {object} options
 * @returns {Promise<object[]>}
 */
async function getPredictionsByState(state, options = {}) {
  return await getLatestPredictions({ ...options, state });
}

/**
 * Retrieves latest predictions with optional filters (state, isCoastal, modelVersion, limit).
 * @param {object} options
 * @returns {Promise<object[]>}
 */
async function getLatestPredictions(options = {}) {
  if (!dbManager.isConnected()) {
    throw new DatabaseUnavailableError();
  }

  const db = dbManager.getDb();
  if (!db) {
    throw new DatabaseUnavailableError();
  }

  const query = buildSafeQuery(options);
  const limit = parseSafeLimit(options.limit, 20, 100);

  try {
    const col = db.collection(Prediction.COLLECTION_NAME);
    const cursor = col.find(query, { projection: { _id: 0 } })
      .sort({ createdAt: -1 })
      .limit(limit);

    const docs = await cursor.toArray();
    return docs.map(sanitizePrediction);
  } catch (err) {
    throw new Error('Failed to query predictions');
  }
}

/**
 * Retrieves a prediction document by its MongoDB ObjectId string.
 * @param {string} id
 * @returns {Promise<object|null>}
 */
async function getPredictionById(id) {
  if (!dbManager.isConnected()) {
    throw new DatabaseUnavailableError();
  }

  const db = dbManager.getDb();
  if (!db) {
    throw new DatabaseUnavailableError();
  }

  if (!id || typeof id !== 'string') return null;

  try {
    const col = db.collection(Prediction.COLLECTION_NAME);
    const doc = await col.findOne({ _id: id });
    return doc ? sanitizePrediction(doc) : null;
  } catch (err) {
    return null;
  }
}

/**
 * Ensures indexes exist on MongoDB predictions collection.
 * @param {object} [targetDb]
 * @returns {Promise<void>}
 */
async function ensurePredictionIndexes(targetDb) {
  const db = targetDb || (dbManager.isConnected() ? dbManager.getDb() : null);
  if (!db) return;

  try {
    const col = db.collection(Prediction.COLLECTION_NAME);
    for (const idx of Prediction.INDEXES) {
      const options = { name: idx.name };
      if (idx.unique) options.unique = true;
      await col.createIndex(idx.key, options).catch(() => {});
    }
  } catch (err) {
    // Non-blocking
  }
}

module.exports = {
  DatabaseUnavailableError,
  sanitizePrediction,
  escapeRegex,
  buildSafeQuery,
  parseSafeLimit,
  createPrediction,
  getLatestPredictionByState,
  getPredictionsByState,
  getLatestPredictions,
  getPredictionById,
  ensurePredictionIndexes
};
