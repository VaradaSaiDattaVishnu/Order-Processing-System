FROM node:20-alpine AS builder
WORKDIR /app
RUN echo '{"private":true,"workspaces":["packages/shared","services/inventory-service"]}' > package.json
COPY packages/shared/package.json ./packages/shared/
COPY services/inventory-service/package.json ./services/inventory-service/
RUN npm install
COPY tsconfig.base.json ./
COPY packages/shared/ ./packages/shared/
COPY services/inventory-service/ ./services/inventory-service/
RUN npm run build -w packages/shared
RUN npm run build -w services/inventory-service

FROM node:20-alpine
WORKDIR /app
ENV NODE_ENV=production
ENV SERVICE_NAME=inventory-service
RUN echo '{"private":true,"workspaces":["packages/shared","services/inventory-service"]}' > package.json
COPY packages/shared/package.json ./packages/shared/
COPY services/inventory-service/package.json ./services/inventory-service/
RUN npm install --omit=dev
COPY --from=builder /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder /app/services/inventory-service/dist ./services/inventory-service/dist
EXPOSE 3003
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
  CMD wget --no-verbose --tries=1 --spider http://localhost:3003/health || exit 1
CMD ["node", "services/inventory-service/dist/index.js"]
