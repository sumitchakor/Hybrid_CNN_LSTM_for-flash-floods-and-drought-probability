const express = require('express');
const router = express.Router();
const healthController = require('../controllers/healthController');
const authController = require('../controllers/authController');
const authRoutes = require('./authRoutes');
const chatRoutes = require('./chatRoutes');
const predictionRoutes = require('./predictionRoutes');
const predictionController = require('../controllers/predictionController');
const { requireAuth } = require('../middleware/authMiddleware');

// Health endpoint: GET /api/health
router.get('/health', healthController.getHealth);
router.get('/api/health', healthController.getHealth);

// Authentication routes: POST /api/auth/login, GET /api/auth/check, POST /api/auth/logout
router.use('/auth', authRoutes);

// Prediction routes: GET /api/predictions, POST /api/predictions, GET /api/predictions/:state
router.use('/predictions', predictionRoutes);

// Live model history for charts: GET /api/history/:state?months=60
router.get('/history/:state', requireAuth, predictionController.getStateHistory);

// Compatibility aliases: POST /api/login, POST /api/logout
router.post('/login', authController.login);
router.post('/logout', authController.logout);

// Climate Risk Assistant routes: POST /api/chat
router.use('/', chatRoutes);

module.exports = router;
