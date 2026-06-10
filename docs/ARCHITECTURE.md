# Architecture & Design Decisions

This document explains **how the system is built, how it deploys, and — most
importantly — *why* each choice was made**. It's written to be read top-to-bottom
in an interview or design review.

- [1. System overview](#1-system-overview)
- [2. Why these architectural choices](#2-why-these-architectural-choices)
- [3. The ML anomaly detection (the centerpiece)](#3-the-ml-anomaly-detection-the-centerpiece)
- [4. How deployment works](#4-how-deployment-works)
- [5. Security decisions](#5-security-decisions)
- [6. Known tradeoffs & what I'd do next](#6-known-tradeoffs--what-id-do-next)

---

## 1. System overview

A customer places an order through a Next.js dashboard. The request hits a single
**API gateway**, which authenticates it and routes it to the **order-service**.
The order-service persists the order and publishes one event — `order.created` —
to RabbitMQ. From there the work happens **asynchronously and in parallel**:

```
order.created ──┬──▶ inventory-service  → reserves stock → inventory.reserved
                │                                              │
                │                                              ▼
                │                                        payment-service → payment.completed / .failed
                │                                              │
                └──▶ anomaly-service ──HTTP──▶ ml-service      │
                       (scores the order)   (Isolation Forest) │
                              │                                 ▼
                              └─ anomaly.detected ───▶ notification-service + order-service
```

Each service owns its data and reacts to events. No service calls another
synchronously in the core flow (except anomaly→ml, which is a deliberate
request/response seam — see §3).

---

## 2. Why these architectural choices

### Microservices over a monolith
Different parts of an order system have genuinely different scaling and failure
profiles: inventory is write-heavy and contention-prone, payment is slow and
must retry, anomaly scoring is CPU-bound and bursty. Splitting them lets each
**scale and fail independently** — a stuck payment processor can't take down
order intake. The cost (operational complexity, distributed debugging) is paid
back by isolation and independent deployability.

### Event-driven *choreography*, not orchestration
There is **no central orchestrator**. Each service subscribes to the events it
cares about and publishes its own results. This was chosen because:
- **Loose coupling / Open-Closed:** anomaly detection was added later by simply
  subscribing to the existing `order.created` event — *zero changes* to the
  order-service. New capabilities bolt on without touching producers.
- **Resilience:** if a consumer is down, RabbitMQ holds the messages (durable
  queues, manual ack) and redelivers — no lost work.

The tradeoff vs. orchestration (e.g. a central saga coordinator) is that the
end-to-end flow is implicit in the event wiring rather than written in one
place. For a flow this size, the decoupling wins; for a 15-step flow with
complex compensation, I'd reach for an orchestrator (Temporal / a saga engine).

### RabbitMQ as the broker (+ a real DLQ)
Topic exchanges give wildcard routing (`inventory.*` catches both reserved and
failed), and RabbitMQ's native **dead-letter + TTL** mechanics let the
payment-service implement retry-with-backoff and a parking lot for permanently
failed payments **without any custom retry code** — retry count is read from
RabbitMQ's `x-death` headers, which survive `nack` (an in-payload counter would
not). Kafka would be the choice if we needed event replay/log retention or
much higher throughput; for command-style work queues with per-message acking,
RabbitMQ is the better fit.

### MongoDB for orders, Redis for hot state
An order with its line items is a single document — no joins, atomic
document-level writes, and a natural fit for a service that owns its own schema.
Stock reservation uses an atomic `findOneAndUpdate` with a `$gte` guard so two
orders can't oversell the last unit. Redis backs the gateway's rate limiter so
the limit is **global across gateway replicas** (in-memory counters would let
N replicas serve N× the intended limit).

### An API gateway for cross-cutting concerns
Auth (JWT verification), RBAC, rate limiting, and CORS live in **one place**.
Downstream services trust the gateway's forwarded `x-user-*` headers and stay
focused on business logic instead of each re-implementing auth.

---

## 3. The ML anomaly detection (the centerpiece)

### Why it was rebuilt
The previous implementation loaded a TensorFlow.js neural network — but trained
it on **synthetic random numbers** whose ranges merely re-encoded hand-picked
thresholds (`amount > 10000`, `> 5 orders/hour`), then blended the network
output with a literal `reasons.length × 0.2` rule score. The network could only
ever learn to reproduce the rules. It was **if-else wearing an ML costume.**

### Why Isolation Forest
Order fraud/anomaly is an **unlabelled** problem — production data doesn't come
with a "this one was fraud" column. Isolation Forest is the industry-standard
*unsupervised* detector for tabular data: it isolates points with random splits,
and anomalies (being few and different) require far fewer splits. It needs no
labels, trains fast, and is robust in modest dimensions. (Considered
alternatives: an autoencoder — heavier, more tuning, overkill here; one-class
SVM — scales poorly; LOF — no clean out-of-sample scoring.)

### Why a separate Python service (polyglot)
The model lives in a dedicated **FastAPI + scikit-learn** service rather than in
Node. In a microservices system, polyglot is a *feature*: use the right tool per
job. Python owns the data-science stack (scikit-learn, NumPy) that has no
first-class Node equivalent. The seam is a clean request/response boundary:
the Node `anomaly-service` speaks the domain (events, orders); the Python
service speaks ML (features, models, scoring). It can be scaled, retrained, and
redeployed on its own cadence.

### Feature engineering — and avoiding train/serve skew
12 features: order amount (log), item count/mix, cyclical time-of-day encoding
(`sin`/`cos` so 23:00 ≈ 00:00), late-night flag, rolling 1-hour frequency and
spend, and **per-user z-scores** (how far this order deviates from *this user's
own* history, not just a global average). Crucially, the **same code path
computes features for both training and live scoring**, and contextual features
only ever look at an order's *prior* orders. Train/serve skew is the most common
silent killer of real ML systems; sharing the code path eliminates it by
construction.

### Why calibrated scores
`IsolationForest.decision_function` is an unbounded, hard-to-interpret value.
It's squashed through a logistic **centred on the model's own decision
boundary**, so the reported score is in `[0, 1]`, `0.5` is exactly the
inlier/outlier boundary, and the magnitude reflects how far past it an order
sits. A product/fraud team can reason about "0.95" in a way they never could
about "-0.08".

### Why ablation-based explainability
Every flag ships with the top contributing factors, found by **feature
ablation**: replace one feature with its training median, re-score, and measure
how much the anomaly score drops. Features whose removal makes the order look
"normal" are the ones that drove the flag — faithful to the actual model, not a
post-hoc guess. Ablation was chosen over SHAP to keep the dependency footprint
small and inference fast, while staying model-faithful.

### Cold start & retraining
On a fresh deploy there's no history, so the model trains on a **synthetic
bootstrap calibrated to the real catalog's price range** (so a single $1,000
laptop reads as normal, not anomalous) and flags itself `cold_start: true`. As
real orders accumulate past a threshold, a scheduler retrains on actual data and
the baseline self-corrects. The model is persisted with `joblib` and reloaded on
restart.

### Why scoring fails *open*
If the ML service is unreachable, the anomaly-service **logs loudly and lets the
order proceed** rather than blocking it. A scoring outage must never halt order
intake — anomaly detection is a safety net, not a gate. (A fraud team can review
asynchronously; a hard dependency here would turn an ML hiccup into lost sales.)

---

## 4. How deployment works

### Build: monorepo + multi-stage Docker
npm workspaces hold a shared TypeScript package (`@shared/common`: events,
types, middleware) reused by every Node service. Each service has a **multi-stage
Dockerfile** that builds the shared package + the service, then ships only the
compiled output on a slim runtime image. The frontend builds as a Next.js
**standalone** server for a minimal image. The Python service installs its deps
on `python:3.11-slim`.

### CI/CD (GitHub Actions)
- **`ci.yml`** (every push/PR): builds all TypeScript workspaces and runs the
  Python ML test suite (14 tests). This is the correctness gate.
- **`docker-publish.yml`** (push to `main`): builds **all 9 images** in a matrix
  and pushes them to GitHub Container Registry with layer caching. Because there
  is no Docker on the dev machine, **CI is also the build verification** — a
  green run proves every Dockerfile works.

### Three deploy targets — and when to use each
| Target | Use when | Why |
|--------|----------|-----|
| **Docker Compose** | local / single host / demo | One command brings up all 12 containers with health-gated startup. The primary, fully-verified path. |
| **Kubernetes** (`k8s/`) | a real cluster | Deployments, Services, HPA, a StatefulSet for Mongo, a PVC for the model. Production-shaped. |
| **Render** (`render.yaml`) | deploy-from-GitHub PaaS | Blueprint provisioning. Documented honestly: Render has no managed Mongo/RabbitMQ (bring Atlas + CloudAMQP) and its free tier sleeps, which breaks always-on consumers — so it uses paid always-on instances. |

The **live demo** actually runs in a **GitHub Codespace** (Docker-in-Docker via
`docker compose`) with a **Cloudflare quick tunnel** exposing only the dashboard
port — a zero-credential way to get a public URL from the already-authenticated
GitHub CLI. It's explicitly a *temporary* demo (the Codespace idles out); a VM
running the same compose file is the permanent path.

### A real deployment gotcha (documented because it bit us)
Next.js evaluates `next.config.js` `rewrites()` at **build time** and bakes the
destination into the routes manifest — a *runtime* env var is ignored. The
frontend's `/api/*` → gateway proxy therefore fell back to `localhost:3000`
inside the container (ECONNREFUSED → 500). Fix: pass the gateway URL as a Docker
**build-arg** so it's present during `next build`. Local `npm run dev` still
defaults to `localhost:3000`. This is the kind of build-time-vs-runtime trap
worth writing down.

### Config & secrets
All configuration is environment-driven (12-factor), with sensible local-dev
defaults so the stack boots with zero config but every value is overridable in
Compose / k8s / Render.

---

## 5. Security decisions

- **JWT secret fails loud.** `getJwtSecret()` refuses to boot in production if
  the secret is missing or left as the well-known placeholder — shipping the
  default would let anyone forge tokens. In development it warns and proceeds, so
  local runs stay frictionless. (All services that sign/verify must share the
  *same* secret; a single source — env / `.env` / k8s Secret — guarantees it.)
- **Auth centralized at the gateway.** Tokens are verified once; internal
  services trust forwarded identity headers within the private network.
- **Least exposure in the demo.** Only the dashboard port is made public; every
  backend service and the broker stay internal.
- **No plaintext passwords.** bcrypt with a sensible cost factor.

---

## 6. Known tradeoffs & what I'd do next

These are deliberate scope choices, called out honestly:

- **Dashboard polling, not push.** The UI polls every few seconds. Fine for a
  demo; I'd move to SSE/WebSockets for true real-time at scale.
- **Simulated payments.** The payment-service simulates a processor (with a
  failure rate to exercise the DLQ) instead of calling Stripe. The retry/DLQ
  *mechanics* are real; the provider call is stubbed.
- **Cold-start ML.** Until real orders accumulate, the model reasons from a
  synthetic baseline. It self-corrects on retrain; a production system would
  seed from a historical export.
- **Choreography limits.** As the saga grows, the implicit flow gets harder to
  reason about — past ~10 steps I'd introduce an orchestrator with explicit
  compensation.
- **Free PaaS fit.** This always-on, stateful stack doesn't fit serverless free
  tiers; the realistic cheap public deploy is a single small VM (or k8s).

Next steps I'd prioritize: SSE for live updates, OpenTelemetry tracing across
the `correlationId` that already flows through every event, model performance
monitoring (drift / score distribution alerts), and contract tests on the
event envelopes.
