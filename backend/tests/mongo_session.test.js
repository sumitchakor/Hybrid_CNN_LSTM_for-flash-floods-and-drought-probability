/**
 * IN-COAST GIS - Coastal India Climate Risk Observatory
 * MongoDB Session Migration & Persistence Test Suite (Step 8D)
 *
 * Verifies:
 * 1. Session token generation (64-char cryptographically random hex)
 * 2. Raw token is NEVER stored in database
 * 3. SHA-256 tokenHash is stored in MongoDB sessions collection
 * 4. MongoDB session document creation and field normalization
 * 5. Session lookup by tokenHash
 * 6. Invalid token rejection
 * 7. Expired session rejection (application-level check)
 * 8. lastAccessedAt update on session verification
 * 9. Logout revokes and deletes MongoDB session
 * 10. auth_token cookie delivered exclusively via HttpOnly header
 * 11. Login JSON response does NOT contain raw token
 * 12. Fallback to in-memory sessions when disconnected
 * 13. Resilient error handling when database fails or is unavailable
 * 14. Zero leakage of tokenHash, rawToken, passwordHash, or salt
 * 15. TTL index configuration (expireAfterSeconds: 0)
 */

const http = require('http');
const crypto = require('crypto');
const authService = require('../services/authService');
const Session = require('../models/Session');
const User = require('../models/User');
const dbManager = require('../config/db');
const app = require('../server');

