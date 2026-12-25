import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../db/prisma';
import { asyncHandler } from '../../middleware/errorHandler';
import { isSetupCompleted, setAuthCookies } from '../../middleware/auth';
import { logoUpload } from '../../middleware/upload';
import { generateToken, hashPassword, hashToken } from '../../utils/crypto';
import { AppError } from '../../utils/errors';
import { seedDefaultCategories, seedSystemCatalog } from '../../db/seedCatalog';
import { invalidateSettingsCache, updateSettings } from '../system/settingsService';
import { logAudit } from '../audit/auditService';

const router = Router();

const completeSetupSchema = z
  .object({
    // Step 1: Organization
    organizationName: z.string().trim().min(2, 'Organization name is required').max(120),
    organizationShortName: z.string().trim().min(1, 'Short name is required').max(30),
    organizationLogoPath: z.string().trim().optional().nullable(),
    contactEmail: z.string().trim().email('Invalid contact email').optional().or(z.literal('')).nullable(),
    timezone: z.string().trim().min(1).default('UTC'),
    dateFormat: z.string().trim().min(1).default('YYYY-MM-DD'),
    timeFormat: z.string().trim().min(1).default('HH:mm'),
    description: z.string().trim().max(500).optional().nullable(),

    // Step 2: Super Admin
    adminFullName: z.string().trim().min(2, 'Full name is required').max(100),
    adminUsername: z
      .string()
      .trim()
      .min(3, 'Username must be at least 3 characters')
      .max(50)
      .regex(/^[a-zA-Z0-9._-]+$/, 'Username can only contain letters, numbers, dots, underscores, and hyphens'),
    adminEmail: z.string().trim().email('Valid email address is required'),
    adminPassword: z.string().min(8, 'Password must be at least 8 characters').max(128),
    adminConfirmPassword: z.string(),

    // Step 3: App Config
    appName: z.string().trim().min(2).max(60).default('AssetFlow'),
    sessionTimeoutMinutes: z.coerce.number().int().min(15).max(10080).default(480),
    maxSessionsPerUser: z.coerce.number().int().min(1).max(20).default(5),
    defaultMonitoringMode: z.enum(['GLOBAL', 'RESTRICTED']).default('RESTRICTED'),
    notifOnRequestEvents: z.boolean().default(true),
    notifOnAssetEvents: z.boolean().default(true),
    notifOnChatMessage: z.boolean().default(true),
    includeDefaultCategories: z.boolean().default(true),
  })
  .refine((data) => data.adminPassword === data.adminConfirmPassword, {
    message: 'Passwords do not match',
    path: ['adminConfirmPassword'],
  });

// Public endpoint: check if first-time setup is required
router.get(
  '/status',
  asyncHandler(async (_req, res) => {
    const org = await prisma.organization.findFirst({
      select: {
        setupCompleted: true,
        name: true,
        shortName: true,
        logoPath: true,
        timezone: true,
        dateFormat: true,
        timeFormat: true,
        description: true,
      },
    });
    const appNameSetting = await prisma.appSetting.findUnique({ where: { key: 'app_name' } });
    let appName = 'AssetFlow';
    if (appNameSetting) {
      try {
        appName = JSON.parse(appNameSetting.value);
      } catch {
        appName = appNameSetting.value;
      }
    }

    res.json({
      setupCompleted: Boolean(org?.setupCompleted),
      appName,
      organization: org?.setupCompleted
        ? {
            name: org.name,
            shortName: org.shortName,
            logoPath: org.logoPath,
            timezone: org.timezone,
            dateFormat: org.dateFormat,
            timeFormat: org.timeFormat,
            description: org.description,
          }
        : null,
    });
  })
);

