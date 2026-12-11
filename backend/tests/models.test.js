/**
 * MongoDB Model & Schema Validation Test Suite
 * Validates User, Session, and Prediction models in pure unit isolation.
 */

const User = require('../models/User');
const Session = require('../models/Session');
const Prediction = require('../models/Prediction');

async function runModelTests() {
  console.log('=====================================================');
  console.log('RUNNING MONGODB MODELS TEST SUITE');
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

  // =================================================================
  // SECTION 1: USER MODEL TESTS
  // =================================================================
  console.log('\n--- 1. USER MODEL STRUCTURE & REQUIREMENTS ---');

  assert(User.COLLECTION_NAME === 'users', 'User collection name is "users"');

  const validUserData = {
    username: 'lead_scientist',
    displayName: 'Dr. A. Sharma',
    email: 'sharma@in-coast.gov.in',
    role: 'admin',
    passwordHash: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
    salt: 'sample_salt_123',
    isDemoAccount: false
  };

  const userDoc = User.createUserDocument(validUserData);
  assert(userDoc.username === 'lead_scientist', 'User document normalizes username');
  assert(userDoc.role === 'admin', 'User document retains role');
  assert(userDoc.createdAt instanceof Date, 'User document has createdAt Date');
  assert(userDoc.updatedAt instanceof Date, 'User document has updatedAt Date');
  assert(userDoc.passwordHash === validUserData.passwordHash, 'User document stores passwordHash');

  // 2. User Required Fields
  console.log('\n--- 2. USER REQUIRED FIELDS VALIDATION ---');
  const missingUserRes = User.validateUser({ role: 'admin', passwordHash: 'abcde123456789012345678901234567890' });
  assert(missingUserRes.valid === false, 'Missing username is rejected');
  assert(missingUserRes.errors.some(e => e.includes('username is required')), 'Missing username error message generated');

  const shortUserRes = User.validateUser({ username: 'ab', role: 'admin', passwordHash: 'abcde123456789012345678901234567890' });
  assert(shortUserRes.valid === false, 'Username under 3 chars is rejected');

  // 3. Role Validation
  console.log('\n--- 3. USER ROLE VALIDATION ---');
  assert(User.SUPPORTED_ROLES.includes('admin'), 'Supported roles includes "admin"');
  assert(User.SUPPORTED_ROLES.includes('analyst'), 'Supported roles includes "analyst"');

  const adminValidation = User.validateUser({ ...validUserData, role: 'admin' });
  assert(adminValidation.valid === true, 'Role "admin" is valid');

  const analystValidation = User.validateUser({ ...validUserData, role: 'analyst' });
  assert(analystValidation.valid === true, 'Role "analyst" is valid');

  const invalidRoleRes = User.validateUser({ ...validUserData, role: 'superuser_guest' });
  assert(invalidRoleRes.valid === false, 'Invalid role is rejected');
  assert(invalidRoleRes.errors.some(e => e.includes('Allowed roles')), 'Role error specifies allowed roles');

  // 4. Password Hash Requirement
  console.log('\n--- 4. PASSWORD HASH REQUIREMENT ---');
  const noHashRes = User.validateUser({ username: 'testuser', role: 'analyst' });
  assert(noHashRes.valid === false, 'Missing passwordHash is rejected');

  const shortHashRes = User.validateUser({ username: 'testuser', role: 'analyst', passwordHash: 'plainpass' });
  assert(shortHashRes.valid === false, 'Plaintext / short password is rejected (must be cryptographic digest)');

  // =================================================================
  // SECTION 2: SESSION MODEL TESTS
  // =================================================================
  console.log('\n--- 5. SESSION MODEL STRUCTURE ---');
  assert(Session.COLLECTION_NAME === 'sessions', 'Session collection name is "sessions"');

  const rawToken = '64char_raw_session_token_example_for_cryptographic_verification_123';
  const hashedToken = Session.hashToken(rawToken);
  assert(typeof hashedToken === 'string' && hashedToken.length === 64, 'hashToken outputs 64-char SHA-256 hex digest');

  const futureExpiry = new Date(Date.now() + 24 * 3600 * 1000);
  const sessionDoc = Session.createSessionDocument({
    token: rawToken,
    username: 'admin',
    expiresAt: futureExpiry,
    rememberMe: true
  });

  assert(sessionDoc.tokenHash === hashedToken, 'Session document stores tokenHash instead of raw token');
  assert(sessionDoc.username === 'admin', 'Session document stores username');
  assert(sessionDoc.rememberMe === true, 'Session document stores rememberMe');
  assert(sessionDoc.createdAt instanceof Date, 'Session document has createdAt Date');
  assert(sessionDoc.expiresAt instanceof Date, 'Session document has expiresAt Date');

  // 6. Session Expiry Handling
  console.log('\n--- 6. SESSION EXPIRY HANDLING ---');
  assert(Session.isExpired(sessionDoc) === false, 'Active session is not expired');

  const pastExpiry = new Date(Date.now() - 1000);
  const expiredSessionDoc = { ...sessionDoc, expiresAt: pastExpiry };
  assert(Session.isExpired(expiredSessionDoc) === true, 'Past session is identified as expired');

  const missingExpiry = Session.validateSession({ tokenHash: hashedToken, username: 'admin' });
  assert(missingExpiry.valid === false, 'Missing expiresAt is rejected');

  // =================================================================
  // SECTION 3: PREDICTION MODEL TESTS
  // =================================================================
  console.log('\n--- 7. PREDICTION MODEL STRUCTURE ---');
  assert(Prediction.COLLECTION_NAME === 'predictions', 'Prediction collection name is "predictions"');

  const validPredictionData = {
    state: 'Maharashtra',
    stateCode: 'MH',
    isCoastal: true,
    region: 'Konkan Coast',
    prediction: {
      floodProbability: 78.4,
      droughtProbability: 11.2,
      climatePhase: 'El Niño Transition (Stage IV)',
      modelVersion: 'v2.4-Hybrid'
    },
    environmental: {
      rainfall: 145.2,
      surfaceTemperature: 29.4,
      soilMoisture: 0.42,
      soilSaturation: 92.0,
      NDVI: 0.61,
      runoff: 18.4,
      elevation: 14.0
    },
    spatial: {
      latitude: 19.0760,
      longitude: 72.8777
    }
  };

  const predDoc = Prediction.createPredictionDocument(validPredictionData);
  assert(predDoc.state === 'Maharashtra', 'Prediction doc stores state');
  assert(predDoc.stateCode === 'MH', 'Prediction doc stores stateCode');
  assert(predDoc.isCoastal === true, 'Prediction doc stores isCoastal');
  assert(typeof predDoc.prediction.floodProbability === 'number', 'floodProbability is stored as numeric type');
  assert(typeof predDoc.prediction.droughtProbability === 'number', 'droughtProbability is stored as numeric type');
  assert(typeof predDoc.environmental.rainfall === 'number', 'rainfall is stored as numeric type');
  assert(typeof predDoc.environmental.NDVI === 'number', 'NDVI is stored as numeric type');
  assert(predDoc.createdAt instanceof Date, 'Prediction doc has createdAt Date');

  // 8. Flood Probability Validation
  console.log('\n--- 8. FLOOD PROBABILITY VALIDATION ---');
  const negFlood = Prediction.validatePrediction({
    ...validPredictionData,
    prediction: { ...validPredictionData.prediction, floodProbability: -10 }
  });
  assert(negFlood.valid === false, 'Negative flood probability is rejected');

  const overFlood = Prediction.validatePrediction({
    ...validPredictionData,
    prediction: { ...validPredictionData.prediction, floodProbability: 105 }
  });
  assert(overFlood.valid === false, 'Flood probability > 100 is rejected');

  const stringFlood = Prediction.validatePrediction({
    ...validPredictionData,
    prediction: { ...validPredictionData.prediction, floodProbability: '78.4%' }
  });
  assert(stringFlood.valid === false, 'Non-numeric string flood probability is rejected');

  // 9. Drought Probability Validation
  console.log('\n--- 9. DROUGHT PROBABILITY VALIDATION ---');
  const negDrought = Prediction.validatePrediction({
    ...validPredictionData,
    prediction: { ...validPredictionData.prediction, droughtProbability: -1 }
  });
  assert(negDrought.valid === false, 'Negative drought probability is rejected');

  const overDrought = Prediction.validatePrediction({
    ...validPredictionData,
    prediction: { ...validPredictionData.prediction, droughtProbability: 101 }
  });
  assert(overDrought.valid === false, 'Drought probability > 100 is rejected');

  // 10. Environmental Numeric Validation
  console.log('\n--- 10. ENVIRONMENTAL NUMERIC VALIDATION ---');
  const negRain = Prediction.validatePrediction({
    ...validPredictionData,
    environmental: { ...validPredictionData.environmental, rainfall: -5 }
  });
  assert(negRain.valid === false, 'Negative rainfall is rejected');

  const extremeTemp = Prediction.validatePrediction({
    ...validPredictionData,
    environmental: { ...validPredictionData.environmental, surfaceTemperature: 120 }
  });
  assert(extremeTemp.valid === false, 'Unrealistic temperature (120°C) is rejected');

  const negSoilMoisture = Prediction.validatePrediction({
    ...validPredictionData,
    environmental: { ...validPredictionData.environmental, soilMoisture: -0.1 }
  });
  assert(negSoilMoisture.valid === false, 'Negative soil moisture is rejected');

  const overSaturation = Prediction.validatePrediction({
    ...validPredictionData,
    environmental: { ...validPredictionData.environmental, soilSaturation: 125 }
  });
  assert(overSaturation.valid === false, 'Soil saturation > 100% is rejected');

  const negRunoff = Prediction.validatePrediction({
    ...validPredictionData,
    environmental: { ...validPredictionData.environmental, runoff: -2 }
  });
  assert(negRunoff.valid === false, 'Negative runoff is rejected');

  // 11. NDVI Range Validation (-1.0 to 1.0)
  console.log('\n--- 11. NDVI RANGE VALIDATION (-1.0 to 1.0) ---');
  const underNdvi = Prediction.validatePrediction({
    ...validPredictionData,
    environmental: { ...validPredictionData.environmental, NDVI: -1.5 }
  });
  assert(underNdvi.valid === false, 'NDVI < -1.0 is rejected');

  const overNdvi = Prediction.validatePrediction({
    ...validPredictionData,
    environmental: { ...validPredictionData.environmental, NDVI: 1.2 }
  });
  assert(overNdvi.valid === false, 'NDVI > 1.0 is rejected');

  const validNdviBoundaryLow = Prediction.validatePrediction({
    ...validPredictionData,
    environmental: { ...validPredictionData.environmental, NDVI: -1.0 }
  });
  assert(validNdviBoundaryLow.valid === true, 'NDVI boundary -1.0 is accepted');

  const validNdviBoundaryHigh = Prediction.validatePrediction({
    ...validPredictionData,
    environmental: { ...validPredictionData.environmental, NDVI: 1.0 }
  });
  assert(validNdviBoundaryHigh.valid === true, 'NDVI boundary 1.0 is accepted');

  // 12. Index Definitions
  console.log('\n--- 12. INDEX DEFINITIONS ---');
  assert(User.INDEXES.some(idx => idx.name === 'uniq_username' && idx.unique === true), 'User has unique username index');
  assert(Session.INDEXES.some(idx => idx.name === 'ttl_session_expiry' && idx.expireAfterSeconds === 0), 'Session has TTL index on expiresAt');
  assert(Session.INDEXES.some(idx => idx.name === 'uniq_token_hash' && idx.unique === true), 'Session has unique tokenHash index');
  assert(Prediction.INDEXES.some(idx => idx.name === 'idx_state_created'), 'Prediction has compound index on state + createdAt');
  assert(Prediction.INDEXES.some(idx => idx.name === 'idx_state_model'), 'Prediction has compound index on state + modelVersion');

  // 13. Security: No Plaintext Passwords / Session Tokens
  console.log('\n--- 13. SECURITY - NO SECRETS LEAKED ---');
  const safeUser = User.sanitizeUser(userDoc);
  assert(safeUser.passwordHash === undefined, 'sanitizeUser strips passwordHash');
  assert(safeUser.salt === undefined, 'sanitizeUser strips salt');
  assert(safeUser.username === 'lead_scientist', 'sanitizeUser preserves safe username');

  const safeSession = Session.sanitizeSession(sessionDoc);
  assert(safeSession.tokenHash === undefined, 'sanitizeSession strips tokenHash');
  assert(safeSession.username === 'admin', 'sanitizeSession preserves username');

  // Telemetry context parser
  const parsedTelemetryDoc = Prediction.parseTelemetryToPrediction({
    selectedState: 'Kerala',
    floodProbability: '84.2%',
    droughtProbability: '14.3%',
    rainfall: '189.5 mm',
    surfaceTemperature: '28.1°C',
    soilMoisture: '0.45 m³/m³',
    soilSaturation: '96%',
    NDVI: '0.72',
    runoff: '22.4 m³/s',
    elevation: '12m ASL'
  });
  assert(parsedTelemetryDoc.state === 'Kerala', 'Telemetry parser extracts state');
  assert(parsedTelemetryDoc.prediction.floodProbability === 84.2, 'Telemetry parser converts "84.2%" to numeric 84.2');
  assert(parsedTelemetryDoc.prediction.droughtProbability === 14.3, 'Telemetry parser converts "14.3%" to numeric 14.3');
  assert(parsedTelemetryDoc.environmental.rainfall === 189.5, 'Telemetry parser converts "189.5 mm" to numeric 189.5');

  console.log('\n=====================================================');
  console.log(`MODEL TEST RESULTS: ${passed} PASSED, ${failed} FAILED`);
  console.log('=====================================================');

  if (failed > 0) {
    process.exit(1);
  }
}

if (require.main === module) {
  runModelTests().catch((err) => {
    console.error('Fatal test error:', err);
    process.exit(1);
  });
}

module.exports = { runModelTests };
