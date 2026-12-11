"""Load rainfall + ONI for a mode and derive every quantity the model needs."""
from __future__ import annotations

import warnings
from dataclasses import dataclass

import numpy as np

from . import config as C
from . import data_sources as D
from . import features as F
from .geo import load_state_masks, state_means


@dataclass
class Dataset:
    mode: str
    R: np.ndarray            # [T,H,W] monthly rainfall, mm (NaN off-land)
    oni: np.ndarray          # [T]
    oni_source: str
    last_ym: tuple           # (year, month) of the last month in R
    names: list
    masks: np.ndarray        # [S,H,W]
    centroids: np.ndarray    # [S,2] lat, lon
    land: np.ndarray         # [H,W]
    state_rain: np.ndarray   # [T,S] state-mean monthly rainfall (mm)
    state_acc: np.ndarray    # [T,S] 3-month accumulation (mm)

    @property
    def T(self) -> int:
        return self.R.shape[0]


def load_dataset(mode: str, refresh_remote: bool = False, verbose: bool = False) -> Dataset:
    names, masks, cents, land = load_state_masks()
    if mode == "real":
        if refresh_remote:
            D.fetch_oni()
            D.update_chirps(verbose=verbose)
        R, last_ym = D.load_chirps_cache()
        oni, oni_src = D.load_oni(R.shape[0], allow_synthetic=False)
    elif mode == "synthetic":
        if refresh_remote:
            D.fetch_oni()
        R, oni, oni_src, last_ym = D.synthetic_dataset()
    else:
        raise ValueError(f"unknown mode {mode!r} (use 'synthetic' or 'real')")
    masks = _repair_masks(R, masks, cents)
    with warnings.catch_warnings():
        warnings.simplefilter("ignore", RuntimeWarning)
        srain = state_means(R, masks)
    srain = np.nan_to_num(srain, nan=0.0)
    return Dataset(mode, R, oni, oni_src, last_ym, names, masks, cents, land,
                   srain, F.accumulate(srain))


def _repair_masks(R, masks, cents):
    """A state whose cells have no rainfall data (e.g. Lakshadweep's islands fall on
    CHIRPS ocean pixels) is represented by the nearest grid cell that does have data."""
    from .geo import cell_centres
    valid = np.isfinite(R).mean(0) > 0.9
    if not valid.any():
        return masks
    lats, lons = cell_centres()
    lon_g, lat_g = np.meshgrid(lons, lats)
    masks = masks.copy()
    for s in range(masks.shape[0]):
        if (masks[s] & valid).any():
            continue
        lat_c, lon_c = cents[s]
        d = np.where(valid, (lat_g - lat_c) ** 2 + (lon_g - lon_c) ** 2, np.inf)
        i, j = np.unravel_index(np.argmin(d), d.shape)
        masks[s] = False
        masks[s, i, j] = True
    return masks


def derived(ds: Dataset, mu, sd, spi_params):
    """Z fields, state SPI-3 and auxiliary vectors from fitted normalisers."""
    Z = F.zscore_fields(ds.R, mu, sd, ds.land)
    spi = F.spi_transform(ds.state_acc, spi_params)
    aux = F.aux_features(ds.oni, spi)
    return Z, spi, aux


def climate_phase(oni_value: float) -> str:
    if oni_value >= 0.5:
        return f"El Niño (ONI {oni_value:+.2f})"
    if oni_value <= -0.5:
        return f"La Niña (ONI {oni_value:+.2f})"
    return f"ENSO-neutral (ONI {oni_value:+.2f})"


def ym_add(ym, k):
    y, m = ym
    i = y * 12 + (m - 1) + k
    return i // 12, i % 12 + 1


def ym_str(ym) -> str:
    return f"{ym[0]}-{ym[1]:02d}"
