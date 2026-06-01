"""Runtime configuration, sourced entirely from environment variables.

Everything has a sensible local-dev default so the service boots with zero
config, but every value can be overridden in Docker/k8s/Render.
"""
from __future__ import annotations

import os
from dataclasses import dataclass, field


def _int(name: str, default: int) -> int:
    try:
        return int(os.environ.get(name, default))
    except (TypeError, ValueError):
        return default


def _float(name: str, default: float) -> float:
    try:
        return float(os.environ.get(name, default))
    except (TypeError, ValueError):
        return default


@dataclass(frozen=True)
class Settings:
    # ── Service ──────────────────────────────────────────────
    port: int = _int("PORT", 8000)
    log_level: str = os.environ.get("LOG_LEVEL", "info")

    # ── Data sources ─────────────────────────────────────────
    mongodb_uri: str = os.environ.get(
        "MONGODB_URI", "mongodb://localhost:27017/orderprocessing"
    )
    mongodb_db: str = os.environ.get("MONGODB_DB", "orderprocessing")
    orders_collection: str = os.environ.get("ORDERS_COLLECTION", "orders")
    # Redis is OPTIONAL — used only as a fast cache for /metrics and rolling
    # counters. The service is fully functional without it.
    redis_uri: str = os.environ.get("REDIS_URI", "")

    # ── Model ────────────────────────────────────────────────
    model_path: str = os.environ.get("MODEL_PATH", "models/model.joblib")
    n_estimators: int = _int("IFOREST_N_ESTIMATORS", 200)
    # "auto" lets sklearn pick the contamination from the data; a float in
    # (0, 0.5] pins the expected anomaly rate.
    contamination: str = os.environ.get("IFOREST_CONTAMINATION", "auto")
    random_state: int = _int("IFOREST_RANDOM_STATE", 42)

    # Calibrated-score threshold above which an order is flagged as anomalous.
    anomaly_threshold: float = _float("ANOMALY_THRESHOLD", 0.6)

    # Below this many real orders we train on a synthetic bootstrap and mark
    # the model as cold_start.
    min_training_samples: int = _int("MIN_TRAINING_SAMPLES", 50)
    # Cap training set size so retraining stays fast even with large history.
    max_training_samples: int = _int("MAX_TRAINING_SAMPLES", 50000)

    # ── Retraining ───────────────────────────────────────────
    retrain_interval_seconds: int = _int("RETRAIN_INTERVAL_SECONDS", 1800)
    enable_scheduler: bool = os.environ.get("ENABLE_SCHEDULER", "true").lower() == "true"

    def contamination_value(self):
        """Return contamination as the type sklearn expects ('auto' or float)."""
        if self.contamination == "auto":
            return "auto"
        try:
            return float(self.contamination)
        except (TypeError, ValueError):
            return "auto"


settings = Settings()
