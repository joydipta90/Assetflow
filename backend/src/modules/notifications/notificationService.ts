import type { Server as SocketIOServer } from 'socket.io';
import { prisma } from '../../db/prisma';

let ioInstance: SocketIOServer | null = null;

export function setSocketIO(io: SocketIOServer): void {
  ioInstance = io;
}

export function getSocketIO(): SocketIOServer | null {
  return ioInstance;
}

export interface NotificationInput {
  userId: string;
  type: string;
  title: string;
  message: string;
  link?: string;
  entityType?: string;
  entityId?: string;
}

export async function createNotification(input: NotificationInput) {
  const notification = await prisma.notification.create({
    data: {
      userId: input.userId,
      type: input.type,
      title: input.title,
      message: input.message,
      link: input.link ?? null,
      entityType: input.entityType ?? null,
      entityId: input.entityId ?? null,
    },
  });

  if (ioInstance) {
    ioInstance.to(`user:${input.userId}`).emit('notification:new', notification);
  }

  return notification;
}

export async function createBulkNotifications(inputs: NotificationInput[]) {
  const uniqueByUser = new Map<string, NotificationInput>();
  for (const item of inputs) {
    uniqueByUser.set(`${item.userId}:${item.type}:${item.entityId ?? ''}`, item);
  }
  const results = [];
  for (const item of uniqueByUser.values()) {
    results.push(await createNotification(item));
  }
  return results;
}

export async function notifyAdmins(
  input: Omit<NotificationInput, 'userId'>,
  excludeUserId?: string
) {
  const admins = await prisma.user.findMany({
    where: {
      isActive: true,
      role: { name: { in: ['SUPER_ADMIN', 'ADMIN'] } },
      ...(excludeUserId ? { id: { not: excludeUserId } } : {}),
    },
    select: { id: true },
  });
  await createBulkNotifications(admins.map((a) => ({ ...input, userId: a.id })));
}
