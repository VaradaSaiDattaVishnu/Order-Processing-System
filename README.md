# Order Processing System

An event-driven **microservices** platform for order processing, with **real-time
ML anomaly detection** built in. Orders flow through an asynchronous saga
(inventory → payment → notification) over RabbitMQ, and every order is scored
for fraud/anomaly by a dedicated machine-learning service.

```
                                  ┌──────────────┐
        Browser ───────▶ Next.js  │  api-gateway │ ── auth, RBAC, rate-limit
                         frontend  └──────┬───────┘
                                          │ (REST, JWT)
              ┌───────────────┬───────────┼───────────────┬───────────────┐
              ▼               ▼           ▼                ▼               ▼
        user-service    order-service  inventory-svc   payment-svc   notification-svc
                              │                                            ▲
                              │ publishes order.created                    │
                              ▼                                            │
                       ┌─────────────┐   RabbitMQ topic exchanges          │
                       │  RabbitMQ   │ ◀───────────────────────────────────┘
                       └──────┬──────┘
                              │ order.created
                              ▼
                       anomaly-service ──HTTP──▶  ml-service  (Python, scikit-learn)
                                                  Isolation Forest + explainability
                       MongoDB · Redis  (shared infrastructure)
```

> 📐 **[Architecture & design decisions](docs/ARCHITECTURE.md)** — how it's built,
> how it deploys, and *why* each choice was made (microservices, event-driven saga,
> Isolation Forest, the polyglot ML service, the deploy pipeline, and the tradeoffs).

## ✨ The highlight: real ML anomaly detection

Earlier this repo "detected anomalies" with a TensorFlow.js network **trained on
synthetic random numbers** whose ranges just re-encoded a few hand-picked
thresholds (`amount > 10000`, `> 5 orders/hour`). It was rules wearing an ML
costume. It has been replaced with a genuine ML pipeline:

- **Unsupervised Isolation Forest** (scikit-learn) — the industry standard for
  *unlabelled* fraud/anomaly detection. It learns the shape of normal orders and
  isolates the unusual ones. No labels, no magic thresholds.
- **Trained on real order history** from MongoDB, with time-aware per-user
  features computed identically at train and serve time (no train/serve skew).
  Falls back to a realistic synthetic bootstrap on a cold start.
- **Calibrated 0–1 score** (0.5 = the model's own decision boundary) instead of
  an opaque raw value.
- **Explainable** — every flag lists the top contributing factors, found by
  feature *ablation*, e.g. *"Order amount is 24σ above this user's normal."*
- **Self-updating** — retrains on a schedule as real orders accumulate; the
  model is persisted and reloaded across restarts.

The flagged order, its risk score, and the reasons all surface on the **Orders**
dashboard. See [`services/ml-service/README.md`](services/ml-service/README.md)
for the full design.

## Services

| Service                | Stack                      | Port | Responsibility                                   |
|------------------------|----------------------------|------|--------------------------------------------------|
| `frontend`             | Next.js 14                 | 3007 | Dashboard (orders, inventory, notifications)     |
| `api-gateway`          | Express                    | 3000 | Auth (JWT), RBAC, rate-limiting, routing         |
| `user-service`         | Express + MongoDB          | 3001 | Registration, login, profiles                    |
| `order-service`        | Express + MongoDB          | 3002 | Orders; publishes `order.created`                |
| `inventory-service`    | Express + MongoDB          | 3003 | Atomic stock reservation (saga step)             |
| `payment-service`      | Express + MongoDB          | 3004 | Payment processing with DLQ + retries            |
| `notification-service` | Express                    | 3005 | Consumes terminal events → notifications         |
| `anomaly-service`      | Express                    | 3006 | Consumes `order.created`, calls the ML service   |
| `ml-service`           | **Python · FastAPI · sklearn** | 8000 | Isolation Forest scoring + explainability    |

Shared infrastructure: **MongoDB**, **RabbitMQ**, **Redis**.
Shared TypeScript code (events, types, middleware) lives in `packages/shared`.

## Quick start (Docker Compose — recommended)

```bash
docker compose up --build
```

Then open:

- Dashboard — http://localhost:3007
- API Gateway — http://localhost:3000
- ML service docs — http://localhost:8000/docs
- RabbitMQ management — http://localhost:15672 (guest / guest)

Register a user, place a normal order, then place an unusually large one (or
several in quick succession) and watch it get **flagged with reasons** on the
Orders page.

## Local development (without Docker)

```bash
npm install
npm run build -w packages/shared      # build shared package first

# start infra yourself (mongo, rabbitmq, redis), then per service:
npm run dev:gateway      # and dev:users, dev:orders, dev:inventory, ...

# ML service:
cd services/ml-service
python -m venv .venv && source .venv/bin/activate
pip install -r requirements-dev.txt
uvicorn app.main:app --reload --port 8000

# frontend:
npm run dev -w frontend  # http://localhost:3007
```

## Testing

```bash
# ML service (unit + API tests, no external services needed)
cd services/ml-service && pip install -r requirements-dev.txt && pytest

# TypeScript build / typecheck across all workspaces
npm run build --workspaces --if-present
```

CI runs both on every push — see `.github/workflows/ci.yml`.

## Deployment

Three supported paths — see [`DEPLOY.md`](DEPLOY.md) for step-by-step instructions
and [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md#4-how-deployment-works) for how the
build/deploy pipeline works and why it's structured this way.

1. **Docker Compose** — one command, the whole stack. Fully self-contained.
2. **Kubernetes** — complete manifests in `k8s/` (Deployments, Services, HPA,
   PVC, ConfigMap/Secret).
3. **Render** — `render.yaml` blueprint deploys from GitHub (bring a MongoDB
   Atlas + CloudAMQP connection string).

CI/CD (`.github/workflows/docker-publish.yml`) builds and publishes every image
to GitHub Container Registry on each push to `main`.

## Tech stack

TypeScript · Node/Express · Next.js · Python · FastAPI · scikit-learn ·
MongoDB · RabbitMQ · Redis · Docker · Kubernetes · GitHub Actions
