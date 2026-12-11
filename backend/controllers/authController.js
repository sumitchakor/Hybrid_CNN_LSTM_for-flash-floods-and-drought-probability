/**
 * Authentication Controller
 * Handles HTTP requests for login, session check, and logout
 */

const authService = require('../services/authService');

/**
 * POST /api/auth/login
 * Validates credentials and creates an authenticated session.
 */
const login = async (req, res) => {
  try {
    const { username, password, rememberMe } = req.body || {};

    // Validate presence of username and password
    if (!username || !password || typeof username !== 'string' || typeof password !== 'string') {
      return res.status(400).json({ error: 'Username and password are required' });
    }

    const trimmedUsername = username.trim();
    const trimmedPassword = password.trim();

    if (!trimmedUsername || !trimmedPassword) {
      return res.status(400).json({ error: 'Username and password are required' });
    }

    // Authenticate user via authService (MongoDB users or in-memory fallback)
    const user = await authService.authenticateUser(trimmedUsername, password);
    if (!user) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    // Create session (persists to MongoDB when connected, fallback to in-memory)
    const session = await authService.createSession(user, !!rememberMe);

    // Set secure HTTP-only cookie
    res.setHeader(
      'Set-Cookie',
      `auth_token=${session.token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${session.maxAgeSeconds}`
    );

    return res.status(200).json({
      success: true,
      message: 'Authenticated successfully',
      user: session.user
    });
  } catch (err) {
    return res.status(500).json({ error: 'Authentication internal error' });
  }
};

/**
 * GET /api/auth/check
 * Returns authentication status and active user profile.
 * Does not expose session tokens or password hashes.
 */
const checkSession = async (req, res) => {
  const token = authService.getAuthToken(req);

  if (!token) {
    return res.status(200).json({ authenticated: false });
  }

  const user = await authService.verifySession(token);
  if (user) {
    return res.status(200).json({
      authenticated: true,
      user
    });
  }

  return res.status(200).json({ authenticated: false });
};

/**
 * POST /api/auth/logout
 * Revokes session from server-side store and clears auth_token cookie.
 */
const logout = async (req, res) => {
  const token = authService.getAuthToken(req);
  if (token) {
    await authService.revokeSession(token);
  }

  // Clear cookie header
  res.setHeader(
    'Set-Cookie',
    'auth_token=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0'
  );

  return res.status(200).json({
    success: true,
    message: 'Logged out successfully'
  });
};

module.exports = {
  login,
  checkSession,
  logout
};
