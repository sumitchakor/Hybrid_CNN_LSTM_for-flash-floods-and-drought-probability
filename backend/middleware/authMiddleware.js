/**
 * Authentication Middleware
 * Validates session token from Cookie or Authorization header
 * and attaches authenticated user to the Express request object.
 */

const authService = require('../services/authService');

/**
 * Reusable middleware to require an active authenticated session
 */
const requireAuth = async (req, res, next) => {
  const token = authService.getAuthToken(req);

  if (!token) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  const user = await authService.verifySession(token);
  if (!user) {
    return res.status(401).json({ error: 'Unauthorized' });
  }

  req.user = user;
  req.token = token;
  return next();
};

/**
 * Optional authentication middleware (attaches req.user if session valid, but does not block)
 */
const optionalAuth = async (req, res, next) => {
  const token = authService.getAuthToken(req);
  if (token) {
    const user = await authService.verifySession(token);
    if (user) {
      req.user = user;
      req.token = token;
    }
  }
  return next();
};

module.exports = {
  requireAuth,
  optionalAuth
};
