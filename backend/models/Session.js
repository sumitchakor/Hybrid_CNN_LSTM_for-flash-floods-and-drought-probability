/**
 * Session Model / Schema Helper
 * Coastal India Climate Risk Observatory (IN-COAST GIS)
 *
 * Lightweight document model for persistent sessions using the official MongoDB driver.
 * Stores cryptographically hashed tokens (SHA-256) and employs MongoDB TTL indexes.
 */

const crypto = require('crypto');

const COLLECTION_NAME = 'sessions';

const INDEXES = [
  {
    key: { tokenHash: 1 },
    unique: true,
    name: 'uniq_token_hash'
  },
  {
    key: { expiresAt: 1 },
    expireAfterSeconds: 0,
    name: 'ttl_session_expiry'
  },
  {
    key: { username: 1 },
    name: 'idx_session_username'
  }
];

/**
 * Computes a SHA-256 hash of a raw session token to ensure raw tokens
 * are never stored at rest in plaintext.
 * @param {string} rawToken
 * @returns {string}
 */
function hashToken(rawToken) {
  if (!rawToken || typeof rawToken !== 'string') {
    throw new Error('rawToken must be a non-empty string');
  }
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

/**
 * Validates session document attributes.
 * @param {object} data
 * @returns {{ valid: boolean, errors: string[] }}
 */
function validateSession(data) {
  const errors = [];

  if (!data || typeof data !== 'object') {
    return { valid: false, errors: ['Session payload must be an object'] };
  }

  // Token hash requirement
  if (!data.tokenHash && !data.token) {
    errors.push('tokenHash (or raw token) is required');
  } else if (data.tokenHash && typeof data.tokenHash !== 'string') {
    errors.push('tokenHash must be a string');
  }

  // Username requirement
  if (!data.username || typeof data.username !== 'string' || data.username.trim() === '') {
    errors.push('username is required and must be a non-empty string');
  }

  // Expiration date requirement
  if (!data.expiresAt) {
    errors.push('expiresAt is required');
  } else {
    const expDate = data.expiresAt instanceof Date ? data.expiresAt : new Date(data.expiresAt);
    if (isNaN(expDate.getTime())) {
      errors.push('expiresAt must be a valid date or timestamp');
    }
  }

  return {
    valid: errors.length === 0,
    errors
  };
}

/**
 * Creates a normalized session document ready for MongoDB persistence.
 * @param {object} data
 * @returns {object}
 */
function createSessionDocument(data) {
  const validation = validateSession(data);
  if (!validation.valid) {
    const err = new Error(`Session validation failed: ${validation.errors.join('; ')}`);
    err.validationErrors = validation.errors;
    throw err;
  }

  const now = new Date();
  const tokenHashValue = data.tokenHash || hashToken(data.token);
  const expiresAtDate = data.expiresAt instanceof Date ? data.expiresAt : new Date(data.expiresAt);

  return {
    tokenHash: tokenHashValue,
    username: data.username.trim().toLowerCase(),
    userId: data.userId ? String(data.userId) : null,
    rememberMe: Boolean(data.rememberMe),
    createdAt: data.createdAt instanceof Date ? data.createdAt : now,
    lastAccessedAt: data.lastAccessedAt instanceof Date ? data.lastAccessedAt : now,
    expiresAt: expiresAtDate
  };
}

/**
 * Checks whether a given session document is currently expired.
 * @param {object} sessionDoc
 * @returns {boolean}
 */
function isExpired(sessionDoc) {
  if (!sessionDoc || !sessionDoc.expiresAt) return true;
  const exp = sessionDoc.expiresAt instanceof Date ? sessionDoc.expiresAt : new Date(sessionDoc.expiresAt);
  return Date.now() >= exp.getTime();
}

/**
 * Strips tokenHash and internal fields for safe logging and client views.
 * @param {object} sessionDoc
 * @returns {object|null}
 */
function sanitizeSession(sessionDoc) {
  if (!sessionDoc || typeof sessionDoc !== 'object') return null;

  const { tokenHash, ...safeSession } = sessionDoc;
  return safeSession;
}

module.exports = {
  COLLECTION_NAME,
  INDEXES,
  hashToken,
  validateSession,
  createSessionDocument,
  isExpired,
  sanitizeSession
};
