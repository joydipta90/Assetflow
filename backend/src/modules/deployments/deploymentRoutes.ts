import { Router } from 'express';
import { Prisma } from '@prisma/client';
import { prisma } from '../../db/prisma';
import { asyncHandler } from '../../middleware/errorHandler';
import { requireAuth, requireSetupComplete } from '../../middleware/auth';
import { buildPaginatedResult, parsePagination } from '../../utils/pagination';
import { calculateDuration } from '../../utils/duration';
import { buildDeploymentScopeWhere, canSupervisorViewUser, isAdminOrSuper } from '../../services/scopeService';
import { AppError } from '../../utils/errors';

const router = Router();
router.use(requireSetupComplete, requireAuth);

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const { page, limit, skip, search, sortOrder } = parsePagination(req.query);
    const scopeWhere = buildDeploymentScopeWhere(req.user!);
    const conditions: Prisma.AssetAssignmentWhereInput[] = [scopeWhere];

    if (typeof req.query.status === 'string' && req.query.status) {
      conditions.push({ status: req.query.status });
    }
    if (typeof req.query.assetId === 'string' && req.query.assetId) {
      conditions.push({ assetId: req.query.assetId });
    }
    if (typeof req.query.employeeId === 'string' && req.query.employeeId) {
      if (!isAdminOrSuper(req.user!)) {
        const ok = await canSupervisorViewUser(req.user!, req.query.employeeId);
        if (!ok) throw AppError.forbidden('Employee is outside your monitoring scope.');
      }
      conditions.push({ employeeId: req.query.employeeId });
    }
    if (typeof req.query.departmentId === 'string' && req.query.departmentId) {
      conditions.push({ employee: { departmentId: req.query.departmentId } });
    }
    if (search) {
      conditions.push({
        OR: [
          { asset: { assetCode: { contains: search } } },
          { asset: { name: { contains: search } } },
          { employee: { fullName: { contains: search } } },
          { employee: { employeeId: { contains: search } } },
          { departmentSnapshot: { contains: search } },
        ],
      });
    }

    const where: Prisma.AssetAssignmentWhereInput = { AND: conditions };

    const [rows, total] = await Promise.all([
      prisma.assetAssignment.findMany({
        where,
        include: {
          asset: {
            select: {
              id: true,
              assetCode: true,
              name: true,
              brand: true,
              model: true,
              status: true,
              category: { select: { name: true, prefix: true } },
              location: { select: { name: true } },
            },
          },
          employee: {
            select: {
              id: true,
              fullName: true,
              employeeId: true,
              email: true,
              department: { select: { name: true } },
              team: { select: { name: true } },
            },
          },
          assignedBy: { select: { id: true, fullName: true } },
          approvedBy: { select: { id: true, fullName: true } },
          request: { select: { id: true, referenceNumber: true, type: true } },
        },
        orderBy: { deployedAt: sortOrder },
        skip,
        take: limit,
      }),
      prisma.assetAssignment.count({ where }),
    ]);

    const items = rows.map((r) => ({
      ...r,
      duration: calculateDuration(r.deployedAt, r.returnedAt),
    }));

    res.json(buildPaginatedResult(items, total, page, limit));
  })
);

router.get(
  '/asset/:assetId/history',
  asyncHandler(async (req, res) => {
    const canSeeAll = isAdminOrSuper(req.user!) || req.user!.roleName === 'SUPERVISOR';
    if (!canSeeAll) {
      // Employees only see their own assignment history on that asset
      const ownRows = await prisma.assetAssignment.findMany({
        where: { assetId: req.params.assetId, employeeId: req.user!.id },
        orderBy: { deployedAt: 'desc' },
        include: {
          asset: { select: { id: true, assetCode: true, name: true } },
          employee: { select: { id: true, fullName: true, employeeId: true } },
          request: { select: { referenceNumber: true, type: true } },
        },
      });
      res.json({
        history: ownRows.map((r) => ({ ...r, duration: calculateDuration(r.deployedAt, r.returnedAt) })),
      });
      return;
    }

    const rows = await prisma.assetAssignment.findMany({
      where: { assetId: req.params.assetId },
      orderBy: { deployedAt: 'desc' },
      include: {
        asset: { select: { id: true, assetCode: true, name: true } },
        employee: {
          select: {
            id: true,
            fullName: true,
            employeeId: true,
            department: { select: { name: true } },
          },
        },
        assignedBy: { select: { id: true, fullName: true } },
        approvedBy: { select: { id: true, fullName: true } },
        request: { select: { id: true, referenceNumber: true, type: true } },
      },
    });

    res.json({
      history: rows.map((r) => ({ ...r, duration: calculateDuration(r.deployedAt, r.returnedAt) })),
    });
  })
);

export default router;
