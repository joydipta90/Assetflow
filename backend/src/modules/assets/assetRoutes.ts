import { Router } from 'express';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { prisma } from '../../db/prisma';
import { asyncHandler } from '../../middleware/errorHandler';
import { hasPermission, requireAuth, requirePermission, requireSetupComplete } from '../../middleware/auth';
import { assetFileUpload } from '../../middleware/upload';
import { AppError } from '../../utils/errors';
import { buildPaginatedResult, parsePagination } from '../../utils/pagination';
import { calculateDuration } from '../../utils/duration';
import { isAdminOrSuper } from '../../services/scopeService';
import { logAudit } from '../audit/auditService';
import { createNotification } from '../notifications/notificationService';
import { getSetting } from '../system/settingsService';

const router = Router();
router.use(requireSetupComplete, requireAuth);

const ASSET_STATUSES = [
  'AVAILABLE',
  'RESERVED',
  'ASSIGNED',
  'PENDING_RETURN',
  'UNDER_MAINTENANCE',
  'DAMAGED',
  'RETIRED',
] as const;

const categorySchema = z.object({
  name: z.string().trim().min(2).max(80),
  prefix: z
    .string()
    .trim()
    .min(2)
    .max(6)
    .transform((v) => v.toUpperCase())
    .refine((v) => /^[A-Z0-9]+$/.test(v), 'Prefix must be uppercase letters/numbers only'),
  description: z.string().trim().max(300).optional().nullable(),
  isActive: z.boolean().optional(),
});

const createAssetSchema = z.object({
  assetCode: z.string().trim().min(2).max(40).optional(), // Auto-generated if omitted
  name: z.string().trim().min(2).max(120),
  categoryId: z.string().min(1),
  brand: z.string().trim().max(80).optional().nullable(),
  model: z.string().trim().max(80).optional().nullable(),
  serialNumber: z.string().trim().max(100).optional().nullable(),
  purchaseDate: z.string().optional().nullable(),
  warrantyExpiryDate: z.string().optional().nullable(),
  condition: z.enum(['NEW', 'EXCELLENT', 'GOOD', 'FAIR', 'POOR']).default('GOOD'),
  status: z.enum(ASSET_STATUSES).default('AVAILABLE'),
  locationId: z.string().optional().nullable(),
  departmentId: z.string().optional().nullable(),
  description: z.string().trim().max(1000).optional().nullable(),
});

const updateAssetSchema = createAssetSchema.partial();

const directAssignSchema = z.object({
  employeeId: z.string().min(1),
  notes: z.string().trim().max(500).optional().nullable(),
});

const returnAssetSchema = z.object({
  notes: z.string().trim().max(500).optional().nullable(),
  nextStatus: z.enum(['AVAILABLE', 'UNDER_MAINTENANCE', 'DAMAGED', 'RETIRED']).default('AVAILABLE'),
});

const maintenanceSchema = z.object({
  title: z.string().trim().min(2).max(120),
  description: z.string().trim().max(1000).optional().nullable(),
  type: z.enum(['REPAIR', 'PREVENTIVE', 'INSPECTION', 'UPGRADE']).default('REPAIR'),
  status: z.enum(['OPEN', 'IN_PROGRESS', 'COMPLETED', 'CANCELLED']).default('OPEN'),
  vendor: z.string().trim().max(120).optional().nullable(),
  cost: z.coerce.number().min(0).optional().nullable(),
  notes: z.string().trim().max(500).optional().nullable(),
  setAssetUnderMaintenance: z.boolean().default(false),
});

async function generateNextAssetCode(categoryId: string): Promise<string> {
  const category = await prisma.assetCategory.findUnique({ where: { id: categoryId } });
  if (!category) throw AppError.badRequest('Invalid asset category.');

  const prefix = `${category.prefix}-`;
  const existing = await prisma.asset.findMany({
    where: { assetCode: { startsWith: prefix } },
    select: { assetCode: true },
  });

  let maxNum = 0;
  for (const row of existing) {
    const numPart = parseInt(row.assetCode.slice(prefix.length), 10);
    if (Number.isFinite(numPart) && numPart > maxNum) {
      maxNum = numPart;
    }
  }
  return `${prefix}${String(maxNum + 1).padStart(4, '0')}`;
}

