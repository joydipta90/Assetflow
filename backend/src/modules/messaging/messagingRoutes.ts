import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../db/prisma';
import { asyncHandler } from '../../middleware/errorHandler';
import { requireAuth, requireSetupComplete } from '../../middleware/auth';
import { messageFileUpload } from '../../middleware/upload';
import { AppError } from '../../utils/errors';
import { canUsersMessage } from '../../services/scopeService';
import { getMessagingPolicy, getSetting } from '../system/settingsService';
import { createNotification, getSocketIO } from '../notifications/notificationService';
import fs from 'fs';

const router = Router();
router.use(requireSetupComplete, requireAuth);

const directConversationSchema = z.object({
  recipientId: z.string().min(1),
});

const groupConversationSchema = z.object({
  title: z.string().trim().min(2).max(80),
  memberIds: z.array(z.string().min(1)).min(2, 'Select at least 2 other members'),
});

const sendMessageSchema = z.object({
  content: z.string().trim().min(1, 'Message cannot be empty').max(4000),
});

// Active messaging policy visible to UI
router.get(
  '/policy',
  asyncHandler(async (_req, res) => {
    const policy = await getMessagingPolicy();
    res.json({ policy });
  })
);

// List users current user is permitted to message
router.get(
  '/contacts',
  asyncHandler(async (req, res) => {
    const users = await prisma.user.findMany({
      where: { isActive: true, id: { not: req.user!.id } },
      include: {
        role: { select: { name: true, displayName: true } },
        department: { select: { id: true, name: true } },
        team: { select: { id: true, name: true } },
      },
      orderBy: { fullName: 'asc' },
    });

    const allowed = [];
    for (const u of users) {
      const check = await canUsersMessage(req.user!, u.id);
      if (check.allowed) {
        allowed.push({
          id: u.id,
          fullName: u.fullName,
          username: u.username,
          jobTitle: u.jobTitle,
          avatarPath: u.avatarPath,
          role: u.role,
          department: u.department,
          team: u.team,
        });
      }
    }

    res.json({ contacts: allowed });
  })
);

// List my conversations with last message & unread count
router.get(
  '/conversations',
  asyncHandler(async (req, res) => {
    const memberships = await prisma.conversationMember.findMany({
      where: { userId: req.user!.id, conversation: { isActive: true } },
      include: {
        conversation: {
          include: {
            members: {
              include: {
                user: {
                  select: {
                    id: true,
                    fullName: true,
                    username: true,
                    avatarPath: true,
                    jobTitle: true,
                    role: { select: { name: true, displayName: true } },
                  },
                },
              },
            },
            messages: {
              where: { isDeleted: false },
              orderBy: { createdAt: 'desc' },
              take: 1,
              include: { sender: { select: { id: true, fullName: true } } },
            },
          },
        },
      },
      orderBy: { conversation: { lastMessageAt: 'desc' } },
    });

    const conversations = [];
    for (const m of memberships) {
      const unreadCount = await prisma.message.count({
        where: {
          conversationId: m.conversationId,
          senderId: { not: req.user!.id },
          isDeleted: false,
          ...(m.lastReadAt ? { createdAt: { gt: m.lastReadAt } } : {}),
        },
      });
      conversations.push({
        ...m.conversation,
        lastMessage: m.conversation.messages[0] || null,
        unreadCount,
        myLastReadAt: m.lastReadAt,
      });
    }

    res.json({ conversations });
  })
);

// Unread total counter
router.get(
  '/unread-count',
  asyncHandler(async (req, res) => {
    const memberships = await prisma.conversationMember.findMany({
      where: { userId: req.user!.id, conversation: { isActive: true } },
      select: { conversationId: true, lastReadAt: true },
    });
    let total = 0;
    for (const m of memberships) {
      total += await prisma.message.count({
        where: {
          conversationId: m.conversationId,
          senderId: { not: req.user!.id },
          isDeleted: false,
          ...(m.lastReadAt ? { createdAt: { gt: m.lastReadAt } } : {}),
        },
      });
    }
    res.json({ unreadCount: total });
  })
);

