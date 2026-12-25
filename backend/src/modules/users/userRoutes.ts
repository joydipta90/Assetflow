import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../db/prisma';
import { asyncHandler } from '../../middleware/errorHandler';
import { hasPermission, requireAuth, requirePermission, requireSetupComplete } from '../../middleware/auth';
import { hashPassword } from '../../utils/crypto';
import { AppError } from '../../utils/errors';
import { buildPaginatedResult, parsePagination } from '../../utils/pagination';
import { buildUserScopeWhere, canSupervisorViewUser, isAdminOrSuper } from '../../services/scopeService';
import { logAudit } from '../audit/auditService';

const router = Router();
router.use(requireSetupComplete, requireAuth);

const createUserSchema = z.object({
  fullName: z.string().trim().min(2).max(100),
  username: z
    .string()
    .trim()
    .min(3)
    .max(50)
    .regex(/^[a-zA-Z0-9._-]+$/, 'Invalid username characters'),
  email: z.string().trim().email(),
  employeeId: z.string().trim().max(40).optional().nullable(),
  password: z.string().min(8).max(128),
  roleName: z.enum(['SUPER_ADMIN', 'ADMIN', 'SUPERVISOR', 'EMPLOYEE']),
  departmentId: z.string().optional().nullable(),
  teamId: z.string().optional().nullable(),
  supervisorId: z.string().optional().nullable(),
  jobTitle: z.string().trim().max(100).optional().nullable(),
  phone: z.string().trim().max(30).optional().nullable(),
  monitoringMode: z.enum(['GLOBAL', 'RESTRICTED', 'DISABLED']).optional(),
  isActive: z.boolean().optional(),
});

const updateUserSchema = createUserSchema
  .omit({ password: true, username: true })
  .partial()
  .extend({
    username: z.string().trim().min(3).max(50).optional(),
  });

const resetPasswordSchema = z.object({
  newPassword: z.string().min(8).max(128),
});

const scopeSchema = z.object({
  monitoringMode: z.enum(['GLOBAL', 'RESTRICTED', 'DISABLED']),
  teamIds: z.array(z.string()).default([]),
  departmentIds: z.array(z.string()).default([]),
});

const overridePermissionsSchema = z.object({
  overrides: z.array(
    z.object({
      permissionKey: z.string(),
      granted: z.boolean(),
    })
  ),
});

const safeUserSelect = {
  id: true,
  fullName: true,
  username: true,
  email: true,
  employeeId: true,
  jobTitle: true,
  phone: true,
  avatarPath: true,
  monitoringMode: true,
  isActive: true,
  lastLoginAt: true,
  createdAt: true,
  updatedAt: true,
  roleId: true,
  departmentId: true,
  teamId: true,
  supervisorId: true,
  role: { select: { id: true, name: true, displayName: true } },
  department: { select: { id: true, name: true } },
  team: { select: { id: true, name: true } },
  supervisor: { select: { id: true, fullName: true, email: true } },
  supervisorScopes: {
    where: { isActive: true },
    select: {
      id: true,
      teamId: true,
      departmentId: true,
      team: { select: { id: true, name: true } },
      department: { select: { id: true, name: true } },
    },
  },
  _count: {
    select: {
      assignedAssets: true,
      subordinates: true,
    },
  },
};

// Roles & permissions catalog
router.get(
  '/roles',
  requirePermission('users.view'),
  asyncHandler(async (_req, res) => {
    const roles = await prisma.role.findMany({
      include: {
        rolePermissions: { include: { permission: true } },
        _count: { select: { users: true } },
      },
      orderBy: { name: 'asc' },
    });
    const permissions = await prisma.permission.findMany({ orderBy: [{ module: 'asc' }, { key: 'asc' }] });
    res.json({ roles, permissions });
  })
);

// Lightweight list of supervisors (for dropdowns)
router.get(
  '/supervisors-list',
  requirePermission('users.view'),
  asyncHandler(async (_req, res) => {
    const supervisors = await prisma.user.findMany({
      where: {
        isActive: true,
        role: { name: { in: ['SUPERVISOR', 'ADMIN', 'SUPER_ADMIN'] } },
      },
      select: {
        id: true,
        fullName: true,
        username: true,
        jobTitle: true,
        monitoringMode: true,
        role: { select: { name: true, displayName: true } },
        department: { select: { id: true, name: true } },
      },
      orderBy: { fullName: 'asc' },
    });
    res.json({ supervisors });
  })
);

