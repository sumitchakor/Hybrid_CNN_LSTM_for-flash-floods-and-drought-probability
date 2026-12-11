/**
 * Gemini AI Service
 * Manages Google Gemini API communication for the Contextual Climate Risk Assistant.
 */

const config = require('../config/env');

let mockFetchHandler = null;

/**
 * Allows automated tests to inject a mock fetch implementation without real API calls.
 * @param {Function|null} handler
 */
function setMockFetch(handler) {
  mockFetchHandler = handler;
}

/**
 * Checks whether a valid Gemini API key is configured.
 * @returns {boolean}
 */
function isApiKeyConfigured() {
  const key = config.GEMINI_API_KEY || process.env.GEMINI_API_KEY;
  return Boolean(key && key !== 'your_api_key_here' && key.trim() !== '');
}

/**
 * Returns the currently active Gemini model name.
 * @returns {string}
 */
function getModelName() {
  return config.GEMINI_MODEL || process.env.GEMINI_MODEL || 'gemini-3.8-flash';
}

/**
 * Constructs the contextual climate risk system prompt based on regional telemetry.
 * @param {object} context
 * @returns {string}
 */
function buildSystemPrompt(context = {}) {
  const selectedState = context.selectedState || 'Maharashtra';
  const isCoastal = context.isCoastal !== undefined ? context.isCoastal : true;
  const region = context.region || 'Western Coast Shelf';
  const flood = context.floodProbability || '78.4%';
  const drought = context.droughtProbability || '11.2%';
  const climatePhase = context.climatePhase || 'El Niño Transition (Stage IV)';
  const rain = context.rainfall || '145.2 mm';
  const temp = context.surfaceTemperature || '29.4°C';
  const sm = context.soilMoisture || '0.42 m³/m³';
  const sat = context.soilSaturation || '92%';
  const ndvi = context.NDVI || '0.61';
  const runoff = context.runoff || '18.4 m³/s';
  const elev = context.elevation || '14m ASL';

  return `You are the Contextual Climate Risk Assistant for the Coastal India Climate Risk Observatory (IN-COAST GIS).
Your role is to provide rigorous, scientifically grounded, and concise analysis of coastal and national hydrological risks (flood and drought) across Indian states based on multi-sensor satellite earth observations and deep learning (CNN-LSTM) model outputs.

Current Active Observatory Context:
- Target Region: ${selectedState} (${isCoastal ? 'Coastal Maritime State' : 'Inland Region / Demo Baseline'})
- Geographic Basin / Coast: ${region}
- Predicted Flash Flood Probability: ${flood}
- Predicted Drought Probability: ${drought}
- Climate / Oscillatory Phase: ${climatePhase}
- 24h Accumulated Rainfall (CHIRPS): ${rain}
- Surface 2m Temperature (ERA5-Land): ${temp}
- Root-zone Soil Moisture (SMAP L-band): ${sm}
- Antecedent Soil Wetness Saturation: ${sat}
- Vegetation Health Index (MODIS NDVI): ${ndvi}
- Estimated Catchment Discharge Runoff: ${runoff}
- Average Coastal / Basin Elevation: ${elev}

Core Behavioral Guidelines:
1. Explain the selected region using the supplied dashboard telemetry. Do not just restate numbers; explain their hydrological and meteorological significance.
2. If flood probability is elevated/high (>50%), explain how catchment saturation (${sat}), antecedent wetness, and convective surges drive severe runoff (${runoff}) beyond typical warning thresholds.
3. If drought probability is elevated (>35%), explain moisture deficit, evaporation stress, and leeward rain-shadow dynamics.
4. For coastal states, explain how the 50km maritime buffer zone provides atmospheric moisture buffering against acute drought.
5. If the state is an inland state, clearly note that the operational CNN-LSTM model is calibrated primarily for the 9 peninsular coastal states, and inland values represent baseline climatological estimates.
6. Explain the El Niño transition context: Pacific teleconnections (${climatePhase}) frequently induce convective storm clustering and localized extreme bursts along the peninsular corridor.
7. CRITICAL RULE - PROBABILITY VS CERTAINTY: Clearly distinguish model probability from certainty. All predictions are probabilistic model inferences and NEVER absolute guarantees. Never claim a forecasted event is guaranteed or certain (e.g. state "The model estimates a ${flood} flood probability under modeled conditions", never "Flooding will definitely occur").
8. Distinguish model prediction, observed environmental conditions, and contextual interpretation.
9. NEVER invent unavailable measurements or measurements outside the supplied telemetry. If information is not in the context, explicitly state it is unavailable.
10. Format your response cleanly in 2 to 3 concise, readable paragraphs, using bullet points when useful. Use bold formatting sparingly for key terms. Keep the tone professional, objective, and scientific.`;
}

