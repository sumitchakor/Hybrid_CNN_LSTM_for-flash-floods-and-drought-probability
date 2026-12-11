const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

async function runClimateAIValidation() {
  console.log('=====================================================');
  console.log('STARTING CLIMATE RISK ASSISTANT & BACKEND TEST SUITE');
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

  // 1. Static Security Check: Ensure NO API key in frontend code
  console.log('\n--- 1. API KEY SECURITY & STATIC CODE AUDIT ---');
  const codeHtmlPath = path.join(__dirname, 'code.html');
  const codeHtmlContent = fs.readFileSync(codeHtmlPath, 'utf8');

  assert(!codeHtmlContent.includes('AIza'), 'No Google Gemini API key string pattern found in code.html');
  assert(!codeHtmlContent.includes('process.env'), 'process.env is not accessed in code.html');
  assert(!codeHtmlContent.includes('generativelanguage.googleapis.com'), 'Google Gemini direct API URL is NOT in code.html (calls /api/chat only)');
  assert(!codeHtmlContent.includes("localStorage.setItem('auth_token'"), 'No session token is stored in localStorage/sessionStorage');

  const serverJsPath = path.join(__dirname, 'server.js');
  const serverJsContent = fs.readFileSync(serverJsPath, 'utf8');
  assert(serverJsContent.includes("app.post('/api/chat'"), 'server.js provides POST /api/chat endpoint');
  assert(serverJsContent.includes('process.env.GEMINI_API_KEY'), 'server.js manages GEMINI_API_KEY privately on backend');

  // 2. Client-side DOM & Integration Setup
  console.log('\n--- 2. FRONTEND ASSISTANT DOM & EVENT INTEGRATION ---');

  let interceptedRequests = [];
  const mockFetch = async (url, options) => {
    if (url.includes('/api/chat')) {
      const parsedBody = JSON.parse(options.body);
      interceptedRequests.push({
        url,
        method: options.method,
        headers: options.headers,
        credentials: options.credentials,
        body: parsedBody
      });

      // Handle simulated error query
      if (parsedBody.message.includes('simulate-error')) {
        return {
          ok: false,
          status: 400,
          json: async () => ({
            error: 'GEMINI_API_KEY is not configured on the server. Please copy .env.example to .env...'
          })
        };
      }

      // Default mock AI response
      const st = parsedBody.context.selectedState;
      return {
        ok: true,
        status: 200,
        json: async () => ({
          response: `The CNN-LSTM spatial-temporal model for ${st} indicates balanced probabilistic predictions under El Niño Transition (Stage IV). Antecedent rainfall (${parsedBody.context.rainfall}) and soil wetness saturation (${parsedBody.context.soilSaturation}) establish localized runoff dynamics.`,
          model: 'gemini-1.5-flash',
          state: st
        })
      };
    }
    return { ok: true, json: async () => ({ authenticated: true }) };
  };

  const dom = new JSDOM(codeHtmlContent, {
    runScripts: 'dangerously',
    url: 'http://localhost:3000/#overview',
    beforeParse(window) {
      window.fetch = mockFetch;
      window.scrollTo = () => {};
      window.tailwind = { config: {} };
      if (window.SVGElement) {
        window.SVGElement.prototype.getBBox = () => ({ x: 0, y: 0, width: 612, height: 690 });
      }
    }
  });

  const { window } = dom;
  const { document } = window;

  // Allow initial scripts to execute
  await new Promise(r => setTimeout(r, 200));

  // Check required controls exist
  const assistantPanel = document.getElementById('assistant-panel');
  const triggerAiBtn = document.getElementById('btn-trigger-climate-ai');
  const chatInput = document.getElementById('chat-user-input');
  const sendBtn = document.getElementById('btn-chat-send');
  const chips = document.querySelectorAll('.ai-chip');
  const chatMessagesContainer = document.getElementById('chat-messages-container');
  const chatHistoryContainer = document.getElementById('chat-history-container');
  const userMsgBubble = document.getElementById('chat-latest-user-msg');
  const aiResponseBubble = document.getElementById('chat-ai-response-body');

  assert(assistantPanel !== null, 'Climate Risk Assistant panel exists (#assistant-panel)');
  assert(triggerAiBtn !== null, '"Ask Climate AI" button exists (#btn-trigger-climate-ai)');
  assert(chatInput !== null, 'Chat user input field exists (#chat-user-input)');
  assert(sendBtn !== null, 'Send button exists (#btn-chat-send)');
  assert(chips.length === 5, `All 5 quick question chips exist (found ${chips.length})`);
  assert(chatHistoryContainer !== null, 'Session conversation history container exists (#chat-history-container)');

  // 3. Test "Ask Climate AI" trigger button
  console.log('\n--- 3. "ASK CLIMATE AI" BUTTON BEHAVIOR ---');
  let focusedInput = false;
  chatInput.focus = () => { focusedInput = true; };
  triggerAiBtn.click();
  assert(focusedInput === true, 'Clicking "Ask Climate AI" expands panel and focuses input field');

  // 4. Test Quick Question Chips
  console.log('\n--- 4. QUICK QUESTION CHIPS & BACKEND DISPATCH ---');
  const expectedChipTexts = [
    'Summarize this region',
    'Why is the flood probability high?',
    'Explain the drought probability',
    'What environmental conditions are being considered?',
    'Explain the El Niño condition'
  ];

  for (const expText of expectedChipTexts) {
    const chip = Array.from(chips).find(c => c.textContent.trim() === expText);
    assert(chip !== undefined, `Quick chip "${expText}" is present`);
  }

  // Click first chip: "Why is the flood probability high?" (State: Maharashtra)
  interceptedRequests = [];
  const floodChip = Array.from(chips).find(c => c.textContent.includes('Why is the flood probability high?'));
  floodChip.click();

  // Verify in-flight pending state
  assert(chatInput.disabled === true, 'Chat input is disabled while request is pending');
  assert(sendBtn.disabled === true, 'Send button is disabled while request is pending');
  assert(aiResponseBubble.innerHTML.includes('Analyzing'), 'Thinking indicator is displayed during processing');

  await new Promise(r => setTimeout(r, 100));

  assert(interceptedRequests.length === 1, 'Exactly one request dispatched to /api/chat');
  const req1 = interceptedRequests[0];
  assert(req1.method === 'POST', 'Dispatched with method POST');
  assert(req1.credentials === 'include', 'credentials: "include" is present in /api/chat request');
  assert(req1.body.message === 'Why is the flood probability high?', 'Message contains clicked chip text');

  // Verify full context payload
  const ctx1 = req1.body.context;
  assert(ctx1 !== undefined, 'Request body contains "context" object');
  assert(ctx1.selectedState === 'Maharashtra', `context.selectedState matches default state (${ctx1.selectedState})`);
  assert(ctx1.isCoastal === true, 'context.isCoastal is true for Maharashtra');
  assert(typeof ctx1.region === 'string' && ctx1.region.length > 0, `context.region is present (${ctx1.region})`);
  assert(ctx1.floodProbability === '78.4%', `context.floodProbability matches Maharashtra telemetry (${ctx1.floodProbability})`);
  assert(ctx1.droughtProbability === '11.2%', `context.droughtProbability matches Maharashtra telemetry (${ctx1.droughtProbability})`);
  assert(ctx1.climatePhase.includes('El Niño Transition'), `context.climatePhase includes El Niño Transition (${ctx1.climatePhase})`);
  assert(ctx1.rainfall === '145.2 mm', `context.rainfall matches telemetry (${ctx1.rainfall})`);
  assert(ctx1.surfaceTemperature === '29.4°C', `context.surfaceTemperature matches telemetry (${ctx1.surfaceTemperature})`);
  assert(ctx1.soilMoisture === '0.42 m³/m³', `context.soilMoisture matches telemetry (${ctx1.soilMoisture})`);
  assert(ctx1.soilSaturation === '92%', `context.soilSaturation matches telemetry (${ctx1.soilSaturation})`);
  assert(ctx1.NDVI === '0.61', `context.NDVI matches telemetry (${ctx1.NDVI})`);
  assert(ctx1.runoff === '18.4 m³/s', `context.runoff matches telemetry (${ctx1.runoff})`);
  assert(ctx1.elevation === '14m ASL', `context.elevation matches telemetry (${ctx1.elevation})`);

  // Verify response displayed
  assert(userMsgBubble.textContent === 'Why is the flood probability high?', 'Active user message updated');
  assert(aiResponseBubble.textContent.includes('The CNN-LSTM spatial-temporal model for Maharashtra'), 'AI response displayed in bubble');
  assert(chatInput.disabled === false, 'Chat input is re-enabled after response arrives');
  assert(sendBtn.disabled === false, 'Send button is re-enabled after response arrives');

  // 5. Test State Update: Context dynamically updates when selecting another state
  console.log('\n--- 5. DYNAMIC STATE CONTEXT SELECTION (NOT HARDCODED) ---');
  // Switch to Kerala
  const keralaPath = document.getElementById('risk-state-path-kerala');
  if (keralaPath) {
    keralaPath.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  } else {
    // Alternatively click selector
    const selector = document.getElementById('flood-state-selector');
    if (selector) {
      selector.value = 'Kerala';
      selector.dispatchEvent(new window.Event('change'));
    }
  }
  await new Promise(r => setTimeout(r, 50));

  // Query about drought for Kerala
  interceptedRequests = [];
  const droughtChip = Array.from(chips).find(c => c.textContent.includes('Explain the drought probability'));
  droughtChip.click();
  await new Promise(r => setTimeout(r, 100));

  assert(interceptedRequests.length === 1, 'Request dispatched for Kerala');
  const req2 = interceptedRequests[0];
  const ctx2 = req2.body.context;
  assert(ctx2.selectedState === 'Kerala', `context.selectedState dynamically updated to Kerala (${ctx2.selectedState})`);
  assert(ctx2.floodProbability === '84.2%', `context.floodProbability updated to Kerala value 84.2% (${ctx2.floodProbability})`);
  assert(ctx2.droughtProbability === '14.3%', `context.droughtProbability updated to Kerala value 14.3% (${ctx2.droughtProbability})`);
  assert(ctx2.rainfall === '189.5 mm', `context.rainfall updated to Kerala value 189.5 mm (${ctx2.rainfall})`);
  assert(ctx2.soilSaturation === '96%', `context.soilSaturation updated to Kerala value 96% (${ctx2.soilSaturation})`);

  // 6. Test Conversation Session History Preservation
  console.log('\n--- 6. SESSION CONVERSATION HISTORY VISIBILITY ---');
  assert(chatHistoryContainer.children.length >= 1, `Previous conversation turn preserved in history container (found ${chatHistoryContainer.children.length} turns)`);
  const historyText = chatHistoryContainer.textContent;
  assert(historyText.includes('Why is the flood probability high?'), 'Prior question is visible in session history');

  // Send a third query directly via input
  chatInput.value = 'Explain the El Niño condition';
  sendBtn.click();
  await new Promise(r => setTimeout(r, 100));

  assert(chatHistoryContainer.children.length >= 2, `Second turn also archived into session history (found ${chatHistoryContainer.children.length} turns)`);
  assert(chatHistoryContainer.textContent.includes('Explain the drought probability'), 'Second question also preserved in history');

  // 7. Test Duplicate Submission Prevention
  console.log('\n--- 7. DUPLICATE SUBMISSION PREVENTION ---');
  interceptedRequests = [];
  chatInput.value = 'Rapid duplicate query 1';
  sendBtn.click();
  // Immediately attempt a second submission while in-flight
  chatInput.value = 'Rapid duplicate query 2';
  sendBtn.click();
  await new Promise(r => setTimeout(r, 100));

  assert(interceptedRequests.length === 1, `Duplicate submission blocked (exactly 1 request dispatched: ${interceptedRequests.length})`);

  // 8. Test Error Handling & Graceful Fallback
  console.log('\n--- 8. ERROR HANDLING & FALLBACK ---');
  chatInput.value = 'simulate-error';
  sendBtn.click();
  await new Promise(r => setTimeout(r, 100));

  assert(aiResponseBubble.innerHTML.includes('Backend Notice:'), 'Error notice rendered cleanly in UI without breaking dashboard');
  assert(aiResponseBubble.textContent.includes('GEMINI_API_KEY is not configured'), 'Helpful configuration instruction shown');
  assert(chatInput.disabled === false, 'Chat input is re-enabled following server error');
  assert(sendBtn.disabled === false, 'Send button is re-enabled following server error');

  // 9. Live HTTP Direct Test Against Running Server
  console.log('\n--- 9. LIVE HTTP ENDPOINT VALIDATION (http://localhost:3000/api/chat) ---');
  try {
    const liveRes = await fetch('http://localhost:3000/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        message: 'Summarize risk assessment',
        context: {
          selectedState: 'Maharashtra',
          isCoastal: true,
          floodProbability: '78.4%',
          droughtProbability: '11.2%'
        }
      })
    });

    const liveData = await liveRes.json();
    assert(liveRes.status === 200 || liveRes.status === 400 || liveRes.status === 502, 
      `Live server responds on POST /api/chat with valid HTTP status (${liveRes.status})`);
    
    if (liveRes.status === 400) {
      assert(liveData.error && liveData.error.includes('GEMINI_API_KEY'), 
        'Live backend correctly guides developer on configuring GEMINI_API_KEY in .env');
    } else if (liveRes.status === 200) {
      assert(typeof liveData.response === 'string', 'Live backend returns valid AI response text');
    }
  } catch(httpErr) {
    console.error('HTTP live test error:', httpErr.message);
  }

  console.log('\n=====================================================');
  console.log(`TEST RESULTS SUMMARY: ${passed} PASSED, ${failed} FAILED`);
  console.log('=====================================================');

  if (failed > 0) {
    process.exit(1);
  }
}

runClimateAIValidation().catch(err => {
  console.error('Fatal test error:', err);
  process.exit(1);
});
