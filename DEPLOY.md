# Deployment Guide

Three paths, from simplest to most production-grade.

---

## 1. Docker Compose (recommended for demos / single host)

The whole stack — 7 services, the Python ML service, the frontend, plus MongoDB,
RabbitMQ, and Redis — comes up with one command:

```bash
docker compose up --build
```

| URL                                | What                         |
|------------------------------------|------------------------------|
| http://localhost:3007              | Frontend dashboard           |
| http://localhost:3000              | API Gateway                  |
| http://localhost:8000/docs         | ML service (Swagger)         |
| http://localhost:15672             | RabbitMQ UI (guest/guest)    |

This compose file is the **local dev** stack: the gateway and user-service run
with `NODE_ENV=development`, so the placeholder `JWT_SECRET` is tolerated (with a
warning). To run it production-like locally, export a real secret first:

```bash
export JWT_SECRET="$(openssl rand -hex 32)"
docker compose up --build
```

---

## 2. Kubernetes

Manifests in `k8s/` cover every component:

- `namespace.yaml` — the `order-processing` namespace
- `configmap.yaml` — shared config + the `app-secrets` Secret
- `infrastructure.yaml` — MongoDB (StatefulSet + PVC), RabbitMQ, Redis
- `api-gateway.yaml`, `order-service.yaml` — Deployments + Services (+ HPA)
- `backend-services.yaml` — user/inventory/payment/notification/anomaly
- `ml-service.yaml` — Deployment + Service + PVC for the persisted model
- `frontend.yaml` — Deployment + LoadBalancer Service

```bash
# 1. Build & load images (minikube/kind) OR push to a registry and prefix
#    the image refs. CI already publishes to GHCR as
#    ghcr.io/<owner>-<service>:latest.

# 2. Set a real JWT secret — services run NODE_ENV=production and will REFUSE
#    to start with an empty or default secret:
kubectl create namespace order-processing
kubectl -n order-processing create secret generic app-secrets \
  --from-literal=JWT_SECRET="$(openssl rand -hex 32)" \
  --dry-run=client -o yaml | kubectl apply -f -

# 3. Apply everything:
kubectl apply -f k8s/

# 4. Get the public frontend address:
kubectl -n order-processing get svc frontend
```

> The strict secret check is intentional: it demonstrates fail-loud security and
> prevents the well-known placeholder from ever reaching production.

---

## 3. Render (deploy from GitHub)

`render.yaml` is a Render Blueprint. Render has managed Redis but **not** MongoDB
or RabbitMQ, so bring two free external connection strings:

- **MongoDB** — a free [MongoDB Atlas](https://cloud.mongodb.com) M0 cluster
- **RabbitMQ** — a free [CloudAMQP](https://cloudamqp.com) "Little Lemur"

Steps:

1. Push this repo to GitHub (done — `origin`).
2. In Render: **New → Blueprint**, connect the repo. Render reads `render.yaml`.
3. When prompted, paste `MONGODB_URI` and `RABBITMQ_URI` on the `api-gateway`
   service (they propagate to the others). `JWT_SECRET` is generated; the Redis
   URL is wired automatically.
4. Deploy. The blueprint uses always-on `starter` instances because the event
   consumers must not sleep.

---

## CI/CD

- **`.github/workflows/ci.yml`** — on every push/PR: builds all TypeScript
  workspaces and runs the Python ML test suite.
- **`.github/workflows/docker-publish.yml`** — on push to `main`: builds and
  pushes every image to GHCR (`ghcr.io/<owner>-<service>:{latest,<sha>}`) with
  layer caching.

No extra secrets needed — both use the built-in `GITHUB_TOKEN`.
