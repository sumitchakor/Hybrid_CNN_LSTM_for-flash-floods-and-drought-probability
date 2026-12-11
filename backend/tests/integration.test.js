/**
 * End-to-End Frontend Integration Test
 * Validates the complete flow:
 * login.html -> POST /api/auth/login -> backend/authService -> HTTP-only session cookie -> Dashboard -> GET /api/auth/check
 */

const http = require('http');
const app = require('../server');

async function runIntegrationTest() {
  console.log('=====================================================');
  console.log('RUNNING FRONTEND-TO-BACKEND INTEGRATION TEST');
  console.log('Flow: login.html -> POST /api/auth/login -> Cookie -> Dashboard -> GET /api/auth/check');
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

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;
  console.log(`[INFO] Server listening on ephemeral port ${port}\n`);

  try {
    // -------------------------------------------------------------
    // Step 1: Initial unauthenticated check from Dashboard
    // -------------------------------------------------------------
    console.log('--- STEP 1: Dashboard Initial Session Check (Unauthenticated) ---');
    const initialCheckRes = await fetch(`${baseUrl}/api/auth/check`);
    const initialCheckData = await initialCheckRes.json();
    assert(initialCheckRes.status === 200, 'GET /api/auth/check returns 200');
    assert(initialCheckData.authenticated === false, 'Initial state is unauthenticated');

    // -------------------------------------------------------------
    // Step 2: login.html submits credentials to POST /api/auth/login
    // -------------------------------------------------------------
    console.log('\n--- STEP 2: login.html Form Submit -> POST /api/auth/login ---');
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

    assert(loginRes.status === 200, 'POST /api/auth/login returns HTTP 200');
    assert(loginData.success === true, 'Login body contains success: true');
    assert(loginData.user.displayName === 'Dr. V. Raman', 'Returned user displayName is "Dr. V. Raman"');
    assert(loginData.user.role.includes('Lead Oceanographer'), 'Returned user role is correct');
    assert(loginData.token === undefined, 'POST /api/auth/login response JSON does not expose raw session token');

    // -------------------------------------------------------------
    // Step 3: Verify HTTP-only session cookie issuance
    // -------------------------------------------------------------
    console.log('\n--- STEP 3: HTTP-only Session Cookie Verification ---');
    assert(setCookieHeader.includes('auth_token='), 'Set-Cookie header sets auth_token');
    assert(setCookieHeader.includes('HttpOnly'), 'auth_token is flagged HttpOnly');
    assert(setCookieHeader.includes('SameSite=Lax'), 'auth_token has SameSite=Lax');
    assert(setCookieHeader.includes('Path=/'), 'auth_token has Path=/');

    const cookieMatch = setCookieHeader.match(/auth_token=([^;]+)/);
    const sessionCookie = cookieMatch ? `auth_token=${cookieMatch[1]}` : '';
    assert(sessionCookie.length > 0, 'Extracted valid auth_token cookie value');

    // -------------------------------------------------------------
    // Step 4: Dashboard startup verifies session via GET /api/auth/check
    // -------------------------------------------------------------
    console.log('\n--- STEP 4: Dashboard Startup -> GET /api/auth/check (Authenticated) ---');
    const dashCheckRes = await fetch(`${baseUrl}/api/auth/check`, {
      headers: { Cookie: sessionCookie }
    });
    const dashCheckData = await dashCheckRes.json();

    assert(dashCheckRes.status === 200, 'GET /api/auth/check with cookie returns HTTP 200');
    assert(dashCheckData.authenticated === true, 'Dashboard confirms authenticated: true');
    assert(dashCheckData.user && dashCheckData.user.username === 'admin', 'Dashboard receives username "admin"');
    assert(dashCheckData.user.displayName === 'Dr. V. Raman', 'Dashboard receives displayName "Dr. V. Raman"');
    assert(dashCheckData.token === undefined, 'Session token is not leaked in /check response body');

    // -------------------------------------------------------------
    // Step 5: Dashboard logout flow
    // -------------------------------------------------------------
    console.log('\n--- STEP 5: Dashboard Logout Flow ---');
    const logoutRes = await fetch(`${baseUrl}/api/auth/logout`, {
      method: 'POST',
      headers: { Cookie: sessionCookie }
    });
    const logoutData = await logoutRes.json();
    const logoutCookie = logoutRes.headers.get('set-cookie') || '';

    assert(logoutRes.status === 200, 'POST /api/auth/logout returns HTTP 200');
    assert(logoutData.success === true, 'Logout confirms success: true');
    assert(logoutCookie.includes('Max-Age=0'), 'Logout expires cookie with Max-Age=0');

    // Subsequent check confirms session is invalidated
    const postLogoutCheck = await fetch(`${baseUrl}/api/auth/check`, {
      headers: { Cookie: sessionCookie }
    });
    const postLogoutData = await postLogoutCheck.json();
    assert(postLogoutData.authenticated === false, 'Dashboard check after logout returns authenticated: false');

    // -------------------------------------------------------------
    // Step 6: Compatibility alias verification
    // -------------------------------------------------------------
    console.log('\n--- STEP 6: Compatibility Alias Routes (/api/login & /api/logout) ---');
    const aliasLoginRes = await fetch(`${baseUrl}/api/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'analyst', password: 'analyst123' })
    });
    const aliasLoginData = await aliasLoginRes.json();
    assert(aliasLoginRes.status === 200, 'POST /api/login alias returns HTTP 200');
    assert(aliasLoginData.user.username === 'analyst', 'POST /api/login alias logs in analyst');

  } finally {
    await new Promise((resolve) => server.close(resolve));
    console.log('\n[INFO] Test server closed.');
  }

  console.log('=====================================================');
  console.log(`INTEGRATION RESULTS: ${passed} PASSED, ${failed} FAILED`);
  console.log('=====================================================');

  if (failed > 0) {
    process.exit(1);
  }
}

runIntegrationTest().catch((err) => {
  console.error('Fatal integration test error:', err);
  process.exit(1);
});
