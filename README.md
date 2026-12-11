# IN-COAST GIS – Coastal India Climate Risk Observatory

IN-COAST GIS is a climate-risk forecasting platform for India. A hybrid **CNN-LSTM** deep-learning model reads monthly CHIRPS rainfall maps and the NOAA Oceanic Niño Index (ONI), forecasts the 3-month Standardized Precipitation Index (SPI-3) for every Indian state and union territory one, two and three months ahead, and turns those forecasts into flood-risk and drought-risk probabilities. The forecasts are served live to an interactive GIS dashboard with an India map, a coastal risk ranking and a Gemini-powered Climate Risk Assistant.

**Authors:** Suneet Bagwe, Harshit Bhoir, Sumit Chakor  **Guide:** Prof. Devanand Bathe

## 1. Project Overview

Floods and droughts on India's coasts follow the monsoon, and the monsoon is shaped by ENSO (El Niño / La Niña). IN-COAST GIS joins three parts into one working system:

1. **ML service (`ml_service/`).** A Python and TensorFlow implementation of the CNN-LSTM, refactored from the research notebooks in `oni_modelling-main/`. It is served through FastAPI.
2. **Backend (`backend/`).** A Node.js / Express API that adds authentication and MongoDB persistence and calls the model live.
3. **Frontend (`code.html`, `login.html`).** A single-page dashboard with an SVG India map that is shaded by the model output.

When the dashboard opens, it asks the backend for predictions, and the backend asks the running model. Each fresh forecast is stored in MongoDB when a database is configured. The dashboard re-syncs every 60 seconds. The model service re-forecasts every hour, and immediately when an admin or analyst triggers a refresh.

## 2. Problem Statement

India's coastal states face heavy-rainfall floods and long dry spells in the same year. Monsoon variability tied to ENSO makes both hard to anticipate. Monitoring usually reacts after rainfall has already gone wrong.

IN-COAST GIS aims to give an early, probabilistic signal of wet and dry extremes a few months ahead. It does this by learning how rainfall maps change over space and time, and how they respond to the state of the Pacific.

## 3. Objectives

- Forecast SPI-3 for all 36 states / UTs at **+1, +2 and +3 month** lead times.
- Convert each forecast into the **probability of a wet extreme** (SPI-3 ≥ +1, a flood-risk proxy) and of a **dry extreme** (SPI-3 ≤ −1, a drought proxy).
- Compare the hybrid CNN-LSTM with honest baselines: climatology, persistence, an ONI ridge regression, and the LSTM variants from the notebooks.
- Serve forecasts in real time to a secure, role-based web dashboard, with MongoDB history and a graceful offline fallback.

## 4. Dataset Sources

- **CHIRPS v3.0 monthly precipitation** (Climate Hazards Center, UCSB). Quasi-global 0.05° rainfall estimates, 2001 to present: `https://data.chc.ucsb.edu/products/CHIRPS/v3.0/monthly/global/tifs/`
- **NOAA CPC Oceanic Niño Index (ONI).** The 3-month running Niño-3.4 SST anomaly: `https://www.cpc.ncep.noaa.gov/data/indices/oni.ascii.txt`
- **State / UT boundaries.** `jbrobst_india.geojson` (36 features, property `ST_NM`), rasterised onto the model grid.
- **Synthetic demo data (offline only).** A generated, ONI-coupled rainfall field with Indian-monsoon structure. Section 19 describes it. It exists so the project runs without internet access and is clearly labelled wherever it is used.

## 5. Data Preprocessing

- **Spatial.**
  - CHIRPS rasters are windowed to 6–36° N, 68–98° E.
  - They are regridded from 0.05° to 0.25° by block mean. A cell is kept only when at least half of its block is valid, the same rule as in the notebook.
  - The result is a 120 × 120 grid.
