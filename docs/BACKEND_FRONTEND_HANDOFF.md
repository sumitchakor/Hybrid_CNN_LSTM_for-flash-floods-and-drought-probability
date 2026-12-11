# Developer Handoff Guide: Backend & Frontend Platform

## Coastal India Climate Risk Observatory (IN-COAST GIS)

> **Target Audience:** ML Engineer / Data Scientist integrating the CNN-LSTM prediction model.  
> **Platform Scope:** Web application frontend (HTML5/SVG GIS/Tailwind), Node.js Express modular backend, MongoDB persistence, and Gemini AI assistant integration.  
> **ML Scope (Assigned to ML Engineer):** CNN-LSTM architecture, dataset preparation, training, evaluation, inference pipeline, and pushing real predictions to the backend.

---

## 1. Project Architecture Overview

```
                      +-----------------------------+
                      |   Friend's CNN-LSTM Model   |
                      |   Inference Pipeline (ML)   |
                      +--------------+--------------+
                                     |
                                     | POST /api/predictions (HTTP 201)
                                     v
+---------------------------------------------------------------------------------+
|                              BACKEND PLATFORM (Node.js)                         |
|                                                                                 |
|   +-----------------------+     +------------------------+     +------------+   |
|   | predictionController  | --> |   predictionService    | --> |  MongoDB   |   |
|   |  (Validation & Auth)  |     | (Sanitization & Query) |     |  Database  |   |
|   +-----------------------+     +------------------------+     +-----+------+   |
|                                                                      |          |
|                                                                      |          |
|   +-----------------------+                                          |          |
|   |   geminiService       | <-- Telemetry Context                    |          |
|   | (Climate Risk Assist) |     From Active State                    |          |
|   +-----------------------+                                          |          |
+----------------------------------------------------------------------|----------+
                                                                       |
                                     | GET /api/predictions/:state     |
                                     v                                 v
+---------------------------------------------------------------------------------+
|                              FRONTEND DASHBOARD (code.html)                     |
|                                                                                 |
|   +--------------------------+          +-----------------------------------+   |
|   |   fetchPredictionFrom    | -------> | Normalizer & predictionCache      |   |
|   |       Backend()          |          | (TTL: 60s)                        |   |
|   +--------------------------+          +-----------------+-----------------+   |
|                 | (if 404/503/offline)                    |                     |
|                 v                                         v                     |
|   +--------------------------+          +-----------------------------------+   |
|   |      stateRegistry       | -------> | Dashboard UI & Telemetry Display  |   |
|   |    (Local Fallback)      |          | - Overview KPI Meters & Drawer    |   |
|   +--------------------------+          | - Vector GIS Map Layer Shading    |   |
|                                         | - Climate Risk AI Assistant       |   |
|                                         +-----------------------------------+   |
+---------------------------------------------------------------------------------+
```

### Key Architectural Principles
1. **Decoupled Operation:** The platform runs reliably even if external services (MongoDB or Gemini) are offline.
2. **Safe Fallback:** If MongoDB is offline or has no data for a state, the frontend immediately falls back to `stateRegistry`. The UI **never** blanks, crashes, or shows disruptive error modals.
3. **Strict Validation:** Incoming prediction documents must conform to the schema constraints defined in `backend/models/Prediction.js`.
4. **Zero-Secret Exposure:** All authentication uses `HttpOnly` cookies. Tokens, password hashes, salts, and database URIs are never exposed to the browser.

---

## 2. Quick Start Guide

### Prerequisites
- Node.js (v18.0.0 or higher recommended)
- npm (v9.0.0 or higher)
- Optional: MongoDB Community Server (v6.0+) or MongoDB Atlas cluster (for persistent prediction storage)

### Starting the Backend Server
From the project root:
```bash
# Option 1: Using root npm script
npm start

# Option 2: Direct node execution
node backend/server.js
```
The server will start at `http://localhost:3000`.

- When `MONGODB_URI` is not configured in `backend/.env`, the server operates in **decoupled in-memory mode**.
- When `MONGODB_URI` is configured, it automatically establishes a connection to MongoDB and creates required indexes.

### Accessing the Frontend Dashboard
1. Open your browser and navigate to:
   ```
   http://localhost:3000
   ```
2. If unauthenticated, you will be redirected to the secure login page (`http://localhost:3000/login`).
3. Sign in using the pre-seeded demo credentials:
   - **Username:** `admin`
   - **Password:** `admin123`
   *(Or username: `analyst` / password: `analyst123`)*