function parseOptionalDate(value?: string | null): Date | null {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * Strips private holder information when an Employee views an asset assigned to someone else.
 */
function sanitizeAssetForViewer<T extends Record<string, any>>(
  asset: T,
  viewerId: string,
  canSeeFullHolder: boolean,
  showHolderDept: boolean
) {
  const activeAssignment = asset.assignments?.[0] ?? null;
  const deploymentDuration = activeAssignment ? calculateDuration(activeAssignment.deployedAt) : null;

  if (canSeeFullHolder || asset.currentAssignedUserId === viewerId) {
    return {
      ...asset,
      activeDeployment: activeAssignment
        ? {
            id: activeAssignment.id,
            deployedAt: activeAssignment.deployedAt,
            status: activeAssignment.status,
            duration: deploymentDuration,
          }
        : null,
    };
  }

  return {
    ...asset,
    currentAssignedUser: asset.currentAssignedUser
      ? {
          id: asset.currentAssignedUser.id,
          fullName: asset.currentAssignedUser.fullName,
          department: showHolderDept ? asset.currentAssignedUser.department : null,
        }
      : null,
    activeDeployment: activeAssignment
      ? {
          deployedAt: activeAssignment.deployedAt,
          status: activeAssignment.status,
          duration: deploymentDuration,
        }
      : null,
    assignments: undefined,
  };
}

// ---- Asset Categories ----
router.get(
  '/categories',
  asyncHandler(async (_req, res) => {
    const categories = await prisma.assetCategory.findMany({
      orderBy: { name: 'asc' },
      include: { _count: { select: { assets: true } } },
    });
    res.json({ categories });
  })
);

router.post(
  '/categories',
  requirePermission('assets.categories_manage'),
  asyncHandler(async (req, res) => {
    const data = categorySchema.parse(req.body);
    const category = await prisma.assetCategory.create({
      data: {
        name: data.name,
        prefix: data.prefix,
        description: data.description || null,
        isActive: data.isActive ?? true,
      },
    });
    await logAudit({
      action: 'ASSET_CATEGORY_CREATED',
      entityType: 'asset_category',
      entityId: category.id,
      summary: `Created asset category "${category.name}" (${category.prefix})`,
      req,
    });
    res.status(201).json({ category });
  })
);

router.patch(
  '/categories/:id',
  requirePermission('assets.categories_manage'),
  asyncHandler(async (req, res) => {
    const data = categorySchema.partial().parse(req.body);
    const category = await prisma.assetCategory.update({
      where: { id: req.params.id },
      data,
    });
    await logAudit({
      action: 'ASSET_CATEGORY_UPDATED',
      entityType: 'asset_category',
      entityId: category.id,
      summary: `Updated asset category "${category.name}"`,
      changes: data,
      req,
    });
    res.json({ category });
  })
);

router.delete(
  '/categories/:id',
  requirePermission('assets.categories_manage'),
  asyncHandler(async (req, res) => {
    const count = await prisma.asset.count({ where: { categoryId: req.params.id } });
    if (count > 0) {
      throw AppError.conflict('Cannot delete a category that still has assets assigned to it.');
    }
    const category = await prisma.assetCategory.delete({ where: { id: req.params.id } });
    await logAudit({
      action: 'ASSET_CATEGORY_DELETED',
      entityType: 'asset_category',
      entityId: category.id,
      summary: `Deleted asset category "${category.name}"`,
      req,
    });
    res.json({ message: 'Category deleted.' });
  })
);

// ---- Inventory Summary Stats ----
router.get(
  '/summary',
  asyncHandler(async (_req, res) => {
    const [grouped, total, pendingRequests] = await Promise.all([
      prisma.asset.groupBy({ by: ['status'], _count: { id: true } }),
      prisma.asset.count(),
      prisma.assetRequest.count({
        where: {
          status: {
            in: ['SUBMITTED', 'PENDING_SUPERVISOR_APPROVAL', 'SUPERVISOR_APPROVED', 'PENDING_ADMIN_APPROVAL', 'ALLOCATION_IN_PROGRESS'],
          },
        },
      }),
    ]);

    const counts: Record<string, number> = {
      total,
      available: 0,
      reserved: 0,
      assigned: 0,
      pendingReturn: 0,
      underMaintenance: 0,
      damaged: 0,
      retired: 0,
      pendingRequests,
    };

    for (const row of grouped) {
      switch (row.status) {
        case 'AVAILABLE': counts.available = row._count.id; break;
        case 'RESERVED': counts.reserved = row._count.id; break;
        case 'ASSIGNED': counts.assigned = row._count.id; break;
        case 'PENDING_RETURN': counts.pendingReturn = row._count.id; break;
        case 'UNDER_MAINTENANCE': counts.underMaintenance = row._count.id; break;
        case 'DAMAGED': counts.damaged = row._count.id; break;
        case 'RETIRED': counts.retired = row._count.id; break;
      }
    }

    res.json({ summary: counts });
  })
);

// ---- My Assigned Assets (shortcut for employees) ----
router.get(
  '/my-assets',
  asyncHandler(async (req, res) => {
    const assets = await prisma.asset.findMany({
      where: { currentAssignedUserId: req.user!.id },
      include: {
        category: { select: { id: true, name: true, prefix: true } },
        location: { select: { id: true, name: true, building: true, floor: true } },
        department: { select: { id: true, name: true } },
        assignments: {
          where: { status: { in: ['ACTIVE', 'PENDING_RETURN'] } },
          take: 1,
          orderBy: { deployedAt: 'desc' },
        },
      },
      orderBy: { updatedAt: 'desc' },
    });

    res.json({
      assets: assets.map((a) => ({
        ...a,
        activeDeployment: a.assignments[0]
          ? {
              ...a.assignments[0],
              duration: calculateDuration(a.assignments[0].deployedAt),
            }
          : null,
      })),
    });
  })
);

// ---- List Assets (filterable, searchable, sortable, paginated) ----
router.get(
  '/',
  asyncHandler(async (req, res) => {
    const { page, limit, skip, search, sortBy, sortOrder } = parsePagination(req.query);
    const where: Prisma.AssetWhereInput = {};

    if (typeof req.query.categoryId === 'string' && req.query.categoryId) {
      where.categoryId = req.query.categoryId;
    }
    if (typeof req.query.status === 'string' && req.query.status) {
      where.status = req.query.status;
    }
    if (typeof req.query.departmentId === 'string' && req.query.departmentId) {
      where.departmentId = req.query.departmentId;
    }
    if (typeof req.query.locationId === 'string' && req.query.locationId) {
      where.locationId = req.query.locationId;
    }
    if (typeof req.query.assignedUserId === 'string' && req.query.assignedUserId) {
      if (isAdminOrSuper(req.user!) || req.user!.roleName === 'SUPERVISOR' || req.query.assignedUserId === req.user!.id) {
        where.currentAssignedUserId = req.query.assignedUserId;
      }
    }
    if (typeof req.query.dateFrom === 'string' && req.query.dateFrom) {
      where.createdAt = { ...(where.createdAt as Prisma.DateTimeFilter), gte: new Date(req.query.dateFrom) };
    }
    if (typeof req.query.dateTo === 'string' && req.query.dateTo) {
      const end = new Date(req.query.dateTo);
      end.setHours(23, 59, 59, 999);
      where.createdAt = { ...(where.createdAt as Prisma.DateTimeFilter), lte: end };
    }
    if (search) {
      where.OR = [
        { assetCode: { contains: search } },
        { name: { contains: search } },
        { brand: { contains: search } },
        { model: { contains: search } },
        { serialNumber: { contains: search } },
        { description: { contains: search } },
      ];
    }

    const allowedSort = new Set(['assetCode', 'name', 'status', 'createdAt', 'updatedAt', 'purchaseDate']);
    const orderBy =
      sortBy && allowedSort.has(sortBy) ? { [sortBy]: sortOrder } : { createdAt: 'desc' as const };

    const canSeeFullHolder =
      isAdminOrSuper(req.user!) || req.user!.roleName === 'SUPERVISOR';
    const showHolderDept = await getSetting<boolean>('show_holder_department_to_employees', true);

    const [rows, total] = await Promise.all([
      prisma.asset.findMany({
        where,
        include: {
          category: { select: { id: true, name: true, prefix: true } },
          location: { select: { id: true, name: true, building: true, floor: true } },
          department: { select: { id: true, name: true } },
          currentAssignedUser: {
            select: {
              id: true,
              fullName: true,
              email: true,
              employeeId: true,
              department: { select: { id: true, name: true } },
            },
          },
          assignments: {
            where: { status: { in: ['ACTIVE', 'PENDING_RETURN'] } },
            take: 1,
            orderBy: { deployedAt: 'desc' },
          },
        },
        orderBy,
        skip,
        take: limit,
      }),
      prisma.asset.count({ where }),
    ]);

    const items = rows.map((r) => sanitizeAssetForViewer(r, req.user!.id, canSeeFullHolder, showHolderDept));
    res.json(buildPaginatedResult(items, total, page, limit));
  })
);

// ---- Get Single Asset Detail + Complete History ----
router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const canSeeFullHolder = isAdminOrSuper(req.user!) || req.user!.roleName === 'SUPERVISOR';
    const showHolderDept = await getSetting<boolean>('show_holder_department_to_employees', true);

    const asset = await prisma.asset.findUnique({
      where: { id: req.params.id },
      include: {
        category: true,
        location: true,
        department: true,
        addedBy: { select: { id: true, fullName: true, username: true } },
        currentAssignedUser: {
          select: {
            id: true,
            fullName: true,
            email: true,
            employeeId: true,
            jobTitle: true,
            department: { select: { id: true, name: true } },
            team: { select: { id: true, name: true } },
          },
        },
        assignments: {
          orderBy: { deployedAt: 'desc' },
          include: {
            employee: {
              select: {
                id: true,
                fullName: true,
                email: true,
                employeeId: true,
                department: { select: { name: true } },
              },
            },
            assignedBy: { select: { id: true, fullName: true } },
            approvedBy: { select: { id: true, fullName: true } },
            request: { select: { id: true, referenceNumber: true, type: true } },
          },
        },
        maintenanceRecords: {
          orderBy: { startedAt: 'desc' },
          include: { reportedBy: { select: { id: true, fullName: true } } },
        },
      },
    });

    if (!asset) throw AppError.notFound('Asset not found.');

    const activeAssignment = asset.assignments.find((a) => a.status === 'ACTIVE' || a.status === 'PENDING_RETURN');
    const isHolder = asset.currentAssignedUserId === req.user!.id;

    if (!canSeeFullHolder && !isHolder) {
      // Employee viewing another user's deployed asset (reassignment view) — no private info leaked!
      res.json({
        asset: {
          id: asset.id,
          assetCode: asset.assetCode,
          name: asset.name,
          category: asset.category,
          brand: asset.brand,
          model: asset.model,
          condition: asset.condition,
          status: asset.status,
          location: asset.location,
          department: asset.department,
          description: asset.description,
          imagePath: asset.imagePath,
          currentAssignedUser: asset.currentAssignedUser
            ? {
                id: asset.currentAssignedUser.id,
                fullName: asset.currentAssignedUser.fullName,
                department: showHolderDept ? asset.currentAssignedUser.department : null,
              }
            : null,
          activeDeployment: activeAssignment
            ? {
                deployedAt: activeAssignment.deployedAt,
                status: activeAssignment.status,
                duration: calculateDuration(activeAssignment.deployedAt),
              }
            : null,
          assignments: [],
          maintenanceRecords: [],
          auditHistory: [],
        },
      });
      return;
    }

    const auditHistory = canSeeFullHolder
      ? await prisma.auditLog.findMany({
          where: { entityType: 'asset', entityId: asset.id },
          orderBy: { createdAt: 'desc' },
          take: 50,
          include: { actor: { select: { id: true, fullName: true, role: { select: { displayName: true } } } } },
        })
      : [];

    const assignmentsWithDuration = asset.assignments.map((a) => ({
      ...a,
      duration: calculateDuration(a.deployedAt, a.returnedAt),
    }));

    res.json({
      asset: {
        ...asset,
        activeDeployment: activeAssignment
          ? {
              ...activeAssignment,
              duration: calculateDuration(activeAssignment.deployedAt),
            }
          : null,
        assignments: isHolder && !canSeeFullHolder
          ? assignmentsWithDuration.filter((a) => a.employeeId === req.user!.id)
          : assignmentsWithDuration,
        auditHistory,
      },
    });
  })
);

