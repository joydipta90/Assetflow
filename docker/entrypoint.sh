#!/bin/sh
set -e

mkdir -p /app/storage/database \
         /app/storage/uploads/logos \
         /app/storage/uploads/assets \
         /app/storage/uploads/avatars \
         /app/storage/uploads/messages \
         /app/storage/backups

echo "[AssetFlow] Syncing SQLite schema..."
prisma db push --schema=/app/prisma/schema.prisma --skip-generate --accept-data-loss

echo "[AssetFlow] Starting server..."
exec node /app/backend/dist/server.js
