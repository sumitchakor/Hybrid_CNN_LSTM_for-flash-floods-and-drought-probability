/**
 * Chat Controller
 * Handles incoming chat requests for the Contextual Climate Risk Assistant.
 */

const geminiService = require('../services/geminiService');

/**
 * POST /api/chat
 * Validates request telemetry, dispatches to Gemini service, and returns AI response.
 */
async function handleChat(req, res) {
  try {
    const { message, context } = req.body || {};

    // Validate message presence and type
    if (!message || typeof message !== 'string' || message.trim() === '') {
      return res.status(400).json({
        error: 'Missing or invalid "message" in request body.'
      });
    }

    // Sanitize context object
    const sanitizedContext = (context && typeof context === 'object' && !Array.isArray(context))
      ? context
      : {};

    // Generate response using Gemini AI service
    const result = await geminiService.generateChatResponse(message.trim(), sanitizedContext);

    return res.status(200).json({
      response: result.response,
      model: result.model,
      state: result.state
    });

  } catch (err) {
    const statusCode = err.statusCode || 500;
    const errorMessage = err.message || 'Internal server error while processing climate assistant request.';

    return res.status(statusCode).json({
      error: errorMessage
    });
  }
}

module.exports = {
  handleChat
};
