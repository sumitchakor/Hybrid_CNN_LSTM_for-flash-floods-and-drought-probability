/**
 * IN-COAST GIS - Coastal India Climate Risk Observatory
 * Backend Authentication Service
 *
 * Implements PBKDF2 cryptographic password verification,
 * timing-safe comparisons, in-memory session management,
 * and token extraction helpers.
 */

const crypto = require('crypto');

// Secure password hashing with PBKDF2 (SHA-512, 100,000 iterations)
function hashPassword(password, salt) {
  return crypto.pbkdf2Sync(password, salt, 100000, 64, 'sha512').toString('hex');
}

// Pre-configured salts and hashed demo credentials (NO plaintext passwords stored)
const DEMO_USERS = [
  {
    username: 'admin',
    displayName: 'Dr. V. Raman',
    role: 'Lead Oceanographer & Observatory Admin',
    email: 'admin@in-coast.gov.in',
    salt: 'in_coast_salt_admin_2026_demo',
    passwordHash: hashPassword('admin123', 'in_coast_salt_admin_2026_demo')
  },
  {
    username: 'analyst',
    displayName: 'A. Sen',
    role: 'Coastal Risk GIS Analyst',
    email: 'analyst@in-coast.gov.in',
    salt: 'in_coast_salt_analyst_2026_demo',
    passwordHash: hashPassword('analyst123', 'in_coast_salt_analyst_2026_demo')
  }
];

// Active sessions map: token -> { user, expiresAt, createdAt }
const sessions = new Map();

// Periodic cleanup of expired sessions (every 10 minutes)
const cleanupInterval = setInterval(() => {
  const now = Date.now();
  for (const [token, session] of sessions.entries()) {
    if (session.expiresAt <= now) {
      sessions.delete(token);
    }
  }
}, 10 * 60 * 1000);

if (cleanupInterval && cleanupInterval.unref) {
  cleanupInterval.unref();
}

const dbManager = require('../config/db');
const User = require('../models/User');
const Session = require('../models/Session');

/**
 * Timing-safe PBKDF2 password verification against stored passwordHash and salt.
 * @param {string} password - Plaintext password submitted by user
 * @param {object} user - User document containing passwordHash and salt
 * @returns {boolean}
 */
function verifyPassword(password, user) {
  if (!password || !user || !user.passwordHash || !user.salt) return false;
  if (typeof password !== 'string' || typeof user.passwordHash !== 'string' || typeof user.salt !== 'string') return false;

  try {
    const inputHash = hashPassword(password, user.salt);
    const hashBuffer = Buffer.from(user.passwordHash, 'hex');
    const inputBuffer = Buffer.from(inputHash, 'hex');

    if (hashBuffer.length !== inputBuffer.length || hashBuffer.length === 0) {
      return false;
    }

    return crypto.timingSafeEqual(hashBuffer, inputBuffer);
  } catch (err) {
    return false;
  }
}

/**
 * Synchronous in-memory demo user lookup.
 * @param {string} normalizedUser
 * @param {string} password
 * @returns {object|null}
 */
function findDemoUser(normalizedUser, password) {
  const user = DEMO_USERS.find(u =>
    u.username.toLowerCase() === normalizedUser ||
    (u.email && u.email.toLowerCase() === normalizedUser)
  );

  if (user && verifyPassword(password, user)) {
    return {
      username: user.username,
      displayName: user.displayName,
      role: user.role,
      email: user.email,
      isDemoAccount: true
    };
  }

  return null;
}

/**
 * Authenticates user credentials using timing-safe comparison.
 * If MongoDB is connected, checks MongoDB users collection first.
 * If MongoDB is disconnected or user not found, falls back to in-memory demo users.
 *
 * @param {string} username - Submitted username or email
 * @param {string} password - Submitted plaintext password
 * @returns {Promise<object|null>|object|null} - Sanitized user object without secrets, or null
 */
