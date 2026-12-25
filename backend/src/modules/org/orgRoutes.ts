import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../db/prisma';
import { asyncHandler } from '../../middleware/errorHandler';
import { requireAuth, requirePermission, requireSetupComplete } from '../../middleware/auth';
import { logoUpload } from '../../middleware/upload';
import { AppError } from '../../utils/errors';
import { logAudit } from '../audit/auditService';

const router = Router();

router.use(requireSetupComplete, requireAuth);

const updateOrgSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  shortName: z.string().trim().min(1).max(30).optional(),
  contactEmail: z.string().trim().email().optional().or(z.literal('')).nullable(),
  timezone: z.string().trim().min(1).optional(),
  dateFormat: z.string().trim().min(1).optional(),
  timeFormat: z.string().trim().min(1).optional(),
  description: z.string().trim().max(500).optional().nullable(),
});

const departmentSchema = z.object({
  name: z.string().trim().min(2).max(100),
  code: z.string().trim().max(20).optional().nullable(),
  description: z.string().trim().max(300).optional().nullable(),
  isActive: z.boolean().optional(),
});

const teamSchema = z.object({
  name: z.string().trim().min(2).max(100),
  code: z.string().trim().max(20).optional().nullable(),
  departmentId: z.string().optional().nullable(),
  description: z.string().trim().max(300).optional().nullable(),
  isActive: z.boolean().optional(),
});

const locationSchema = z.object({
  name: z.string().trim().min(2).max(100),
  building: z.string().trim().max(100).optional().nullable(),
  floor: z.string().trim().max(40).optional().nullable(),
  address: z.string().trim().max(300).optional().nullable(),
  isActive: z.boolean().optional(),
});

// ---- Organization Info ----
router.get(
  '/',
  asyncHandler(async (_req, res) => {
    const org = await prisma.organization.findFirst();
    res.json({ organization: org });
  })
);

router.patch(
  '/',
  requirePermission('org.settings'),
  asyncHandler(async (req, res) => {
    const data = updateOrgSchema.parse(req.body);
    const org = await prisma.organization.findFirst();
    if (!org) throw AppError.notFound('Organization not initialized.');

    const updated = await prisma.organization.update({
      where: { id: org.id },
      data: {
        ...data,
        contactEmail: data.contactEmail === '' ? null : data.contactEmail,
      },
    });

    await logAudit({
      action: 'ORG_SETTINGS_UPDATED',
      entityType: 'organization',
      entityId: org.id,
      summary: `Organization settings updated for "${updated.name}"`,
      changes: data,
      req,
    });

    res.json({ organization: updated });
  })
);

router.post(
  '/logo',
  requirePermission('org.settings'),
  logoUpload.single('logo'),
  asyncHandler(async (req, res) => {
    if (!req.file) throw AppError.badRequest('No logo image uploaded.');
    const org = await prisma.organization.findFirst();
    if (!org) throw AppError.notFound('Organization not initialized.');

    const logoPath = `/uploads/logos/${req.file.filename}`;
    const updated = await prisma.organization.update({
      where: { id: org.id },
      data: { logoPath },
    });

    await logAudit({
      action: 'ORG_LOGO_UPDATED',
      entityType: 'organization',
      entityId: org.id,
      summary: 'Organization logo updated',
      req,
    });

    res.json({ organization: updated, logoPath });
  })
);

// ---- Departments ----
router.get(
  '/departments',
  asyncHandler(async (_req, res) => {
    const departments = await prisma.department.findMany({
      orderBy: { name: 'asc' },
      include: {
        _count: { select: { users: true, teams: true, assets: true } },
      },
    });
    res.json({ departments });
  })
);

router.post(
  '/departments',
  requirePermission('org.manage'),
  asyncHandler(async (req, res) => {
    const data = departmentSchema.parse(req.body);
    const department = await prisma.department.create({
      data: {
        name: data.name,
        code: data.code || null,
        description: data.description || null,
        isActive: data.isActive ?? true,
      },
    });
    await logAudit({
      action: 'DEPARTMENT_CREATED',
      entityType: 'department',
      entityId: department.id,
      summary: `Created department "${department.name}"`,
      req,
    });
    res.status(201).json({ department });
  })
);

router.patch(
  '/departments/:id',
  requirePermission('org.manage'),
  asyncHandler(async (req, res) => {
    const data = departmentSchema.partial().parse(req.body);
    const department = await prisma.department.update({
      where: { id: req.params.id },
      data,
    });
    await logAudit({
      action: 'DEPARTMENT_UPDATED',
      entityType: 'department',
      entityId: department.id,
      summary: `Updated department "${department.name}"`,
      changes: data,
      req,
    });
    res.json({ department });
  })
);

