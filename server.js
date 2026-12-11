/**
 * ============================================================================
 * [LEGACY BACKEND SERVER - DEPRECATED]
 * Coastal India Climate Risk Observatory (IN-COAST GIS)
 * ============================================================================
 * NOTICE: This root server.js is DEPRECATED and maintained solely for backward
 * compatibility and legacy test assertion suites.
 *
 * The official, canonical modular backend architecture is located at:
 *   backend/server.js
 *
 * Core endpoints managed by the modular backend:
 *   - GET  /api/health
 *   - POST /api/auth/login  (alias: /api/login)
 *   - GET  /api/auth/check
 *   - POST /api/auth/logout (alias: /api/logout)
 *   - app.post('/api/chat') -> backend/routes/chatRoutes.js
 *   - Protected page routes (/login, /code.html, /)
 *   - Static GIS and dataset asset delivery
 *
 * GEMINI AI SECURITY:
 *   process.env.GEMINI_API_KEY is managed privately on backend (via backend/config/env.js)
 * ============================================================================
 */

const app = require('./backend/server');

// If executed directly, run the modern modular backend
if (require.main === module) {
  console.log('=======================================================');
  console.log('[LEGACY NOTICE] Root server.js is deprecated.');
  console.log('Forwarding execution to canonical backend/server.js...');
  console.log('=======================================================');
  const config = require('./backend/config/env');
  const PORT = config.PORT || 3000;
  app.listen(PORT, () => {
    console.log(`[IN-COAST GIS Backend] Server listening on port ${PORT}`);
    console.log(`[IN-COAST GIS Backend] Health check: http://localhost:${PORT}/api/health`);
  });
}

module.exports = app;
