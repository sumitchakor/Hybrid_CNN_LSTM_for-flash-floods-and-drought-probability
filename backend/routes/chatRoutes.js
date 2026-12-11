/**
 * Chat Routes
 * Mounts the /chat endpoint for the Climate Risk Assistant
 */

const express = require('express');
const router = express.Router();
const chatController = require('../controllers/chatController');

// POST /chat (mounted under /api so it becomes POST /api/chat)
router.post('/chat', chatController.handleChat);

module.exports = router;
