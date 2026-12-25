import { Server as HttpServer } from 'http';
import { Server as SocketIOServer, Socket } from 'socket.io';
import { SESSION_COOKIE_NAME, env } from './config/env';
import { validateBearerAccessToken, validateSessionToken } from './middleware/auth';
import { prisma } from './db/prisma';
import { setSocketIO } from './modules/notifications/notificationService';
import type { AuthUser } from './types/express';

interface AuthenticatedSocket extends Socket {
  data: {
    user: AuthUser;
  };
}

// Track online users (userId -> active socket count)
const onlineUsers = new Map<string, number>();

export function getOnlineUserIds(): string[] {
  return Array.from(onlineUsers.keys());
}

function parseCookieHeader(header?: string): Record<string, string> {
  const out: Record<string, string> = {};
  if (!header) return out;
  for (const pair of header.split(';')) {
    const idx = pair.indexOf('=');
    if (idx > 0) {
      const key = pair.slice(0, idx).trim();
      const rawVal = pair.slice(idx + 1).trim();
      try {
        out[key] = decodeURIComponent(rawVal);
      } catch {
        out[key] = rawVal;
      }
    }
  }
  return out;
}

export function initSocketIO(httpServer: HttpServer): SocketIOServer {
  const io = new SocketIOServer(httpServer, {
    cors: {
      origin: (origin, cb) => {
        if (!origin) return cb(null, true);
        if (
          origin.startsWith('chrome-extension://') ||
          origin.startsWith('moz-extension://') ||
          origin.startsWith('ms-browser-extension://')
        ) {
          return cb(null, true);
        }
        if (!env.isProd || origin === env.appUrl) return cb(null, true);
        return cb(new Error('Origin not allowed'));
      },
      credentials: true,
    },
    transports: ['websocket', 'polling'],
  });

  // Authenticate every Socket.IO connection using Bearer access token OR httpOnly session cookie
  io.use(async (socket, next) => {
    try {
      const handshakeAuthToken = socket.handshake.auth?.token;
      if (typeof handshakeAuthToken === 'string' && handshakeAuthToken.length > 0) {
        const sessionData = await validateBearerAccessToken(handshakeAuthToken);
        if (!sessionData) return next(new Error('Invalid or expired extension token'));
        (socket as AuthenticatedSocket).data.user = sessionData.user;
        return next();
      }

      const cookies = parseCookieHeader(socket.handshake.headers.cookie);
      const token = cookies[SESSION_COOKIE_NAME];
      if (!token) return next(new Error('Authentication required'));

      const sessionData = await validateSessionToken(token);
      if (!sessionData) return next(new Error('Invalid or expired session'));

      (socket as AuthenticatedSocket).data.user = sessionData.user;
      next();
    } catch {
      next(new Error('Socket authentication error'));
    }
  });

  io.on('connection', (rawSocket) => {
    const socket = rawSocket as AuthenticatedSocket;
    const user = socket.data.user;

    socket.join(`user:${user.id}`);

    const prevCount = onlineUsers.get(user.id) || 0;
    onlineUsers.set(user.id, prevCount + 1);
    if (prevCount === 0) {
      io.emit('presence:update', { userId: user.id, online: true });
    }
    socket.emit('presence:list', { userIds: getOnlineUserIds() });

    // Strict conversation room join check — prevents ID manipulation
    socket.on('conversation:join', async (conversationId: string, ack?: (res: { ok: boolean; error?: string }) => void) => {
      if (typeof conversationId !== 'string' || !conversationId) {
        ack?.({ ok: false, error: 'Invalid conversation ID' });
        return;
      }
      const member = await prisma.conversationMember.findUnique({
        where: { conversationId_userId: { conversationId, userId: user.id } },
      });
      if (!member) {
        ack?.({ ok: false, error: 'Access denied to this conversation' });
        return;
      }
      socket.join(`conversation:${conversationId}`);
      ack?.({ ok: true });
    });

    socket.on('conversation:leave', (conversationId: string) => {
      if (typeof conversationId === 'string') {
        socket.leave(`conversation:${conversationId}`);
      }
    });

    socket.on('typing:start', async (conversationId: string) => {
      if (typeof conversationId !== 'string') return;
      const member = await prisma.conversationMember.findUnique({
        where: { conversationId_userId: { conversationId, userId: user.id } },
      });
      if (!member) return;
      socket.to(`conversation:${conversationId}`).emit('typing:update', {
        conversationId,
        userId: user.id,
        fullName: user.fullName,
        isTyping: true,
      });
    });

    socket.on('typing:stop', async (conversationId: string) => {
      if (typeof conversationId !== 'string') return;
      socket.to(`conversation:${conversationId}`).emit('typing:update', {
        conversationId,
        userId: user.id,
        fullName: user.fullName,
        isTyping: false,
      });
    });

    socket.on('disconnect', () => {
      const current = onlineUsers.get(user.id) || 1;
      if (current <= 1) {
        onlineUsers.delete(user.id);
        io.emit('presence:update', { userId: user.id, online: false });
      } else {
        onlineUsers.set(user.id, current - 1);
      }
    });
  });

  setSocketIO(io);
  return io;
}