router.delete(
  '/departments/:id',
  requirePermission('org.manage'),
  asyncHandler(async (req, res) => {
    const dept = await prisma.department.findUnique({ where: { id: req.params.id } });
    if (!dept) throw AppError.notFound('Department not found.');
    await prisma.department.delete({ where: { id: dept.id } });
    await logAudit({
      action: 'DEPARTMENT_DELETED',
      entityType: 'department',
      entityId: dept.id,
      summary: `Deleted department "${dept.name}"`,
      req,
    });
    res.json({ message: 'Department deleted.' });
  })
);

// ---- Teams / Groups ----
router.get(
  '/teams',
  asyncHandler(async (req, res) => {
    const departmentId = typeof req.query.departmentId === 'string' ? req.query.departmentId : undefined;
    const teams = await prisma.team.findMany({
      where: departmentId ? { departmentId } : undefined,
      orderBy: { name: 'asc' },
      include: {
        department: { select: { id: true, name: true } },
        _count: { select: { users: true, supervisorScopes: true } },
      },
    });
    res.json({ teams });
  })
);

router.post(
  '/teams',
  requirePermission('org.manage'),
  asyncHandler(async (req, res) => {
    const data = teamSchema.parse(req.body);
    const team = await prisma.team.create({
      data: {
        name: data.name,
        code: data.code || null,
        departmentId: data.departmentId || null,
        description: data.description || null,
        isActive: data.isActive ?? true,
      },
      include: { department: { select: { id: true, name: true } } },
    });
    await logAudit({
      action: 'TEAM_CREATED',
      entityType: 'team',
      entityId: team.id,
      summary: `Created team "${team.name}"`,
      req,
    });
    res.status(201).json({ team });
  })
);

router.patch(
  '/teams/:id',
  requirePermission('org.manage'),
  asyncHandler(async (req, res) => {
    const data = teamSchema.partial().parse(req.body);
    const team = await prisma.team.update({
      where: { id: req.params.id },
      data,
      include: { department: { select: { id: true, name: true } } },
    });
    await logAudit({
      action: 'TEAM_UPDATED',
      entityType: 'team',
      entityId: team.id,
      summary: `Updated team "${team.name}"`,
      changes: data,
      req,
    });
    res.json({ team });
  })
);

router.delete(
  '/teams/:id',
  requirePermission('org.manage'),
  asyncHandler(async (req, res) => {
    const team = await prisma.team.findUnique({ where: { id: req.params.id } });
    if (!team) throw AppError.notFound('Team not found.');
    await prisma.team.delete({ where: { id: team.id } });
    await logAudit({
      action: 'TEAM_DELETED',
      entityType: 'team',
      entityId: team.id,
      summary: `Deleted team "${team.name}"`,
      req,
    });
    res.json({ message: 'Team deleted.' });
  })
);

// ---- Locations ----
router.get(
  '/locations',
  asyncHandler(async (_req, res) => {
    const locations = await prisma.location.findMany({
      orderBy: { name: 'asc' },
      include: { _count: { select: { assets: true } } },
    });
    res.json({ locations });
  })
);

router.post(
  '/locations',
  requirePermission('org.manage'),
  asyncHandler(async (req, res) => {
    const data = locationSchema.parse(req.body);
    const location = await prisma.location.create({
      data: {
        name: data.name,
        building: data.building || null,
        floor: data.floor || null,
        address: data.address || null,
        isActive: data.isActive ?? true,
      },
    });
    await logAudit({
      action: 'LOCATION_CREATED',
      entityType: 'location',
      entityId: location.id,
      summary: `Created location "${location.name}"`,
      req,
    });
    res.status(201).json({ location });
  })
);

router.patch(
  '/locations/:id',
  requirePermission('org.manage'),
  asyncHandler(async (req, res) => {
    const data = locationSchema.partial().parse(req.body);
    const location = await prisma.location.update({
      where: { id: req.params.id },
      data,
    });
    await logAudit({
      action: 'LOCATION_UPDATED',
      entityType: 'location',
      entityId: location.id,
      summary: `Updated location "${location.name}"`,
      changes: data,
      req,
    });
    res.json({ location });
  })
);

router.delete(
  '/locations/:id',
  requirePermission('org.manage'),
  asyncHandler(async (req, res) => {
    const location = await prisma.location.findUnique({ where: { id: req.params.id } });
    if (!location) throw AppError.notFound('Location not found.');
    await prisma.location.delete({ where: { id: location.id } });
    await logAudit({
      action: 'LOCATION_DELETED',
      entityType: 'location',
      entityId: location.id,
      summary: `Deleted location "${location.name}"`,
      req,
    });
    res.json({ message: 'Location deleted.' });
  })
);

export default router;
