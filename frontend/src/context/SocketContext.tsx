import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { io, Socket } from 'socket.io-client';
import { toast } from 'sonner';
import { useAuth } from './AuthContext';
import { api } from '@/lib/api';

interface SocketContextValue {
  socket: Socket | null;
  connected: boolean;
  onlineUserIds: Set<string>;
  unreadNotifications: number;
  unreadMessages: number;
  refreshCounts: () => Promise<void>;
  setUnreadNotifications: React.Dispatch<React.SetStateAction<number>>;
  setUnreadMessages: React.Dispatch<React.SetStateAction<number>>;
}

const SocketContext = createContext<SocketContextValue | null>(null);

export function SocketProvider({ children }: { children: React.ReactNode }) {
  const { user } = useAuth();
  const [socket, setSocket] = useState<Socket | null>(null);
  const [connected, setConnected] = useState(false);
  const [onlineUserIds, setOnlineUserIds] = useState<Set<string>>(new Set());
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [unreadMessages, setUnreadMessages] = useState(0);

  const refreshCounts = useCallback(async () => {
    if (!user) return;
    try {
      const [notifRes, msgRes] = await Promise.all([
        api.get('/api/notifications?limit=1'),
        api.get('/api/messaging/unread-count'),
      ]);
      setUnreadNotifications(notifRes.unreadCount || 0);
      setUnreadMessages(msgRes.unreadCount || 0);
    } catch {
      // ignore transient errors
    }
  }, [user]);

  useEffect(() => {
    if (!user) {
      setUnreadNotifications(0);
      setUnreadMessages(0);
      setOnlineUserIds(new Set());
      setConnected(false);
      return;
    }

    refreshCounts();

    const s = io({
      withCredentials: true,
      transports: ['websocket', 'polling'],
      reconnectionAttempts: 10,
    });

    s.on('connect', () => setConnected(true));
    s.on('disconnect', () => setConnected(false));

    s.on('presence:list', ({ userIds }: { userIds: string[] }) => {
      setOnlineUserIds(new Set(userIds));
    });

    s.on('presence:update', ({ userId, online }: { userId: string; online: boolean }) => {
      setOnlineUserIds((prev) => {
        const next = new Set(prev);
        if (online) next.add(userId);
        else next.delete(userId);
        return next;
      });
    });

    s.on('notification:new', (notif: { title: string; message: string; type: string }) => {
      setUnreadNotifications((c) => c + 1);
      if (notif.type === 'CHAT_MESSAGE') {
        setUnreadMessages((c) => c + 1);
      }
      toast(notif.title, { description: notif.message });
    });

    setSocket(s);

    return () => {
      s.disconnect();
      setSocket(null);
    };
  }, [user, refreshCounts]);

  return (
    <SocketContext.Provider
      value={{
        socket,
        connected,
        onlineUserIds,
        unreadNotifications,
        unreadMessages,
        refreshCounts,
        setUnreadNotifications,
        setUnreadMessages,
      }}
    >
      {children}
    </SocketContext.Provider>
  );
}

export function useSocket() {
  const ctx = useContext(SocketContext);
  if (!ctx) throw new Error('useSocket must be used within SocketProvider');
  return ctx;
}
