#!/bin/sh
set -e
TS=$(date -u +"%Y%m%dT%H%M%SZ")
DEST="/app/storage/backups/assetflow-cli-${TS}.db"
docker compose exec -T assetflow node -e "
  const { PrismaClient } = require('@prisma/client');
  const p = new PrismaClient();
  p.\$executeRawUnsafe(\"VACUUM INTO '${DEST}'\").then(() => { console.log('Backup created: ${DEST}'); return p.\$disconnect(); });
"