4. You will be redirected to the observatory dashboard (`code.html`).

---

## 3. MongoDB Collections & Structure

When MongoDB is connected, the application uses three primary collections:

| Collection | Model Location | Purpose | Indexes |
|---|---|---|---|
| `predictions` | `backend/models/Prediction.js` | Time-series hydrological risk predictions from CNN-LSTM models | `idx_state_created`: `{ state: 1, createdAt: -1 }`<br>`idx_state_model`: `{ state: 1, "prediction.modelVersion": 1 }`<br>`idx_coastal`: `{ isCoastal: 1 }`<br>`idx_flood_risk`: `{ "prediction.floodProbability": -1 }` |
| `users` | `backend/models/User.js` | User credentials, roles (`admin`, `analyst`, `viewer`), password hashes | `idx_user_username`: `{ username: 1 }` (unique)<br>`idx_user_email`: `{ email: 1 }` (unique) |
| `sessions` | `backend/models/Session.js` | Active authenticated sessions storing SHA-256 token hashes | `idx_session_token_hash`: `{ tokenHash: 1 }` (unique)<br>`idx_session_ttl`: `{ expiresAt: 1 }` (`expireAfterSeconds: 0`) |

---

## 4. Prediction API Specification

All prediction routes are mounted under `/api/predictions` and require authentication.

### A. Create Prediction (Model Ingestion Endpoint)
- **Endpoint:** `POST /api/predictions`
- **Access:** Authenticated users with role `admin` or `analyst`.
- **Purpose:** Ingests a new prediction output generated by the CNN-LSTM pipeline into MongoDB.
- **Request Headers:**
  - `Content-Type: application/json`
  - `Cookie: auth_token=<session-cookie>` (handled automatically if using a session agent)

#### Request Schema & Field Validation Rules

```json
{
  "state": "String (Required, non-empty, max 100 chars. e.g., 'Maharashtra')",
  "stateCode": "String (Optional, 2 uppercase letters. e.g., 'MH')",
  "isCoastal": "Boolean (Required)",
  "region": "String (Optional, e.g., 'Western Coast Shelf')",

  "prediction": {
    "floodProbability": "Number (Required, range: 0.0 to 100.0)",
    "droughtProbability": "Number (Required, range: 0.0 to 100.0)",
    "climatePhase": "String (Required, e.g., 'El Niño Transition (Stage IV)')",
    "modelVersion": "String (Required, e.g., 'v2.4-Hybrid' or 'cnn-lstm-v1.0')"
  },

  "environmental": {
    "rainfall": "Number (Required, mm, range: >= 0.0)",
    "surfaceTemperature": "Number (Required, °C, range: -50.0 to 65.0)",
    "soilMoisture": "Number (Required, m³/m³, range: >= 0.0)",
    "soilSaturation": "Number (Required, %, range: 0.0 to 100.0)",
    "NDVI": "Number (Required, index, range: -1.0 to 1.0)",
    "runoff": "Number (Required, m³/s, range: >= 0.0)",
    "elevation": "Number (Required, meters ASL, range: >= -500)"
  },

  "spatial": {
    "latitude": "Number (Required, range: -90.0 to 90.0)",
    "longitude": "Number (Required, range: -180.0 to 180.0)"
  }
}
```

#### Safe Development Sample Payload (Fictional Values)

```json
{
  "state": "Maharashtra",
  "stateCode": "MH",
  "isCoastal": true,
  "region": "Konkan Coast Shelf",
  "prediction": {
    "floodProbability": 76.5,
    "droughtProbability": 12.0,
    "climatePhase": "El Niño Transition (Stage IV)",
    "modelVersion": "development-sample-v1"
  },
  "environmental": {
    "rainfall": 142.0,
    "surfaceTemperature": 29.1,
    "soilMoisture": 0.41,
    "soilSaturation": 89,
    "NDVI": 0.63,
    "runoff": 17.5,
    "elevation": 14
  },
  "spatial": {
    "latitude": 19.0760,
    "longitude": 72.8777
  }
}
```

