"""Feature engineering shared by training and live inference.

Follows the notebook recipe: per-pixel, per-calendar-month z-scores of rainfall
(CNN input), gamma SPI-3 with zero-mass correction (targets), ONI + month
harmonics (LSTM auxiliary inputs). The state-level SPI-3 of each input month is
also given to the LSTM so it can exploit the strong persistence of SPI-3.
"""
from __future__ import annotations

import warnings

import numpy as np
from scipy import stats

from . import config as C


def calendar(T: int) -> np.ndarray:
    return np.arange(T) % 12


def clim_stats(R: np.ndarray, train_last: int):
    """Per-pixel monthly mean / std from frames <= train_last -> (mu[12,H,W], sd[12,H,W])."""
    cal = calendar(R.shape[0])
    mu = np.zeros((12,) + R.shape[1:], np.float32)
    sd = np.ones((12,) + R.shape[1:], np.float32)
    for m in range(12):
        idx = np.where((np.arange(R.shape[0]) <= train_last) & (cal == m))[0]
        with warnings.catch_warnings():
            warnings.simplefilter("ignore", RuntimeWarning)
            mu[m] = np.nan_to_num(np.nanmean(R[idx], 0))
            sd[m] = np.maximum(np.nan_to_num(np.nanstd(R[idx], 0)), C.Z_FLOOR_MM)
    return mu, sd


def zscore_fields(R: np.ndarray, mu: np.ndarray, sd: np.ndarray, land: np.ndarray) -> np.ndarray:
    cal = calendar(R.shape[0])
    Z = (R - mu[cal]) / sd[cal]
    Z = np.clip(np.nan_to_num(Z, nan=0.0), -5, 5).astype(np.float32)
    return Z * land[None].astype(np.float32)


def accumulate(series: np.ndarray, k: int = C.SPI_SCALE) -> np.ndarray:
    """k-month running sum (NaN for the first k-1 months). series[T,S]."""
    out = np.full_like(series, np.nan, dtype=np.float64)
    for t in range(k - 1, series.shape[0]):
        out[t] = series[t - k + 1:t + 1].sum(0)
    return out


def spi_fit(S: np.ndarray, train_last: int) -> np.ndarray:
    """Gamma parameters per state and calendar month: params[S,12,3] = (q_zero, shape, scale)."""
    T, nS = S.shape
    cal = calendar(T)
    params = np.zeros((nS, 12, 3), np.float64)
    for s in range(nS):
        for m in range(12):
            idx = np.where((np.arange(T) <= train_last) & (cal == m) & np.isfinite(S[:, s]))[0]
            x = S[idx, s]
            q = float(np.mean(x <= 1e-6)) if len(x) else 0.0
            pos = x[x > 1e-6]
            if len(pos) < 6:
                params[s, m] = (q, np.nan, np.nan)
                continue
            a, _, sc = stats.gamma.fit(pos, floc=0)
            params[s, m] = (q, a, sc)
    return params


def spi_transform(S: np.ndarray, params: np.ndarray) -> np.ndarray:
    T, nS = S.shape
    cal = calendar(T)
    out = np.full((T, nS), np.nan)
    for s in range(nS):
        for m in range(12):
            q, a, sc = params[s, m]
            sel = (cal == m) & np.isfinite(S[:, s])
            if not np.isfinite(a):
                out[sel, s] = 0.0
                continue
            x = S[sel, s]
            Hc = np.where(x > 1e-6, q + (1 - q) * stats.gamma.cdf(x, a, scale=sc), q)
            out[sel, s] = stats.norm.ppf(np.clip(Hc, 1e-3, 1 - 1e-3))
    return out


def month_harmonics(T: int) -> np.ndarray:
    cal = calendar(T)
    return np.stack([np.sin(2 * np.pi * cal / 12), np.cos(2 * np.pi * cal / 12)], 1).astype(np.float32)


def aux_features(oni: np.ndarray, spi: np.ndarray) -> np.ndarray:
    """Per-month auxiliary vector [T, 3 + S] = ONI, sin, cos, state SPI-3."""
    T = len(oni)
    spi_f = np.nan_to_num(spi, nan=0.0).astype(np.float32)
    return np.concatenate([oni[:, None].astype(np.float32), month_harmonics(T), spi_f], 1)


def first_valid_origin() -> int:
    # SPI-3 is defined from month index SPI_SCALE-1; history needs HIST months of it.
    return C.SPI_SCALE - 1 + C.HIST - 1


def make_samples(Z: np.ndarray, land: np.ndarray, aux: np.ndarray, origins):
    """Build model inputs for forecast origins t (inputs use months t-HIST+1 .. t)."""
    h = C.HIST
    frames = np.zeros((len(origins), h, C.H, C.W, 2), np.float32)
    A = np.zeros((len(origins), h, aux.shape[1]), np.float32)
    for k, t in enumerate(origins):
        frames[k, :, :, :, 0] = Z[t - h + 1:t + 1]
        frames[k, :, :, :, 1] = land
        A[k] = aux[t - h + 1:t + 1]
    return frames, A


def make_targets(spi: np.ndarray, origins) -> np.ndarray:
    """Y[n, S*len(LEADS)] laid out lead-major: [lead1 states..., lead2 states..., ...]."""
    return np.stack([np.concatenate([spi[t + L] for L in C.LEADS]) for t in origins]).astype(np.float32)
