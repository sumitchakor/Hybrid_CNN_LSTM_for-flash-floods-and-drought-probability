/**
 * User Model / Schema Helper
 * Coastal India Climate Risk Observatory (IN-COAST GIS)
 *
 * Lightweight document model using the official MongoDB Node.js driver.
 * Manages user validation, role enforcement, and password hash security.
 */

const crypto = require('crypto');

const COLLECTION_NAME = 'users';

const SUPPORTED_ROLES = ['admin', 'analyst'];

const INDEXES = [
  {
    key: { username: 1 },
    unique: true,
    name: 'uniq_username'
  },
  {
    key: { email: 1 },
    unique: true,
    sparse: true,
    name: 'uniq_email'
  },
  {
    key: { role: 1 },
    name: 'idx_user_role'
  }
];

/**
 * Validates user document attributes prior to database persistence.
 * @param {object} data
 * @returns {{ valid: boolean, errors: string[] }}
 */
function validateUser(data) {
  const errors = [];

  if (!data || typeof data !== 'object') {
    return { valid: false, errors: ['User payload must be an object'] };
  }

  // Username validation
  if (!data.username || typeof data.username !== 'string' || data.username.trim() === '') {
    errors.push('username is required and must be a non-empty string');
  } else if (data.username.trim().length < 3) {
    errors.push('username must be at least 3 characters');
  }

  // Password hash validation (MUST be hashed; never plaintext)
  if (!data.passwordHash || typeof data.passwordHash !== 'string') {
    errors.push('passwordHash is required and must be a valid hash string');
  } else if (data.passwordHash.length < 32) {
    errors.push('passwordHash appears too short to be a valid cryptographic digest');
  }

  // Role validation
  if (!data.role || typeof data.role !== 'string') {
    errors.push(`role is required and must be one of: ${SUPPORTED_ROLES.join(', ')}`);
  } else if (!SUPPORTED_ROLES.includes(data.role.toLowerCase().trim())) {
    errors.push(`Invalid role "${data.role}". Allowed roles: ${SUPPORTED_ROLES.join(', ')}`);
  }

  // Email validation (optional)
  if (data.email !== undefined && data.email !== null) {
    if (typeof data.email !== 'string' || !data.email.includes('@')) {
      errors.push('email must be a valid email string');
    }
  }

  return {
    valid: errors.length === 0,
    errors
  };
}

/**
 * Creates a normalized, validated user document ready for MongoDB insertion.
 * Throws an Error if validation fails.
 *
 * @param {object} data
 * @returns {object}
 */
function createUserDocument(data) {
  const validation = validateUser(data);
  if (!validation.valid) {
    const err = new Error(`User validation failed: ${validation.errors.join('; ')}`);
    err.validationErrors = validation.errors;
    throw err;
  }

  const now = new Date();
  return {
    username: data.username.trim().toLowerCase(),
    displayName: data.displayName ? data.displayName.trim() : data.username.trim(),
    email: data.email ? data.email.trim().toLowerCase() : null,
    role: data.role.trim().toLowerCase(),
    passwordHash: data.passwordHash,
    salt: data.salt || null,
    isDemoAccount: Boolean(data.isDemoAccount),
    createdAt: data.createdAt instanceof Date ? data.createdAt : now,
    updatedAt: now
  };
}

/**
 * Strips passwordHash, salt, and sensitive credentials from a user document
 * before returning it across API boundaries.
 *
 * @param {object} userDoc
 * @returns {object|null}
 */
function sanitizeUser(userDoc) {
  if (!userDoc || typeof userDoc !== 'object') return null;

  const { passwordHash, salt, ...safeUser } = userDoc;
  return safeUser;
}

module.exports = {
  COLLECTION_NAME,
  SUPPORTED_ROLES,
  INDEXES,
  validateUser,
  createUserDocument,
  sanitizeUser
};