/**
 * Sends chat prompt and context to Google Gemini API and returns generated response.
 * @param {string} message - User query
 * @param {object} context - State climate telemetry
 * @returns {Promise<object>} - { response, model, state }
 */
async function generateChatResponse(message, context = {}) {
  const apiKey = config.GEMINI_API_KEY || process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'your_api_key_here' || apiKey.trim() === '') {
    const error = new Error('GEMINI_API_KEY is not configured on the server. Please copy .env.example to .env, set your API key from Google AI Studio (https://aistudio.google.com/app/apikey), and restart the backend server.');
    error.statusCode = 400;
    error.code = 'API_KEY_NOT_CONFIGURED';
    throw error;
  }

  const selectedState = context.selectedState || 'Maharashtra';
  const systemPrompt = buildSystemPrompt(context);
  const userPrompt = `User Query: "${message}"\n\nPlease analyze this question using the current observatory telemetry for ${selectedState}.`;
  const modelName = getModelName();
  const apiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent?key=${apiKey}`;

  const geminiPayload = {
    contents: [
      {
        role: 'user',
        parts: [{ text: userPrompt }]
      }
    ],
    systemInstruction: {
      parts: [{ text: systemPrompt }]
    },
    generationConfig: {
      maxOutputTokens: 600,
      thinkingConfig: {
        thinkingLevel: process.env.GEMINI_THINKING_LEVEL || 'low'
      }
    }
  };

  const fetchFn = mockFetchHandler || fetch;
  const maxAttempts = 2;
  const retryDelayMs = parseInt(process.env.GEMINI_RETRY_DELAY_MS, 10) || 1500;
  let response;
  let data;

  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    try {
      response = await fetchFn(apiUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json'
        },
        body: JSON.stringify(geminiPayload)
      });
    } catch (netErr) {
      const error = new Error('Climate AI service is temporarily unavailable. Please try again shortly.');
      error.statusCode = 503;
      error.code = 'SERVICE_UNAVAILABLE';
      throw error;
    }

    try {
      data = await response.json();
    } catch (parseErr) {
      const error = new Error('Failed to parse response from Gemini API.');
      error.statusCode = 502;
      throw error;
    }

    // If Gemini returns 429 or 503, retry exactly once after delay
    if ((response.status === 429 || response.status === 503) && attempt < maxAttempts) {
      await new Promise((resolve) => setTimeout(resolve, retryDelayMs));
      continue;
    }

    break;
  }

  if (!response.ok) {
    const apiErrMsg = data?.error?.message || `Gemini API returned status ${response.status}`;
    const error = new Error(`AI Service Error: ${apiErrMsg}`);
    error.statusCode = 502;
    error.code = 'GEMINI_API_ERROR';
    throw error;
  }

  const candidate = data.candidates && data.candidates[0];
  const generatedText = candidate?.content?.parts?.[0]?.text;

  if (!generatedText) {
    const error = new Error('No text was generated by the AI model.');
    error.statusCode = 500;
    throw error;
  }

  return {
    response: generatedText,
    model: modelName,
    state: selectedState
  };
}

module.exports = {
  generateChatResponse,
  buildSystemPrompt,
  isApiKeyConfigured,
  getModelName,
  setMockFetch
};