function authenticateUser(username, password) {
  if (!username || !password || typeof username !== 'string' || typeof password !== 'string') {
    return null;
  }

  const normalizedUser = username.trim().toLowerCase();

  // If MongoDB is connected, execute database lookup
  if (dbManager.isConnected()) {
    return (async () => {
      try {
        const db = dbManager.getDb();
        if (db) {
          const usersCol = db.collection(User.COLLECTION_NAME);
          const userDoc = await usersCol.findOne({
            $or: [
              { username: normalizedUser },
              { email: normalizedUser }
            ]
          });

          if (userDoc) {
            if (verifyPassword(password, userDoc)) {
              return User.sanitizeUser(userDoc);
            }
            return null; // Invalid password for known MongoDB user
          }
        }
      } catch (err) {
        console.error('[MongoDB Auth] User lookup error:', err.message);
      }

      // Fallback to in-memory demo users if not found in database or on query failure
      return findDemoUser(normalizedUser, password);
    })();
  }

  // When MongoDB is disconnected, perform synchronous demo user lookup
  return findDemoUser(normalizedUser, password);
}

/**
 * Always returns a Promise for asynchronous callers.
 */
async function authenticateUserAsync(username, password) {
  return await authenticateUser(username, password);
}

/**
 * Looks up user document by username or email.
 * If MongoDB is connected, checks users collection.
 * Otherwise falls back to demo users.
 * Returns sanitized user or null.
 *
 * @param {string} username
 * @returns {Promise<object|null>|object|null}
 */
async function findUserByUsername(username) {
  if (!username || typeof username !== 'string') return null;
  const normalizedUser = username.trim().toLowerCase();

  if (dbManager.isConnected()) {
    try {
      const db = dbManager.getDb();
      if (db) {
        const usersCol = db.collection(User.COLLECTION_NAME);
        const userDoc = await usersCol.findOne({
          $or: [
            { username: normalizedUser },
            { email: normalizedUser }
          ]
        });
        if (userDoc) {
          return User.sanitizeUser(userDoc);
        }
      }
    } catch (err) {
      console.error('[MongoDB Auth] findUserByUsername error:', err.message);
    }
  }

  const demoUser = DEMO_USERS.find(u =>
    u.username.toLowerCase() === normalizedUser ||
    (u.email && u.email.toLowerCase() === normalizedUser)
  );
  if (demoUser) {
    return {
      username: demoUser.username,
      displayName: demoUser.displayName,
      role: demoUser.role,
      email: demoUser.email,
      isDemoAccount: true
    };
  }

  return null;
}

/**
 * Seeds demo users into MongoDB collection if they do not already exist.
 * Ensures collection indexes exist and returns count of seeded users.
 *
 * @param {object} [targetDb] - Optional Db instance, defaults to dbManager.getDb()
 * @returns {Promise<{ seeded: number, existing: number, skipped: boolean }>}
 */
async function seedDemoUsers(targetDb) {
  const db = targetDb || (dbManager.isConnected() ? dbManager.getDb() : null);
  if (!db) {
    return { seeded: 0, existing: 0, skipped: true };
  }

  const usersCol = db.collection(User.COLLECTION_NAME);

  // Ensure collection indexes exist
  for (const idx of User.INDEXES) {
    try {
      await usersCol.createIndex(idx.key, {
        unique: !!idx.unique,
        sparse: !!idx.sparse,
        name: idx.name
      });
    } catch (idxErr) {
      // Index might already exist
    }
  }

  let seeded = 0;
  let existing = 0;

  for (const demo of DEMO_USERS) {
    const existingUser = await usersCol.findOne({ username: demo.username.toLowerCase() });
    if (existingUser) {
      existing++;
    } else {
      const doc = User.createUserDocument({
        username: demo.username,
        displayName: demo.displayName,
        role: demo.role.toLowerCase().includes('admin') ? 'admin' : 'analyst',
        email: demo.email,
        passwordHash: demo.passwordHash,
        salt: demo.salt,
        isDemoAccount: true
      });
      await usersCol.insertOne(doc);
      seeded++;
    }
  }

  return { seeded, existing, skipped: false };
}

/**
 * Ensures indexes exist on MongoDB sessions collection (TTL & unique tokenHash).
 * @param {object} [targetDb]
 * @returns {Promise<void>}
 */
async function ensureSessionIndexes(targetDb) {
  const db = targetDb || (dbManager.isConnected() ? dbManager.getDb() : null);
  if (!db) return;

  try {
    const sessionsCol = db.collection(Session.COLLECTION_NAME);
    for (const idx of Session.INDEXES) {
      const options = { name: idx.name };
      if (idx.unique) options.unique = true;
      if (idx.expireAfterSeconds !== undefined) options.expireAfterSeconds = idx.expireAfterSeconds;
      await sessionsCol.createIndex(idx.key, options).catch(() => {});
    }
  } catch (err) {
    // Non-blocking
  }
}

