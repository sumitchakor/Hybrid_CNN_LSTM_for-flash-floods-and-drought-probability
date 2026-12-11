/**
 * Authentication Routes
 * Mounted at /api/auth
 */

const express = require('express');
const router = express.Router();
const authController = require('../controllers/authController');

// POST /api/auth/login
router.post('/login', authController.login);

// GET /api/auth/check
router.get('/check', authController.checkSession);

// POST /api/auth/logout
router.post('/logout', authController.logout);

module.exports = router;
