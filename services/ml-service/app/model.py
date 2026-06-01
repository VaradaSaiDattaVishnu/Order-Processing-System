"""The anomaly model: an Isolation Forest with calibrated scores and
model-faithful, per-feature explanations.

Why Isolation Forest?
  Order fraud/anomaly is an *unlabelled* problem — nobody hands you a column
  saying "this one was fraud." Isolation Forest is the industry-standard
  unsupervised detector for tabular data: it isolates points by random
  splits, and anomalies (being few and different) get isolated in far fewer
  splits than normal points. No labels, fast to train, robust in high
  dimensions.

Calibration:
  ``decision_function`` is negative for the points the forest considers
  outliers and positive for inliers, centred on the contamination boundary
  (df = 0). We squash it through a logistic centred at that boundary, so the
  reported score is in [0, 1], 0.5 sits exactly on the model's own boundary,
  and the magnitude reflects how far past it an order sits.

Explanation:
  We use leave-one-feature-out ablation: replace each feature with its
  training median, re-score, and measure how much the anomaly score drops.
  The features whose removal makes the order look most "normal" are the ones
  that drove the flag. This is faithful to the actual model (unlike eyeballing
  raw thresholds) and needs no extra heavyweight dependency.
"""
from __future__ import annotations

import math
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional

import numpy as np
from sklearn.ensemble import IsolationForest

from .features import FEATURE_LABELS, FEATURE_NAMES, N_FEATURES


def _logistic(x: float) -> float:
    if x >= 0:
        return 1.0 / (1.0 + math.exp(-x))
    z = math.exp(x)
    return z / (1.0 + z)


