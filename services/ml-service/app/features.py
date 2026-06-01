"""Feature engineering for order anomaly detection.

The same code path produces features for BOTH training and live scoring, which
guarantees there is no train/serve skew — the #1 silent killer of real ML
systems. Contextual features (per-user history, rolling windows) are computed
from each order's *prior* orders only, so the model never peeks at the future.

Feature vector (12 dims, fixed order — see FEATURE_NAMES):
  log_amount          log1p of the order total (tames the heavy right tail)
  item_count          total quantity across all line items
  distinct_items      number of distinct line items
  avg_unit_price      amount / item_count
  max_unit_price      most expensive single unit in the order
  hour_sin, hour_cos  cyclical encoding of the order hour (so 23:00 ~ 00:00)
  is_night            1 if placed 23:00–05:59, else 0
  user_orders_1h      how many orders this user placed in the prior hour
  user_spend_1h_log   log1p of this user's spend in the prior hour
  amount_vs_user_z    (amount − user's historical mean) / user's std
  amount_vs_global_z  (amount − global mean) / global std
"""
from __future__ import annotations

import math
from datetime import datetime, timezone
from typing import Any, Dict, List, Optional, Tuple

import numpy as np

FEATURE_NAMES: List[str] = [
    "log_amount",
    "item_count",
    "distinct_items",
    "avg_unit_price",
    "max_unit_price",
    "hour_sin",
    "hour_cos",
    "is_night",
    "user_orders_1h",
    "user_spend_1h_log",
    "amount_vs_user_z",
    "amount_vs_global_z",
]
N_FEATURES = len(FEATURE_NAMES)

# Human-readable descriptions used in explanations.
FEATURE_LABELS: Dict[str, str] = {
    "log_amount": "order amount",
    "item_count": "total item quantity",
    "distinct_items": "number of distinct items",
    "avg_unit_price": "average unit price",
    "max_unit_price": "highest unit price",
    "hour_sin": "time of day",
    "hour_cos": "time of day",
    "is_night": "late-night ordering",
    "user_orders_1h": "orders in the last hour",
    "user_spend_1h_log": "spend in the last hour",
    "amount_vs_user_z": "amount vs this user's normal",
    "amount_vs_global_z": "amount vs the global average",
}

_HOUR = 3600.0


def parse_timestamp(value: Any, fallback: Optional[datetime] = None) -> datetime:
    """Accept BSON datetime, ISO-8601 string, epoch seconds/ms, or None."""
    if isinstance(value, datetime):
        return value if value.tzinfo else value.replace(tzinfo=timezone.utc)
    if isinstance(value, (int, float)):
        # Heuristic: treat large numbers as milliseconds.
        seconds = value / 1000.0 if value > 1e12 else float(value)
        return datetime.fromtimestamp(seconds, tz=timezone.utc)
    if isinstance(value, str) and value:
        text = value.replace("Z", "+00:00")
        try:
            dt = datetime.fromisoformat(text)
            return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
        except ValueError:
            pass
    return (fallback or datetime.now(timezone.utc)).astimezone(timezone.utc)


def order_total(order: Dict[str, Any]) -> float:
    """Total amount — prefer the stored total, else derive from line items."""
    total = order.get("totalAmount")
    if total is not None:
        try:
            return float(total)
        except (TypeError, ValueError):
            pass
    items = order.get("items") or []
    return float(
        sum(float(i.get("price", 0)) * float(i.get("quantity", 0)) for i in items)
    )


def _item_stats(order: Dict[str, Any]) -> Tuple[float, float, float]:
    """(total_quantity, distinct_items, max_unit_price)."""
    items = order.get("items") or []
    if not items:
        return 0.0, 0.0, 0.0
    qty = sum(float(i.get("quantity", 0)) for i in items)
    distinct = float(len(items))
    max_price = max((float(i.get("price", 0)) for i in items), default=0.0)
    return float(qty), distinct, max_price


def extract_features(
    order: Dict[str, Any],
    prior_orders: List[Dict[str, Any]],
    global_mean: float,
    global_std: float,
    now: Optional[datetime] = None,
) -> np.ndarray:
    """Build the 12-dim feature vector for a single order.

    ``prior_orders`` is a list of ``{"amount": float, "ts": datetime}`` for the
    SAME user, strictly before this order. Empty list = brand-new user.
    """
    amount = order_total(order)
    ts = parse_timestamp(order.get("createdAt"), fallback=now)

    qty, distinct, max_unit_price = _item_stats(order)
    avg_unit_price = amount / qty if qty > 0 else amount

    hour = ts.hour + ts.minute / 60.0
    hour_sin = math.sin(2 * math.pi * hour / 24.0)
    hour_cos = math.cos(2 * math.pi * hour / 24.0)
    is_night = 1.0 if (ts.hour < 6 or ts.hour >= 23) else 0.0

    # Rolling 1-hour window over the user's prior orders.
    window_start = ts.timestamp() - _HOUR
    recent = [p for p in prior_orders if p["ts"].timestamp() >= window_start]
    user_orders_1h = float(len(recent))
    user_spend_1h = float(sum(p["amount"] for p in recent))

    # Per-user baseline z-score (needs at least 2 prior orders to be meaningful).
    prior_amounts = [p["amount"] for p in prior_orders]
    if len(prior_amounts) >= 2:
        u_mean = float(np.mean(prior_amounts))
        u_std = float(np.std(prior_amounts))
        amount_vs_user_z = (amount - u_mean) / u_std if u_std > 1e-9 else 0.0
    else:
        amount_vs_user_z = 0.0

    g_std = global_std if global_std > 1e-9 else 1.0
    amount_vs_global_z = (amount - global_mean) / g_std

    return np.array(
        [
            math.log1p(max(amount, 0.0)),
            qty,
            distinct,
            avg_unit_price,
            max_unit_price,
            hour_sin,
            hour_cos,
            is_night,
            user_orders_1h,
            math.log1p(max(user_spend_1h, 0.0)),
            amount_vs_user_z,
            amount_vs_global_z,
        ],
        dtype=np.float64,
    )


def build_training_matrix(
    orders: List[Dict[str, Any]],
) -> Tuple[np.ndarray, float, float]:
    """Turn raw historical orders into a feature matrix, time-aware per user.

    Returns ``(X, global_mean, global_std)``. Orders are grouped by user and
    sorted by timestamp; each row's contextual features use only that user's
    earlier orders, exactly as live scoring will.
    """
    amounts = [order_total(o) for o in orders]
    global_mean = float(np.mean(amounts)) if amounts else 0.0
    global_std = float(np.std(amounts)) if amounts else 1.0

    # Group by user, preserving each order's parsed timestamp.
    by_user: Dict[str, List[Tuple[datetime, Dict[str, Any]]]] = {}
    for o in orders:
        uid = str(o.get("userId", "unknown"))
        ts = parse_timestamp(o.get("createdAt"))
        by_user.setdefault(uid, []).append((ts, o))

    rows: List[np.ndarray] = []
    for uid, entries in by_user.items():
        entries.sort(key=lambda e: e[0])
        prior: List[Dict[str, Any]] = []
        for ts, o in entries:
            rows.append(
                extract_features(o, prior, global_mean, global_std, now=ts)
            )
            prior.append({"amount": order_total(o), "ts": ts})

    if not rows:
        return np.empty((0, N_FEATURES), dtype=np.float64), global_mean, global_std
    return np.vstack(rows), global_mean, global_std
