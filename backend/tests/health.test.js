const http = require('http');
const app = require('../server');

async function runHealthTest() {
  console.log('=====================================================');
  console.log('RUNNING BACKEND HEALTH TEST');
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

  // Start server on an ephemeral free port (port 0 avoids any port conflicts)
  const server = http.createServer(app);

  await new Promise((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });

  const port = server.address().port;
  console.log(`[INFO] Test server listening on ephemeral port ${port}`);

  try {
    const url = `http://127.0.0.1:${port}/api/health`;
    const response = await fetch(url);
    const body = await response.json();

    console.log(`[INFO] GET /api/health response:`, body);

    assert(response.status === 200, 'HTTP status is 200', `Got status ${response.status}`);
    assert(response.headers.get('content-type')?.includes('application/json'), 'Content-Type is JSON');
    assert(body.status === 'ok', 'Response body has status: "ok"', `Got ${body.status}`);
    assert(body.service === 'IN-COAST GIS Backend', 'Response body has service: "IN-COAST GIS Backend"', `Got ${body.service}`);

  } catch (err) {
    assert(false, 'Request completed successfully', err.message);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    console.log(`[INFO] Test server closed.`);
  }

  console.log('=====================================================');
  console.log(`RESULTS: ${passed} PASSED, ${failed} FAILED`);
  console.log('=====================================================');

  if (failed > 0) {
    process.exit(1);
  }
}

runHealthTest().catch((err) => {
  console.error('Fatal test error:', err);
  process.exit(1);
});