- **State masks.** Every state polygon is rasterised to the grid. Very small territories (Chandigarh, Delhi, Lakshadweep, Puducherry, DNH & DD) use the grid cell nearest their centroid.
- **CNN input.** Each pixel gets a z-score per calendar month, computed from the training period only. A 5 mm floor is applied to the standard deviation, and values are clipped to ±5. A land-mask channel is added.
- **Target.**
  - State-mean rainfall is accumulated over 3 months.
  - SPI-3 is then computed with a gamma fit for each state and calendar month, with a zero-rain correction.
  - The gamma parameters are fitted on the training period only.
- **Auxiliary LSTM inputs.** Each month also feeds the LSTM the ONI, a sine/cosine encoding of the month, and the current SPI-3 of all 36 states.
- **Time alignment.** Each ONI season is stored at its last month (for example, NDJ is stored at January), as in the notebook. Missing trailing ONI months are filled by persistence.

## 6. ML Methodology

**Hybrid CNN-LSTM (`ml_service/ml_service/model.py`)**

```text
6 months x [rainfall z-score map, land mask] (120x120x2)
      │  TimeDistributed CNN encoder: Conv2D 16→32→64→64 (stride 2) → Flatten → Dense(16)
      ▼
6 × 16-d spatial embeddings  ⊕  [ONI, sin(month), cos(month), SPI-3 of 36 states]
      │  LSTM(32) → Dropout → Dense(36 × 3)            (CNN-LSTM residual)
      │  + linear skip from the latest month's auxiliary vector (persistence path)
      ▼
SPI-3 forecast for 36 states × leads 1, 2, 3
```

- **Uncertainty.**
  - The predictive standard deviation σ is the validation RMSE for each state and lead, with a floor of 0.35.
  - The two probabilities are computed as follows.
    - P(wet) = 1 − Φ((1 − μ)/σ)
    - P(dry) = Φ((−1 − μ)/σ)
- **Split.** The split is strictly chronological:
  - training on everything before the final 72 months,
  - validation on the next 36 months, used for early stopping and σ,
  - testing on the last 36 months, which are never seen during training.
- **Training.**
  - Adam optimiser (learning rate 1e-3), MSE loss, batch size 16.
  - Early stopping with patience 15, and learning-rate reduction on plateau.
  - L2 regularisation and dropout.

## 7. Experiments

**Research phase (`oni_modelling-main/`, real CHIRPS + ONI, west-coast region SPI-3):**

1. Climatology and persistence baselines.
2. ONI ridge regression (`oni_ridge`).
3. LSTM on ONI only (`lstm_oni`).
4. LSTM on rainfall PCA components (`lstm_pca`).
5. LSTM on a random-weight CNN encoder (`lstm_randcnn`).
6. LSTM on a self-supervised masked-patch CNN autoencoder (`lstm_ssl`, the original hybrid CNN-LSTM).
7. Rolling-origin evaluation for 2012–2026, with 95 % year-bootstrap confidence intervals on MSESS and paired model differences.

**Integration phase (`ml_service/`, all 36 states):**

8. An end-to-end trained CNN encoder with an LSTM head.
9. Adding a linear persistence skip path, so the CNN-LSTM learns the residual. This raised lead-1 MSESS on the demo data from +0.06 to +0.42.
10. Held-out comparison against persistence, ONI ridge and climatology.

## 8. Final Model Selection

- **Research result (real data).** On the west-coast SPI-3 target, the simple ONI ridge was the most skilful model, though only slightly above climatology. The SSL CNN-LSTM did not beat it: the paired difference was significantly negative at all three leads. This is reported here as found.
- **Deployed model.** The persistence-aware hybrid CNN-LSTM was chosen for the live system for four reasons:
  - it forecasts all 36 states jointly from the full rainfall map;
  - it produces calibrated probabilities;
  - it beat every baseline at leads 2 and 3 on the held-out demo test set;
  - it keeps the CNN-LSTM architecture the project is built on.
- **Caveat.** The persistence baseline remains stronger at lead 1 on the demo data. The training script prints and saves all baselines every time (`ml_service/artifacts/metrics.csv`), so the choice can be re-checked after training on real data.

## 9. Final Results

