import { Router } from 'express';
import { Prisma } from '@prisma/client';
import { prisma } from '../../db/prisma';
import { asyncHandler } from '../../middleware/errorHandler';
import { requireAuth, requirePermission, requireSetupComplete } from '../../middleware/auth';
import { buildPaginatedResult, parsePagination } from '../../utils/pagination';

const router = Router();
router.use(requireSetupComplete, requireAuth, requirePermission('audit.view'));

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const { page, limit, skip, search } = parsePagination(req.query, 30);
    const where: Prisma.AuditLogWhereInput = {};

    if (typeof req.query.action === 'string' && req.query.action) {
      where.action = req.query.action;
    }
    if (typeof req.query.entityType === 'string' && req.query.entityType) {
      where.entityType = req.query.entityType;
    }
    if (typeof req.query.actorId === 'string' && req.query.actorId) {
      where.actorId = req.query.actorId;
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
        { summary: { contains: search } },
        { action: { contains: search } },
        { entityType: { contains: search } },
        { actor: { fullName: { contains: search } } },
        { actor: { username: { contains: search } } },
      ];
    }

    const [items, total, actions] = await Promise.all([
      prisma.auditLog.findMany({
        where,
        include: {
          actor: {
            select: {
              id: true,
              fullName: true,
              username: true,
              role: { select: { name: true, displayName: true } },
            },
          },
        },
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      prisma.auditLog.count({ where }),
      prisma.auditLog.findMany({
        distinct: ['action'],
        select: { action: true },
        orderBy: { action: 'asc' },
      }),
    ]);

    res.json({
      ...buildPaginatedResult(items, total, page, limit),
      availableActions: actions.map((a) => a.action),
    });
  })
);

export default router;
