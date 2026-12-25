import { Request } from 'express';
import { prisma } from '../../db/prisma';

export interface AuditInput {
  actorId?: string | null;
  action: string;
  entityType: string;
  entityId?: string | null;
  summary: string;
  changes?: Record<string, unknown> | null;
  req?: Request;
}

export async function logAudit(input: AuditInput): Promise<void> {
  try {
    const ipAddress = input.req
      ? (input.req.headers['x-forwarded-for'] as string)?.split(',')[0]?.trim() || input.req.ip || null
      : null;
    const userAgent = input.req ? (input.req.headers['user-agent'] || '').slice(0, 500) || null : null;

    await prisma.auditLog.create({
      data: {
        actorId: input.actorId ?? input.req?.user?.id ?? null,
        action: input.action,
        entityType: input.entityType,
        entityId: input.entityId ?? null,
        summary: input.summary,
        changesJson: input.changes ? JSON.stringify(input.changes) : null,
        ipAddress,
        userAgent,
      },
    });
  } catch (err) {
    // Audit logging must not crash business logic
    console.error('[AuditLog] Failed to persist audit entry:', err);
  }
}