async function runMongoSessionTests() {
  console.log('=====================================================');
  console.log('RUNNING STEP 8D: MONGODB SESSION MIGRATION TEST SUITE');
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
  // 1. SESSION TOKEN GENERATION & SECURITY REQUIREMENTS
  // -----------------------------------------------------------------
  console.log('\n--- 1. Session Token Generation & Hashing (Session.js) ---');

  const testUser = {
    username: 'admin',
    displayName: 'Dr. V. Raman',
    role: 'admin',
    email: 'admin@in-coast.gov.in',
    isDemoAccount: true
  };

  // Generate session in decoupled mode
  const syncSession = authService.createSession(testUser, false);
  assert(syncSession && typeof syncSession.token === 'string', 'Session token is a string');
  assert(syncSession.token.length === 64, 'Session token is 64-character hexadecimal (32 random bytes)');
  assert(/^[0-9a-f]{64}$/.test(syncSession.token), 'Session token matches hex format');

  // SHA-256 tokenHash verification
  const computedHash = Session.hashToken(syncSession.token);
  assert(typeof computedHash === 'string' && computedHash.length === 64, 'Session.hashToken produces 64-char SHA-256 hex digest');
  assert(computedHash === crypto.createHash('sha256').update(syncSession.token).digest('hex'), 'Session.hashToken accurately matches crypto.createHash SHA-256');

  // -----------------------------------------------------------------
  // 2. RAW TOKEN IS NEVER STORED & SHA-256 tokenHash IS STORED
  // -----------------------------------------------------------------
  console.log('\n--- 2. Raw Token Never Stored & TokenHash Stored ---');

  const sessionDocPayload = Session.createSessionDocument({
    token: syncSession.token,
    username: testUser.username,
    rememberMe: false,
    expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000)
  });

  assert(sessionDocPayload.tokenHash === computedHash, 'Session document stores computed tokenHash');
  assert(sessionDocPayload.token === undefined, 'Session document does NOT store raw token field');
  assert(sessionDocPayload.rawToken === undefined, 'Session document does NOT store rawToken field');
  assert(!JSON.stringify(sessionDocPayload).includes(syncSession.token), 'Raw session token does NOT appear anywhere in serialized session document');

  // -----------------------------------------------------------------
  // 3. MONGODB SESSIONS COLLECTION SIMULATION
  // -----------------------------------------------------------------
  console.log('\n--- 3. MongoDB Sessions Collection Simulation ---');

  const mockSessionDb = new Map();
  let lastUpdateOperation = null;

  const mockSessionsCollection = {
    async insertOne(doc) {
      const inserted = { _id: `session_mongo_id_${mockSessionDb.size + 1}`, ...doc };
      mockSessionDb.set(doc.tokenHash, inserted);
      return { acknowledged: true, insertedId: inserted._id };
    },
    async findOne(query) {
      if (query.tokenHash) {
        const found = mockSessionDb.get(query.tokenHash);
        return found ? { ...found } : null;
      }
      return null;
    },
    async updateOne(filter, update) {
      if (filter.tokenHash && mockSessionDb.has(filter.tokenHash)) {
        const item = mockSessionDb.get(filter.tokenHash);
        if (update.$set) {
          Object.assign(item, update.$set);
        }
        lastUpdateOperation = update;
        return { acknowledged: true, matchedCount: 1, modifiedCount: 1 };
      }
      return { acknowledged: true, matchedCount: 0, modifiedCount: 0 };
    },
    async deleteOne(filter) {
      if (filter.tokenHash) {
        const existed = mockSessionDb.has(filter.tokenHash);
        mockSessionDb.delete(filter.tokenHash);
        return { acknowledged: true, deletedCount: existed ? 1 : 0 };
      }
      return { acknowledged: true, deletedCount: 0 };
    },
    async createIndex(keys, options) {
      return options && options.name ? options.name : 'idx_created';
    }
  };

  const mockUsersCollection = {
    async findOne(query) {
      if (query.username === 'admin' || (query.$or && query.$or.some(c => c.username === 'admin'))) {
        return {
          username: 'admin',
          displayName: 'Dr. V. Raman',
          role: 'admin',
          email: 'admin@in-coast.gov.in',
          passwordHash: 'dummy_hash',
          salt: 'dummy_salt'
        };
      }
      return null;
    }
  };

  const mockDb = {
    collection(name) {
      if (name === Session.COLLECTION_NAME) return mockSessionsCollection;
      if (name === User.COLLECTION_NAME) return mockUsersCollection;
      throw new Error(`Unexpected collection: ${name}`);
    }
  };

  // Temporarily hook dbManager to use mockDb
  const originalGetDb = dbManager.getDb;
  const originalIsConnected = dbManager.isConnected;

  try {
    dbManager.getDb = () => mockDb;
    dbManager.isConnected = () => true;

    assert(dbManager.isConnected() === true, 'MongoDB connection simulation active');

    // 4. Session Creation with MongoDB persistence
    console.log('\n--- 4. Session Creation with MongoDB Persistence ---');
    const mongoSession = await authService.createSession(testUser, true);
    assert(mongoSession && typeof mongoSession.token === 'string', 'createSession returns session object with raw token for Set-Cookie');
    assert(mongoSession.maxAgeSeconds === 7 * 24 * 60 * 60, 'RememberMe session sets 7-day maxAgeSeconds');

    const expectedHash = Session.hashToken(mongoSession.token);
    assert(mockSessionDb.has(expectedHash), 'Session document successfully inserted into MongoDB sessions collection');

    const insertedDoc = mockSessionDb.get(expectedHash);
    assert(insertedDoc.username === 'admin', 'MongoDB session document stores normalized username');
    assert(insertedDoc.tokenHash === expectedHash, 'MongoDB session document stores SHA-256 tokenHash');
    assert(insertedDoc.rememberMe === true, 'MongoDB session document stores rememberMe flag');
    assert(insertedDoc.expiresAt instanceof Date, 'MongoDB session document stores expiresAt as Date');
    assert(insertedDoc.createdAt instanceof Date, 'MongoDB session document stores createdAt as Date');
    assert(insertedDoc.lastAccessedAt instanceof Date, 'MongoDB session document stores lastAccessedAt as Date');
    assert(insertedDoc.token === undefined, 'MongoDB session document does NOT contain raw token');

    // 5. Session Lookup by tokenHash
    console.log('\n--- 5. Session Lookup by tokenHash ---');
    const verifiedUser = await authService.verifySession(mongoSession.token);
    assert(verifiedUser !== null, 'verifySession retrieves user from MongoDB session');
    assert(verifiedUser.username === 'admin', 'Verified user has correct username');
    assert(verifiedUser.displayName === 'Dr. V. Raman', 'Verified user has correct displayName');
    assert(verifiedUser.passwordHash === undefined, 'Verified user strips passwordHash');
    assert(verifiedUser.salt === undefined, 'Verified user strips salt');
    assert(verifiedUser.tokenHash === undefined, 'Verified user strips tokenHash');

    // 8. lastAccessedAt update
    console.log('\n--- 8. lastAccessedAt Update on Active Session ---');
    assert(lastUpdateOperation !== null, 'verifySession triggered an update on the session');
    assert(lastUpdateOperation.$set && lastUpdateOperation.$set.lastAccessedAt instanceof Date, 'lastAccessedAt was updated with a new Date');

    // 6. Invalid token rejection
    console.log('\n--- 6. Invalid Token Rejection ---');
    const invalidVerify = await authService.verifySession('invalid_tampered_token_abcdef1234567890');
    assert(invalidVerify === null, 'verifySession rejects unknown/invalid token');
    assert(await authService.verifySession('') === null, 'verifySession rejects empty token string');
    assert(await authService.verifySession(null) === null, 'verifySession rejects null token');

    // 7. Expired session rejection
    console.log('\n--- 7. Expired Session Rejection ---');
    const expiredToken = crypto.randomBytes(32).toString('hex');
    const expiredHash = Session.hashToken(expiredToken);
    const expiredDoc = Session.createSessionDocument({
      tokenHash: expiredHash,
      username: 'admin',
      rememberMe: false,
      createdAt: new Date(Date.now() - 48 * 60 * 60 * 1000),
      expiresAt: new Date(Date.now() - 1000) // 1 second in the past
    });
    await mockSessionsCollection.insertOne(expiredDoc);
    assert(mockSessionDb.has(expiredHash), 'Expired session inserted into mock collection');

    const expiredResult = await authService.verifySession(expiredToken);
    assert(expiredResult === null, 'verifySession rejects expired session even if present in collection');

    // 9. Logout deletes MongoDB session
    console.log('\n--- 9. Logout Deletes MongoDB Session ---');
    const logoutToken = mongoSession.token;
    assert(mockSessionDb.has(expectedHash), 'Session exists in MongoDB before logout');

    const revokeResult = await authService.revokeSession(logoutToken);
    assert(revokeResult === true, 'revokeSession returns true');
    assert(!mockSessionDb.has(expectedHash), 'revokeSession deleted session document from MongoDB collection');

    const checkAfterRevoke = await authService.verifySession(logoutToken);
    assert(checkAfterRevoke === null, 'verifySession returns null after session is revoked');

    // 15. TTL Index configuration
    console.log('\n--- 15. TTL Index Configuration ---');
    const ttlIndex = Session.INDEXES.find(idx => idx.expireAfterSeconds !== undefined);
    assert(ttlIndex !== undefined, 'Session model defines an index with expireAfterSeconds');
    assert(ttlIndex.key.expiresAt === 1, 'TTL index is on field "expiresAt"');
    assert(ttlIndex.expireAfterSeconds === 0, 'TTL index expireAfterSeconds is set to 0 for exact timestamp expiry');

    const uniqueIndex = Session.INDEXES.find(idx => idx.unique === true);
    assert(uniqueIndex !== undefined && uniqueIndex.key.tokenHash === 1, 'Session model defines unique index on "tokenHash"');

    // Call ensureSessionIndexes
    await authService.ensureSessionIndexes(mockDb);
    assert(true, 'ensureSessionIndexes executed without error');

  } finally {
    dbManager.getDb = originalGetDb;
    dbManager.isConnected = originalIsConnected;
  }

  // -----------------------------------------------------------------
  // 12. MONGODB FALLBACK TO IN-MEMORY SESSIONS
  // -----------------------------------------------------------------
  console.log('\n--- 12. Fallback to In-Memory Sessions When Disconnected ---');
  assert(dbManager.isConnected() === false, 'dbManager is in decoupled mode');

  const fallbackSession = authService.createSession(testUser, false);
  assert(fallbackSession && typeof fallbackSession.token === 'string', 'createSession works synchronously in decoupled mode');

  const fallbackUser = authService.verifySession(fallbackSession.token);
  assert(fallbackUser !== null && fallbackUser.username === 'admin', 'verifySession retrieves user from in-memory store');

  const fallbackRevoke = authService.revokeSession(fallbackSession.token);
  assert(fallbackRevoke === true, 'revokeSession removes session from in-memory store');
  assert(authService.verifySession(fallbackSession.token) === null, 'verifySession returns null after in-memory revocation');

  // -----------------------------------------------------------------
  // 13. MONGODB UNAVAILABLE / ERROR RESILIENCE
  // -----------------------------------------------------------------
  console.log('\n--- 13. Database Unavailable Resilience ---');
  const errorDb = {
    collection() {
      throw new Error('Simulated Database Connection Failure');
    }
  };

  try {
    dbManager.getDb = () => errorDb;
    dbManager.isConnected = () => true;

    // createSession should not crash; it catches error and returns sessionObj
    const resilientSession = await authService.createSession(testUser, false);
    assert(resilientSession && typeof resilientSession.token === 'string', 'createSession handles database failure gracefully');

    // verifySession should fall back to memory without crashing
    const resilientUser = await authService.verifySession(resilientSession.token);
    assert(resilientUser !== null && resilientUser.username === 'admin', 'verifySession falls back to in-memory cache upon db error');

    // revokeSession should handle error cleanly
    const resilientRevoke = await authService.revokeSession(resilientSession.token);
    assert(resilientRevoke === true, 'revokeSession cleans up memory store even if db throws');
  } finally {
    dbManager.getDb = originalGetDb;
    dbManager.isConnected = originalIsConnected;
  }

  // -----------------------------------------------------------------
  // 10, 11, 14. END-TO-END HTTP LOGIN & SECURITY CHECKS
  // -----------------------------------------------------------------
  console.log('\n--- 10, 11, 14. HTTP Login Security Checks (No Token Leakage) ---');

  const testServer = http.createServer(app);
  await new Promise(resolve => testServer.listen(0, '127.0.0.1', resolve));
  const port = testServer.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // Perform login
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'admin',
        password: 'admin123',
        rememberMe: true
      })
    });

    const loginBody = await loginRes.json();
    const setCookie = loginRes.headers.get('set-cookie') || '';

    // 10. Cookie remains HttpOnly
    assert(loginRes.status === 200, 'HTTP POST /api/auth/login returns 200');
    assert(setCookie.includes('auth_token='), 'Set-Cookie header includes auth_token');
    assert(setCookie.includes('HttpOnly'), 'auth_token cookie contains HttpOnly flag');
    assert(setCookie.includes('SameSite=Lax'), 'auth_token cookie contains SameSite=Lax');
    assert(setCookie.includes('Path=/'), 'auth_token cookie contains Path=/');

    // 11. Login JSON does not contain token
    assert(loginBody.token === undefined, 'Login JSON response does NOT contain "token" field');
    assert(loginBody.tokenHash === undefined, 'Login JSON response does NOT contain "tokenHash" field');
    assert(loginBody.rawToken === undefined, 'Login JSON response does NOT contain "rawToken" field');

    // 14. Zero secret leakage
    const rawJson = JSON.stringify(loginBody);
    assert(!rawJson.includes('passwordHash'), 'Login JSON does NOT contain "passwordHash"');
    assert(!rawJson.includes('salt'), 'Login JSON does NOT contain "salt"');
    assert(!rawJson.includes('mongodb://'), 'Login JSON does NOT contain MongoDB URI');

    // Extract cookie token for authenticated verification
    const cookieMatch = setCookie.match(/auth_token=([^;]+)/);
    const rawToken = cookieMatch ? cookieMatch[1] : '';
    assert(rawToken.length === 64, 'Extracted raw token from cookie is 64 characters');

    // GET /api/auth/check
    const checkRes = await fetch(`${baseUrl}/api/auth/check`, {
      headers: { Cookie: `auth_token=${rawToken}` }
    });
    const checkBody = await checkRes.json();
    assert(checkRes.status === 200, 'GET /api/auth/check returns 200');
    assert(checkBody.authenticated === true, 'Session check indicates authenticated: true');
    assert(checkBody.user && checkBody.user.username === 'admin', 'Session check returns user profile');
    assert(checkBody.token === undefined, 'GET /api/auth/check JSON does NOT contain token');
    assert(checkBody.tokenHash === undefined, 'GET /api/auth/check JSON does NOT contain tokenHash');

    // POST /api/auth/logout
    const logoutRes = await fetch(`${baseUrl}/api/auth/logout`, {
      method: 'POST',
      headers: { Cookie: `auth_token=${rawToken}` }
    });
    const logoutBody = await logoutRes.json();
    const logoutCookie = logoutRes.headers.get('set-cookie') || '';

    assert(logoutRes.status === 200, 'POST /api/auth/logout returns 200');
    assert(logoutBody.success === true, 'Logout body has success: true');
    assert(logoutBody.token === undefined, 'Logout JSON does NOT contain token');
    assert(logoutCookie.includes('Max-Age=0'), 'Logout clears cookie with Max-Age=0');

    // Confirm session is no longer authenticated
    const postLogoutCheck = await fetch(`${baseUrl}/api/auth/check`, {
      headers: { Cookie: `auth_token=${rawToken}` }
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
  console.log(`STEP 8D TEST RESULTS: ${passed} PASSED, ${failed} FAILED`);
  console.log('=====================================================');

  if (failed > 0) {
    process.exit(1);
  }
}

runMongoSessionTests().catch(err => {
  console.error('Fatal error in mongo_session tests:', err);
  process.exit(1);
});
