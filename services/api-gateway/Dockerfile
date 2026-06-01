# ─── Stage 1: Build ──────────────────────────────────────
# INTERVIEW: "Multi-stage builds. This stage has TypeScript, devDependencies,
# and source code. It compiles TS → JS. The final image doesn't include
# any of this — just the compiled output."
FROM node:20-alpine AS builder

WORKDIR /app

# Create a minimal package.json with ONLY the workspaces we need
# (The root package.json lists ALL workspaces which don't exist in Docker context)
RUN echo '{"private":true,"workspaces":["packages/shared","services/api-gateway"]}' > package.json

COPY packages/shared/package.json ./packages/shared/
COPY services/api-gateway/package.json ./services/api-gateway/

# Install ALL dependencies (including devDependencies for build)
RUN npm install

# Copy source code
COPY tsconfig.base.json ./
COPY packages/shared/ ./packages/shared/
COPY services/api-gateway/ ./services/api-gateway/

# Build shared package first, then the service
RUN npm run build -w packages/shared
RUN npm run build -w services/api-gateway

# ─── Stage 2: Production Runtime ─────────────────────────
# INTERVIEW: "Alpine-based image (~50MB base) + only production deps.
# We use NODE_ENV=production so npm skips devDependencies."
FROM node:20-alpine

WORKDIR /app
ENV NODE_ENV=production
ENV SERVICE_NAME=api-gateway

RUN echo '{"private":true,"workspaces":["packages/shared","services/api-gateway"]}' > package.json

COPY packages/shared/package.json ./packages/shared/
COPY services/api-gateway/package.json ./services/api-gateway/

RUN npm install --omit=dev

# Copy compiled JavaScript only
COPY --from=builder /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder /app/services/api-gateway/dist ./services/api-gateway/dist

EXPOSE 3000

# Health check for Docker and Kubernetes
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
  CMD wget --no-verbose --tries=1 --spider http://localhost:3000/health || exit 1

CMD ["node", "services/api-gateway/dist/index.js"]
