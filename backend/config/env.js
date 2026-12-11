const path = require('path');
const dotenv = require('dotenv');

// Load environment variables from backend/.env or root .env if present
dotenv.config({ path: path.resolve(__dirname, '../.env') });
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const config = {
  PORT: parseInt(process.env.PORT, 10) || 3000,
  GEMINI_API_KEY: process.env.GEMINI_API_KEY || '',
  GEMINI_MODEL: process.env.GEMINI_MODEL || 'gemini-3.8-flash',
  MONGODB_URI: process.env.MONGODB_URI || '',
  MONGODB_DB_NAME: process.env.MONGODB_DB_NAME || 'in_coast_gis',
  NODE_ENV: process.env.NODE_ENV || 'development',

  // CNN-LSTM inference service (ml_service/, FastAPI)
  // PREDICTION_SOURCE: 'auto' = live model first, MongoDB fallback; 'ml' = live model only; 'db' = MongoDB only
  PREDICTION_SOURCE: (process.env.PREDICTION_SOURCE || 'auto').toLowerCase(),
  ML_SERVICE_URL: process.env.ML_SERVICE_URL === undefined ? 'http://127.0.0.1:8000' : process.env.ML_SERVICE_URL,
  ML_SERVICE_TIMEOUT_MS: parseInt(process.env.ML_SERVICE_TIMEOUT_MS, 10) || 8000,
  ML_CACHE_TTL_MS: parseInt(process.env.ML_CACHE_TTL_MS, 10) || 60000,
  ML_SERVICE_TOKEN: process.env.ML_SERVICE_TOKEN || ''
};

module.exports = config;
