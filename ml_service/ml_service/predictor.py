"""Live inference: load the trained CNN-LSTM and forecast from the latest months of data."""
from __future__ import annotations

import datetime as dt
import json
import threading
import time

import numpy as np
from scipy import stats

from . import config as C
from . import features as F
from .pipeline import climate_phase, derived, load_dataset, ym_add, ym_str


class ModelNotTrainedError(RuntimeError):
    pass


class Forecaster:
    """Thread-safe wrapper: holds the model and the latest forecast for every state."""

    def __init__(self, artifact_dir=None):
        self.artifact_dir = artifact_dir or C.ARTIFACT_DIR
        self.model = None
        self.meta = None
        self.norm = None
        self.forecast = None          # dict with 'states' list and metadata
        self.history = None           # monthly series per state (see refresh)
        self.last_refresh_error = None
        self._lock = threading.RLock()

    # ------------------------------------------------------------------ loading
    def load(self):
        model_path = self.artifact_dir / "model.keras"
        meta_path = self.artifact_dir / "meta.json"
        if not model_path.exists() or not meta_path.exists():
            raise ModelNotTrainedError(
                f"No trained model in {self.artifact_dir}. Run: python -m ml_service.train --mode synthetic")
        import tensorflow as tf  # noqa: F401  (imported lazily: heavy)
        from tensorflow import keras
        with self._lock:
            self.model = keras.models.load_model(model_path, compile=False)
            self.meta = json.loads(meta_path.read_text(encoding="utf-8"))
            n = np.load(self.artifact_dir / "norm.npz")
            self.norm = {k: n[k] for k in n.files}
        return self

    @property
    def ready(self) -> bool:
        return self.model is not None and self.forecast is not None

    # ------------------------------------------------------------------ inference
    def refresh(self, fetch_remote: bool = True):
        """Reload the newest data (ONI from NOAA, new CHIRPS months in real mode) and re-forecast."""
        if self.model is None:
            self.load()
        mode = self.meta["training_mode"]
        try:
            ds = load_dataset(mode, refresh_remote=fetch_remote)
        except Exception as exc:   # keep serving the previous forecast if the refresh fails
            self.last_refresh_error = f"{type(exc).__name__}: {exc}"
            if self.forecast is None:
                raise
            return self.forecast
        if list(ds.names) != list(self.meta["states"]):
            raise RuntimeError("State list in the GeoJSON differs from the one the model was trained on")

        Z, spi, aux = derived(ds, self.norm["mu"], self.norm["sd"], self.norm["spi_params"])
        t = ds.T - 1
        frames, A = F.make_samples(Z, ds.land, aux, [t])
        t0 = time.perf_counter()
        with self._lock:
            mu = self.model.predict([frames, A], verbose=0)[0]
        infer_ms = (time.perf_counter() - t0) * 1000
        sigma = self.norm["sigma"]
        nS = len(ds.names)

        oni_now = float(ds.oni[t])
        phase = climate_phase(oni_now)
        states = []
        for s, name in enumerate(ds.names):
            leads = []
            for li, L in enumerate(C.LEADS):
                m = float(mu[li * nS + s]); sd = float(sigma[li * nS + s])
                p_wet = float(1 - stats.norm.cdf((C.WET_THRESHOLD - m) / sd))
                p_dry = float(stats.norm.cdf((C.DRY_THRESHOLD - m) / sd))
                leads.append({
                    "lead": L,
                    "targetMonth": ym_str(ym_add(ds.last_ym, L)),
                    "spi3Mean": round(m, 3), "spi3Std": round(sd, 3),
                    "wetProbability": round(100 * p_wet, 1),
                    "dryProbability": round(100 * p_dry, 1),
                })
            lat, lon = ds.centroids[s]
            states.append({
                "state": name,
                "isCoastal": name in C.COASTAL_STATES,
                "region": C.REGIONS.get(name, "Inland / Island Region"),
                "spatial": {"latitude": round(float(lat), 4), "longitude": round(float(lon), 4)},
                "prediction": {
                    "floodProbability": leads[0]["wetProbability"],
                    "droughtProbability": leads[0]["dryProbability"],
                    "modelVersion": self.meta["model_version"] + ("-demo" if self.meta["is_demo"] else ""),
                    "climatePhase": phase,
                },
                "environmental": {
                    "rainfall": round(float(ds.state_rain[t, s]), 1),
                },
                "observed": {
                    "month": ym_str(ds.last_ym),
                    "rainfallMm": round(float(ds.state_rain[t, s]), 1),
                    "rainfall3mMm": round(float(ds.state_acc[t, s]), 1),
                    "spi3": None if not np.isfinite(spi[t, s]) else round(float(spi[t, s]), 3),
                },
                "forecast": leads,
            })

        forecast = {
            "issuedAt": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
            "dataThrough": ym_str(ds.last_ym),
            "oni": round(oni_now, 2),
            "oniSource": ds.oni_source,
            "climatePhase": phase,
            "trainingMode": self.meta["training_mode"],
            "isDemo": self.meta["is_demo"],
            "modelVersion": self.meta["model_version"],
            "inferenceMs": round(infer_ms, 1),
            "definitions": {
                "floodProbability": "P(SPI-3 >= +1) for the next month (wet-extreme / flood-risk proxy), %",
                "droughtProbability": "P(SPI-3 <= -1) for the next month (dry-extreme / drought proxy), %",
            },
            "states": states,
        }
        # Monthly history per state for the dashboard charts (rainfall, normal, SPI-3, ONI)
        cal = np.arange(ds.T) % 12
        normal = np.stack([ds.state_rain[cal == m].mean(0) for m in range(12)])     # [12,S]
        months = [ym_str(ym_add((C.Y0, 1), i)) for i in range(ds.T)]
        history = {
            "months": months,
            "oni": [round(float(v), 2) for v in ds.oni],
            "states": {
                name: {
                    "rainfallMm": [round(float(v), 1) for v in ds.state_rain[:, s]],
                    "normalMm": [round(float(normal[c, s]), 1) for c in cal],
                    "spi3": [None if not np.isfinite(v) else round(float(v), 3) for v in spi[:, s]],
                }
                for s, name in enumerate(ds.names)
            },
        }
        with self._lock:
            self.forecast = forecast
            self.history = history
            self.last_refresh_error = None
        return forecast

    # ------------------------------------------------------------------ queries
    def get_history(self, name: str, months: int = 60):
        """Last `months` months of rainfall, its monthly normal, SPI-3 and ONI for one state."""
        item = self.get_state(name)
        if item is None:
            return None
        months = int(max(1, min(months, 600)))
        with self._lock:
            h = self.history
            st = h["states"][item["state"]]
            sl = slice(-months, None)
            return {
                "state": item["state"],
                "months": h["months"][sl],
                "rainfallMm": st["rainfallMm"][sl],
                "normalMm": st["normalMm"][sl],
                "spi3": st["spi3"][sl],
                "oni": h["oni"][sl],
                "forecast": item["forecast"],
                "dataThrough": self.forecast["dataThrough"],
                "trainingMode": self.forecast["trainingMode"],
                "isDemo": self.forecast["isDemo"],
            }

    def get_state(self, name: str):
        key = (name or "").strip().lower()
        with self._lock:
            if not self.forecast:
                return None
            for item in self.forecast["states"]:
                if item["state"].lower() == key:
                    return item
        return None
