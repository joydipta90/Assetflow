import { Router } from 'express';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { prisma } from '../../db/prisma';
import { asyncHandler } from '../../middleware/errorHandler';
import { hasPermission, requireAuth, requireSetupComplete } from '../../middleware/auth';
import { AppError } from '../../utils/errors';
import { buildPaginatedResult, parsePagination } from '../../utils/pagination';
import { canSupervisorViewUser, isAdminOrSuper } from '../../services/scopeService';
import { getSetting } from '../system/settingsService';
import { logAudit } from '../audit/auditService';
import { createNotification, notifyAdmins } from '../notifications/notificationService';

const router = Router();
router.use(requireSetupComplete, requireAuth);

const createRequestSchema = z.object({
  assetId: z.string().min(1),
  type: z.enum(['NEW_ASSET', 'REASSIGNMENT', 'RETURN']).optional(),
  reason: z.string().trim().min(5, 'Please provide a brief reason (min 5 characters)').max(1000),
  priority: z.enum(['LOW', 'NORMAL', 'HIGH', 'URGENT']).default('NORMAL'),
});

const decisionSchema = z.object({
  decision: z.enum(['APPROVED', 'REJECTED']),
  comment: z.string().trim().max(500).optional().nullable(),
});

const handoverSchema = z.object({
  notes: z.string().trim().max(500).optional().nullable(),
});

async function generateReferenceNumber(): Promise<string> {
  const year = new Date().getUTCFullYear();
  const prefix = `REQ-${year}-`;
  const count = await prisma.assetRequest.count({
    where: { referenceNumber: { startsWith: prefix } },
  });
  let seq = count + 1;
  while (true) {
    const candidate = `${prefix}${String(seq).padStart(4, '0')}`;
    const exists = await prisma.assetRequest.findUnique({ where: { referenceNumber: candidate } });
    if (!exists) return candidate;
    seq += 1;
  }
}

const requestInclude = {
  asset: {
    select: {
      id: true,
      assetCode: true,
      name: true,
      brand: true,
      model: true,
      status: true,
      category: { select: { id: true, name: true, prefix: true } },
      location: { select: { id: true, name: true } },
    },
  },
  requester: {
    select: {
      id: true,
      fullName: true,
      email: true,
      employeeId: true,
      department: { select: { id: true, name: true } },
      team: { select: { id: true, name: true } },
    },
  },
  currentHolder: {
    select: {
      id: true,
      fullName: true,
      department: { select: { id: true, name: true } },
    },
  },
  supervisor: { select: { id: true, fullName: true } },
  admin: { select: { id: true, fullName: true } },
  approvals: {
    orderBy: { createdAt: 'asc' as const },
    include: { actor: { select: { id: true, fullName: true, role: { select: { displayName: true } } } } },
  },
};

