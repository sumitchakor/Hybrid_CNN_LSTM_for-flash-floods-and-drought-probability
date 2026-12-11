"""FastAPI inference service for the hybrid CNN-LSTM.

    python -m ml_service.server            # http://127.0.0.1:8000

Endpoints
    GET  /health              service + model status
    GET  /model               training metadata and held-out skill scores
    GET  /forecast            latest forecast for every state / UT
    GET  /forecast/{state}    latest forecast for one state (case-insensitive)
    GET  /history/{state}     monthly rainfall, normal, SPI-3 and ONI (?months=60)
    POST /refresh             pull the newest ONI / CHIRPS data and re-run the model

The forecast is recomputed at start-up and then every ML_REFRESH_MINUTES
(default 60) in a background thread, so the Node backend always reads a live
model output without blocking on TensorFlow.
"""
from __future__ import annotations

import os
import threading
from contextlib import asynccontextmanager

from fastapi import FastAPI, Header, HTTPException

from .predictor import Forecaster, ModelNotTrainedError

REFRESH_MINUTES = float(os.environ.get("ML_REFRESH_MINUTES", "60"))
FETCH_REMOTE = os.environ.get("ML_FETCH_REMOTE", "true").lower() not in ("0", "false", "no")
SERVICE_TOKEN = os.environ.get("ML_SERVICE_TOKEN", "")

forecaster = Forecaster()
_state = {"error": None, "stop": threading.Event()}


def _initial_load():
    try:
        forecaster.load()
        # Start from cached data so the service is up in seconds; new ONI / CHIRPS
        # months are fetched by the background refresh loop.
        forecaster.refresh(fetch_remote=False)
        _state["error"] = None
    except ModelNotTrainedError as exc:
        _state["error"] = str(exc)
    except Exception as exc:  # pragma: no cover - reported via /health
        _state["error"] = f"{type(exc).__name__}: {exc}"


def _refresh_loop():
    first_wait = 5 if FETCH_REMOTE else REFRESH_MINUTES * 60
    while not _state["stop"].wait(first_wait):
        first_wait = REFRESH_MINUTES * 60
        if forecaster.model is not None:
            try:
                forecaster.refresh(fetch_remote=FETCH_REMOTE)
            except Exception as exc:  # pragma: no cover
                forecaster.last_refresh_error = f"{type(exc).__name__}: {exc}"


@asynccontextmanager
async def lifespan(app: FastAPI):
    _initial_load()
    t = threading.Thread(target=_refresh_loop, daemon=True, name="forecast-refresh")
    t.start()
    yield
    _state["stop"].set()


app = FastAPI(title="IN-COAST GIS CNN-LSTM Forecast Service", version="1.0.0", lifespan=lifespan)


def _require_ready():
    if not forecaster.ready:
        raise HTTPException(status_code=503, detail=_state["error"] or "Model not ready")


@app.get("/health")
def health():
    fc = forecaster.forecast or {}
    meta = forecaster.meta or {}
    return {
        "status": "ok" if forecaster.ready else "degraded",
        "service": "IN-COAST GIS CNN-LSTM Forecast Service",
        "modelLoaded": forecaster.model is not None,
        "modelVersion": meta.get("model_version"),
        "trainingMode": meta.get("training_mode"),
        "isDemo": meta.get("is_demo"),
        "dataThrough": fc.get("dataThrough"),
        "issuedAt": fc.get("issuedAt"),
        "refreshMinutes": REFRESH_MINUTES,
        "error": _state["error"],
        "lastRefreshError": forecaster.last_refresh_error,
    }


@app.get("/model")
def model_info():
    if forecaster.meta is None:
        raise HTTPException(status_code=503, detail=_state["error"] or "Model not loaded")
    return forecaster.meta


@app.get("/forecast")
def forecast_all():
    _require_ready()
    return forecaster.forecast


@app.get("/forecast/{state}")
def forecast_state(state: str):
    _require_ready()
    item = forecaster.get_state(state)
    if item is None:
        raise HTTPException(status_code=404, detail=f"Unknown state: {state}")
    fc = forecaster.forecast
    return {**item, "issuedAt": fc["issuedAt"], "dataThrough": fc["dataThrough"],
            "trainingMode": fc["trainingMode"], "isDemo": fc["isDemo"], "oni": fc["oni"]}


@app.get("/history/{state}")
def history_state(state: str, months: int = 60):
    _require_ready()
    item = forecaster.get_history(state, months)
    if item is None:
        raise HTTPException(status_code=404, detail=f"Unknown state: {state}")
    return item


@app.post("/refresh")
def refresh(x_ml_token: str | None = Header(default=None)):
    if SERVICE_TOKEN and x_ml_token != SERVICE_TOKEN:
        raise HTTPException(status_code=401, detail="Invalid ML service token")
    try:
        if forecaster.model is None:
            forecaster.load()
        fc = forecaster.refresh(fetch_remote=FETCH_REMOTE)
        _state["error"] = None
    except ModelNotTrainedError as exc:
        raise HTTPException(status_code=503, detail=str(exc))
    return {"status": "refreshed", "issuedAt": fc["issuedAt"], "dataThrough": fc["dataThrough"],
            "lastRefreshError": forecaster.last_refresh_error}


def main():
    import uvicorn
    host = os.environ.get("ML_HOST", "127.0.0.1")
    port = int(os.environ.get("ML_PORT", "8000"))
    uvicorn.run(app, host=host, port=port, log_level="info")


if __name__ == "__main__":
    main()
