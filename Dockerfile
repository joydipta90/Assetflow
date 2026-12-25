# ==============================================================================
# AssetFlow — Multi-Stage Production Dockerfile
# ==============================================================================

# 1. Build Stage
FROM node:22-bookworm-slim AS builder

WORKDIR /app

RUN apt-get update -y && apt-get install -y openssl ca-certificates && rm -rf /var/lib/apt/lists/*

# Copy workspace manifests first for layer caching
COPY package.json package-lock.json* ./
COPY backend/package.json ./backend/
COPY frontend/package.json ./frontend/
COPY prisma ./prisma/

RUN npm install --no-audit --no-fund

# Copy source code
COPY backend ./backend
COPY frontend ./frontend

# Generate Prisma Client and build both backend & frontend
RUN npm run db:generate \
 && npm run build -w backend \
 && npm run build -w frontend

# 2. Production Runtime Stage
FROM node:22-bookworm-slim AS runner

WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3000
ENV HOST=0.0.0.0
ENV STORAGE_DIR=/app/storage
ENV DATABASE_URL=file:/app/storage/database/assetflow.db
ENV UPLOADS_DIR=/app/storage/uploads
ENV BACKUPS_DIR=/app/storage/backups

RUN apt-get update -y && apt-get install -y openssl ca-certificates curl && rm -rf /var/lib/apt/lists/*

COPY package.json package-lock.json* ./
COPY backend/package.json ./backend/
COPY frontend/package.json ./frontend/
COPY prisma ./prisma/

# Install production deps + Prisma CLI (for db push on startup)
RUN npm install --omit=dev --no-audit --no-fund \
 && npm install -g prisma@6.19.3 \
 && npm cache clean --force

# Copy built artifacts and Prisma generated client
COPY --from=builder /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=builder /app/node_modules/@prisma/client ./node_modules/@prisma/client
COPY --from=builder /app/backend/dist ./backend/dist
COPY --from=builder /app/frontend/dist ./frontend/dist
COPY docker/entrypoint.sh /usr/local/bin/entrypoint.sh

RUN sed -i 's/\r$//' /usr/local/bin/entrypoint.sh \
 && chmod +x /usr/local/bin/entrypoint.sh \
 && mkdir -p /app/storage/database /app/storage/uploads/logos /app/storage/uploads/assets /app/storage/uploads/avatars /app/storage/uploads/messages /app/storage/backups

VOLUME ["/app/storage/database", "/app/storage/uploads", "/app/storage/backups"]

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD curl -fsS http://127.0.0.1:3000/api/system/health || exit 1

ENTRYPOINT ["/usr/local/bin/entrypoint.sh"]