// ---- List Requests (strictly scoped by role & monitoring mode) ----
router.get(
  '/',
  asyncHandler(async (req, res) => {
    const { page, limit, skip, search, sortOrder } = parsePagination(req.query);
    const scope = typeof req.query.scope === 'string' ? req.query.scope : 'default';

    const whereConditions: Prisma.AssetRequestWhereInput[] = [];

    if (scope === 'mine') {
      whereConditions.push({ requesterId: req.user!.id });
    } else if (scope === 'supervisor-queue') {
      if (!isAdminOrSuper(req.user!) && req.user!.roleName !== 'SUPERVISOR') {
        throw AppError.forbidden('Only supervisors and admins can view the approval queue.');
      }
      if (isAdminOrSuper(req.user!) || req.user!.monitoringMode === 'GLOBAL') {
        whereConditions.push({ status: 'PENDING_SUPERVISOR_APPROVAL' });
      } else {
        const reqOr: Prisma.UserWhereInput[] = [{ supervisorId: req.user!.id }];
        if (req.user!.scopeTeamIds.length > 0) reqOr.push({ teamId: { in: req.user!.scopeTeamIds } });
        if (req.user!.scopeDepartmentIds.length > 0) reqOr.push({ departmentId: { in: req.user!.scopeDepartmentIds } });
        whereConditions.push({
          status: 'PENDING_SUPERVISOR_APPROVAL',
          OR: [{ supervisorId: req.user!.id }, { requester: { OR: reqOr } }],
        });
      }
    } else if (scope === 'admin-queue') {
      if (!hasPermission(req.user!, 'requests.approve_admin') && !isAdminOrSuper(req.user!)) {
        throw AppError.forbidden('Only authorized Admins can view the allocation queue.');
      }
      whereConditions.push({
        status: { in: ['SUPERVISOR_APPROVED', 'PENDING_ADMIN_APPROVAL', 'APPROVED', 'ALLOCATION_IN_PROGRESS'] },
      });
    } else {
      // Default scoped list
      if (isAdminOrSuper(req.user!)) {
        // Admin sees all
      } else if (req.user!.roleName === 'SUPERVISOR') {
        if (req.user!.monitoringMode === 'DISABLED') {
          whereConditions.push({ requesterId: req.user!.id });
        } else if (req.user!.monitoringMode === 'GLOBAL') {
          // Global supervisor sees all requests
        } else {
          const reqOr: Prisma.UserWhereInput[] = [
            { id: req.user!.id },
            { supervisorId: req.user!.id },
          ];
          if (req.user!.scopeTeamIds.length > 0) reqOr.push({ teamId: { in: req.user!.scopeTeamIds } });
          if (req.user!.scopeDepartmentIds.length > 0) reqOr.push({ departmentId: { in: req.user!.scopeDepartmentIds } });
          whereConditions.push({
            OR: [{ requesterId: req.user!.id }, { supervisorId: req.user!.id }, { requester: { OR: reqOr } }],
          });
        }
      } else {
        // Employee only sees own requests!
        whereConditions.push({ requesterId: req.user!.id });
      }
    }

    if (typeof req.query.status === 'string' && req.query.status) {
      whereConditions.push({ status: req.query.status });
    }
    if (typeof req.query.type === 'string' && req.query.type) {
      whereConditions.push({ type: req.query.type });
    }
    if (search) {
      whereConditions.push({
        OR: [
          { referenceNumber: { contains: search } },
          { reason: { contains: search } },
          { asset: { assetCode: { contains: search } } },
          { asset: { name: { contains: search } } },
          { requester: { fullName: { contains: search } } },
        ],
      });
    }

    const where: Prisma.AssetRequestWhereInput =
      whereConditions.length > 0 ? { AND: whereConditions } : {};

    const [items, total] = await Promise.all([
      prisma.assetRequest.findMany({
        where,
        include: requestInclude,
        orderBy: { createdAt: sortOrder },
        skip,
        take: limit,
      }),
      prisma.assetRequest.count({ where }),
    ]);

    res.json(buildPaginatedResult(items, total, page, limit));
  })
);

// ---- Get Single Request ----
router.get(
  '/:id',
  asyncHandler(async (req, res) => {
    const request = await prisma.assetRequest.findUnique({
      where: { id: req.params.id },
      include: requestInclude,
    });
    if (!request) throw AppError.notFound('Request not found.');

    const isOwner = request.requesterId === req.user!.id;
    const isAssignedSup = request.supervisorId === req.user!.id;
    const canView =
      isOwner ||
      isAssignedSup ||
      isAdminOrSuper(req.user!) ||
      (req.user!.roleName === 'SUPERVISOR' && (await canSupervisorViewUser(req.user!, request.requesterId)));

    if (!canView) {
      throw AppError.forbidden('You do not have permission to view this request.');
    }

    res.json({ request });
  })
);

