import { PrismaClient } from '@prisma/client';
import { env } from '../config/env';

declare global {
  // eslint-disable-next-line no-var
  var __assetflowPrisma: PrismaClient | undefined;
}

export function createPrismaClient(): PrismaClient {
  return new PrismaClient({
    datasources: {
      db: {
        url: env.databaseUrl,
      },
    },
    log: env.isProd ? ['error', 'warn'] : ['error'],
  });
}

export const prisma: PrismaClient = global.__assetflowPrisma ?? createPrismaClient();

if (!env.isProd) {
  global.__assetflowPrisma = prisma;
}

/**
 * Configure SQLite durability/concurrency pragmas and enforce the partial
 * unique index preventing multiple active assignments on the same asset.
 */
export async function initializeSqlite(): Promise<void> {
  await prisma.$queryRawUnsafe('PRAGMA journal_mode = WAL;');
  await prisma.$queryRawUnsafe('PRAGMA foreign_keys = ON;');
  await prisma.$queryRawUnsafe('PRAGMA busy_timeout = 5000;');
  await prisma.$queryRawUnsafe('PRAGMA synchronous = NORMAL;');
  // Partial unique index: at most ONE active or pending-return assignment per asset
  await prisma.$executeRawUnsafe(`
    CREATE UNIQUE INDEX IF NOT EXISTS "asset_assignments_one_active_per_asset"
    ON "asset_assignments" ("asset_id")
    WHERE "status" IN ('ACTIVE', 'PENDING_RETURN');
  `);
}
