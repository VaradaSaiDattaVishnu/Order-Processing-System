"""Training orchestration: decide real-vs-bootstrap data, fit, persist, and
hold the live model behind a lock so request threads and the retrain
scheduler never race.
"""
from __future__ import annotations

import os
import threading
import time
from typing import Any, Dict, Optional

import joblib

from .config import settings
from .data import (
    cache_metrics,
    count_orders,
    generate_synthetic_orders,
    load_orders,
)
from .features import build_training_matrix
from .model import AnomalyModel


class ModelStore:
    """Thread-safe holder for the current model."""

    def __init__(self) -> None:
        self._model: Optional[AnomalyModel] = None
        self._lock = threading.RLock()

    @property
    def model(self) -> Optional[AnomalyModel]:
        with self._lock:
            return self._model

    def set(self, model: AnomalyModel) -> None:
        with self._lock:
            self._model = model


store = ModelStore()
_train_lock = threading.Lock()


def _persist(model: AnomalyModel) -> None:
    path = settings.model_path
    os.makedirs(os.path.dirname(path) or ".", exist_ok=True)
    joblib.dump(model.to_state(), path)


def load_model_from_disk() -> Optional[AnomalyModel]:
    path = settings.model_path
    if not os.path.exists(path):
        return None
    try:
        state = joblib.load(path)
        return AnomalyModel.from_state(state)
    except Exception:
        return None


def train_model() -> Dict[str, Any]:
    """Train (or retrain) from the best data available and publish the result.

    Serialised by ``_train_lock`` so concurrent /train calls and the scheduler
    can't fit two models at once.
    """
    with _train_lock:
        started = time.time()
        real_count = count_orders()
        cold_start = real_count < settings.min_training_samples

        if cold_start:
            orders = generate_synthetic_orders()
            # Fold in whatever real orders exist so the bootstrap is anchored.
            orders.extend(load_orders())
        else:
            orders = load_orders()

        X, global_mean, global_std = build_training_matrix(orders)
        if X.shape[0] < 2:
            raise RuntimeError("not enough data to train (need ≥ 2 orders)")

        model = AnomalyModel()
        model.fit(
            X,
            global_mean=global_mean,
            global_std=global_std,
            cold_start=cold_start,
            contamination=settings.contamination_value(),
            n_estimators=settings.n_estimators,
            random_state=settings.random_state,
            threshold=settings.anomaly_threshold,
        )

        store.set(model)
        try:
            _persist(model)
        except Exception:
            pass

        metrics = model.metrics()
        metrics["real_orders_available"] = real_count
        metrics["trained_on"] = int(X.shape[0])
        metrics["duration_ms"] = int((time.time() - started) * 1000)
        cache_metrics(metrics)
        return metrics


def bootstrap() -> Dict[str, Any]:
    """On startup: reuse a persisted model if present, else train fresh."""
    existing = load_model_from_disk()
    if existing is not None and existing.iforest is not None:
        store.set(existing)
        return existing.metrics()
    return train_model()


# ── Background retraining ────────────────────────────────────
_scheduler = None


def start_scheduler() -> None:
    global _scheduler
    if not settings.enable_scheduler or _scheduler is not None:
        return
    try:
        from apscheduler.schedulers.background import BackgroundScheduler
    except Exception:
        return

    def _job():
        try:
            train_model()
        except Exception:
            pass

    _scheduler = BackgroundScheduler(daemon=True)
    _scheduler.add_job(
        _job,
        "interval",
        seconds=settings.retrain_interval_seconds,
        id="retrain",
        max_instances=1,
        coalesce=True,
    )
    _scheduler.start()


def stop_scheduler() -> None:
    global _scheduler
    if _scheduler is not None:
        try:
            _scheduler.shutdown(wait=False)
        except Exception:
            pass
        _scheduler = None
