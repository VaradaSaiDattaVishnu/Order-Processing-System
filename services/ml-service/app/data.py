"""Data access: load real order history from MongoDB, with a realistic
synthetic bootstrap for the cold-start case (empty / tiny database).

Mongo is the single source of truth for both training and the per-user
context used at scoring time, which keeps train/serve features identical.
Redis is optional and only used as a small shared cache for /metrics.
"""
from __future__ import annotations

import json
from datetime import datetime, timedelta, timezone
from typing import Any, Dict, List, Optional

import numpy as np

from .config import settings
from .features import order_total, parse_timestamp

try:  # pymongo is required in prod but we degrade gracefully if it's absent.
    from pymongo import MongoClient
except Exception:  # pragma: no cover
    MongoClient = None  # type: ignore

try:
    import redis as redis_lib
except Exception:  # pragma: no cover
    redis_lib = None  # type: ignore


_mongo_client = None
_redis_client = None


# ── Mongo ────────────────────────────────────────────────────
def _get_collection():
    global _mongo_client
    if MongoClient is None:
        return None
    try:
        if _mongo_client is None:
            _mongo_client = MongoClient(
                settings.mongodb_uri, serverSelectionTimeoutMS=2000
            )
        db = _mongo_client.get_database(settings.mongodb_db)
        return db.get_collection(settings.orders_collection)
    except Exception:
        return None


def count_orders() -> int:
    col = _get_collection()
    if col is None:
        return 0
    try:
        return int(col.count_documents({}))
    except Exception:
        return 0


def load_orders(limit: Optional[int] = None) -> List[Dict[str, Any]]:
    """Most-recent orders, oldest-first (so per-user sequences are chronological)."""
    col = _get_collection()
    if col is None:
        return []
    cap = limit or settings.max_training_samples
    try:
        docs = list(
            col.find(
                {}, {"userId": 1, "totalAmount": 1, "items": 1, "createdAt": 1}
            )
            .sort("createdAt", -1)
            .limit(cap)
        )
    except Exception:
        return []
    docs.reverse()
    for d in docs:
        d["_id"] = str(d.get("_id", ""))
    return docs


def load_user_prior_orders(
    user_id: str, before: datetime, exclude_order_id: Optional[str] = None
) -> List[Dict[str, Any]]:
    """A user's orders strictly before ``before`` — the context for scoring."""
    col = _get_collection()
    if col is None:
        return []
    try:
        docs = list(
            col.find(
                {"userId": user_id},
                {"totalAmount": 1, "items": 1, "createdAt": 1},
            ).sort("createdAt", 1)
        )
    except Exception:
        return []

    prior: List[Dict[str, Any]] = []
    for d in docs:
        if exclude_order_id and str(d.get("_id", "")) == exclude_order_id:
            continue
        ts = parse_timestamp(d.get("createdAt"))
        if ts >= before:
            continue
        prior.append({"amount": order_total(d), "ts": ts})
    return prior


# ── Redis (optional metrics cache) ───────────────────────────
def _get_redis():
    global _redis_client
    if not settings.redis_uri or redis_lib is None:
        return None
    try:
        if _redis_client is None:
            _redis_client = redis_lib.from_url(
                settings.redis_uri, socket_connect_timeout=2, decode_responses=True
            )
        return _redis_client
    except Exception:
        return None


def cache_metrics(metrics: Dict[str, Any]) -> None:
    r = _get_redis()
    if r is None:
        return
    try:
        r.set("ml:metrics", json.dumps(metrics, default=str))
    except Exception:
        pass


# ── Synthetic bootstrap (cold start) ─────────────────────────
def generate_synthetic_orders(n: int = 800, seed: int = 42) -> List[Dict[str, Any]]:
    """A realistic 'normal' order stream with a natural heavy tail and a few
    genuine anomalies, so a freshly deployed system still detects sensibly
    before real history accumulates. Clearly flagged as cold_start elsewhere.
    """
    rng = np.random.default_rng(seed)
    now = datetime.now(timezone.utc)
    orders: List[Dict[str, Any]] = []
    n_users = max(10, n // 20)

    for k in range(n):
        user_id = f"seed-user-{int(rng.integers(0, n_users))}"
        # ~95% normal, ~5% anomalous to give the forest some spread.
        is_anom = rng.random() < 0.05

        if is_anom:
            amount = float(rng.lognormal(mean=8.5, sigma=0.6))   # large orders
            qty = int(rng.integers(8, 40))
            hour = int(rng.integers(0, 5))                        # odd hours
        else:
            amount = float(rng.lognormal(mean=4.6, sigma=0.7))   # ~$100 median
            qty = int(rng.integers(1, 6))
            hour = int(np.clip(rng.normal(14, 4), 8, 22))         # business hours

        days_ago = float(rng.uniform(0, 30))
        ts = now - timedelta(days=days_ago, hours=24 - hour)
        ts = ts.replace(hour=hour, minute=int(rng.integers(0, 60)))

        unit = amount / max(qty, 1)
        items = [{"productId": f"p{int(rng.integers(0, 50))}", "name": "item",
                  "quantity": qty, "price": round(unit, 2)}]
        orders.append(
            {
                "userId": user_id,
                "totalAmount": round(amount, 2),
                "items": items,
                "createdAt": ts,
            }
        )

    orders.sort(key=lambda o: o["createdAt"])
    return orders