#### Response Codes
- `HTTP 201 Created`: Document validated and saved. Returns `{ success: true, data: { ...cleanPrediction } }`.
- `HTTP 400 Bad Request`: Validation failure. Returns `{ success: false, error: 'Validation error', details: [...] }`.
- `HTTP 401 Unauthorized`: No active session cookie provided.
- `HTTP 403 Forbidden`: Authenticated user lacks `admin` or `analyst` role.
- `HTTP 503 Service Unavailable`: MongoDB is disconnected.

---

### B. Get Latest Prediction for a Specific State
- **Endpoint:** `GET /api/predictions/:state`
- **Access:** Any authenticated user (`admin`, `analyst`, `viewer`).
- **Example:** `GET /api/predictions/Maharashtra` (Note: Use URL encoding for multi-word states, e.g. `/api/predictions/Tamil%20Nadu`).
- **Response Format:**
```json
{
  "success": true,
  "data": {
    "state": "Maharashtra",
    "stateCode": "MH",
    "isCoastal": true,
    "region": "Konkan Coast Shelf",
    "prediction": {
      "floodProbability": 76.5,
      "droughtProbability": 12.0,
      "climatePhase": "El Niño Transition (Stage IV)",
      "modelVersion": "development-sample-v1"
    },
    "environmental": {
      "rainfall": 142.0,
      "surfaceTemperature": 29.1,
      "soilMoisture": 0.41,
      "soilSaturation": 89,
      "NDVI": 0.63,
      "runoff": 17.5,
      "elevation": 14
    },
    "spatial": {
      "latitude": 19.076,
      "longitude": 72.877
    },
    "createdAt": "2026-09-25T14:00:00.000Z",
    "updatedAt": "2026-09-25T14:00:00.000Z"
  }
}
```
- **Response Codes:**
  - `HTTP 200 OK`: Found latest prediction.
  - `HTTP 404 Not Found`: No prediction recorded yet for this state.
  - `HTTP 503 Service Unavailable`: MongoDB is disconnected.

---

### C. List Latest Predictions with Query Filters
- **Endpoint:** `GET /api/predictions`
- **Access:** Any authenticated user.
- **Supported Query Parameters:**
  - `state`: String (exact case-insensitive match)
  - `isCoastal`: Boolean (`true` or `false`)
  - `modelVersion`: String
  - `limit`: Integer (default: 20, minimum: 1, maximum: 100)
- **Example:** `GET /api/predictions?isCoastal=true&limit=10`
- **Response Format:**
```json
{
  "success": true,
  "data": [ ...predictions ]
}
```

---

## 5. How the Frontend Consumes Predictions

### Automatic Workflow
1. When a user selects any state (via the SVG map, dropdowns, or sidebar):
   - `code.html` calls `updateActiveState(stateName)`.
   - **Instant Rendering:** The pre-calibrated baseline data from `stateRegistry` is rendered immediately to eliminate flicker.
   - **Cache Check:** The frontend checks its in-memory `predictionCache` (60-second TTL).
   - **Backend API Query:** If cache is expired or missing, it queries `GET /api/predictions/${encodeURIComponent(stateName)}` using `credentials: "include"`.
2. **If HTTP 200 (Success):**
   - The document is normalized via `normalizeBackendPrediction()`.
   - The UI updates all 10 telemetry and risk targets:
     - Flood Probability KPI & bar
     - Drought Probability KPI & bar
     - Flood and Drought risk severity badges
     - Environmental telemetry drawer (Rainfall, Temp, Soil Moisture, Soil Saturation, NDVI, Runoff, Elevation)
     - Overview summary text and AI analysis text
     - Data source badge updates to `Backend / MongoDB`
3. **If HTTP 404 / 503 / Network Offline:**
   - The frontend silently retains the `stateRegistry` display.
   - Data source badge indicates `Local fallback`.
   - The application remains 100% interactive without errors or dialogs.

### GIS Map Risk Thresholds
The India SVG Vector Map automatically colors state paths based on risk values:
- **Flood Probability Scale (Blue):**
  - $0\text{--}20\%$: Very Low (`#eff6ff`)
  - $20\text{--}40\%$: Low (`#bfdbfe`)
  - $40\text{--}60\%$: Moderate (`#60a5fa`)
  - $60\text{--}80\%$: High (`#2563eb`)
  - $80\text{--}100\%$: Very High / Critical Alert (`#1e40af`)
- **Drought Probability Scale (Amber):**
  - $0\text{--}20\%$: Very Low (`#fff7ed`)
  - $20\text{--}40\%$: Low (`#fed7aa`)
  - $40\text{--}60\%$: Moderate (`#fb923c`)
  - $60\text{--}80\%$: High (`#ea580c`)
  - $80\text{--}100\%$: Very High / Extreme (`#9a3412`)

