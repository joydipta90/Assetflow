import { Request, Response, NextFunction } from 'express';
import { prisma } from '../db/prisma';
import { hashToken, safeEqual } from '../utils/crypto';
import { AppError } from '../utils/errors';
import {
  CSRF_COOKIE_NAME,
  CSRF_HEADER_NAME,
  SESSION_COOKIE_NAME,
  env,
} from '../config/env';
import type { AuthUser } from '../types/express';
import { getSetting } from '../modules/system/settingsService';

export async function loadAuthUserById(userId: string): Promise<AuthUser | null> {
  const user = await prisma.user.findUnique({
    where: { id: userId },
    include: {
      role: {
        include: {
          rolePermissions: {
            include: { permission: true },
          },
        },
      },
      permissionOverrides: {
        include: { permission: true },
      },
      supervisorScopes: {
        where: { isActive: true },
      },
    },
  });

  if (!user || !user.isActive) return null;

  const permSet = new Set<string>(user.role.rolePermissions.map((rp) => rp.permission.key));

  // Super Admin always retains all permissions
  if (user.role.name !== 'SUPER_ADMIN') {
    for (const ov of user.permissionOverrides) {
      if (ov.granted) permSet.add(ov.permission.key);
      else permSet.delete(ov.permission.key);
    }
  }

  const scopeTeamIds = user.supervisorScopes
    .filter((s) => s.teamId !== null)
    .map((s) => s.teamId as string);
  const scopeDepartmentIds = user.supervisorScopes
    .filter((s) => s.departmentId !== null)
    .map((s) => s.departmentId as string);

  return {
    id: user.id,
    fullName: user.fullName,
    username: user.username,
    email: user.email,
    employeeId: user.employeeId,
    roleId: user.roleId,
    roleName: user.role.name as AuthUser['roleName'],
    roleDisplayName: user.role.displayName,
    departmentId: user.departmentId,
    teamId: user.teamId,
    supervisorId: user.supervisorId,
    jobTitle: user.jobTitle,
    phone: user.phone,
    avatarPath: user.avatarPath,
    monitoringMode: (user.monitoringMode as AuthUser['monitoringMode']) || 'RESTRICTED',
    themePreference: user.themePreference || 'system',
    isActive: user.isActive,
    permissions: Array.from(permSet),
    scopeTeamIds,
    scopeDepartmentIds,
  };
}

export async function validateSessionToken(rawToken: string): Promise<{
  user: AuthUser;
  session: { id: string; csrfToken: string; expiresAt: Date };
} | null> {
  if (!rawToken) return null;
  const tokenHash = hashToken(rawToken);
  const session = await prisma.session.findUnique({
    where: { tokenHash },
  });
  if (!session) return null;

  if (session.expiresAt.getTime() <= Date.now()) {
    await prisma.session.delete({ where: { id: session.id } }).catch(() => {});
    return null;
  }

  const user = await loadAuthUserById(session.userId);
  if (!user) {
    await prisma.session.delete({ where: { id: session.id } }).catch(() => {});
    return null;
  }

  // Rolling idle refresh if more than 1 minute old
  if (Date.now() - session.lastActiveAt.getTime() > 60_000) {
    const timeoutMinutes = await getSetting<number>('session_timeout_minutes', 480);
    const nextExpiry = new Date(Date.now() + timeoutMinutes * 60_000);
    await prisma.session
      .update({
        where: { id: session.id },
        data: { lastActiveAt: new Date(), expiresAt: nextExpiry },
      })
      .catch(() => {});
  }

  return {
    user,
    session: {
      id: session.id,
      csrfToken: session.csrfToken,
      expiresAt: session.expiresAt,
    },
  };
}

export function setAuthCookies(res: Response, rawToken: string, csrfToken: string, expiresAt: Date): void {
  const maxAge = Math.max(0, expiresAt.getTime() - Date.now());
  res.cookie(SESSION_COOKIE_NAME, rawToken, {
    httpOnly: true,
    secure: env.cookieSecure,
    sameSite: 'lax',
    path: '/',
    maxAge,
    expires: expiresAt,
  });
  // CSRF cookie is readable by frontend JS for double-submit header
  res.cookie(CSRF_COOKIE_NAME, csrfToken, {
    httpOnly: false,
    secure: env.cookieSecure,
    sameSite: 'lax',
    path: '/',
    maxAge,
    expires: expiresAt,
  });
}

export function clearAuthCookies(res: Response): void {
  res.clearCookie(SESSION_COOKIE_NAME, { path: '/' });
  res.clearCookie(CSRF_COOKIE_NAME, { path: '/' });
}

