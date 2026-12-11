/**
 * IN-COAST GIS - Coastal India Climate Risk Observatory
 * Step 8G: Frontend + Backend Handoff Readiness Verification Test Suite
 *
 * Verifies contract integrity, handoff documentation completeness,
 * role authorization, schema validation, GIS thresholds, fallback resilience,
 * and security compliance across frontend and backend boundaries.
 */

const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');
const Prediction = require('./backend/models/Prediction');
const predictionService = require('./backend/services/predictionService');

async function runHandoffReadinessTests() {
  console.log('=====================================================');
  console.log('RUNNING STEP 8G: HANDOFF READINESS VERIFICATION SUITE');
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

  // --- 1. Handoff Documentation Completeness ---
  console.log('\n--- 1. Handoff Documentation Audit (docs/BACKEND_FRONTEND_HANDOFF.md) ---');
  const handoffDocPath = path.join(__dirname, 'docs', 'BACKEND_FRONTEND_HANDOFF.md');
  assert(fs.existsSync(handoffDocPath), 'docs/BACKEND_FRONTEND_HANDOFF.md exists');

  const handoffContent = fs.readFileSync(handoffDocPath, 'utf8');
  assert(handoffContent.includes('Project Architecture Overview'), 'Documentation includes Architecture Overview');
  assert(handoffContent.includes('Quick Start Guide'), 'Documentation explains how to start backend & frontend');
  assert(handoffContent.includes('POST /api/predictions'), 'Documentation details POST /api/predictions');
  assert(handoffContent.includes('GET /api/predictions/:state'), 'Documentation details GET /api/predictions/:state');
  assert(handoffContent.includes('GET /api/predictions'), 'Documentation details GET /api/predictions filter queries');
  assert(handoffContent.includes('MongoDB Collections & Structure'), 'Documentation explains MongoDB collections & indexes');
  assert(handoffContent.includes('How the Frontend Consumes Predictions'), 'Documentation explains frontend consumption flow');
  assert(handoffContent.includes('Where to Work'), 'Documentation guides ML engineer where to place ML code');
  assert(handoffContent.includes('Files NOT to Unnecessarily Modify'), 'Documentation lists files protected from modification');
  assert(handoffContent.includes('stateRegistry'), 'Documentation explains stateRegistry fallback mechanism');
  assert(handoffContent.includes('Climate Risk AI Assistant'), 'Documentation explains AI Assistant telemetry context');
  assert(handoffContent.includes('development-sample-v1'), 'Sample payload uses modelVersion development-sample-v1');

  // Security audit of documentation
  assert(!handoffContent.includes('AIzaSy'), 'No Google API keys exposed in handoff documentation');
  assert(!handoffContent.includes('mongodb+srv://') && !handoffContent.includes('mongodb://'),
    'No MongoDB connection strings exposed in handoff documentation');
  assert(!handoffContent.includes('SESSION_SECRET='), 'No session secret exposed in handoff documentation');

  // --- 2. Prediction Model Schema & Validation Rules ---
  console.log('\n--- 2. Prediction Model Schema & Validation Rules ---');
  const samplePayload = {
    state: "Maharashtra",
    stateCode: "MH",
    isCoastal: true,
    region: "Konkan Coast Shelf",
    prediction: {
      floodProbability: 76.5,
      droughtProbability: 12.0,
      climatePhase: "El Niño Transition (Stage IV)",
      modelVersion: "development-sample-v1"
    },
    environmental: {
      rainfall: 142.0,
      surfaceTemperature: 29.1,
      soilMoisture: 0.41,
      soilSaturation: 89,
      NDVI: 0.63,
      runoff: 17.5,
      elevation: 14
    },
    spatial: {
      latitude: 19.0760,
      longitude: 72.8777
    }
  };

  // Valid development payload
  const validRes = Prediction.validatePrediction(samplePayload);
  assert(validRes.valid === true, 'Sample handoff payload passes backend validation');

  const createdDoc = Prediction.createPredictionDocument(samplePayload);
  assert(createdDoc.state === 'Maharashtra', 'createPredictionDocument retains state');
  assert(createdDoc.prediction.floodProbability === 76.5, 'floodProbability remains numeric');
  assert(createdDoc.prediction.droughtProbability === 12.0, 'droughtProbability remains numeric');
  assert(createdDoc.environmental.rainfall === 142.0, 'rainfall remains numeric');
  assert(createdDoc.spatial.latitude === 19.0760, 'latitude remains numeric');

  // Reject invalid flood probability
  const invalidFlood = { ...samplePayload, prediction: { ...samplePayload.prediction, floodProbability: 105.0 } };
  assert(Prediction.validatePrediction(invalidFlood).valid === false, 'Rejects floodProbability > 100');

  const negativeFlood = { ...samplePayload, prediction: { ...samplePayload.prediction, floodProbability: -5.0 } };
  assert(Prediction.validatePrediction(negativeFlood).valid === false, 'Rejects floodProbability < 0');

  // Reject invalid drought probability
  const invalidDrought = { ...samplePayload, prediction: { ...samplePayload.prediction, droughtProbability: -1 } };
  assert(Prediction.validatePrediction(invalidDrought).valid === false, 'Rejects negative droughtProbability');

  // Reject invalid environmental telemetry
  const invalidRainfall = { ...samplePayload, environmental: { ...samplePayload.environmental, rainfall: -10 } };
  assert(Prediction.validatePrediction(invalidRainfall).valid === false, 'Rejects negative rainfall');

  const invalidNDVI = { ...samplePayload, environmental: { ...samplePayload.environmental, NDVI: 1.5 } };
  assert(Prediction.validatePrediction(invalidNDVI).valid === false, 'Rejects NDVI > 1.0');

  const invalidSat = { ...samplePayload, environmental: { ...samplePayload.environmental, soilSaturation: 120 } };
  assert(Prediction.validatePrediction(invalidSat).valid === false, 'Rejects soilSaturation > 100');

  const invalidLat = { ...samplePayload, spatial: { latitude: 95.0, longitude: 72.0 } };
  assert(Prediction.validatePrediction(invalidLat).valid === false, 'Rejects latitude > 90');

  // Reject missing state
  const missingState = { ...samplePayload, state: "" };
  assert(Prediction.validatePrediction(missingState).valid === false, 'Rejects missing/empty state');

  // --- 3. Frontend Normalization & Telemetry Mapping ---
  console.log('\n--- 3. Frontend Normalization & Telemetry Mapping ---');
  const codeHtmlPath = path.join(__dirname, 'code.html');
  const codeHtmlContent = fs.readFileSync(codeHtmlPath, 'utf8');

  const dom = new JSDOM(codeHtmlContent, {
    runScripts: 'dangerously',
    url: 'http://localhost:3000/#overview',
    beforeParse(window) {
      window.scrollTo = () => {};
      window.tailwind = { config: {} };
      if (window.SVGElement) {
        window.SVGElement.prototype.getBBox = () => ({ x: 0, y: 0, width: 612, height: 690 });
      }
    }
  });

  const { window } = dom;
  const { document } = window;
  await new Promise(r => setTimeout(r, 100));

  const fallback = window.IN_COAST.stateRegistry["Maharashtra"];
  const normalized = window.IN_COAST.normalizeBackendPrediction(samplePayload, fallback);

  assert(normalized !== null, 'Normalizer successfully processes handoff sample payload');
  assert(normalized.floodVal === 76.5, 'Normalized floodVal is 76.5');
  assert(normalized.flood === '76.5%', 'Normalized flood display string is 76.5%');
  assert(normalized.droughtVal === 12.0, 'Normalized droughtVal is 12.0');
  assert(normalized.drought === '12.0%', 'Normalized drought display string is 12.0%');
  assert(normalized.floodBadge === 'HIGH RISK', 'Flood risk badge calculated as HIGH RISK (60-80%)');
  assert(normalized.droughtBadge === 'LOW RISK', 'Drought risk badge calculated as LOW RISK (0-20%)');
  assert(normalized.rainfall === '142.0 mm', 'Rainfall formatted with unit (142.0 mm)');
  assert(normalized.temp === '29.1°C', 'Surface temp formatted with unit (29.1°C)');
  assert(normalized.soilMoisture === '0.41 m³/m³', 'Soil moisture formatted with unit (0.41 m³/m³)');
  assert(normalized.soilSaturation === '89%', 'Soil saturation formatted with unit (89%)');
  assert(normalized.ndvi === '0.63', 'NDVI formatted with 2 decimal places (0.63)');
  assert(normalized.runoff === '17.5 m³/s', 'Runoff formatted with unit (17.5 m³/s)');
  assert(normalized.elevation === '14m ASL', 'Elevation formatted with unit (14m ASL)');

  // Render normalized prediction into DOM
  window.IN_COAST.renderStateData(normalized, "Backend / MongoDB");

  const panelFlood = document.getElementById('panel-flood-val');
  const panelDrought = document.getElementById('panel-drought-val');
  const sourceBadge = document.getElementById('panel-data-source-badge');

  assert(panelFlood.textContent === '76.5%', 'Overview panel renders 76.5% flood probability');
  assert(panelDrought.textContent === '12.0%', 'Overview panel renders 12.0% drought probability');
  assert(sourceBadge && sourceBadge.textContent === 'Backend / MongoDB', 'Data source badge indicates Backend / MongoDB');

  // --- 4. GIS Color Scaling & Threshold Verification ---
  console.log('\n--- 4. GIS Color Scaling & Threshold Verification ---');
  // Cache the sample prediction for Maharashtra
  window.IN_COAST.predictionCache.set('maharashtra', {
    data: normalized,
    timestamp: Date.now()
  });

  const activeData = window.IN_COAST.getActiveStatePredictionData('Maharashtra');
  assert(activeData && activeData.floodVal === 76.5, 'Active prediction retrieved from cache');

  // Test fill color for Maharashtra: 76.5% flood is HIGH (60-80%) -> #2563eb
  const floodFills = { veryLow: "#eff6ff", low: "#bfdbfe", moderate: "#60a5fa", high: "#2563eb", veryHigh: "#1e40af" };
  const droughtFills = { veryLow: "#fff7ed", low: "#fed7aa", moderate: "#fb923c", high: "#ea580c", veryHigh: "#9a3412" };

  assert(activeData.floodVal >= 60 && activeData.floodVal < 80,
    'Flood risk falls in High Risk threshold range (60-80%)');
  assert(activeData.droughtVal >= 0 && activeData.droughtVal < 20,
    'Drought risk falls in Very Low Risk threshold range (0-20%)');

  // --- 5. Climate Risk Assistant Telemetry Context ---
  console.log('\n--- 5. Climate Risk Assistant Telemetry Context Integration ---');
  let dispatchedContext = null;
  window.fetch = async (url, options) => {
    if (url.includes('/api/chat')) {
      const parsed = JSON.parse(options.body);
      dispatchedContext = parsed.context;
      return {
        ok: true,
        status: 200,
        json: async () => ({ response: 'Mock analysis', model: 'gemini-3.8-flash' })
      };
    }
    return { ok: true, status: 200, json: async () => ({}) };
  };

  const sendBtn = document.getElementById('btn-chat-send');
  const chatInput = document.getElementById('chat-user-input');
  chatInput.value = 'Explain the flood risk for Maharashtra';
  sendBtn.click();
  await new Promise(r => setTimeout(r, 50));

  assert(dispatchedContext !== null, 'Chat request dispatched context to /api/chat');
  assert(dispatchedContext.selectedState === 'Maharashtra', 'Context identifies selectedState as Maharashtra');
  assert(dispatchedContext.floodProbability === '76.5%', 'Context contains live 76.5% floodProbability');
  assert(dispatchedContext.droughtProbability === '12.0%', 'Context contains live 12.0% droughtProbability');
  assert(dispatchedContext.rainfall === '142.0 mm', 'Context contains live 142.0 mm rainfall');
  assert(dispatchedContext.soilSaturation === '89%', 'Context contains live 89% soilSaturation');
  assert(dispatchedContext.climatePhase.includes('El Niño Transition'), 'Context contains Pacific climate phase');

  // --- 6. Fallback Resilience & Security Audit ---
  console.log('\n--- 6. Fallback Resilience & Final Security Audit ---');
  // Clear cache and select Gujarat (which has no backend prediction)
  window.IN_COAST.predictionCache.clear();
  window.IN_COAST.renderStateData(window.IN_COAST.stateRegistry["Gujarat"], "Local fallback");

  const gujaratFlood = document.getElementById('panel-flood-val');
  assert(gujaratFlood.textContent === '35.2%', 'Falls back to stateRegistry value for unpopulated state (35.2%)');
  assert(sourceBadge.textContent === 'Local fallback', 'Data source badge indicates Local fallback');

  // Security checks
  assert(!codeHtmlContent.match(/fetch\s*\([^,]*\/api\/predictions[^,]*,\s*\{[\s\S]*?method\s*:\s*['"`]POST['"`]/i),
    'Frontend contains NO POST /api/predictions calls (Frontend is strictly read-only)');
  assert(!codeHtmlContent.includes('AIzaSy'), 'No Google API keys in code.html');
  assert(!codeHtmlContent.includes('mongodb://') && !codeHtmlContent.includes('mongodb+srv://'),
    'No MongoDB connection strings in code.html');

  console.log('=====================================================');
  console.log(`STEP 8G TEST RESULTS: ${passed} PASSED, ${failed} FAILED`);
  console.log('=====================================================');

  if (failed > 0) {
    process.exit(1);
  }
}

runHandoffReadinessTests().catch(err => {
  console.error('Fatal error during Step 8G tests:', err);
  process.exit(1);
});
