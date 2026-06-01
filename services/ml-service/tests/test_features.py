import math

import numpy as np

from app.data import generate_synthetic_orders
from app.features import (
    FEATURE_NAMES,
    N_FEATURES,
    build_training_matrix,
    extract_features,
    order_total,
    parse_timestamp,
)


def test_feature_names_match_dim():
    assert len(FEATURE_NAMES) == N_FEATURES


def test_order_total_prefers_stored_then_derives():
    assert order_total({"totalAmount": 42.5}) == 42.5
    derived = order_total({"items": [{"price": 10, "quantity": 3}, {"price": 5, "quantity": 1}]})
    assert derived == 35.0


def test_extract_features_shape_and_finite():
    order = {"totalAmount": 120.0, "items": [{"price": 60, "quantity": 2}], "createdAt": "2026-01-01T14:30:00Z"}
    x = extract_features(order, prior_orders=[], global_mean=100.0, global_std=50.0)
    assert x.shape == (N_FEATURES,)
    assert np.all(np.isfinite(x))


def test_cyclical_hour_encoding_is_bounded():
    order = {"totalAmount": 100.0, "items": [{"price": 100, "quantity": 1}], "createdAt": "2026-01-01T23:00:00Z"}
    x = extract_features(order, [], 100.0, 50.0)
    names = {n: x[i] for i, n in enumerate(FEATURE_NAMES)}
    assert -1.0001 <= names["hour_sin"] <= 1.0001
    assert -1.0001 <= names["hour_cos"] <= 1.0001
    assert names["is_night"] == 1.0  # 23:00 counts as night


def test_user_zscore_zero_without_history():
    order = {"totalAmount": 100.0, "items": [{"price": 100, "quantity": 1}]}
    x = extract_features(order, [], 100.0, 50.0)
    assert x[FEATURE_NAMES.index("amount_vs_user_z")] == 0.0


def test_user_zscore_reacts_to_history():
    now = parse_timestamp("2026-01-01T12:00:00Z")
    prior = [{"amount": 100.0, "ts": parse_timestamp("2025-12-01T12:00:00Z")},
             {"amount": 110.0, "ts": parse_timestamp("2025-12-02T12:00:00Z")},
             {"amount": 90.0, "ts": parse_timestamp("2025-12-03T12:00:00Z")}]
    big = extract_features({"totalAmount": 5000.0, "items": [{"price": 5000, "quantity": 1}]}, prior, 100.0, 50.0, now=now)
    assert big[FEATURE_NAMES.index("amount_vs_user_z")] > 5.0


def test_build_training_matrix():
    orders = generate_synthetic_orders(n=200, seed=1)
    X, gmean, gstd = build_training_matrix(orders)
    assert X.shape == (200, N_FEATURES)
    assert np.all(np.isfinite(X))
    assert gstd > 0 and gmean > 0
