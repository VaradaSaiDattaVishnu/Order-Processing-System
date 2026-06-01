FROM node:20-alpine AS builder
WORKDIR /app
RUN echo '{"private":true,"workspaces":["packages/shared","services/notification-service"]}' > package.json
COPY packages/shared/package.json ./packages/shared/
COPY services/notification-service/package.json ./services/notification-service/
RUN npm install
COPY tsconfig.base.json ./
COPY packages/shared/ ./packages/shared/
COPY services/notification-service/ ./services/notification-service/
RUN npm run build -w packages/shared
RUN npm run build -w services/notification-service

FROM node:20-alpine
WORKDIR /app
ENV NODE_ENV=production
ENV SERVICE_NAME=notification-service
RUN echo '{"private":true,"workspaces":["packages/shared","services/notification-service"]}' > package.json
COPY packages/shared/package.json ./packages/shared/
COPY services/notification-service/package.json ./services/notification-service/
RUN npm install --omit=dev
COPY --from=builder /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder /app/services/notification-service/dist ./services/notification-service/dist
EXPOSE 3005
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
  CMD wget --no-verbose --tries=1 --spider http://localhost:3005/health || exit 1
CMD ["node", "services/notification-service/dist/index.js"]
