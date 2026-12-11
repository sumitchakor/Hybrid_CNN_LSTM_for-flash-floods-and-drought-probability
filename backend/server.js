const path = require('path');
const express = require('express');
const cors = require('cors');
const config = require('./config/env');
const apiRoutes = require('./routes');
const authService = require('./services/authService');
const predictionService = require('./services/predictionService');
const errorHandler = require('./middleware/errorHandler');

const app = express();
const ROOT_DIR = path.resolve(__dirname, '..');

// Security & Parsing Middleware
app.use(cors());
app.use(express.json());

// API Routes
app.use('/api', apiRoutes);

// ========================================================
// PAGE ROUTES & ROUTE PROTECTION
// ========================================================

// Dedicated Login Page Routes
app.get(['/login', '/login.html'], async (req, res) => {
  const token = authService.getAuthToken(req);
  const user = await authService.verifySession(token);
  // If already authenticated, redirect straight to dashboard overview
  if (user) {
    return res.redirect('/#overview');
  }
  res.sendFile(path.join(ROOT_DIR, 'login.html'));
});

// Dashboard Route Protection for Root and Direct /code.html
app.get(['/', '/code.html'], async (req, res) => {
  const token = authService.getAuthToken(req);
  const user = await authService.verifySession(token);
  if (!user) {
    return res.redirect('/login');
  }
  res.sendFile(path.join(ROOT_DIR, 'code.html'));
});

// Never serve source code, secrets, model artifacts or dependencies as static files
const PRIVATE_STATIC = /^\/(backend|ml_service|scripts|node_modules|legacy_archive|oni_modelling-main|docs|\.git)(\/|$)|^\/(package(-lock)?\.json|server\.js|auth\.js|test_[^/]*\.js)$/i;
app.use((req, res, next) => {
  if (PRIVATE_STATIC.test(decodeURIComponent(req.path))) {
    return res.status(404).json({ success: false, error: 'Not found' });
  }
  next();
});

// Static files (GeoJSON, vector GIS maps, screenshots, datasets)
app.use(express.static(ROOT_DIR, { index: false, dotfiles: 'ignore' }));

// Fallback route for SPA paths (non-API)
app.use(async (req, res, next) => {
  if (req.path.startsWith('/api')) {
    return next();
  }
  const token = authService.getAuthToken(req);
  const user = await authService.verifySession(token);
  if (!user) {
    return res.redirect('/login');
  }
  res.sendFile(path.join(ROOT_DIR, 'code.html'));
});

// Error Handling Middleware
app.use(errorHandler);

const dbManager = require('./config/db');

// Standalone Server Listener (only runs when executed directly)
if (require.main === module) {
  const PORT = config.PORT || 3000;
  app.listen(PORT, async () => {
    console.log(`=======================================================`);
    console.log(`Coastal India Climate Risk Observatory (IN-COAST GIS)`);
    console.log(`Modular Backend Server running on port ${PORT}`);
    console.log(`URL: http://localhost:${PORT}`);
    console.log(`Login URL: http://localhost:${PORT}/login`);
    console.log(`Demo Credentials: admin / admin123`);
    console.log(`Health Check: http://localhost:${PORT}/api/health`);
    console.log(`Chat Endpoint: POST http://localhost:${PORT}/api/chat`);
    console.log(`=======================================================`);

    // Optional MongoDB initialization (non-blocking)
    try {
      const conn = await dbManager.connectDB();
      if (conn.connected) {
        try {
          await authService.seedDemoUsers();
          await authService.ensureSessionIndexes();
          await predictionService.ensurePredictionIndexes();
        } catch (initErr) {
          console.warn(`[MongoDB] Post-connection init notice: ${initErr.message}`);
        }
      } else {
        console.log(`[MongoDB] Operating in decoupled in-memory mode (${conn.reason})`);
      }
    } catch (dbErr) {
      console.log(`[MongoDB] Initial connection notice: ${dbErr.message}`);
    }
  });
}

module.exports = app;