### Research Notebook – Real CHIRPS + ONI, West-Coast SPI-3 (MSESS vs climatology, all months)

| Model | Lead 1 | Lead 2 | Lead 3 |
|---|---:|---:|---:|
| Persistence | −0.611 | −0.728 | −0.704 |
| ONI ridge | **0.009** | **0.002** | −0.004 |
| LSTM (ONI only) | −0.023 | −0.024 | **0.007** |
| LSTM + PCA | −0.303 | −0.302 | −0.215 |
| LSTM + random CNN | −0.148 | −0.106 | −0.074 |
| LSTM + SSL CNN (hybrid) | −0.119 | −0.097 | −0.129 |

During the monsoon (windows ending in August or September), the ONI ridge reached an MSESS of 0.158, 0.082 and 0.081 at leads 1–3.

### Deployed Hybrid CNN-LSTM – Held-Out Test (last 36 months, shipped demo weights)

| Lead | CNN-LSTM (all states) | CNN-LSTM (coastal) | Persistence (all) | ONI ridge (all) |
|---|---:|---:|---:|---:|
| +1 month | 0.420 | 0.568 | **0.595** | 0.480 |
| +2 months | **0.013** | **0.207** | −0.027 | −0.145 |
| +3 months | **−0.163** | **0.040** | −0.592 | −0.389 |

**Note:** The weights shipped in `ml_service/artifacts/` were trained on **synthetic** rainfall, because the build environment had no internet access. Their scores show that the pipeline works; they are **not** a measure of real-world skill. Run `npm run ml:train:real` to retrain on CHIRPS and NOAA ONI before quoting results. The dashboard badge reads **"CNN-LSTM live (demo weights)"** until you do.

## 10. System Architecture

IN-COAST GIS is a decoupled three-tier system:

```text
 NOAA ONI ─┐                         ┌──────────── MongoDB (history, users, sessions)
 CHIRPS  ──┤                         │                     ▲
           ▼                         │                     │ persist each forecast issue
 ┌──────────────────────┐   HTTP   ┌─┴────────────────────────┐  HTTPS/cookie  ┌──────────────────┐
 │ ml_service (FastAPI) │ ───────▶ │ backend (Node/Express)   │ ─────────────▶ │ code.html        │
 │ CNN-LSTM inference   │ /forecast│ auth · predictions · chat│ /api/predictions│ SVG map, ranking │
 │ refresh every hour   │          │ cache 60 s · fallback    │                │ sync every 60 s  │
 └──────────────────────┘          └──────────────────────────┘                └──────────────────┘
```

1. **ML pipeline and inference service (Python).** Training, artifacts, and live forecasting.
2. **Express backend (Node.js).** Security, REST API, MongoDB persistence, Gemini assistant, and model proxying.
3. **Dashboard (HTML / Tailwind / vanilla JS).** Map layers, state panel, coastal ranking, and chat.

## 11. Backend Architecture

The backend (`backend/`) is a modular Express 5 application:

- `services/mlService.js` is the bridge to the model.
  - It calls `ML_SERVICE_URL/forecast` with a timeout and caches the result for `ML_CACHE_TTL_MS`.
  - It maps each state to the existing Prediction document shape.
  - It stores each new forecast issue in MongoDB once per state.
- `controllers/predictionController.js` serves predictions according to `PREDICTION_SOURCE`:
  - `auto` (default): the live model first, then MongoDB.
  - `ml`: the model only.
  - `db`: MongoDB only.
- `services/authService.js` provides HttpOnly cookie sessions with PBKDF2-SHA512 password hashing. Demo users: `admin / admin123` and `analyst / analyst123`.
- `services/geminiService.js` powers the Climate Risk Assistant (`POST /api/chat`).
- `config/db.js` handles MongoDB. Without a URI, the backend runs in **decoupled in-memory mode**.
- Source code, model files and `.env` are blocked from static serving.

**ML service (`ml_service/ml_service/`):** `config.py`, `geo.py` (grid + state masks), `data_sources.py` (ONI, CHIRPS, synthetic), `features.py` (z-scores, SPI, samples), `model.py`, `train.py`, `predictor.py` (thread-safe live forecaster), `server.py` (FastAPI).

