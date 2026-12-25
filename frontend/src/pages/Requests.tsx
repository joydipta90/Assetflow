import { useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { toast } from 'sonner';
import { Check, CheckCircle2, ClipboardList, Eye, X } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { formatDateTime, humanize } from '@/lib/format';
import { PriorityBadge, RequestStatusBadge } from '@/components/common/StatusBadge';
import { EmptyState } from '@/components/common/EmptyState';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Textarea } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

export default function Requests() {
  const { isAdmin, isSupervisor, hasPermission } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();

  const defaultTab = isAdmin ? 'admin-queue' : isSupervisor ? 'supervisor-queue' : 'mine';
  const [tab, setTab] = useState(defaultTab);
  const [detailReq, setDetailReq] = useState<any>(null);
  const [actionModal, setActionModal] = useState<{
    req: any;
    kind: 'sup-approve' | 'sup-reject' | 'admin-approve' | 'admin-reject' | 'handover';
  } | null>(null);
  const [comment, setComment] = useState('');

  const { data, isLoading } = useQuery({
    queryKey: ['requests', tab],
    queryFn: () => api.get(`/api/requests?scope=${tab}&limit=50`),
  });

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['requests'] });
    qc.invalidateQueries({ queryKey: ['assets'] });
    qc.invalidateQueries({ queryKey: ['dashboard'] });
  };

  const runAction = useMutation({
    mutationFn: async () => {
      if (!actionModal) return;
      const { req, kind } = actionModal;
      if (kind === 'sup-approve') {
        return api.post(`/api/requests/${req.id}/supervisor-decision`, { decision: 'APPROVED', comment });
      }
      if (kind === 'sup-reject') {
        return api.post(`/api/requests/${req.id}/supervisor-decision`, { decision: 'REJECTED', comment });
      }
      if (kind === 'admin-approve') {
        return api.post(`/api/requests/${req.id}/admin-decision`, { decision: 'APPROVED', comment });
      }
      if (kind === 'admin-reject') {
        return api.post(`/api/requests/${req.id}/admin-decision`, { decision: 'REJECTED', comment });
      }
      return api.post(`/api/requests/${req.id}/confirm-handover`, { notes: comment });
    },
    onSuccess: () => {
      toast.success('Request updated');
      setActionModal(null);
      setComment('');
      refresh();
    },
    onError: (err: any) => toast.error(err.message),
  });

  const cancelReq = useMutation({
    mutationFn: (id: string) => api.post(`/api/requests/${id}/cancel`),
    onSuccess: () => {
      toast.success('Request cancelled');
      refresh();
    },
    onError: (err: any) => toast.error(err.message),
  });

  const items = data?.items || [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Asset Requests</h1>
          <p className="text-sm text-muted-foreground">Submit, track, approve, and complete physical asset handovers.</p>
        </div>
        <Button size="sm" onClick={() => navigate('/assets')}>
          Browse Assets to Request
        </Button>
      </div>

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="mine">My Requests</TabsTrigger>
          {(isSupervisor || isAdmin) && <TabsTrigger value="supervisor-queue">Supervisor Queue</TabsTrigger>}
          {(isAdmin || hasPermission('requests.approve_admin')) && (
            <TabsTrigger value="admin-queue">Admin Allocation Queue</TabsTrigger>
          )}
          {(isSupervisor || isAdmin) && <TabsTrigger value="default">All Visible</TabsTrigger>}
        </TabsList>
      </Tabs>

      {isLoading ? (
        <Card className="p-8 text-center text-sm text-muted-foreground">Loading requests...</Card>
      ) : items.length === 0 ? (
        <EmptyState
          icon={ClipboardList}
          title="No requests in this queue"
          description="Requests submitted for available or already-deployed assets will appear here."
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b bg-muted/50 text-left text-xs uppercase tracking-wider text-muted-foreground">
                <tr>
                  <th className="px-4 py-3">Reference</th>
                  <th className="px-4 py-3">Type</th>
                  <th className="px-4 py-3">Asset</th>
                  <th className="px-4 py-3">Requester</th>
                  <th className="px-4 py-3">Priority</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {items.map((r: any) => (
                  <tr key={r.id} className="hover:bg-muted/30 transition-colors">
                    <td className="px-4 py-3.5 font-mono text-xs font-semibold">{r.referenceNumber}</td>
                    <td className="px-4 py-3.5">
                      <Badge variant={r.type === 'REASSIGNMENT' ? 'warning' : 'outline'}>
                        {humanize(r.type)}
                      </Badge>
                    </td>
                    <td className="px-4 py-3.5">
                      <button
                        className="text-left hover:underline"
                        onClick={() => navigate(`/assets/${r.asset?.id}`)}
                      >
                        <p className="font-medium">{r.asset?.name}</p>
                        <p className="text-xs font-mono text-muted-foreground">{r.asset?.assetCode}</p>
                      </button>
                    </td>
                    <td className="px-4 py-3.5">
                      <p className="font-medium text-xs">{r.requester?.fullName}</p>
                      {r.currentHolder && (
                        <p className="text-[11px] text-muted-foreground">From: {r.currentHolder.fullName}</p>
                      )}
                    </td>
                    <td className="px-4 py-3.5"><PriorityBadge priority={r.priority} /></td>
                    <td className="px-4 py-3.5"><RequestStatusBadge status={r.status} /></td>
                    <td className="px-4 py-3.5 text-right">
                      <div className="inline-flex items-center gap-1">
                        <Button variant="ghost" size="icon-sm" onClick={() => setDetailReq(r)} title="View timeline">
                          <Eye className="h-4 w-4" />
                        </Button>

                        {r.status === 'PENDING_SUPERVISOR_APPROVAL' && (isSupervisor || isAdmin) && (
                          <>
                            <Button
                              size="sm"
                              className="h-7 text-xs"
                              onClick={() => setActionModal({ req: r, kind: 'sup-approve' })}
                            >
                              <Check className="h-3 w-3" /> Approve
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-7 text-xs text-destructive"
                              onClick={() => setActionModal({ req: r, kind: 'sup-reject' })}
                            >
                              <X className="h-3 w-3" />
                            </Button>
                          </>
                        )}

                        {['PENDING_ADMIN_APPROVAL', 'SUPERVISOR_APPROVED'].includes(r.status) && isAdmin && (
                          <>
                            <Button
                              size="sm"
                              className="h-7 text-xs"
                              onClick={() => setActionModal({ req: r, kind: 'admin-approve' })}
                            >
                              Approve
                            </Button>
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-7 text-xs text-destructive"
                              onClick={() => setActionModal({ req: r, kind: 'admin-reject' })}
                            >
                              Reject
                            </Button>
                          </>
                        )}

                        {['ALLOCATION_IN_PROGRESS', 'APPROVED'].includes(r.status) && isAdmin && (
                          <Button
                            size="sm"
                            className="h-7 text-xs bg-emerald-600 hover:bg-emerald-700 text-white"
                            onClick={() => setActionModal({ req: r, kind: 'handover' })}
                          >
                            <CheckCircle2 className="h-3 w-3" /> Confirm Handover
                          </Button>
                        )}

                        {tab === 'mine' &&
                          !['COMPLETED', 'REJECTED', 'CANCELLED'].includes(r.status) && (
                            <Button
                              size="sm"
                              variant="ghost"
                              className="h-7 text-xs text-destructive"
                              onClick={() => cancelReq.mutate(r.id)}
                            >
                              Cancel
                            </Button>
                          )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* Timeline Detail Dialog */}
      <Dialog open={Boolean(detailReq)} onOpenChange={(o) => !o && setDetailReq(null)}>
        <DialogContent className="max-w-lg">
          <DialogHeader>
            <DialogTitle>{detailReq?.referenceNumber}</DialogTitle>
            <DialogDescription>
              {humanize(detailReq?.type)} · {detailReq?.asset?.assetCode} ({detailReq?.asset?.name})
            </DialogDescription>
          </DialogHeader>
          {detailReq && (
            <div className="space-y-4 text-sm">
              <div className="rounded-lg border bg-muted/30 p-3 space-y-1">
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Status</span>
                  <RequestStatusBadge status={detailReq.status} />
                </div>
                <div className="flex justify-between">
                  <span className="text-muted-foreground">Requester</span>
                  <span className="font-medium">{detailReq.requester?.fullName}</span>
                </div>
                {detailReq.currentHolder && (
                  <div className="flex justify-between">
                    <span className="text-muted-foreground">Current Holder</span>
                    <span className="font-medium">{detailReq.currentHolder.fullName}</span>
                  </div>
                )}
              </div>

              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">Reason</p>
                <p className="text-sm">{detailReq.reason}</p>
              </div>

              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-2">Activity Timeline</p>
                <div className="space-y-3 border-l-2 border-border pl-4">
                  {(detailReq.approvals || []).map((a: any) => (
                    <div key={a.id} className="relative">
                      <span className="absolute -left-[21px] top-1.5 h-2.5 w-2.5 rounded-full bg-primary border-2 border-background" />
                      <p className="font-medium text-xs">
                        {humanize(a.stage)} — {humanize(a.decision)}{' '}
                        <span className="text-muted-foreground font-normal">by {a.actor?.fullName}</span>
                      </p>
                      {a.comment && <p className="text-xs text-muted-foreground mt-0.5">{a.comment}</p>}
                      <p className="text-[11px] text-muted-foreground/70">{formatDateTime(a.createdAt)}</p>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* Action Modal */}
      <Dialog open={Boolean(actionModal)} onOpenChange={(o) => !o && setActionModal(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {actionModal?.kind === 'sup-approve' && 'Supervisor Approval'}
              {actionModal?.kind === 'sup-reject' && 'Reject Request'}
              {actionModal?.kind === 'admin-approve' && 'Admin Approval'}
              {actionModal?.kind === 'admin-reject' && 'Admin Rejection'}
              {actionModal?.kind === 'handover' && 'Confirm Physical Handover'}
            </DialogTitle>
            <DialogDescription>
              {actionModal?.req?.referenceNumber} · {actionModal?.req?.asset?.assetCode}
              {actionModal?.kind === 'sup-approve' &&
                ' — Approving moves this request to Admin for final confirmation. Physical ownership does not change yet.'}
              {actionModal?.kind === 'handover' &&
                ' — Confirming executes the database transaction, preserves previous deployment history, and notifies all parties.'}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label>Comment / Handover Notes</Label>
            <Textarea
              value={comment}
              onChange={(e) => setComment(e.target.value)}
              placeholder="Optional note recorded in request timeline..."
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setActionModal(null)}>Cancel</Button>
            <Button
              variant={actionModal?.kind?.includes('reject') ? 'destructive' : 'default'}
              onClick={() => runAction.mutate()}
              disabled={runAction.isPending}
            >
              {runAction.isPending ? 'Processing...' : 'Confirm'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