// List users with scope filtering
router.get(
  '/',
  requirePermission('users.view'),
  asyncHandler(async (req, res) => {
    const { page, limit, skip, search, sortBy, sortOrder } = parsePagination(req.query);
    const scopeWhere = buildUserScopeWhere(req.user!);

    const filters: Record<string, unknown>[] = [scopeWhere];
    if (typeof req.query.role === 'string' && req.query.role) {
      filters.push({ role: { name: req.query.role } });
    }
    if (typeof req.query.departmentId === 'string' && req.query.departmentId) {
      filters.push({ departmentId: req.query.departmentId });
    }
    if (typeof req.query.teamId === 'string' && req.query.teamId) {
      filters.push({ teamId: req.query.teamId });
    }
    if (req.query.isActive === 'true') filters.push({ isActive: true });
    if (req.query.isActive === 'false') filters.push({ isActive: false });
    if (search) {
      filters.push({
        OR: [
          { fullName: { contains: search } },
          { username: { contains: search } },
          { email: { contains: search } },
          { employeeId: { contains: search } },
          { jobTitle: { contains: search } },
        ],
      });
    }

    const where = { AND: filters };
    const allowedSort = new Set(['fullName', 'username', 'email', 'createdAt', 'lastLoginAt']);
    const orderBy =
      sortBy && allowedSort.has(sortBy) ? { [sortBy]: sortOrder } : { createdAt: 'desc' as const };

    const [items, total] = await Promise.all([
      prisma.user.findMany({ where, select: safeUserSelect, orderBy, skip, take: limit }),
      prisma.user.count({ where }),
    ]);

    res.json(buildPaginatedResult(items, total, page, limit));
  })
);

// Get single user (scope checked)
router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const allowed = await canSupervisorViewUser(req.user!, req.params.id);
    if (!allowed) {
      throw AppError.forbidden('You do not have permission to view this user profile.');
    }

    const user = await prisma.user.findUnique({
      where: { id: req.params.id },
      select: {
        ...safeUserSelect,
        permissionOverrides: {
          include: { permission: true },
        },
        assignedAssets: {
          select: {
            id: true,
            assetCode: true,
            name: true,
            status: true,
            brand: true,
            model: true,
            category: { select: { name: true } },
          },
        },
      },
    });
    if (!user) throw AppError.notFound('User not found.');
    res.json({ user });
  })
);

// Create user
router.post(
  '/',
  requirePermission('users.create'),
  asyncHandler(async (req, res) => {
    const data = createUserSchema.parse(req.body);

    if ((data.roleName === 'SUPER_ADMIN' || data.roleName === 'ADMIN') && !hasPermission(req.user!, 'admins.manage')) {
      throw AppError.forbidden('Only Super Admin can create Administrator or Super Admin accounts.');
    }

    const role = await prisma.role.findUnique({ where: { name: data.roleName } });
    if (!role) throw AppError.badRequest('Invalid role.');

    const passwordHash = await hashPassword(data.password);
    const user = await prisma.user.create({
      data: {
        fullName: data.fullName,
        username: data.username.toLowerCase(),
        email: data.email.toLowerCase(),
        employeeId: data.employeeId || null,
        passwordHash,
        roleId: role.id,
        departmentId: data.departmentId || null,
        teamId: data.teamId || null,
        supervisorId: data.supervisorId || null,
        jobTitle: data.jobTitle || null,
        phone: data.phone || null,
        monitoringMode:
          data.monitoringMode || (data.roleName === 'SUPER_ADMIN' || data.roleName === 'ADMIN' ? 'GLOBAL' : 'RESTRICTED'),
        isActive: data.isActive ?? true,
      },
      select: safeUserSelect,
    });

    await logAudit({
      action: 'USER_CREATED',
      entityType: 'user',
      entityId: user.id,
      summary: `Created user "${user.fullName}" (${user.username}) with role ${data.roleName}`,
      req,
    });

    res.status(201).json({ user });
  })
);

