import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../db/prisma';
import { asyncHandler } from '../../middleware/errorHandler';
import {
  clearAuthCookies,
  requireAuth,
  requireSetupComplete,
  setAuthCookies,
} from '../../middleware/auth';
import { avatarUpload } from '../../middleware/upload';
import { generateToken, hashPassword, hashToken, verifyPassword } from '../../utils/crypto';
import { AppError } from '../../utils/errors';
import { env } from '../../config/env';
import { getSetting } from '../system/settingsService';
import { logAudit } from '../audit/auditService';

const router = Router();

const loginSchema = z.object({
  identifier: z.string().trim().min(1, 'Username or email is required'),
  password: z.string().min(1, 'Password is required'),
});

const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, 'Current password is required'),
    newPassword: z.string().min(8, 'New password must be at least 8 characters').max(128),
    confirmPassword: z.string(),
  })
  .refine((d) => d.newPassword === d.confirmPassword, {
    message: 'New passwords do not match',
    path: ['confirmPassword'],
  });

const profileUpdateSchema = z.object({
  fullName: z.string().trim().min(2).max(100).optional(),
  phone: z.string().trim().max(30).optional().nullable(),
  jobTitle: z.string().trim().max(100).optional().nullable(),
  themePreference: z.enum(['light', 'dark', 'system']).optional(),
});

router.post(
  '/login',
  requireSetupComplete,
  asyncHandler(async (req, res) => {
    const { identifier, password } = loginSchema.parse(req.body);
    const normalized = identifier.toLowerCase();

    const user = await prisma.user.findFirst({
      where: {
        OR: [{ username: normalized }, { email: normalized }],
      },
      include: {
        role: {
          include: {
            rolePermissions: { include: { permission: true } },
          },
        },
        permissionOverrides: { include: { permission: true } },
        supervisorScopes: { where: { isActive: true } },
      },
    });

    if (!user) {
      await logAudit({
        action: 'AUTH_LOGIN_FAILED',
        entityType: 'user',
        summary: `Failed login attempt for unknown identifier "${identifier}"`,
        req,
      });
      throw AppError.unauthorized('Invalid username/email or password.');
    }

    if (!user.isActive) {
      throw AppError.forbidden('Your account has been deactivated. Contact an administrator.');
    }

    if (user.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
      const remainingMins = Math.ceil((user.lockedUntil.getTime() - Date.now()) / 60_000);
      throw AppError.tooManyRequests(
        `Account temporarily locked due to repeated failed attempts. Try again in ${remainingMins} minute(s).`
      );
    }

    const valid = await verifyPassword(password, user.passwordHash);
    if (!valid) {
      const attempts = user.failedLoginAttempts + 1;
      const shouldLock = attempts >= env.maxFailedLoginAttempts;
      await prisma.user.update({
        where: { id: user.id },
        data: {
          failedLoginAttempts: shouldLock ? 0 : attempts,
          lockedUntil: shouldLock ? new Date(Date.now() + env.lockoutDurationMinutes * 60_000) : null,
        },
      });
      await logAudit({
        actorId: user.id,
        action: 'AUTH_LOGIN_FAILED',
        entityType: 'user',
        entityId: user.id,
        summary: `Failed login attempt for ${user.username} (${attempts}/${env.maxFailedLoginAttempts})`,
        req,
      });
      throw AppError.unauthorized('Invalid username/email or password.');
    }

    // Enforce max concurrent sessions per user
    const maxSessions = await getSetting<number>('max_sessions_per_user', 5);
    const timeoutMinutes = await getSetting<number>('session_timeout_minutes', 480);

    // Clean expired sessions
    await prisma.session.deleteMany({
      where: { userId: user.id, expiresAt: { lte: new Date() } },
    });

    const activeSessions = await prisma.session.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: 'asc' },
    });
    if (activeSessions.length >= maxSessions) {
      const toRemove = activeSessions.slice(0, activeSessions.length - maxSessions + 1);
      await prisma.session.deleteMany({
        where: { id: { in: toRemove.map((s) => s.id) } },
      });
    }

    const rawToken = generateToken(32);
    const csrfToken = generateToken(24);
    const expiresAt = new Date(Date.now() + timeoutMinutes * 60_000);

    await prisma.$transaction([
      prisma.session.create({
        data: {
          userId: user.id,
          tokenHash: hashToken(rawToken),
          csrfToken,
          ipAddress: req.ip || null,
          userAgent: (req.headers['user-agent'] || '').slice(0, 500) || null,
          expiresAt,
        },
      }),
      prisma.user.update({
        where: { id: user.id },
        data: { failedLoginAttempts: 0, lockedUntil: null, lastLoginAt: new Date() },
      }),
    ]);

    setAuthCookies(res, rawToken, csrfToken, expiresAt);

    await logAudit({
      actorId: user.id,
      action: 'AUTH_LOGIN',
      entityType: 'user',
      entityId: user.id,
      summary: `User ${user.username} logged in`,
      req,
    });

    const permSet = new Set(user.role.rolePermissions.map((rp) => rp.permission.key));
    if (user.role.name !== 'SUPER_ADMIN') {
      for (const ov of user.permissionOverrides) {
        if (ov.granted) permSet.add(ov.permission.key);
        else permSet.delete(ov.permission.key);
      }
    }

    res.json({
      csrfToken,
      user: {
        id: user.id,
        fullName: user.fullName,
        username: user.username,
        email: user.email,
        employeeId: user.employeeId,
        roleId: user.roleId,
        roleName: user.role.name,
        roleDisplayName: user.role.displayName,
        departmentId: user.departmentId,
        teamId: user.teamId,
        supervisorId: user.supervisorId,
        jobTitle: user.jobTitle,
        phone: user.phone,
        avatarPath: user.avatarPath,
        monitoringMode: user.monitoringMode,
        themePreference: user.themePreference,
        permissions: Array.from(permSet),
        scopeTeamIds: user.supervisorScopes.filter((s) => s.teamId).map((s) => s.teamId),
        scopeDepartmentIds: user.supervisorScopes.filter((s) => s.departmentId).map((s) => s.departmentId),
      },
    });
  })
);

