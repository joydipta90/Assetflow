import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { Bell, CheckCheck, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/lib/api';
import { useSocket } from '@/context/SocketContext';
import { formatDateTime, formatRelative } from '@/lib/format';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { EmptyState } from '@/components/common/EmptyState';
import { cn } from '@/lib/utils';

export default function Notifications() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { setUnreadNotifications } = useSocket();
  const [unreadOnly, setUnreadOnly] = useState(false);

  const { data, isLoading } = useQuery({
    queryKey: ['notifications', unreadOnly],
    queryFn: () => api.get(`/api/notifications?limit=50${unreadOnly ? '&unreadOnly=true' : ''}`),
  });

  const markAll = useMutation({
    mutationFn: () => api.post('/api/notifications/read-all'),
    onSuccess: () => {
      setUnreadNotifications(0);
      qc.invalidateQueries({ queryKey: ['notifications'] });
      toast.success('All notifications marked as read');
    },
  });

  const markOne = useMutation({
    mutationFn: (id: string) => api.patch(`/api/notifications/${id}/read`),
    onSuccess: () => {
      setUnreadNotifications((c) => Math.max(0, c - 1));
      qc.invalidateQueries({ queryKey: ['notifications'] });
    },
  });

  const remove = useMutation({
    mutationFn: (id: string) => api.delete(`/api/notifications/${id}`),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: ['notifications'] });
    },
  });

  const items = data?.items || [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Notifications</h1>
          <p className="text-sm text-muted-foreground">Stay updated on asset requests, approvals, handovers, and messages.</p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant={unreadOnly ? 'default' : 'outline'} size="sm" onClick={() => setUnreadOnly((v) => !v)}>
            {unreadOnly ? 'Showing Unread' : 'Unread Only'}
          </Button>
          <Button variant="outline" size="sm" onClick={() => markAll.mutate()} disabled={!data?.unreadCount}>
            <CheckCheck className="h-4 w-4" /> Mark all read
          </Button>
        </div>
      </div>

      {isLoading ? (
        <Card className="p-8 text-center text-sm text-muted-foreground">Loading notifications...</Card>
      ) : items.length === 0 ? (
        <EmptyState
          icon={Bell}
          title="All caught up"
          description={unreadOnly ? 'You have no unread notifications.' : 'No notifications have been delivered yet.'}
        />
      ) : (
        <Card className="divide-y overflow-hidden">
          {items.map((n: any) => (
            <div
              key={n.id}
              className={cn(
                'flex items-start justify-between gap-4 p-4 transition-colors hover:bg-muted/40',
                !n.isRead && 'bg-primary/5'
              )}
            >
              <div
                className="min-w-0 flex-1 cursor-pointer"
                onClick={() => {
                  if (!n.isRead) markOne.mutate(n.id);
                  if (n.link) navigate(n.link);
                }}
              >
                <div className="flex items-center gap-2">
                  {!n.isRead && <span className="h-2 w-2 rounded-full bg-primary shrink-0" />}
                  <p className="text-sm font-semibold">{n.title}</p>
                </div>
                <p className="mt-1 text-sm text-muted-foreground">{n.message}</p>
                <p className="mt-1.5 text-xs text-muted-foreground/80">
                  {formatRelative(n.createdAt)} · {formatDateTime(n.createdAt)}
                </p>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                {!n.isRead && (
                  <Button variant="ghost" size="sm" onClick={() => markOne.mutate(n.id)}>
                    Mark read
                  </Button>
                )}
                <Button variant="ghost" size="icon-sm" onClick={() => remove.mutate(n.id)}>
                  <Trash2 className="h-4 w-4 text-muted-foreground" />
                </Button>
              </div>
            </div>
          ))}
        </Card>
      )}
    </div>
  );
}
