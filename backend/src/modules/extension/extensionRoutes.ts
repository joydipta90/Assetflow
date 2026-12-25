import { Router } from 'express';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { prisma } from '../../db/prisma';
import { env } from '../../config/env';
import { asyncHandler } from '../../middleware/errorHandler';
import {
  hasPermission,
  isSetupCompleted,
  loadAuthUserById,
  requireAuth,
  requireSetupComplete,
} from '../../middleware/auth';
import { generateToken, hashToken, verifyPassword } from '../../utils/crypto';
import { calculateDuration } from '../../utils/duration';
import { AppError } from '../../utils/errors';
import {
  buildDeploymentScopeWhere,
  buildUserScopeWhere,
  canSupervisorViewUser,
  canUsersMessage,
  isAdminOrSuper,
} from '../../services/scopeService';
import { getMessagingPolicy, getSetting } from '../system/settingsService';
import { logAudit } from '../audit/auditService';
import { createNotification, getSocketIO, notifyAdmins } from '../notifications/notificationService';

const router = Router();

const ACCESS_TOKEN_TTL_MS = 15 * 60 * 1000; // 15 minutes
const REFRESH_TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const REFRESH_TOKEN_REMEMBER_TTL_MS = 30 * 24 * 60 * 60 * 1000; // 30 days

const loginSchema = z.object({
  identifier: z.string().trim().min(1, 'Username or email is required'),
  password: z.string().min(1, 'Password is required'),
  rememberMe: z.boolean().optional().default(false),
});

const refreshSchema = z.object({
  refreshToken: z.string().min(20, 'Refresh token is required'),
});

const createRequestSchema = z.object({
  assetId: z.string().min(1),
  type: z.enum(['NEW_ASSET', 'REASSIGNMENT', 'RETURN']).optional(),
  reason: z.string().trim().min(5, 'Reason must be at least 5 characters').max(1000),
  priority: z.enum(['LOW', 'NORMAL', 'HIGH', 'URGENT']).default('NORMAL'),
});

const approvalCommentSchema = z.object({
  comment: z.string().trim().max(500).optional().nullable(),
});

const directConvSchema = z.object({
  recipientId: z.string().min(1),
});

const messageSchema = z.object({
  content: z.string().trim().min(1, 'Message cannot be empty').max(4000),
});

async function getOrgBranding() {
  const org = await prisma.organization.findFirst({
    select: { name: true, shortName: true, logoPath: true, timezone: true, setupCompleted: true },
  });
  const appName = await getSetting<string>('app_name', 'AssetFlow');
  return {
    appName,
    setupCompleted: Boolean(org?.setupCompleted),
    organization: org?.setupCompleted
      ? {
          name: org.name,
          shortName: org.shortName,
          logoPath: org.logoPath,
          timezone: org.timezone,
        }
      : null,
  };
}

async function generateReferenceNumber(): Promise<string> {
  const year = new Date().getUTCFullYear();
  const prefix = `REQ-${year}-`;
  const count = await prisma.assetRequest.count({ where: { referenceNumber: { startsWith: prefix } } });
  let seq = count + 1;
  while (true) {
    const candidate = `${prefix}${String(seq).padStart(4, '0')}`;
    const exists = await prisma.assetRequest.findUnique({ where: { referenceNumber: candidate } });
    if (!exists) return candidate;
    seq += 1;
  }
}

async function getUnreadCounts(userId: string) {
  const [unreadNotifications, memberships] = await Promise.all([
    prisma.notification.count({ where: { userId, isRead: false } }),
    prisma.conversationMember.findMany({
      where: { userId, conversation: { isActive: true } },
      select: { conversationId: true, lastReadAt: true },
    }),
  ]);

  let unreadMessages = 0;
  for (const m of memberships) {
    unreadMessages += await prisma.message.count({
      where: {
        conversationId: m.conversationId,
        senderId: { not: userId },
        isDeleted: false,
        ...(m.lastReadAt ? { createdAt: { gt: m.lastReadAt } } : {}),
      },
    });
  }
  return { unreadNotifications, unreadMessages };
}

// ============================================================================
// 1. Public Health & Server Discovery Check
// ============================================================================
router.get(
  '/health',
  asyncHandler(async (_req, res) => {
    await prisma.$queryRawUnsafe('SELECT 1;');
    const branding = await getOrgBranding();
    res.json({
      status: 'ok',
      service: 'assetflow',
      apiVersion: '1.0',
      extensionCompatible: true,
      ...branding,
      timestamp: new Date().toISOString(),
    });
  })
);