router.post(
  '/logout',
  asyncHandler(async (req, res) => {
    if (req.sessionRecord) {
      await prisma.session.delete({ where: { id: req.sessionRecord.id } }).catch(() => {});
      await logAudit({
        actorId: req.user?.id,
        action: 'AUTH_LOGOUT',
        entityType: 'user',
        entityId: req.user?.id,
        summary: `User ${req.user?.username || 'unknown'} logged out`,
        req,
      });
    }
    clearAuthCookies(res);
    res.json({ message: 'Logged out successfully.' });
  })
);

router.get(
  '/me',
  requireAuth,
  asyncHandler(async (req, res) => {
    const detailed = await prisma.user.findUnique({
      where: { id: req.user!.id },
      select: {
        department: { select: { id: true, name: true } },
        team: { select: { id: true, name: true } },
        supervisor: { select: { id: true, fullName: true, email: true, jobTitle: true } },
      },
    });

    res.json({
      user: {
        ...req.user,
        department: detailed?.department || null,
        team: detailed?.team || null,
        supervisor: detailed?.supervisor || null,
      },
      csrfToken: req.sessionRecord!.csrfToken,
    });
  })
);

router.patch(
  '/profile',
  requireAuth,
  asyncHandler(async (req, res) => {
    const data = profileUpdateSchema.parse(req.body);
    const updated = await prisma.user.update({
      where: { id: req.user!.id },
      data,
      select: {
        id: true,
        fullName: true,
        phone: true,
        jobTitle: true,
        themePreference: true,
        avatarPath: true,
      },
    });
    res.json({ user: updated });
  })
);

router.post(
  '/avatar',
  requireAuth,
  avatarUpload.single('avatar'),
  asyncHandler(async (req, res) => {
    if (!req.file) throw AppError.badRequest('No image uploaded.');
    const avatarPath = `/uploads/avatars/${req.file.filename}`;
    await prisma.user.update({
      where: { id: req.user!.id },
      data: { avatarPath },
    });
    res.json({ avatarPath });
  })
);

router.post(
  '/change-password',
  requireAuth,
  asyncHandler(async (req, res) => {
    const { currentPassword, newPassword } = changePasswordSchema.parse(req.body);
    const user = await prisma.user.findUnique({ where: { id: req.user!.id } });
    if (!user) throw AppError.notFound('User not found.');

    const valid = await verifyPassword(currentPassword, user.passwordHash);
    if (!valid) throw AppError.badRequest('Current password is incorrect.');

    const passwordHash = await hashPassword(newPassword);
    await prisma.$transaction([
      prisma.user.update({
        where: { id: user.id },
        data: { passwordHash },
      }),
      // Revoke all other sessions
      prisma.session.deleteMany({
        where: { userId: user.id, id: { not: req.sessionRecord!.id } },
      }),
    ]);

    await logAudit({
      action: 'AUTH_PASSWORD_CHANGED',
      entityType: 'user',
      entityId: user.id,
      summary: `User ${user.username} changed their password`,
      req,
    });

    res.json({ message: 'Password updated successfully.' });
  })
);

router.get(
  '/sessions',
  requireAuth,
  asyncHandler(async (req, res) => {
    const sessions = await prisma.session.findMany({
      where: { userId: req.user!.id, expiresAt: { gt: new Date() } },
      orderBy: { lastActiveAt: 'desc' },
      select: {
        id: true,
        ipAddress: true,
        userAgent: true,
        lastActiveAt: true,
        createdAt: true,
        expiresAt: true,
      },
    });
    res.json({
      sessions: sessions.map((s) => ({
        ...s,
        isCurrent: s.id === req.sessionRecord!.id,
      })),
    });
  })
);

router.delete(
  '/sessions/:id',
  requireAuth,
  asyncHandler(async (req, res) => {
    const session = await prisma.session.findUnique({ where: { id: req.params.id } });
    if (!session || session.userId !== req.user!.id) {
      throw AppError.notFound('Session not found.');
    }
    await prisma.session.delete({ where: { id: session.id } });
    if (session.id === req.sessionRecord!.id) {
      clearAuthCookies(res);
    }
    res.json({ message: 'Session revoked.' });
  })
);

export default router;
