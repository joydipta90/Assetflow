import 'express';

export interface AuthUser {
  id: string;
  fullName: string;
  username: string;
  email: string;
  employeeId: string | null;
  roleId: string;
  roleName: 'SUPER_ADMIN' | 'ADMIN' | 'SUPERVISOR' | 'EMPLOYEE';
  roleDisplayName: string;
  departmentId: string | null;
  teamId: string | null;
  supervisorId: string | null;
  jobTitle: string | null;
  phone: string | null;
  avatarPath: string | null;
  monitoringMode: 'GLOBAL' | 'RESTRICTED' | 'DISABLED';
  themePreference: string;
  isActive: boolean;
  permissions: string[];
  scopeTeamIds: string[];
  scopeDepartmentIds: string[];
}

export interface AuthSession {
  id: string;
  csrfToken: string;
  expiresAt: Date;
}

declare global {
  namespace Express {
    interface Request {
      user?: AuthUser;
      sessionRecord?: AuthSession;
    }
  }
}