// Start or retrieve direct conversation (policy strictly enforced!)
router.post(
  '/conversations/direct',
  asyncHandler(async (req, res) => {
    const { recipientId } = directConversationSchema.parse(req.body);
    const check = await canUsersMessage(req.user!, recipientId);
    if (!check.allowed) {
      throw AppError.forbidden(check.reason || 'You are not permitted to message this user.');
    }

    // Look for existing direct conversation between these two users
    const existing = await prisma.conversation.findFirst({
      where: {
        type: 'DIRECT',
        isActive: true,
        AND: [
          { members: { some: { userId: req.user!.id } } },
          { members: { some: { userId: recipientId } } },
        ],
      },
      include: {
        members: {
          include: {
            user: {
              select: {
                id: true,
                fullName: true,
                username: true,
                avatarPath: true,
                jobTitle: true,
                role: { select: { name: true, displayName: true } },
              },
            },
          },
        },
      },
    });

    if (existing) {
      res.json({ conversation: existing });
      return;
    }

    const conversation = await prisma.conversation.create({
      data: {
        type: 'DIRECT',
        createdById: req.user!.id,
        lastMessageAt: new Date(),
        members: {
          create: [
            { userId: req.user!.id, role: 'OWNER', lastReadAt: new Date() },
            { userId: recipientId, role: 'MEMBER' },
          ],
        },
      },
      include: {
        members: {
          include: {
            user: {
              select: {
                id: true,
                fullName: true,
                username: true,
                avatarPath: true,
                jobTitle: true,
                role: { select: { name: true, displayName: true } },
              },
            },
          },
        },
      },
    });

    res.status(201).json({ conversation });
  })
);

// Start group conversation (policy enforced!)
router.post(
  '/conversations/group',
  asyncHandler(async (req, res) => {
    const policy = await getMessagingPolicy();
    if (!policy.groupConversations && req.user!.roleName !== 'SUPER_ADMIN' && req.user!.roleName !== 'ADMIN') {
      throw AppError.forbidden('Group conversations are disabled by policy.');
    }

    const { title, memberIds } = groupConversationSchema.parse(req.body);
    const uniqueOthers = Array.from(new Set(memberIds.filter((id) => id !== req.user!.id)));

    for (const memberId of uniqueOthers) {
      const check = await canUsersMessage(req.user!, memberId);
      if (!check.allowed) {
        throw AppError.forbidden(`Cannot add user to group: ${check.reason}`);
      }
    }

    const conversation = await prisma.conversation.create({
      data: {
        type: 'GROUP',
        title,
        createdById: req.user!.id,
        lastMessageAt: new Date(),
        members: {
          create: [
            { userId: req.user!.id, role: 'OWNER', lastReadAt: new Date() },
            ...uniqueOthers.map((id) => ({ userId: id, role: 'MEMBER' })),
          ],
        },
      },
      include: {
        members: {
          include: {
            user: {
              select: {
                id: true,
                fullName: true,
                username: true,
                avatarPath: true,
                jobTitle: true,
                role: { select: { name: true, displayName: true } },
              },
            },
          },
        },
      },
    });

    res.status(201).json({ conversation });
  })
);

// Get messages inside a conversation (strict membership check!)
router.get(
  '/conversations/:id/messages',
  asyncHandler(async (req, res) => {
    const member = await prisma.conversationMember.findUnique({
      where: { conversationId_userId: { conversationId: req.params.id, userId: req.user!.id } },
    });
    if (!member) {
      throw AppError.forbidden('You do not have access to this conversation.');
    }

    const search = typeof req.query.search === 'string' && req.query.search.trim() ? req.query.search.trim() : undefined;
    const limit = Math.min(100, Math.max(10, Number(req.query.limit) || 60));

    const messages = await prisma.message.findMany({
      where: {
        conversationId: req.params.id,
        isDeleted: false,
        ...(search ? { content: { contains: search } } : {}),
      },
      include: {
        sender: {
          select: {
            id: true,
            fullName: true,
            username: true,
            avatarPath: true,
            role: { select: { name: true, displayName: true } },
          },
        },
      },
      orderBy: { createdAt: 'asc' },
      take: limit,
    });

    // Update read cursor
    await prisma.conversationMember.update({
      where: { id: member.id },
      data: { lastReadAt: new Date() },
    });

    res.json({ messages });
  })
);