// ============================================================================
// 2. Extension Authentication (Short-Lived Access + Rotating Refresh Tokens)
// ============================================================================
router.post(
  '/auth/login',
  requireSetupComplete,
  asyncHandler(async (req, res) => {
    const { identifier, password, rememberMe } = loginSchema.parse(req.body);
    const normalized = identifier.toLowerCase();

    const user = await prisma.user.findFirst({
      where: { OR: [{ username: normalized }, { email: normalized }] },
      include: { role: true },
    });

    if (!user) {
      await logAudit({
        action: 'EXTENSION_LOGIN_FAILED',
        entityType: 'user',
        summary: `Failed extension login for unknown identifier "${identifier}"`,
        req,
      });
      throw AppError.unauthorized('Invalid username/email or password.');
    }

    if (!user.isActive) {
      throw AppError.forbidden('Your account has been deactivated.');
    }

    if (user.lockedUntil && user.lockedUntil.getTime() > Date.now()) {
      const mins = Math.ceil((user.lockedUntil.getTime() - Date.now()) / 60_000);
      throw AppError.tooManyRequests(`Account temporarily locked. Try again in ${mins} minute(s).`);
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
      throw AppError.unauthorized('Invalid username/email or password.');
    }

    // Enforce max concurrent sessions across web + extension
    const maxSessions = await getSetting<number>('max_sessions_per_user', 5);
    await prisma.session.deleteMany({
      where: {
        userId: user.id,
        OR: [
          { authType: 'WEB', expiresAt: { lte: new Date() } },
          { authType: 'EXTENSION', refreshExpiresAt: { lte: new Date() } },
        ],
      },
    });
    const active = await prisma.session.findMany({
      where: { userId: user.id },
      orderBy: { createdAt: 'asc' },
    });
    if (active.length >= maxSessions) {
      const drop = active.slice(0, active.length - maxSessions + 1);
      await prisma.session.deleteMany({ where: { id: { in: drop.map((s) => s.id) } } });
    }

    const rawAccess = generateToken(32);
    const rawRefresh = generateToken(40);
    const now = Date.now();
    const accessExpiresAt = new Date(now + ACCESS_TOKEN_TTL_MS);
    const refreshExpiresAt = new Date(now + (rememberMe ? REFRESH_TOKEN_REMEMBER_TTL_MS : REFRESH_TOKEN_TTL_MS));

    await prisma.$transaction([
      prisma.session.create({
        data: {
          userId: user.id,
          authType: 'EXTENSION',
          tokenHash: hashToken(rawAccess),
          refreshTokenHash: hashToken(rawRefresh),
          refreshExpiresAt,
          csrfToken: generateToken(16),
          ipAddress: req.ip || null,
          userAgent: (req.headers['user-agent'] || 'AssetFlow Companion').slice(0, 500),
          expiresAt: accessExpiresAt,
        },
      }),
      prisma.user.update({
        where: { id: user.id },
        data: { failedLoginAttempts: 0, lockedUntil: null, lastLoginAt: new Date() },
      }),
    ]);

    const authUser = await loadAuthUserById(user.id);
    const branding = await getOrgBranding();

    await logAudit({
      actorId: user.id,
      action: 'EXTENSION_LOGIN',
      entityType: 'user',
      entityId: user.id,
      summary: `User ${user.username} signed in via AssetFlow Companion extension`,
      req,
    });

    res.json({
      accessToken: rawAccess,
      accessExpiresAt: accessExpiresAt.toISOString(),
      refreshToken: rawRefresh,
      refreshExpiresAt: refreshExpiresAt.toISOString(),
      user: authUser,
      ...branding,
    });
  })
);

router.post(
  '/auth/refresh',
  requireSetupComplete,
  asyncHandler(async (req, res) => {
    const { refreshToken } = refreshSchema.parse(req.body);
    const refreshHash = hashToken(refreshToken);

    const session = await prisma.session.findUnique({
      where: { refreshTokenHash: refreshHash },
    });
    if (!session || session.authType !== 'EXTENSION') {
      throw AppError.unauthorized('Invalid refresh token. Please sign in again.');
    }

    if (!session.refreshExpiresAt || session.refreshExpiresAt.getTime() <= Date.now()) {
      await prisma.session.delete({ where: { id: session.id } }).catch(() => {});
      throw AppError.unauthorized('Extension session expired. Please sign in again.');
    }

    const authUser = await loadAuthUserById(session.userId);
    if (!authUser) {
      await prisma.session.delete({ where: { id: session.id } }).catch(() => {});
      throw AppError.unauthorized('Account is inactive. Please sign in again.');
    }

    // Rotate both access and refresh tokens atomically
    const newAccess = generateToken(32);
    const newRefresh = generateToken(40);
    const remainingMs = Math.max(REFRESH_TOKEN_TTL_MS, session.refreshExpiresAt.getTime() - Date.now());
    const accessExpiresAt = new Date(Date.now() + ACCESS_TOKEN_TTL_MS);
    const refreshExpiresAt = new Date(Date.now() + Math.min(remainingMs, REFRESH_TOKEN_REMEMBER_TTL_MS));

    await prisma.session.update({
      where: { id: session.id },
      data: {
        tokenHash: hashToken(newAccess),
        refreshTokenHash: hashToken(newRefresh),
        expiresAt: accessExpiresAt,
        refreshExpiresAt,
        lastActiveAt: new Date(),
      },
    });

    res.json({
      accessToken: newAccess,
      accessExpiresAt: accessExpiresAt.toISOString(),
      refreshToken: newRefresh,
      refreshExpiresAt: refreshExpiresAt.toISOString(),
      user: authUser,
    });
  })
);

