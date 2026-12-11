/**
 * IN-COAST GIS - Coastal India Climate Risk Observatory
 * Prediction API Test Suite (Step 8E)
 *
 * Verifies 28 test requirements across Authentication, Validation,
 * Query Behavior, CRUD/Data Storage, and Failure/Security handling.
 */

// These tests exercise the MongoDB path; the live CNN-LSTM path is covered by ml_integration.test.js
process.env.PREDICTION_SOURCE = 'db';

const http = require('http');
const app = require('../server');
const dbManager = require('../config/db');
const Prediction = require('../models/Prediction');
const User = require('../models/User');
const Session = require('../models/Session');
const authService = require('../services/authService');
const predictionService = require('../services/predictionService');

async function runPredictionApiTests() {
  console.log('=====================================================');
  console.log('RUNNING STEP 8E: PREDICTION API TEST SUITE');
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

  // Set up mock MongoDB collections for test isolation
  const mockPredictionsStorage = [];
  const mockUsersStorage = new Map();
  const mockSessionsStorage = new Map();

  // Pre-populate users
  mockUsersStorage.set('admin', {
    username: 'admin',
    displayName: 'Dr. V. Raman',
    role: 'admin',
    email: 'admin@in-coast.gov.in',
    salt: 'salt_admin',
    passwordHash: authService.hashPassword('admin123', 'salt_admin')
  });

  mockUsersStorage.set('analyst', {
    username: 'analyst',
    displayName: 'A. Sen',
    role: 'analyst',
    email: 'analyst@in-coast.gov.in',
    salt: 'salt_analyst',
    passwordHash: authService.hashPassword('analyst123', 'salt_analyst')
  });

  mockUsersStorage.set('viewer', {
    username: 'viewer',
    displayName: 'Guest Viewer',
    role: 'viewer', // neither admin nor analyst
    email: 'viewer@in-coast.gov.in',
    salt: 'salt_viewer',
    passwordHash: authService.hashPassword('viewer123', 'salt_viewer')
  });

  const mockPredictionsCol = {
    async insertOne(doc) {
      const inserted = { _id: `pred_id_${mockPredictionsStorage.length + 1}`, ...doc };
      mockPredictionsStorage.push(inserted);
      return { acknowledged: true, insertedId: inserted._id };
    },
    async findOne(query, options = {}) {
      let filtered = mockPredictionsStorage.slice();
      if (query.state instanceof RegExp) {
        filtered = filtered.filter(p => query.state.test(p.state));
      } else if (query.state) {
        filtered = filtered.filter(p => p.state.toLowerCase() === query.state.toLowerCase());
      }
      if (options.sort && options.sort.createdAt === -1) {
        filtered.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
      }
      return filtered.length > 0 ? { ...filtered[0] } : null;
    },
    find(query = {}, options = {}) {
      let filtered = mockPredictionsStorage.slice();
      if (query.state instanceof RegExp) {
        filtered = filtered.filter(p => query.state.test(p.state));
      } else if (query.state) {
        filtered = filtered.filter(p => p.state.toLowerCase() === query.state.toLowerCase());
      }
      if (query.isCoastal !== undefined) {
        filtered = filtered.filter(p => p.isCoastal === query.isCoastal);
      }
      if (query['prediction.modelVersion']) {
        filtered = filtered.filter(p => p.prediction && p.prediction.modelVersion === query['prediction.modelVersion']);
      }

      let sortDirection = -1;
      let limitValue = 20;

      const cursor = {
        sort(sortObj) {
          if (sortObj && sortObj.createdAt === -1) {
            filtered.sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
          }
          return cursor;
        },
        limit(num) {
          limitValue = num;
          return cursor;
        },
        async toArray() {
          return filtered.slice(0, limitValue).map(item => ({ ...item }));
        }
      };
      return cursor;
    },
    async createIndex(keys, options) {
      return options && options.name ? options.name : 'index_created';
    }
  };

  const mockUsersCol = {
    async findOne(query) {
      if (query.username) {
        const u = mockUsersStorage.get(query.username.toLowerCase());
        return u ? { ...u } : null;
      }
      if (query.$or) {
        for (const item of mockUsersStorage.values()) {
          const match = query.$or.some(clause => clause.username === item.username || clause.email === item.email);
          if (match) return { ...item };
        }
      }
      return null;
    }
  };

  const mockSessionsCol = {
    async insertOne(doc) {
      mockSessionsStorage.set(doc.tokenHash, { ...doc });
      return { acknowledged: true };
    },
    async findOne(query) {
      const s = mockSessionsStorage.get(query.tokenHash);
      return s ? { ...s } : null;
    },
    async updateOne(filter, update) {
      if (filter.tokenHash && mockSessionsStorage.has(filter.tokenHash)) {
        const s = mockSessionsStorage.get(filter.tokenHash);
        if (update.$set) Object.assign(s, update.$set);
        return { acknowledged: true, matchedCount: 1, modifiedCount: 1 };
      }
      return { acknowledged: true, matchedCount: 0, modifiedCount: 0 };
    },
    async deleteOne(filter) {
      const existed = mockSessionsStorage.has(filter.tokenHash);
      mockSessionsStorage.delete(filter.tokenHash);
      return { acknowledged: true, deletedCount: existed ? 1 : 0 };
    },
    async createIndex(keys, options) {
      return options && options.name ? options.name : 'idx_created';
    }
  };

  const mockDb = {
    collection(name) {
      if (name === Prediction.COLLECTION_NAME) return mockPredictionsCol;
      if (name === User.COLLECTION_NAME) return mockUsersCol;
      if (name === Session.COLLECTION_NAME) return mockSessionsCol;
      throw new Error(`Unexpected collection in mockDb: ${name}`);
    }
  };

  // Temporarily hook dbManager
  const originalGetDb = dbManager.getDb;
  const originalIsConnected = dbManager.isConnected;

  dbManager.getDb = () => mockDb;
  dbManager.isConnected = () => true;

  // Start ephemeral server
  const testServer = http.createServer(app);
  await new Promise(resolve => testServer.listen(0, '127.0.0.1', resolve));
  const port = testServer.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;

  try {
    // Helper to log in and get cookie header
    async function loginAndGetCookie(username, password) {
      const res = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password })
      });
      const cookieHeader = res.headers.get('set-cookie') || '';
      const cookieMatch = cookieHeader.match(/auth_token=([^;]+)/);
      return cookieMatch ? `auth_token=${cookieMatch[1]}` : '';
    }

    const adminCookie = await loginAndGetCookie('admin', 'admin123');
    const analystCookie = await loginAndGetCookie('analyst', 'analyst123');
    const viewerCookie = await loginAndGetCookie('viewer', 'viewer123');

    assert(adminCookie.length > 0, 'Admin successfully logged in for test suite');
    assert(analystCookie.length > 0, 'Analyst successfully logged in for test suite');
    assert(viewerCookie.length > 0, 'Viewer successfully logged in for test suite');

    // Sample valid prediction payload
    const validPredictionPayload = {
      state: 'Maharashtra',
      stateCode: 'MH',
      isCoastal: true,
      region: 'Konkan Coast',
      prediction: {
        floodProbability: 78.4,
        droughtProbability: 14.3,
        climatePhase: 'El Niño Transition (Stage IV)',
        modelVersion: 'v2.4-Hybrid'
      },
      environmental: {
        rainfall: 145.2,
        surfaceTemperature: 29.4,
        soilMoisture: 0.42,
        soilSaturation: 92,
        NDVI: 0.61,
        runoff: 18.4,
        elevation: 14
      },
      spatial: {
        latitude: 19.076,
        longitude: 72.877
      }
    };

    // -------------------------------------------------------------
    // SECTION 1: AUTHENTICATION & AUTHORIZATION (TESTS 1 - 6)
    // -------------------------------------------------------------
    console.log('\n--- Section 1: Authentication & Authorization Tests ---');

    // 1. Unauthenticated GET rejected
    const unauthGetRes = await fetch(`${baseUrl}/api/predictions`);
    assert(unauthGetRes.status === 401, '1. Unauthenticated GET /api/predictions rejected with 401');

    // 2. Unauthenticated POST rejected
    const unauthPostRes = await fetch(`${baseUrl}/api/predictions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(validPredictionPayload)
    });
    assert(unauthPostRes.status === 401, '2. Unauthenticated POST /api/predictions rejected with 401');

    // 3. Authenticated analyst can GET
    const analystGetRes = await fetch(`${baseUrl}/api/predictions`, {
      headers: { Cookie: analystCookie }
    });
    const analystGetData = await analystGetRes.json();
    assert(analystGetRes.status === 200, '3. Authenticated analyst can GET /api/predictions (HTTP 200)');
    assert(analystGetData.success === true && Array.isArray(analystGetData.data), 'GET response format contains success: true and data array');

    // 4. Authenticated admin can GET
    const adminGetRes = await fetch(`${baseUrl}/api/predictions`, {
      headers: { Cookie: adminCookie }
    });
    assert(adminGetRes.status === 200, '4. Authenticated admin can GET /api/predictions (HTTP 200)');

    // 5. Authenticated analyst can POST
    const analystPostRes = await fetch(`${baseUrl}/api/predictions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: analystCookie },
      body: JSON.stringify(validPredictionPayload)
    });
    const analystPostData = await analystPostRes.json();
    assert(analystPostRes.status === 201, '5. Authenticated analyst can POST /api/predictions (HTTP 201)');
    assert(analystPostData.success === true, 'POST response body contains success: true');
    assert(analystPostData.data.state === 'Maharashtra', 'Returned prediction data has correct state');

    // 6. Authenticated admin can POST
    const adminPayload = {
      ...validPredictionPayload,
      state: 'Gujarat',
      stateCode: 'GJ',
      region: 'Kathiawar Coast'
    };
    const adminPostRes = await fetch(`${baseUrl}/api/predictions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify(adminPayload)
    });
    assert(adminPostRes.status === 201, '6. Authenticated admin can POST /api/predictions (HTTP 201)');

    // Non-admin / non-analyst forbidden
    const viewerPostRes = await fetch(`${baseUrl}/api/predictions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: viewerCookie },
      body: JSON.stringify(validPredictionPayload)
    });
    assert(viewerPostRes.status === 403, 'User without admin or analyst role is rejected with 403 Forbidden');

    // -------------------------------------------------------------
    // SECTION 2: VALIDATION (TESTS 7 - 14)
    // -------------------------------------------------------------
    console.log('\n--- Section 2: Validation Tests ---');

    async function postInvalid(modifiedFields) {
      const payload = JSON.parse(JSON.stringify(validPredictionPayload));
      for (const [key, val] of Object.entries(modifiedFields)) {
        if (key.includes('.')) {
          const parts = key.split('.');
          payload[parts[0]][parts[1]] = val;
        } else {
          payload[key] = val;
        }
      }
      return await fetch(`${baseUrl}/api/predictions`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
        body: JSON.stringify(payload)
      });
    }

    // 7. Missing state rejected
    const noStateRes = await postInvalid({ state: '' });
    assert(noStateRes.status === 400, '7. Missing state rejected with 400');
    const noStateData = await noStateRes.json();
    assert(noStateData.success === false && Array.isArray(noStateData.details), 'Validation response contains details array');

    // 8. Invalid flood probability rejected
    const badFloodRes = await postInvalid({ 'prediction.floodProbability': 150 });
    assert(badFloodRes.status === 400, '8. Flood probability > 100 rejected with 400');

    // 9. Invalid drought probability rejected
    const badDroughtRes = await postInvalid({ 'prediction.droughtProbability': -10 });
    assert(badDroughtRes.status === 400, '9. Negative drought probability rejected with 400');

    // 10. Invalid soil saturation rejected
    const badSatRes = await postInvalid({ 'environmental.soilSaturation': 120 });
    assert(badSatRes.status === 400, '10. Soil saturation > 100 rejected with 400');

    // 11. Invalid NDVI rejected
    const badNdviRes = await postInvalid({ 'environmental.NDVI': 1.8 });
    assert(badNdviRes.status === 400, '11. NDVI > 1.0 rejected with 400');

    // 12. Invalid coordinates rejected
    const badCoordRes = await postInvalid({ 'spatial.latitude': 95.0 });
    assert(badCoordRes.status === 400, '12. Latitude > 90 rejected with 400');

    // 13. Invalid numeric telemetry rejected
    const stringRainRes = await postInvalid({ 'environmental.rainfall': 'heavy_rain' });
    assert(stringRainRes.status === 400, '13. String telemetry where numeric is required rejected with 400');

    // 14. Invalid nested prediction structure rejected
    const noPredRes = await postInvalid({ prediction: 'invalid_string' });
    assert(noPredRes.status === 400, '14. Malformed non-object prediction rejected with 400');

    // -------------------------------------------------------------
    // SECTION 3: QUERY BEHAVIOR (TESTS 15 - 20)
    // -------------------------------------------------------------
    console.log('\n--- Section 3: Query Behavior Tests ---');

    // 15. State filter works
    const filterStateRes = await fetch(`${baseUrl}/api/predictions?state=Gujarat`, {
      headers: { Cookie: adminCookie }
    });
    const filterStateData = await filterStateRes.json();
    assert(filterStateRes.status === 200, '15. GET /api/predictions?state=Gujarat returns 200');
    assert(filterStateData.data.every(p => p.state === 'Gujarat'), 'State filter returns only Gujarat records');

    // 16. isCoastal filter works
    const filterCoastalRes = await fetch(`${baseUrl}/api/predictions?isCoastal=true`, {
      headers: { Cookie: adminCookie }
    });
    const filterCoastalData = await filterCoastalRes.json();
    assert(filterCoastalRes.status === 200, '16. GET /api/predictions?isCoastal=true returns 200');
    assert(filterCoastalData.data.every(p => p.isCoastal === true), 'isCoastal filter returns coastal records');

    // 17. modelVersion filter works
    const filterModelRes = await fetch(`${baseUrl}/api/predictions?modelVersion=v2.4-Hybrid`, {
      headers: { Cookie: adminCookie }
    });
    const filterModelData = await filterModelRes.json();
    assert(filterModelRes.status === 200, '17. GET /api/predictions?modelVersion=v2.4-Hybrid returns 200');
    assert(filterModelData.data.every(p => p.prediction.modelVersion === 'v2.4-Hybrid'), 'modelVersion filter matches');

    // 18. limit is applied
    const filterLimitRes = await fetch(`${baseUrl}/api/predictions?limit=1`, {
      headers: { Cookie: adminCookie }
    });
    const filterLimitData = await filterLimitRes.json();
    assert(filterLimitRes.status === 200, '18. GET /api/predictions?limit=1 returns 200');
    assert(filterLimitData.data.length === 1, 'Limit 1 returns exactly 1 item');

    // 19. maximum limit of 100 is enforced
    assert(predictionService.parseSafeLimit('500', 20, 100) === 100, '19. parseSafeLimit enforces upper bound of 100');
    assert(predictionService.parseSafeLimit(999, 20, 100) === 100, 'parseSafeLimit numeric 999 bounds to 100');

    // 20. invalid query parameters handled safely
    assert(predictionService.parseSafeLimit('invalid_text', 20, 100) === 20, '20. Invalid limit defaults safely to 20');
    const safeQuery = predictionService.buildSafeQuery({
      state: 'Maharashtra',
      isCoastal: 'not_a_bool',
      invalidKey: { $gt: 5 }
    });
    assert(safeQuery.state instanceof RegExp, 'State parsed safely into RegExp');
    assert(safeQuery.isCoastal === undefined, 'Invalid boolean ignored safely');
    assert(safeQuery.invalidKey === undefined, 'Unsupported operators stripped completely');

    // -------------------------------------------------------------
    // SECTION 4: CRUD & DATA PERSISTENCE (TESTS 21 - 25)
    // -------------------------------------------------------------
    console.log('\n--- Section 4: CRUD & Data Persistence Tests ---');

    // Insert an updated Maharashtra prediction with later createdAt
    const laterTime = new Date(Date.now() + 10000);
    const updatedMh = {
      ...validPredictionPayload,
      prediction: {
        ...validPredictionPayload.prediction,
        floodProbability: 82.5
      },
      createdAt: laterTime
    };
    await fetch(`${baseUrl}/api/predictions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify(updatedMh)
    });

    // 21. Numeric values stored properly
    const latestDoc = mockPredictionsStorage[mockPredictionsStorage.length - 1];
    assert(typeof latestDoc.prediction.floodProbability === 'number', '21. floodProbability stored as numeric type');
    assert(typeof latestDoc.environmental.rainfall === 'number', 'environmental.rainfall stored as numeric type');
    assert(typeof latestDoc.spatial.latitude === 'number', 'spatial.latitude stored as numeric type');

    // 22. Latest prediction by state works (GET /api/predictions/:state)
    const stateGetRes = await fetch(`${baseUrl}/api/predictions/Maharashtra`, {
      headers: { Cookie: adminCookie }
    });
    const stateGetData = await stateGetRes.json();
    assert(stateGetRes.status === 200, '22. GET /api/predictions/:state returns 200');
    assert(stateGetData.success === true, 'Single state response body contains success: true');
    assert(stateGetData.data.state === 'Maharashtra', 'Returned record matches requested state');
    assert(stateGetData.data.prediction.floodProbability === 82.5, 'Returned record is the latest updated prediction (82.5%)');

    // 23. Multiple predictions ordered by createdAt
    const allMh = await predictionService.getPredictionsByState('Maharashtra');
    assert(allMh.length >= 2, '23. Multiple predictions retrieved for Maharashtra');
    assert(new Date(allMh[0].createdAt) >= new Date(allMh[1].createdAt), 'Predictions ordered descending by createdAt');

    // 24. Prediction response is sanitized
    assert(stateGetData.data.state !== undefined, '24. Response contains clean state property');
    assert(stateGetData.data.environmental !== undefined, 'Response contains clean environmental property');

    // 25. MongoDB internal fields (_id) are not exposed
    assert(stateGetData.data._id === undefined, '25. Response does NOT expose MongoDB _id field');
    assert(filterStateData.data[0]._id === undefined, 'List query items do NOT expose MongoDB _id');

    // Non-existent state returns 404
    const notFoundRes = await fetch(`${baseUrl}/api/predictions/NonExistentStateXYZ`, {
      headers: { Cookie: adminCookie }
    });
    assert(notFoundRes.status === 404, 'Non-existent state returns HTTP 404 with clean error message');

    // -------------------------------------------------------------
    // SECTION 5: FAILURE MODES & SECURITY (TESTS 26 - 28)
    // -------------------------------------------------------------
    console.log('\n--- Section 5: Failure Modes & Security Handling ---');

    // 26. MongoDB unavailable returns controlled 503
    dbManager.isConnected = () => false;

    const unavailGetRes = await fetch(`${baseUrl}/api/predictions`, {
      headers: { Cookie: adminCookie }
    });
    const unavailGetData = await unavailGetRes.json();
    assert(unavailGetRes.status === 503, '26. GET /api/predictions returns HTTP 503 when MongoDB is disconnected');
    assert(unavailGetData.error === 'Database service unavailable', 'Returns clean "Database service unavailable" message');

    const unavailPostRes = await fetch(`${baseUrl}/api/predictions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: adminCookie },
      body: JSON.stringify(validPredictionPayload)
    });
    assert(unavailPostRes.status === 503, 'POST /api/predictions returns HTTP 503 when MongoDB is disconnected');

    // 27. Database errors do not expose credentials
    const errorJson = JSON.stringify(unavailGetData);
    assert(!errorJson.includes('mongodb://'), '27. Error payload does NOT contain MongoDB connection string');
    assert(!errorJson.includes('localhost:27017'), 'Error payload does NOT contain database host/port');

    // 28. Database errors do not expose internal stack traces
    assert(!errorJson.includes('at '), '28. Error payload does NOT contain internal code stack traces');
    assert(unavailGetData.stack === undefined, 'Error object does NOT include stack property');

  } finally {
    // Restore dbManager methods
    dbManager.getDb = originalGetDb;
    dbManager.isConnected = originalIsConnected;

    await new Promise(resolve => testServer.close(resolve));
  }

  // -------------------------------------------------------------
  // SUMMARY
  // -------------------------------------------------------------
  console.log('\n=====================================================');
  console.log(`STEP 8E TEST RESULTS: ${passed} PASSED, ${failed} FAILED`);
  console.log('=====================================================');

  if (failed > 0) {
    process.exit(1);
  }
}

runPredictionApiTests().catch(err => {
  console.error('Fatal error in prediction_api tests:', err);
  process.exit(1);
});
