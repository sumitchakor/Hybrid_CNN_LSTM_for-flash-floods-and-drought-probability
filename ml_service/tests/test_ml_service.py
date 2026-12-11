"""Unit + integration tests for the CNN-LSTM forecast service.

Run from ml_service/:   python -m pytest -q
"""
import json

import numpy as np
import pytest

from ml_service import config as C
from ml_service import data_sources as D
from ml_service import features as F
from ml_service.geo import load_state_masks, state_means

ARTIFACTS_PRESENT = (C.ARTIFACT_DIR / "model.keras").exists()


# ------------------------------------------------------------------ geometry
def test_state_masks_cover_all_36_states_and_uts():
    names, masks, cents, land = load_state_masks()
    assert len(names) == 36
    assert masks.shape == (36, C.H, C.W)
    assert all(m.any() for m in masks), "every state must own at least one grid cell"
    assert C.COASTAL_STATES <= set(names)
    k = names.index("Kerala")
    lat, lon = cents[k]
    assert 8 < lat < 13 and 74 < lon < 78


def test_state_means_nan_aware():
    names, masks, _, _ = load_state_masks()
    f = np.ones((2, C.H, C.W), np.float32)
    f[1] = np.nan
    out = state_means(f, masks)
    assert np.allclose(out[0], 1.0)
    assert np.isnan(out[1]).all()


# ------------------------------------------------------------------ data
def test_parse_oni_places_values_at_season_end():
    txt = "SEAS  YR   TOTAL   ANOM\nDJF 2001 25.0 -0.68\nNDJ 2001 26.0 -0.30\nJJA 2002 27.5 0.80\n"
    ser = D.parse_oni(txt, 30)
    assert ser[D.month_index(2001, 2)] == pytest.approx(-0.68)
    assert ser[D.month_index(2002, 1)] == pytest.approx(-0.30)   # NDJ 2001 -> Jan 2002
    assert ser[D.month_index(2002, 8)] == pytest.approx(0.80)


def test_regrid_block_mean_and_nan_rule():
    a = np.arange(100, dtype=np.float32).reshape(10, 10)
    a[:5, :5] = np.nan                       # whole first block missing
    r = D.regrid(a, 5)
    assert r.shape == (2, 2)
    assert np.isnan(r[0, 0])
    assert r[1, 1] == pytest.approx(a[5:, 5:].mean())


def test_read_chirps_geotiff_window(tmp_path):
    """A synthetic CHIRPS-like GeoTIFF (0.05 deg, wider than India) is clipped + regridded."""
    rasterio = pytest.importorskip("rasterio")
    from rasterio.transform import from_origin
    W, H = int(40 / 0.05), int(40 / 0.05)                  # 60E..100E, 40N..0N
    data = np.full((H, W), 100.0, np.float32)
    data[:, :20] = -9999                                   # nodata strip far west (outside window)
    tr = from_origin(60.0, 40.0, 0.05, 0.05)
    p = tmp_path / "chirps-v3.0.2020.07.tif"
    with rasterio.open(p, "w", driver="GTiff", height=H, width=W, count=1, dtype="float32",
                       crs="EPSG:4326", transform=tr, nodata=-9999) as dst:
        dst.write(data, 1)
    g = D.read_chirps_tif(str(p))
    assert g.shape == (C.H, C.W)
    assert np.nanmean(g) == pytest.approx(100.0)
    g2 = D.read_chirps_tif(p.read_bytes())               # in-memory path used by downloads
    assert np.allclose(g, g2, equal_nan=True)


def test_synthetic_rainfall_has_monsoon_structure():
    T = 48
    oni = np.zeros(T, np.float32)
    R = D.make_synthetic_rainfall(T, oni, seed=1)
    names, masks, _, land = load_state_masks()
    sr = state_means(R, masks)
    kl, rj = names.index("Kerala"), names.index("Rajasthan")
    jul = sr[6::12]; jan = sr[0::12]
    assert (jul[:, kl] > 3 * jan[:, kl]).all()            # SW-monsoon peak
    assert jul[:, kl].mean() > 2 * jul[:, rj].mean()      # Ghats wetter than Thar
    assert np.isnan(R[:, ~land]).all()