## 12. REST API

Express backend (`http://localhost:3000`). All prediction routes require login:

| Method | Endpoint | Description |
|---|---|---|
| GET | `/api/health` | Backend health status |
| POST | `/api/auth/login` · `/api/auth/logout` | Start / end a session (HttpOnly cookie) |
| GET | `/api/auth/check` | Current session user |
| GET | `/api/predictions?isCoastal=&state=&limit=` | Live CNN-LSTM forecast for all states (`source: "cnn-lstm-live"`) |
| GET | `/api/predictions/{state}` | Live forecast for one state (case-insensitive) |
| POST | `/api/predictions` | Store a prediction manually (admin / analyst, needs MongoDB) |
| GET | `/api/history/{state}?months=60` | Monthly CHIRPS rainfall, monthly normal, SPI-3, ONI and the lead-1/2/3 forecast (drives the dashboard charts) |
| GET | `/api/predictions/model/status` | Is the model reachable, its training mode, and the data month |
| POST | `/api/predictions/model/refresh` | Pull the newest ONI / CHIRPS data and re-forecast (admin / analyst) |
| POST | `/api/chat` | Gemini Climate Risk Assistant |

ML service (`http://127.0.0.1:8000`, internal only):

| Method | Endpoint | Description |
|---|---|---|
| GET | `/health` | Model loaded, training mode, `dataThrough`, `issuedAt` |
| GET | `/model` | Training metadata and held-out skill scores |
| GET | `/forecast` | Forecast for all 36 states |
| GET | `/forecast/{state}` | Forecast for one state |
| GET | `/history/{state}?months=60` | Monthly rainfall, normal, SPI-3 and ONI for one state |
| POST | `/refresh` | Re-run data refresh and inference (optional `x-ml-token`) |

## 13. MongoDB Database Schema

The MongoDB database (`in_coast_gis`) holds three collections:

- **users.** Username, display name, role, email, salt and PBKDF2 hash.
- **sessions.** A hashed session token, the user, and `expiresAt` (TTL index).
- **predictions.** One document per state per forecast issue, with these fields:
  - `state`, `isCoastal`, `region`, `spatial {latitude, longitude}`
  - `prediction {floodProbability, droughtProbability, climatePhase, modelVersion}`
  - `environmental {rainfall}` and `observed {month, rainfallMm, rainfall3mMm, spi3}`
  - `forecast [{lead, targetMonth, spi3Mean, spi3Std, wetProbability, dryProbability}]`
  - `source: "cnn-lstm-live"` and `model {issuedAt, dataThrough, trainingMode, isDemo, oni, oniSource}`
  - `createdAt`, `updatedAt`
  - Indexes: state + createdAt, state + model, coastal, and flood risk.

## 14. Prediction Pipeline

1. **Refresh** happens at start-up, every `ML_REFRESH_MINUTES`, or on `POST /refresh`.
   - The service fetches the newest ONI table.
   - In real mode, it also downloads any new CHIRPS month and caches it as a small `.npy` file.
2. **Features.** The service rebuilds the z-score maps, state SPI-3 values and auxiliary vectors with the normalisers saved at training time.
3. **Inference.** The last 6 months go through the CNN-LSTM, giving μ for each state and lead. The saved σ turns μ into wet and dry probabilities.
4. **Serving.**
   - The backend reads `/forecast`, caches it for 60 s, and returns it under `/api/predictions`.
   - It stores the new issue in MongoDB.
   - If the model is down, it falls back to the latest MongoDB documents. If those are missing too, the dashboard shows its built-in local values.
5. **Display.**
   - The dashboard caches all 36 predictions and re-shades the active map layer and the coastal ranking.
   - It updates the state panel and badge to "CNN-LSTM live".
   - The same live values go to the Climate Risk Assistant as context.

## 15. Frontend Architecture

`code.html` is a self-contained single-page dashboard (Tailwind CSS, vanilla JavaScript, inline SVG map of India). Its main features:

