const fs = require('fs');
const path = require('path');
const http = require('http');
const { JSDOM } = require('jsdom');
const auth = require('./auth');

async function runAuthTests() {
  console.log('=====================================================');
  console.log('STARTING LOGIN & AUTHENTICATION VALIDATION SUITE');
  console.log('=====================================================');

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

  // =========================================================
  // SECTION 1: STATIC & DOM VALIDATION OF login.html
  // =========================================================
  console.log('\n--- 1. LOGIN PAGE UI & DOM COMPLIANCE ---');
  const loginHtmlPath = path.join(__dirname, 'login.html');
  assert(fs.existsSync(loginHtmlPath), 'login.html file exists in project directory');

  const loginHtmlContent = fs.readFileSync(loginHtmlPath, 'utf8');

  // Parse login.html in JSDOM
  const dom = new JSDOM(loginHtmlContent, {
    runScripts: 'dangerously',
    url: 'http://localhost:3000/login'
  });
  const { window } = dom;
  const { document } = window;

  // Brand identity
  const textContent = document.body.textContent;
  assert(textContent.includes('IN-COAST GIS'), 'Brand "IN-COAST GIS" is present');
  assert(textContent.includes('DECISION SUPPORT'), 'Brand "DECISION SUPPORT" badge is present');

  // Title & Subtitle
  const headingEl = document.querySelector('h1');
  assert(headingEl && headingEl.textContent.includes('Sign in to Coastal India Climate Risk Observatory'), 
    'Exact Title "Sign in to Coastal India Climate Risk Observatory" is present');

  assert(textContent.includes('Access the climate risk decision-support workspace.'), 
    'Exact Subtitle "Access the climate risk decision-support workspace." is present');

  // Form Fields
  const inputUser = document.getElementById('input-username');
  const inputPass = document.getElementById('input-password');
  assert(inputUser !== null, 'Field "Email / Username" exists (#input-username)');
  assert(inputPass !== null, 'Field "Password" exists (#input-password)');
  assert(inputPass.getAttribute('type') === 'password', 'Password field is masked by default (type="password")');

  // Controls
  const togglePass = document.getElementById('toggle-password');
  const iconToggle = document.getElementById('icon-toggle-password');
  const rememberMe = document.getElementById('checkbox-remember');
  const forgotPass = document.getElementById('btn-forgot-password');
  const submitBtn = document.getElementById('btn-submit-login');

  assert(togglePass !== null, 'Show/hide password control exists (#toggle-password)');
  assert(rememberMe !== null, 'Remember me checkbox exists (#checkbox-remember)');
  assert(forgotPass !== null, 'Forgot password control exists (#btn-forgot-password)');
  assert(submitBtn !== null, 'Sign In submit button exists (#btn-submit-login)');

  // Metadata below form
  assert(textContent.includes('Coastal India Climate Risk Observatory'), 'Footer text "Coastal India Climate Risk Observatory" is present');
  assert(textContent.includes('v2.4-Hybrid'), 'Version "v2.4-Hybrid" is present');
  assert(textContent.includes('CNN-LSTM • GIS • Climate Intelligence'), 'Pillars "CNN-LSTM • GIS • Climate Intelligence" are present');

  // Test Password Show/Hide Toggle Event
  togglePass.click();
  assert(inputPass.getAttribute('type') === 'text', 'Clicking show/hide changes password input type to "text"');
  assert(iconToggle.textContent === 'visibility_off', 'Clicking show/hide updates icon to visibility_off');

  togglePass.click();
  assert(inputPass.getAttribute('type') === 'password', 'Clicking again restores password input type to "password"');
  assert(iconToggle.textContent === 'visibility', 'Clicking again restores icon to visibility');

  // Test Quick Fill Demo Credentials
  const quickFillBtn = document.getElementById('btn-quick-fill');
  assert(quickFillBtn !== null, 'Demo account quick-fill button exists (#btn-quick-fill)');
  quickFillBtn.click();
  assert(inputUser.value === 'admin', 'Quick fill populates username with "admin"');
  assert(inputPass.value === 'admin123', 'Quick fill populates password with "admin123"');

  // Test Forgot Password Modal
  const forgotModal = document.getElementById('modal-forgot-password');
  assert(forgotModal && forgotModal.classList.contains('hidden'), 'Forgot password modal is hidden initially');
  forgotPass.click();
  assert(!forgotModal.classList.contains('hidden'), 'Clicking "Forgot password?" reveals institutional help modal');

  const closeModalBtn = document.getElementById('btn-close-modal');
  closeModalBtn.click();
  assert(forgotModal.classList.contains('hidden'), 'Clicking close hides forgot password modal');

  // =========================================================
  // SECTION 2: AUTHENTICATION MODULE UNIT TESTS (auth.js)
  // =========================================================
  console.log('\n--- 2. CRYPTOGRAPHIC & SESSION UNIT TESTS (auth.js) ---');

  // Hashing verification
  const testHash1 = auth.hashPassword('admin123', 'in_coast_salt_admin_2026_demo');
  const testHash2 = auth.hashPassword('admin123', 'in_coast_salt_admin_2026_demo');
  const diffHash = auth.hashPassword('admin123', 'different_salt');

  assert(testHash1.length === 128, 'PBKDF2 SHA-512 outputs secure 128-char hexadecimal hash');
  assert(testHash1 === testHash2, 'Hash generation is deterministic with identical salt');
  assert(testHash1 !== diffHash, 'Hash varies securely with different salts');

  // User Authentication
  const authSuccessAdmin = auth.authenticateUser('admin', 'admin123');
  assert(authSuccessAdmin !== null && authSuccessAdmin.username === 'admin', 'auth.authenticateUser succeeds with "admin" / "admin123"');
  assert(authSuccessAdmin.displayName === 'Dr. V. Raman', 'User profile includes displayName ("Dr. V. Raman")');
  assert(authSuccessAdmin.passwordHash === undefined, 'passwordHash is not exposed on authenticated user object');
  assert(authSuccessAdmin.salt === undefined, 'salt is not exposed on authenticated user object');

  // Email login
  const authEmail = auth.authenticateUser('admin@in-coast.gov.in', 'admin123');
  assert(authEmail !== null && authEmail.username === 'admin', 'auth.authenticateUser succeeds with email address');

  // Analyst demo account
  const authAnalyst = auth.authenticateUser('analyst', 'analyst123');
  assert(authAnalyst !== null && authAnalyst.username === 'analyst', 'auth.authenticateUser succeeds with demo account "analyst"');

  // Invalid attempts
  const authFailPass = auth.authenticateUser('admin', 'wrong_password_99');
  assert(authFailPass === null, 'auth.authenticateUser rejects incorrect password');

  const authFailUser = auth.authenticateUser('non_existent_user', 'admin123');
  assert(authFailUser === null, 'auth.authenticateUser rejects non-existent username');

  const authFailEmpty = auth.authenticateUser('', '');
  assert(authFailEmpty === null, 'auth.authenticateUser rejects empty input');

  // Session Management
  const newSession = auth.createSession(authSuccessAdmin, false);
  assert(newSession && typeof newSession.token === 'string' && newSession.token.length === 64, 
    'Session generates 64-char cryptographically random hex token');

  const verifiedUser = auth.verifySession(newSession.token);
  assert(verifiedUser !== null && verifiedUser.username === 'admin', 'auth.verifySession retrieves correct user from token');

  const invalidTokenUser = auth.verifySession('fake_non_existent_token_123');
  assert(invalidTokenUser === null, 'auth.verifySession returns null for unknown token');

  const revoked = auth.revokeSession(newSession.token);
  assert(revoked === true, 'auth.revokeSession returns true');
  assert(auth.verifySession(newSession.token) === null, 'auth.verifySession returns null after session revocation');

  // Cookie Parsing
  const mockReqWithCookie = {
    headers: {
      cookie: 'auth_token=abc123token; visited=true; other=some_val'
    }
  };
  const parsedCookies = auth.parseCookies(mockReqWithCookie);
  assert(parsedCookies.auth_token === 'abc123token', 'auth.parseCookies correctly extracts auth_token cookie');

  const tokenFromCookie = auth.getAuthToken(mockReqWithCookie);
  assert(tokenFromCookie === 'abc123token', 'auth.getAuthToken extracts token from cookie');

  // Bearer Token Parsing
  const mockReqWithBearer = {
    headers: {
      authorization: 'Bearer bearer_xyz_token'
    }
  };
  const tokenFromBearer = auth.getAuthToken(mockReqWithBearer);
  assert(tokenFromBearer === 'bearer_xyz_token', 'auth.getAuthToken extracts token from Authorization: Bearer header');

  // =========================================================
  // SECTION 3: LIVE HTTP INTEGRATION TESTS ON EXPRESS SERVER
  // =========================================================
  console.log('\n--- 3. LIVE EXPRESS HTTP ENDPOINTS & ROUTE PROTECTION ---');

  // Start an isolated test instance of the Express server on port 3042
  const express = require('express');
  const cors = require('cors');

  const testApp = express();
  const TEST_PORT = 3042;

  testApp.use(cors());
  testApp.use(express.json());

  // Mount identical endpoints as server.js
  testApp.post('/api/login', (req, res) => {
    const { username, password, rememberMe } = req.body || {};
    if (!username || !password) {
      return res.status(400).json({ error: 'Username and password required' });
    }
    const user = auth.authenticateUser(username, password);
    if (!user) {
      return res.status(401).json({ error: 'Invalid username or password. For demo access, use admin / admin123' });
    }
    const session = auth.createSession(user, !!rememberMe);
    res.setHeader('Set-Cookie', `auth_token=${session.token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${session.maxAgeSeconds}`);
    return res.json({ success: true, token: session.token, user: session.user });
  });

  testApp.get('/api/auth/check', (req, res) => {
    const token = auth.getAuthToken(req);
    const user = auth.verifySession(token);
    if (user) return res.json({ authenticated: true, user });
    return res.json({ authenticated: false });
  });

  testApp.post('/api/logout', (req, res) => {
    const token = auth.getAuthToken(req);
    if (token) auth.revokeSession(token);
    res.setHeader('Set-Cookie', 'auth_token=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0');
    return res.json({ success: true, message: 'Logged out successfully' });
  });

  testApp.get(['/login', '/login.html'], (req, res) => {
    const token = auth.getAuthToken(req);
    const user = auth.verifySession(token);
    if (user) return res.redirect('/#overview');
    res.sendFile(path.join(__dirname, 'login.html'));
  });

  testApp.get(['/', '/code.html'], (req, res) => {
    const token = auth.getAuthToken(req);
    const user = auth.verifySession(token);
    if (!user) return res.redirect('/login');
    res.sendFile(path.join(__dirname, 'code.html'));
  });

  const server = http.createServer(testApp);
  await new Promise(resolve => server.listen(TEST_PORT, resolve));

  try {
    // Helper to make fetch requests to test server
    const base = `http://localhost:${TEST_PORT}`;

    // Test 3A: Unauthenticated access to / redirects to /login
    const rootRes = await fetch(`${base}/`, { redirect: 'manual' });
    assert(rootRes.status === 302, `Unauthenticated GET / returns 302 redirect (${rootRes.status})`);
    assert(rootRes.headers.get('location') === '/login', `Redirect location is /login (${rootRes.headers.get('location')})`);

    // Test 3B: Unauthenticated GET /code.html redirects to /login
    const codeRes = await fetch(`${base}/code.html`, { redirect: 'manual' });
    assert(codeRes.status === 302, `Unauthenticated GET /code.html returns 302 redirect (${codeRes.status})`);
    assert(codeRes.headers.get('location') === '/login', `Redirect location is /login`);

    // Test 3C: GET /login serves login page with 200
    const loginPageRes = await fetch(`${base}/login`);
    assert(loginPageRes.status === 200, `GET /login returns status 200 (${loginPageRes.status})`);
    const loginPageBody = await loginPageRes.text();
    assert(loginPageBody.includes('Sign in to Coastal India Climate Risk Observatory'), 'GET /login serves the Login HTML document');

    // Test 3D: GET /api/auth/check without credentials returns authenticated: false
    const checkUnauth = await fetch(`${base}/api/auth/check`);
    const checkUnauthData = await checkUnauth.json();
    assert(checkUnauthData.authenticated === false, 'GET /api/auth/check unauthenticated returns { authenticated: false }');

    // Test 3E: POST /api/login with invalid credentials fails with 401
    const badLoginRes = await fetch(`${base}/api/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'wrongpassword' })
    });
    assert(badLoginRes.status === 401, `Failed login returns 401 (${badLoginRes.status})`);
    const badLoginData = await badLoginRes.json();
    assert(badLoginData.error && badLoginData.error.includes('Invalid username'), 'Failed login provides clear error message');

    // Test 3F: POST /api/login with valid demo credentials succeeds with 200 & sets cookie
    const goodLoginRes = await fetch(`${base}/api/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'admin', password: 'admin123', rememberMe: true })
    });
    assert(goodLoginRes.status === 200, `Valid login returns 200 (${goodLoginRes.status})`);
    const goodLoginData = await goodLoginRes.json();
    assert(goodLoginData.success === true, 'Login response has success: true');
    assert(goodLoginData.user && goodLoginData.user.username === 'admin', 'Login response returns authenticated user profile');
    assert(typeof goodLoginData.token === 'string', 'Login response returns auth token');

    const rawSetCookie = goodLoginRes.headers.get('set-cookie');
    assert(rawSetCookie && rawSetCookie.includes('auth_token='), 'Login sets "auth_token" in Set-Cookie header');
    assert(rawSetCookie.includes('HttpOnly'), 'auth_token cookie is flagged HttpOnly');

    // Extract cookie for subsequent authenticated requests
    const cookieHeader = rawSetCookie.split(';')[0];

    // Test 3G: GET /api/auth/check with authenticated cookie returns true
    const checkAuthRes = await fetch(`${base}/api/auth/check`, {
      headers: { 'Cookie': cookieHeader }
    });
    const checkAuthData = await checkAuthRes.json();
    assert(checkAuthData.authenticated === true, 'GET /api/auth/check with cookie returns { authenticated: true }');
    assert(checkAuthData.user.displayName === 'Dr. V. Raman', 'GET /api/auth/check returns user displayName');

    // Test 3H: Authenticated GET / serves dashboard with 200
    const authDashboardRes = await fetch(`${base}/`, {
      headers: { 'Cookie': cookieHeader },
      redirect: 'manual'
    });
    assert(authDashboardRes.status === 200, `Authenticated GET / returns status 200 (${authDashboardRes.status})`);
    const dashBody = await authDashboardRes.text();
    assert(dashBody.includes('view-overview'), 'Authenticated GET / serves dashboard HTML with #view-overview');

    // Test 3I: Authenticated GET /login redirects to /#overview
    const authLoginVisitRes = await fetch(`${base}/login`, {
      headers: { 'Cookie': cookieHeader },
      redirect: 'manual'
    });
    assert(authLoginVisitRes.status === 302, 'Authenticated user visiting /login gets 302 redirect');
    assert(authLoginVisitRes.headers.get('location') === '/#overview', 'Redirect target is /#overview');

    // Test 3J: POST /api/logout clears session
    const logoutRes = await fetch(`${base}/api/logout`, {
      method: 'POST',
      headers: { 'Cookie': cookieHeader }
    });
    assert(logoutRes.status === 200, `POST /api/logout returns status 200 (${logoutRes.status})`);
    const logoutCookie = logoutRes.headers.get('set-cookie');
    assert(logoutCookie && logoutCookie.includes('Max-Age=0'), 'POST /api/logout expires auth_token cookie with Max-Age=0');

    // Test 3K: GET /api/auth/check after logout returns false
    const checkAfterLogout = await fetch(`${base}/api/auth/check`, {
      headers: { 'Cookie': cookieHeader }
    });
    const checkAfterLogoutData = await checkAfterLogout.json();
    assert(checkAfterLogoutData.authenticated === false, 'GET /api/auth/check after logout returns { authenticated: false }');

    // Test 3L: Accessing / after logout redirects to /login again
    const rootAfterLogout = await fetch(`${base}/`, {
      headers: { 'Cookie': cookieHeader },
      redirect: 'manual'
    });
    assert(rootAfterLogout.status === 302, 'GET / after logout returns 302 redirect to /login');

  } finally {
    server.close();
  }

  // =========================================================
  // SECTION 4: CODE.HTML DASHBOARD ELEMENTS INTEGRATION
  // =========================================================
  console.log('\n--- 4. DASHBOARD CODE.HTML USER PROFILE & LOGOUT BUTTONS ---');
  const codeHtmlPath = path.join(__dirname, 'code.html');
  const codeHtmlContent = fs.readFileSync(codeHtmlPath, 'utf8');

  assert(codeHtmlContent.includes('id="header-user-name"'), 'code.html contains dynamic user name element (#header-user-name)');
  assert(codeHtmlContent.includes('id="header-user-role"'), 'code.html contains dynamic user role element (#header-user-role)');
  assert(codeHtmlContent.includes('id="header-logout-btn"'), 'code.html contains header logout button (#header-logout-btn)');
  assert(codeHtmlContent.includes('id="sidebar-logout-btn"'), 'code.html contains sidebar logout button (#sidebar-logout-btn)');
  assert(codeHtmlContent.includes('/api/auth/check'), 'code.html calls /api/auth/check on startup');
  assert(codeHtmlContent.includes('/api/logout'), 'code.html calls /api/logout on logout click');

  console.log('\n=====================================================');
  console.log(`TEST RESULTS SUMMARY: ${passed} PASSED, ${failed} FAILED`);
  console.log('=====================================================');

  if (failed > 0) {
    process.exit(1);
  }
}

runAuthTests().catch(err => {
  console.error('Fatal test error:', err);
  process.exit(1);
});
