import React, { useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  ArrowLeft,
  Clock,
  RefreshCw,
  RotateCcw,
  Send,
  Trash2,
  Upload,
  UserCheck,
  Wrench,
} from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { formatDate, formatDateTime, humanize } from '@/lib/format';
import { AssetStatusBadge, DeploymentStatusBadge } from '@/components/common/StatusBadge';
import { ConfirmDialog } from '@/components/common/ConfirmDialog';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input, Textarea } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Switch } from '@/components/ui/switch';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

export default function AssetDetail() {
  const { id } = useParams();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const { user, hasPermission } = useAuth();

  const [assignOpen, setAssignOpen] = useState(false);
  const [assignUserId, setAssignUserId] = useState('');
  const [assignNotes, setAssignNotes] = useState('');

  const [returnOpen, setReturnOpen] = useState(false);
  const [returnNextStatus, setReturnNextStatus] = useState('AVAILABLE');
  const [returnNotes, setReturnNotes] = useState('');

  const [requestOpen, setRequestOpen] = useState(false);
  const [requestReason, setRequestReason] = useState('');
  const [requestType, setRequestType] = useState<'NEW_ASSET' | 'REASSIGNMENT' | 'RETURN'>('NEW_ASSET');

  const [maintOpen, setMaintOpen] = useState(false);
  const [maintForm, setMaintForm] = useState({
    title: '',
    type: 'REPAIR',
    status: 'OPEN',
    vendor: '',
    cost: '',
    description: '',
    setAssetUnderMaintenance: true,
  });

  const [retireOpen, setRetireOpen] = useState(false);

  const { data, isLoading } = useQuery({
    queryKey: ['asset', id],
    queryFn: () => api.get(`/api/assets/${id}`),
  });

  const canAssign = hasPermission('assets.assign');
  const canEdit = hasPermission('assets.edit');
  const canDelete = hasPermission('assets.delete');
  const canMaint = hasPermission('assets.maintenance');

  const { data: usersData } = useQuery({
    queryKey: ['users-for-assign'],
    queryFn: () => api.get('/api/users?limit=100&isActive=true'),
    enabled: canAssign,
  });

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ['asset', id] });
    qc.invalidateQueries({ queryKey: ['assets'] });
    qc.invalidateQueries({ queryKey: ['assets-summary'] });
  };

  const assignMutation = useMutation({
    mutationFn: () => api.post(`/api/assets/${id}/assign`, { employeeId: assignUserId, notes: assignNotes }),
    onSuccess: () => {
      toast.success('Asset assignment updated');
      setAssignOpen(false);
      setAssignUserId('');
      setAssignNotes('');
      refresh();
    },
    onError: (err: any) => toast.error(err.message),
  });

  const returnMutation = useMutation({
    mutationFn: () => api.post(`/api/assets/${id}/return`, { nextStatus: returnNextStatus, notes: returnNotes }),
    onSuccess: () => {
      toast.success('Asset return confirmed');
      setReturnOpen(false);
      setReturnNotes('');
      refresh();
    },
    onError: (err: any) => toast.error(err.message),
  });

  const statusMutation = useMutation({
    mutationFn: (status: string) => api.patch(`/api/assets/${id}`, { status }),
    onSuccess: () => {
      toast.success('Status updated');
      refresh();
    },
    onError: (err: any) => toast.error(err.message),
  });

  const requestMutation = useMutation({
    mutationFn: () =>
      api.post('/api/requests', { assetId: id, type: requestType, reason: requestReason, priority: 'NORMAL' }),
    onSuccess: (res) => {
      toast.success(`Request ${res.request.referenceNumber} submitted`);
      setRequestOpen(false);
      setRequestReason('');
      refresh();
    },
    onError: (err: any) => toast.error(err.message),
  });

  const maintMutation = useMutation({
    mutationFn: () =>
      api.post(`/api/assets/${id}/maintenance`, {
        ...maintForm,
        cost: maintForm.cost ? Number(maintForm.cost) : null,
      }),
    onSuccess: () => {
      toast.success('Maintenance record logged');
      setMaintOpen(false);
      setMaintForm({ title: '', type: 'REPAIR', status: 'OPEN', vendor: '', cost: '', description: '', setAssetUnderMaintenance: true });
      refresh();
    },
    onError: (err: any) => toast.error(err.message),
  });

  const retireMutation = useMutation({
    mutationFn: () => api.delete(`/api/assets/${id}`),
    onSuccess: () => {
      toast.success('Asset retired');
      setRetireOpen(false);
      refresh();
    },
    onError: (err: any) => toast.error(err.message),
  });

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>, kind: 'image' | 'attachment') => {
    const file = e.target.files?.[0];
    if (!file) return;
    const fd = new FormData();
    fd.append('file', file);
    fd.append('kind', kind);
    try {
      await api.post(`/api/assets/${id}/upload`, fd);
      toast.success(`${kind === 'image' ? 'Image' : 'Attachment'} uploaded`);
      refresh();
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  if (isLoading) {
    return (
      <div className="space-y-4">
        <Skeleton className="h-8 w-48" />
        <Skeleton className="h-44 w-full rounded-xl" />
      </div>
    );
  }

  const asset = data?.asset;
  if (!asset) {
    return (
      <Card className="p-8 text-center">
        <p className="text-sm text-muted-foreground">Asset not found.</p>
        <Button variant="outline" className="mt-4" onClick={() => navigate('/assets')}>Back to Assets</Button>
      </Card>
    );
  }

  const isMine = asset.currentAssignedUserId === user?.id;

  return (
    <div className="space-y-6">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3">
        <div className="flex items-start gap-3">
          <Button variant="ghost" size="icon-sm" onClick={() => navigate('/assets')} className="mt-1">
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <div>
            <div className="flex items-center gap-2.5 flex-wrap">
              <h1 className="text-2xl font-bold tracking-tight">{asset.name}</h1>
              <AssetStatusBadge status={asset.status} />
            </div>
            <p className="text-sm text-muted-foreground font-mono mt-0.5">
              {asset.assetCode} · {asset.category?.name}
              {asset.serialNumber ? ` · SN: ${asset.serialNumber}` : ''}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap gap-2">
          {asset.status === 'AVAILABLE' && (
            <Button
              size="sm"
              onClick={() => {
                setRequestType('NEW_ASSET');
                setRequestOpen(true);
              }}
            >
              <Send className="h-4 w-4" /> Request Asset
            </Button>
          )}
          {asset.status === 'ASSIGNED' && !isMine && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setRequestType('REASSIGNMENT');
                setRequestOpen(true);
              }}
            >
              <RefreshCw className="h-4 w-4" /> Request Reassignment
            </Button>
          )}
          {isMine && asset.status === 'ASSIGNED' && (
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setRequestType('RETURN');
                setRequestOpen(true);
              }}
            >
              <RotateCcw className="h-4 w-4" /> Request Return
            </Button>
          )}
          {canAssign && asset.status !== 'RETIRED' && (
            <Button size="sm" variant="secondary" onClick={() => setAssignOpen(true)}>
              <UserCheck className="h-4 w-4" /> {asset.currentAssignedUserId ? 'Reassign' : 'Assign'}
            </Button>
          )}
          {canAssign && asset.currentAssignedUserId && (
            <Button size="sm" variant="outline" onClick={() => setReturnOpen(true)}>
              <RotateCcw className="h-4 w-4" /> Confirm Return
            </Button>
          )}
          {canDelete && !asset.currentAssignedUserId && asset.status !== 'RETIRED' && (
            <Button size="sm" variant="ghost" className="text-destructive" onClick={() => setRetireOpen(true)}>
              <Trash2 className="h-4 w-4" /> Retire
            </Button>
          )}
        </div>
      </div>

      {/* Overview cards */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
        <Card className="lg:col-span-2">
          <CardHeader><CardTitle>Specifications & Details</CardTitle></CardHeader>
          <CardContent className="grid grid-cols-2 sm:grid-cols-3 gap-y-4 gap-x-6 text-sm">
            <div><p className="text-xs text-muted-foreground">Brand</p><p className="font-medium mt-0.5">{asset.brand || '—'}</p></div>
            <div><p className="text-xs text-muted-foreground">Model</p><p className="font-medium mt-0.5">{asset.model || '—'}</p></div>
            <div><p className="text-xs text-muted-foreground">Condition</p><p className="font-medium mt-0.5">{humanize(asset.condition)}</p></div>
            <div><p className="text-xs text-muted-foreground">Department</p><p className="font-medium mt-0.5">{asset.department?.name || '—'}</p></div>
            <div><p className="text-xs text-muted-foreground">Location</p><p className="font-medium mt-0.5">{asset.location?.name || '—'}</p></div>
            <div><p className="text-xs text-muted-foreground">Purchase Date</p><p className="font-medium mt-0.5">{formatDate(asset.purchaseDate)}</p></div>
            <div><p className="text-xs text-muted-foreground">Warranty Expiry</p><p className="font-medium mt-0.5">{formatDate(asset.warrantyExpiryDate)}</p></div>
            {canEdit && (
              <div className="col-span-2 sm:col-span-1">
                <p className="text-xs text-muted-foreground mb-1">Quick Status</p>
                <Select value={asset.status} onValueChange={(v) => statusMutation.mutate(v)} disabled={Boolean(asset.currentAssignedUserId)}>
                  <SelectTrigger className="h-8 text-xs"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {['AVAILABLE', 'RESERVED', 'UNDER_MAINTENANCE', 'DAMAGED', 'RETIRED'].map((s) => (
                      <SelectItem key={s} value={s}>{humanize(s)}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            {asset.description && (
              <div className="col-span-2 sm:col-span-3 pt-2 border-t">
                <p className="text-xs text-muted-foreground">Description</p>
                <p className="mt-1 text-sm whitespace-pre-wrap">{asset.description}</p>
              </div>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader><CardTitle>Current Deployment</CardTitle></CardHeader>
          <CardContent className="space-y-4">
            {asset.imagePath && (
              <img src={asset.imagePath} alt={asset.name} className="h-36 w-full rounded-lg object-cover border" />
            )}
            {asset.currentAssignedUser ? (
              <div className="rounded-lg border bg-muted/30 p-3.5 space-y-1.5 text-sm">
                <p className="font-semibold">{asset.currentAssignedUser.fullName}</p>
                {asset.currentAssignedUser.department?.name && (
                  <p className="text-xs text-muted-foreground">{asset.currentAssignedUser.department.name}</p>
                )}
                {asset.activeDeployment && (
                  <div className="flex items-center gap-1.5 pt-1 text-xs text-primary font-medium">
                    <Clock className="h-3.5 w-3.5" />
                    Deployed {asset.activeDeployment.duration?.formatted} (since {formatDate(asset.activeDeployment.deployedAt)})
                  </div>
                )}
              </div>
            ) : (
              <div className="rounded-lg border border-dashed p-4 text-center text-sm text-muted-foreground">
                Not currently assigned
              </div>
            )}

            {canEdit && (
              <div className="flex flex-wrap gap-2 pt-1">
                <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border bg-background px-3 text-xs font-medium hover:bg-accent">
                  <Upload className="h-3.5 w-3.5" /> Image
                  <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => handleUpload(e, 'image')} />
                </label>
                <label className="inline-flex h-8 cursor-pointer items-center gap-1.5 rounded-md border bg-background px-3 text-xs font-medium hover:bg-accent">
                  <Upload className="h-3.5 w-3.5" /> Attachment
                  <input type="file" className="hidden" onChange={(e) => handleUpload(e, 'attachment')} />
                </label>
              </div>
            )}
            {asset.attachmentPath && (
              <a
                href={asset.attachmentPath}
                target="_blank"
                rel="noreferrer"
                className="block truncate text-xs text-primary hover:underline"
              >
                Attachment: {asset.attachmentName || 'Download file'}
              </a>
            )}
          </CardContent>
        </Card>
      </div>

      {/* History tabs */}
      <Tabs defaultValue="deployments">
        <TabsList>
          <TabsTrigger value="deployments">Deployment History ({asset.assignments?.length || 0})</TabsTrigger>
          <TabsTrigger value="maintenance">Maintenance ({asset.maintenanceRecords?.length || 0})</TabsTrigger>
          {canEdit && <TabsTrigger value="audit">Activity Log ({asset.auditHistory?.length || 0})</TabsTrigger>}
        </TabsList>

        <TabsContent value="deployments">
          <Card>
            <CardContent className="p-0">
              {!asset.assignments || asset.assignments.length === 0 ? (
                <p className="p-8 text-center text-sm text-muted-foreground">No deployment history visible.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="border-b bg-muted/50 text-left text-xs uppercase text-muted-foreground">
                      <tr>
                        <th className="px-4 py-3">Employee</th>
                        <th className="px-4 py-3">Deployed</th>
                        <th className="px-4 py-3">Returned</th>
                        <th className="px-4 py-3">Duration</th>
                        <th className="px-4 py-3">Status</th>
                        <th className="px-4 py-3">Request / Approved By</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y">
                      {asset.assignments.map((d: any) => (
                        <tr key={d.id}>
                          <td className="px-4 py-3">
                            <p className="font-medium">{d.employee?.fullName}</p>
                            <p className="text-xs text-muted-foreground">{d.departmentSnapshot || d.employee?.department?.name || '—'}</p>
                          </td>
                          <td className="px-4 py-3 text-xs">{formatDateTime(d.deployedAt)}</td>
                          <td className="px-4 py-3 text-xs">{d.returnedAt ? formatDateTime(d.returnedAt) : 'Present'}</td>
                          <td className="px-4 py-3 text-xs font-medium">{d.duration?.formatted} ({d.duration?.totalDays}d)</td>
                          <td className="px-4 py-3"><DeploymentStatusBadge status={d.status} /></td>
                          <td className="px-4 py-3 text-xs text-muted-foreground">
                            {d.request?.referenceNumber && <span className="font-mono text-foreground">{d.request.referenceNumber} · </span>}
                            {d.approvedBy?.fullName || d.assignedBy?.fullName || '—'}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </CardContent>
          </Card>
        </TabsContent>

        <TabsContent value="maintenance">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <div>
                <CardTitle>Maintenance Records</CardTitle>
                <CardDescription>Repairs, upgrades, and preventive inspections</CardDescription>
              </div>
              {canMaint && (
                <Button size="sm" onClick={() => setMaintOpen(true)}>
                  <Wrench className="h-4 w-4" /> Log Maintenance
                </Button>
              )}
            </CardHeader>
            <CardContent className="divide-y">
              {!asset.maintenanceRecords || asset.maintenanceRecords.length === 0 ? (
                <p className="py-8 text-center text-sm text-muted-foreground">No maintenance records logged.</p>
              ) : (
                asset.maintenanceRecords.map((m: any) => (
                  <div key={m.id} className="py-3 flex items-start justify-between gap-4">
                    <div>
                      <p className="font-medium text-sm">{m.title}</p>
                      <p className="text-xs text-muted-foreground">
                        {humanize(m.type)} · {humanize(m.status)} · {formatDate(m.startedAt)}
                        {m.vendor ? ` · ${m.vendor}` : ''}
                        {m.cost != null ? ` · $${m.cost}` : ''}
                      </p>
                      {m.description && <p className="text-xs mt-1">{m.description}</p>}
                    </div>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </TabsContent>

        {canEdit && (
          <TabsContent value="audit">
            <Card className="divide-y">
              {(asset.auditHistory || []).length === 0 ? (
                <p className="p-8 text-center text-sm text-muted-foreground">No audit entries for this asset.</p>
              ) : (
                asset.auditHistory.map((log: any) => (
                  <div key={log.id} className="px-4 py-3 text-sm">
                    <p>{log.summary}</p>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      {log.actor?.fullName || 'System'} · {formatDateTime(log.createdAt)}
                    </p>
                  </div>
                ))
              )}
            </Card>
          </TabsContent>
        )}
      </Tabs>

      {/* Assign / Reassign Dialog */}
      <Dialog open={assignOpen} onOpenChange={setAssignOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{asset.currentAssignedUserId ? 'Reassign Asset' : 'Assign Asset'}</DialogTitle>
            <DialogDescription>
              {asset.currentAssignedUserId
                ? 'This atomically closes the previous deployment and preserves full history.'
                : 'Select an active employee to deploy this asset.'}
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label>Employee *</Label>
              <Select value={assignUserId} onValueChange={setAssignUserId}>
                <SelectTrigger><SelectValue placeholder="Select employee" /></SelectTrigger>
                <SelectContent>
                  {(usersData?.items || []).map((u: any) => (
                    <SelectItem key={u.id} value={u.id}>
                      {u.fullName} ({u.department?.name || u.role?.displayName})
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Handover Notes</Label>
              <Textarea value={assignNotes} onChange={(e) => setAssignNotes(e.target.value)} placeholder="Condition, accessories handed over..." />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAssignOpen(false)}>Cancel</Button>
            <Button disabled={!assignUserId || assignMutation.isPending} onClick={() => assignMutation.mutate()}>
              Confirm Handover
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Return Dialog */}
      <Dialog open={returnOpen} onOpenChange={setReturnOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Confirm Asset Return</DialogTitle>
            <DialogDescription>Close the active deployment record and set the next status.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label>Post-Return Status</Label>
              <Select value={returnNextStatus} onValueChange={setReturnNextStatus}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="AVAILABLE">Available</SelectItem>
                  <SelectItem value="UNDER_MAINTENANCE">Under Maintenance</SelectItem>
                  <SelectItem value="DAMAGED">Damaged</SelectItem>
                  <SelectItem value="RETIRED">Retired</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Return Notes</Label>
              <Textarea value={returnNotes} onChange={(e) => setReturnNotes(e.target.value)} />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setReturnOpen(false)}>Cancel</Button>
            <Button onClick={() => returnMutation.mutate()} disabled={returnMutation.isPending}>Confirm Return</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Request Dialog */}
      <Dialog open={requestOpen} onOpenChange={setRequestOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{humanize(requestType)} Request</DialogTitle>
            <DialogDescription>{asset.assetCode} — {asset.name}</DialogDescription>
          </DialogHeader>
          <div className="space-y-1.5">
            <Label>Reason *</Label>
            <Textarea value={requestReason} onChange={(e) => setRequestReason(e.target.value)} placeholder="Provide justification for this request..." />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRequestOpen(false)}>Cancel</Button>
            <Button disabled={requestReason.trim().length < 5 || requestMutation.isPending} onClick={() => requestMutation.mutate()}>
              Submit Request
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Maintenance Dialog */}
      <Dialog open={maintOpen} onOpenChange={setMaintOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Log Maintenance Record</DialogTitle>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label>Title *</Label>
              <Input value={maintForm.title} onChange={(e) => setMaintForm({ ...maintForm, title: e.target.value })} placeholder="Battery replacement" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>Type</Label>
                <Select value={maintForm.type} onValueChange={(v) => setMaintForm({ ...maintForm, type: v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {['REPAIR', 'PREVENTIVE', 'INSPECTION', 'UPGRADE'].map((t) => <SelectItem key={t} value={t}>{humanize(t)}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1.5">
                <Label>Cost</Label>
                <Input type="number" value={maintForm.cost} onChange={(e) => setMaintForm({ ...maintForm, cost: e.target.value })} placeholder="0.00" />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>Vendor</Label>
              <Input value={maintForm.vendor} onChange={(e) => setMaintForm({ ...maintForm, vendor: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label>Description</Label>
              <Textarea value={maintForm.description} onChange={(e) => setMaintForm({ ...maintForm, description: e.target.value })} />
            </div>
            {!asset.currentAssignedUserId && (
              <div className="flex items-center justify-between pt-1">
                <Label>Set asset status to Under Maintenance</Label>
                <Switch
                  checked={maintForm.setAssetUnderMaintenance}
                  onCheckedChange={(v) => setMaintForm({ ...maintForm, setAssetUnderMaintenance: v })}
                />
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setMaintOpen(false)}>Cancel</Button>
            <Button disabled={!maintForm.title.trim() || maintMutation.isPending} onClick={() => maintMutation.mutate()}>
              Save Record
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ConfirmDialog
        open={retireOpen}
        onOpenChange={setRetireOpen}
        title="Retire Asset?"
        description={`Mark ${asset.assetCode} (${asset.name}) as Retired? All historical deployment records remain permanently preserved.`}
        confirmLabel="Retire Asset"
        onConfirm={() => retireMutation.mutate()}
        loading={retireMutation.isPending}
      />
    </div>
  );
}