// ---- Create Asset ----
router.post(
  '/',
  requirePermission('assets.create'),
  asyncHandler(async (req, res) => {
    const data = createAssetSchema.parse(req.body);
    const assetCode = data.assetCode
      ? data.assetCode.toUpperCase()
      : await generateNextAssetCode(data.categoryId);

    const dupCode = await prisma.asset.findUnique({ where: { assetCode } });
    if (dupCode) throw AppError.conflict(`Asset ID "${assetCode}" already exists.`);

    if (data.serialNumber) {
      const dupSerial = await prisma.asset.findUnique({ where: { serialNumber: data.serialNumber } });
      if (dupSerial) throw AppError.conflict(`Serial number "${data.serialNumber}" is already registered.`);
    }

    const asset = await prisma.asset.create({
      data: {
        assetCode,
        name: data.name,
        categoryId: data.categoryId,
        brand: data.brand || null,
        model: data.model || null,
        serialNumber: data.serialNumber || null,
        purchaseDate: parseOptionalDate(data.purchaseDate),
        warrantyExpiryDate: parseOptionalDate(data.warrantyExpiryDate),
        condition: data.condition,
        status: data.status === 'ASSIGNED' ? 'AVAILABLE' : data.status,
        locationId: data.locationId || null,
        departmentId: data.departmentId || null,
        description: data.description || null,
        addedById: req.user!.id,
      },
      include: {
        category: { select: { id: true, name: true, prefix: true } },
        location: { select: { id: true, name: true } },
        department: { select: { id: true, name: true } },
      },
    });

    await logAudit({
      action: 'ASSET_CREATED',
      entityType: 'asset',
      entityId: asset.id,
      summary: `Registered asset ${asset.assetCode} — "${asset.name}"`,
      req,
    });

    res.status(201).json({ asset });
  })
);

