FROM node:20-alpine AS builder
WORKDIR /app
RUN echo '{"private":true,"workspaces":["packages/shared","services/anomaly-service"]}' > package.json
COPY packages/shared/package.json ./packages/shared/
COPY services/anomaly-service/package.json ./services/anomaly-service/
RUN npm install
COPY tsconfig.base.json ./
COPY packages/shared/ ./packages/shared/
COPY services/anomaly-service/ ./services/anomaly-service/
RUN npm run build -w packages/shared
RUN npm run build -w services/anomaly-service

FROM node:20-alpine
WORKDIR /app
ENV NODE_ENV=production
ENV SERVICE_NAME=anomaly-service
RUN echo '{"private":true,"workspaces":["packages/shared","services/anomaly-service"]}' > package.json
COPY packages/shared/package.json ./packages/shared/
COPY services/anomaly-service/package.json ./services/anomaly-service/
RUN npm install --omit=dev
COPY --from=builder /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder /app/services/anomaly-service/dist ./services/anomaly-service/dist
EXPOSE 3006
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
  CMD wget --no-verbose --tries=1 --spider http://localhost:3006/health || exit 1
CMD ["node", "services/anomaly-service/dist/index.js"]
