"""Hybrid CNN-LSTM network.

A TimeDistributed CNN encoder (Conv2D 16/32/64/64, stride 2 - same stack as the
notebook's SSL encoder) turns each monthly rainfall-anomaly map into a 16-d
embedding; the embeddings are concatenated with ONI, month harmonics and the
state SPI-3 vector and passed through an LSTM, whose state is decoded into
SPI-3 forecasts for every state at leads 1, 2 and 3 months. A linear skip path
from the latest month's auxiliary vector carries SPI persistence, so the
CNN-LSTM learns the spatio-temporal residual on top of it.
"""
from __future__ import annotations

import os

os.environ.setdefault("TF_CPP_MIN_LOG_LEVEL", "2")

import tensorflow as tf  # noqa: E402
from tensorflow.keras import Model, layers, regularizers  # noqa: E402

from . import config as C  # noqa: E402


def build_encoder(emb_dim: int = C.EMB_DIM) -> Model:
    inp = layers.Input((C.H, C.W, 2), name="frame")
    x = inp
    for f in (16, 32, 64, 64):                                  # 120 -> 60 -> 30 -> 15 -> 8
        x = layers.Conv2D(f, 3, strides=2, padding="same", activation="relu")(x)
    x = layers.Flatten()(x)                                     # keep spatial layout
    x = layers.Dropout(0.2)(x)
    z = layers.Dense(emb_dim, activation="tanh", name="emb",
                     kernel_regularizer=regularizers.l2(1e-4))(x)
    return Model(inp, z, name="cnn_encoder")


def build_hybrid(n_aux: int, n_states: int, seed: int = 0) -> Model:
    tf.keras.utils.set_random_seed(seed)
    frames = layers.Input((C.HIST, C.H, C.W, 2), name="frames")
    aux = layers.Input((C.HIST, n_aux), name="aux")
    emb = layers.TimeDistributed(build_encoder(), name="cnn_per_month")(frames)
    x = layers.Concatenate()([emb, aux])
    x = layers.LSTM(C.LSTM_UNITS, dropout=0.1,
                    kernel_regularizer=regularizers.l2(1e-3), name="lstm")(x)
    x = layers.Dropout(0.3)(x)
    deep = layers.Dense(n_states * len(C.LEADS), name="cnn_lstm_head")(x)
    # Linear skip path on the latest month's ONI / season / state SPI-3: lets the
    # network learn SPI persistence directly and use the CNN-LSTM for the residual.
    last = layers.Flatten(name="last_month_aux")(layers.Cropping1D((C.HIST - 1, 0))(aux))
    skip = layers.Dense(n_states * len(C.LEADS), name="linear_skip",
                        kernel_regularizer=regularizers.l2(1e-3))(last)
    out = layers.Add(name="spi3_leads")([deep, skip])
    model = Model([frames, aux], out, name="hybrid_cnn_lstm")
    model.compile(optimizer=tf.keras.optimizers.Adam(1e-3), loss="mse")
    return model