// ---- Update Asset ----
router.patch(
  '/:id',
  requirePermission('assets.edit'),
  asyncHandler(async (req, res) => {
    const data = updateAssetSchema.parse(req.body);
    const existing = await prisma.asset.findUnique({ where: { id: req.params.id } });
    if (!existing) throw AppError.notFound('Asset not found.');

    if (data.serialNumber && data.serialNumber !== existing.serialNumber) {
      const dup = await prisma.asset.findUnique({ where: { serialNumber: data.serialNumber } });
      if (dup) throw AppError.conflict(`Serial number "${data.serialNumber}" is already registered.`);
    }

    // Prevent manually changing ASSIGNED status without closing active assignment
    if (data.status && data.status !== existing.status && existing.currentAssignedUserId && data.status === 'AVAILABLE') {
      throw AppError.badRequest('Use the Return or Reassign workflow to release an assigned asset.');
    }

    const updated = await prisma.asset.update({
      where: { id: existing.id },
      data: {
        ...(data.name !== undefined ? { name: data.name } : {}),
        ...(data.categoryId !== undefined ? { categoryId: data.categoryId } : {}),
        ...(data.brand !== undefined ? { brand: data.brand || null } : {}),
        ...(data.model !== undefined ? { model: data.model || null } : {}),
        ...(data.serialNumber !== undefined ? { serialNumber: data.serialNumber || null } : {}),
        ...(data.purchaseDate !== undefined ? { purchaseDate: parseOptionalDate(data.purchaseDate) } : {}),
        ...(data.warrantyExpiryDate !== undefined ? { warrantyExpiryDate: parseOptionalDate(data.warrantyExpiryDate) } : {}),
        ...(data.condition !== undefined ? { condition: data.condition } : {}),
        ...(data.status !== undefined ? { status: data.status } : {}),
        ...(data.locationId !== undefined ? { locationId: data.locationId || null } : {}),
        ...(data.departmentId !== undefined ? { departmentId: data.departmentId || null } : {}),
        ...(data.description !== undefined ? { description: data.description || null } : {}),
      },
      include: {
        category: { select: { id: true, name: true, prefix: true } },
        location: { select: { id: true, name: true } },
        department: { select: { id: true, name: true } },
      },
    });

    const statusChanged = data.status && data.status !== existing.status;
    await logAudit({
      action: statusChanged ? 'ASSET_STATUS_CHANGED' : 'ASSET_UPDATED',
      entityType: 'asset',
      entityId: updated.id,
      summary: statusChanged
        ? `Changed status of ${updated.assetCode} from ${existing.status} to ${updated.status}`
        : `Updated asset ${updated.assetCode}`,
      changes: data,
      req,
    });

    if (statusChanged && existing.currentAssignedUserId) {
      await createNotification({
        userId: existing.currentAssignedUserId,
        type: 'ASSET_STATUS_CHANGED',
        title: `Asset status updated: ${updated.assetCode}`,
        message: `${updated.name} status changed to ${updated.status.replace(/_/g, ' ')}.`,
        link: `/assets/${updated.id}`,
        entityType: 'asset',
        entityId: updated.id,
      });
    }

    res.json({ asset: updated });
  })
);