# ------------------------------------------------------------------ features
def test_spi_is_approximately_standard_normal():
    rng = np.random.default_rng(0)
    T, S = 360, 3
    acc = rng.gamma(2.0, 50.0, size=(T, S))
    params = F.spi_fit(acc, T - 1)
    spi = F.spi_transform(acc, params)
    assert abs(np.nanmean(spi)) < 0.1
    assert 0.85 < np.nanstd(spi) < 1.15


def test_sample_and_target_shapes():
    T, S = 40, 36
    Z = np.zeros((T, C.H, C.W), np.float32)
    land = np.ones((C.H, C.W), bool)
    aux = np.zeros((T, 3 + S), np.float32)
    spi = np.zeros((T, S))
    origins = [10, 11]
    fr, A = F.make_samples(Z, land, aux, origins)
    Y = F.make_targets(spi, origins)
    assert fr.shape == (2, C.HIST, C.H, C.W, 2)
    assert A.shape == (2, C.HIST, 3 + S)
    assert Y.shape == (2, S * len(C.LEADS))


# ------------------------------------------------------------------ model + service
def test_hybrid_model_builds_and_predicts():
    from ml_service.model import build_hybrid
    m = build_hybrid(n_aux=39, n_states=36)
    out = m.predict([np.zeros((1, C.HIST, C.H, C.W, 2), np.float32),
                     np.zeros((1, C.HIST, 39), np.float32)], verbose=0)
    assert out.shape == (1, 36 * len(C.LEADS))
    names = [l.name for l in m.layers]
    assert "cnn_per_month" in names and "lstm" in names


@pytest.mark.skipif(not ARTIFACTS_PRESENT, reason="train the model first")
def test_forecaster_live_output_contract():
    from ml_service.predictor import Forecaster
    fc = Forecaster().load().refresh(fetch_remote=False)
    assert len(fc["states"]) == 36
    for s in fc["states"]:
        p = s["prediction"]
        assert 0 <= p["floodProbability"] <= 100 and 0 <= p["droughtProbability"] <= 100
        assert s["environmental"]["rainfall"] >= 0
        assert [l["lead"] for l in s["forecast"]] == list(C.LEADS)
        assert -90 <= s["spatial"]["latitude"] <= 90
    meta = json.loads((C.ARTIFACT_DIR / "meta.json").read_text())
    assert fc["isDemo"] == meta["is_demo"]


@pytest.mark.skipif(not ARTIFACTS_PRESENT, reason="train the model first")
def test_fastapi_endpoints():
    from fastapi.testclient import TestClient
    from ml_service.server import app
    with TestClient(app) as client:
        h = client.get("/health").json()
        assert h["status"] == "ok" and h["modelLoaded"]
        allfc = client.get("/forecast").json()
        assert len(allfc["states"]) == 36
        one = client.get("/forecast/kerala")
        assert one.status_code == 200 and one.json()["state"] == "Kerala"
        assert client.get("/forecast/Atlantis").status_code == 404
        h = client.get("/history/Kerala?months=24").json()
        assert len(h["months"]) == 24 == len(h["rainfallMm"]) == len(h["normalMm"]) == len(h["spi3"]) == len(h["oni"])
        assert h["months"][-1] == allfc["dataThrough"] and len(h["forecast"]) == 3
        assert client.get("/history/Atlantis").status_code == 404
        r = client.post("/refresh")
        assert r.status_code == 200 and r.json()["status"] == "refreshed"
        assert "metrics" in client.get("/model").json()


def test_training_smoke(tmp_path, monkeypatch):
    """Two-epoch training run writes loadable artifacts (does not touch the real ones)."""
    from ml_service import train
    monkeypatch.setattr(C, "ARTIFACT_DIR", tmp_path)
    meta = train.main(["--mode", "synthetic", "--epochs", "2", "--no-download"])
    assert (tmp_path / "model.keras").exists() and (tmp_path / "norm.npz").exists()
    assert meta["is_demo"] is True and len(meta["states"]) == 36
    from ml_service.predictor import Forecaster
    fc = Forecaster(artifact_dir=tmp_path).load().refresh(fetch_remote=False)
    assert len(fc["states"]) == 36


