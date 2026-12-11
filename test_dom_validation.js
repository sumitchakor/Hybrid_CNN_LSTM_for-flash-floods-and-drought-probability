const fs = require('fs');
const path = require('path');
const { JSDOM } = require('jsdom');

async function runDOMTests() {
  console.log('=====================================================');
  console.log('STARTING AUTOMATED DOM & EVENT VALIDATION SUITE');
  console.log('=====================================================');

  const htmlPath = path.join(__dirname, 'code.html');
  const htmlContent = fs.readFileSync(htmlPath, 'utf8');

  // Set up mock fetch for JSDOM window
  let lastChatRequest = null;
  const mockFetch = async (url, options) => {
    if (url.includes('/api/chat')) {
      lastChatRequest = {
        url,
        method: options.method,
        body: JSON.parse(options.body)
      };

      // If simulated query contains 'trigger-error', simulate server error
      if (lastChatRequest.body.message.includes('trigger-error')) {
        return {
          ok: false,
          status: 400,
          json: async () => ({
            error: 'GEMINI_API_KEY is not configured on the server. Please copy .env.example to .env...'
          })
        };
      }

      // Default successful AI response
      return {
        ok: true,
        status: 200,
        json: async () => ({
          response: `The CNN-LSTM model estimates an elevated flood probability for ${lastChatRequest.body.context.selectedState}. Antecedent precipitation (${lastChatRequest.body.context.rainfall}) and root-zone soil saturation (${lastChatRequest.body.context.soilSaturation}) indicate heightened surface runoff potential under El Niño transition conditions. Note: this represents probabilistic risk assessment, not absolute certainty.`,
          model: 'gemini-1.5-flash',
          state: lastChatRequest.body.context.selectedState
        })
      };
    }
    return { ok: true, json: async () => ({}) };
  };

  const dom = new JSDOM(htmlContent, {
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

  // Let scripts finish initial evaluation
  await new Promise(r => setTimeout(r, 200));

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

  console.log('\n--- 1. INITIAL LOAD VERIFICATION ---');
  const viewOverview = document.getElementById('view-overview');
  const viewRiskMap = document.getElementById('view-risk-map');
  assert(viewOverview && !viewOverview.classList.contains('hidden'), 'Overview view is active on load');
  assert(viewRiskMap && viewRiskMap.classList.contains('hidden'), 'Risk Map view is hidden on initial load');

  const initialTitle = document.getElementById('header-page-title');
  assert(initialTitle && initialTitle.textContent.includes('Coastal India Climate Risk'), 'Header title shows Overview title');

  console.log('\n--- 2. RISK MAP ROUTING & NAVIGATION ---');
  // Click on the actual Risk Map nav link
  const navRiskMap = document.getElementById('nav-link-risk-map');
  assert(navRiskMap !== null, 'Sidebar contains #nav-link-risk-map');
  navRiskMap.click();
  await new Promise(r => setTimeout(r, 50));

  assert(!viewRiskMap.classList.contains('hidden'), 'Risk Map view is now VISIBLE after #risk-map navigation');
  assert(viewOverview.classList.contains('hidden'), 'Overview view is now HIDDEN after switching to #risk-map');
  assert(initialTitle.textContent.includes('National & Coastal GIS Risk Workspace'), 'Header updates to Risk Map title');
  assert(navRiskMap.className.includes('bg-primary-container'), 'Risk Map sidebar nav item is highlighted active');

  console.log('\n--- 3. RISK MAP VECTOR GIS STRUCTURE ---');
  const riskSvg = document.getElementById('risk-india-gis-svg');
  assert(riskSvg !== null, 'Dedicated full-India GIS SVG exists in DOM (#risk-india-gis-svg)');

  const riskPanGroup = document.getElementById('risk-map-pan-zoom-group');
  assert(riskPanGroup !== null, 'Risk Map pan/zoom group exists (#risk-map-pan-zoom-group)');

  const statePaths = document.querySelectorAll('#risk-state-paths-container path.state-click-target');
  assert(statePaths.length >= 35, `All states & UTs rendered in Risk Map (${statePaths.length} boundary paths found)`);

  const stateLabels = document.querySelectorAll('#risk-state-labels-container text');
  assert(stateLabels.length >= 25, `State labels rendered in Risk Map (${stateLabels.length} labels found)`);

  console.log('\n--- 4. RISK MAP PAN & ZOOM CONTROLS ---');
  const zoomInBtn = document.getElementById('risk-zoom-in');
  const zoomOutBtn = document.getElementById('risk-zoom-out');
  const zoomResetBtn = document.getElementById('risk-zoom-reset');

  assert(zoomInBtn && zoomOutBtn && zoomResetBtn, 'Risk Map has Zoom In, Zoom Out, and Fit/Reset buttons');

  zoomInBtn.click();
  const zoomedTransform = riskPanGroup.getAttribute('transform') || '';
  assert(zoomedTransform.includes('1.2'), `Clicking Zoom In applies zoom scale transform (${zoomedTransform})`);

  zoomResetBtn.click();
  const resetTransform = riskPanGroup.getAttribute('transform') || '';
  assert(resetTransform.includes('scale(1)'), `Clicking Reset/Fit India restores scale(1) (${resetTransform})`);

  console.log('\n--- 5. RISK MAP LAYER TOGGLE CONTROLS ---');
  const btnOverview = document.getElementById('risk-btn-layer-overview');
  const btnFlood = document.getElementById('risk-btn-layer-flood');
  const btnDrought = document.getElementById('risk-btn-layer-drought');
  const btnCombined = document.getElementById('risk-btn-layer-combined');
  const legendTitle = document.getElementById('risk-legend-title');

  assert(btnOverview && btnFlood && btnDrought && btnCombined, 'All 4 Risk Map layer buttons are present');

  // Test Flood Layer
  btnFlood.click();
  assert(legendTitle.textContent.includes('Flood Probability'), 'Clicking Flood Probability updates legend title');
  const mhPath = document.getElementById('risk-state-path-maharashtra');
  const mhFloodFill = mhPath ? mhPath.getAttribute('fill') : '';
  assert(mhFloodFill === '#2563eb' || mhFloodFill === '#1e40af', `Maharashtra flood fill is blue for 78.4% (${mhFloodFill})`);

  // Test Drought Layer
  btnDrought.click();
  assert(legendTitle.textContent.includes('Drought Probability'), 'Clicking Drought Probability updates legend title');
  const mhDroughtFill = mhPath ? mhPath.getAttribute('fill') : '';
  assert(mhDroughtFill === '#fff7ed' || mhDroughtFill === '#fef3c7', `Maharashtra drought fill is light amber for 11.2% (${mhDroughtFill})`);

  // Test Combined Layer
  btnCombined.click();
  assert(legendTitle.textContent.includes('Combined Risk Index'), 'Clicking Combined Risk updates legend title');

  // Test Overview Layer Reset
  btnOverview.click();
  assert(legendTitle.textContent.includes('Overview'), 'Clicking Overview restores pastel layer title');

  console.log('\n--- 6. RISK MAP STATE SELECTION & INSPECTOR ---');
  const keralaPath = document.getElementById('risk-state-path-kerala');
  assert(keralaPath !== null, 'Kerala state path exists in Risk Map');

  keralaPath.dispatchEvent(new window.MouseEvent('click', { bubbles: true }));
  await new Promise(r => setTimeout(r, 50));

  const riskStateName = document.getElementById('risk-state-name');
  const riskStateFlood = document.getElementById('risk-state-flood');
  const riskStateDrought = document.getElementById('risk-state-drought');
  const riskStateType = document.getElementById('risk-state-type');

  assert(riskStateName && riskStateName.textContent === 'Kerala', `Risk Map inspector updates state name to Kerala (${riskStateName?.textContent})`);
  assert(riskStateFlood && riskStateFlood.textContent === '84.2%', `Risk Map inspector updates flood probability to 84.2% (${riskStateFlood?.textContent})`);
  assert(riskStateDrought && riskStateDrought.textContent === '14.3%', `Risk Map inspector updates drought probability to 14.3% (${riskStateDrought?.textContent})`);
  assert(riskStateType && riskStateType.textContent.includes('Coastal State'), 'Kerala is correctly designated as Coastal State');

  console.log('\n--- 7. REGIONAL FILTER BUTTONS ---');
  const filterEast = document.querySelector('.risk-filter-btn[data-filter="east-coast"]');
  assert(filterEast !== null, 'Eastern Coast filter button exists');

  filterEast.click();
  const odishaPath = document.getElementById('risk-state-path-odisha');
  assert(odishaPath && odishaPath.style.opacity === '1', 'Clicking Eastern Coast filter keeps Eastern coastal state (Odisha) visible with opacity 1');
  const gujaratPath = document.getElementById('risk-state-path-gujarat');
  assert(gujaratPath && gujaratPath.style.opacity === '0.2', 'Clicking Eastern Coast filter dims Western coastal state (Gujarat) to opacity 0.2');

  console.log('\n--- 8. CLIMATE RISK ASSISTANT & REAL GEMINI BACKEND FLOW ---');
  // Switch back to Overview
  const navOverview = document.getElementById('nav-link-overview');
  navOverview.click();
  await new Promise(r => setTimeout(r, 50));

  const assistantPanel = document.getElementById('assistant-panel');
  const triggerAiBtn = document.getElementById('btn-trigger-climate-ai');
  const chatInput = document.getElementById('chat-user-input');
  const sendBtn = document.getElementById('btn-chat-send');
  const userMsgBubble = document.getElementById('chat-latest-user-msg');
  const aiResponseBubble = document.getElementById('chat-ai-response-body');
  const chips = document.querySelectorAll('.ai-chip');

  assert(assistantPanel !== null, 'Assistant panel exists (#assistant-panel)');
  assert(triggerAiBtn !== null, 'Primary "Ask Climate AI" button exists');
  assert(chatInput !== null, 'Chat user input field exists');
  assert(sendBtn !== null, 'Chat send button exists');
  assert(chips.length === 5, `All 5 question chips exist (${chips.length} chips found)`);

  // Test Quick Question Chip click
  console.log('\nSubtest 8A: Quick Question Chip Click');
  const testChip = Array.from(chips).find(c => c.textContent.includes('Why is the flood probability high?'));
  assert(testChip !== undefined, 'Target quick-question chip "Why is the flood probability high?" exists');

  lastChatRequest = null;
  testChip.click();

  // Check that thinking state is rendered immediately and input disabled
  assert(chatInput.disabled === true, 'Chat input is disabled while request is in-flight');
  assert(sendBtn.disabled === true, 'Send button is disabled while request is in-flight');
  assert(aiResponseBubble.innerHTML.includes('Analyzing'), 'Thinking indicator is displayed while request is processing');

  // Await async fetch to complete
  await new Promise(r => setTimeout(r, 100));

  assert(lastChatRequest !== null, 'Backend API request was dispatched to /api/chat');
  assert(lastChatRequest.body.message === 'Why is the flood probability high?', 'Dispatched user message matches chip text');
  assert(lastChatRequest.body.context.selectedState === 'Kerala', `Dispatched context includes currently selected state (${lastChatRequest.body.context.selectedState})`);
  assert(lastChatRequest.body.context.floodProbability === '84.2%', `Dispatched context includes Kerala flood probability (${lastChatRequest.body.context.floodProbability})`);
  assert(lastChatRequest.body.context.droughtProbability === '14.3%', `Dispatched context includes Kerala drought probability (${lastChatRequest.body.context.droughtProbability})`);
  assert(lastChatRequest.body.context.climatePhase === 'El Niño Transition (Stage IV)', 'Dispatched context includes Pacific climate phase');

  assert(userMsgBubble.textContent === 'Why is the flood probability high?', 'User message bubble updated');
  assert(aiResponseBubble.textContent.includes('The CNN-LSTM model estimates an elevated flood probability'), 'AI response rendered in response bubble');
  assert(chatInput.disabled === false, 'Chat input is re-enabled after response arrives');
  assert(sendBtn.disabled === false, 'Send button is re-enabled after response arrives');

  console.log('\nSubtest 8B: Direct Text Input & Send');
  chatInput.value = 'What environmental conditions are being considered?';
  lastChatRequest = null;
  sendBtn.click();
  await new Promise(r => setTimeout(r, 100));

  assert(lastChatRequest !== null && lastChatRequest.body.message === 'What environmental conditions are being considered?', 'Direct input sent successfully via Send button');

  console.log('\nSubtest 8C: Error Handling & Fallback');
  chatInput.value = 'trigger-error simulation';
  sendBtn.click();
  await new Promise(r => setTimeout(r, 100));

  assert(aiResponseBubble.innerHTML.includes('Backend Notice:'), 'API error/missing key notice is gracefully rendered without breaking UI');
  assert(aiResponseBubble.textContent.includes('GEMINI_API_KEY is not configured'), 'Helpful configuration instruction shown to user');

  console.log('\n=====================================================');
  console.log(`TEST RESULTS SUMMARY: ${passed} PASSED, ${failed} FAILED`);
  console.log('=====================================================');

  if (failed > 0) {
    process.exit(1);
  }
}

runDOMTests().catch(err => {
  console.error('Fatal test error:', err);
  process.exit(1);
});
