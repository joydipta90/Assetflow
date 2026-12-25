import React, { useEffect, useState } from 'react';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { toast } from 'sonner';
import {
  ArrowUpDown,
  ChevronLeft,
  ChevronRight,
  Laptop,
  Plus,
  RefreshCw,
  Search,
  Send,
  X,
} from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { humanize } from '@/lib/format';
import { AssetStatusBadge } from '@/components/common/StatusBadge';
import { EmptyState } from '@/components/common/EmptyState';
import { Button } from '@/components/ui/button';
import { Input, Textarea } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Card } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';

const STATUS_OPTIONS = [
  'AVAILABLE',
  'RESERVED',
  'ASSIGNED',
  'PENDING_RETURN',
  'UNDER_MAINTENANCE',
  'DAMAGED',
  'RETIRED',
];

const CONDITIONS = ['NEW', 'EXCELLENT', 'GOOD', 'FAIR', 'POOR'];

const emptyForm = {
  assetCode: '',
  name: '',
  categoryId: '',
  brand: '',
  model: '',
  serialNumber: '',
  purchaseDate: '',
  warrantyExpiryDate: '',
  condition: 'GOOD',
  status: 'AVAILABLE',
  locationId: '',
  departmentId: '',
  description: '',
};

export default function Assets() {
  const { user, hasPermission } = useAuth();
  const navigate = useNavigate();
  const qc = useQueryClient();
  const [searchParams, setSearchParams] = useSearchParams();

  const [searchInput, setSearchInput] = useState(searchParams.get('search') || '');
  const [search, setSearch] = useState(searchInput);
  const [statusFilter, setStatusFilter] = useState(searchParams.get('status') || 'ALL');
  const [categoryFilter, setCategoryFilter] = useState('ALL');
  const [departmentFilter, setDepartmentFilter] = useState('ALL');
  const [locationFilter, setLocationFilter] = useState('ALL');
  const [sortBy, setSortBy] = useState('createdAt');
  const [sortOrder, setSortOrder] = useState<'asc' | 'desc'>('desc');
  const [page, setPage] = useState(1);

  const [createOpen, setCreateOpen] = useState(false);
  const [form, setForm] = useState({ ...emptyForm });

  const [requestTarget, setRequestTarget] = useState<any>(null);
  const [requestReason, setRequestReason] = useState('');
  const [requestPriority, setRequestPriority] = useState('NORMAL');

  // Debounce search
  useEffect(() => {
    const t = setTimeout(() => {
      setSearch(searchInput);
      setPage(1);
    }, 280);
    return () => clearTimeout(t);
  }, [searchInput]);

  const queryString = new URLSearchParams({
    page: String(page),
    limit: '15',
    sortBy,
    sortOrder,
    ...(search ? { search } : {}),
    ...(statusFilter !== 'ALL' ? { status: statusFilter } : {}),
    ...(categoryFilter !== 'ALL' ? { categoryId: categoryFilter } : {}),
    ...(departmentFilter !== 'ALL' ? { departmentId: departmentFilter } : {}),
    ...(locationFilter !== 'ALL' ? { locationId: locationFilter } : {}),
  }).toString();

  const { data: assetsData, isLoading } = useQuery({
    queryKey: ['assets', queryString],
    queryFn: () => api.get(`/api/assets?${queryString}`),
  });
  const { data: summaryData } = useQuery({ queryKey: ['assets-summary'], queryFn: () => api.get('/api/assets/summary') });
  const { data: catsData } = useQuery({ queryKey: ['categories'], queryFn: () => api.get('/api/assets/categories') });
  const { data: deptsData } = useQuery({ queryKey: ['departments'], queryFn: () => api.get('/api/org/departments') });
  const { data: locsData } = useQuery({ queryKey: ['locations'], queryFn: () => api.get('/api/org/locations') });

  const createAsset = useMutation({
    mutationFn: () =>
      api.post('/api/assets', {
        ...form,
        assetCode: form.assetCode.trim() || undefined,
        serialNumber: form.serialNumber.trim() || null,
        locationId: form.locationId || null,
        departmentId: form.departmentId || null,
        purchaseDate: form.purchaseDate || null,
        warrantyExpiryDate: form.warrantyExpiryDate || null,
      }),
    onSuccess: () => {
      toast.success('Asset registered successfully');
      setCreateOpen(false);
      setForm({ ...emptyForm });
      qc.invalidateQueries({ queryKey: ['assets'] });
      qc.invalidateQueries({ queryKey: ['assets-summary'] });
    },
    onError: (err: any) => toast.error(err.message),
  });

  const submitRequest = useMutation({
    mutationFn: () =>
      api.post('/api/requests', {
        assetId: requestTarget.id,
        type: requestTarget.currentAssignedUserId ? 'REASSIGNMENT' : 'NEW_ASSET',
        reason: requestReason,
        priority: requestPriority,
      }),
    onSuccess: (res) => {
      toast.success(`Request ${res.request.referenceNumber} submitted!`);
      setRequestTarget(null);
      setRequestReason('');
      setRequestPriority('NORMAL');
      qc.invalidateQueries({ queryKey: ['requests'] });
      qc.invalidateQueries({ queryKey: ['assets-summary'] });
    },
    onError: (err: any) => toast.error(err.message),
  });

  const toggleSort = (field: string) => {
    if (sortBy === field) setSortOrder((o) => (o === 'asc' ? 'desc' : 'asc'));
    else {
      setSortBy(field);
      setSortOrder('asc');
    }
  };

  const canCreate = hasPermission('assets.create');
  const summary = summaryData?.summary || {};
  const items = assetsData?.items || [];
  const pagination = assetsData?.pagination;
  const hasActiveFilters =
    statusFilter !== 'ALL' || categoryFilter !== 'ALL' || departmentFilter !== 'ALL' || locationFilter !== 'ALL' || Boolean(search);

  const clearFilters = () => {
    setStatusFilter('ALL');
    setCategoryFilter('ALL');
    setDepartmentFilter('ALL');
    setLocationFilter('ALL');
    setSearchInput('');
    setSearchParams({});
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Asset Inventory</h1>
          <p className="text-sm text-muted-foreground">Browse, filter, manage, and request company IT equipment.</p>
        </div>
        {canCreate && (
          <Button
            onClick={() => {
              if (!form.categoryId && catsData?.categories?.[0]) {
                setForm((f) => ({ ...f, categoryId: catsData.categories[0].id }));
              }
              setCreateOpen(true);
            }}
          >
            <Plus className="h-4 w-4" /> Register Asset
          </Button>
        )}
      </div>

      {/* Compact status strip */}
      <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-2.5">
        {[
          { key: 'ALL', label: 'Total', val: summary.total ?? 0, color: 'text-foreground' },
          { key: 'AVAILABLE', label: 'Available', val: summary.available ?? 0, color: 'text-emerald-600 dark:text-emerald-400' },
          { key: 'ASSIGNED', label: 'Assigned', val: summary.assigned ?? 0, color: 'text-sky-600 dark:text-sky-400' },
          { key: 'RESERVED', label: 'Reserved', val: summary.reserved ?? 0, color: 'text-violet-600 dark:text-violet-400' },
          { key: 'UNDER_MAINTENANCE', label: 'Maintenance', val: summary.underMaintenance ?? 0, color: 'text-amber-600 dark:text-amber-400' },
          { key: 'DAMAGED', label: 'Damaged', val: summary.damaged ?? 0, color: 'text-rose-600 dark:text-rose-400' },
          { key: 'RETIRED', label: 'Retired', val: summary.retired ?? 0, color: 'text-muted-foreground' },
        ].map((s) => (
          <button
            key={s.key}
            onClick={() => {
              setStatusFilter(s.key);
              setPage(1);
            }}
            className={`rounded-xl border px-3.5 py-2.5 text-left transition-all ${
              statusFilter === s.key ? 'border-primary bg-primary/5 ring-1 ring-primary/20' : 'bg-card hover:border-primary/30'
            }`}
          >
            <p className="text-[11px] font-medium uppercase tracking-wider text-muted-foreground">{s.label}</p>
            <p className={`mt-1 text-xl font-bold tabular-nums ${s.color}`}>{s.val}</p>
          </button>
        ))}
      </div>

      {/* Filters toolbar */}
      <Card className="p-3.5">
        <div className="flex flex-col lg:flex-row gap-2.5">
          <div className="relative flex-1">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <Input
              className="pl-9"
              placeholder="Search by Asset ID, name, brand, model, or serial number..."
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
            />
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:flex gap-2">
            <Select value={categoryFilter} onValueChange={(v) => { setCategoryFilter(v); setPage(1); }}>
              <SelectTrigger className="w-full lg:w-[155px]"><SelectValue placeholder="Category" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All Categories</SelectItem>
                {(catsData?.categories || []).map((c: any) => (
                  <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={statusFilter} onValueChange={(v) => { setStatusFilter(v); setPage(1); }}>
              <SelectTrigger className="w-full lg:w-[150px]"><SelectValue placeholder="Status" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All Statuses</SelectItem>
                {STATUS_OPTIONS.map((s) => (
                  <SelectItem key={s} value={s}>{humanize(s)}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={departmentFilter} onValueChange={(v) => { setDepartmentFilter(v); setPage(1); }}>
              <SelectTrigger className="w-full lg:w-[150px]"><SelectValue placeholder="Department" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All Departments</SelectItem>
                {(deptsData?.departments || []).map((d: any) => (
                  <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={locationFilter} onValueChange={(v) => { setLocationFilter(v); setPage(1); }}>
              <SelectTrigger className="w-full lg:w-[140px]"><SelectValue placeholder="Location" /></SelectTrigger>
              <SelectContent>
                <SelectItem value="ALL">All Locations</SelectItem>
                {(locsData?.locations || []).map((l: any) => (
                  <SelectItem key={l.id} value={l.id}>{l.name}</SelectItem>
                ))}
              </SelectContent>
            </Select>
            {hasActiveFilters && (
              <Button variant="ghost" size="icon" onClick={clearFilters} title="Clear filters">
                <X className="h-4 w-4" />
              </Button>
            )}
          </div>
        </div>
      </Card>

      {/* Table */}
      {isLoading ? (
        <div className="space-y-2">
          {Array.from({ length: 6 }).map((_, i) => (
            <Skeleton key={i} className="h-14 w-full rounded-lg" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          icon={Laptop}
          title="No assets found"
          description={hasActiveFilters ? 'Try adjusting your search or filter criteria.' : 'Get started by registering your organization’s first IT asset.'}
          actionLabel={canCreate && !hasActiveFilters ? 'Register Asset' : undefined}
          onAction={canCreate && !hasActiveFilters ? () => setCreateOpen(true) : undefined}
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-left text-xs font-medium uppercase tracking-wider text-muted-foreground border-b">
                <tr>
                  <th className="px-4 py-3 cursor-pointer hover:text-foreground" onClick={() => toggleSort('assetCode')}>
                    <span className="inline-flex items-center gap-1">Asset ID <ArrowUpDown className="h-3 w-3" /></span>
                  </th>
                  <th className="px-4 py-3 cursor-pointer hover:text-foreground" onClick={() => toggleSort('name')}>
                    <span className="inline-flex items-center gap-1">Asset <ArrowUpDown className="h-3 w-3" /></span>
                  </th>
                  <th className="px-4 py-3 hidden md:table-cell">Category</th>
                  <th className="px-4 py-3 cursor-pointer hover:text-foreground" onClick={() => toggleSort('status')}>
                    <span className="inline-flex items-center gap-1">Status <ArrowUpDown className="h-3 w-3" /></span>
                  </th>
                  <th className="px-4 py-3 hidden lg:table-cell">Holder / Duration</th>
                  <th className="px-4 py-3 hidden xl:table-cell">Location</th>
                  <th className="px-4 py-3 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {items.map((a: any) => {
                  const isMine = a.currentAssignedUserId === user?.id;
                  const canRequest = a.status === 'AVAILABLE' || (a.status === 'ASSIGNED' && !isMine);
                  return (
                    <tr
                      key={a.id}
                      onClick={() => navigate(`/assets/${a.id}`)}
                      className="cursor-pointer transition-colors hover:bg-muted/40"
                    >
                      <td className="px-4 py-3.5 font-mono text-xs font-semibold text-primary whitespace-nowrap">
                        {a.assetCode}
                      </td>
                      <td className="px-4 py-3.5">
                        <div className="font-medium">{a.name}</div>
                        <div className="text-xs text-muted-foreground">
                          {[a.brand, a.model].filter(Boolean).join(' ') || a.serialNumber || '—'}
                        </div>
                      </td>
                      <td className="px-4 py-3.5 hidden md:table-cell text-muted-foreground">{a.category?.name}</td>
                      <td className="px-4 py-3.5"><AssetStatusBadge status={a.status} /></td>
                      <td className="px-4 py-3.5 hidden lg:table-cell">
                        {a.currentAssignedUser ? (
                          <div>
                            <div className="font-medium text-xs">
                              {a.currentAssignedUser.fullName} {isMine && <span className="text-primary">(You)</span>}
                            </div>
                            <div className="text-[11px] text-muted-foreground">
                              {a.activeDeployment?.duration?.formatted || 'Active'}
                            </div>
                          </div>
                        ) : (
                          <span className="text-xs text-muted-foreground">Unassigned</span>
                        )}
                      </td>
                      <td className="px-4 py-3.5 hidden xl:table-cell text-xs text-muted-foreground">
                        {a.location?.name || '—'}
                      </td>
                      <td className="px-4 py-3.5 text-right" onClick={(e) => e.stopPropagation()}>
                        {canRequest ? (
                          <Button
                            size="sm"
                            variant={a.status === 'ASSIGNED' ? 'outline' : 'default'}
                            className="h-7 text-xs"
                            onClick={() => setRequestTarget(a)}
                          >
                            {a.status === 'ASSIGNED' ? (
                              <>
                                <RefreshCw className="h-3 w-3" /> Reassign
                              </>
                            ) : (
                              <>
                                <Send className="h-3 w-3" /> Request
                              </>
                            )}
                          </Button>
                        ) : (
                          <Button size="sm" variant="ghost" className="h-7 text-xs" onClick={() => navigate(`/assets/${a.id}`)}>
                            View
                          </Button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {pagination && pagination.totalPages > 1 && (
            <div className="flex items-center justify-between border-t px-4 py-3 text-xs text-muted-foreground">
              <span>
                Page {pagination.page} of {pagination.totalPages} ({pagination.total} assets)
              </span>
              <div className="flex gap-1.5">
                <Button variant="outline" size="sm" disabled={!pagination.hasPrev} onClick={() => setPage((p) => p - 1)}>
                  <ChevronLeft className="h-3.5 w-3.5" /> Prev
                </Button>
                <Button variant="outline" size="sm" disabled={!pagination.hasNext} onClick={() => setPage((p) => p + 1)}>
                  Next <ChevronRight className="h-3.5 w-3.5" />
                </Button>
              </div>
            </div>
          )}
        </Card>
      )}

      {/* Register Asset Dialog */}
      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-w-2xl">
          <DialogHeader>
            <DialogTitle>Register New Asset</DialogTitle>
            <DialogDescription>Leave Asset ID blank to auto-generate based on the category prefix (e.g. LT-0001).</DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 py-2">
            <div className="space-y-1.5">
              <Label>Asset Name *</Label>
              <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="MacBook Pro 14 M3" />
            </div>
            <div className="space-y-1.5">
              <Label>Category *</Label>
              <Select value={form.categoryId} onValueChange={(v) => setForm({ ...form, categoryId: v })}>
                <SelectTrigger><SelectValue placeholder="Select category" /></SelectTrigger>
                <SelectContent>
                  {(catsData?.categories || []).map((c: any) => (
                    <SelectItem key={c.id} value={c.id}>{c.name} ({c.prefix})</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Asset ID (optional — auto if empty)</Label>
              <Input value={form.assetCode} onChange={(e) => setForm({ ...form, assetCode: e.target.value })} placeholder="Auto-generated" />
            </div>
            <div className="space-y-1.5">
              <Label>Serial Number</Label>
              <Input value={form.serialNumber} onChange={(e) => setForm({ ...form, serialNumber: e.target.value })} placeholder="SN-XXXX" />
            </div>
            <div className="space-y-1.5">
              <Label>Brand</Label>
              <Input value={form.brand} onChange={(e) => setForm({ ...form, brand: e.target.value })} placeholder="Apple / Dell / Lenovo" />
            </div>
            <div className="space-y-1.5">
              <Label>Model</Label>
              <Input value={form.model} onChange={(e) => setForm({ ...form, model: e.target.value })} placeholder="A2992" />
            </div>
            <div className="space-y-1.5">
              <Label>Condition</Label>
              <Select value={form.condition} onValueChange={(v) => setForm({ ...form, condition: v })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {CONDITIONS.map((c) => <SelectItem key={c} value={c}>{humanize(c)}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Initial Status</Label>
              <Select value={form.status} onValueChange={(v) => setForm({ ...form, status: v })}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  {['AVAILABLE', 'RESERVED', 'UNDER_MAINTENANCE', 'DAMAGED'].map((s) => (
                    <SelectItem key={s} value={s}>{humanize(s)}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Department</Label>
              <Select value={form.departmentId || 'NONE'} onValueChange={(v) => setForm({ ...form, departmentId: v === 'NONE' ? '' : v })}>
                <SelectTrigger><SelectValue placeholder="None" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="NONE">Unassigned</SelectItem>
                  {(deptsData?.departments || []).map((d: any) => (
                    <SelectItem key={d.id} value={d.id}>{d.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Location</Label>
              <Select value={form.locationId || 'NONE'} onValueChange={(v) => setForm({ ...form, locationId: v === 'NONE' ? '' : v })}>
                <SelectTrigger><SelectValue placeholder="None" /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="NONE">Not specified</SelectItem>
                  {(locsData?.locations || []).map((l: any) => (
                    <SelectItem key={l.id} value={l.id}>{l.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Purchase Date</Label>
              <Input type="date" value={form.purchaseDate} onChange={(e) => setForm({ ...form, purchaseDate: e.target.value })} />
            </div>
            <div className="space-y-1.5">
              <Label>Warranty Expiry</Label>
              <Input type="date" value={form.warrantyExpiryDate} onChange={(e) => setForm({ ...form, warrantyExpiryDate: e.target.value })} />
            </div>
            <div className="sm:col-span-2 space-y-1.5">
              <Label>Description / Notes</Label>
              <Textarea value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} placeholder="Specifications, accessories included..." />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button
              disabled={!form.name.trim() || !form.categoryId || createAsset.isPending}
              onClick={() => createAsset.mutate()}
            >
              {createAsset.isPending ? 'Saving...' : 'Register Asset'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Request / Reassignment Dialog */}
      <Dialog open={Boolean(requestTarget)} onOpenChange={(o) => !o && setRequestTarget(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {requestTarget?.currentAssignedUserId ? 'Request Asset Reassignment' : 'Request Asset'}
            </DialogTitle>
            <DialogDescription>
              {requestTarget?.assetCode} — {requestTarget?.name}
            </DialogDescription>
          </DialogHeader>
          {requestTarget?.currentAssignedUser && (
            <div className="rounded-lg border bg-amber-500/5 border-amber-500/30 p-3 text-xs space-y-1">
              <p className="font-semibold text-amber-700 dark:text-amber-300">Currently deployed asset</p>
              <p>Current Holder: <span className="font-medium">{requestTarget.currentAssignedUser.fullName}</span></p>
              {requestTarget.currentAssignedUser.department?.name && (
                <p>Department: {requestTarget.currentAssignedUser.department.name}</p>
              )}
              {requestTarget.activeDeployment?.duration?.formatted && (
                <p>Deployment Duration: {requestTarget.activeDeployment.duration.formatted}</p>
              )}
              <p className="text-muted-foreground pt-1">
                Supervisor approval routes this request to Admin. Ownership changes only after physical handover confirmation.
              </p>
            </div>
          )}
          <div className="space-y-4">
            <div className="space-y-1.5">
              <Label>Priority</Label>
              <Select value={requestPriority} onValueChange={setRequestPriority}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="LOW">Low</SelectItem>
                  <SelectItem value="NORMAL">Normal</SelectItem>
                  <SelectItem value="HIGH">High</SelectItem>
                  <SelectItem value="URGENT">Urgent</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Reason for Request *</Label>
              <Textarea
                placeholder="Explain why you need this asset..."
                value={requestReason}
                onChange={(e) => setRequestReason(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRequestTarget(null)}>Cancel</Button>
            <Button
              disabled={requestReason.trim().length < 5 || submitRequest.isPending}
              onClick={() => submitRequest.mutate()}
            >
              {submitRequest.isPending ? 'Submitting...' : 'Submit Request'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