def test_import_local_tifs_and_real_mode_training(tmp_path, monkeypatch):
    """Real-mode code path offline: notebook-style GeoTIFFs -> cache -> train --mode real."""
    rasterio = pytest.importorskip("rasterio")
    from rasterio.transform import from_origin
    from ml_service import train
    monkeypatch.setattr(C, "DATA_DIR", tmp_path / "data")
    monkeypatch.setattr(C, "ARTIFACT_DIR", tmp_path / "artifacts")
    C.ensure_dirs()

    # two clipped GeoTIFFs like the notebook's data/india_clean (0.05 deg, India extent)
    tif_dir = tmp_path / "india_clean"; tif_dir.mkdir()
    for m in (1, 2):
        arr = np.full((620, 600), 10.0 * m, np.float32)
        with rasterio.open(tif_dir / f"chirps-v3.0.2001.{m:02d}.tif", "w", driver="GTiff", height=620, width=600,
                           count=1, dtype="float32", crs="EPSG:4326",
                           transform=from_origin(68.0, 37.0, 0.05, 0.05), nodata=-9999) as dst:
            dst.write(arr, 1)
    assert D.import_local_tifs(tif_dir) == 2
    assert np.nanmean(np.load(D.chirps_dir() / "2001-02.npy")) == pytest.approx(20.0)

    # fill 13 years of cache with synthetic fields + an ONI table, then train in real mode
    T = 156
    oni = D.synthetic_oni(T)
    R = D.make_synthetic_rainfall(T, oni, seed=3)
    for i in range(T):
        y, m = D.index_to_ym(i)
        np.save(D.chirps_dir() / f"{y}-{m:02d}.npy", R[i])
    lines = ["SEAS  YR   TOTAL   ANOM"]
    for i in range(T):
        y, m = D.index_to_ym(i)
        s = [k for k, v in D.SEAS_LAST.items() if v == m][0]
        lines.append(f"{s} {y - (1 if s == 'NDJ' else 0)} 27.0 {oni[i]:.2f}")
    D.oni_cache_path().write_text("\n".join(lines))
    meta = train.main(["--mode", "real", "--epochs", "1", "--no-download", "--n-test", "12", "--n-val", "12"])
    assert meta["training_mode"] == "real" and meta["is_demo"] is False
    assert meta["oni_source"].startswith("NOAA")
    assert meta["data_end"] == "2013-12"
    norm = np.load(tmp_path / "artifacts" / "norm.npz")
    assert np.isnan(norm["spi_params"][:, :, 1]).mean() < 0.1     # SPI fitted -> non-trivial targets


def test_island_state_without_rain_data_uses_nearest_valid_cell():
    """Lakshadweep's cells are ocean in CHIRPS (NaN): its series must come from the nearest valid cell."""
    from ml_service.pipeline import _repair_masks
    names, masks, cents, land = load_state_masks()
    k = names.index("Lakshadweep")
    R = np.full((24, C.H, C.W), 50.0, np.float32)
    R[:, masks[k]] = np.nan
    fixed = _repair_masks(R, masks, cents)
    assert fixed[k].sum() == 1 and np.isfinite(R[:, fixed[k]]).all()
    assert (fixed[names.index("Kerala")] == masks[names.index("Kerala")]).all()


def test_training_refuses_incomplete_download(tmp_path, monkeypatch):
    """A partial CHIRPS cache must stop training with a clear message, not train on all-zero SPI."""
    from ml_service import train
    monkeypatch.setattr(C, "DATA_DIR", tmp_path / "data")
    monkeypatch.setattr(C, "ARTIFACT_DIR", tmp_path / "artifacts")
    C.ensure_dirs(); D.chirps_dir().mkdir(parents=True)
    T = 158                                             # 2001-01 .. 2014-02, the case seen in practice
    oni = D.synthetic_oni(T)
    R = D.make_synthetic_rainfall(T, oni, seed=2)
    for i in range(T):
        y, m = D.index_to_ym(i)
        np.save(D.chirps_dir() / f"{y}-{m:02d}.npy", R[i])
    lines = ["SEAS  YR   TOTAL   ANOM"]
    for i in range(T):
        y, m = D.index_to_ym(i)
        s = [k for k, v in D.SEAS_LAST.items() if v == m][0]
        lines.append(f"{s} {y - (1 if s == 'NDJ' else 0)} 27.0 {oni[i]:.2f}")
    D.oni_cache_path().write_text("\n".join(lines))
    with pytest.raises(SystemExit, match="incomplete"):
        train.main(["--mode", "real", "--epochs", "1", "--no-download"])
    assert not (tmp_path / "artifacts" / "model.keras").exists()