// Update user
router.patch(
  '/:id',
  requirePermission('users.edit'),
  asyncHandler(async (req, res) => {
    const data = updateUserSchema.parse(req.body);
    const target = await prisma.user.findUnique({
      where: { id: req.params.id },
      include: { role: true },
    });
    if (!target) throw AppError.notFound('User not found.');

    if (target.role.name === 'SUPER_ADMIN' && req.user!.roleName !== 'SUPER_ADMIN') {
      throw AppError.forbidden('Only Super Admin can modify a Super Admin account.');
    }

    let roleId = target.roleId;
    if (data.roleName && data.roleName !== target.role.name) {
      if (!hasPermission(req.user!, 'users.manage_roles') && req.user!.roleName !== 'SUPER_ADMIN') {
        throw AppError.forbidden('You do not have permission to change user roles.');
      }
      if ((data.roleName === 'SUPER_ADMIN' || data.roleName === 'ADMIN') && !hasPermission(req.user!, 'admins.manage')) {
        throw AppError.forbidden('Only Super Admin can assign Admin or Super Admin roles.');
      }
      const nextRole = await prisma.role.findUnique({ where: { name: data.roleName } });
      if (!nextRole) throw AppError.badRequest('Invalid role.');
      roleId = nextRole.id;
    }

    const updated = await prisma.user.update({
      where: { id: target.id },
      data: {
        ...(data.fullName !== undefined ? { fullName: data.fullName } : {}),
        ...(data.username !== undefined ? { username: data.username.toLowerCase() } : {}),
        ...(data.email !== undefined ? { email: data.email.toLowerCase() } : {}),
        ...(data.employeeId !== undefined ? { employeeId: data.employeeId || null } : {}),
        ...(data.departmentId !== undefined ? { departmentId: data.departmentId || null } : {}),
        ...(data.teamId !== undefined ? { teamId: data.teamId || null } : {}),
        ...(data.supervisorId !== undefined ? { supervisorId: data.supervisorId || null } : {}),
        ...(data.jobTitle !== undefined ? { jobTitle: data.jobTitle || null } : {}),
        ...(data.phone !== undefined ? { phone: data.phone || null } : {}),
        ...(data.monitoringMode !== undefined ? { monitoringMode: data.monitoringMode } : {}),
        ...(data.isActive !== undefined ? { isActive: data.isActive } : {}),
        roleId,
      },
      select: safeUserSelect,
    });

    // If deactivated, terminate all active sessions immediately
    if (data.isActive === false) {
      await prisma.session.deleteMany({ where: { userId: target.id } });
    }

    await logAudit({
      action: data.roleName && data.roleName !== target.role.name ? 'USER_ROLE_CHANGED' : 'USER_UPDATED',
      entityType: 'user',
      entityId: target.id,
      summary: `Updated user "${updated.fullName}"`,
      changes: data,
      req,
    });

    res.json({ user: updated });
  })
);

// Reset user password
router.post(
  '/:id/reset-password',
  requirePermission('users.reset_password'),
  asyncHandler(async (req, res) => {
    const { newPassword } = resetPasswordSchema.parse(req.body);
    const target = await prisma.user.findUnique({
      where: { id: req.params.id },
      include: { role: true },
    });
    if (!target) throw AppError.notFound('User not found.');
    if (target.role.name === 'SUPER_ADMIN' && req.user!.roleName !== 'SUPER_ADMIN') {
      throw AppError.forbidden('Only Super Admin can reset another Super Admin password.');
    }

    const passwordHash = await hashPassword(newPassword);
    await prisma.$transaction([
      prisma.user.update({
        where: { id: target.id },
        data: { passwordHash, failedLoginAttempts: 0, lockedUntil: null },
      }),
      prisma.session.deleteMany({ where: { userId: target.id } }),
    ]);

    await logAudit({
      action: 'USER_PASSWORD_RESET',
      entityType: 'user',
      entityId: target.id,
      summary: `Password reset for user "${target.username}"`,
      req,
    });

    res.json({ message: 'Password reset and existing sessions revoked.' });
  })
);

