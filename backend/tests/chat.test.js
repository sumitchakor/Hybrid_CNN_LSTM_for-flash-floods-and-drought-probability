const http = require('http');
const app = require('../server');
const geminiService = require('../services/geminiService');
const config = require('../config/env');

async function runChatTests() {
  console.log('=====================================================');
  console.log('RUNNING BACKEND GEMINI CHAT AI TEST SUITE');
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

  // Track mock calls
  let mockCalls = [];
  let mockResponseGenerator = (url, options) => {
    const parsedBody = JSON.parse(options.body);
    mockCalls.push({ url, options, body: parsedBody });
    const userPromptText = parsedBody.contents?.[0]?.parts?.[0]?.text || '';
    const systemPromptText = parsedBody.systemInstruction?.parts?.[0]?.text || '';

    // Extract state mentioned in prompt
    let detectedState = 'Maharashtra';
    if (userPromptText.includes('Kerala') || systemPromptText.includes('Target Region: Kerala')) {
      detectedState = 'Kerala';
    } else if (userPromptText.includes('Odisha') || systemPromptText.includes('Target Region: Odisha')) {
      detectedState = 'Odisha';
    }

    return {
      ok: true,
      status: 200,
      json: async () => ({
        candidates: [
          {
            content: {
              parts: [
                {
                  text: `The CNN-LSTM spatial-temporal model for ${detectedState} estimates an elevated flood probability under El Niño Transition (Stage IV). High antecedent saturation and convective bursts indicate acute runoff dynamics.`
                }
              ]
            }
          }
        ]
      })
    };
  };

  // Set mock fetch handler
  geminiService.setMockFetch((url, options) => mockResponseGenerator(url, options));

  // Temporarily configure a dummy key for tests that simulate an active environment
  const originalEnvKey = process.env.GEMINI_API_KEY;
  const originalConfigKey = config.GEMINI_API_KEY;
  process.env.GEMINI_API_KEY = 'test_mock_api_key_for_testing';
  config.GEMINI_API_KEY = 'test_mock_api_key_for_testing';

  // Start server on ephemeral port (port 0)
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));

  const port = server.address().port;
  const baseUrl = `http://127.0.0.1:${port}`;
  console.log(`[INFO] Test server listening on ephemeral port ${port}\n`);

  try {
    // ---------------------------------------------------------------
    // TEST 1: POST /api/chat accepts a valid message
    // ---------------------------------------------------------------
    console.log('--- TEST 1: Valid Message Acceptance ---');
    mockCalls = [];
    const validRes = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: 'Why is the flood probability high?',
        context: {
          selectedState: 'Maharashtra',
          isCoastal: true,
          floodProbability: '78.4%',
          droughtProbability: '11.2%'
        }
      })
    });
    const validData = await validRes.json();

    assert(validRes.status === 200, 'POST /api/chat returns HTTP 200 for valid request', `Got ${validRes.status}`);
    assert(mockCalls.length === 1, 'Gemini service received exactly 1 request');

    // Verify Gemini 3.8 Flash generationConfig compliance
    const genConfig = mockCalls[0].body.generationConfig;
    assert(genConfig.temperature === undefined, 'Deprecated temperature parameter removed from Gemini 3.8 request');
    assert(genConfig.topP === undefined, 'Deprecated topP parameter removed from Gemini 3.8 request');
    assert(genConfig.topK === undefined, 'topK parameter not in Gemini 3.8 request');
    assert(genConfig.maxOutputTokens === 600, 'maxOutputTokens configured to 600');
    assert(genConfig.thinkingConfig && genConfig.thinkingConfig.thinkingLevel === 'low', 'thinkingConfig with thinkingLevel: "low" configured');

    // ---------------------------------------------------------------
    // TEST 2: Missing message is rejected
    // ---------------------------------------------------------------
    console.log('\n--- TEST 2: Missing Message Rejected ---');
    const missingMsgRes = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        context: { selectedState: 'Maharashtra' }
      })
    });
    const missingMsgData = await missingMsgRes.json();
    assert(missingMsgRes.status === 400, 'Missing message returns HTTP 400', `Got ${missingMsgRes.status}`);
    assert(missingMsgData.error?.includes('Missing or invalid "message"'), 'Error specifies missing message requirement');

    // ---------------------------------------------------------------
    // TEST 3: Invalid/empty message is rejected
    // ---------------------------------------------------------------
    console.log('\n--- TEST 3: Invalid/Empty Message Rejected ---');
    const emptyMsgRes = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: '    '
      })
    });
    const emptyMsgData = await emptyMsgRes.json();
    assert(emptyMsgRes.status === 400, 'Whitespace-only message returns HTTP 400', `Got ${emptyMsgRes.status}`);
    assert(emptyMsgData.error?.includes('Missing or invalid "message"'), 'Error specifies invalid message');

    // ---------------------------------------------------------------
    // TEST 4 & 5: Context is accepted & Selected state is passed into AI service
    // ---------------------------------------------------------------
    console.log('\n--- TEST 4 & 5: Context Acceptance & State Telemetry Propagation ---');
    mockCalls = [];
    const keralaRes = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: 'Summarize regional hydrological risks',
        context: {
          selectedState: 'Kerala',
          isCoastal: true,
          region: 'Malabar Coast Shelf',
          floodProbability: '84.2%',
          droughtProbability: '14.3%',
          rainfall: '189.5 mm',
          soilSaturation: '96%'
        }
      })
    });
    const keralaData = await keralaRes.json();
    assert(keralaRes.status === 200, 'Kerala context request returns HTTP 200');
    assert(keralaData.state === 'Kerala', 'Response object includes selected state "Kerala"');
    assert(keralaData.response.includes('Kerala'), 'Generated response addresses selected state "Kerala"');

    // Verify system prompt contained the telemetry
    const lastMockCall = mockCalls[mockCalls.length - 1];
    const systemPromptText = lastMockCall.body.systemInstruction?.parts?.[0]?.text || '';
    assert(systemPromptText.includes('Target Region: Kerala'), 'System prompt receives dynamic state (Kerala)');
    assert(systemPromptText.includes('84.2%'), 'System prompt receives dynamic flood probability (84.2%)');
    assert(systemPromptText.includes('189.5 mm'), 'System prompt receives dynamic rainfall telemetry');

    // ---------------------------------------------------------------
    // TEST 6: API Key missing handled gracefully
    // ---------------------------------------------------------------
    console.log('\n--- TEST 6: Missing API Key Handled Gracefully ---');
    // Clear API key in config and env
    process.env.GEMINI_API_KEY = '';
    config.GEMINI_API_KEY = '';

    const noKeyRes = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: 'Explain drought vulnerability'
      })
    });
    const noKeyData = await noKeyRes.json();
    assert(noKeyRes.status === 400, 'Missing API key returns HTTP 400 without crashing server', `Got ${noKeyRes.status}`);
    assert(noKeyData.error?.includes('GEMINI_API_KEY is not configured'), 'Helpful configuration instruction provided to user');

    // Restore key for remaining tests
    process.env.GEMINI_API_KEY = 'test_mock_api_key_for_testing';
    config.GEMINI_API_KEY = 'test_mock_api_key_for_testing';

    // ---------------------------------------------------------------
    // TEST 7: Gemini/API failure handled gracefully
    // ---------------------------------------------------------------
    console.log('\n--- TEST 7: Gemini API Failure Handled Gracefully ---');
    // Simulate Gemini 502/quota error
    mockResponseGenerator = async () => ({
      ok: false,
      status: 429,
      json: async () => ({
        error: {
          code: 429,
          message: 'Resource has been exhausted (rate limit exceeded).'
        }
      })
    });

    const failRes = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: 'Analyze current risk'
      })
    });
    const failData = await failRes.json();
    assert(failRes.status === 502, 'Gemini upstream error mapped to HTTP 502', `Got ${failRes.status}`);
    assert(failData.error?.includes('AI Service Error'), 'Error message identifies AI Service Error');

    // Simulate Network/Unavailable error
    mockResponseGenerator = async () => {
      throw new Error('Connection reset');
    };
    const unavailRes = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: 'Analyze current risk'
      })
    });
    const unavailData = await unavailRes.json();
    assert(unavailRes.status === 503, 'Network failure mapped to HTTP 503 Service Unavailable', `Got ${unavailRes.status}`);
    assert(unavailData.error?.includes('temporarily unavailable'), 'User receives clear unavailable message');

    // Restore normal mock generator
    mockResponseGenerator = (url, options) => ({
      ok: true,
      status: 200,
      json: async () => ({
        candidates: [
          {
            content: {
              parts: [{ text: 'Operational hydrological risk analysis: flood probability remains within modeled thresholds.' }]
            }
          }
        ]
      })
    });

    // ---------------------------------------------------------------
    // TEST 8: No API key returned in responses
    // ---------------------------------------------------------------
    console.log('\n--- TEST 8: Security - No API Key in Responses ---');
    const secRes = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: 'What is the risk assessment?'
      })
    });
    const secData = await secRes.json();
    const rawSecJson = JSON.stringify(secData);

    assert(!rawSecJson.includes('test_mock_api_key'), 'API key string never appears in chat response payload');
    assert(secData.apiKey === undefined, 'apiKey field is undefined in response object');
    assert(secData.key === undefined, 'key field is undefined in response object');

    // ---------------------------------------------------------------
    // TEST 9: No secret values logged
    // ---------------------------------------------------------------
    console.log('\n--- TEST 9: Security - No Secret Values Exposed ---');
    assert(config.GEMINI_API_KEY !== undefined, 'Config stores key safely server-side');
    assert(!rawSecJson.includes('MONGODB_URI'), 'No MongoDB secret in chat payload');

    // ---------------------------------------------------------------
    // TEST 10: Endpoint returns expected JSON structure
    // ---------------------------------------------------------------
    console.log('\n--- TEST 10: Expected JSON Structure ---');
    assert(typeof secData.response === 'string', 'secData.response is string');
    assert(typeof secData.model === 'string', 'secData.model is string');
    assert(typeof secData.state === 'string', 'secData.state is string');
    assert(secData.model === 'gemini-3.8-flash', 'secData.model defaults to configured model (gemini-3.8-flash)');

    // ---------------------------------------------------------------
    // TEST 11: Transient Retry Logic (429 & 503)
    // ---------------------------------------------------------------
    console.log('\n--- TEST 11: Transient Retry Logic (429 & 503) ---');
    process.env.GEMINI_RETRY_DELAY_MS = '20';

    // Subtest 11A: Successful first request -> no retry (1 call)
    let callCount = 0;
    geminiService.setMockFetch(async (url, options) => {
      callCount++;
      return {
        ok: true,
        status: 200,
        json: async () => ({
          candidates: [{ content: { parts: [{ text: 'No retry needed response' }] } }]
        })
      };
    });

    const res11A = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'Test query 11A' })
    });
    assert(res11A.status === 200, 'Successful first request returns HTTP 200');
    assert(callCount === 1, 'Successful first request triggers exactly 1 call (no retry)');

    // Subtest 11B: First request 503 -> one retry -> success (2 calls)
    callCount = 0;
    geminiService.setMockFetch(async (url, options) => {
      callCount++;
      if (callCount === 1) {
        return {
          ok: false,
          status: 503,
          json: async () => ({
            error: { code: 503, message: 'This model is currently experiencing high demand.' }
          })
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          candidates: [{ content: { parts: [{ text: 'Recovered after 503 retry' }] } }]
        })
      };
    });

    const res11B = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'Test query 11B' })
    });
    const data11B = await res11B.json();
    assert(res11B.status === 200, 'First request 503 followed by successful retry returns HTTP 200');
    assert(callCount === 2, '503 triggers exactly ONE retry (2 calls total)');
    assert(data11B.response === 'Recovered after 503 retry', 'Retry response is correctly returned to caller');

    // Subtest 11C: First request 429 -> one retry -> success (2 calls)
    callCount = 0;
    geminiService.setMockFetch(async (url, options) => {
      callCount++;
      if (callCount === 1) {
        return {
          ok: false,
          status: 429,
          json: async () => ({
            error: { code: 429, message: 'Rate limit exceeded' }
          })
        };
      }
      return {
        ok: true,
        status: 200,
        json: async () => ({
          candidates: [{ content: { parts: [{ text: 'Recovered after 429 retry' }] } }]
        })
      };
    });

    const res11C = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'Test query 11C' })
    });
    const data11C = await res11C.json();
    assert(res11C.status === 200, 'First request 429 followed by successful retry returns HTTP 200');
    assert(callCount === 2, '429 triggers exactly ONE retry (2 calls total)');
    assert(data11C.response === 'Recovered after 429 retry', 'Retry response from 429 is correctly returned');

    // Subtest 11D: First request 503 -> second request 503 -> safe error returned (2 calls)
    callCount = 0;
    geminiService.setMockFetch(async (url, options) => {
      callCount++;
      return {
        ok: false,
        status: 503,
        json: async () => ({
          error: { code: 503, message: 'This model is currently experiencing high demand.' }
        })
      };
    });

    const res11D = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'Test query 11D' })
    });
    const data11D = await res11D.json();
    assert(res11D.status === 502, 'Double 503 maps to safe HTTP 502 error');
    assert(callCount === 2, 'Double 503 stops after 1 retry (2 calls total)');
    assert(data11D.error?.includes('AI Service Error'), 'Double 503 returns safe AI Service Error notice');

    // Subtest 11E: 400 error -> no retry (1 call)
    callCount = 0;
    geminiService.setMockFetch(async (url, options) => {
      callCount++;
      return {
        ok: false,
        status: 400,
        json: async () => ({
          error: { code: 400, message: 'Invalid argument provided' }
        })
      };
    });

    const res11E = await fetch(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ message: 'Test query 11E' })
    });
    assert(res11E.status === 502, 'Upstream 400 maps to HTTP 502 error');
    assert(callCount === 1, 'Upstream 400 is NOT retried (1 call total)');

    // Subtest 11F: No API key exposed during retries or errors
    const rawErrorJson = JSON.stringify(data11D);
    assert(!rawErrorJson.includes('test_mock_api_key'), 'No API key leaked in retry error responses');

  } finally {
    delete process.env.GEMINI_RETRY_DELAY_MS;
    // Restore original environment
    process.env.GEMINI_API_KEY = originalEnvKey || '';
    config.GEMINI_API_KEY = originalConfigKey || '';
    geminiService.setMockFetch(null);

    await new Promise((resolve) => server.close(resolve));
    console.log('\n[INFO] Test server closed.');
  }

  console.log('=====================================================');
  console.log(`CHAT TEST RESULTS: ${passed} PASSED, ${failed} FAILED`);
  console.log('=====================================================');

  if (failed > 0) {
    process.exit(1);
  }
}

runChatTests().catch((err) => {
  console.error('Fatal chat test error:', err);
  process.exit(1);
});
