const http = require('http');
const express = require('express');
const app = require('../server');
const authService = require('../services/authService');
const { requireAuth } = require('../middleware/authMiddleware');

async function runAuthTests() {
  console.log('=====================================================');
  console.log('RUNNING BACKEND AUTHENTICATION TEST SUITE');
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

  // Create an isolated test server using ephemeral port (port 0)
  // Also attach a temporary protected route to verify requireAuth middleware
  const testProtectedApp = express();
  testProtectedApp.use(express.json());
  testProtectedApp.use(app);
  testProtectedApp.get('/api/protected-test', requireAuth, (req, res) => {
    res.json({ secretData: 'access_granted', user: req.user.username });
  });

  const server = http.createServer(testProtectedApp);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;
  console.log(`[INFO] Test server listening on ephemeral port ${port}\n`);

  try {
    // ---------------------------------------------------------------
    // TEST 1: Successful Login
    // ---------------------------------------------------------------
    console.log('--- TEST 1: Successful Login ---');
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'admin',
        password: 'admin123',
        rememberMe: true
      })
    });

    const loginData = await loginRes.json();
    const setCookieHeader = loginRes.headers.get('set-cookie') || '';

    assert(loginRes.status === 200, 'Login returns HTTP 200', `Got ${loginRes.status}`);
    assert(loginData.success === true, 'Login body contains success: true');
    assert(loginData.user && loginData.user.username === 'admin', 'Login user profile contains username "admin"');
    assert(loginData.user.displayName === 'Dr. V. Raman', 'Login user profile contains correct displayName');
    assert(loginData.token === undefined, 'Login response JSON does NOT contain raw session token');
    assert(setCookieHeader.includes('auth_token='), 'Set-Cookie header sets auth_token');
    assert(setCookieHeader.includes('HttpOnly'), 'auth_token cookie is HttpOnly');
    assert(setCookieHeader.includes('SameSite=Lax'), 'auth_token cookie specifies SameSite=Lax');

    // Extract auth_token from Set-Cookie header for subsequent tests
    const cookieMatch = setCookieHeader.match(/auth_token=([^;]+)/);
    const sessionToken = cookieMatch ? cookieMatch[1] : '';
    assert(sessionToken && sessionToken.length === 64, 'Generated session token is 64-character hex in cookie');

    // ---------------------------------------------------------------
    // TEST 2: Invalid Password Rejected
    // ---------------------------------------------------------------
    console.log('\n--- TEST 2: Invalid Password Rejected ---');
    const badPassRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'admin',
        password: 'wrong_password_xyz'
      })
    });
    const badPassData = await badPassRes.json();
    assert(badPassRes.status === 401, 'Invalid password returns HTTP 401', `Got ${badPassRes.status}`);
    assert(badPassData.error === 'Invalid credentials', 'Response error message is "Invalid credentials"');

    // ---------------------------------------------------------------
    // TEST 3: Missing Username Rejected
    // ---------------------------------------------------------------
    console.log('\n--- TEST 3: Missing Username Rejected ---');
    const noUserRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        password: 'admin123'
      })
    });
    const noUserData = await noUserRes.json();
    assert(noUserRes.status === 400, 'Missing username returns HTTP 400', `Got ${noUserRes.status}`);
    assert(noUserData.error === 'Username and password are required', 'Response error is "Username and password are required"');

    // ---------------------------------------------------------------
    // TEST 4: Missing Password Rejected
    // ---------------------------------------------------------------
    console.log('\n--- TEST 4: Missing Password Rejected ---');
    const noPassRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'admin'
      })
    });
    const noPassData = await noPassRes.json();
    assert(noPassRes.status === 400, 'Missing password returns HTTP 400', `Got ${noPassRes.status}`);
    assert(noPassData.error === 'Username and password are required', 'Response error is "Username and password are required"');

    // ---------------------------------------------------------------
    // TEST 5: Session Check with Valid Session
    // ---------------------------------------------------------------
    console.log('\n--- TEST 5: Session Check with Valid Session ---');
    // 5A: Via Cookie
    const checkWithCookieRes = await fetch(`${baseUrl}/api/auth/check`, {
      headers: { Cookie: `auth_token=${sessionToken}` }
    });
    const checkWithCookieData = await checkWithCookieRes.json();
    assert(checkWithCookieRes.status === 200, 'Session check with cookie returns HTTP 200');
    assert(checkWithCookieData.authenticated === true, 'Session check indicates authenticated: true');
    assert(checkWithCookieData.user && checkWithCookieData.user.username === 'admin', 'Session check returns user profile');

    // 5B: Via Authorization: Bearer header
    const checkWithBearerRes = await fetch(`${baseUrl}/api/auth/check`, {
      headers: { Authorization: `Bearer ${sessionToken}` }
    });
    const checkWithBearerData = await checkWithBearerRes.json();
    assert(checkWithBearerData.authenticated === true, 'Session check with Bearer header indicates authenticated: true');
    assert(checkWithBearerData.user.displayName === 'Dr. V. Raman', 'Session check retrieves user profile via Bearer');

    // ---------------------------------------------------------------
    // TEST 6: Session Check Without Session
    // ---------------------------------------------------------------
    console.log('\n--- TEST 6: Session Check Without Session ---');
    const checkNoAuthRes = await fetch(`${baseUrl}/api/auth/check`);
    const checkNoAuthData = await checkNoAuthRes.json();
    assert(checkNoAuthRes.status === 200, 'Session check without auth returns HTTP 200');
    assert(checkNoAuthData.authenticated === false, 'Session check indicates authenticated: false');
    assert(checkNoAuthData.user === undefined, 'No user object returned for unauthenticated check');

    // ---------------------------------------------------------------
    // TEST 7: Logout Invalidates Session
    // ---------------------------------------------------------------
    console.log('\n--- TEST 7: Logout Invalidates Session ---');
    const logoutRes = await fetch(`${baseUrl}/api/auth/logout`, {
      method: 'POST',
      headers: { Cookie: `auth_token=${sessionToken}` }
    });
    const logoutData = await logoutRes.json();
    const logoutCookie = logoutRes.headers.get('set-cookie') || '';

    assert(logoutRes.status === 200, 'Logout returns HTTP 200');
    assert(logoutData.success === true, 'Logout body has success: true');
    assert(logoutCookie.includes('Max-Age=0'), 'Logout clears cookie with Max-Age=0');

    // Verify session token is now invalid in session store
    const checkAfterLogout = await fetch(`${baseUrl}/api/auth/check`, {
      headers: { Cookie: `auth_token=${sessionToken}` }
    });
    const checkAfterLogoutData = await checkAfterLogout.json();
    assert(checkAfterLogoutData.authenticated === false, 'Revoked token returns authenticated: false on subsequent check');

    // ---------------------------------------------------------------
    // TEST 8: Expired / Invalid Session Rejected
    // ---------------------------------------------------------------
    console.log('\n--- TEST 8: Expired / Invalid Session Rejected ---');
    // Fake token check
    const fakeTokenRes = await fetch(`${baseUrl}/api/auth/check`, {
      headers: { Cookie: 'auth_token=invalid_fake_token_hex_99999999' }
    });
    const fakeTokenData = await fakeTokenRes.json();
    assert(fakeTokenData.authenticated === false, 'Invalid token returns authenticated: false');

    // requireAuth middleware rejects unauthorized request
    const protectedUnauthRes = await fetch(`${baseUrl}/api/protected-test`);
    const protectedUnauthData = await protectedUnauthRes.json();
    assert(protectedUnauthRes.status === 401, 'requireAuth rejects unauthenticated request with 401');
    assert(protectedUnauthData.error === 'Unauthorized', 'requireAuth returns { error: "Unauthorized" }');

    // Expired session verification at service level
    const expiredSessionUser = authService.verifySession('non_existent_token');
    assert(expiredSessionUser === null, 'authService.verifySession returns null for nonexistent token');

    // ---------------------------------------------------------------
    // TEST 9: Password Hash Is Never Returned
    // ---------------------------------------------------------------
    console.log('\n--- TEST 9: Password Hash Is Never Returned ---');
    // Login anew as analyst
    const analystLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        username: 'analyst',
        password: 'analyst123'
      })
    });
    const analystData = await analystLoginRes.json();
    const analystSetCookieHeader = analystLoginRes.headers.get('set-cookie') || '';
    const analystCookieMatch = analystSetCookieHeader.match(/auth_token=([^;]+)/);
    const analystSessionToken = analystCookieMatch ? analystCookieMatch[1] : '';

    assert(analystData.success === true, 'Analyst account logs in successfully');
    assert(analystData.token === undefined, 'Analyst login response JSON does NOT contain raw session token');
    assert(analystData.user.passwordHash === undefined, 'Login response user does NOT contain passwordHash');
    assert(analystData.user.salt === undefined, 'Login response user does NOT contain salt');

    // Stringify JSON to ensure no hash strings leak anywhere in payload
    const rawAnalystJson = JSON.stringify(analystData);
    assert(!rawAnalystJson.includes('passwordHash'), 'No passwordHash key in login payload');
    assert(!rawAnalystJson.includes('in_coast_salt_'), 'No salt string in login payload');

    // Verify session check also does not expose secrets
    const analystCheck = await fetch(`${baseUrl}/api/auth/check`, {
      headers: { Cookie: `auth_token=${analystSessionToken}` }
    });
    const analystCheckData = await analystCheck.json();
    assert(analystCheckData.user.passwordHash === undefined, 'Session check user does NOT contain passwordHash');
    assert(analystCheckData.user.salt === undefined, 'Session check user does NOT contain salt');

    // ---------------------------------------------------------------
    // TEST 10: Session Token Is Not Returned Unnecessarily in Response Bodies
    // ---------------------------------------------------------------
    console.log('\n--- TEST 10: Session Token Is Not Returned Unnecessarily ---');
    // Login response bodies must NOT include session token
    assert(loginData.token === undefined, 'POST /api/auth/login body does not return session token');
    assert(analystData.token === undefined, 'POST /api/auth/login body does not expose token for analyst');

    // Session check response body must NOT include session token
    assert(checkWithCookieData.token === undefined, 'GET /api/auth/check body does not return session token');
    assert(analystCheckData.token === undefined, 'GET /api/auth/check body does not expose token for analyst');
    assert(checkWithCookieData.user.token === undefined, 'User object does not contain token');
    assert(analystCheckData.user.token === undefined, 'User object does not contain token');

    // Logout response body must NOT include session token
    assert(logoutData.token === undefined, 'POST /api/auth/logout body does not return session token');

    // Error responses must NOT include session token
    assert(badPassData.token === undefined, '401 error response does not return session token');
    assert(noUserData.token === undefined, '400 error response does not return session token');

  } finally {
    await new Promise((resolve) => server.close(resolve));
    console.log('\n[INFO] Test server closed.');
  }

  console.log('=====================================================');
  console.log(`AUTH TEST RESULTS: ${passed} PASSED, ${failed} FAILED`);
  console.log('=====================================================');

  if (failed > 0) {
    process.exit(1);
  }
}

runAuthTests().catch((err) => {
  console.error('Fatal auth test error:', err);
  process.exit(1);
});
