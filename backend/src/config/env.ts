import path from 'path';
import fs from 'fs';
import dotenv from 'dotenv';

const projectRoot = path.resolve(__dirname, '../../..');
dotenv.config({ path: path.join(projectRoot, '.env') });

function ensureDir(dirPath: string): string {
  if (!fs.existsSync(dirPath)) {
    fs.mkdirSync(dirPath, { recursive: true });
  }
  return dirPath;
}

const defaultStorageDir = path.join(projectRoot, 'storage');
const storageDir = path.resolve(process.env.STORAGE_DIR || defaultStorageDir);
const databaseDir = ensureDir(path.join(storageDir, 'database'));
const uploadsDir = ensureDir(process.env.UPLOADS_DIR ? path.resolve(process.env.UPLOADS_DIR) : path.join(storageDir, 'uploads'));
const backupsDir = ensureDir(process.env.BACKUPS_DIR ? path.resolve(process.env.BACKUPS_DIR) : path.join(storageDir, 'backups'));

ensureDir(path.join(uploadsDir, 'logos'));
ensureDir(path.join(uploadsDir, 'assets'));
ensureDir(path.join(uploadsDir, 'avatars'));
ensureDir(path.join(uploadsDir, 'messages'));

function resolveDatabaseUrl(): string {
  const raw = process.env.DATABASE_URL;
  if (!raw) {
    return `file:${path.join(databaseDir, 'assetflow.db').replace(/\\/g, '/')}`;
  }
  if (raw.startsWith('file:')) {
    const filePart = raw.slice(5);
    if (path.isAbsolute(filePart)) {
      ensureDir(path.dirname(filePart));
      return `file:${filePart.replace(/\\/g, '/')}`;
    }
    const prismaDir = path.join(projectRoot, 'prisma');
    const resolved = path.resolve(prismaDir, filePart);
    ensureDir(path.dirname(resolved));
    return `file:${resolved.replace(/\\/g, '/')}`;
  }
  return raw;
}

const resolvedDatabaseUrl = resolveDatabaseUrl();
process.env.DATABASE_URL = resolvedDatabaseUrl;

export const env = {
  projectRoot,
  nodeEnv: process.env.NODE_ENV || 'development',
  isProd: process.env.NODE_ENV === 'production',
  isTest: process.env.NODE_ENV === 'test' || !!process.env.VITEST,
  port: parseInt(process.env.PORT || '3000', 10),
  host: process.env.HOST || '0.0.0.0',
  appUrl: process.env.APP_URL || 'http://localhost:3000',
  databaseUrl: resolvedDatabaseUrl,
  databasePath: resolvedDatabaseUrl.startsWith('file:') ? resolvedDatabaseUrl.slice(5) : '',
  storageDir,
  databaseDir,
  uploadsDir,
  backupsDir,
  sessionSecret: process.env.SESSION_SECRET || 'assetflow-dev-ephemeral-secret-change-in-production',
  cookieSecure: process.env.COOKIE_SECURE === 'true',
  trustProxy: parseInt(process.env.TRUST_PROXY || '0', 10),
  rateLimitWindowMs: parseInt(process.env.RATE_LIMIT_WINDOW_MS || '900000', 10),
  rateLimitMax: parseInt(process.env.RATE_LIMIT_MAX || '300', 10),
  authRateLimitMax: parseInt(process.env.AUTH_RATE_LIMIT_MAX || '25', 10),
  maxFailedLoginAttempts: parseInt(process.env.MAX_FAILED_LOGIN_ATTEMPTS || '5', 10),
  lockoutDurationMinutes: parseInt(process.env.LOCKOUT_DURATION_MINUTES || '15', 10),
  maxLogoSizeBytes: parseInt(process.env.MAX_LOGO_SIZE_MB || '5', 10) * 1024 * 1024,
  maxAttachmentSizeBytes: parseInt(process.env.MAX_ATTACHMENT_SIZE_MB || '10', 10) * 1024 * 1024,
  frontendDistDir: path.join(projectRoot, 'frontend', 'dist'),
};

export const SESSION_COOKIE_NAME = 'assetflow_sid';
export const CSRF_COOKIE_NAME = 'assetflow_csrf';
export const CSRF_HEADER_NAME = 'x-csrf-token';
