import fs from 'fs';
import path from 'path';
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../db/prisma';
import { env } from '../../config/env';
import { asyncHandler } from '../../middleware/errorHandler';
import { requireAuth, requirePermission, requireRole, requireSetupComplete } from '../../middleware/auth';
import { AppError } from '../../utils/errors';
import { verifyPassword } from '../../utils/crypto';
import { getAllSettings, getSetting, updateSettings } from './settingsService';
import { logAudit } from '../audit/auditService';

const router = Router();

// Public health check (used by Docker HEALTHCHECK)
router.get(
  '/health',
  asyncHandler(async (_req, res) => {
    await prisma.$queryRawUnsafe('SELECT 1;');
    res.json({
      status: 'ok',
      service: 'assetflow',
      timestamp: new Date().toISOString(),
      uptimeSeconds: Math.floor(process.uptime()),
    });
  })
);

router.use(requireSetupComplete, requireAuth);

const ALLOWED_SETTING_KEYS = new Set([
  'app_name',
  'session_timeout_minutes',
  'max_sessions_per_user',
  'require_supervisor_approval',
  'allow_direct_admin_when_no_supervisor',
  'allow_reassignment_requests',
  'default_supervisor_monitoring_mode',
  'show_holder_department_to_employees',
  'msg_employee_to_employee',
  'msg_tl_to_tl',
  'msg_tl_to_admin',
  'msg_user_to_admin',
  'msg_user_to_tl',
  'msg_group_conversations',
  'msg_attachments_enabled',
  'msg_max_attachment_mb',
  'notif_on_request_events',
  'notif_on_asset_events',
  'notif_on_chat_message',
  'audit_retention_days',
  'notification_retention_days',
  'backup_retention_count',
]);

// Settings read
router.get(
  '/settings',
  requirePermission('system.settings'),
  asyncHandler(async (_req, res) => {
    const settings = await getAllSettings();
    res.json({ settings });
  })
);

// Settings update
router.put(
  '/settings',
  requirePermission('system.settings'),
  asyncHandler(async (req, res) => {
    const schema = z.record(z.unknown());
    const raw = schema.parse(req.body);
    const filtered: Record<string, unknown> = {};

    for (const [k, v] of Object.entries(raw)) {
      if (!ALLOWED_SETTING_KEYS.has(k)) continue;
      if (k === 'session_timeout_minutes') filtered[k] = Math.min(10080, Math.max(15, Number(v) || 480));
      else if (k === 'max_sessions_per_user') filtered[k] = Math.min(20, Math.max(1, Number(v) || 5));
      else if (k === 'msg_max_attachment_mb') filtered[k] = Math.min(25, Math.max(1, Number(v) || 10));
      else filtered[k] = v;
    }

    const messagingChanged = Object.keys(filtered).some((k) => k.startsWith('msg_'));
    const updated = await updateSettings(filtered, req.user!.id);

    await logAudit({
      action: messagingChanged ? 'MESSAGING_POLICY_UPDATED' : 'SYSTEM_SETTINGS_UPDATED',
      entityType: 'app_settings',
      summary: `Updated ${Object.keys(filtered).length} system setting(s)`,
      changes: filtered,
      req,
    });

    res.json({ settings: updated });
  })
);

// ---- SQLite Hot Backup (VACUUM INTO) ----
router.get(
  '/backups',
  requirePermission('system.backup'),
  asyncHandler(async (_req, res) => {
    const files = fs
      .readdirSync(env.backupsDir)
      .filter((f) => f.endsWith('.db'))
      .map((name) => {
        const fullPath = path.join(env.backupsDir, name);
        const stat = fs.statSync(fullPath);
        return {
          name,
          sizeBytes: stat.size,
          createdAt: stat.mtime.toISOString(),
        };
      })
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    res.json({ backups: files });
  })
);