/**
 * Creates a cryptographically random session token.
 * If MongoDB is connected:
 *  - Computes SHA-256 tokenHash (raw token is NEVER stored in database).
 *  - Persists session document with tokenHash, username, userId, rememberMe,
 *    createdAt, lastAccessedAt, and expiresAt.
 *  - Returns { token, user, expiresAt, maxAgeSeconds }.
 * If MongoDB is disconnected:
 *  - Stores in-memory only.
 *
 * @param {object} user - Authenticated user details
 * @param {boolean} rememberMe - If true, persists for 7 days; otherwise 24 hours
 * @returns {Promise<object>|object} - { token, user, expiresAt, maxAgeSeconds }
 */
function createSession(user, rememberMe = false) {
  const token = crypto.randomBytes(32).toString('hex');
  const ttlMs = rememberMe ? 7 * 24 * 60 * 60 * 1000 : 24 * 60 * 60 * 1000;
  const maxAgeSeconds = Math.floor(ttlMs / 1000);
  const expiresAt = new Date(Date.now() + ttlMs);

  const sessionObj = {
    token,
    user,
    expiresAt: expiresAt.getTime(),
    maxAgeSeconds
  };

  // Always store in-memory map as fallback/cache
  sessions.set(token, {
    user,
    expiresAt: expiresAt.getTime(),
    createdAt: Date.now()
  });

  if (dbManager.isConnected()) {
    return (async () => {
      try {
        const db = dbManager.getDb();
        if (db) {
          const sessionsCol = db.collection(Session.COLLECTION_NAME);
          const sessionDoc = Session.createSessionDocument({
            tokenHash: Session.hashToken(token),
            username: user.username,
            userId: user._id ? String(user._id) : null,
            rememberMe: Boolean(rememberMe),
            createdAt: new Date(),
            lastAccessedAt: new Date(),
            expiresAt
          });
          await sessionsCol.insertOne(sessionDoc);
        }
      } catch (err) {
        console.error('[MongoDB Session] Failed to persist session document:', err.message);
      }
      return sessionObj;
    })();
  }

  return sessionObj;
}

/**
 * Always returns a Promise for asynchronous session creation.
 */
async function createSessionAsync(user, rememberMe = false) {
  return await createSession(user, rememberMe);
}

/**
 * Validates a session token.
 * When MongoDB is connected:
 *  - Computes SHA-256 tokenHash from raw token.
 *  - Finds session in MongoDB sessions collection by tokenHash.
 *  - Rejects if missing or expired.
 *  - Updates lastAccessedAt.
 *  - Loads sanitized user profile.
 *  - Falls back to in-memory sessions if not found or on db error.
 * When MongoDB is disconnected:
 *  - Checks in-memory session map.
 *
 * @param {string} token
 * @returns {Promise<object|null>|object|null} - User object if valid session, else null
 */
function verifySession(token) {
  if (!token || typeof token !== 'string') return null;

  if (dbManager.isConnected()) {
    return (async () => {
      try {
        const db = dbManager.getDb();
        if (db) {
          const tokenHash = Session.hashToken(token);
          const sessionsCol = db.collection(Session.COLLECTION_NAME);
          const sessionDoc = await sessionsCol.findOne({ tokenHash });

          if (sessionDoc) {
            // Check expiration
            if (Session.isExpired(sessionDoc)) {
              sessionsCol.deleteOne({ tokenHash }).catch(() => {});
              sessions.delete(token);
              return null;
            }

            // Update lastAccessedAt
            sessionsCol.updateOne(
              { tokenHash },
              { $set: { lastAccessedAt: new Date() } }
            ).catch(() => {});

            // Fetch sanitized user profile
            const user = await findUserByUsername(sessionDoc.username);
            if (user) {
              return user;
            }
          }
        }
      } catch (err) {
        console.error('[MongoDB Session] verifySession error:', err.message);
      }

      // Fallback to in-memory session
      const memSession = sessions.get(token);
      if (memSession) {
        if (memSession.expiresAt <= Date.now()) {
          sessions.delete(token);
          return null;
        }
        return memSession.user;
      }

      return null;
    })();
  }

  const memSession = sessions.get(token);
  if (!memSession) return null;

  if (memSession.expiresAt <= Date.now()) {
    sessions.delete(token);
    return null;
  }

  return memSession.user;
}