// ---- Submit Asset / Reassignment / Return Request ----
router.post(
  '/',
  asyncHandler(async (req, res) => {
    const data = createRequestSchema.parse(req.body);
    const asset = await prisma.asset.findUnique({
      where: { id: data.assetId },
      include: { currentAssignedUser: { select: { id: true, fullName: true } } },
    });
    if (!asset) throw AppError.notFound('Asset not found.');

    if (asset.status === 'RETIRED' || asset.status === 'DAMAGED' || asset.status === 'UNDER_MAINTENANCE') {
      throw AppError.conflict(`Cannot submit a request for an asset that is ${asset.status.replace(/_/g, ' ')}.`);
    }

    // Determine request type automatically if omitted
    let requestType = data.type;
    if (!requestType) {
      if (asset.currentAssignedUserId === req.user!.id) {
        requestType = 'RETURN';
      } else if (asset.currentAssignedUserId) {
        requestType = 'REASSIGNMENT';
      } else {
        requestType = 'NEW_ASSET';
      }
    }

    if (requestType === 'RETURN' && asset.currentAssignedUserId !== req.user!.id) {
      throw AppError.badRequest('You can only request a return for an asset currently assigned to you.');
    }
    if (requestType === 'NEW_ASSET' && asset.currentAssignedUserId) {
      throw AppError.conflict('This asset is already assigned. Submit a Reassignment Request instead.');
    }
    if (requestType === 'REASSIGNMENT') {
      const allowReassign = await getSetting<boolean>('allow_reassignment_requests', true);
      if (!allowReassign) {
        throw AppError.forbidden('Reassignment requests are currently disabled by administrator policy.');
      }
      if (!asset.currentAssignedUserId) {
        throw AppError.badRequest('This asset is currently available; submit a normal asset request.');
      }
      if (asset.currentAssignedUserId === req.user!.id) {
        throw AppError.badRequest('This asset is already assigned to you.');
      }
    }

    // Check duplicate open request by same requester for same asset
    const duplicate = await prisma.assetRequest.findFirst({
      where: {
        assetId: asset.id,
        requesterId: req.user!.id,
        status: {
          in: ['SUBMITTED', 'PENDING_SUPERVISOR_APPROVAL', 'SUPERVISOR_APPROVED', 'PENDING_ADMIN_APPROVAL', 'APPROVED', 'ALLOCATION_IN_PROGRESS'],
        },
      },
    });
    if (duplicate) {
      throw AppError.conflict(`You already have an active request (${duplicate.referenceNumber}) for this asset.`);
    }

    const requireSup = await getSetting<boolean>('require_supervisor_approval', true);
    const allowDirectAdmin = await getSetting<boolean>('allow_direct_admin_when_no_supervisor', true);

    const hasSupervisor = Boolean(req.user!.supervisorId);
    const needsSupervisor = requestType !== 'RETURN' && requireSup && (hasSupervisor || !allowDirectAdmin);
    const initialStatus =
      requestType === 'RETURN'
        ? 'PENDING_ADMIN_APPROVAL'
        : needsSupervisor
        ? 'PENDING_SUPERVISOR_APPROVAL'
        : 'PENDING_ADMIN_APPROVAL';

    const referenceNumber = await generateReferenceNumber();

    const created = await prisma.$transaction(async (tx) => {
      const r = await tx.assetRequest.create({
        data: {
          referenceNumber,
          type: requestType!,
          assetId: asset.id,
          requesterId: req.user!.id,
          currentHolderId: asset.currentAssignedUserId || null,
          supervisorId: needsSupervisor ? req.user!.supervisorId : null,
          reason: data.reason,
          priority: data.priority,
          status: initialStatus,
        },
        include: requestInclude,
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

      if (requestType === 'RETURN') {
        await tx.asset.update({ where: { id: asset.id }, data: { status: 'PENDING_RETURN' } });
        await tx.assetAssignment.updateMany({
          where: { assetId: asset.id, employeeId: req.user!.id, status: 'ACTIVE' },
          data: { status: 'PENDING_RETURN', returnRequestedAt: new Date() },
        });
      }

      return r;
    });

    await logAudit({
      action: 'REQUEST_SUBMITTED',
      entityType: 'asset_request',
      entityId: created.id,
      summary: `${req.user!.fullName} submitted ${requestType} request ${referenceNumber} for ${asset.assetCode}`,
      req,
    });

    if (needsSupervisor && req.user!.supervisorId) {
      await createNotification({
        userId: req.user!.supervisorId,
        type: 'REQUEST_SUBMITTED',
        title: `New ${requestType === 'REASSIGNMENT' ? 'reassignment' : 'asset'} request`,
        message: `${req.user!.fullName} requested ${asset.assetCode} (${referenceNumber}).`,
        link: `/requests`,
        entityType: 'asset_request',
        entityId: created.id,
      });
    } else {
      await notifyAdmins({
        type: 'REQUEST_SUBMITTED',
        title: `New ${requestType.replace(/_/g, ' ').toLowerCase()} request`,
        message: `${req.user!.fullName} submitted ${referenceNumber} for ${asset.assetCode}.`,
        link: `/requests`,
        entityType: 'asset_request',
        entityId: created.id,
      });
    }

    res.status(201).json({ request: created });
  })
);

// ---- Supervisor Decision (NEVER changes physical ownership!) ----
router.post(
  '/:id/supervisor-decision',
  asyncHandler(async (req, res) => {
    const { decision, comment } = decisionSchema.parse(req.body);
    if (!hasPermission(req.user!, 'requests.approve_supervisor') && !isAdminOrSuper(req.user!)) {
      throw AppError.forbidden('You do not have permission to review requests as supervisor.');
    }

    const existing = await prisma.assetRequest.findUnique({
      where: { id: req.params.id },
      include: { asset: true, requester: true },
    });
    if (!existing) throw AppError.notFound('Request not found.');
    if (existing.status !== 'PENDING_SUPERVISOR_APPROVAL') {
      throw AppError.conflict(`Request is currently ${existing.status} and cannot be reviewed at the supervisor stage.`);
    }

    // Verify monitoring scope
    if (!isAdminOrSuper(req.user!)) {
      const authorized =
        existing.supervisorId === req.user!.id ||
        (await canSupervisorViewUser(req.user!, existing.requesterId));
      if (!authorized) {
        throw AppError.forbidden('This request is outside your monitoring scope.');
      }
    }

    const nextStatus = decision === 'APPROVED' ? 'PENDING_ADMIN_APPROVAL' : 'REJECTED';

    const updated = await prisma.$transaction(async (tx) => {
      const r = await tx.assetRequest.update({
        where: { id: existing.id },
        data: {
          status: nextStatus,
          supervisorId: req.user!.id,
          rejectionReason: decision === 'REJECTED' ? comment || 'Rejected by supervisor' : null,
        },
        include: requestInclude,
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
      summary: `Supervisor ${req.user!.fullName} ${decision.toLowerCase()} ${existing.referenceNumber}`,
      changes: { decision, comment },
      req,
    });

    await createNotification({
      userId: existing.requesterId,
      type: decision === 'APPROVED' ? 'REQUEST_SUPERVISOR_APPROVED' : 'REQUEST_REJECTED',
      title: `Request ${decision === 'APPROVED' ? 'approved by supervisor' : 'rejected'}: ${existing.referenceNumber}`,
      message:
        decision === 'APPROVED'
          ? `Your request for ${existing.asset.assetCode} moved to the Admin allocation queue.`
          : `Your request for ${existing.asset.assetCode} was rejected${comment ? `: ${comment}` : '.'}`,
      link: `/requests`,
      entityType: 'asset_request',
      entityId: existing.id,
    });

    if (decision === 'APPROVED') {
      await notifyAdmins({
        type: 'REQUEST_PENDING_ADMIN',
        title: `Admin approval needed: ${existing.referenceNumber}`,
        message: `${req.user!.fullName} approved ${existing.requester.fullName}'s request for ${existing.asset.assetCode}.`,
        link: `/requests`,
        entityType: 'asset_request',
        entityId: existing.id,
      });
    }

    res.json({ request: updated });
  })
);

// ---- Admin Decision (Approve -> Reserved/Allocation in Progress OR Reject) ----
router.post(
  '/:id/admin-decision',
  asyncHandler(async (req, res) => {
    const { decision, comment } = decisionSchema.parse(req.body);
    if (!hasPermission(req.user!, 'requests.approve_admin') && !isAdminOrSuper(req.user!)) {
      throw AppError.forbidden('Only authorized Admins can approve or reject at this stage.');
    }

    const existing = await prisma.assetRequest.findUnique({
      where: { id: req.params.id },
      include: { asset: true, requester: true },
    });
    if (!existing) throw AppError.notFound('Request not found.');
    if (!['PENDING_ADMIN_APPROVAL', 'SUPERVISOR_APPROVED', 'PENDING_SUPERVISOR_APPROVAL'].includes(existing.status)) {
      throw AppError.conflict(`Request is ${existing.status} and cannot be reviewed at the Admin stage.`);
    }

    const nextStatus = decision === 'APPROVED' ? 'ALLOCATION_IN_PROGRESS' : 'REJECTED';

    const updated = await prisma.$transaction(async (tx) => {
      const r = await tx.assetRequest.update({
        where: { id: existing.id },
        data: {
          status: nextStatus,
          adminId: req.user!.id,
          rejectionReason: decision === 'REJECTED' ? comment || 'Rejected by Admin' : null,
        },
        include: requestInclude,
      });

      await tx.requestApproval.create({
        data: {
          requestId: existing.id,
          actorId: req.user!.id,
          stage: 'ADMIN',
          decision,
          comment: comment || null,
        },
      });

      if (decision === 'APPROVED' && existing.type === 'NEW_ASSET' && existing.asset.status === 'AVAILABLE') {
        await tx.asset.update({ where: { id: existing.assetId }, data: { status: 'RESERVED' } });
      }
      if (decision === 'REJECTED' && existing.type === 'RETURN') {
        await tx.asset.update({ where: { id: existing.assetId }, data: { status: 'ASSIGNED' } });
        await tx.assetAssignment.updateMany({
          where: { assetId: existing.assetId, status: 'PENDING_RETURN' },
          data: { status: 'ACTIVE', returnRequestedAt: null },
        });
      }

      return r;
    });

    await logAudit({
      action: decision === 'APPROVED' ? 'REQUEST_ADMIN_APPROVED' : 'REQUEST_ADMIN_REJECTED',
      entityType: 'asset_request',
      entityId: existing.id,
      summary: `Admin ${req.user!.fullName} ${decision.toLowerCase()} ${existing.referenceNumber}`,
      changes: { decision, comment },
      req,
    });

    await createNotification({
      userId: existing.requesterId,
      type: decision === 'APPROVED' ? 'REQUEST_ADMIN_APPROVED' : 'REQUEST_REJECTED',
      title: `Request ${decision === 'APPROVED' ? 'approved — handover pending' : 'rejected'}: ${existing.referenceNumber}`,
      message:
        decision === 'APPROVED'
          ? `Admin approved your request for ${existing.asset.assetCode}. Handover confirmation is in progress.`
          : `Admin rejected your request for ${existing.asset.assetCode}${comment ? `: ${comment}` : '.'}`,
      link: `/requests`,
      entityType: 'asset_request',
      entityId: existing.id,
    });

    res.json({ request: updated });
  })
);

// ---- Admin Confirm Physical Handover / Reassignment / Return ----
router.post(
  '/:id/confirm-handover',
  asyncHandler(async (req, res) => {
    const { notes } = handoverSchema.parse(req.body);
    if (!hasPermission(req.user!, 'assets.assign') && !isAdminOrSuper(req.user!)) {
      throw AppError.forbidden('Only authorized Admins can confirm physical asset handover.');
    }

    const existing = await prisma.assetRequest.findUnique({
      where: { id: req.params.id },
      include: {
        asset: true,
        requester: { include: { department: true, supervisor: true } },
      },
    });
    if (!existing) throw AppError.notFound('Request not found.');
    if (!['ALLOCATION_IN_PROGRESS', 'APPROVED', 'PENDING_ADMIN_APPROVAL', 'SUPERVISOR_APPROVED'].includes(existing.status)) {
      throw AppError.conflict(`Cannot complete handover for request in status ${existing.status}.`);
    }

    const now = new Date();
    const result = await prisma.$transaction(async (tx) => {
      let previousHolderId: string | null = null;

      if (existing.type === 'RETURN') {
        const active = await tx.assetAssignment.findFirst({
          where: { assetId: existing.assetId, status: { in: ['ACTIVE', 'PENDING_RETURN'] } },
        });
        if (active) {
          previousHolderId = active.employeeId;
          await tx.assetAssignment.update({
            where: { id: active.id },
            data: { status: 'RETURNED', returnedAt: now, returnNotes: notes || 'Return confirmed via request' },
          });
        }
        await tx.asset.update({
          where: { id: existing.assetId },
          data: { status: 'AVAILABLE', currentAssignedUserId: null },
        });
      } else {
        // NEW_ASSET or REASSIGNMENT
        const active = await tx.assetAssignment.findFirst({
          where: { assetId: existing.assetId, status: { in: ['ACTIVE', 'PENDING_RETURN'] } },
        });
        if (active) {
          previousHolderId = active.employeeId;
          await tx.assetAssignment.update({
            where: { id: active.id },
            data: {
              status: 'REASSIGNED',
              returnedAt: now,
              returnNotes: `Reassigned under ${existing.referenceNumber}`,
            },
          });
        }

        await tx.assetAssignment.create({
          data: {
            assetId: existing.assetId,
            employeeId: existing.requesterId,
            assignedById: req.user!.id,
            approvedById: existing.supervisorId || req.user!.id,
            requestId: existing.id,
            departmentSnapshot: existing.requester.department?.name || null,
            supervisorSnapshot: existing.requester.supervisor?.fullName || null,
            previousAssignmentId: active?.id || null,
            deployedAt: now,
            status: 'ACTIVE',
            notes: notes || `Fulfilled via ${existing.referenceNumber}`,
          },
        });

        await tx.asset.update({
          where: { id: existing.assetId },
          data: {
            status: 'ASSIGNED',
            currentAssignedUserId: existing.requesterId,
            departmentId: existing.requester.departmentId ?? existing.asset.departmentId,
          },
        });
      }

      const updatedReq = await tx.assetRequest.update({
        where: { id: existing.id },
        data: {
          status: 'COMPLETED',
          adminId: req.user!.id,
          completedAt: now,
        },
        include: requestInclude,
      });

      await tx.requestApproval.create({
        data: {
          requestId: existing.id,
          actorId: req.user!.id,
          stage: existing.type === 'RETURN' ? 'RETURN' : 'HANDOVER',
          decision: 'COMPLETED',
          comment: notes || 'Physical handover confirmed',
        },
      });

      return { request: updatedReq, previousHolderId };
    });

    await logAudit({
      action:
        existing.type === 'RETURN'
          ? 'ASSET_RETURN_COMPLETED'
          : existing.type === 'REASSIGNMENT'
          ? 'ASSET_REASSIGNED'
          : 'ASSET_ASSIGNED',
      entityType: 'asset',
      entityId: existing.assetId,
      summary: `Completed ${existing.referenceNumber} (${existing.type}) for ${existing.asset.assetCode}`,
      changes: {
        requestRef: existing.referenceNumber,
        requesterId: existing.requesterId,
        previousHolderId: result.previousHolderId,
        notes,
      },
      req,
    });

    await createNotification({
      userId: existing.requesterId,
      type: existing.type === 'RETURN' ? 'ASSET_RETURN_COMPLETED' : existing.type === 'REASSIGNMENT' ? 'ASSET_REASSIGNED' : 'ASSET_ASSIGNED',
      title:
        existing.type === 'RETURN'
          ? `Return confirmed: ${existing.asset.assetCode}`
          : `Asset handed over: ${existing.asset.assetCode}`,
      message:
        existing.type === 'RETURN'
          ? `Your return of ${existing.asset.name} (${existing.referenceNumber}) is complete.`
          : `${existing.asset.name} (${existing.referenceNumber}) is now assigned to you.`,
      link: `/assets/${existing.assetId}`,
      entityType: 'asset_request',
      entityId: existing.id,
    });

    if (result.previousHolderId && result.previousHolderId !== existing.requesterId) {
      await createNotification({
        userId: result.previousHolderId,
        type: 'ASSET_REASSIGNED',
        title: `Asset reassigned: ${existing.asset.assetCode}`,
        message: `${existing.asset.name} has been reassigned to ${existing.requester.fullName} (${existing.referenceNumber}).`,
        link: `/assets/${existing.assetId}`,
        entityType: 'asset_request',
        entityId: existing.id,
      });
    }

    res.json({ request: result.request });
  })
);

// ---- Cancel Request (Requester or Admin) ----
router.post(
  '/:id/cancel',
  asyncHandler(async (req, res) => {
    const existing = await prisma.assetRequest.findUnique({ where: { id: req.params.id } });
    if (!existing) throw AppError.notFound('Request not found.');

    if (existing.requesterId !== req.user!.id && !isAdminOrSuper(req.user!)) {
      throw AppError.forbidden('You can only cancel your own requests.');
    }
    if (['COMPLETED', 'REJECTED', 'CANCELLED'].includes(existing.status)) {
      throw AppError.conflict(`Cannot cancel a request that is already ${existing.status}.`);
    }

    const updated = await prisma.$transaction(async (tx) => {
      const r = await tx.assetRequest.update({
        where: { id: existing.id },
        data: { status: 'CANCELLED' },
        include: requestInclude,
      });

      await tx.requestApproval.create({
        data: {
          requestId: existing.id,
          actorId: req.user!.id,
          stage: 'CANCEL',
          decision: 'CANCELLED',
          comment: 'Cancelled by user',
        },
      });

      if (existing.type === 'RETURN') {
        await tx.asset.update({ where: { id: existing.assetId }, data: { status: 'ASSIGNED' } });
        await tx.assetAssignment.updateMany({
          where: { assetId: existing.assetId, status: 'PENDING_RETURN' },
          data: { status: 'ACTIVE', returnRequestedAt: null },
        });
      } else if (existing.status === 'ALLOCATION_IN_PROGRESS' && existing.type === 'NEW_ASSET') {
        await tx.asset.updateMany({
          where: { id: existing.assetId, status: 'RESERVED' },
          data: { status: 'AVAILABLE' },
        });
      }

      return r;
    });

    await logAudit({
      action: 'REQUEST_CANCELLED',
      entityType: 'asset_request',
      entityId: existing.id,
      summary: `Cancelled request ${existing.referenceNumber}`,
      req,
    });

    res.json({ request: updated });
  })
);

export default router;
