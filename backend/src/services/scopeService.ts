import { Prisma } from '@prisma/client';
import type { AuthUser } from '../types/express';
import { prisma } from '../db/prisma';
import { getMessagingPolicy } from '../modules/system/settingsService';

export function isAdminOrSuper(user: AuthUser): boolean {
  return user.roleName === 'SUPER_ADMIN' || user.roleName === 'ADMIN';
}

/**
 * Returns a Prisma `where` clause for Users visible to the given requester
 * under strict backend scope enforcement.
 */
export function buildUserScopeWhere(requester: AuthUser): Prisma.UserWhereInput {
  if (isAdminOrSuper(requester)) return {};

  if (requester.roleName === 'SUPERVISOR') {
    if (requester.monitoringMode === 'DISABLED') {
      return { id: requester.id };
    }
    if (requester.monitoringMode === 'GLOBAL') {
      return {};
    }
    // RESTRICTED: self, direct subordinates, users in authorized teams/departments
    const orConditions: Prisma.UserWhereInput[] = [
      { id: requester.id },
      { supervisorId: requester.id },
    ];
    if (requester.scopeTeamIds.length > 0) {
      orConditions.push({ teamId: { in: requester.scopeTeamIds } });
    }
    if (requester.scopeDepartmentIds.length > 0) {
      orConditions.push({ departmentId: { in: requester.scopeDepartmentIds } });
    }
    return { OR: orConditions };
  }

  // Employees only see themselves
  return { id: requester.id };
}

export async function canSupervisorViewUser(supervisor: AuthUser, targetUserId: string): Promise<boolean> {
  if (isAdminOrSuper(supervisor)) return true;
  if (supervisor.id === targetUserId) return true;
  if (supervisor.roleName !== 'SUPERVISOR') return false;
  if (supervisor.monitoringMode === 'DISABLED') return false;
  if (supervisor.monitoringMode === 'GLOBAL') return true;

  const target = await prisma.user.findUnique({
    where: { id: targetUserId },
    select: { id: true, supervisorId: true, teamId: true, departmentId: true },
  });
  if (!target) return false;
  if (target.supervisorId === supervisor.id) return true;
  if (target.teamId && supervisor.scopeTeamIds.includes(target.teamId)) return true;
  if (target.departmentId && supervisor.scopeDepartmentIds.includes(target.departmentId)) return true;
  return false;
}

/**
 * Returns Prisma where clause for AssetAssignment visibility.
 */
export function buildDeploymentScopeWhere(requester: AuthUser): Prisma.AssetAssignmentWhereInput {
  if (isAdminOrSuper(requester)) return {};

  if (requester.roleName === 'SUPERVISOR') {
    if (requester.monitoringMode === 'DISABLED') {
      return { employeeId: requester.id };
    }
    if (requester.monitoringMode === 'GLOBAL') {
      return {};
    }
    const employeeOr: Prisma.UserWhereInput[] = [
      { id: requester.id },
      { supervisorId: requester.id },
    ];
    if (requester.scopeTeamIds.length > 0) {
      employeeOr.push({ teamId: { in: requester.scopeTeamIds } });
    }
    if (requester.scopeDepartmentIds.length > 0) {
      employeeOr.push({ departmentId: { in: requester.scopeDepartmentIds } });
    }
    return { employee: { OR: employeeOr } };
  }

  return { employeeId: requester.id };
}

/**
 * Checks whether `sender` is allowed to initiate or send a direct message to `recipient`
 * according to live database MessagingPolicy settings.
 */
export async function canUsersMessage(
  sender: AuthUser,
  recipientId: string
): Promise<{ allowed: boolean; reason?: string }> {
  if (sender.id === recipientId) {
    return { allowed: false, reason: 'Cannot start a direct conversation with yourself.' };
  }

  const recipient = await prisma.user.findUnique({
    where: { id: recipientId },
    include: { role: true },
  });

  if (!recipient || !recipient.isActive) {
    return { allowed: false, reason: 'Recipient user does not exist or is inactive.' };
  }

  const policy = await getMessagingPolicy();
  const sRole = sender.roleName;
  const rRole = recipient.role.name;

  // Super Admin can message anyone
  if (sRole === 'SUPER_ADMIN') return { allowed: true };

  // Anyone can reach Super Admin if they can message Admin (or TL/Admin)
  if (rRole === 'SUPER_ADMIN') {
    if (sRole === 'ADMIN') return { allowed: true };
    if (sRole === 'SUPERVISOR') return { allowed: true };
    if (sRole === 'EMPLOYEE') return { allowed: true };
  }

  if (sRole === 'ADMIN') return { allowed: true };

  if (sRole === 'SUPERVISOR') {
    if (rRole === 'ADMIN') {
      return policy.tlToAdmin
        ? { allowed: true }
        : { allowed: false, reason: 'Supervisor-to-Admin messaging is currently disabled.' };
    }
    if (rRole === 'SUPERVISOR') {
      return policy.tlToTl
        ? { allowed: true }
        : { allowed: false, reason: 'Supervisor-to-Supervisor messaging is currently disabled.' };
    }
    if (rRole === 'EMPLOYEE') {
      const inScope = await canSupervisorViewUser(sender, recipient.id);
      return inScope
        ? { allowed: true }
        : { allowed: false, reason: 'You can only message employees within your monitoring scope.' };
    }
  }

  if (sRole === 'EMPLOYEE') {
    if (rRole === 'ADMIN') {
      return policy.userToAdmin
        ? { allowed: true }
        : { allowed: false, reason: 'Employee-to-Admin messaging is currently disabled.' };
    }
    if (rRole === 'SUPERVISOR') {
      if (!policy.userToTl) {
        return { allowed: false, reason: 'Employee-to-Supervisor messaging is currently disabled.' };
      }
      // Check if recipient is sender's assigned supervisor OR monitors sender's scope
      const isDirectSupervisor = sender.supervisorId === recipient.id;
      if (isDirectSupervisor) return { allowed: true };

      const supScopes = await prisma.supervisorScope.findMany({
        where: { supervisorId: recipient.id, isActive: true },
      });
      const inGlobal = recipient.monitoringMode === 'GLOBAL';
      const inTeam = sender.teamId && supScopes.some((s) => s.teamId === sender.teamId);
      const inDept = sender.departmentId && supScopes.some((s) => s.departmentId === sender.departmentId);
      if (inGlobal || inTeam || inDept) return { allowed: true };

      return { allowed: false, reason: 'You can only message your assigned supervisor.' };
    }
    if (rRole === 'EMPLOYEE') {
      return policy.employeeToEmployee
        ? { allowed: true }
        : { allowed: false, reason: 'Employee-to-Employee messaging is disabled by policy.' };
    }
  }

  return { allowed: false, reason: 'Messaging not permitted between these roles.' };
}