// Send message (text + optional attachment with policy enforcement)
router.post(
  '/conversations/:id/messages',
  messageFileUpload.single('attachment'),
  asyncHandler(async (req, res) => {
    const convId = req.params.id;
    const member = await prisma.conversationMember.findUnique({
      where: { conversationId_userId: { conversationId: convId, userId: req.user!.id } },
      include: {
        conversation: {
          include: { members: true },
        },
      },
    });
    if (!member) {
      if (req.file) fs.unlink(req.file.path, () => {});
      throw AppError.forbidden('You do not have access to this conversation.');
    }

    const policy = await getMessagingPolicy();

    // Check attachment policy
    if (req.file) {
      if (!policy.attachmentsEnabled) {
        fs.unlink(req.file.path, () => {});
        throw AppError.forbidden('Message attachments are currently disabled by policy.');
      }
      const maxBytes = policy.maxAttachmentMb * 1024 * 1024;
      if (req.file.size > maxBytes) {
        fs.unlink(req.file.path, () => {});
        throw AppError.badRequest(`Attachment exceeds policy limit of ${policy.maxAttachmentMb} MB.`);
      }
    }

    // For direct conversations, re-verify policy dynamically in case admin tightened permissions!
    if (member.conversation.type === 'DIRECT') {
      const other = member.conversation.members.find((m) => m.userId !== req.user!.id);
      if (other) {
        const check = await canUsersMessage(req.user!, other.userId);
        if (!check.allowed) {
          if (req.file) fs.unlink(req.file.path, () => {});
          throw AppError.forbidden(check.reason || 'Messaging is currently disabled between these users.');
        }
      }
    }

    const rawContent = typeof req.body.content === 'string' && req.body.content.trim().length > 0
      ? req.body.content
      : req.file
      ? `Sent attachment: ${req.file.originalname}`
      : '';
    const { content } = sendMessageSchema.parse({ content: rawContent });

    const message = await prisma.$transaction(async (tx) => {
      const msg = await tx.message.create({
        data: {
          conversationId: convId,
          senderId: req.user!.id,
          content,
          attachmentPath: req.file ? `/uploads/messages/${req.file.filename}` : null,
          attachmentName: req.file ? req.file.originalname : null,
          attachmentMime: req.file ? req.file.mimetype : null,
          attachmentSize: req.file ? req.file.size : null,
        },
        include: {
          sender: {
            select: {
              id: true,
              fullName: true,
              username: true,
              avatarPath: true,
              role: { select: { name: true, displayName: true } },
            },
          },
        },
      });

      await tx.conversation.update({
        where: { id: convId },
        data: { lastMessageAt: msg.createdAt },
      });

      await tx.conversationMember.update({
        where: { id: member.id },
        data: { lastReadAt: new Date() },
      });

      return msg;
    });

    const io = getSocketIO();
    if (io) {
      io.to(`conversation:${convId}`).emit('message:new', message);
      // Also notify each member's personal room for sidebar refresh
      for (const m of member.conversation.members) {
        if (m.userId !== req.user!.id) {
          io.to(`user:${m.userId}`).emit('conversation:updated', { conversationId: convId, message });
        }
      }
    }

    const notifChat = await getSetting<boolean>('notif_on_chat_message', true);
    if (notifChat) {
      for (const m of member.conversation.members) {
        if (m.userId !== req.user!.id) {
          await createNotification({
            userId: m.userId,
            type: 'CHAT_MESSAGE',
            title: `Message from ${req.user!.fullName}`,
            message: content.length > 100 ? `${content.slice(0, 97)}...` : content,
            link: `/messages?c=${convId}`,
            entityType: 'conversation',
            entityId: convId,
          });
        }
      }
    }

    res.status(201).json({ message });
  })
);

// Mark conversation read
router.post(
  '/conversations/:id/read',
  asyncHandler(async (req, res) => {
    const member = await prisma.conversationMember.findUnique({
      where: { conversationId_userId: { conversationId: req.params.id, userId: req.user!.id } },
    });
    if (!member) throw AppError.forbidden('You do not have access to this conversation.');
    await prisma.conversationMember.update({
      where: { id: member.id },
      data: { lastReadAt: new Date() },
    });
    res.json({ message: 'Marked as read.' });
  })
);

export default router;
