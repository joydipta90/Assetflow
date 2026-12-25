import React, { useEffect, useRef, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import {
  Download,
  FileText,
  MessageSquare,
  Paperclip,
  Plus,
  Search,
  Send,
  Users,
  X,
} from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { useSocket } from '@/context/SocketContext';
import { formatBytes, cn } from '@/lib/utils';
import { formatDateTime, formatRelative } from '@/lib/format';
import { UserAvatar } from '@/components/ui/avatar';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Checkbox } from '@/components/ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

export default function Messages() {
  const { user } = useAuth();
  const { socket, onlineUserIds, refreshCounts } = useSocket();
  const qc = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();

  const [selectedId, setSelectedId] = useState<string | null>(searchParams.get('c'));
  const [text, setText] = useState('');
  const [attachment, setAttachment] = useState<File | null>(null);
  const [msgSearch, setMsgSearch] = useState('');
  const [typingUsers, setTypingUsers] = useState<Record<string, string>>({});

  const [newDirectOpen, setNewDirectOpen] = useState(false);
  const [newGroupOpen, setNewGroupOpen] = useState(false);
  const [groupTitle, setGroupTitle] = useState('');
  const [groupMembers, setGroupMembers] = useState<string[]>([]);

  const endRef = useRef<HTMLDivElement>(null);
  const typingTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const { data: convData } = useQuery({
    queryKey: ['conversations'],
    queryFn: () => api.get('/api/messaging/conversations'),
  });
  const { data: policyData } = useQuery({
    queryKey: ['messaging-policy'],
    queryFn: () => api.get('/api/messaging/policy'),
  });
  const { data: contactsData } = useQuery({
    queryKey: ['messaging-contacts'],
    queryFn: () => api.get('/api/messaging/contacts'),
    enabled: newDirectOpen || newGroupOpen,
  });

  const { data: messagesData, refetch: refetchMessages } = useQuery({
    queryKey: ['messages', selectedId, msgSearch],
    queryFn: () =>
      api.get(`/api/messaging/conversations/${selectedId}/messages${msgSearch ? `?search=${encodeURIComponent(msgSearch)}` : ''}`),
    enabled: Boolean(selectedId),
  });

  const conversations = convData?.conversations || [];
  const activeConv = conversations.find((c: any) => c.id === selectedId);
  const messages = messagesData?.messages || [];
  const policy = policyData?.policy;

  // Join Socket.IO conversation room & listen for real-time messages/typing
  useEffect(() => {
    if (!socket || !selectedId) return;
    socket.emit('conversation:join', selectedId);

    const onNewMessage = (msg: any) => {
      if (msg.conversationId === selectedId) {
        qc.setQueryData(['messages', selectedId, msgSearch], (old: any) => {
          const prev = old?.messages || [];
          if (prev.some((m: any) => m.id === msg.id)) return old;
          return { messages: [...prev, msg] };
        });
        api.post(`/api/messaging/conversations/${selectedId}/read`).catch(() => {});
        refreshCounts();
      }
      qc.invalidateQueries({ queryKey: ['conversations'] });
    };

    const onConvUpdated = () => {
      qc.invalidateQueries({ queryKey: ['conversations'] });
    };

    const onTyping = (payload: { conversationId: string; userId: string; fullName: string; isTyping: boolean }) => {
      if (payload.conversationId !== selectedId || payload.userId === user?.id) return;
      setTypingUsers((prev) => {
        const next = { ...prev };
        if (payload.isTyping) next[payload.userId] = payload.fullName;
        else delete next[payload.userId];
        return next;
      });
    };

    socket.on('message:new', onNewMessage);
    socket.on('conversation:updated', onConvUpdated);
    socket.on('typing:update', onTyping);

    return () => {
      socket.emit('conversation:leave', selectedId);
      socket.off('message:new', onNewMessage);
      socket.off('conversation:updated', onConvUpdated);
      socket.off('typing:update', onTyping);
      setTypingUsers({});
    };
  }, [socket, selectedId, msgSearch, qc, user?.id, refreshCounts]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length]);

  useEffect(() => {
    if (selectedId) {
      refreshCounts();
      qc.invalidateQueries({ queryKey: ['conversations'] });
    }
  }, [selectedId]); // eslint-disable-line react-hooks/exhaustive-deps

  const startDirect = useMutation({
    mutationFn: (recipientId: string) => api.post('/api/messaging/conversations/direct', { recipientId }),
    onSuccess: (res) => {
      setNewDirectOpen(false);
      qc.invalidateQueries({ queryKey: ['conversations'] });
      setSelectedId(res.conversation.id);
      setSearchParams({ c: res.conversation.id });
    },
    onError: (err: any) => toast.error(err.message),
  });

  const startGroup = useMutation({
    mutationFn: () => api.post('/api/messaging/conversations/group', { title: groupTitle, memberIds: groupMembers }),
    onSuccess: (res) => {
      setNewGroupOpen(false);
      setGroupTitle('');
      setGroupMembers([]);
      qc.invalidateQueries({ queryKey: ['conversations'] });
      setSelectedId(res.conversation.id);
      setSearchParams({ c: res.conversation.id });
    },
    onError: (err: any) => toast.error(err.message),
  });

  const sendMessage = useMutation({
    mutationFn: async () => {
      if (!selectedId) return;
      const fd = new FormData();
      fd.append('content', text);
      if (attachment) fd.append('attachment', attachment);
      return api.post(`/api/messaging/conversations/${selectedId}/messages`, fd);
    },
    onSuccess: () => {
      setText('');
      setAttachment(null);
      if (socket && selectedId) socket.emit('typing:stop', selectedId);
      refetchMessages();
      qc.invalidateQueries({ queryKey: ['conversations'] });
    },
    onError: (err: any) => toast.error(err.message),
  });

  const handleTyping = (val: string) => {
    setText(val);
    if (!socket || !selectedId) return;
    socket.emit('typing:start', selectedId);
    if (typingTimer.current) clearTimeout(typingTimer.current);
    typingTimer.current = setTimeout(() => socket.emit('typing:stop', selectedId), 1500);
  };

  const getConversationMeta = (c: any) => {
    if (c.type === 'GROUP') {
      return { title: c.title || 'Group Chat', subtitle: `${c.members?.length || 0} members`, avatar: null, online: false, isGroup: true };
    }
    const other = c.members?.find((m: any) => m.user?.id !== user?.id)?.user;
    return {
      title: other?.fullName || 'Unknown User',
      subtitle: other?.role?.displayName || other?.jobTitle || '',
      avatar: other?.avatarPath,
      online: other ? onlineUserIds.has(other.id) : false,
      isGroup: false,
    };
  };

  const activeMeta = activeConv ? getConversationMeta(activeConv) : null;
  const typingNames = Object.values(typingUsers);

  return (
    <div className="space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Messages</h1>
          <p className="text-sm text-muted-foreground">Real-time internal communication enforced by organization permissions.</p>
        </div>
        <div className="flex gap-2">
          <Button size="sm" variant="outline" onClick={() => setNewDirectOpen(true)}>
            <Plus className="h-4 w-4" /> New Chat
          </Button>
          {(policy?.groupConversations || user?.roleName === 'SUPER_ADMIN' || user?.roleName === 'ADMIN') && (
            <Button size="sm" variant="secondary" onClick={() => setNewGroupOpen(true)}>
              <Users className="h-4 w-4" /> New Group
            </Button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-12 rounded-2xl border bg-card overflow-hidden h-[calc(100vh-220px)] min-h-[520px]">
        {/* Sidebar conversations */}
        <div className="md:col-span-4 lg:col-span-3 border-r flex flex-col min-h-0">
          <div className="border-b px-4 py-3 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
            Conversations ({conversations.length})
          </div>
          <div className="flex-1 overflow-y-auto divide-y">
            {conversations.length === 0 ? (
              <div className="p-6 text-center text-sm text-muted-foreground">
                No conversations yet. Click <strong>New Chat</strong> to message an authorized contact.
              </div>
            ) : (
              conversations.map((c: any) => {
                const meta = getConversationMeta(c);
                const selected = c.id === selectedId;
                return (
                  <button
                    key={c.id}
                    onClick={() => {
                      setSelectedId(c.id);
                      setSearchParams({ c: c.id });
                    }}
                    className={cn(
                      'flex w-full items-start gap-3 px-4 py-3 text-left transition-colors hover:bg-muted/50',
                      selected && 'bg-primary/5 border-l-2 border-l-primary'
                    )}
                  >
                    {meta.isGroup ? (
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-primary/10 text-primary">
                        <Users className="h-4 w-4" />
                      </div>
                    ) : (
                      <UserAvatar name={meta.title} src={meta.avatar} online={meta.online} size="md" />
                    )}
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="truncate text-sm font-semibold">{meta.title}</p>
                        {c.unreadCount > 0 && (
                          <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-primary px-1.5 text-[10px] font-semibold text-primary-foreground">
                            {c.unreadCount}
                          </span>
                        )}
                      </div>
                      <p className="truncate text-xs text-muted-foreground mt-0.5">
                        {c.lastMessage ? c.lastMessage.content : meta.subtitle || 'No messages yet'}
                      </p>
                      {c.lastMessage?.createdAt && (
                        <p className="text-[10px] text-muted-foreground/70 mt-0.5">{formatRelative(c.lastMessage.createdAt)}</p>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Active Chat Pane */}
        <div className="md:col-span-8 lg:col-span-9 flex flex-col min-h-0">
          {!selectedId || !activeMeta ? (
            <div className="flex flex-1 flex-col items-center justify-center p-8 text-center">
              <MessageSquare className="h-10 w-10 text-muted-foreground/40 mb-3" />
              <p className="font-semibold">Select a conversation</p>
              <p className="text-sm text-muted-foreground mt-1">Or start a new chat with your supervisor or IT administrator.</p>
            </div>
          ) : (
            <>
              {/* Header */}
              <div className="flex items-center justify-between gap-3 border-b px-5 py-3">
                <div className="flex items-center gap-3 min-w-0">
                  {activeMeta.isGroup ? (
                    <div className="flex h-9 w-9 items-center justify-center rounded-full bg-primary/10 text-primary">
                      <Users className="h-4 w-4" />
                    </div>
                  ) : (
                    <UserAvatar name={activeMeta.title} src={activeMeta.avatar} online={activeMeta.online} />
                  )}
                  <div className="min-w-0">
                    <p className="text-sm font-semibold truncate">{activeMeta.title}</p>
                    <p className="text-xs text-muted-foreground">
                      {activeMeta.isGroup ? activeMeta.subtitle : activeMeta.online ? 'Online' : 'Offline'}
                    </p>
                  </div>
                </div>
                <div className="relative w-44 hidden sm:block">
                  <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-muted-foreground" />
                  <Input
                    className="h-8 pl-8 text-xs"
                    placeholder="Search chat..."
                    value={msgSearch}
                    onChange={(e) => setMsgSearch(e.target.value)}
                  />
                </div>
              </div>

              {/* Message list */}
              <div className="flex-1 overflow-y-auto p-5 space-y-3 bg-muted/20">
                {messages.length === 0 ? (
                  <p className="py-12 text-center text-sm text-muted-foreground">No messages yet. Say hello!</p>
                ) : (
                  messages.map((m: any) => {
                    const isMine = m.senderId === user?.id;
                    return (
                      <div key={m.id} className={cn('flex flex-col', isMine ? 'items-end' : 'items-start')}>
                        {!isMine && activeMeta.isGroup && (
                          <span className="mb-1 text-[11px] font-medium text-muted-foreground px-1">
                            {m.sender?.fullName}
                          </span>
                        )}
                        <div
                          className={cn(
                            'max-w-[78%] rounded-2xl px-4 py-2.5 text-sm shadow-sm',
                            isMine ? 'bg-primary text-primary-foreground rounded-br-md' : 'bg-card border rounded-bl-md'
                          )}
                        >
                          <p className="whitespace-pre-wrap break-words">{m.content}</p>
                          {m.attachmentPath && (
                            <a
                              href={m.attachmentPath}
                              target="_blank"
                              rel="noreferrer"
                              className={cn(
                                'mt-2 flex items-center gap-2 rounded-lg border px-2.5 py-1.5 text-xs',
                                isMine ? 'border-white/25 bg-white/10 text-white' : 'bg-muted/50 text-foreground'
                              )}
                            >
                              <FileText className="h-3.5 w-3.5 shrink-0" />
                              <span className="truncate max-w-[180px]">{m.attachmentName}</span>
                              {m.attachmentSize && <span className="opacity-75">({formatBytes(m.attachmentSize)})</span>}
                              <Download className="h-3 w-3 shrink-0" />
                            </a>
                          )}
                        </div>
                        <span className="mt-1 px-1 text-[10px] text-muted-foreground">
                          {formatDateTime(m.createdAt)}
                        </span>
                      </div>
                    );
                  })
                )}
                {typingNames.length > 0 && (
                  <p className="text-xs italic text-muted-foreground px-1">{typingNames.join(', ')} typing...</p>
                )}
                <div ref={endRef} />
              </div>

              {/* Composer */}
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!text.trim() && !attachment) return;
                  sendMessage.mutate();
                }}
                className="border-t p-3 bg-card space-y-2"
              >
                {attachment && (
                  <div className="flex items-center justify-between rounded-lg bg-muted px-3 py-1.5 text-xs">
                    <span className="truncate">{attachment.name} ({formatBytes(attachment.size)})</span>
                    <button type="button" onClick={() => setAttachment(null)}><X className="h-3.5 w-3.5" /></button>
                  </div>
                )}
                <div className="flex items-center gap-2">
                  {policy?.attachmentsEnabled !== false && (
                    <label className="flex h-9 w-9 shrink-0 cursor-pointer items-center justify-center rounded-md border hover:bg-muted transition-colors" title="Attach file">
                      <Paperclip className="h-4 w-4 text-muted-foreground" />
                      <input
                        type="file"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) setAttachment(file);
                          e.target.value = '';
                        }}
                      />
                    </label>
                  )}
                  <Input
                    placeholder="Type a message..."
                    value={text}
                    onChange={(e) => handleTyping(e.target.value)}
                    disabled={sendMessage.isPending}
                  />
                  <Button type="submit" size="icon" disabled={sendMessage.isPending || (!text.trim() && !attachment)}>
                    <Send className="h-4 w-4" />
                  </Button>
                </div>
              </form>
            </>
          )}
        </div>
      </div>

      {/* New Direct Chat Dialog */}
      <Dialog open={newDirectOpen} onOpenChange={setNewDirectOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Start a Direct Message</DialogTitle>
            <DialogDescription>Only contacts permitted by your organization’s messaging policy appear below.</DialogDescription>
          </DialogHeader>
          <div className="max-h-72 overflow-y-auto divide-y">
            {(contactsData?.contacts || []).length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">No authorized contacts available.</p>
            ) : (
              contactsData.contacts.map((c: any) => (
                <button
                  key={c.id}
                  onClick={() => startDirect.mutate(c.id)}
                  className="flex w-full items-center gap-3 p-3 text-left hover:bg-muted/60 rounded-lg transition-colors"
                >
                  <UserAvatar name={c.fullName} src={c.avatarPath} online={onlineUserIds.has(c.id)} />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold truncate">{c.fullName}</p>
                    <p className="text-xs text-muted-foreground">
                      {c.role?.displayName}{c.department?.name ? ` · ${c.department.name}` : ''}
                    </p>
                  </div>
                </button>
              ))
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* New Group Chat Dialog */}
      <Dialog open={newGroupOpen} onOpenChange={setNewGroupOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create Group Conversation</DialogTitle>
            <DialogDescription>Select at least 2 members to start a group chat.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label>Group Title</Label>
              <Input value={groupTitle} onChange={(e) => setGroupTitle(e.target.value)} placeholder="IT Support Team" />
            </div>
            <div className="max-h-56 overflow-y-auto rounded-lg border divide-y">
              {(contactsData?.contacts || []).map((c: any) => {
                const checked = groupMembers.includes(c.id);
                return (
                  <label key={c.id} className="flex items-center gap-3 p-2.5 cursor-pointer hover:bg-muted/40">
                    <Checkbox
                      checked={checked}
                      onCheckedChange={(v) =>
                        setGroupMembers((prev) => (v ? [...prev, c.id] : prev.filter((id) => id !== c.id)))
                      }
                    />
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium truncate">{c.fullName}</p>
                      <p className="text-xs text-muted-foreground">{c.role?.displayName}</p>
                    </div>
                  </label>
                );
              })}
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setNewGroupOpen(false)}>Cancel</Button>
            <Button
              disabled={groupTitle.trim().length < 2 || groupMembers.length < 2 || startGroup.isPending}
              onClick={() => startGroup.mutate()}
            >
              Create Group
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
