"""Input data: NOAA ONI, CHIRPS v3 monthly rainfall, and an offline synthetic generator.

* ``real`` mode  - downloads ONI (NOAA CPC) and CHIRPS v3 monthly GeoTIFFs, exactly
  the sources used in ``chirps_oni_full_pipeline.ipynb``, and caches each month as a
  small 0.25 deg ``.npy`` on disk so later refreshes only fetch new months.
* ``synthetic`` mode - builds a physically-shaped, ONI-coupled rainfall field
  (monsoon seasonality, Western-Ghats / NE / Coromandel maxima, ENSO
  teleconnection, spatially correlated persistence). It exists so the whole
  stack can be trained and demonstrated with no internet; it is NOT observed data.
"""
from __future__ import annotations

import datetime as dt
import time
from pathlib import Path

import numpy as np

from . import config as C
from .geo import cell_centres, load_state_masks

SEAS_LAST = {"DJF": 2, "JFM": 3, "FMA": 4, "MAM": 5, "AMJ": 6, "MJJ": 7,
             "JJA": 8, "JAS": 9, "ASO": 10, "SON": 11, "OND": 12, "NDJ": 1}


# ----------------------------------------------------------------------------- time
def month_index(year: int, month: int) -> int:
    return (year - C.Y0) * 12 + (month - 1)


def index_to_ym(i: int):
    return C.Y0 + i // 12, i % 12 + 1


def last_complete_month(today: dt.date | None = None):
    today = today or dt.date.today()
    y, m = today.year, today.month - 1
    if m == 0:
        y, m = y - 1, 12
    return y, m


# ----------------------------------------------------------------------------- ONI
def oni_cache_path() -> Path:
    return C.DATA_DIR / "oni.ascii.txt"


def fetch_oni(timeout: float = 20.0) -> bool:
    """Download the latest ONI table from NOAA CPC. Returns True on success."""
    import requests
    try:
        r = requests.get(C.ONI_URL, timeout=timeout)
        r.raise_for_status()
        txt = r.text
        if "SEAS" not in txt or "ANOM" not in txt:
            return False
        C.DATA_DIR.mkdir(parents=True, exist_ok=True)
        oni_cache_path().write_text(txt, encoding="utf-8")
        return True
    except Exception:
        return False


def parse_oni(text: str, T: int) -> np.ndarray:
    """ONI table -> monthly series aligned to Y0 (value stored at the season's last month)."""
    ser = np.full(T, np.nan, np.float32)
    for line in text.splitlines():
        parts = line.split()
        if len(parts) < 4 or parts[0] not in SEAS_LAST:
            continue
        try:
            yr, anom = int(parts[1]), float(parts[3])
        except ValueError:
            continue
        yy = yr + (1 if parts[0] == "NDJ" else 0)
        i = month_index(yy, SEAS_LAST[parts[0]])
        if 0 <= i < T:
            ser[i] = anom
    return ser


def synthetic_oni(T: int, seed: int = 11) -> np.ndarray:
    """AR(2) quasi-periodic (~4 yr) ENSO-like index with std ~0.85."""
    rng = np.random.default_rng(seed)
    x = np.zeros(T + 24)
    for t in range(2, T + 24):
        x[t] = 1.86 * x[t - 1] - 0.885 * x[t - 2] + rng.normal(0, 0.13)
    x = x[24:]
    return (x / x.std() * 0.85).astype(np.float32)


def load_oni(T: int, allow_synthetic: bool = True):
    """Return (oni[T], source_label). Trailing gaps are filled by persistence."""
    src = "NOAA CPC ONI"
    path = oni_cache_path()
    ser = parse_oni(path.read_text(encoding="utf-8"), T) if path.exists() else np.full(T, np.nan, np.float32)
    if np.isfinite(ser).sum() < 24:
        if not allow_synthetic:
            raise RuntimeError("ONI not available: run with internet access so NOAA CPC can be reached")
        return synthetic_oni(T), "synthetic ONI (offline)"
    # leading months (before first full season) -> early mean; trailing months -> persistence
    first = int(np.argmax(np.isfinite(ser)))
    ser[:first] = np.nanmean(ser[first:first + 12])
    for t in range(1, T):
        if not np.isfinite(ser[t]):
            ser[t] = ser[t - 1]
            src = "NOAA CPC ONI (latest value persisted)"
    return ser.astype(np.float32), src


# ----------------------------------------------------------------------------- CHIRPS
def chirps_dir() -> Path:
    return C.DATA_DIR / "chirps_025"


