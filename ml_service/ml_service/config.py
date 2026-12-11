"""Central configuration for the IN-COAST GIS CNN-LSTM forecasting service.

The settings mirror the research notebooks in ``oni_modelling-main`` (CHIRPS at
0.25 deg, ONI predictor, SPI-3 targets at leads 1-3, 6-month history), extended
from the single west-coast box to every Indian state / UT in
``jbrobst_india.geojson`` so the dashboard map can be shaded live.
"""
from __future__ import annotations

import os
from pathlib import Path

SERVICE_DIR = Path(__file__).resolve().parent.parent          # .../ml_service
PROJECT_ROOT = SERVICE_DIR.parent                              # repository root

ARTIFACT_DIR = Path(os.environ.get("ML_ARTIFACT_DIR", SERVICE_DIR / "artifacts"))
DATA_DIR = Path(os.environ.get("ML_DATA_DIR", SERVICE_DIR / "data"))
GEOJSON_PATH = Path(os.environ.get("ML_GEOJSON", PROJECT_ROOT / "jbrobst_india.geojson"))

# ---- Grid: 0.25 deg over the Indian landmass (120 x 120 cells) --------------
RES = 0.25
LAT_MIN, LAT_MAX = 6.0, 36.0      # rows (south -> north after flip handled in geo.py)
LON_MIN, LON_MAX = 68.0, 98.0
H = int(round((LAT_MAX - LAT_MIN) / RES))   # 120
W = int(round((LON_MAX - LON_MIN) / RES))   # 120
CHIRPS_RES = 0.05
BLOCK = int(round(RES / CHIRPS_RES))         # 5  (0.05 -> 0.25 deg block mean)

# ---- Time axis ---------------------------------------------------------------
Y0 = 2001                      # first CHIRPS year used (as in the notebooks)

# ---- Learning problem (same as notebooks) -----------------------------------
LEADS = (1, 2, 3)
SPI_SCALE = 3
HIST = 6
Z_FLOOR_MM = 5.0
EMB_DIM = 16
LSTM_UNITS = 32
SIGMA_FLOOR = 0.35             # minimum predictive std of SPI used for probabilities
WET_THRESHOLD = 1.0            # SPI-3 >= +1  -> wet extreme (flood-risk proxy)
DRY_THRESHOLD = -1.0           # SPI-3 <= -1  -> dry extreme (drought proxy)

# ---- External sources --------------------------------------------------------
ONI_URL = "https://www.cpc.ncep.noaa.gov/data/indices/oni.ascii.txt"
CHIRPS_URL = "https://data.chc.ucsb.edu/products/CHIRPS/v3.0/monthly/global/tifs/"

MODEL_VERSION = "cnn-lstm-spi3-v1"

COASTAL_STATES = {
    "Gujarat", "Maharashtra", "Goa", "Karnataka", "Kerala",
    "Tamil Nadu", "Andhra Pradesh", "Odisha", "West Bengal",
}

REGIONS = {
    "Maharashtra": "Western Coast", "Gujarat": "North-Western Coast",
    "Goa": "Central-Western Shelf", "Karnataka": "Canara Coast",
    "Kerala": "Malabar Coast", "Tamil Nadu": "Coromandel Coast",
    "Andhra Pradesh": "Northern Circars", "Odisha": "Eastern Maritime Shelf",
    "West Bengal": "Gangetic Delta",
}


def ensure_dirs() -> None:
    ARTIFACT_DIR.mkdir(parents=True, exist_ok=True)
    DATA_DIR.mkdir(parents=True, exist_ok=True)