/**
 * Always returns a Promise for asynchronous session verification.
 */
async function verifySessionAsync(token) {
  return await verifySession(token);
}

/**
 * Revokes a session token.
 * If MongoDB is connected:
 *  - Hashes token using SHA-256.
 *  - Deletes session from MongoDB sessions collection.
 *  - Deletes from in-memory session store.
 * If MongoDB is disconnected:
 *  - Deletes from in-memory session store.
 *
 * @param {string} token
 * @returns {Promise<boolean>|boolean}
 */
function revokeSession(token) {
  if (!token || typeof token !== 'string') return false;

  if (dbManager.isConnected()) {
    return (async () => {
      let mongoDeleted = false;
      try {
        const db = dbManager.getDb();
        if (db) {
          const tokenHash = Session.hashToken(token);
          const sessionsCol = db.collection(Session.COLLECTION_NAME);
          const res = await sessionsCol.deleteOne({ tokenHash });
          mongoDeleted = res && res.deletedCount > 0;
        }
      } catch (err) {
        console.error('[MongoDB Session] revokeSession error:', err.message);
      }
      const memDeleted = sessions.delete(token);
      return mongoDeleted || memDeleted;
    })();
  }

  return sessions.delete(token);
}

/**
 * Always returns a Promise for asynchronous session revocation.
 */
async function revokeSessionAsync(token) {
  return await revokeSession(token);
}

/**
 * High-level login orchestration.
 * Supports synchronous resolution (in-memory mode) and Promise resolution (MongoDB mode).
 *
 * @param {string} username
 * @param {string} password
 * @param {boolean} rememberMe
 * @returns {Promise<object|null>|object|null} - { session, user } or null
 */
function login(username, password, rememberMe = false) {
  const result = authenticateUser(username, password);
  if (!result) return null;

  if (typeof result.then === 'function') {
    return (async () => {
      const user = await result;
      if (!user) return null;
      const session = await createSession(user, rememberMe);
      return { session, user };
    })();
  }

  const session = createSession(result, rememberMe);
  if (session && typeof session.then === 'function') {
    return (async () => {
      const s = await session;
      return { session: s, user: result };
    })();
  }

  return { session, user: result };
}

/**
 * Always returns a Promise for asynchronous callers.
 */
async function loginAsync(username, password, rememberMe = false) {
  const user = await authenticateUser(username, password);
  if (!user) return null;
  const session = await createSession(user, rememberMe);
  return { session, user };
}

/**
 * Parses HTTP cookies from request header.
 * @param {object} req - Express request
 * @returns {object} - Key-value map of cookies
 */
function parseCookies(req) {
  const list = {};
  const rc = req.headers && req.headers.cookie;
  if (rc) {
    rc.split(';').forEach(cookie => {
      const parts = cookie.split('=');
      const key = parts.shift().trim();
      const val = parts.join('=').trim();
      if (key) {
        try {
          list[key] = decodeURIComponent(val);
        } catch (e) {
          list[key] = val;
        }
      }
    });
  }
  return list;
}

/**
 * Extracts authentication token from Bearer header or auth_token cookie.
 * @param {object} req - Express request
 * @returns {string|null}
 */
function getAuthToken(req) {
  // Check Authorization: Bearer <token>
  const authHeader = req.headers && req.headers.authorization;
  if (authHeader && authHeader.startsWith('Bearer ')) {
    return authHeader.substring(7).trim();
  }

  // Check auth_token cookie
  const cookies = parseCookies(req);
  return cookies.auth_token || null;
}

module.exports = {
  hashPassword,
  verifyPassword,
  authenticateUser,
  authenticateUserAsync,
  findDemoUser,
  findUserByUsername,
  seedDemoUsers,
  ensureSessionIndexes,
  createSession,
  createSessionAsync,
  verifySession,
  verifySessionAsync,
  revokeSession,
  revokeSessionAsync,
  login,
  loginAsync,
  parseCookies,
  getAuthToken,
  DEMO_USERS,
  sessions
};
