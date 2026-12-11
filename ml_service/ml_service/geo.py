"""Grid geometry and state masks rasterised from ``jbrobst_india.geojson``.

Row 0 of every field is the NORTHERN edge (same orientation as a GeoTIFF), so
cell (i, j) has centre latitude LAT_MAX - (i + 0.5) * RES and centre longitude
LON_MIN + (j + 0.5) * RES.
"""
from __future__ import annotations

import json
import warnings
from functools import lru_cache
from pathlib import Path

import numpy as np
from matplotlib.path import Path as MplPath

from . import config as C


def cell_centres():
    lats = C.LAT_MAX - (np.arange(C.H) + 0.5) * C.RES
    lons = C.LON_MIN + (np.arange(C.W) + 0.5) * C.RES
    return lats, lons


def _polygons(geom):
    if geom["type"] == "Polygon":
        return [geom["coordinates"]]
    if geom["type"] == "MultiPolygon":
        return geom["coordinates"]
    return []


def _rasterize(geom, lon_grid, lat_grid):
    pts = np.column_stack([lon_grid.ravel(), lat_grid.ravel()])
    inside = np.zeros(len(pts), bool)
    for poly in _polygons(geom):
        outer = MplPath(np.asarray(poly[0])[:, :2])
        hit = outer.contains_points(pts)
        for hole in poly[1:]:
            hit &= ~MplPath(np.asarray(hole)[:, :2]).contains_points(pts)
        inside |= hit
    return inside.reshape(lon_grid.shape)


def _centroid(geom):
    xs, ys = [], []
    for poly in _polygons(geom):
        ring = np.asarray(poly[0])[:, :2]
        xs.append(ring[:, 0]); ys.append(ring[:, 1])
    x = np.concatenate(xs); y = np.concatenate(ys)
    return float(np.mean(y)), float(np.mean(x))


@lru_cache(maxsize=2)
def load_state_masks(geojson_path: str | None = None):
    """Return (names, masks[S,H,W] bool, centroids[S,(lat,lon)], land[H,W] bool).

    States too small to contain a 0.25 deg cell centre (e.g. Chandigarh,
    Lakshadweep) are represented by the cell nearest their centroid; in that
    case the cell is also added to the land mask so it carries rainfall.
    """
    path = Path(geojson_path or C.GEOJSON_PATH)
    gj = json.loads(path.read_text(encoding="utf-8"))
    lats, lons = cell_centres()
    lon_grid, lat_grid = np.meshgrid(lons, lats)
    names, masks, cents = [], [], []
    for feat in gj["features"]:
        name = feat["properties"].get("ST_NM") or feat["properties"].get("name")
        m = _rasterize(feat["geometry"], lon_grid, lat_grid)
        lat_c, lon_c = _centroid(feat["geometry"])
        if not m.any():
            i = int(np.clip(np.argmin(np.abs(lats - lat_c)), 0, C.H - 1))
            j = int(np.clip(np.argmin(np.abs(lons - lon_c)), 0, C.W - 1))
            m[i, j] = True
        names.append(name); masks.append(m); cents.append((lat_c, lon_c))
    order = np.argsort(names)
    names = [names[k] for k in order]
    masks = np.stack([masks[k] for k in order])
    cents = np.asarray([cents[k] for k in order], dtype=np.float64)
    land = masks.any(0)
    return names, masks, cents, land


def state_means(fields: np.ndarray, masks: np.ndarray) -> np.ndarray:
    """fields[T,H,W] -> per-state spatial means [T,S] (NaN-aware)."""
    T = fields.shape[0]
    out = np.full((T, masks.shape[0]), np.nan, np.float64)
    for s, m in enumerate(masks):
        vals = fields[:, m]
        with warnings.catch_warnings():
            warnings.simplefilter("ignore", RuntimeWarning)   # all-NaN month -> NaN
            out[:, s] = np.nanmean(vals, axis=1) if vals.size else np.nan
    return out