// Protected extension routes below
router.use(requireSetupComplete, requireAuth);

router.get(
  '/auth/me',
  asyncHandler(async (req, res) => {
    const [branding, counts] = await Promise.all([getOrgBranding(), getUnreadCounts(req.user!.id)]);
    res.json({
      user: req.user,
      ...branding,
      ...counts,
    });
  })
);

router.post(
  '/auth/logout',
  asyncHandler(async (req, res) => {
    if (req.sessionRecord) {
      await prisma.session.delete({ where: { id: req.sessionRecord.id } }).catch(() => {});
      await logAudit({
        actorId: req.user?.id,
        action: 'EXTENSION_LOGOUT',
        entityType: 'user',
        entityId: req.user?.id,
        summary: `User ${req.user?.username} signed out from AssetFlow Companion extension`,
        req,
      });
    }
    res.json({ message: 'Logged out.' });
  })
);

// ============================================================================
// 3. Role-Aware Extension Dashboard
// ============================================================================
router.get(
  '/dashboard',
  asyncHandler(async (req, res) => {
    const user = req.user!;
    const [branding, counts, statusRows, recentNotifications] = await Promise.all([
      getOrgBranding(),
      getUnreadCounts(user.id),
      prisma.asset.groupBy({ by: ['status'], _count: { id: true } }),
      prisma.notification.findMany({
        where: { userId: user.id },
        orderBy: { createdAt: 'desc' },
        take: 5,
      }),
    ]);

    const statusCounts: Record<string, number> = {};
    let totalAssets = 0;
    for (const r of statusRows) {
      statusCounts[r.status] = r._count.id;
      totalAssets += r._count.id;
    }

    if (isAdminOrSuper(user)) {
      const [pendingRequests, pendingReassignments, totalUsers, recentRequests] = await Promise.all([
        prisma.assetRequest.count({
          where: {
            status: { in: ['SUBMITTED', 'PENDING_SUPERVISOR_APPROVAL', 'SUPERVISOR_APPROVED', 'PENDING_ADMIN_APPROVAL', 'ALLOCATION_IN_PROGRESS'] },
          },
        }),
        prisma.assetRequest.count({
          where: {
            type: 'REASSIGNMENT',
            status: { in: ['SUBMITTED', 'PENDING_SUPERVISOR_APPROVAL', 'SUPERVISOR_APPROVED', 'PENDING_ADMIN_APPROVAL', 'ALLOCATION_IN_PROGRESS'] },
          },
        }),
        prisma.user.count({ where: { isActive: true } }),
        prisma.assetRequest.findMany({
          where: {
            status: { in: ['PENDING_SUPERVISOR_APPROVAL', 'PENDING_ADMIN_APPROVAL', 'ALLOCATION_IN_PROGRESS'] },
          },
          orderBy: { createdAt: 'desc' },
          take: 5,
          include: {
            asset: { select: { id: true, assetCode: true, name: true } },
            requester: { select: { id: true, fullName: true } },
          },
        }),
      ]);

      res.json({
        role: user.roleName,
        ...branding,
        ...counts,
        stats: {
          totalAssets,
          availableAssets: statusCounts.AVAILABLE || 0,
          assignedAssets: statusCounts.ASSIGNED || 0,
          underMaintenance: statusCounts.UNDER_MAINTENANCE || 0,
          pendingRequests,
          pendingReassignments,
          totalUsers,
        },
        recentRequests,
        recentNotifications,
      });
      return;
    }

    if (user.roleName === 'SUPERVISOR') {
      const userScope = buildUserScopeWhere(user);
      const depScope = buildDeploymentScopeWhere(user);
      const [teamCount, teamActiveAssets, pendingApprovals] = await Promise.all([
        prisma.user.count({ where: { AND: [userScope, { isActive: true }] } }),
        prisma.assetAssignment.count({ where: { AND: [depScope, { status: { in: ['ACTIVE', 'PENDING_RETURN'] } }] } }),
        prisma.assetRequest.count({
          where: {
            status: 'PENDING_SUPERVISOR_APPROVAL',
            ...(user.monitoringMode === 'GLOBAL' ? {} : { supervisorId: user.id }),
          },
        }),
      ]);

      res.json({
        role: user.roleName,
        monitoringMode: user.monitoringMode,
        ...branding,
        ...counts,
        stats: {
          teamMembers: teamCount,
          teamAssets: teamActiveAssets,
          availableAssets: statusCounts.AVAILABLE || 0,
          pendingApprovals,
        },
        recentNotifications,
      });
      return;
    }

    const [myAssets, myPendingRequests] = await Promise.all([
      prisma.asset.findMany({
        where: { currentAssignedUserId: user.id },
        take: 6,
        include: {
          category: { select: { name: true } },
          assignments: { where: { status: { in: ['ACTIVE', 'PENDING_RETURN'] } }, take: 1 },
        },
      }),
      prisma.assetRequest.count({
        where: {
          requesterId: user.id,
          status: { in: ['SUBMITTED', 'PENDING_SUPERVISOR_APPROVAL', 'SUPERVISOR_APPROVED', 'PENDING_ADMIN_APPROVAL', 'ALLOCATION_IN_PROGRESS'] },
        },
      }),
    ]);

    res.json({
      role: user.roleName,
      ...branding,
      ...counts,
      stats: {
        myAssetsCount: myAssets.length,
        availableAssets: statusCounts.AVAILABLE || 0,
        pendingRequests: myPendingRequests,
      },
      myAssets: myAssets.map((a) => ({
        ...a,
        duration: a.assignments[0] ? calculateDuration(a.assignments[0].deployedAt) : null,
      })),
      recentNotifications,
    });
  })
);

