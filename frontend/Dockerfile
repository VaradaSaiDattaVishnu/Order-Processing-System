# ── frontend: Next.js 14 (standalone output) ─────────────────
# Built with build context = ./frontend (it's a self-contained app).
FROM node:20-alpine AS builder
WORKDIR /app

# Next.js evaluates next.config.js rewrites() at BUILD time and bakes the
# result into the routes manifest — a runtime env var would be ignored. So the
# gateway URL must be present during `next build`. Default to the in-network
# service name (correct for docker-compose/k8s); override via build-arg if your
# gateway lives elsewhere. Local `npm run dev` still defaults to localhost:3000.
ARG API_GATEWAY_URL=http://api-gateway:3000
ENV API_GATEWAY_URL=$API_GATEWAY_URL

COPY package.json ./
RUN npm install

COPY . ./
RUN npm run build

# ── Runtime: minimal standalone server ───────────────────────
FROM node:20-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3007

# Next's standalone output bundles only what the server needs.
COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static
COPY --from=builder /app/public ./public

EXPOSE 3007

HEALTHCHECK --interval=30s --timeout=3s --start-period=15s --retries=3 \
  CMD wget --no-verbose --tries=1 --spider http://localhost:3007/ || exit 1

CMD ["node", "server.js"]
