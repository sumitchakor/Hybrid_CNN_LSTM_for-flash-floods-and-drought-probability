/**
 * MongoDB Connection Module
 * Coastal India Climate Risk Observatory (IN-COAST GIS)
 *
 * Provides a resilient singleton connection manager using the official
 * MongoDB Node.js driver. Manages client caching, graceful disconnection,
 * and zero-credential-leak error formatting.
 */

const { MongoClient } = require('mongodb');
const config = require('./env');

let client = null;
let db = null;

/**
 * Checks whether a given or configured URI is non-empty and not a placeholder.
 * @param {string} [uri]
 * @returns {boolean}
 */
function isUriConfigured(uri) {
  const targetUri = uri !== undefined ? uri : (config.MONGODB_URI || process.env.MONGODB_URI || '');
  return Boolean(
    targetUri &&
    typeof targetUri === 'string' &&
    targetUri.trim() !== '' &&
    targetUri.trim() !== 'your_mongodb_connection_string_here'
  );
}

/**
 * Connects to MongoDB using singleton client reuse.
 * If MONGODB_URI is unconfigured, skips connection gracefully without crashing.
 *
 * @param {string|null} [customUri] - Optional custom URI for testing
 * @param {object} [customOptions] - Optional MongoClientOptions
 * @returns {Promise<{ client: MongoClient|null, db: any|null, connected: boolean, reused?: boolean, reason?: string }>}
 */
async function connectDB(customUri = null, customOptions = {}) {
  // 1. Reuse existing connection if already established
  if (client && db) {
    return {
      client,
      db,
      connected: true,
      reused: true
    };
  }

  const uri = customUri !== null ? customUri : (config.MONGODB_URI || process.env.MONGODB_URI);

  // 2. Handle unconfigured/placeholder URI gracefully (MongoDB is optional at this stage)
  if (!isUriConfigured(uri)) {
    return {
      client: null,
      db: null,
      connected: false,
      reason: 'URI_NOT_CONFIGURED'
    };
  }

  try {
    const defaultOptions = {
      serverSelectionTimeoutMS: 5000,
      connectTimeoutMS: 10000,
      ...customOptions
    };

    const newClient = new MongoClient(uri, defaultOptions);
    await newClient.connect();

    const dbName = customOptions.dbName || config.MONGODB_DB_NAME || 'in_coast_gis';
    client = newClient;
    db = client.db(dbName);

    console.log(`[MongoDB] Connected successfully to database: "${dbName}"`);
    return {
      client,
      db,
      connected: true,
      reused: false
    };
  } catch (err) {
    // Reset state on failure
    client = null;
    db = null;

    // Sanitize any accidental credentials in error message
    const sanitizedMsg = err.message
      ? err.message.replace(/mongodb(\+srv)?:\/\/[^@]+@/g, 'mongodb$1://***:***@')
      : 'Connection failed';

    const error = new Error(`[MongoDB] Connection error: ${sanitizedMsg}`);
    error.code = err.code || 'MONGODB_CONNECTION_ERROR';
    throw error;
  }
}

/**
 * Gracefully closes the active database client connection.
 * @param {boolean} [force=false]
 * @returns {Promise<boolean>}
 */
async function closeDB(force = false) {
  if (client) {
    try {
      await client.close(force);
    } finally {
      client = null;
      db = null;
    }
    return true;
  }
  return false;
}

/**
 * Retrieves the currently active database instance.
 * Throws a descriptive error if called before connectDB().
 * @param {string|null} [dbName]
 * @returns {object}
 */
function getDb(dbName = null) {
  if (!client || !db) {
    throw new Error('[MongoDB] Database is not connected. Call connectDB() first.');
  }
  if (dbName) {
    return client.db(dbName);
  }
  return db;
}

/**
 * Retrieves the active MongoClient instance or null.
 * @returns {MongoClient|null}
 */
function getClient() {
  return client;
}

/**
 * Returns whether a live database connection is currently cached.
 * @returns {boolean}
 */
function isConnected() {
  return Boolean(client && db);
}

/**
 * Injects a mock client and database for testing purposes.
 * @param {object|null} mockClient
 * @param {object|null} mockDb
 */
function setMockConnection(mockClient, mockDb) {
  client = mockClient;
  db = mockDb;
}

module.exports = {
  connectDB,
  closeDB,
  getDb,
  getClient,
  isConnected,
  isUriConfigured,
  setMockConnection
};
