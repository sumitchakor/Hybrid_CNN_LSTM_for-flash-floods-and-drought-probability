/**
 * IN-COAST GIS - Coastal India Climate Risk Observatory
 * Optional Development Prediction Seeding Utility
 *
 * IMPORTANT SAFETY RULES:
 * 1. This script NEVER runs automatically.
 * 2. It is strictly a development/manual CLI utility.
 * 3. It will not insert data unless explicitly executed with `--execute`.
 * 4. All inserted documents are explicitly labeled as development sample data.
 *
 * Usage:
 *   node backend/utils/seedPredictions.js --execute
 */

const dbManager = require('../config/db');
const Prediction = require('../models/Prediction');

const SAMPLE_DEVELOPMENT_PREDICTIONS = [
  {
    state: 'Maharashtra',
    stateCode: 'MH',
    isCoastal: true,
    region: 'Konkan Coast (Development Sample)',
    prediction: {
      floodProbability: 78.4,
      droughtProbability: 14.3,
      climatePhase: 'El Niño Transition (Stage IV)',
      modelVersion: 'v2.4-Hybrid-dev-sample'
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
  },
  {
    state: 'Kerala',
    stateCode: 'KL',
    isCoastal: true,
    region: 'Malabar Coast (Development Sample)',
    prediction: {
      floodProbability: 84.2,
      droughtProbability: 11.2,
      climatePhase: 'El Niño Transition (Stage IV)',
      modelVersion: 'v2.4-Hybrid-dev-sample'
    },
    environmental: {
      rainfall: 189.5,
      surfaceTemperature: 28.1,
      soilMoisture: 0.48,
      soilSaturation: 96,
      NDVI: 0.72,
      runoff: 24.1,
      elevation: 8
    },
    spatial: {
      latitude: 9.9312,
      longitude: 76.2673
    }
  }
];

async function seedSamplePredictions() {
  if (!process.argv.includes('--execute')) {
    console.log('[Notice] seedPredictions.js is a manual development utility.');
    console.log('To explicitly seed sample development predictions, run:');
    console.log('  node backend/utils/seedPredictions.js --execute');
    return { seeded: 0, skipped: true };
  }

  const conn = await dbManager.connectDB();
  if (!conn.connected) {
    console.error(`[Error] Cannot seed sample predictions: MongoDB disconnected (${conn.reason})`);
    return { seeded: 0, skipped: true, error: conn.reason };
  }

  const db = dbManager.getDb();
  const col = db.collection(Prediction.COLLECTION_NAME);

  let seeded = 0;
  for (const sample of SAMPLE_DEVELOPMENT_PREDICTIONS) {
    const doc = Prediction.createPredictionDocument({
      ...sample,
      isDevelopmentSample: true
    });
    await col.insertOne(doc);
    seeded++;
  }

  console.log(`[Success] Seeded ${seeded} development sample predictions into MongoDB.`);
  await dbManager.disconnectDB();
  return { seeded, skipped: false };
}

if (require.main === module) {
  seedSamplePredictions()
    .then(() => process.exit(0))
    .catch((err) => {
      console.error('[Error] Seeding failed:', err.message);
      process.exit(1);
    });
}

module.exports = {
  SAMPLE_DEVELOPMENT_PREDICTIONS,
  seedSamplePredictions
};