// ---- Upload Asset Image or Attachment ----
router.post(
  '/:id/upload',
  requirePermission('assets.edit'),
  assetFileUpload.single('file'),
  asyncHandler(async (req, res) => {
    if (!req.file) throw AppError.badRequest('No file uploaded.');
    const kind = req.body.kind === 'image' ? 'image' : 'attachment';
    const relativePath = `/uploads/assets/${req.file.filename}`;

    const asset = await prisma.asset.update({
      where: { id: req.params.id },
      data:
        kind === 'image'
          ? { imagePath: relativePath }
          : { attachmentPath: relativePath, attachmentName: req.file.originalname },
    });

    await logAudit({
      action: 'ASSET_FILE_UPLOADED',
      entityType: 'asset',
      entityId: asset.id,
      summary: `Uploaded ${kind} for asset ${asset.assetCode}`,
      req,
    });

    res.json({ asset, filePath: relativePath });
  })
);

// ---- Direct Admin Assignment / Reassignment Transaction ----
router.post(
  '/:id/assign',
  requirePermission('assets.assign'),
  asyncHandler(async (req, res) => {
    const { employeeId, notes } = directAssignSchema.parse(req.body);
    const employee = await prisma.user.findUnique({
      where: { id: employeeId },
      include: { department: true, supervisor: true },
    });
    if (!employee || !employee.isActive) {
      throw AppError.badRequest('Target employee not found or inactive.');
    }

    const result = await prisma.$transaction(async (tx) => {
      const asset = await tx.asset.findUnique({ where: { id: req.params.id } });
      if (!asset) throw AppError.notFound('Asset not found.');
      if (asset.status === 'RETIRED' || asset.status === 'DAMAGED' || asset.status === 'UNDER_MAINTENANCE') {
        throw AppError.conflict(`Cannot assign an asset with status ${asset.status}.`);
      }

      const activeAssignment = await tx.assetAssignment.findFirst({
        where: { assetId: asset.id, status: { in: ['ACTIVE', 'PENDING_RETURN'] } },
      });

      if (activeAssignment && activeAssignment.employeeId === employee.id) {
        throw AppError.conflict('This asset is already assigned to the selected employee.');
      }

      const now = new Date();
      let previousHolderId: string | null = null;
      if (activeAssignment) {
        previousHolderId = activeAssignment.employeeId;
        await tx.assetAssignment.update({
          where: { id: activeAssignment.id },
          data: { status: 'REASSIGNED', returnedAt: now, returnNotes: notes || 'Reassigned by Admin' },
        });
      }

      const assignment = await tx.assetAssignment.create({
        data: {
          assetId: asset.id,
          employeeId: employee.id,
          assignedById: req.user!.id,
          approvedById: req.user!.id,
          departmentSnapshot: employee.department?.name || null,
          supervisorSnapshot: employee.supervisor?.fullName || null,
          previousAssignmentId: activeAssignment?.id || null,
          deployedAt: now,
          status: 'ACTIVE',
          notes: notes || null,
        },
      });

      const updatedAsset = await tx.asset.update({
        where: { id: asset.id },
        data: {
          status: 'ASSIGNED',
          currentAssignedUserId: employee.id,
          departmentId: employee.departmentId ?? asset.departmentId,
        },
      });

      return { asset: updatedAsset, assignment, previousHolderId, isReassignment: Boolean(activeAssignment) };
    });

    await logAudit({
      action: result.isReassignment ? 'ASSET_REASSIGNED' : 'ASSET_ASSIGNED',
      entityType: 'asset',
      entityId: result.asset.id,
      summary: `${result.isReassignment ? 'Reassigned' : 'Assigned'} ${result.asset.assetCode} to ${employee.fullName}`,
      changes: { employeeId: employee.id, previousHolderId: result.previousHolderId, notes },
      req,
    });

    await createNotification({
      userId: employee.id,
      type: result.isReassignment ? 'ASSET_REASSIGNED' : 'ASSET_ASSIGNED',
      title: `Asset ${result.isReassignment ? 'reassigned' : 'assigned'} to you`,
      message: `${result.asset.assetCode} (${result.asset.name}) has been assigned to you.`,
      link: `/assets/${result.asset.id}`,
      entityType: 'asset',
      entityId: result.asset.id,
    });

    if (result.previousHolderId) {
      await createNotification({
        userId: result.previousHolderId,
        type: 'ASSET_REASSIGNED',
        title: `Asset reassigned: ${result.asset.assetCode}`,
        message: `${result.asset.assetCode} (${result.asset.name}) has been reassigned to another employee.`,
        link: `/assets/${result.asset.id}`,
        entityType: 'asset',
        entityId: result.asset.id,
      });
    }

    res.json({ asset: result.asset, assignment: result.assignment });
  })
);

