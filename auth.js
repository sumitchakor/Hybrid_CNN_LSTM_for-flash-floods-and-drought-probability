/**
 * ============================================================================
 * [LEGACY MODULE] IN-COAST GIS - Authentication Module (DEPRECATED)
 * ============================================================================
 * NOTICE: This root auth.js file is preserved for backward compatibility
 * with legacy test runners and tools.
 *
 * The active, canonical authentication service is located at:
 *   backend/services/authService.js
 *
 * All cryptographic verification (PBKDF2-SHA512), session state management,
 * and token extraction logic now live exclusively in the modular backend.
 * ============================================================================
 */

module.exports = require('./backend/services/authService');
