import numpy as np

from app.data import generate_synthetic_orders
from app.features import build_training_matrix, extract_features
from app.model import AnomalyModel


def _trained_model():
    orders = generate_synthetic_orders(n=600, seed=7)
    X, gmean, gstd = build_training_matrix(orders)
    model = AnomalyModel()
    model.fit(
        X,
        global_mean=gmean,
        global_std=gstd,
        cold_start=True,
        contamination="auto",
        n_estimators=120,
        random_state=42,
        threshold=0.6,
    )
    return model, gmean, gstd


def test_scores_are_probabilities():
    model, gmean, gstd = _trained_model()
    normal = extract_features(
        {"totalAmount": 100.0, "items": [{"price": 50, "quantity": 2}], "createdAt": "2026-01-01T14:00:00Z"},
        [], gmean, gstd,
    )
    s = model.score(normal)
    assert 0.0 <= s["score"] <= 1.0


def test_anomalous_order_scores_higher_than_normal():
    model, gmean, gstd = _trained_model()
    normal = extract_features(
        {"totalAmount": 120.0, "items": [{"price": 60, "quantity": 2}], "createdAt": "2026-01-01T14:00:00Z"},
        [], gmean, gstd,
    )
    anomalous = extract_features(
        {"totalAmount": 75000.0, "items": [{"price": 2500, "quantity": 30}], "createdAt": "2026-01-01T03:00:00Z"},
        [], gmean, gstd,
    )
    n_score = model.score(normal)["score"]
    a_score = model.score(anomalous)["score"]
    assert a_score > n_score
    assert a_score > 0.5


def test_explanation_is_grounded_and_ranked():
    model, gmean, gstd = _trained_model()
    anomalous = extract_features(
        {"totalAmount": 75000.0, "items": [{"price": 2500, "quantity": 30}], "createdAt": "2026-01-01T03:00:00Z"},
        [], gmean, gstd,
    )
    factors = model.explain(anomalous, top_k=4)
    assert len(factors) >= 1
    contribs = [f["contribution"] for f in factors]
    assert contribs == sorted(contribs, reverse=True)        # ranked
    assert all(isinstance(f["description"], str) and f["description"] for f in factors)
    assert sum(contribs) <= 1.0001


def test_persistence_roundtrip():
    model, gmean, gstd = _trained_model()
    x = extract_features(
        {"totalAmount": 50000.0, "items": [{"price": 5000, "quantity": 10}], "createdAt": "2026-01-01T03:00:00Z"},
        [], gmean, gstd,
    )
    before = model.score(x)["score"]
    restored = AnomalyModel.from_state(model.to_state())
    after = restored.score(x)["score"]
    assert abs(before - after) < 1e-9
    assert restored.feature_importances == model.feature_importances


def test_feature_importances_present():
    model, _, _ = _trained_model()
    imp = model.metrics()["feature_importances"]
    assert len(imp) > 0
    assert abs(sum(imp.values()) - 1.0) < 0.05  # normalised
