# ml-service — Order Anomaly Detection

A standalone Python microservice that scores orders for anomalies using an
**unsupervised Isolation Forest** trained on **real order history** from
MongoDB. It replaces the previous TensorFlow.js model that was trained on
synthetic random data (effectively hard-coded rules wearing an ML costume).

## Why this is real ML

- **Unsupervised** — fraud/anomaly data is unlabelled. Isolation Forest learns
  the shape of *normal* orders and flags the ones that are easy to isolate. No
  hand-picked `amount > 10000` thresholds.
- **Trained on your data** — features are computed from actual orders in Mongo,
  grouped per user and computed time-aware (each order only sees its own past),
  so there is **no train/serve skew**.
- **Calibrated** — the raw `decision_function` is squashed to a `[0, 1]` score
  where `0.5` is the model's own decision boundary.
- **Explainable** — every flag comes with the top contributing features, found
  by *ablation* (replace a feature with its training median, see how much the
  anomaly score drops). This is faithful to the model, not a post-hoc guess.
- **Self-updating** — retrains on a schedule as real orders accumulate; the
  model is persisted with joblib and reloaded on restart.

## Features (12)

`log_amount`, `item_count`, `distinct_items`, `avg_unit_price`,
`max_unit_price`, `hour_sin`, `hour_cos`, `is_night`, `user_orders_1h`,
`user_spend_1h_log`, `amount_vs_user_z`, `amount_vs_global_z`.

## API

| Method | Path          | Purpose                                            |
|--------|---------------|----------------------------------------------------|
| GET    | `/health`     | liveness + whether a model is loaded               |
| POST   | `/score`      | score one order → probability + top factors        |
| POST   | `/train`      | retrain now from MongoDB (or synthetic bootstrap)  |
| GET    | `/metrics`    | model metadata + feature importances               |
| GET    | `/model-info` | human alias for `/metrics`                          |
| GET    | `/docs`       | OpenAPI / Swagger UI                                |

### Score request / response

```jsonc
// POST /score
{ "orderId": "...", "userId": "u1", "totalAmount": 52000,
  "items": [{ "price": 2600, "quantity": 20 }], "createdAt": "2026-06-01T03:12:00Z" }

// 200
{ "score": 0.97, "is_anomaly": true, "threshold": 0.6, "decision_function": -0.08,
  "model_version": "if-812-2026-06-01T03:12:19", "cold_start": false,
  "top_factors": [
    { "feature": "amount_vs_global_z", "label": "amount vs the global average",
      "value": 8.4, "contribution": 0.46, "description": "Order amount is 8.4σ from the global average." }
  ],
  "reasons": ["Order amount is 8.4σ from the global average.", "..."] }
```

## Run locally

```bash
cd services/ml-service
python -m venv .venv && source .venv/bin/activate
pip install -r requirements-dev.txt
pytest                       # unit + API tests (no Mongo needed)
uvicorn app.main:app --reload --port 8000
```

With no MongoDB reachable, the service trains on a realistic synthetic
bootstrap and reports `cold_start: true`. Point `MONGODB_URI` at a database
with orders and call `POST /train` to learn from real data.

## Configuration (env)

`PORT`, `MONGODB_URI`, `MONGODB_DB`, `ORDERS_COLLECTION`, `REDIS_URI` (optional),
`MODEL_PATH`, `IFOREST_N_ESTIMATORS`, `IFOREST_CONTAMINATION` (`auto` or float),
`ANOMALY_THRESHOLD`, `MIN_TRAINING_SAMPLES`, `MAX_TRAINING_SAMPLES`,
`RETRAIN_INTERVAL_SECONDS`, `ENABLE_SCHEDULER`.