// Configure supervisor monitoring scope (GLOBAL / RESTRICTED / DISABLED + teams + departments)
router.put(
  '/:id/monitoring-scope',
  requirePermission('supervisors.manage_scopes'),
  asyncHandler(async (req, res) => {
    const data = scopeSchema.parse(req.body);
    const target = await prisma.user.findUnique({
      where: { id: req.params.id },
      include: { role: true },
    });
    if (!target) throw AppError.notFound('User not found.');

    await prisma.$transaction(async (tx) => {
      await tx.user.update({
        where: { id: target.id },
        data: { monitoringMode: data.monitoringMode },
      });

      await tx.supervisorScope.deleteMany({ where: { supervisorId: target.id } });

      const inserts = [
        ...data.teamIds.map((teamId) => ({
          supervisorId: target.id,
          teamId,
          departmentId: null,
          isActive: true,
        })),
        ...data.departmentIds.map((departmentId) => ({
          supervisorId: target.id,
          teamId: null,
          departmentId,
          isActive: true,
        })),
      ];
      if (inserts.length > 0) {
        await tx.supervisorScope.createMany({ data: inserts });
      }
    });

    const updated = await prisma.user.findUnique({ where: { id: target.id }, select: safeUserSelect });

    await logAudit({
      action: 'SUPERVISOR_SCOPE_UPDATED',
      entityType: 'user',
      entityId: target.id,
      summary: `Updated monitoring scope for "${target.fullName}" to ${data.monitoringMode}`,
      changes: data,
      req,
    });

    res.json({ user: updated });
  })
);

// Super Admin: restrict or grant individual permissions on an Admin/user
router.put(
  '/:id/permissions',
  requirePermission('users.manage_roles'),
  asyncHandler(async (req, res) => {
    if (req.user!.roleName !== 'SUPER_ADMIN') {
      throw AppError.forbidden('Only Super Admin can customize individual user permissions.');
    }
    const { overrides } = overridePermissionsSchema.parse(req.body);
    const target = await prisma.user.findUnique({ where: { id: req.params.id }, include: { role: true } });
    if (!target) throw AppError.notFound('User not found.');
    if (target.role.name === 'SUPER_ADMIN') {
      throw AppError.badRequest('Super Admin always retains all permissions.');
    }

    const permDocs = await prisma.permission.findMany({
      where: { key: { in: overrides.map((o) => o.permissionKey) } },
    });
    const keyToId = new Map(permDocs.map((p) => [p.key, p.id]));

    await prisma.$transaction(async (tx) => {
      await tx.userPermissionOverride.deleteMany({ where: { userId: target.id } });
      const rows = overrides
        .filter((o) => keyToId.has(o.permissionKey))
        .map((o) => ({
          userId: target.id,
          permissionId: keyToId.get(o.permissionKey)!,
          granted: o.granted,
        }));
      if (rows.length > 0) {
        await tx.userPermissionOverride.createMany({ data: rows });
      }
    });

    await logAudit({
      action: 'USER_PERMISSIONS_UPDATED',
      entityType: 'user',
      entityId: target.id,
      summary: `Updated individual permission overrides for "${target.fullName}"`,
      changes: { overrides },
      req,
    });

    res.json({ message: 'Permissions updated.' });
  })
);

// Delete user (only if no active assets; otherwise deactivate)
router.delete(
  '/:id',
  requirePermission('users.delete'),
  asyncHandler(async (req, res) => {
    if (req.params.id === req.user!.id) {
      throw AppError.badRequest('You cannot delete your own account.');
    }
    const target = await prisma.user.findUnique({
      where: { id: req.params.id },
      include: {
        role: true,
        _count: { select: { assignedAssets: true, assignments: true } },
      },
    });
    if (!target) throw AppError.notFound('User not found.');
    if (target.role.name === 'SUPER_ADMIN' && req.user!.roleName !== 'SUPER_ADMIN') {
      throw AppError.forbidden('Only Super Admin can delete a Super Admin account.');
    }
    if (target._count.assignedAssets > 0) {
      throw AppError.conflict('Cannot delete a user who currently holds assigned assets. Reassign or return assets first.');
    }

    const hardDelete = req.query.hard === 'true' && target._count.assignments === 0 && isAdminOrSuper(req.user!);
    if (hardDelete) {
      await prisma.user.delete({ where: { id: target.id } });
      await logAudit({
        action: 'USER_DELETED',
        entityType: 'user',
        entityId: target.id,
        summary: `Permanently deleted user "${target.fullName}"`,
        req,
      });
      res.json({ message: 'User permanently deleted.' });
    } else {
      await prisma.$transaction([
        prisma.user.update({ where: { id: target.id }, data: { isActive: false } }),
        prisma.session.deleteMany({ where: { userId: target.id } }),
      ]);
      await logAudit({
        action: 'USER_DEACTIVATED',
        entityType: 'user',
        entityId: target.id,
        summary: `Deactivated user "${target.fullName}"`,
        req,
      });
      res.json({ message: 'User deactivated and sessions revoked.' });
    }
  })
);

export default router;