class AnomalyModel:
    """Wraps a fitted Isolation Forest plus everything needed to score,
    calibrate, explain, and persist it."""

    def __init__(self) -> None:
        self.iforest: Optional[IsolationForest] = None
        self.feature_names: List[str] = list(FEATURE_NAMES)
        self.medians = np.zeros(N_FEATURES)
        self.means = np.zeros(N_FEATURES)
        self.stds = np.ones(N_FEATURES)
        self.df_scale: float = 1.0
        self.global_mean: float = 0.0
        self.global_std: float = 1.0
        self.n_samples: int = 0
        self.cold_start: bool = True
        self.contamination: Any = "auto"
        self.threshold: float = 0.6
        self.trained_at: Optional[str] = None
        self.model_version: str = "untrained"
        self.feature_importances: Dict[str, float] = {}

    # ── Training ─────────────────────────────────────────────
    def fit(
        self,
        X: np.ndarray,
        *,
        global_mean: float,
        global_std: float,
        cold_start: bool,
        contamination: Any,
        n_estimators: int,
        random_state: int,
        threshold: float,
    ) -> None:
        if X.ndim != 2 or X.shape[1] != N_FEATURES:
            raise ValueError(
                f"expected (n, {N_FEATURES}) feature matrix, got {X.shape}"
            )
        if X.shape[0] < 2:
            raise ValueError("need at least 2 samples to train")

        self.iforest = IsolationForest(
            n_estimators=n_estimators,
            contamination=contamination,
            random_state=random_state,
            n_jobs=-1,
        )
        self.iforest.fit(X)

        self.medians = np.median(X, axis=0)
        self.means = np.mean(X, axis=0)
        stds = np.std(X, axis=0)
        self.stds = np.where(stds > 1e-9, stds, 1.0)

        df = self.iforest.decision_function(X)
        # Robust spread of the decision function, used to scale the logistic.
        scale = float(np.std(df))
        self.df_scale = scale if scale > 1e-6 else 1.0

        self.global_mean = global_mean
        self.global_std = global_std if global_std > 1e-9 else 1.0
        self.n_samples = int(X.shape[0])
        self.cold_start = cold_start
        self.contamination = contamination
        self.threshold = threshold
        self.trained_at = datetime.now(timezone.utc).isoformat()
        self.model_version = f"if-{self.n_samples}-{self.trained_at[:19]}"

        self.feature_importances = self._global_importances(X)

    # ── Scoring ──────────────────────────────────────────────
    def _raw_df(self, x: np.ndarray) -> float:
        assert self.iforest is not None
        return float(self.iforest.decision_function(x.reshape(1, -1))[0])

    def calibrate(self, df: float) -> float:
        """decision_function → [0, 1] anomaly score (0.5 = model boundary)."""
        return _logistic(-df / self.df_scale)

    def score(self, x: np.ndarray) -> Dict[str, Any]:
        if self.iforest is None:
            raise RuntimeError("model not trained")
        df = self._raw_df(x)
        calibrated = self.calibrate(df)
        return {
            "score": round(calibrated, 4),
            "is_anomaly": bool(calibrated >= self.threshold),
            "decision_function": round(df, 4),
            "threshold": self.threshold,
        }

    # ── Explanation (ablation) ───────────────────────────────
    def explain(self, x: np.ndarray, top_k: int = 4) -> List[Dict[str, Any]]:
        if self.iforest is None:
            raise RuntimeError("model not trained")
        base_df = self._raw_df(x)

        contributions: List[Dict[str, Any]] = []
        for i in range(N_FEATURES):
            ablated = x.copy()
            ablated[i] = self.medians[i]
            ablated_df = self._raw_df(ablated)
            # Positive contribution => removing this feature made the order look
            # MORE normal (df rose), i.e. the feature pushed toward anomaly.
            contributions.append(
                {"index": i, "name": self.feature_names[i], "delta": ablated_df - base_df}
            )

        positive = [c for c in contributions if c["delta"] > 1e-6]
        positive.sort(key=lambda c: c["delta"], reverse=True)
        total = sum(c["delta"] for c in positive) or 1.0

        factors: List[Dict[str, Any]] = []
        for c in positive[:top_k]:
            i = c["index"]
            factors.append(
                {
                    "feature": c["name"],
                    "label": FEATURE_LABELS.get(c["name"], c["name"]),
                    "value": round(float(x[i]), 4),
                    "contribution": round(c["delta"] / total, 4),
                    "description": self._describe(c["name"], float(x[i]), i),
                }
            )
        return factors

    def _describe(self, name: str, value: float, i: int) -> str:
        """Human-readable reason for one feature, grounded in training stats."""
        mean, std = float(self.means[i]), float(self.stds[i])
        sigma = (value - mean) / std if std > 1e-9 else 0.0
        direction = "above" if value >= mean else "below"

        if name == "amount_vs_global_z":
            return f"Order amount is {value:.1f}σ from the global average."
        if name == "amount_vs_user_z":
            return f"Order amount is {value:.1f}σ from this user's normal spend."
        if name == "user_orders_1h":
            return f"{value:.0f} orders placed in the last hour (typical ≈ {mean:.1f})."
        if name == "user_spend_1h_log":
            return f"Spend in the last hour is unusually high (≈ {math.expm1(value):,.0f})."
        if name == "log_amount":
            return f"Order total ≈ {math.expm1(value):,.0f}, {abs(sigma):.1f}σ {direction} normal."
        if name == "is_night":
            return "Placed during late-night hours (23:00–06:00)."
        if name in ("hour_sin", "hour_cos"):
            return "Placed at an unusual time of day."
        if name == "max_unit_price":
            return f"Highest unit price ({value:,.0f}) is {abs(sigma):.1f}σ {direction} normal."
        if name == "avg_unit_price":
            return f"Average unit price ({value:,.0f}) is {abs(sigma):.1f}σ {direction} normal."
        if name == "item_count":
            return f"Item quantity ({value:.0f}) is {abs(sigma):.1f}σ {direction} normal."
        if name == "distinct_items":
            return f"Distinct item count ({value:.0f}) is {abs(sigma):.1f}σ {direction} normal."
        return f"{FEATURE_LABELS.get(name, name)} is {abs(sigma):.1f}σ {direction} normal."

    def _global_importances(self, X: np.ndarray, sample: int = 256) -> Dict[str, float]:
        """Average absolute ablation effect across a training sample — a cheap
        global feature-importance summary for /metrics."""
        if self.iforest is None or X.shape[0] == 0:
            return {}
        n = min(sample, X.shape[0])
        idx = np.linspace(0, X.shape[0] - 1, n).astype(int)
        Xs = X[idx]
        base = self.iforest.decision_function(Xs)
        importances = np.zeros(N_FEATURES)
        for i in range(N_FEATURES):
            ablated = Xs.copy()
            ablated[:, i] = self.medians[i]
            importances[i] = float(np.mean(np.abs(self.iforest.decision_function(ablated) - base)))
        total = float(importances.sum()) or 1.0
        return {
            self.feature_names[i]: round(float(importances[i] / total), 4)
            for i in range(N_FEATURES)
        }

    # ── Persistence ──────────────────────────────────────────
    def to_state(self) -> Dict[str, Any]:
        return {
            "iforest": self.iforest,
            "feature_names": self.feature_names,
            "medians": self.medians,
            "means": self.means,
            "stds": self.stds,
            "df_scale": self.df_scale,
            "global_mean": self.global_mean,
            "global_std": self.global_std,
            "n_samples": self.n_samples,
            "cold_start": self.cold_start,
            "contamination": self.contamination,
            "threshold": self.threshold,
            "trained_at": self.trained_at,
            "model_version": self.model_version,
            "feature_importances": self.feature_importances,
        }

    @classmethod
    def from_state(cls, state: Dict[str, Any]) -> "AnomalyModel":
        m = cls()
        m.iforest = state["iforest"]
        m.feature_names = state["feature_names"]
        m.medians = state["medians"]
        m.means = state["means"]
        m.stds = state["stds"]
        m.df_scale = state["df_scale"]
        m.global_mean = state["global_mean"]
        m.global_std = state["global_std"]
        m.n_samples = state["n_samples"]
        m.cold_start = state["cold_start"]
        m.contamination = state["contamination"]
        m.threshold = state["threshold"]
        m.trained_at = state["trained_at"]
        m.model_version = state["model_version"]
        m.feature_importances = state.get("feature_importances", {})
        return m

    def metrics(self) -> Dict[str, Any]:
        return {
            "model_version": self.model_version,
            "trained_at": self.trained_at,
            "n_training_samples": self.n_samples,
            "cold_start": self.cold_start,
            "contamination": self.contamination,
            "threshold": self.threshold,
            "feature_names": self.feature_names,
            "feature_importances": self.feature_importances,
            "global_mean_amount": round(self.global_mean, 2),
        }
