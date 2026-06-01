FROM node:20-alpine AS builder
WORKDIR /app
RUN echo '{"private":true,"workspaces":["packages/shared","services/payment-service"]}' > package.json
COPY packages/shared/package.json ./packages/shared/
COPY services/payment-service/package.json ./services/payment-service/
RUN npm install
COPY tsconfig.base.json ./
COPY packages/shared/ ./packages/shared/
COPY services/payment-service/ ./services/payment-service/
RUN npm run build -w packages/shared
RUN npm run build -w services/payment-service

FROM node:20-alpine
WORKDIR /app
ENV NODE_ENV=production
ENV SERVICE_NAME=payment-service
RUN echo '{"private":true,"workspaces":["packages/shared","services/payment-service"]}' > package.json
COPY packages/shared/package.json ./packages/shared/
COPY services/payment-service/package.json ./services/payment-service/
RUN npm install --omit=dev
COPY --from=builder /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder /app/services/payment-service/dist ./services/payment-service/dist
EXPOSE 3004
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
  CMD wget --no-verbose --tries=1 --spider http://localhost:3004/health || exit 1
CMD ["node", "services/payment-service/dist/index.js"]
