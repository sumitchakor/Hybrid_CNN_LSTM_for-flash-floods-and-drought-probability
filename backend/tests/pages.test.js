/**
 * Page & Static Asset Serving Tests for backend/server.js
 * Validates localhost page routing, static GIS assets, and session guards.
 */

const http = require('http');
const app = require('../server');

function makeRequest(options) {
  return new Promise((resolve, reject) => {
    const req = http.request(options, (res) => {
      let body = '';
      res.on('data', (chunk) => { body += chunk; });
      res.on('end', () => {
        resolve({
          statusCode: res.statusCode,
          headers: res.headers,
          body
        });
      });
    });
    req.on('error', reject);
    req.end();
  });
}

function makePost(options, data) {
  return new Promise((resolve, reject) => {
    const payload = JSON.stringify(data);
    const req = http.request({
      ...options,
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': Buffer.byteLength(payload),
        ...(options.headers || {})
      }
    }, (res) => {
      let body = '';
      res.on('data', (chunk) => { body += chunk; });
      res.on('end', () => {
        let parsed = null;
        try { parsed = JSON.parse(body); } catch (_) { parsed = body; }
        resolve({
          statusCode: res.statusCode,
          headers: res.headers,
          data: parsed
        });
      });
    });
    req.on('error', reject);
    req.write(payload);
    req.end();
  });
}

async function runPageTests() {
  console.log('=====================================================');
  console.log('RUNNING BACKEND PAGE & STATIC ASSET TEST SUITE');
  console.log('=====================================================');

  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  console.log(`[INFO] Server listening on ephemeral port ${port}`);

  let passed = 0;
  let failed = 0;

  function assert(condition, message) {
    if (condition) {
      console.log(`[PASS] ${message}`);
      passed++;
    } else {
      console.error(`[FAIL] ${message}`);
      failed++;
    }
  }

  try {
    // 1. Unauthenticated GET / redirects to /login
    const resRootUnauth = await makeRequest({
      hostname: '127.0.0.1',
      port,
      path: '/',
      method: 'GET'
    });
    assert(resRootUnauth.statusCode === 302, 'Unauthenticated GET / returns 302 redirect');
    assert(resRootUnauth.headers.location === '/login', 'Unauthenticated GET / redirects to /login');

    // 2. Unauthenticated GET /code.html redirects to /login
    const resCodeUnauth = await makeRequest({
      hostname: '127.0.0.1',
      port,
      path: '/code.html',
      method: 'GET'
    });
    assert(resCodeUnauth.statusCode === 302, 'Unauthenticated GET /code.html returns 302 redirect');
    assert(resCodeUnauth.headers.location === '/login', 'Unauthenticated GET /code.html redirects to /login');

    // 3. GET /login serves login.html
    const resLogin = await makeRequest({
      hostname: '127.0.0.1',
      port,
      path: '/login',
      method: 'GET'
    });
    assert(resLogin.statusCode === 200, 'GET /login returns HTTP 200');
    assert(resLogin.body.includes('Sign in to Coastal India Climate Risk Observatory'), 'GET /login serves login.html content');

    // 4. GET /login.html serves login.html
    const resLoginHtml = await makeRequest({
      hostname: '127.0.0.1',
      port,
      path: '/login.html',
      method: 'GET'
    });
    assert(resLoginHtml.statusCode === 200, 'GET /login.html returns HTTP 200');
    assert(resLoginHtml.body.includes('Sign in to Coastal India Climate Risk Observatory'), 'GET /login.html serves login.html content');

    // 5. Static assets: GET /india_svg_data.json
    const resSvgData = await makeRequest({
      hostname: '127.0.0.1',
      port,
      path: '/india_svg_data.json',
      method: 'GET'
    });
    assert(resSvgData.statusCode === 200, 'GET /india_svg_data.json returns HTTP 200');
    assert(resSvgData.headers['content-type']?.includes('application/json'), 'Static GIS asset returns application/json content type');

    // 6. Static assets: GET /state_registry_full.json
    const resRegistry = await makeRequest({
      hostname: '127.0.0.1',
      port,
      path: '/state_registry_full.json',
      method: 'GET'
    });
    assert(resRegistry.statusCode === 200, 'GET /state_registry_full.json returns HTTP 200');

    // 7. Authenticate to test protected dashboard serving
    const loginRes = await makePost({
      hostname: '127.0.0.1',
      port,
      path: '/api/auth/login'
    }, { username: 'admin', password: 'admin123' });

    assert(loginRes.statusCode === 200, 'Login succeeded for session tests');
    const cookieHeader = loginRes.headers['set-cookie']?.[0];
    const cookie = cookieHeader ? cookieHeader.split(';')[0] : '';

    // 8. Authenticated GET / serves code.html
    const resRootAuth = await makeRequest({
      hostname: '127.0.0.1',
      port,
      path: '/',
      method: 'GET',
      headers: { 'Cookie': cookie }
    });
    assert(resRootAuth.statusCode === 200, 'Authenticated GET / returns HTTP 200');
    assert(resRootAuth.body.includes('Coastal India Climate Risk Observatory'), 'Authenticated GET / serves dashboard code.html');

    // 9. Authenticated GET /code.html serves code.html
    const resCodeAuth = await makeRequest({
      hostname: '127.0.0.1',
      port,
      path: '/code.html',
      method: 'GET',
      headers: { 'Cookie': cookie }
    });
    assert(resCodeAuth.statusCode === 200, 'Authenticated GET /code.html returns HTTP 200');
    assert(resCodeAuth.body.includes('Coastal India Climate Risk Observatory'), 'Authenticated GET /code.html serves code.html');

    // 10. Authenticated GET /login redirects to /#overview
    const resLoginAuth = await makeRequest({
      hostname: '127.0.0.1',
      port,
      path: '/login',
      method: 'GET',
      headers: { 'Cookie': cookie }
    });
    assert(resLoginAuth.statusCode === 302, 'Authenticated GET /login returns 302 redirect');
    assert(resLoginAuth.headers.location === '/#overview', 'Authenticated GET /login redirects to /#overview');

  } finally {
    server.close();
    console.log('[INFO] Server closed.');
  }

  console.log('=====================================================');
  console.log(`PAGE TEST RESULTS: ${passed} PASSED, ${failed} FAILED`);
  console.log('=====================================================');

  if (failed > 0) {
    process.exit(1);
  }
}

if (require.main === module) {
  runPageTests().catch((err) => {
    console.error('Test execution error:', err);
    process.exit(1);
  });
}

module.exports = { runPageTests };