// ---- Return Asset Transaction ----
router.post(
  '/:id/return',
  requirePermission('assets.assign'),
  asyncHandler(async (req, res) => {
    const { notes, nextStatus } = returnAssetSchema.parse(req.body);

    const result = await prisma.$transaction(async (tx) => {
      const asset = await tx.asset.findUnique({ where: { id: req.params.id } });
      if (!asset) throw AppError.notFound('Asset not found.');

      const active = await tx.assetAssignment.findFirst({
        where: { assetId: asset.id, status: { in: ['ACTIVE', 'PENDING_RETURN'] } },
      });
      if (!active) throw AppError.conflict('This asset does not have an active assignment to return.');

      const now = new Date();
      await tx.assetAssignment.update({
        where: { id: active.id },
        data: { status: 'RETURNED', returnedAt: now, returnNotes: notes || null },
      });

      const updatedAsset = await tx.asset.update({
        where: { id: asset.id },
        data: { status: nextStatus, currentAssignedUserId: null },
      });

      return { asset: updatedAsset, previousHolderId: active.employeeId };
    });

    await logAudit({
      action: 'ASSET_RETURNED',
      entityType: 'asset',
      entityId: result.asset.id,
      summary: `Confirmed return of ${result.asset.assetCode} (new status: ${nextStatus})`,
      changes: { notes, nextStatus, previousHolderId: result.previousHolderId },
      req,
    });

    await createNotification({
      userId: result.previousHolderId,
      type: 'ASSET_RETURN_COMPLETED',
      title: `Asset return completed: ${result.asset.assetCode}`,
      message: `Your return of ${result.asset.name} has been confirmed.`,
      link: `/assets/${result.asset.id}`,
      entityType: 'asset',
      entityId: result.asset.id,
    });

    res.json({ asset: result.asset });
  })
);

