"""Diagnostics for the IN-COAST GIS CNN-LSTM model (prints a short report).

Run from the ml_service folder:
    .venv\\Scripts\\python diagnose.py        (Windows)
    .venv/bin/python diagnose.py             (macOS / Linux)
"""
import json
import warnings

import numpy as np

warnings.filterwarnings("ignore")

from ml_service import config as C
from ml_service import features as F
from ml_service.pipeline import load_dataset

print("=== artifacts ===")
meta = json.loads((C.ARTIFACT_DIR / "meta.json").read_text(encoding="utf-8"))
print("mode:", meta["training_mode"], "| data:", meta["data_start"], "->", meta["data_end"],
      "| train end:", meta["train_period_end"], "| epochs:", meta["epochs_run"], "| val loss:", round(meta["best_val_loss"], 4))
norm = np.load(C.ARTIFACT_DIR / "norm.npz")
sp = norm["spi_params"]
print("SPI gamma params missing:", int(np.isnan(sp[:, :, 1]).sum()), "of", sp[:, :, 1].size)
print("sigma min/median/max:", np.round([norm["sigma"].min(), np.median(norm["sigma"]), norm["sigma"].max()], 3))
print("metrics (cnn_lstm):", [(r["lead"], round(r["msess_all"], 3)) for r in meta["metrics"] if r["model"] == "cnn_lstm"])

print("\n=== cached rainfall ===")
ds = load_dataset(meta["training_mode"], refresh_remote=False)
land = ds.land
frac_nan = np.array([np.isnan(ds.R[t][land]).mean() for t in range(ds.T)])
mean_mm = np.array([np.nanmean(ds.R[t][land]) if frac_nan[t] < 1 else np.nan for t in range(ds.T)])
print("months:", ds.T, "| last:", ds.last_ym)
print("months with ALL land NaN:", int((frac_nan == 1).sum()), "| with >50% NaN:", int((frac_nan > 0.5).sum()))
print("land-mean rainfall mm, first 12 months:", np.round(mean_mm[:12], 1))
print("land-mean rainfall mm, last 12 months:", np.round(mean_mm[-12:], 1))
print("all-India annual mean (mm/yr):", round(float(np.nanmean(mean_mm) * 12), 0))
zero_states = [n for s, n in enumerate(ds.names) if np.allclose(ds.state_rain[:, s], 0)]
print("states with zero rain in every month:", zero_states or "none")
k = ds.names.index("Kerala")
print("Kerala monthly mean (Jan..Dec):", [round(float(ds.state_rain[m::12, k].mean()), 0) for m in range(12)])

print("\n=== SPI check (refit on cached data) ===")
p = F.spi_fit(ds.state_acc, ds.T - 1)
spi = F.spi_transform(ds.state_acc, p)
print("refit params missing:", int(np.isnan(p[:, :, 1]).sum()), "| SPI std:", round(float(np.nanstd(spi)), 3))