export async function validateBearerAccessToken(rawToken: string): Promise<{
  user: AuthUser;
  session: { id: string; csrfToken: string; expiresAt: Date };
} | null> {
  if (!rawToken) return null;
  const tokenHash = hashToken(rawToken);
  const session = await prisma.session.findUnique({
    where: { tokenHash },
  });
  if (!session || session.authType !== 'EXTENSION') return null;

  if (session.expiresAt.getTime() <= Date.now()) {
    return null;
  }

  const user = await loadAuthUserById(session.userId);
  if (!user) {
    await prisma.session.delete({ where: { id: session.id } }).catch(() => {});
    return null;
  }

  if (Date.now() - session.lastActiveAt.getTime() > 60_000) {
    await prisma.session
      .update({
        where: { id: session.id },
        data: { lastActiveAt: new Date() },
      })
      .catch(() => {});
  }

  return {
    user,
    session: {
      id: session.id,
      csrfToken: session.csrfToken,
      expiresAt: session.expiresAt,
    },
  };
}

export async function attachSession(req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    // 1. Check Authorization: Bearer <token> (browser extension / API tokens)
    const authHeader = req.headers.authorization;
    if (typeof authHeader === 'string' && authHeader.startsWith('Bearer ')) {
      const bearer = authHeader.slice(7).trim();
      if (bearer.length > 0) {
        const result = await validateBearerAccessToken(bearer);
        if (result) {
          req.user = result.user;
          req.sessionRecord = result.session;
          (req as Request & { authViaBearer?: boolean }).authViaBearer = true;
        }
      }
      return next();
    }

    // 2. Fallback to httpOnly session cookie (web portal)
    const token = req.cookies?.[SESSION_COOKIE_NAME];
    if (typeof token === 'string' && token.length > 0) {
      const result = await validateSessionToken(token);
      if (result) {
        req.user = result.user;
        req.sessionRecord = result.session;
      }
    }
    next();
  } catch (err) {
    next(err);
  }
}

export function requireAuth(req: Request, _res: Response, next: NextFunction): void {
  if (!req.user || !req.sessionRecord) {
    return next(AppError.unauthorized('Authentication required. Please sign in.'));
  }
  next();
}

export function verifyCsrf(req: Request, _res: Response, next: NextFunction): void {
  const safeMethods = new Set(['GET', 'HEAD', 'OPTIONS']);
  if (safeMethods.has(req.method)) return next();

  // Bearer token auth is immune to ambient-cookie CSRF
  if ((req as Request & { authViaBearer?: boolean }).authViaBearer) return next();

  // Only enforce CSRF token match when authenticated with session cookie
  if (!req.sessionRecord) return next();

  const headerToken = req.headers[CSRF_HEADER_NAME];
  const provided = Array.isArray(headerToken) ? headerToken[0] : headerToken;
  if (!provided || !safeEqual(provided, req.sessionRecord.csrfToken)) {
    return next(AppError.forbidden('Invalid or missing CSRF token. Please refresh and try again.'));
  }
  next();
}

export function requireRole(...roles: AuthUser['roleName'][]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) return next(AppError.unauthorized());
    if (!roles.includes(req.user.roleName)) {
      return next(AppError.forbidden('Insufficient role privileges for this action.'));
    }
    next();
  };
}

export function requirePermission(...permissions: string[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) return next(AppError.unauthorized());
    if (req.user.roleName === 'SUPER_ADMIN') return next();
    const hasAll = permissions.every((p) => req.user!.permissions.includes(p));
    if (!hasAll) {
      return next(AppError.forbidden(`Missing required permission: ${permissions.join(', ')}`));
    }
    next();
  };
}

export function requireAnyPermission(...permissions: string[]) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    if (!req.user) return next(AppError.unauthorized());
    if (req.user.roleName === 'SUPER_ADMIN') return next();
    const hasAny = permissions.some((p) => req.user!.permissions.includes(p));
    if (!hasAny) {
      return next(AppError.forbidden('You do not have permission to access this resource.'));
    }
    next();
  };
}

export async function isSetupCompleted(): Promise<boolean> {
  const org = await prisma.organization.findFirst({ select: { setupCompleted: true } });
  return Boolean(org?.setupCompleted);
}

export async function requireSetupComplete(_req: Request, _res: Response, next: NextFunction): Promise<void> {
  try {
    const completed = await isSetupCompleted();
    if (!completed) {
      return next(new AppError('Application setup is not completed yet.', 428, 'SETUP_REQUIRED'));
    }
    next();
  } catch (err) {
    next(err);
  }
}

export function hasPermission(user: AuthUser, permission: string): boolean {
  if (user.roleName === 'SUPER_ADMIN') return true;
  return user.permissions.includes(permission);
}
