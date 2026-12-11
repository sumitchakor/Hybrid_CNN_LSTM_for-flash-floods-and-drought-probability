/**
 * IN-COAST GIS - Coastal India Climate Risk Observatory
 * Prediction API Routes
 * Mounted at /api/predictions
 */

const express = require('express');
const router = express.Router();
const predictionController = require('../controllers/predictionController');
const { requireAuth } = require('../middleware/authMiddleware');

// All prediction endpoints require an authenticated session
router.use(requireAuth);

// GET /api/predictions (query filters: state, isCoastal, modelVersion, limit)
router.get('/', predictionController.getPredictions);

// POST /api/predictions (create prediction, restricted to admin and analyst)
router.post('/', predictionController.createPrediction);

// Live CNN-LSTM model status / manual refresh (declared before /:state)
router.get('/model/status', predictionController.getModelStatus);
router.post('/model/refresh', predictionController.refreshModel);

// GET /api/predictions/:state (latest prediction for specific state)
router.get('/:state', predictionController.getPredictionByState);

module.exports = router;