router.post(
  '/backups',
  requirePermission('system.backup'),
  asyncHandler(async (req, res) => {
    const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
    const filename = `assetflow-backup-${timestamp}.db`;
    const destPath = path.join(env.backupsDir, filename);
    const escapedPath = destPath.replace(/'/g, "''").replace(/\\/g, '/');

    // Consistent snapshot even while SQLite WAL mode has active readers/writers
    await prisma.$executeRawUnsafe(`VACUUM INTO '${escapedPath}';`);

    // Enforce retention policy
    const maxCount = await getSetting<number>('backup_retention_count', 10);
    const allBackups = fs
      .readdirSync(env.backupsDir)
      .filter((f) => f.endsWith('.db'))
      .map((name) => ({ name, mtime: fs.statSync(path.join(env.backupsDir, name)).mtimeMs }))
      .sort((a, b) => b.mtime - a.mtime);

    if (allBackups.length > maxCount) {
      for (const old of allBackups.slice(maxCount)) {
        fs.unlinkSync(path.join(env.backupsDir, old.name));
      }
    }

    const stat = fs.statSync(destPath);
    await logAudit({
      action: 'SYSTEM_BACKUP_CREATED',
      entityType: 'backup',
      entityId: filename,
      summary: `Created database backup "${filename}" (${stat.size} bytes)`,
      req,
    });

    res.status(201).json({
      backup: {
        name: filename,
        sizeBytes: stat.size,
        createdAt: stat.mtime.toISOString(),
      },
    });
  })
);

router.get(
  '/backups/:filename/download',
  requirePermission('system.backup'),
  asyncHandler(async (req, res) => {
    const safeName = path.basename(req.params.filename);
    if (!safeName.endsWith('.db') || safeName !== req.params.filename) {
      throw AppError.badRequest('Invalid backup filename.');
    }
    const fullPath = path.join(env.backupsDir, safeName);
    if (!fs.existsSync(fullPath)) throw AppError.notFound('Backup file not found.');
    res.download(fullPath, safeName);
  })
);

router.delete(
  '/backups/:filename',
  requirePermission('system.backup'),
  asyncHandler(async (req, res) => {
    const safeName = path.basename(req.params.filename);
    if (!safeName.endsWith('.db') || safeName !== req.params.filename) {
      throw AppError.badRequest('Invalid backup filename.');
    }
    const fullPath = path.join(env.backupsDir, safeName);
    if (!fs.existsSync(fullPath)) throw AppError.notFound('Backup file not found.');
    fs.unlinkSync(fullPath);

    await logAudit({
      action: 'SYSTEM_BACKUP_DELETED',
      entityType: 'backup',
      entityId: safeName,
      summary: `Deleted database backup "${safeName}"`,
      req,
    });

    res.json({ message: 'Backup deleted.' });
  })
);

// ---- Run Data Retention Cleanup ----
router.post(
  '/retention/cleanup',
  requireRole('SUPER_ADMIN'),
  asyncHandler(async (req, res) => {
    const auditDays = await getSetting<number>('audit_retention_days', 365);
    const notifDays = await getSetting<number>('notification_retention_days', 90);
    const auditCutoff = new Date(Date.now() - auditDays * 86400_000);
    const notifCutoff = new Date(Date.now() - notifDays * 86400_000);

    const [deletedNotifs, deletedSessions] = await Promise.all([
      prisma.notification.deleteMany({ where: { isRead: true, createdAt: { lt: notifCutoff } } }),
      prisma.session.deleteMany({ where: { expiresAt: { lt: new Date() } } }),
    ]);

    const deletedAudits = await prisma.auditLog.deleteMany({ where: { createdAt: { lt: auditCutoff } } });

    await logAudit({
      action: 'RETENTION_CLEANUP',
      entityType: 'system',
      summary: `Retention cleanup removed ${deletedNotifs.count} notifications, ${deletedAudits.count} audit logs, ${deletedSessions.count} expired sessions`,
      req,
    });

    res.json({
      removed: {
        notifications: deletedNotifs.count,
        auditLogs: deletedAudits.count,
        expiredSessions: deletedSessions.count,
      },
    });
  })
);

// ---- Super Admin Controlled Settings Reset (NEVER public!) ----
router.post(
  '/reset-settings',
  requireRole('SUPER_ADMIN'),
  asyncHandler(async (req, res) => {
    const { currentPassword } = z.object({ currentPassword: z.string().min(1) }).parse(req.body);
    const user = await prisma.user.findUnique({ where: { id: req.user!.id } });
    if (!user || !(await verifyPassword(currentPassword, user.passwordHash))) {
      throw AppError.forbidden('Password verification failed.');
    }

    const { DEFAULT_APP_SETTINGS } = await import('../../db/seedCatalog');
    const defaults: Record<string, unknown> = {};
    for (const s of DEFAULT_APP_SETTINGS) {
      defaults[s.key] = JSON.parse(s.value);
    }
    const updated = await updateSettings(defaults, req.user!.id);

    await logAudit({
      action: 'SYSTEM_SETTINGS_RESET',
      entityType: 'app_settings',
      summary: 'Super Admin reset application settings to defaults',
      req,
    });

    res.json({ message: 'Application settings reset to defaults.', settings: updated });
  })
);

export default router;
