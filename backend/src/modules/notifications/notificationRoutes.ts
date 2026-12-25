import { Router } from 'express';
import { prisma } from '../../db/prisma';
import { asyncHandler } from '../../middleware/errorHandler';
import { requireAuth, requireSetupComplete } from '../../middleware/auth';
import { buildPaginatedResult, parsePagination } from '../../utils/pagination';
import { AppError } from '../../utils/errors';

const router = Router();
router.use(requireSetupComplete, requireAuth);

router.get(
  '/',
  asyncHandler(async (req, res) => {
    const { page, limit, skip } = parsePagination(req.query, 25);
    const unreadOnly = req.query.unreadOnly === 'true';

    const where = {
      userId: req.user!.id,
      ...(unreadOnly ? { isRead: false } : {}),
    };

    const [items, total, unreadCount] = await Promise.all([
      prisma.notification.findMany({
        where,
        orderBy: { createdAt: 'desc' },
        skip,
        take: limit,
      }),
      prisma.notification.count({ where }),
      prisma.notification.count({ where: { userId: req.user!.id, isRead: false } }),
    ]);

    res.json({ ...buildPaginatedResult(items, total, page, limit), unreadCount });
  })
);

router.patch(
  '/:id/read',
  asyncHandler(async (req, res) => {
    const existing = await prisma.notification.findUnique({ where: { id: req.params.id } });
    if (!existing || existing.userId !== req.user!.id) {
      throw AppError.notFound('Notification not found.');
    }
    const notification = await prisma.notification.update({
      where: { id: existing.id },
      data: { isRead: true, readAt: new Date() },
    });
    res.json({ notification });
  })
);

router.post(
  '/read-all',
  asyncHandler(async (req, res) => {
    await prisma.notification.updateMany({
      where: { userId: req.user!.id, isRead: false },
      data: { isRead: true, readAt: new Date() },
    });
    res.json({ message: 'All notifications marked as read.' });
  })
);

router.delete(
  '/:id',
  asyncHandler(async (req, res) => {
    const existing = await prisma.notification.findUnique({ where: { id: req.params.id } });
    if (!existing || existing.userId !== req.user!.id) {
      throw AppError.notFound('Notification not found.');
    }
    await prisma.notification.delete({ where: { id: existing.id } });
    res.json({ message: 'Notification deleted.' });
  })
);

export default router;
