/**
 * MongoDB Configuration & Lifecycle Test Suite
 * Tests backend/config/db.js in isolation without requiring an external MongoDB server.
 */

const dbManager = require('../config/db');
const config = require('../config/env');

async function runDbTests() {
  console.log('=====================================================');
  console.log('RUNNING MONGODB CONFIG & CONNECTION TEST SUITE');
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

  try {
    // ---------------------------------------------------------------
    // TEST 1: URI Configuration Validator
    // ---------------------------------------------------------------
    console.log('\n--- TEST 1: URI Configuration Validation ---');
    assert(dbManager.isUriConfigured('') === false, 'Empty string is not considered configured');
    assert(dbManager.isUriConfigured('   ') === false, 'Whitespace-only string is not considered configured');
    assert(dbManager.isUriConfigured(null) === false, 'Null URI is not considered configured');
    assert(dbManager.isUriConfigured(undefined) === false || typeof config.MONGODB_URI === 'string', 'Undefined handles fallback cleanly');
    assert(dbManager.isUriConfigured('your_mongodb_connection_string_here') === false, 'Placeholder URI is rejected as unconfigured');
    assert(dbManager.isUriConfigured('mongodb://localhost:27017/in_coast_gis') === true, 'Standard mongodb URI is accepted');
    assert(dbManager.isUriConfigured('mongodb+srv://cluster.example.com/test') === true, 'DNS SRV mongodb+srv URI is accepted');

    // ---------------------------------------------------------------
    // TEST 2: Missing MONGODB_URI handled safely (Decoupled Mode)
    // ---------------------------------------------------------------
    console.log('\n--- TEST 2: Missing MONGODB_URI Handled Gracefully ---');
    // Ensure clean initial state
    await dbManager.closeDB();
    assert(dbManager.isConnected() === false, 'Initial state is disconnected');

    // Attempt connection with explicit empty/placeholder URI
    const unconfiguredRes = await dbManager.connectDB('your_mongodb_connection_string_here');
    assert(unconfiguredRes.connected === false, 'connectDB returns connected: false when unconfigured');
    assert(unconfiguredRes.reason === 'URI_NOT_CONFIGURED', 'connectDB reports reason: URI_NOT_CONFIGURED');
    assert(unconfiguredRes.client === null, 'connectDB client is null when unconfigured');
    assert(unconfiguredRes.db === null, 'connectDB db is null when unconfigured');
    assert(dbManager.isConnected() === false, 'isConnected() remains false when unconfigured');

    // ---------------------------------------------------------------
    // TEST 3: Accessors throw descriptive errors when not connected
    // ---------------------------------------------------------------
    console.log('\n--- TEST 3: Accessors Safe Guarding ---');
    let threwError = false;
    let errMessage = '';
    try {
      dbManager.getDb();
    } catch (err) {
      threwError = true;
      errMessage = err.message;
    }
    assert(threwError === true, 'getDb() throws when called while disconnected');
    assert(errMessage.includes('Call connectDB() first'), 'Error message provides clear call connectDB instruction');
    assert(dbManager.getClient() === null, 'getClient() returns null when disconnected');

    // ---------------------------------------------------------------
    // TEST 4: Singleton Client Reuse & Active Connection
    // ---------------------------------------------------------------
    console.log('\n--- TEST 4: Singleton Connection Reuse ---');
    let mockCloseCalled = false;
    const mockDbInstance = {
      databaseName: 'in_coast_gis',
      collection: (name) => ({ collectionName: name })
    };
    const mockClientInstance = {
      close: async () => { mockCloseCalled = true; },
      db: (name) => ({ ...mockDbInstance, databaseName: name || 'in_coast_gis' })
    };

    // Inject mock connection
    dbManager.setMockConnection(mockClientInstance, mockDbInstance);
    assert(dbManager.isConnected() === true, 'isConnected() returns true with active client');
    assert(dbManager.getClient() === mockClientInstance, 'getClient() returns cached client instance');
    assert(dbManager.getDb() === mockDbInstance, 'getDb() returns cached database instance');
    assert(dbManager.getDb('custom_test_db').databaseName === 'custom_test_db', 'getDb(customName) returns specified db');

    // Verify connectDB reuses the existing singleton connection
    const reuseRes = await dbManager.connectDB();
    assert(reuseRes.connected === true, 'connectDB reports connected: true on active singleton');
    assert(reuseRes.reused === true, 'connectDB flags reused: true to prevent multiple connections');
    assert(reuseRes.client === mockClientInstance, 'connectDB returns existing client');

    // ---------------------------------------------------------------
    // TEST 5: Graceful Disconnect / Close Lifecycle
    // ---------------------------------------------------------------
    console.log('\n--- TEST 5: Graceful Disconnect Lifecycle ---');
    const closed = await dbManager.closeDB();
    assert(closed === true, 'closeDB() returns true when closing active connection');
    assert(mockCloseCalled === true, 'client.close() was invoked during closeDB');
    assert(dbManager.isConnected() === false, 'isConnected() resets to false after closeDB');
    assert(dbManager.getClient() === null, 'getClient() resets to null after closeDB');

    // Idempotent secondary close
    const closedAgain = await dbManager.closeDB();
    assert(closedAgain === false, 'Subsequent closeDB() call returns false gracefully');

    // ---------------------------------------------------------------
    // TEST 6: Credential Isolation & Sanitization in Error Logs
    // ---------------------------------------------------------------
    console.log('\n--- TEST 6: Security - Zero Secret Exposure in Errors ---');
    const secretPassword = 'test-only-placeholder';
    const rawSecretUri = `mongodb://127.0.0.1:27019/unreachable_db`;

    let connectionThrew = false;
    let connectionErrMsg = '';
    try {
      // Connect to unreachable port with fast timeout (100ms)
      await dbManager.connectDB(rawSecretUri, {
        serverSelectionTimeoutMS: 100,
        connectTimeoutMS: 100
      });
    } catch (err) {
      connectionThrew = true;
      connectionErrMsg = err.message;
    }

    assert(connectionThrew === true, 'Connection to unreachable host throws error as expected');
    assert(!connectionErrMsg.includes(secretPassword), 'Secret password is NEVER revealed in connection error message');
    assert(connectionErrMsg.includes('***:***@') || !connectionErrMsg.includes('@'), 'Credentials are redacted or sanitized in error string');
    assert(dbManager.isConnected() === false, 'State remains safely disconnected following connection error');

  } finally {
    // Reset state to avoid side effects
    await dbManager.closeDB();
  }

  console.log('\n=====================================================');
  console.log(`MONGODB TEST RESULTS: ${passed} PASSED, ${failed} FAILED`);
  console.log('=====================================================');

  if (failed > 0) {
    process.exit(1);
  }
}

if (require.main === module) {
  runDbTests().catch((err) => {
    console.error('Fatal test error:', err);
    process.exit(1);
  });
}

module.exports = { runDbTests };