- Overview map with **Overview / Flood / Drought / Combined** layers, shaded from the live model probabilities.
- State panel with flood and drought probability, risk badges, telemetry, and a model summary that includes the lead-1/2/3 SPI-3 forecasts.
- A data-source badge with three states:
  - **CNN-LSTM live** (or *demo weights*),
  - **Backend / MongoDB**,
  - **Local fallback**.
- Coastal risk ranking table, rebuilt from live data.
- Live charts for the selected state, with 6-month / 1-year / 2-year / 5-year windows:
  - monthly rainfall vs that month's normal (Overview, Flood Analysis, Climate Trends);
  - SPI-3 history with the CNN-LSTM 3-month forecast and ±1σ band (Drought Analysis);
  - ONI history and a per-lead wet/dry probability panel (Climate Trends).
- KPI cards built from the same live data: 3-month rainfall (% of normal), observed SPI-3 category, rainfall deficit, and a 12-month dry/wet strip; teleconnection cards show how long the current ENSO phase has lasted and the ONI ↔ SPI-3 correlation for the selected state.
- Variables with no connected data source (satellite soil moisture, NDVI, temperature, runoff, SOI, IOD) were removed from these pages.
- Climate Risk Assistant chat, which receives the selected state's live values.
- `login.html` provides session-based sign-in with demo quick-fill.

## 16. Repository Structure

```text
Hybrid CNN/
│
├── backend/                     # Express API
│   ├── config/                  # env.js (incl. ML_SERVICE_URL), db.js
│   ├── controllers/             # prediction (live model + DB), auth, chat, health
│   ├── middleware/              # requireAuth, error handler
│   ├── models/                  # Prediction, User, Session schemas/validators
│   ├── routes/                  # /api routes
│   ├── services/                # mlService.js, predictionService.js, authService.js, geminiService.js
│   ├── tests/                   # 11 suites incl. ml_integration.test.js
│   ├── utils/seedPredictions.js
│   ├── .env.example
│   └── server.js
│
├── ml_service/                  # Python CNN-LSTM service
│   ├── ml_service/              # config, geo, data_sources, features, model, train, predictor, server
│   ├── artifacts/               # model.keras, norm.npz, meta.json, metrics.csv (demo weights)
│   ├── tests/test_ml_service.py # 13 pytest tests
│   └── requirements.txt
│
├── oni_modelling-main/          # research notebooks, outputs and PBL reports
├── scripts/                     # ml.js (setup/train/serve/test), start-all.js, e2e-live.js
├── docs/                        # backend–frontend handoff guide
├── code.html                    # dashboard
├── login.html
├── jbrobst_india.geojson        # state boundaries used by the model
├── state_registry_full.json · india_svg_data.json
├── test_*.js                    # frontend / handoff test suites
├── package.json
└── README.md
```

*Note: `node_modules/`, `ml_service/.venv/` and `ml_service/data/` are created locally and are not part of the repository.*

## 17. Installation

### Prerequisites

- Node.js 18 or later (tested with Node 22) and npm.
- Python 3.10–3.13 (64-bit), needed by TensorFlow.
- MongoDB Atlas or a local MongoDB server (optional; without it the app runs in memory).
- Git.

### Step 1: Get the Project

```bash
git clone <your-repository-url>
cd "Hybrid CNN"
```

### Step 2: Install Node Dependencies

```bash
npm install
npm install --prefix backend
```

### Step 3: Create the Python Environment and Install ML Dependencies

```bash
npm run ml:setup
```

This creates `ml_service/.venv` and installs `ml_service/requirements.txt`. To do it by hand instead:

**Windows:**

```bash
cd ml_service
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
```

**Linux/macOS:**

```bash
cd ml_service
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
```

## 18. Running Locally

### Step 1: Configure Environment Variables

Copy `backend/.env.example` to `backend/.env` and fill in `GEMINI_API_KEY` and, optionally, `MONGODB_URI`. The defaults `ML_SERVICE_URL=http://127.0.0.1:8000` and `PREDICTION_SOURCE=auto` already connect the backend to the model.