def regrid(a: np.ndarray, b: int) -> np.ndarray:
    """Block-mean regridding (same rule as the notebook: >= half the block valid)."""
    Hn, Wn = (a.shape[0] // b) * b, (a.shape[1] // b) * b
    a = a[:Hn, :Wn].reshape(Hn // b, b, Wn // b, b)
    ok = np.isfinite(a)
    cnt = ok.sum((1, 3))
    s = np.where(ok, a, 0).sum((1, 3))
    return np.where(cnt >= (b * b) / 2, s / np.maximum(cnt, 1), np.nan).astype(np.float32)


def read_chirps_tif(path_or_bytes) -> np.ndarray:
    """Read a CHIRPS (global or regional) GeoTIFF and return the 0.25 deg India grid [H,W]."""
    import rasterio
    from rasterio.io import MemoryFile
    from rasterio.windows import from_bounds

    def _read(src):
        win = from_bounds(C.LON_MIN, C.LAT_MIN, C.LON_MAX, C.LAT_MAX, transform=src.transform)
        hi, wi = C.H * C.BLOCK, C.W * C.BLOCK
        a = src.read(1, window=win, out_shape=(hi, wi), boundless=True,
                     fill_value=-9999, resampling=rasterio.enums.Resampling.nearest).astype(np.float32)
        if src.nodata is not None:
            a[a == src.nodata] = np.nan
        a[a < -1000] = np.nan
        return regrid(a, C.BLOCK)

    if isinstance(path_or_bytes, (bytes, bytearray)):
        with MemoryFile(path_or_bytes) as mf, mf.open() as src:
            return _read(src)
    with rasterio.open(path_or_bytes) as src:
        return _read(src)


def fetch_chirps_month(year: int, month: int, timeout: float = 300.0) -> str:
    """Download one CHIRPS v3 month if not cached. Returns 'cached'|'ok'|'missing'|'error'."""
    import requests
    out = chirps_dir() / f"{year}-{month:02d}.npy"
    if out.exists():
        return "cached"
    fn = f"chirps-v3.0.{year}.{month:02d}.tif"
    try:
        r = requests.get(C.CHIRPS_URL + fn, timeout=timeout)
        if r.status_code == 404:
            return "missing"
        r.raise_for_status()
        grid = read_chirps_tif(r.content)
    except Exception:
        return "error"
    chirps_dir().mkdir(parents=True, exist_ok=True)
    np.save(out, grid)
    return "ok"


def update_chirps(until=None, verbose: bool = True) -> int:
    """Fetch every month from Y0 to `until` (default last complete month). Returns #new months."""
    yN, mN = until or last_complete_month()
    new = 0
    for i in range(month_index(yN, mN) + 1):
        y, m = index_to_ym(i)
        st = fetch_chirps_month(y, m)
        tries = 1
        while st == "error" and tries < 4:          # transient network errors: retry before giving up
            if verbose:
                print(f"  CHIRPS {y}-{m:02d}: network error, retry {tries}/3 ...", flush=True)
            time.sleep(5 * tries)
            st = fetch_chirps_month(y, m)
            tries += 1
        if st == "ok":
            new += 1
            if verbose:
                print(f"  CHIRPS {y}-{m:02d} downloaded", flush=True)
        elif st in ("missing", "error"):
            if verbose:
                print(f"  CHIRPS {y}-{m:02d}: {st} - stopping here", flush=True)
            break
    return new


def import_local_tifs(folder) -> int:
    """Convert CHIRPS GeoTIFFs already on disk (e.g. the notebook's data/india_clean or
    data/chirps_raw folders, files named chirps-v3.0.YYYY.MM.tif) into the 0.25 deg cache."""
    import re
    n = 0
    chirps_dir().mkdir(parents=True, exist_ok=True)
    for f in sorted(Path(folder).glob("chirps-v3.0.*.tif")):
        m = re.match(r"chirps-v3\.0\.(\d{4})\.(\d{2})\.tif$", f.name)
        if not m:
            continue
        out = chirps_dir() / f"{m.group(1)}-{m.group(2)}.npy"
        if not out.exists():
            np.save(out, read_chirps_tif(str(f)))
            n += 1
    return n


def load_chirps_cache():
    """Stack contiguous cached months from Y0. Returns (R[T,H,W], (last_year, last_month))."""
    frames, i = [], 0
    while True:
        y, m = index_to_ym(i)
        f = chirps_dir() / f"{y}-{m:02d}.npy"
        if not f.exists():
            break
        frames.append(np.load(f)); i += 1
    if len(frames) < 12 * 8:
        raise RuntimeError(
            f"Only {len(frames)} CHIRPS months cached in {chirps_dir()}; need >= 96. "
            "Run `python -m ml_service.train --mode real` with internet access.")
    _, _, _, land = load_state_masks()
    R = np.stack(frames).astype(np.float32)
    R[:, ~land] = np.nan
    return R, index_to_ym(len(frames) - 1)


# ----------------------------------------------------------------------------- synthetic
def _blob(lat_g, lon_g, lat0, lon0, slat, slon):
    return np.exp(-(((lat_g - lat0) / slat) ** 2 + ((lon_g - lon0) / slon) ** 2))


def _smooth_noise(rng, shape, sigma):
    from scipy.ndimage import gaussian_filter
    n = gaussian_filter(rng.normal(size=shape), sigma=sigma, mode="nearest")
    return n / (n.std() + 1e-9)


def make_synthetic_rainfall(T: int, oni: np.ndarray, seed: int = 7) -> np.ndarray:
    """Monthly rainfall [T,H,W] in mm with Indian-monsoon structure and lagged ONI response."""
    rng = np.random.default_rng(seed)
    lats, lons = cell_centres()
    lon_g, lat_g = np.meshgrid(lons, lats)
    _, _, _, land = load_state_masks()

    # Spatial climatology patterns (mm / month at peak)
    coast_lon = 72.8 + (19.0 - lat_g) * 0.37                            # Konkan -> Malabar coastline
    ghats = np.exp(-(((lon_g - coast_lon - 0.5) / 0.9) ** 2)) * np.exp(-(((lat_g - 14.0) / 7.5) ** 4))
    sw = (60 + 900 * ghats
          + 560 * _blob(lat_g, lon_g, 25.8, 92.5, 2.6, 3.0)           # NE India / Meghalaya
          + 260 * _blob(lat_g, lon_g, 22.0, 86.0, 4.0, 4.0)           # Odisha / Bengal / Jharkhand
          + 200 * _blob(lat_g, lon_g, 23.0, 79.5, 4.5, 6.0)           # central India
          + 120 * _blob(lat_g, lon_g, 30.5, 78.5, 2.0, 2.0)           # Uttarakhand / HP foothills
          - 120 * _blob(lat_g, lon_g, 11.0, 78.8, 2.5, 1.8)           # Tamil Nadu rain shadow
          - 90 * _blob(lat_g, lon_g, 27.0, 71.5, 3.5, 3.0)            # Thar desert
          - 140 * _blob(lat_g, lon_g, 34.5, 77.5, 2.0, 3.0))          # Ladakh (cold desert)
    sw = np.clip(sw, 8, None)
    ne = 15 + 260 * _blob(lat_g, lon_g, 11.5, 79.5, 3.0, 1.8) + 120 * _blob(lat_g, lon_g, 9.5, 77.0, 2.0, 1.5)
    wd = 8 + 70 * _blob(lat_g, lon_g, 32.8, 75.5, 1.8, 2.2)          # western disturbances (DJF)

    sw_season = np.array([0.02, 0.02, 0.04, 0.08, 0.18, 0.75, 1.0, 0.92, 0.6, 0.22, 0.06, 0.03])
    ne_season = np.array([0.20, 0.08, 0.05, 0.06, 0.12, 0.10, 0.08, 0.08, 0.15, 0.80, 1.0, 0.55])
    wd_season = np.array([1.0, 1.0, 0.8, 0.5, 0.25, 0.1, 0.05, 0.05, 0.05, 0.15, 0.35, 0.8])

    # ENSO teleconnection patterns: El Nino -> deficient JJAS over most of India,
    # slightly enhanced OND over the Coromandel coast.
    tele_sw = -(0.30 + 0.20 * _blob(lat_g, lon_g, 20.0, 77.0, 7.0, 8.0))
    tele_ne = 0.25 * _blob(lat_g, lon_g, 11.5, 79.5, 3.5, 2.5)

    R = np.zeros((T, C.H, C.W), np.float32)
    noise = np.zeros((C.H, C.W))
    for t in range(T):
        mth = t % 12
        clim = sw * sw_season[mth] + ne * ne_season[mth] + wd * wd_season[mth]
        lag = 0.6 * oni[max(t - 1, 0)] + 0.4 * oni[max(t - 2, 0)]
        enso = lag * (tele_sw * sw_season[mth] + tele_ne * ne_season[mth])
        noise = 0.55 * noise + np.sqrt(1 - 0.55 ** 2) * _smooth_noise(rng, (C.H, C.W), 6)
        log_anom = enso + 0.32 * noise + 0.12 * rng.normal(size=(C.H, C.W))
        R[t] = np.clip(clim * np.exp(log_anom - 0.5 * 0.35 ** 2), 0, None)
    R[:, ~land] = np.nan
    return R


def synthetic_dataset(until=None, seed: int = 7):
    """Synthetic rainfall up to the last complete month, driven by real ONI when cached."""
    yN, mN = until or last_complete_month()
    T = month_index(yN, mN) + 1
    oni, oni_src = load_oni(T, allow_synthetic=True)
    R = make_synthetic_rainfall(T, oni, seed=seed)
    return R, oni, oni_src, (yN, mN)
