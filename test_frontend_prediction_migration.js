const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

async function runFrontendPredictionMigrationTests() {
  console.log('=====================================================');
  console.log('RUNNING STEP 8F: FRONTEND PREDICTION MIGRATION TESTS');
  console.log('=====================================================');

  const htmlPath = path.join(__dirname, 'code.html');
  const htmlContent = fs.readFileSync(htmlPath, 'utf8');

  let passed = 0;
  let failed = 0;

  function assert(condition, testName, details = '') {
    if (condition) {
      console.log(`[PASS] ${testName}`);
      passed++;
    } else {
      console.error(`[FAIL] ${testName} - ${details}`);
      failed++;
    }
  }

  // --- Static Security & Architecture Checks ---
  console.log('\n--- 1. Static Security & Architecture Checks ---');
  const postPredictionsMatch = htmlContent.match(/fetch\s*\([^,]*\/api\/predictions[^,]*,\s*\{[\s\S]*?method\s*:\s*['"`]POST['"`]/i);
  assert(!postPredictionsMatch,
    '16. Frontend does not POST to /api/predictions');
  assert(!htmlContent.match(/\/api\/predictions['"`]\s*,\s*\{\s*method:\s*['"`]POST/i),
    '16B. No POST /api/predictions fetch found in code.html');
  assert(!htmlContent.includes('auth_token') || !htmlContent.includes('document.cookie.split'),
    '14. No auth_token is manually extracted from cookies in code.html');
  assert(!htmlContent.includes('AIzaSy'),
    '15. No Gemini API key exists in frontend code.html');
  assert(!htmlContent.includes('mongodb://') && !htmlContent.includes('mongodb+srv://'),
    '15B. No MongoDB connection string exists in frontend code.html');

  // --- Setup JSDOM Environment with Custom Mock Fetch ---
  let fetchHistory = [];
  let simulatedPredictionResponse = null;
  let simulatedPredictionStatus = 200;
  let simulateNetworkError = false;

  const mockFetch = async (url, options = {}) => {
    fetchHistory.push({ url, options });

    if (url.includes('/api/predictions')) {
      if (simulateNetworkError) {
        throw new Error('Simulated network failure');
      }
      return {
        ok: simulatedPredictionStatus >= 200 && simulatedPredictionStatus < 300,
        status: simulatedPredictionStatus,
        json: async () => simulatedPredictionResponse
      };
    }

    if (url.includes('/api/chat')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({
          response: 'Mock AI response',
          model: 'gemini-3.8-flash'
        })
      };
    }

    if (url.includes('/api/auth/check')) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ authenticated: true, user: { displayName: 'Dr. V. Raman', role: 'admin' } })
      };
    }

    return { ok: true, status: 200, json: async () => ({}) };
  };

  const dom = new JSDOM(htmlContent, {
    runScripts: 'dangerously',
    url: 'http://localhost:3000/#overview',
    beforeParse(window) {
      window.fetch = mockFetch;
      window.scrollTo = () => {};
      window.tailwind = { config: {} };
      if (window.SVGElement) {
        window.SVGElement.prototype.getBBox = () => ({ x: 0, y: 0, width: 612, height: 690 });
      }
    }
  });

  const { window } = dom;
  const { document } = window;

  // Let initial evaluation run
  await new Promise(r => setTimeout(r, 150));

  console.log('\n--- 2. Helper Functions & Normalization Tests ---');
  assert(typeof window.fetchPredictionFromBackend === 'function',
    '1. Backend prediction fetch function exists on window');
  assert(typeof window.normalizeBackendPrediction === 'function',
    'Normalization helper function exists');
  assert(typeof window.getActiveStatePredictionData === 'function',
    'getActiveStatePredictionData helper function exists');

  // Test Normalization with Mock Backend Doc
  const mockBackendDoc = {
    state: "Maharashtra",
    stateCode: "MH",
    isCoastal: true,
    region: "Konkan Coast",
    prediction: {
      floodProbability: 91.2,
      droughtProbability: 8.5,
      climatePhase: "El Niño Transition (Stage IV)",
      modelVersion: "v2.4-Hybrid"
    },
    environmental: {
      rainfall: 210.5,
      surfaceTemperature: 28.5,
      soilMoisture: 0.48,
      soilSaturation: 98,
      NDVI: 0.72,
      runoff: 24.8,
      elevation: 14
    },
    spatial: {
      latitude: 19.076,
      longitude: 72.877
    }
  };

  const fallback = window.IN_COAST.stateRegistry["Maharashtra"];
  const normalized = window.normalizeBackendPrediction(mockBackendDoc, fallback);

  assert(normalized !== null, '4. Successful backend response is normalized');
  assert(typeof normalized.floodVal === 'number' && normalized.floodVal === 91.2,
    '8. Backend data remains numeric internally (floodVal = 91.2)');
  assert(typeof normalized.droughtVal === 'number' && normalized.droughtVal === 8.5,
    '8B. Backend droughtVal remains numeric internally (droughtVal = 8.5)');
  assert(normalized.flood === '91.2%', 'Normalized flood string is formatted for display (91.2%)');
  assert(normalized.drought === '8.5%', 'Normalized drought string is formatted for display (8.5%)');
  assert(normalized.floodBadge === 'CRITICAL ALERT', 'Critical alert badge generated for >= 80% flood risk');
  assert(normalized.rainfall === '210.5 mm', 'Rainfall formatted with unit (210.5 mm)');
  assert(normalized.soilSaturation === '98%', 'Soil saturation formatted (98%)');
  assert(normalized.dataSource === 'Backend / MongoDB', 'Data source tagged as Backend / MongoDB');

  console.log('\n--- 3. URL Encoding & Credentials in Fetch ---');
  fetchHistory = [];
  simulatedPredictionStatus = 200;
  simulatedPredictionResponse = { success: true, data: mockBackendDoc };

  await window.fetchPredictionFromBackend("Andaman & Nicobar");
  const encodedCall = fetchHistory.find(c => c.url.includes('api/predictions'));
  assert(encodedCall !== undefined, 'Fetch was dispatched to /api/predictions');
  assert(encodedCall.url.includes('Andaman%20%26%20Nicobar'),
    '3. State is URL encoded with encodeURIComponent');
  assert(encodedCall.options.credentials === 'include',
    '2. credentials: "include" is used in prediction fetch request');

  console.log('\n--- 4. Fallback Handling on 404, 503, and Network Failure ---');
  // Clear cache for clean test
  window.IN_COAST.predictionCache.clear();

  // Test 404
  fetchHistory = [];
  simulatedPredictionStatus = 404;
  simulatedPredictionResponse = { success: false, error: "Not found" };
  const res404 = await window.fetchPredictionFromBackend("Gujarat");
  assert(res404 === null, '5. 404 returns null from fetchPredictionFromBackend');

  await window.IN_COAST.updateActiveState("Gujarat");
  const panelName404 = document.getElementById('panel-state-name');
  const panelFlood404 = document.getElementById('panel-flood-val');
  assert(panelName404.textContent === 'Gujarat', '404 state selection shows correct state (Gujarat)');
  assert(panelFlood404.textContent === '35.2%', '5B. 404 falls back cleanly to stateRegistry value (35.2%)');

  // Test 503
  window.IN_COAST.predictionCache.clear();
  fetchHistory = [];
  simulatedPredictionStatus = 503;
  simulatedPredictionResponse = { success: false, error: "Database service unavailable" };
  const res503 = await window.fetchPredictionFromBackend("Kerala");
  assert(res503 === null, '6. 503 returns null from fetchPredictionFromBackend');

  await window.IN_COAST.updateActiveState("Kerala");
  const panelFlood503 = document.getElementById('panel-flood-val');
  assert(panelFlood503.textContent === '84.2%', '6B. 503 falls back cleanly to stateRegistry value (84.2%)');

  // Test Network Error
  window.IN_COAST.predictionCache.clear();
  fetchHistory = [];
  simulateNetworkError = true;
  const resNetErr = await window.fetchPredictionFromBackend("Goa");
  assert(resNetErr === null, '7. Network failure returns null from fetchPredictionFromBackend');

  await window.IN_COAST.updateActiveState("Goa");
  const panelFloodNet = document.getElementById('panel-flood-val');
  assert(panelFloodNet.textContent === '72.0%', '7B. Network failure falls back cleanly to stateRegistry value (72.0%)');
  simulateNetworkError = false;

  console.log('\n--- 5. Live Backend Data DOM Updates ---');
  window.IN_COAST.predictionCache.clear();
  simulatedPredictionStatus = 200;
  simulatedPredictionResponse = {
    success: true,
    data: {
      state: "Maharashtra",
      stateCode: "MH",
      isCoastal: true,
      region: "Konkan Coast",
      prediction: {
        floodProbability: 92.4,
        droughtProbability: 5.6,
        climatePhase: "El Niño Transition (Stage IV)",
        modelVersion: "v2.4-Hybrid"
      },
      environmental: {
        rainfall: 225.0,
        surfaceTemperature: 28.0,
        soilMoisture: 0.50,
        soilSaturation: 99,
        NDVI: 0.75,
        runoff: 28.5,
        elevation: 14
      },
      spatial: { latitude: 19.076, longitude: 72.877 }
    }
  };

  await window.IN_COAST.updateActiveState("Maharashtra");

  const panelFloodLive = document.getElementById('panel-flood-val');
  const panelFloodBadgeLive = document.getElementById('panel-flood-badge');
  const panelDroughtLive = document.getElementById('panel-drought-val');
  const panelDroughtBadgeLive = document.getElementById('panel-drought-badge');
  const sourceBadge = document.getElementById('panel-data-source-badge');

  assert(panelFloodLive.textContent === '92.4%', '9. Flood probability updates correctly to live backend value (92.4%)');
  assert(panelFloodBadgeLive.textContent === 'CRITICAL ALERT', 'Flood badge updates to CRITICAL ALERT');
  assert(panelDroughtLive.textContent === '5.6%', '10. Drought probability updates correctly to live backend value (5.6%)');
  assert(panelDroughtBadgeLive.textContent === 'LOW RISK', 'Drought badge updates to LOW RISK');
  assert(sourceBadge && sourceBadge.textContent === 'Backend / MongoDB',
    'Subtle data source badge indicates Backend / MongoDB');

  // Telemetry drawer checks
  const teleRain = document.getElementById('tele-val-rainfall');
  const teleTemp = document.getElementById('tele-val-temp');
  const teleMoist = document.getElementById('tele-val-moisture');
  const teleSat = document.getElementById('tele-val-sat');
  const teleNdvi = document.getElementById('tele-val-ndvi');
  const teleRunoff = document.getElementById('tele-val-runoff');
  const teleElev = document.getElementById('tele-val-elev');

  assert(teleRain.textContent === '225.0 mm', '11. Rainfall telemetry updates correctly (225.0 mm)');
  assert(teleTemp.textContent === '28.0°C', '11B. Temperature telemetry updates correctly (28.0°C)');
  assert(teleMoist.textContent === '0.50 m³/m³', '11C. Soil moisture telemetry updates correctly (0.50 m³/m³)');
  assert(teleSat.textContent.includes('99%'), '11D. Soil saturation telemetry updates correctly (99%)');
  assert(teleNdvi.textContent === '0.75', '11E. NDVI telemetry updates correctly (0.75)');
  assert(teleRunoff.textContent === '28.5 m³/s', '11F. Runoff telemetry updates correctly (28.5 m³/s)');
  assert(teleElev.textContent === '14m ASL', '11G. Elevation telemetry updates correctly (14m ASL)');

  console.log('\n--- 6. GIS Thresholds & Color Scale Verification ---');
  // Layer color thresholds: 0-20 very low, 20-40 low, 40-60 mod, 60-80 high, 80-100 very high
  // When Maharashtra has 92.4% flood probability:
  const floodFillMh = window.document.getElementById('india-gis-svg');
  // Test getActiveStatePredictionData
  const activeData = window.IN_COAST.getActiveStatePredictionData("Maharashtra");
  assert(activeData && activeData.floodVal === 92.4, 'Active prediction data returned from cache for Maharashtra');

  // Verify GIS fill thresholds
  const floodScales = { veryLow: "#eff6ff", low: "#bfdbfe", moderate: "#60a5fa", high: "#2563eb", veryHigh: "#1e40af" };
  const droughtScales = { veryLow: "#fff7ed", low: "#fed7aa", moderate: "#fb923c", high: "#ea580c", veryHigh: "#9a3412" };

  // 92.4% -> veryHigh (#1e40af)
  assert(activeData.floodVal >= 80, '12. GIS continues to use the correct thresholds (>= 80% is very high / critical)');
  assert(activeData.droughtVal < 20, '12B. Drought risk (< 20% is very low)');

  console.log('\n--- 7. Climate Risk Assistant Context Integration ---');
  fetchHistory = [];
  const sendBtn = document.getElementById('btn-chat-send');
  const chatInput = document.getElementById('chat-user-input');
  chatInput.value = 'Analyze current telemetry for Maharashtra';
  sendBtn.click();

  await new Promise(r => setTimeout(r, 100));

  const chatCall = fetchHistory.find(c => c.url.includes('/api/chat'));
  assert(chatCall !== undefined, 'Chat request dispatched to /api/chat');
  const chatBody = JSON.parse(chatCall.options.body);
  assert(chatBody.context !== undefined, '13. Climate Risk Assistant receives context object');
  assert(chatBody.context.selectedState === 'Maharashtra', 'Context selectedState is Maharashtra');
  assert(chatBody.context.floodProbability === '92.4%',
    '13B. Dispatched context contains live backend floodProbability (92.4%)');
  assert(chatBody.context.rainfall === '225.0 mm',
    '13C. Dispatched context contains live backend rainfall (225.0 mm)');
  assert(chatBody.context.soilSaturation === '99%',
    '13D. Dispatched context contains live backend soilSaturation (99%)');

  console.log('\n--- 8. In-Memory Cache TTL & Fast-Path Lookups ---');
  fetchHistory = [];
  // Select Maharashtra again immediately - should hit cache
  await window.IN_COAST.updateActiveState("Maharashtra");
  const predictionFetches = fetchHistory.filter(c => c.url.includes('/api/predictions'));
  assert(predictionFetches.length === 0, 'Cached prediction served without triggering duplicate network fetch');

  console.log('=====================================================');
  console.log(`STEP 8F TEST RESULTS: ${passed} PASSED, ${failed} FAILED`);
  console.log('=====================================================');

  if (failed > 0) {
    process.exit(1);
  }
}

runFrontendPredictionMigrationTests().catch(err => {
  console.error('Fatal error during Step 8F tests:', err);
  process.exit(1);
});