// ---- Maintenance Records ----
router.post(
  '/:id/maintenance',
  requirePermission('assets.maintenance'),
  asyncHandler(async (req, res) => {
    const data = maintenanceSchema.parse(req.body);
    const asset = await prisma.asset.findUnique({ where: { id: req.params.id } });
    if (!asset) throw AppError.notFound('Asset not found.');

    const record = await prisma.$transaction(async (tx) => {
      const m = await tx.assetMaintenance.create({
        data: {
          assetId: asset.id,
          reportedById: req.user!.id,
          title: data.title,
          description: data.description || null,
          type: data.type,
          status: data.status,
          vendor: data.vendor || null,
          cost: data.cost ?? null,
          notes: data.notes || null,
          completedAt: data.status === 'COMPLETED' ? new Date() : null,
        },
        include: { reportedBy: { select: { id: true, fullName: true } } },
      });

      if (data.setAssetUnderMaintenance && !asset.currentAssignedUserId) {
        await tx.asset.update({
          where: { id: asset.id },
          data: { status: 'UNDER_MAINTENANCE' },
        });
      }
      return m;
    });

    await logAudit({
      action: 'ASSET_MAINTENANCE_CREATED',
      entityType: 'asset',
      entityId: asset.id,
      summary: `Logged ${data.type} maintenance "${data.title}" for ${asset.assetCode}`,
      req,
    });

    res.status(201).json({ maintenance: record });
  })
);

