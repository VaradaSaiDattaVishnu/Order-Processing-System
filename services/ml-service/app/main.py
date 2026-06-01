"""FastAPI entrypoint for the order-anomaly ML service.

Endpoints
  GET  /health      liveness + whether a model is loaded
  POST /score       score one order → calibrated probability + explanation
  POST /train       retrain now from MongoDB (or synthetic bootstrap)
  GET  /metrics     model metadata + feature importances
  GET  /model-info  alias of /metrics for humans
"""
from __future__ import annotations

import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI, HTTPException

from .config import settings
from .data import load_user_prior_orders
from .features import extract_features, parse_timestamp
from .schemas import ScoreRequest, ScoreResponse
from .training import bootstrap, start_scheduler, stop_scheduler, store, train_model

logging.basicConfig(level=getattr(logging, settings.log_level.upper(), logging.INFO))
log = logging.getLogger("ml-service")


@asynccontextmanager
async def lifespan(_app: FastAPI):
    try:
        metrics = bootstrap()
        log.info(
            "model ready: version=%s cold_start=%s samples=%s",
            metrics.get("model_version"),
            metrics.get("cold_start"),
            metrics.get("n_training_samples"),
        )
    except Exception as exc:  # never block startup on a training hiccup
        log.error("initial training failed: %s", exc)
    start_scheduler()
    try:
        yield
    finally:
        stop_scheduler()


app = FastAPI(title="Order Anomaly ML Service", version="1.0.0", lifespan=lifespan)


@app.get("/health")
def health():
    model = store.model
    return {
        "status": "ok",
        "service": "ml-service",
        "model_loaded": model is not None and model.iforest is not None,
        "cold_start": model.cold_start if model else True,
        "model_version": model.model_version if model else "untrained",
    }


@app.post("/score", response_model=ScoreResponse)
def score(req: ScoreRequest):
    model = store.model
    if model is None or model.iforest is None:
        raise HTTPException(status_code=503, detail="model not trained yet")

    order = req.model_dump()
    now = parse_timestamp(req.createdAt)
    prior = load_user_prior_orders(req.userId, before=now, exclude_order_id=req.orderId)

    x = extract_features(order, prior, model.global_mean, model.global_std, now=now)
    result = model.score(x)
    factors = model.explain(x)

    return ScoreResponse(
        score=result["score"],
        is_anomaly=result["is_anomaly"],
        threshold=result["threshold"],
        decision_function=result["decision_function"],
        model_version=model.model_version,
        cold_start=model.cold_start,
        top_factors=factors,
        reasons=[f["description"] for f in factors],
    )


@app.post("/train")
def train():
    try:
        return train_model()
    except Exception as exc:
        raise HTTPException(status_code=500, detail=f"training failed: {exc}")


@app.get("/metrics")
def metrics():
    model = store.model
    if model is None:
        raise HTTPException(status_code=503, detail="model not trained yet")
    return model.metrics()


@app.get("/model-info")
def model_info():
    return metrics()


@app.get("/")
def root():
    return {"service": "ml-service", "docs": "/docs", "health": "/health"}