// ============================================================================
// 4. Assets (List, My Assets, Available) — privacy sanitized
// ============================================================================
router.get(
  '/assets/my-assets',
  asyncHandler(async (req, res) => {
    const assets = await prisma.asset.findMany({
      where: { currentAssignedUserId: req.user!.id },
      include: {
        category: { select: { id: true, name: true, prefix: true } },
        location: { select: { name: true } },
        assignments: { where: { status: { in: ['ACTIVE', 'PENDING_RETURN'] } }, take: 1 },
      },
      orderBy: { updatedAt: 'desc' },
    });

    res.json({
      assets: assets.map((a) => ({
        id: a.id,
        assetCode: a.assetCode,
        name: a.name,
        brand: a.brand,
        model: a.model,
        status: a.status,
        category: a.category,
        location: a.location,
        assignedAt: a.assignments[0]?.deployedAt || null,
        duration: a.assignments[0] ? calculateDuration(a.assignments[0].deployedAt) : null,
      })),
    });
  })
);

router.get(
  '/assets/available',
  asyncHandler(async (req, res) => {
    const search = typeof req.query.search === 'string' && req.query.search.trim() ? req.query.search.trim() : undefined;
    const assets = await prisma.asset.findMany({
      where: {
        status: 'AVAILABLE',
        ...(search
          ? {
              OR: [
                { assetCode: { contains: search } },
                { name: { contains: search } },
                { brand: { contains: search } },
                { category: { name: { contains: search } } },
              ],
            }
          : {}),
      },
      include: {
        category: { select: { id: true, name: true, prefix: true } },
        location: { select: { name: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 40,
    });
    res.json({ assets });
  })
);

router.get(
  '/assets',
  asyncHandler(async (req, res) => {
    const search = typeof req.query.search === 'string' && req.query.search.trim() ? req.query.search.trim() : undefined;
    const status = typeof req.query.status === 'string' && req.query.status ? req.query.status : undefined;
    const limit = Math.min(50, Math.max(5, Number(req.query.limit) || 25));

    const where: Prisma.AssetWhereInput = {
      ...(status ? { status } : {}),
      ...(search
        ? {
            OR: [
              { assetCode: { contains: search } },
              { name: { contains: search } },
              { brand: { contains: search } },
              { model: { contains: search } },
              { category: { name: { contains: search } } },
            ],
          }
        : {}),
    };

    const canSeeFull = isAdminOrSuper(req.user!) || req.user!.roleName === 'SUPERVISOR';
    const showHolderDept = await getSetting<boolean>('show_holder_department_to_employees', true);
    const allowReassign = await getSetting<boolean>('allow_reassignment_requests', true);

    const rows = await prisma.asset.findMany({
      where,
      include: {
        category: { select: { name: true, prefix: true } },
        location: { select: { name: true } },
        currentAssignedUser: {
          select: { id: true, fullName: true, department: { select: { name: true } } },
        },
        assignments: { where: { status: { in: ['ACTIVE', 'PENDING_RETURN'] } }, take: 1 },
      },
      orderBy: { updatedAt: 'desc' },
      take: limit,
    });

    res.json({
      allowReassign,
      assets: rows.map((a) => ({
        id: a.id,
        assetCode: a.assetCode,
        name: a.name,
        brand: a.brand,
        model: a.model,
        status: a.status,
        category: a.category,
        location: a.location,
        currentAssignedUserId: a.currentAssignedUserId,
        currentAssignedUser: a.currentAssignedUser
          ? {
              fullName: a.currentAssignedUser.fullName,
              department: canSeeFull || showHolderDept ? a.currentAssignedUser.department?.name || null : null,
            }
          : null,
        duration: a.assignments[0] ? calculateDuration(a.assignments[0].deployedAt) : null,
      })),
    });
  })
);

// ============================================================================
// 5. Team Overview (Supervisor / Admin scope enforced!)
// ============================================================================
router.get(
  '/team',
  asyncHandler(async (req, res) => {
    if (!isAdminOrSuper(req.user!) && req.user!.roleName !== 'SUPERVISOR') {
      throw AppError.forbidden('Only supervisors and admins can view team monitoring.');
    }
    const scopeWhere = buildUserScopeWhere(req.user!);
    const members = await prisma.user.findMany({
      where: { AND: [scopeWhere, { isActive: true }] },
      select: {
        id: true,
        fullName: true,
        jobTitle: true,
        role: { select: { name: true, displayName: true } },
        department: { select: { name: true } },
        team: { select: { name: true } },
        _count: { select: { assignedAssets: true } },
      },
      orderBy: { fullName: 'asc' },
      take: 50,
    });
    res.json({ members });
  })
);

// ============================================================================
// 6. Requests & Supervisor Approvals
// ============================================================================
router.get(
  '/requests',
  asyncHandler(async (req, res) => {
    const scope = req.query.scope === 'all' && (isAdminOrSuper(req.user!) || req.user!.roleName === 'SUPERVISOR') ? 'all' : 'mine';
    const where: Prisma.AssetRequestWhereInput =
      scope === 'mine'
        ? { requesterId: req.user!.id }
        : isAdminOrSuper(req.user!) || req.user!.monitoringMode === 'GLOBAL'
        ? {}
        : {
            OR: [
              { requesterId: req.user!.id },
              { supervisorId: req.user!.id },
              { requester: buildUserScopeWhere(req.user!) },
            ],
          };

    const requests = await prisma.assetRequest.findMany({
      where,
      include: {
        asset: { select: { id: true, assetCode: true, name: true, status: true } },
        requester: { select: { id: true, fullName: true } },
        currentHolder: { select: { id: true, fullName: true } },
        supervisor: { select: { id: true, fullName: true } },
        approvals: {
          orderBy: { createdAt: 'asc' },
          include: { actor: { select: { fullName: true } } },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: 40,
    });
    res.json({ requests });
  })
);

router.get(
  '/requests/:id',
  asyncHandler(async (req, res) => {
    const request = await prisma.assetRequest.findUnique({
      where: { id: req.params.id },
      include: {
        asset: { select: { id: true, assetCode: true, name: true, status: true } },
        requester: { select: { id: true, fullName: true, department: { select: { name: true } } } },
        currentHolder: { select: { id: true, fullName: true } },
        approvals: {
          orderBy: { createdAt: 'asc' },
          include: { actor: { select: { fullName: true, role: { select: { displayName: true } } } } },
        },
      },
    });
    if (!request) throw AppError.notFound('Request not found.');

    const canView =
      request.requesterId === req.user!.id ||
      request.supervisorId === req.user!.id ||
      isAdminOrSuper(req.user!) ||
      (req.user!.roleName === 'SUPERVISOR' && (await canSupervisorViewUser(req.user!, request.requesterId)));

    if (!canView) throw AppError.forbidden('You do not have permission to view this request.');
    res.json({ request });
  })
);

router.post(
  '/requests',
  asyncHandler(async (req, res) => {
    const data = createRequestSchema.parse(req.body);
    const asset = await prisma.asset.findUnique({ where: { id: data.assetId } });
    if (!asset) throw AppError.notFound('Asset not found.');
    if (['RETIRED', 'DAMAGED', 'UNDER_MAINTENANCE'].includes(asset.status)) {
      throw AppError.conflict(`Cannot request an asset that is ${asset.status}.`);
    }

    let requestType = data.type;
    if (!requestType) {
      requestType =
        asset.currentAssignedUserId === req.user!.id
          ? 'RETURN'
          : asset.currentAssignedUserId
          ? 'REASSIGNMENT'
          : 'NEW_ASSET';
    }

    if (requestType === 'REASSIGNMENT') {
      const allow = await getSetting<boolean>('allow_reassignment_requests', true);
      if (!allow) throw AppError.forbidden('Reassignment requests are disabled by policy.');
      if (!asset.currentAssignedUserId) throw AppError.badRequest('Asset is available; submit a normal request.');
      if (asset.currentAssignedUserId === req.user!.id) throw AppError.badRequest('Asset is already assigned to you.');
    }
    if (requestType === 'NEW_ASSET' && asset.currentAssignedUserId) {
      throw AppError.conflict('Asset is already deployed; request reassignment instead.');
    }

    const dup = await prisma.assetRequest.findFirst({
      where: {
        assetId: asset.id,
        requesterId: req.user!.id,
        status: { in: ['SUBMITTED', 'PENDING_SUPERVISOR_APPROVAL', 'SUPERVISOR_APPROVED', 'PENDING_ADMIN_APPROVAL', 'APPROVED', 'ALLOCATION_IN_PROGRESS'] },
      },
    });
    if (dup) throw AppError.conflict(`Duplicate active request exists (${dup.referenceNumber}).`);

    const requireSup = await getSetting<boolean>('require_supervisor_approval', true);
    const allowDirect = await getSetting<boolean>('allow_direct_admin_when_no_supervisor', true);
    const needsSup = requestType !== 'RETURN' && requireSup && (Boolean(req.user!.supervisorId) || !allowDirect);
    const status = requestType === 'RETURN' ? 'PENDING_ADMIN_APPROVAL' : needsSup ? 'PENDING_SUPERVISOR_APPROVAL' : 'PENDING_ADMIN_APPROVAL';
    const referenceNumber = await generateReferenceNumber();

    const created = await prisma.$transaction(async (tx) => {
      const r = await tx.assetRequest.create({
        data: {
          referenceNumber,
          type: requestType!,
          assetId: asset.id,
          requesterId: req.user!.id,
          currentHolderId: asset.currentAssignedUserId || null,
          supervisorId: needsSup ? req.user!.supervisorId : null,
          reason: data.reason,
          priority: data.priority,
          status,
        },
        include: { asset: { select: { id: true, assetCode: true, name: true } } },
      });
      await tx.requestApproval.create({
        data: {
          requestId: r.id,
          actorId: req.user!.id,
          stage: 'SUBMITTED',
          decision: 'SUBMITTED',
          comment: data.reason,
        },
      });
      return r;
    });

    await logAudit({
      action: 'REQUEST_SUBMITTED',
      entityType: 'asset_request',
      entityId: created.id,
      summary: `${req.user!.fullName} submitted ${requestType} (${referenceNumber}) via extension`,
      req,
    });

    if (needsSup && req.user!.supervisorId) {
      await createNotification({
        userId: req.user!.supervisorId,
        type: 'REQUEST_SUBMITTED',
        title: `New ${requestType === 'REASSIGNMENT' ? 'reassignment' : 'asset'} request`,
        message: `${req.user!.fullName} requested ${asset.assetCode} (${referenceNumber}).`,
        link: '/requests',
        entityType: 'asset_request',
        entityId: created.id,
      });
    } else {
      await notifyAdmins({
        type: 'REQUEST_SUBMITTED',
        title: `New asset request: ${referenceNumber}`,
        message: `${req.user!.fullName} requested ${asset.assetCode}.`,
        link: '/requests',
        entityType: 'asset_request',
        entityId: created.id,
      });
    }

    res.status(201).json({ request: created });
  })
);

router.get(
  '/approvals',
  asyncHandler(async (req, res) => {
    if (!isAdminOrSuper(req.user!) && req.user!.roleName !== 'SUPERVISOR') {
      throw AppError.forbidden('Only supervisors and admins can view pending approvals.');
    }

    let where: Prisma.AssetRequestWhereInput;
    if (isAdminOrSuper(req.user!) || req.user!.monitoringMode === 'GLOBAL') {
      where = { status: 'PENDING_SUPERVISOR_APPROVAL' };
    } else {
      const reqOr: Prisma.UserWhereInput[] = [{ supervisorId: req.user!.id }];
      if (req.user!.scopeTeamIds.length > 0) reqOr.push({ teamId: { in: req.user!.scopeTeamIds } });
      if (req.user!.scopeDepartmentIds.length > 0) reqOr.push({ departmentId: { in: req.user!.scopeDepartmentIds } });
      where = {
        status: 'PENDING_SUPERVISOR_APPROVAL',
        OR: [{ supervisorId: req.user!.id }, { requester: { OR: reqOr } }],
      };
    }

    const approvals = await prisma.assetRequest.findMany({
      where,
      include: {
        asset: { select: { id: true, assetCode: true, name: true, status: true } },
        requester: { select: { id: true, fullName: true, department: { select: { name: true } } } },
        currentHolder: { select: { id: true, fullName: true } },
      },
      orderBy: { createdAt: 'desc' },
      take: 30,
    });

    res.json({ approvals });
  })
);

async function handleSupervisorDecision(
  req: any,
  res: any,
  decision: 'APPROVED' | 'REJECTED'
) {
  if (!hasPermission(req.user!, 'requests.approve_supervisor') && !isAdminOrSuper(req.user!)) {
    throw AppError.forbidden('You do not have permission to approve or reject requests.');
  }
  const { comment } = approvalCommentSchema.parse(req.body || {});
  const existing = await prisma.assetRequest.findUnique({
    where: { id: req.params.id },
    include: { asset: true, requester: true },
  });
  if (!existing) throw AppError.notFound('Request not found.');
  if (existing.status !== 'PENDING_SUPERVISOR_APPROVAL') {
    throw AppError.conflict(`Request is ${existing.status} and not awaiting supervisor review.`);
  }

  if (!isAdminOrSuper(req.user!)) {
    const allowed =
      existing.supervisorId === req.user!.id ||
      (await canSupervisorViewUser(req.user!, existing.requesterId));
    if (!allowed) throw AppError.forbidden('This request is outside your monitoring scope.');
  }

  const nextStatus = decision === 'APPROVED' ? 'PENDING_ADMIN_APPROVAL' : 'REJECTED';
  const updated = await prisma.$transaction(async (tx) => {
    const r = await tx.assetRequest.update({
      where: { id: existing.id },
      data: {
        status: nextStatus,
        supervisorId: req.user!.id,
        rejectionReason: decision === 'REJECTED' ? comment || 'Rejected via extension' : null,
      },
    });
    await tx.requestApproval.create({
      data: {
        requestId: existing.id,
        actorId: req.user!.id,
        stage: 'SUPERVISOR',
        decision,
        comment: comment || null,
      },
    });
    return r;
  });

  await logAudit({
    action: decision === 'APPROVED' ? 'REQUEST_SUPERVISOR_APPROVED' : 'REQUEST_SUPERVISOR_REJECTED',
    entityType: 'asset_request',
    entityId: existing.id,
    summary: `Supervisor ${req.user!.fullName} ${decision.toLowerCase()} ${existing.referenceNumber} via extension`,
    req,
  });

  await createNotification({
    userId: existing.requesterId,
    type: decision === 'APPROVED' ? 'REQUEST_SUPERVISOR_APPROVED' : 'REQUEST_REJECTED',
    title: `Request ${decision === 'APPROVED' ? 'approved by supervisor' : 'rejected'}: ${existing.referenceNumber}`,
    message:
      decision === 'APPROVED'
        ? `Moved to Admin allocation queue for ${existing.asset.assetCode}.`
        : `Rejected${comment ? `: ${comment}` : '.'}`,
    link: '/requests',
    entityType: 'asset_request',
    entityId: existing.id,
  });

  if (decision === 'APPROVED') {
    await notifyAdmins({
      type: 'REQUEST_PENDING_ADMIN',
      title: `Admin confirmation needed: ${existing.referenceNumber}`,
      message: `${req.user!.fullName} approved ${existing.requester.fullName}'s request for ${existing.asset.assetCode}.`,
      link: '/requests',
      entityType: 'asset_request',
      entityId: existing.id,
    });
  }

  res.json({ request: updated });
}

router.post(
  '/approvals/:id/approve',
  asyncHandler(async (req, res) => handleSupervisorDecision(req, res, 'APPROVED'))
);

router.post(
  '/approvals/:id/reject',
  asyncHandler(async (req, res) => handleSupervisorDecision(req, res, 'REJECTED'))
);

// ============================================================================
// 7. Notifications
// ============================================================================
router.get(
  '/notifications',
  asyncHandler(async (req, res) => {
    const [notifications, unreadCount] = await Promise.all([
      prisma.notification.findMany({
        where: { userId: req.user!.id },
        orderBy: { createdAt: 'desc' },
        take: 25,
      }),
      prisma.notification.count({ where: { userId: req.user!.id, isRead: false } }),
    ]);
    res.json({ notifications, unreadCount });
  })
);

router.patch(
  '/notifications/:id/read',
  asyncHandler(async (req, res) => {
    const existing = await prisma.notification.findUnique({ where: { id: req.params.id } });
    if (!existing || existing.userId !== req.user!.id) throw AppError.notFound('Notification not found.');
    const notification = await prisma.notification.update({
      where: { id: existing.id },
      data: { isRead: true, readAt: new Date() },
    });
    res.json({ notification });
  })
);

router.post(
  '/notifications/read-all',
  asyncHandler(async (req, res) => {
    await prisma.notification.updateMany({
      where: { userId: req.user!.id, isRead: false },
      data: { isRead: true, readAt: new Date() },
    });
    res.json({ message: 'All marked read.' });
  })
);

// ============================================================================
// 8. Quick Chat (Strict Messaging Policy Enforced!)
// ============================================================================
router.get(
  '/chat/contacts',
  asyncHandler(async (req, res) => {
    const users = await prisma.user.findMany({
      where: { isActive: true, id: { not: req.user!.id } },
      include: { role: { select: { name: true, displayName: true } } },
      orderBy: { fullName: 'asc' },
    });
    const contacts = [];
    for (const u of users) {
      const check = await canUsersMessage(req.user!, u.id);
      if (check.allowed) {
        contacts.push({ id: u.id, fullName: u.fullName, role: u.role });
      }
    }
    res.json({ contacts });
  })
);

router.get(
  '/chat/conversations',
  asyncHandler(async (req, res) => {
    const memberships = await prisma.conversationMember.findMany({
      where: { userId: req.user!.id, conversation: { isActive: true } },
      include: {
        conversation: {
          include: {
            members: {
              include: {
                user: { select: { id: true, fullName: true, role: { select: { displayName: true } } } },
              },
            },
            messages: {
              where: { isDeleted: false },
              orderBy: { createdAt: 'desc' },
              take: 1,
            },
          },
        },
      },
      orderBy: { conversation: { lastMessageAt: 'desc' } },
      take: 25,
    });

    const conversations = [];
    for (const m of memberships) {
      const unreadCount = await prisma.message.count({
        where: {
          conversationId: m.conversationId,
          senderId: { not: req.user!.id },
          isDeleted: false,
          ...(m.lastReadAt ? { createdAt: { gt: m.lastReadAt } } : {}),
        },
      });
      const other = m.conversation.members.find((x) => x.userId !== req.user!.id)?.user;
      conversations.push({
        id: m.conversationId,
        type: m.conversation.type,
        title: m.conversation.type === 'GROUP' ? m.conversation.title : other?.fullName || 'Unknown',
        subtitle: m.conversation.type === 'GROUP' ? `${m.conversation.members.length} members` : other?.role?.displayName || '',
        lastMessage: m.conversation.messages[0] || null,
        lastMessageAt: m.conversation.lastMessageAt,
        unreadCount,
      });
    }
    res.json({ conversations });
  })
);

router.post(
  '/chat/conversations/direct',
  asyncHandler(async (req, res) => {
    const { recipientId } = directConvSchema.parse(req.body);
    const check = await canUsersMessage(req.user!, recipientId);
    if (!check.allowed) throw AppError.forbidden(check.reason || 'Messaging not permitted.');

    const existing = await prisma.conversation.findFirst({
      where: {
        type: 'DIRECT',
        isActive: true,
        AND: [
          { members: { some: { userId: req.user!.id } } },
          { members: { some: { userId: recipientId } } },
        ],
      },
    });
    if (existing) {
      res.json({ conversationId: existing.id });
      return;
    }

    const created = await prisma.conversation.create({
      data: {
        type: 'DIRECT',
        createdById: req.user!.id,
        lastMessageAt: new Date(),
        members: {
          create: [
            { userId: req.user!.id, role: 'OWNER', lastReadAt: new Date() },
            { userId: recipientId, role: 'MEMBER' },
          ],
        },
      },
    });
    res.status(201).json({ conversationId: created.id });
  })
);

router.get(
  '/chat/conversations/:id/messages',
  asyncHandler(async (req, res) => {
    const member = await prisma.conversationMember.findUnique({
      where: { conversationId_userId: { conversationId: req.params.id, userId: req.user!.id } },
    });
    if (!member) throw AppError.forbidden('You do not have access to this conversation.');

    const messages = await prisma.message.findMany({
      where: { conversationId: req.params.id, isDeleted: false },
      orderBy: { createdAt: 'asc' },
      take: 50,
      include: { sender: { select: { id: true, fullName: true } } },
    });

    await prisma.conversationMember.update({
      where: { id: member.id },
      data: { lastReadAt: new Date() },
    });

    res.json({ messages });
  })
);

router.post(
  '/chat/messages',
  asyncHandler(async (req, res) => {
    const schema = messageSchema.extend({ conversationId: z.string().min(1) });
    const { conversationId, content } = schema.parse(req.body);

    const member = await prisma.conversationMember.findUnique({
      where: { conversationId_userId: { conversationId, userId: req.user!.id } },
      include: { conversation: { include: { members: true } } },
    });
    if (!member) throw AppError.forbidden('You do not have access to this conversation.');

    if (member.conversation.type === 'DIRECT') {
      const other = member.conversation.members.find((m) => m.userId !== req.user!.id);
      if (other) {
        const check = await canUsersMessage(req.user!, other.userId);
        if (!check.allowed) throw AppError.forbidden(check.reason || 'Messaging disabled by policy.');
      }
    }

    const msg = await prisma.$transaction(async (tx) => {
      const created = await tx.message.create({
        data: { conversationId, senderId: req.user!.id, content },
        include: { sender: { select: { id: true, fullName: true } } },
      });
      await tx.conversation.update({
        where: { id: conversationId },
        data: { lastMessageAt: created.createdAt },
      });
      await tx.conversationMember.update({
        where: { id: member.id },
        data: { lastReadAt: new Date() },
      });
      return created;
    });

    const io = getSocketIO();
    if (io) {
      io.to(`conversation:${conversationId}`).emit('message:new', msg);
      for (const m of member.conversation.members) {
        if (m.userId !== req.user!.id) {
          io.to(`user:${m.userId}`).emit('conversation:updated', { conversationId, message: msg });
        }
      }
    }

    const notifyChat = await getSetting<boolean>('notif_on_chat_message', true);
    if (notifyChat) {
      for (const m of member.conversation.members) {
        if (m.userId !== req.user!.id) {
          await createNotification({
            userId: m.userId,
            type: 'CHAT_MESSAGE',
            title: `Message from ${req.user!.fullName}`,
            message: content.length > 100 ? `${content.slice(0, 97)}...` : content,
            link: `/messages?c=${conversationId}`,
            entityType: 'conversation',
            entityId: conversationId,
          });
        }
      }
    }

    res.status(201).json({ message: msg });
  })
);

export default router;