### Step 2: (Optional) Train on Real Data

Demo weights are already included. To train on observed data:

```bash
npm run ml:train:real
```

The first run downloads CHIRPS v3 for every month from 2001 (several GB) and keeps only a small India extract. If you already have the notebook's clipped GeoTIFFs, import them instead of downloading:

```bash
npm run ml:train -- --mode real --chirps-tif-dir ../oni_modelling-main/data/india_clean
```

### Step 3: Start Everything with One Command

```bash
npm run start:all
```

This starts the CNN-LSTM service on `:8000`, waits until the model is loaded, and then starts the dashboard on `http://localhost:3000`. Log in with `admin / admin123`.

To run the two parts in separate terminals instead:

```bash
npm run ml:serve      # terminal 1 – model service
npm start             # terminal 2 – backend + dashboard
```

### Step 4: Run the Tests

```bash
npm test              # 16 Node/frontend suites (incl. live-model integration)
npm run test:ml       # 13 Python tests (geometry, SPI, CHIRPS reader, model, API, training, real-mode path)
npm run test:e2e      # full stack: real model → backend → dashboard JS
npm run test:all      # all of the above
```

## 19. Scientific Assumptions

- SPI-3 measures how unusual 3-month rainfall is for that place and season. In this project, SPI-3 ≥ +1 stands in for flood risk and SPI-3 ≤ −1 for drought. It does not model river discharge or inundation.
- Monthly rainfall accumulations follow a gamma distribution for each state and calendar month.
- ENSO affects Indian rainfall with a lag of 1–2 months, and the lagged relationship is stable enough to learn from 2001 onwards.
- Forecast errors are Gaussian with the spread seen on the validation period.
- **Synthetic demo data** imposes the following structure, so the demo model's apparent skill comes partly from the generator itself:
  - monsoon seasonality, with Western-Ghats, north-east and Coromandel maxima and Thar / Ladakh minima;
  - an El Niño rainfall deficit in June–September and a slight excess on the Coromandel coast in October–December;
  - spatially correlated persistence.

## 20. Limitations

- The bundled weights are trained on synthetic data. Real-world skill is only known after `--mode real` training. The research notebook found that real seasonal skill is modest, and that a simple ONI ridge was hard to beat.
- CHIRPS is published monthly with a lag of a few weeks. "Real time" therefore means the dashboard always shows the newest model output, recomputed as soon as new ONI or rainfall data arrive, not live rainfall.
- Soil moisture, temperature, NDVI, runoff and elevation in the state panel come from the dashboard's built-in registry, not from the model. Only rainfall and the probabilities are model-driven.
- Small states and UTs are represented by one or two 0.25° cells, which makes their forecasts noisy.
- The predictive uncertainty is a single σ per state and lead. It does not change with season or ENSO phase.

## 21. Future Scope

- Self-supervised pre-training of the CNN encoder (the notebook's masked-patch approach) with multi-seed ensembles.
- More predictors: sea-surface temperature maps, the Indian Ocean Dipole, ERA5 soil moisture and temperature.
- Season-dependent and ENSO-dependent uncertainty, with reliability diagrams.
- District-level forecasts and river-basin flood models for true inundation risk.
- Scheduled cloud deployment (Docker, CI) with automatic monthly retraining.

## 22. Documentation

- `docs/BACKEND_FRONTEND_HANDOFF.md` is the backend and frontend integration guide.
- `oni_modelling-main/reports/` holds the PBL project report and the one-page summary.
- `oni_modelling-main/*.ipynb` are the research notebooks: a synthetic pipeline and the full CHIRPS + ONI run.
- `ml_service/artifacts/meta.json` and `metrics.csv` hold the metadata and held-out scores of the currently deployed model.

## 23. License

No license file is included yet. Add a `LICENSE` file (for example, MIT) at the repository root before publishing. CHIRPS and NOAA ONI data are subject to their providers' terms of use.
