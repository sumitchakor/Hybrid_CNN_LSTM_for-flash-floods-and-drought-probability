/**
 * Safe Live Smoke Test for Gemini 3.8 Flash API
 * Checks whether backend/.env exists, verifies key status, and performs one authenticated request to POST /api/chat.
 * NEVER prints or logs API keys or secrets.
 */

const http = require('http');
const fs = require('fs');
const path = require('path');
const app = require('../server');

async function runLiveTest() {
  console.log('=====================================================');
  console.log('SAFE GEMINI 3.8 LIVE SMOKE TEST');
  console.log('=====================================================');

  // 1. Safe detection of backend/.env and key presence
  const backendEnvPath = path.resolve(__dirname, '..', '.env');
  const rootEnvPath = path.resolve(__dirname, '..', '..', '.env');

  const backendEnvExists = fs.existsSync(backendEnvPath);
  const rootEnvExists = fs.existsSync(rootEnvPath);

  let keyDetected = false;
  if (backendEnvExists) {
    const raw = fs.readFileSync(backendEnvPath, 'utf8');
    keyDetected = raw.includes('GEMINI_API_KEY=') && !raw.includes('GEMINI_API_KEY=your_api_key_here');
  } else if (rootEnvExists) {
    const raw = fs.readFileSync(rootEnvPath, 'utf8');
    keyDetected = raw.includes('GEMINI_API_KEY=') && !raw.includes('GEMINI_API_KEY=your_api_key_here');
  }

  console.log(`[STATUS] backend/.env file exists: ${backendEnvExists}`);
  console.log(`[STATUS] root .env file exists: ${rootEnvExists}`);
  console.log(`[STATUS] GEMINI_API_KEY safely detected: ${keyDetected}`);

  // 2. Start server instance on ephemeral port
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;
  console.log(`[INFO] Server running on ephemeral port ${port}`);

  let testResult = {
    keyDetected,
    httpStatus: null,
    generatedResponse: false,
    modelReturned: null,
    noKeyExposed: true,
    noTokenExposed: true,
    errorCategory: null
  };

  try {
    // 3. Authenticate to obtain valid session cookie
    console.log('[INFO] Authenticating as admin for live test...');
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'admin123' })
    });

    const setCookie = loginRes.headers.get('set-cookie') || '';
    const cookieMatch = setCookie.match(/auth_token=([^;]+)/);
    const sessionCookie = cookieMatch ? `auth_token=${cookieMatch[1]}` : '';

    // 4. Send live request to POST /api/chat
    console.log('[INFO] Dispatching POST /api/chat payload...');
    const chatPayload = {
      message: "Why is flood probability important during an El Niño transition?",
      context: {
        selectedState: "Maharashtra",
        isCoastal: true,
        region: "Konkan Coast",
        floodProbability: "62.4%",
        droughtProbability: "31.7%",
        climatePhase: "El Niño Transition (Stage IV)",
        rainfall: "142.8 mm",
        surfaceTemperature: "29.1°C",
        soilMoisture: "0.39 m³/m³",
        soilSaturation: "82%",
        NDVI: "0.58",
        runoff: "15.2 m³/s",
        elevation: "18m ASL"
      }
    };

    const chatRes = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: sessionCookie
      },
      body: JSON.stringify(chatPayload)
    });

    testResult.httpStatus = chatRes.status;
    const chatData = await chatRes.json();
    const rawJson = JSON.stringify(chatData);

    // Verify security: No secrets or raw keys exposed
    if (rawJson.includes('AIza') || rawJson.includes('key=') || chatData.apiKey) {
      testResult.noKeyExposed = false;
    }
    if (chatData.token || chatData.auth_token) {
      testResult.noTokenExposed = false;
    }

    if (chatRes.ok && chatData.response) {
      testResult.generatedResponse = true;
      testResult.modelReturned = chatData.model;
      console.log(`[PASS] Response received successfully! Model: ${chatData.model}`);
      console.log(`[INFO] State: ${chatData.state}`);
      console.log(`[INFO] Snippet: ${chatData.response.substring(0, 150)}...`);
    } else {
      console.log(`[NOTICE] API response status: ${chatRes.status}`);
      if (chatRes.status === 400 && chatData.error?.includes('GEMINI_API_KEY')) {
        testResult.errorCategory = 'API_KEY_UNCONFIGURED';
        console.log('[DIAGNOSIS] GEMINI_API_KEY is not configured in backend/.env');
      } else if (chatRes.status === 502) {
        testResult.errorCategory = 'UPSTREAM_GEMINI_ERROR';
        console.log(`[DIAGNOSIS] Upstream Gemini error: ${chatData.error}`);
      } else if (chatRes.status === 503) {
        testResult.errorCategory = 'SERVICE_UNAVAILABLE';
        console.log('[DIAGNOSIS] Service temporarily unavailable');
      } else {
        testResult.errorCategory = `HTTP_${chatRes.status}`;
        console.log(`[DIAGNOSIS] ${chatData.error || 'Unknown error'}`);
      }
    }

  } catch (err) {
    console.error('[ERROR] Request error:', err.message);
    testResult.errorCategory = 'NETWORK_ERROR';
  } finally {
    await new Promise((resolve) => server.close(resolve));
    console.log('[INFO] Server closed.');
  }

  console.log('=====================================================');
  console.log('SUMMARY:');
  console.log(JSON.stringify(testResult, null, 2));
  console.log('=====================================================');
}

runLiveTest().catch((e) => {
  console.error('Fatal live test error:', e);
});
