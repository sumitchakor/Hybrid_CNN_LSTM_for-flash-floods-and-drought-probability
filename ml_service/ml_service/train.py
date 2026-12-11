"""Train the hybrid CNN-LSTM and write the artifacts the live service loads.

    python -m ml_service.train --mode synthetic      # offline demo model (no internet needed)
    python -m ml_service.train --mode real           # CHIRPS v3 + NOAA ONI (downloads ~300 months once)

Outputs in ml_service/artifacts/: model.keras, norm.npz, meta.json, metrics.csv
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import time

import numpy as np

from . import config as C
from . import features as F
from .pipeline import derived, load_dataset, ym_str
from .data_sources import index_to_ym


def ridge_baseline(A_tr, Y_tr, A_te, lam=1.0):
    """Per-output ridge on the last month's ONI/harmonics/state SPI (the notebook's oni_ridge idea)."""
    X_tr = np.c_[np.ones(len(A_tr)), A_tr[:, -1, :], A_tr[:, -2, 0]]
    X_te = np.c_[np.ones(len(A_te)), A_te[:, -1, :], A_te[:, -2, 0]]
    reg = lam * np.eye(X_tr.shape[1]); reg[0, 0] = 0
    W = np.linalg.solve(X_tr.T @ X_tr + reg, X_tr.T @ Y_tr)
    return X_te @ W


def skill_table(Y, preds: dict, names, n_states):
    rows = []
    coastal_idx = [i for i, n in enumerate(names) if n in C.COASTAL_STATES]
    for li, L in enumerate(C.LEADS):
        sl = slice(li * n_states, (li + 1) * n_states)
        mse_clim = np.mean(Y[:, sl] ** 2)
        mse_clim_c = np.mean(Y[:, sl][:, coastal_idx] ** 2)
        for name, P in preds.items():
            e = (P[:, sl] - Y[:, sl]) ** 2
            rows.append(dict(model=name, lead=L,
                             mse=float(e.mean()),
                             msess_all=float(1 - e.mean() / mse_clim),
                             msess_coastal=float(1 - e[:, coastal_idx].mean() / mse_clim_c)))
    return rows


def main(argv=None):
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--mode", choices=["synthetic", "real"], default="synthetic")
    ap.add_argument("--epochs", type=int, default=120)
    ap.add_argument("--seed", type=int, default=0)
    ap.add_argument("--n-test", type=int, default=36, help="held-out final months for skill scores")
    ap.add_argument("--n-val", type=int, default=36, help="validation months (early stopping, sigma)")
    ap.add_argument("--no-download", action="store_true", help="use cached ONI/CHIRPS only")
    ap.add_argument("--chirps-tif-dir", default=None,
                    help="(real mode) folder of CHIRPS GeoTIFFs you already downloaded, e.g. the "
                         "notebook's oni_modelling-main/data/india_clean - imported before any download")
    args = ap.parse_args(argv)

    from .model import build_hybrid   # import TensorFlow only when training
    import tensorflow as tf

    C.ensure_dirs()
    t0 = time.time()
    if args.chirps_tif_dir:
        from .data_sources import import_local_tifs
        print(f"Importing CHIRPS GeoTIFFs from {args.chirps_tif_dir}: {import_local_tifs(args.chirps_tif_dir)} new months")
    print(f"[1/5] Loading data (mode={args.mode}) ...", flush=True)
    ds = load_dataset(args.mode, refresh_remote=not args.no_download, verbose=True)
    T, nS = ds.T, len(ds.names)
    print(f"      {T} months {C.Y0}-01 .. {ym_str(ds.last_ym)}, {nS} states, ONI: {ds.oni_source}")
    min_months = args.n_test + args.n_val + 12 * 10
    if T < min_months:
        raise SystemExit(
            f"Only {T} months of data (need >= {min_months}: 10 training years + validation + test). "
            "The CHIRPS download is incomplete - run the same command again to resume it.")

    origins = np.arange(F.first_valid_origin(), T - max(C.LEADS))
    n_te, n_va = args.n_test, args.n_val
    o_tr, o_va, o_te = origins[:-(n_te + n_va)], origins[-(n_te + n_va):-n_te], origins[-n_te:]
    train_last = int(o_tr[-1] + max(C.LEADS))          # last month any training target touches

    print("[2/5] Fitting climatology + SPI-3 gamma parameters on the training period ...", flush=True)
    mu, sd = F.clim_stats(ds.R, train_last)
    spi_params = F.spi_fit(ds.state_acc, train_last)
    missing = float(np.isnan(spi_params[:, :, 1]).mean())
    if missing > 0.1:
        raise SystemExit(f"SPI-3 could not be fitted for {missing:.0%} of state-months - not enough valid rainfall data.")
    Z, spi, aux = derived(ds, mu, sd, spi_params)

    def xy(o):
        fr, A = F.make_samples(Z, ds.land, aux, o)
        return fr, A, F.make_targets(spi, o)

    Xtr, Atr, Ytr = xy(o_tr); Xva, Ava, Yva = xy(o_va); Xte, Ate, Yte = xy(o_te)
    print(f"      samples train={len(o_tr)} val={len(o_va)} test={len(o_te)}")

    print("[3/5] Training hybrid CNN-LSTM ...", flush=True)
    model = build_hybrid(aux.shape[1], nS, seed=args.seed)
    cb = [tf.keras.callbacks.EarlyStopping(monitor="val_loss", patience=15, restore_best_weights=True),
          tf.keras.callbacks.ReduceLROnPlateau(monitor="val_loss", factor=0.5, patience=6, min_lr=1e-4)]
    hist = model.fit([Xtr, Atr], Ytr, validation_data=([Xva, Ava], Yva),
                     epochs=args.epochs, batch_size=16, callbacks=cb, verbose=2)

    print("[4/5] Calibrating uncertainty and scoring on held-out months ...", flush=True)
    P_va = model.predict([Xva, Ava], verbose=0)
    sigma = np.maximum(np.sqrt(np.mean((P_va - Yva) ** 2, axis=0)), C.SIGMA_FLOOR).astype(np.float32)
    P_te = model.predict([Xte, Ate], verbose=0)
    persist = np.tile(np.stack([spi[t] for t in o_te]), (1, len(C.LEADS)))
    ridge = ridge_baseline(np.concatenate([Atr, Ava]), np.concatenate([Ytr, Yva]), Ate)
    rows = skill_table(Yte, {"cnn_lstm": P_te, "persistence": np.nan_to_num(persist),
                             "oni_ridge": ridge, "climatology": np.zeros_like(Yte)}, ds.names, nS)
    for r in rows:
        if r["model"] != "climatology":
            print(f"      lead {r['lead']}  {r['model']:<12} MSESS all={r['msess_all']:+.3f} coastal={r['msess_coastal']:+.3f}")

    print("[5/5] Saving artifacts ...", flush=True)
    model.save(C.ARTIFACT_DIR / "model.keras")
    np.savez_compressed(C.ARTIFACT_DIR / "norm.npz", mu=mu, sd=sd, spi_params=spi_params, sigma=sigma)
    with open(C.ARTIFACT_DIR / "metrics.csv", "w", encoding="utf-8") as f:
        f.write("model,lead,mse,msess_all,msess_coastal\n")
        for r in rows:
            f.write(f"{r['model']},{r['lead']},{r['mse']:.4f},{r['msess_all']:.4f},{r['msess_coastal']:.4f}\n")
    meta = {
        "model_version": C.MODEL_VERSION,
        "training_mode": args.mode,
        "is_demo": args.mode != "real",
        "note": ("Trained on SYNTHETIC rainfall (offline demo). Retrain with --mode real for observed CHIRPS data."
                 if args.mode != "real" else "Trained on CHIRPS v3 monthly rainfall and NOAA CPC ONI."),
        "trained_at": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
        "data_start": f"{C.Y0}-01", "data_end": ym_str(ds.last_ym),
        "train_period_end": ym_str(index_to_ym(train_last)),
        "test_origins": [ym_str(index_to_ym(int(o_te[0]))), ym_str(index_to_ym(int(o_te[-1])))],
        "oni_source": ds.oni_source,
        "states": ds.names, "leads": list(C.LEADS), "hist_months": C.HIST,
        "grid": {"res_deg": C.RES, "lat": [C.LAT_MIN, C.LAT_MAX], "lon": [C.LON_MIN, C.LON_MAX]},
        "epochs_run": len(hist.history["loss"]),
        "best_val_loss": float(min(hist.history["val_loss"])),
        "metrics": rows,
        "train_seconds": round(time.time() - t0, 1),
    }
    (C.ARTIFACT_DIR / "meta.json").write_text(json.dumps(meta, indent=2), encoding="utf-8")
    print(f"Done in {meta['train_seconds']} s -> {C.ARTIFACT_DIR}")
    return meta


if __name__ == "__main__":
    main()
