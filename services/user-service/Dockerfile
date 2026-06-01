FROM node:20-alpine AS builder
WORKDIR /app
RUN echo '{"private":true,"workspaces":["packages/shared","services/user-service"]}' > package.json
COPY packages/shared/package.json ./packages/shared/
COPY services/user-service/package.json ./services/user-service/
RUN npm install
COPY tsconfig.base.json ./
COPY packages/shared/ ./packages/shared/
COPY services/user-service/ ./services/user-service/
RUN npm run build -w packages/shared
RUN npm run build -w services/user-service

FROM node:20-alpine
WORKDIR /app
ENV NODE_ENV=production
ENV SERVICE_NAME=user-service
RUN echo '{"private":true,"workspaces":["packages/shared","services/user-service"]}' > package.json
COPY packages/shared/package.json ./packages/shared/
COPY services/user-service/package.json ./services/user-service/
RUN npm install --omit=dev
COPY --from=builder /app/packages/shared/dist ./packages/shared/dist
COPY --from=builder /app/services/user-service/dist ./services/user-service/dist
EXPOSE 3001
HEALTHCHECK --interval=30s --timeout=3s --start-period=10s --retries=3 \
  CMD wget --no-verbose --tries=1 --spider http://localhost:3001/health || exit 1
CMD ["node", "services/user-service/dist/index.js"]
