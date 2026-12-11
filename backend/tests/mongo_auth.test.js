/**
 * IN-COAST GIS - Coastal India Climate Risk Observatory
 * MongoDB Authentication & Password Verification Test Suite
 *
 * Verifies:
 * 1. Cryptographic timing-safe PBKDF2 password verification
 * 2. MongoDB user authentication flow (Step 8C)
 * 3. In-memory demo user fallback
 * 4. Password hash sanitization (zero secret leakage)
 * 5. Case-insensitivity & email login
 * 6. Demo user seeding logic
 * 7. Synchronous & asynchronous caller compatibility
 * 8. End-to-end HTTP login with in-memory session integration
 */

const http = require('http');
const express = require('express');
const authService = require('../services/authService');
const User = require('../models/User');
const dbManager = require('../config/db');
const app = require('../server');

async function runMongoAuthTests() {
  console.log('=====================================================');
  console.log('RUNNING STEP 8C: MONGODB AUTH & PASSWORD VERIFICATION');
  console.log('=====================================================');

  let passed = 0;
  let failed = 0;

  function assert(condition, name, details = '') {
    if (condition) {
      console.log(`[PASS] ${name}`);
      passed++;
    } else {
      console.error(`[FAIL] ${name} - ${details}`);
      failed++;
    }
  }

  // -----------------------------------------------------------------
  // SECTION 1: TIMING-SAFE PASSWORD VERIFICATION (verifyPassword)
  // -----------------------------------------------------------------
  console.log('\n--- 1. Cryptographic Password Verification (verifyPassword) ---');

  const adminSalt = 'in_coast_salt_admin_2026_demo';
  const adminHash = authService.hashPassword('admin123', adminSalt);
  const testUser = {
    username: 'admin',
    salt: adminSalt,
    passwordHash: adminHash
  };

  assert(
    authService.verifyPassword('admin123', testUser) === true,
    'verifyPassword succeeds with correct plaintext password and valid user hash'
  );

  assert(
    authService.verifyPassword('wrong_password', testUser) === false,
    'verifyPassword rejects incorrect password'
  );

  assert(
    authService.verifyPassword('', testUser) === false,
    'verifyPassword rejects empty password string'
  );

  assert(
    authService.verifyPassword(null, testUser) === false,
    'verifyPassword rejects null password'
  );

  assert(
    authService.verifyPassword('admin123', null) === false,
    'verifyPassword rejects null user object'
  );

  assert(
    authService.verifyPassword('admin123', { username: 'admin', salt: adminSalt }) === false,
    'verifyPassword rejects user object missing passwordHash'
  );

  assert(
    authService.verifyPassword('admin123', { username: 'admin', passwordHash: adminHash }) === false,
    'verifyPassword rejects user object missing salt'
  );

  assert(
    authService.verifyPassword('admin123', { username: 'admin', salt: adminSalt, passwordHash: 'short_hash' }) === false,
    'verifyPassword safely handles mismatched hash lengths without throwing'
  );

  assert(
    authService.verifyPassword('admin123', { username: 'admin', salt: adminSalt, passwordHash: 'zzzz_invalid_hex' }) === false,
    'verifyPassword safely handles invalid hex without throwing'
  );

  assert(
    authService.verifyPassword(12345, testUser) === false,
    'verifyPassword rejects non-string password type'
  );

  // -----------------------------------------------------------------
  // SECTION 2: IN-MEMORY DEMO USER AUTHENTICATION & FALLBACK
  // -----------------------------------------------------------------
  console.log('\n--- 2. In-Memory Demo User Authentication & Fallback ---');

  // Synchronous authenticateUser (disconnected MongoDB mode)
  const syncAdmin = authService.authenticateUser('admin', 'admin123');
  assert(syncAdmin !== null && syncAdmin.username === 'admin', 'authenticateUser returns admin user synchronously in decoupled mode');
  assert(syncAdmin.displayName === 'Dr. V. Raman', 'User profile includes correct displayName');
  assert(syncAdmin.passwordHash === undefined, 'Authenticated user object strips passwordHash');
  assert(syncAdmin.salt === undefined, 'Authenticated user object strips salt');

  // Email authentication
  const syncEmail = authService.authenticateUser('admin@in-coast.gov.in', 'admin123');
  assert(syncEmail !== null && syncEmail.username === 'admin', 'authenticateUser succeeds with email address');

  // Case insensitivity
  const syncUpper = authService.authenticateUser('ADMIN', 'admin123');
  assert(syncUpper !== null && syncUpper.username === 'admin', 'authenticateUser is case-insensitive for username');

  const syncEmailUpper = authService.authenticateUser('ADMIN@IN-COAST.GOV.IN', 'admin123');
  assert(syncEmailUpper !== null && syncEmailUpper.username === 'admin', 'authenticateUser is case-insensitive for email');

  // Analyst account
  const syncAnalyst = authService.authenticateUser('analyst', 'analyst123');
  assert(syncAnalyst !== null && syncAnalyst.username === 'analyst', 'authenticateUser succeeds for analyst account');

  // Invalid password
  const syncBadPass = authService.authenticateUser('admin', 'wrong_password');
  assert(syncBadPass === null, 'authenticateUser returns null for invalid password');

  // Non-existent user
  const syncNoUser = authService.authenticateUser('non_existent_officer', 'admin123');
  assert(syncNoUser === null, 'authenticateUser returns null for non-existent username');

  // Empty inputs
  assert(authService.authenticateUser('', '') === null, 'authenticateUser returns null for empty strings');
  assert(authService.authenticateUser(null, undefined) === null, 'authenticateUser returns null for null/undefined');

  // Async version
  const asyncAdmin = await authService.authenticateUserAsync('admin', 'admin123');
  assert(asyncAdmin !== null && asyncAdmin.username === 'admin', 'authenticateUserAsync returns admin user via Promise');

  // findUserByUsername
  const foundAdmin = await authService.findUserByUsername('admin');
  assert(foundAdmin !== null && foundAdmin.username === 'admin', 'findUserByUsername finds admin user');
  assert(foundAdmin.passwordHash === undefined, 'findUserByUsername strips passwordHash');
  assert(foundAdmin.salt === undefined, 'findUserByUsername strips salt');

  const foundNoUser = await authService.findUserByUsername('unknown_user');
  assert(foundNoUser === null, 'findUserByUsername returns null for unknown user');

  // -----------------------------------------------------------------
  // SECTION 3: MONGODB DATABASE LAYER INTEGRATION & USER LOOKUP
  // -----------------------------------------------------------------
  console.log('\n--- 3. MongoDB Collection Simulation & Authentication ---');

  // Build a simulated MongoDB collection to test database queries
  const mockDbStorage = new Map();
  const mockCollection = {
    async findOne(query) {
      for (const doc of mockDbStorage.values()) {
        if (query.$or) {
          const match = query.$or.some(clause => {
            if (clause.username && doc.username === clause.username) return true;
            if (clause.email && doc.email === clause.email) return true;
            return false;
          });
          if (match) return { ...doc };
        } else if (query.username && doc.username === query.username) {
          return { ...doc };
        }
      }
      return null;
    },
    async insertOne(doc) {
      const inserted = { _id: `mongo_id_${mockDbStorage.size + 1}`, ...doc };
      mockDbStorage.set(doc.username, inserted);
      return { acknowledged: true, insertedId: inserted._id };
    },
    async createIndex(keys, options) {
      return options && options.name ? options.name : 'index_created';
    }
  };

  const mockSessionsStorage = new Map();
  const mockSessionsCol = {
    async insertOne(doc) {
      mockSessionsStorage.set(doc.tokenHash, doc);
      return { acknowledged: true };
    },
    async findOne(query) {
      return mockSessionsStorage.get(query.tokenHash) || null;
    },
    async updateOne(query, update) {
      return { acknowledged: true };
    },
    async deleteOne(query) {
      const existed = mockSessionsStorage.has(query.tokenHash);
      mockSessionsStorage.delete(query.tokenHash);
      return { acknowledged: true, deletedCount: existed ? 1 : 0 };
    }
  };

  const mockDb = {
    collection(name) {
      if (name === User.COLLECTION_NAME) return mockCollection;
      if (name === 'sessions') return mockSessionsCol;
      throw new Error(`Unexpected collection: ${name}`);
    }
  };

  // Test seedDemoUsers with mock database
  const seedResult = await authService.seedDemoUsers(mockDb);
  assert(seedResult.seeded === 2, 'seedDemoUsers seeds 2 demo accounts into empty collection', `Seeded ${seedResult.seeded}`);
  assert(seedResult.existing === 0, 'seedDemoUsers reports 0 existing accounts initially');
  assert(mockDbStorage.has('admin'), 'mock MongoDB contains "admin" document');
  assert(mockDbStorage.has('analyst'), 'mock MongoDB contains "analyst" document');

  // Test idempotency: re-seeding should detect existing users
  const reseedResult = await authService.seedDemoUsers(mockDb);
  assert(reseedResult.seeded === 0, 'Re-seeding inserts 0 new users (idempotent)');
  assert(reseedResult.existing === 2, 'Re-seeding reports 2 existing users');

  // Verify MongoDB document structure created by User model helper
  const adminDoc = mockDbStorage.get('admin');
  assert(adminDoc.username === 'admin', 'MongoDB admin doc has normalized lowercase username');
  assert(adminDoc.role === 'admin', 'MongoDB admin doc has valid role');
  assert(adminDoc.passwordHash === adminHash, 'MongoDB admin doc stores secure hash');
  assert(adminDoc.salt === adminSalt, 'MongoDB admin doc stores salt');
  assert(adminDoc._id !== undefined, 'MongoDB admin doc has _id');

  // Test User.sanitizeUser
  const sanitizedAdminDoc = User.sanitizeUser(adminDoc);
  assert(sanitizedAdminDoc.passwordHash === undefined, 'User.sanitizeUser removes passwordHash');
  assert(sanitizedAdminDoc.salt === undefined, 'User.sanitizeUser removes salt');
  assert(sanitizedAdminDoc.username === 'admin', 'User.sanitizeUser preserves username');
  assert(sanitizedAdminDoc._id !== undefined, 'User.sanitizeUser preserves _id');

  // Add custom database user to verify DB lookup over demo users
  const customSalt = 'custom_salt_delhi_gis';
  const customHash = authService.hashPassword('specialpass789', customSalt);
  const customUserDoc = User.createUserDocument({
    username: 'dr_sharma',
    displayName: 'Dr. K. Sharma',
    role: 'analyst',
    email: 'ksharma@in-coast.gov.in',
    passwordHash: customHash,
    salt: customSalt
  });
  await mockCollection.insertOne(customUserDoc);
  assert(mockDbStorage.has('dr_sharma'), 'Custom user inserted into mock MongoDB collection');

  // Temporarily hook dbManager to use mockDb for connection simulation
  const originalGetDb = dbManager.getDb;
  const originalIsConnected = dbManager.isConnected;

  try {
    dbManager.getDb = () => mockDb;
    dbManager.isConnected = () => true;

    assert(dbManager.isConnected() === true, 'Simulated MongoDB connection is active');

    // Authenticate custom MongoDB user
    const dbAuthCustom = await authService.authenticateUser('dr_sharma', 'specialpass789');
    assert(dbAuthCustom !== null, 'authenticateUser finds and authenticates custom MongoDB user');
    assert(dbAuthCustom.username === 'dr_sharma', 'Authenticated custom user has correct username');
    assert(dbAuthCustom.displayName === 'Dr. K. Sharma', 'Authenticated custom user has correct displayName');
    assert(dbAuthCustom.passwordHash === undefined, 'Custom user object strips passwordHash');
    assert(dbAuthCustom.salt === undefined, 'Custom user object strips salt');

    // Email authentication for MongoDB user
    const dbAuthCustomEmail = await authService.authenticateUser('ksharma@in-coast.gov.in', 'specialpass789');
    assert(dbAuthCustomEmail !== null && dbAuthCustomEmail.username === 'dr_sharma', 'MongoDB user authenticates via email');

    // Invalid password for MongoDB user (MUST return null, not fall back)
    const dbAuthBadPass = await authService.authenticateUser('dr_sharma', 'wrong_pass');
    assert(dbAuthBadPass === null, 'authenticateUser rejects invalid password for MongoDB user');

    // Authenticate admin user from MongoDB collection
    const dbAuthAdmin = await authService.authenticateUser('admin', 'admin123');
    assert(dbAuthAdmin !== null && dbAuthAdmin.username === 'admin', 'authenticateUser authenticates seeded MongoDB admin');

    // findUserByUsername via MongoDB
    const dbFoundCustom = await authService.findUserByUsername('dr_sharma');
    assert(dbFoundCustom !== null && dbFoundCustom.username === 'dr_sharma', 'findUserByUsername retrieves custom user from MongoDB');
    assert(dbFoundCustom.passwordHash === undefined, 'findUserByUsername strips passwordHash');

    // Fallback when MongoDB document query encounters unknown user
    const dbAuthUnknown = await authService.authenticateUser('totally_unknown_user', 'any_pass');
    assert(dbAuthUnknown === null, 'authenticateUser returns null for user absent from both MongoDB and demo list');

    // login() helper with Promise resolution
    const loginResult = await authService.login('dr_sharma', 'specialpass789', true);
    assert(loginResult !== null, 'authService.login succeeds for MongoDB user');
    assert(loginResult.user.username === 'dr_sharma', 'login result returns correct user');
    assert(loginResult.session && loginResult.session.token.length === 64, 'login result generates 64-char session token');
    assert(authService.verifySession(loginResult.session.token) !== null, 'In-memory session verify succeeds for MongoDB user token');

    // Clean up created session
    authService.revokeSession(loginResult.session.token);
  } finally {
    // Restore dbManager methods
    dbManager.getDb = originalGetDb;
    dbManager.isConnected = originalIsConnected;
  }

  assert(dbManager.isConnected() === false, 'dbManager restored to decoupled state');

  // -----------------------------------------------------------------
  // SECTION 4: HTTP LOGIN INTEGRATION (authController)
  // -----------------------------------------------------------------
  console.log('\n--- 4. HTTP /api/auth/login End-to-End Tests ---');

  const testServer = http.createServer(app);
  await new Promise(resolve => testServer.listen(0, '127.0.0.1', resolve));
  const port = testServer.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // Test 4A: Valid login via HTTP
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'admin',
        password: 'admin123'
      })
    });
    const loginBody = await loginRes.json();
    assert(loginRes.status === 200, 'HTTP POST /api/auth/login returns 200');
    assert(loginBody.success === true, 'HTTP response body contains success: true');
    assert(loginBody.token === undefined, 'HTTP response body does NOT expose raw session token');
    assert(loginBody.user.username === 'admin', 'HTTP response body contains user "admin"');
    assert(loginBody.user.passwordHash === undefined, 'HTTP response body does not expose passwordHash');
    assert(loginBody.user.salt === undefined, 'HTTP response body does not expose salt');

    // Extract cookie
    const cookieHeader = loginRes.headers.get('set-cookie') || '';
    assert(cookieHeader.includes('auth_token='), 'HTTP response sets auth_token cookie');
    assert(cookieHeader.includes('HttpOnly'), 'auth_token cookie is HttpOnly');

    // Test 4B: Session check with received token
    const cookieMatch = cookieHeader.match(/auth_token=([^;]+)/);
    const token = cookieMatch ? cookieMatch[1] : '';
    assert(token.length === 64, 'Extracted 64-char token from HttpOnly cookie');

    const checkRes = await fetch(`${baseUrl}/api/auth/check`, {
      headers: { Cookie: `auth_token=${token}` }
    });
    const checkBody = await checkRes.json();
    assert(checkRes.status === 200, 'HTTP GET /api/auth/check returns 200');
    assert(checkBody.authenticated === true, 'Session check indicates authenticated: true');
    assert(checkBody.user.username === 'admin', 'Session check returns user profile');

    // Test 4C: Invalid credentials via HTTP
    const badLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'admin',
        password: 'wrong_password_777'
      })
    });
    const badLoginBody = await badLoginRes.json();
    assert(badLoginRes.status === 401, 'HTTP POST /api/auth/login with wrong password returns 401');
    assert(badLoginBody.error === 'Invalid credentials', 'HTTP response returns "Invalid credentials"');

    // Test 4D: Missing credentials via HTTP
    const emptyLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({})
    });
    assert(emptyLoginRes.status === 400, 'HTTP POST /api/auth/login with empty body returns 400');

    // Test 4E: Logout via HTTP
    const logoutRes = await fetch(`${baseUrl}/api/auth/logout`, {
      method: 'POST',
      headers: { Cookie: `auth_token=${token}` }
    });
    const logoutBody = await logoutRes.json();
    assert(logoutRes.status === 200, 'HTTP POST /api/auth/logout returns 200');
    assert(logoutBody.success === true, 'Logout body has success: true');

    // Verify session is invalidated
    const postLogoutCheck = await fetch(`${baseUrl}/api/auth/check`, {
      headers: { Cookie: `auth_token=${token}` }
    });
    const postLogoutBody = await postLogoutCheck.json();
    assert(postLogoutBody.authenticated === false, 'Session check after logout returns authenticated: false');

  } finally {
    await new Promise(resolve => testServer.close(resolve));
  }

  // -----------------------------------------------------------------
  // SUMMARY
  // -----------------------------------------------------------------
  console.log('\n=====================================================');
  console.log(`STEP 8C TEST RESULTS: ${passed} PASSED, ${failed} FAILED`);
  console.log('=====================================================');

  if (failed > 0) {
    process.exit(1);
  }
}

runMongoAuthTests().catch(err => {
  console.error('Fatal error in mongo_auth tests:', err);
  process.exit(1);
});
