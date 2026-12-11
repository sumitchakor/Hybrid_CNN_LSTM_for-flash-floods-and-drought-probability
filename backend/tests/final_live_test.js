/**
 * Safe Live Gemini 3.8 Final Connection Test
 * Executes Step 5F requirements with zero secret exposure.
 */

const http = require('http');
const path = require('path');
const fs = require('fs');

// Ensure env variables are loaded from backend/.env
require('dotenv').config({ path: path.resolve(__dirname, '../.env') });
const config = require('../config/env');
const app = require('../server');

function makeRequest(options, postData = null) {
  return new Promise((resolve, reject) => {
    const req = http.request(options, (res) => {
      let body = '';
      res.on('data', (chunk) => { body += chunk; });
      res.on('end', () => {
        let parsed = null;
        try {
          parsed = JSON.parse(body);
        } catch (e) {
          parsed = body;
        }
        resolve({
          statusCode: res.statusCode,
          headers: res.headers,
          data: parsed
        });
      });
    });
    req.on('error', reject);
    if (postData) {
      req.write(typeof postData === 'string' ? postData : JSON.stringify(postData));
    }
    req.end();
  });
}

async function runLiveTest() {
  console.log('=====================================================');
  console.log('STEP 5F: FINAL LIVE GEMINI 3.8 CONNECTION TEST');
  console.log('=====================================================');

  // 1. Safe verify that backend/.env contains a non-empty GEMINI_API_KEY
  const envPath = path.resolve(__dirname, '../.env');
  const envExists = fs.existsSync(envPath);
  let keyPresent = false;
  let keyNonEmpty = false;

  if (envExists) {
    const lines = fs.readFileSync(envPath, 'utf8').split('\n');
    for (const line of lines) {
      if (line.trim().startsWith('GEMINI_API_KEY=')) {
        keyPresent = true;
        const val = line.trim().slice('GEMINI_API_KEY='.length).trim();
        if (val.length > 5 && val !== 'your_api_key_here') {
          keyNonEmpty = true;
        }
      }
    }
  }

  console.log(`[STATUS] backend/.env file exists: ${envExists}`);
  console.log(`[STATUS] GEMINI_API_KEY detected: ${keyPresent && keyNonEmpty}`);

  if (!envExists || !keyNonEmpty) {
    console.log('[ERROR] GEMINI_API_KEY is not configured in backend/.env');
    process.exit(1);
  }

  // 2. Start modular backend on ephemeral port
  const server = http.createServer(app);
  await new Promise((res) => server.listen(0, '127.0.0.1', res));
  const port = server.address().port;
  console.log(`[INFO] Server listening on ephemeral port ${port}`);

  let testResult = {
    keyDetected: keyPresent && keyNonEmpty,
    liveSuccess: false,
    statusCode: null,
    modelReturned: null,
    responseGenerated: false,
    stateReturned: null,
    noKeyExposed: true,
    noTokenExposed: true,
    errorCategory: null
  };

  try {
    // Authenticate
    console.log('[INFO] Authenticating as admin...');
    const loginRes = await makeRequest({
      hostname: '127.0.0.1',
      port,
      path: '/api/auth/login',
      method: 'POST',
      headers: { 'Content-Type': 'application/json' }
    }, { username: 'admin', password: 'admin123' });

    if (loginRes.statusCode !== 200) {
      throw new Error(`Login failed with status ${loginRes.statusCode}`);
    }

    const cookieHeader = loginRes.headers['set-cookie']?.[0];
    const sessionCookie = cookieHeader ? cookieHeader.split(';')[0] : '';

    // Step 3: Perform ONE real authenticated request to POST /api/chat
    console.log('[INFO] Performing live authenticated POST /api/chat request...');
    const payload = {
      message: 'Why is flood probability important during an El Niño transition?',
      context: {
        selectedState: 'Maharashtra',
        isCoastal: true,
        region: 'Konkan Coast',
        floodProbability: '62.4%',
        droughtProbability: '31.7%',
        climatePhase: 'El Niño Transition (Stage IV)',
        rainfall: '142.8 mm',
        surfaceTemperature: '29.1°C',
        soilMoisture: '0.39 m³/m³',
        soilSaturation: '82%',
        NDVI: '0.58',
        runoff: '15.2 m³/s',
        elevation: '18m ASL'
      }
    };

    const chatRes = await makeRequest({
      hostname: '127.0.0.1',
      port,
      path: '/api/chat',
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Cookie': sessionCookie
      }
    }, payload);

    testResult.statusCode = chatRes.statusCode;

    // Safety checks against leaks:
    const rawResponseStr = JSON.stringify(chatRes.data);
    const realKey = process.env.GEMINI_API_KEY || config.GEMINI_API_KEY;
    if (realKey && rawResponseStr.includes(realKey)) {
      testResult.noKeyExposed = false;
    }
    const tokenVal = sessionCookie.split('=')[1];
    if (tokenVal && rawResponseStr.includes(tokenVal)) {
      testResult.noTokenExposed = false;
    }

    if (chatRes.statusCode === 200 && chatRes.data) {
      testResult.liveSuccess = true;
      testResult.modelReturned = chatRes.data.model || null;
      testResult.stateReturned = chatRes.data.state || null;
      testResult.responseGenerated = Boolean(
        chatRes.data.response &&
        typeof chatRes.data.response === 'string' &&
        chatRes.data.response.trim().length > 20
      );

      console.log(`[PASS] HTTP Status: ${chatRes.statusCode}`);
      console.log(`[PASS] Response Generated: ${testResult.responseGenerated}`);
      console.log(`[PASS] Model Returned: ${testResult.modelReturned}`);
      console.log(`[PASS] State Returned: ${testResult.stateReturned}`);
      console.log(`[PASS] Response length: ${chatRes.data.response ? chatRes.data.response.length : 0} characters`);
      console.log(`[PASS] Secrets safe: noKeyExposed=${testResult.noKeyExposed}, noTokenExposed=${testResult.noTokenExposed}`);
    } else {
      console.log(`[NOTICE] API response status: ${chatRes.statusCode}`);
      const errMsg = chatRes.data?.error || chatRes.data?.message || 'Unknown error';
      if (chatRes.statusCode === 400) testResult.errorCategory = 'BAD_REQUEST';
      else if (chatRes.statusCode === 401) testResult.errorCategory = 'UNAUTHORIZED';
      else if (chatRes.statusCode === 404) testResult.errorCategory = 'NOT_FOUND_OR_MODEL_UNSUPPORTED';
      else if (chatRes.statusCode === 502) testResult.errorCategory = 'UPSTREAM_GEMINI_ERROR';
      else if (chatRes.statusCode === 503) testResult.errorCategory = 'SERVICE_UNAVAILABLE';
      else testResult.errorCategory = `STATUS_${chatRes.statusCode}`;

      console.log(`[DIAGNOSIS] Error Category: ${testResult.errorCategory}`);
      console.log(`[DIAGNOSIS] Safe Message: ${errMsg.replace(new RegExp(realKey || '___', 'g'), '[REDACTED]')}`);
    }
  } catch (err) {
    testResult.errorCategory = 'REQUEST_EXCEPTION';
    console.log(`[ERROR] Test encountered exception: ${err.message}`);
  } finally {
    server.close();
    console.log('[INFO] Server closed.');
  }

  console.log('=====================================================');
  console.log('FINAL TEST RESULT SUMMARY:');
  console.log(JSON.stringify(testResult, null, 2));
  console.log('=====================================================');
}

runLiveTest().catch(console.error);