// Upload logo ONLY before setup is complete
router.post(
  '/logo',
  asyncHandler(async (req, _res, next) => {
    if (await isSetupCompleted()) {
      return next(AppError.forbidden('Setup is already completed. Use Admin Settings to update the logo.'));
    }
    next();
  }),
  logoUpload.single('logo'),
  asyncHandler(async (req, res) => {
    if (!req.file) {
      throw AppError.badRequest('No logo file uploaded.');
    }
    const relativePath = `/uploads/logos/${req.file.filename}`;
    res.json({ logoPath: relativePath });
  })
);

// Complete first-time installation atomically — strictly blocked once completed
router.post(
  '/complete',
  asyncHandler(async (req, res) => {
    if (await isSetupCompleted()) {
      throw AppError.forbidden('AssetFlow has already been initialized. Setup wizard is permanently locked.');
    }

    const data = completeSetupSchema.parse(req.body);
    await seedSystemCatalog();

    const superAdminRole = await prisma.role.findUnique({ where: { name: 'SUPER_ADMIN' } });
    if (!superAdminRole) {
      throw new AppError('System roles failed to initialize', 500, 'SYSTEM_INIT_ERROR');
    }

    const passwordHash = await hashPassword(data.adminPassword);

    const rawSessionToken = generateToken(32);
    const csrfToken = generateToken(24);
    const tokenHash = hashToken(rawSessionToken);
    const expiresAt = new Date(Date.now() + data.sessionTimeoutMinutes * 60_000);

    const result = await prisma.$transaction(async (tx) => {
      // Double-check inside transaction to prevent race conditions
      const existingOrg = await tx.organization.findFirst({ where: { setupCompleted: true } });
      if (existingOrg) {
        throw AppError.forbidden('AssetFlow has already been initialized.');
      }

      const org = await tx.organization.create({
        data: {
          name: data.organizationName,
          shortName: data.organizationShortName,
          logoPath: data.organizationLogoPath || null,
          contactEmail: data.contactEmail || null,
          timezone: data.timezone,
          dateFormat: data.dateFormat,
          timeFormat: data.timeFormat,
          description: data.description || null,
          setupCompleted: true,
          setupCompletedAt: new Date(),
        },
      });

      const user = await tx.user.create({
        data: {
          fullName: data.adminFullName,
          username: data.adminUsername.toLowerCase(),
          email: data.adminEmail.toLowerCase(),
          passwordHash,
          roleId: superAdminRole.id,
          monitoringMode: 'GLOBAL',
          isActive: true,
          lastLoginAt: new Date(),
        },
      });

      const session = await tx.session.create({
        data: {
          userId: user.id,
          tokenHash,
          csrfToken,
          ipAddress: req.ip || null,
          userAgent: (req.headers['user-agent'] || '').slice(0, 500) || null,
          expiresAt,
        },
      });

      return { org, user, session };
    });

    await updateSettings(
      {
        app_name: data.appName,
        session_timeout_minutes: data.sessionTimeoutMinutes,
        max_sessions_per_user: data.maxSessionsPerUser,
        default_supervisor_monitoring_mode: data.defaultMonitoringMode,
        notif_on_request_events: data.notifOnRequestEvents,
        notif_on_asset_events: data.notifOnAssetEvents,
        notif_on_chat_message: data.notifOnChatMessage,
      },
      result.user.id
    );
    invalidateSettingsCache();

    if (data.includeDefaultCategories) {
      await seedDefaultCategories();
    }

    await logAudit({
      actorId: result.user.id,
      action: 'SYSTEM_SETUP_COMPLETED',
      entityType: 'organization',
      entityId: result.org.id,
      summary: `Initial setup completed for organization "${result.org.name}"`,
      req,
    });

    setAuthCookies(res, rawSessionToken, csrfToken, expiresAt);

    res.status(201).json({
      message: 'AssetFlow setup completed successfully.',
      organization: result.org,
      csrfToken,
      user: {
        id: result.user.id,
        fullName: result.user.fullName,
        username: result.user.username,
        email: result.user.email,
        roleName: 'SUPER_ADMIN',
      },
    });
  })
);

export default router;