### Climate Risk AI Assistant Context
When the user asks questions in the Climate Risk Assistant (Gemini 3.8 Flash):
- The frontend dynamically compiles current state telemetry into the `context` object.
- If live predictions exist in cache/backend, the live `floodProbability`, `droughtProbability`, `rainfall`, and `soilSaturation` values are dispatched to `POST /api/chat`.
- The assistant analyzes and explains the active model numbers directly to the user.

---

## 6. Guide for the ML Engineer: Where to Work

### Where to Implement Your ML Pipeline
You can organize your ML work in a dedicated new directory (e.g., `ml/` or `pipelines/`):
```
ml/
├── data/              # Satellite datasets (CHIRPS, SMAP, ERA5, MODIS)
├── notebooks/         # Exploration and training notebooks
├── models/            # Saved weights / checkpoints (.h5, .pt, .onnx)
├── train.py           # Training script
├── evaluate.py        # Accuracy, RMSE, ROC-AUC evaluation
└── push_predictions.py# Inference script that posts predictions to backend
```

### How to Push Predictions to the Backend (Integration Recipe)
Below is a conceptual Python snippet demonstrating how your inference pipeline can authenticate and publish predictions to the backend:

```python
import requests

BASE_URL = "http://localhost:3000"

# 1. Authenticate with analyst credentials
session = requests.Session()
login_res = session.post(f"{BASE_URL}/api/auth/login", json={
    "username": "analyst",
    "password": "analyst123"
})
login_res.raise_for_status()

# 2. Format model inference output into Prediction API contract
payload = {
    "state": "Maharashtra",
    "stateCode": "MH",
    "isCoastal": True,
    "region": "Konkan Coast Shelf",
    "prediction": {
        "floodProbability": float(model_flood_pred),     # 0.0 to 100.0
        "droughtProbability": float(model_drought_pred), # 0.0 to 100.0
        "climatePhase": "El Niño Transition (Stage IV)",
        "modelVersion": "cnn-lstm-v1.0"
    },
    "environmental": {
        "rainfall": float(current_rainfall),             # >= 0.0
        "surfaceTemperature": float(current_temp),       # -50.0 to 65.0
        "soilMoisture": float(current_soil_moisture),     # >= 0.0
        "soilSaturation": float(current_soil_sat),       # 0.0 to 100.0
        "NDVI": float(current_ndvi),                     # -1.0 to 1.0
        "runoff": float(calculated_runoff),              # >= 0.0
        "elevation": float(state_elevation)              # >= -500
    },
    "spatial": {
        "latitude": 19.0760,
        "longitude": 72.8777
    }
}

# 3. Post prediction document
pred_res = session.post(f"{BASE_URL}/api/predictions", json=payload)
pred_res.raise_for_status()
print(f"Prediction successfully stored: {pred_res.json()}")
```

---

## 7. Files NOT to Unnecessarily Modify

To preserve stability, test compliance, and established security standards, **do not modify** the following platform files unless coordinating a backend contract change:

| File | Reason to Preserve |
|---|---|
| `code.html` | Core UI, CSS design tokens, SVG GIS vector paths, DOM layout, and automated test IDs. |
| `login.html` | Secure institutional login screen, PBKDF2 authentication forms, styling tokens. |
| `backend/server.js` | Express app configuration, route mounting, static file serving, graceful shutdown. |
| `backend/config/db.js` | MongoDB connection manager, pooling, and decoupled in-memory fallback. |
| `backend/services/authService.js` | PBKDF2-SHA512 password hashing, crypto salts, session verification. |
| `backend/services/geminiService.js` | Google GenAI SDK configuration, system prompts, transient retry logic. |
| `backend/middleware/authMiddleware.js` | Session token cookie extraction, authentication gating. |
| `legacy_archive/` | Historical backups kept strictly for audit reference. |

---

## 8. Summary of Current Platform Status

- **Backend API:** Fully operational with 10 passing test suites.
- **Frontend Dashboard:** Fully functional with interactive GIS map, telemetry drawer, and Gemini chat assistant.
- **Fallback Resilience:** Instant fallback to `stateRegistry` whenever backend prediction data is absent.
- **Current Test Baseline:** **785 tests passing, 0 failures**.