router.patch(
  '/:id/maintenance/:maintenanceId',
  requirePermission('assets.maintenance'),
  asyncHandler(async (req, res) => {
    const data = maintenanceSchema.partial().parse(req.body);
    const updated = await prisma.assetMaintenance.update({
      where: { id: req.params.maintenanceId },
      data: {
        ...(data.title !== undefined ? { title: data.title } : {}),
        ...(data.description !== undefined ? { description: data.description } : {}),
        ...(data.type !== undefined ? { type: data.type } : {}),
        ...(data.status !== undefined ? { status: data.status } : {}),
        ...(data.vendor !== undefined ? { vendor: data.vendor } : {}),
        ...(data.cost !== undefined ? { cost: data.cost } : {}),
        ...(data.notes !== undefined ? { notes: data.notes } : {}),
        ...(data.status === 'COMPLETED' ? { completedAt: new Date() } : {}),
      },
      include: { reportedBy: { select: { id: true, fullName: true } } },
    });

    if (data.status === 'COMPLETED') {
      const asset = await prisma.asset.findUnique({ where: { id: req.params.id } });
      if (asset && asset.status === 'UNDER_MAINTENANCE' && !asset.currentAssignedUserId) {
        await prisma.asset.update({ where: { id: asset.id }, data: { status: 'AVAILABLE' } });
      }
    }

    res.json({ maintenance: updated });
  })
);

// ---- Delete / Retire Asset ----
router.delete(
  '/:id',
  requirePermission('assets.delete'),
  asyncHandler(async (req, res) => {
    const asset = await prisma.asset.findUnique({
      where: { id: req.params.id },
      include: { _count: { select: { assignments: true } } },
    });
    if (!asset) throw AppError.notFound('Asset not found.');
    if (asset.currentAssignedUserId) {
      throw AppError.conflict('Cannot retire or delete an assigned asset. Process a return first.');
    }

    const hardDelete = req.query.hard === 'true' && asset._count.assignments === 0 && hasPermission(req.user!, 'assets.delete');
    if (hardDelete) {
      await prisma.asset.delete({ where: { id: asset.id } });
      await logAudit({
        action: 'ASSET_DELETED',
        entityType: 'asset',
        entityId: asset.id,
        summary: `Permanently deleted asset ${asset.assetCode}`,
        req,
      });
      res.json({ message: 'Asset deleted permanently.' });
    } else {
      await prisma.asset.update({ where: { id: asset.id }, data: { status: 'RETIRED' } });
      await logAudit({
        action: 'ASSET_RETIRED',
        entityType: 'asset',
        entityId: asset.id,
        summary: `Retired asset ${asset.assetCode}`,
        req,
      });
      res.json({ message: 'Asset marked as Retired (history preserved).' });
    }
  })
);

export default router;
