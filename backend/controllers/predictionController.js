/**
 * IN-COAST GIS - Coastal India Climate Risk Observatory
 * Prediction API Controller
 *
 * Implements REST handlers for hydrological predictions.
 * Endpoints:
 * - GET /api/predictions (query filters: state, isCoastal, modelVersion, limit)
 * - GET /api/predictions/:state (latest prediction for state)
 * - POST /api/predictions (creation with schema validation, restricted to admin and analyst)
 */

const predictionService = require('../services/predictionService');
const mlService = require('../services/mlService');
const Prediction = require('../models/Prediction');
const config = require('../config/env');
const dbManager = require('../config/db');

/**
 * Tries the live CNN-LSTM service first (PREDICTION_SOURCE auto|ml).
 * Returns { ok: true, data } on success, { ok: false } when the caller should
 * fall back to MongoDB, or { ok: false, final: true, status, body } in 'ml'-only mode.
 */
async function tryLiveModel(fn) {
  if (!mlService.isEnabled()) return { ok: false };
  try {
    return { ok: true, data: await fn() };
  } catch (err) {
    if (config.PREDICTION_SOURCE === 'ml') {
      return {
        ok: false,
        final: true,
        status: 503,
        body: { success: false, error: 'Prediction model service unavailable' }
      };
    }
    return { ok: false };
  }
}

/**
 * GET /api/predictions
 * Returns latest predictions with safe, bounded query filters.
 */
async function getPredictions(req, res) {
  try {
    const { state, isCoastal, modelVersion, limit } = req.query || {};

    const live = await tryLiveModel(() => mlService.getPredictions({ state, isCoastal, limit }));
    if (live.ok) {
      return res.status(200).json({ success: true, source: mlService.SOURCE_TAG, data: live.data });
    }
    if (live.final) return res.status(live.status).json(live.body);

    const predictions = await predictionService.getLatestPredictions({
      state,
      isCoastal,
      modelVersion,
      limit
    });

    return res.status(200).json({
      success: true,
      data: predictions
    });
  } catch (err) {
    if (err.name === 'DatabaseUnavailableError' || err.statusCode === 503) {
      return res.status(503).json({
        success: false,
        error: 'Database service unavailable'
      });
    }
    return res.status(500).json({
      success: false,
      error: 'Failed to retrieve predictions'
    });
  }
}

/**
 * GET /api/predictions/:state
 * Returns latest prediction for requested state.
 */
async function getPredictionByState(req, res) {
  try {
    const { state } = req.params;
    if (!state || typeof state !== 'string' || state.trim() === '') {
      return res.status(400).json({
        success: false,
        error: 'State parameter is required'
      });
    }

    const live = await tryLiveModel(() => mlService.getPredictionByState(state));
    if (live.ok && live.data) {
      return res.status(200).json({ success: true, source: mlService.SOURCE_TAG, data: live.data });
    }
    if (live.final) return res.status(live.status).json(live.body);
    if (live.ok && !live.data && (config.PREDICTION_SOURCE === 'ml' || !dbManager.isConnected())) {
      // Model is up but does not cover this name -> nothing in the database to fall back to either
      return res.status(404).json({ success: false, error: `Prediction not found for state: ${state.trim()}` });
    }

    const prediction = await predictionService.getLatestPredictionByState(state);
    if (!prediction) {
      return res.status(404).json({
        success: false,
        error: `Prediction not found for state: ${state.trim()}`
      });
    }

    return res.status(200).json({
      success: true,
      data: prediction
    });
  } catch (err) {
    if (err.name === 'DatabaseUnavailableError' || err.statusCode === 503) {
      return res.status(503).json({
        success: false,
        error: 'Database service unavailable'
      });
    }
    return res.status(500).json({
      success: false,
      error: 'Failed to retrieve prediction for state'
    });
  }
}

/**
 * POST /api/predictions
 * Creates a new prediction document.
 * Requires authenticated user with admin or analyst role.
 */
async function createPrediction(req, res) {
  try {
    // Role authorization check: admin and analyst allowed
    const userRole = req.user?.role ? req.user.role.toLowerCase() : '';
    if (!userRole.includes('admin') && !userRole.includes('analyst')) {
      return res.status(403).json({
        success: false,
        error: 'Forbidden: Insufficient privileges'
      });
    }

    // Validation using existing Prediction model validator
    const validation = Prediction.validatePrediction(req.body);
    if (!validation.valid) {
      return res.status(400).json({
        success: false,
        error: 'Validation error',
        details: validation.errors
      });
    }

    const savedPrediction = await predictionService.createPrediction(req.body);
    return res.status(201).json({
      success: true,
      data: savedPrediction
    });
  } catch (err) {
    if (err.name === 'DatabaseUnavailableError' || err.statusCode === 503) {
      return res.status(503).json({
        success: false,
        error: 'Database service unavailable'
      });
    }
    if (err.validationErrors) {
      return res.status(400).json({
        success: false,
        error: 'Validation error',
        details: err.validationErrors
      });
    }
    return res.status(500).json({
      success: false,
      error: 'Failed to create prediction'
    });
  }
}

/**
 * GET /api/predictions/model/status
 * Reports whether the CNN-LSTM service is reachable and what it last issued.
 */
async function getModelStatus(req, res) {
  const status = await mlService.getStatus();
  return res.status(200).json({ success: true, predictionSource: config.PREDICTION_SOURCE, data: status });
}

/**
 * GET /api/history/:state?months=60
 * Monthly rainfall, monthly normal, SPI-3 and ONI for one state from the live model service.
 */
async function getStateHistory(req, res) {
  const state = (req.params.state || '').trim();
  if (!state) return res.status(400).json({ success: false, error: 'State is required' });
  if (!mlService.isEnabled()) {
    return res.status(503).json({ success: false, error: 'Prediction model service disabled' });
  }
  try {
    const data = await mlService.getHistory(state, req.query.months);
    if (!data) return res.status(404).json({ success: false, error: `History not found for state: ${state}` });
    return res.status(200).json({ success: true, source: mlService.SOURCE_TAG, data });
  } catch (err) {
    return res.status(503).json({ success: false, error: 'Prediction model service unavailable' });
  }
}

/**
 * POST /api/predictions/model/refresh  (admin / analyst)
 * Asks the ML service to pull the newest ONI / CHIRPS data and re-run inference.
 */
async function refreshModel(req, res) {
  const userRole = req.user?.role ? req.user.role.toLowerCase() : '';
  if (!userRole.includes('admin') && !userRole.includes('analyst')) {
    return res.status(403).json({ success: false, error: 'Forbidden: Insufficient privileges' });
  }
  try {
    const result = await mlService.triggerRefresh();
    return res.status(200).json({ success: true, data: result });
  } catch (err) {
    return res.status(503).json({ success: false, error: 'Prediction model service unavailable' });
  }
}

module.exports = {
  getStateHistory,
  getModelStatus,
  refreshModel,
  getPredictions,
  getPredictionByState,
  createPrediction
};
