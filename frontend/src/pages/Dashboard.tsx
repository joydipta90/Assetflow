import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ClipboardList,
  Clock,
  Laptop,
  Package,
  RefreshCw,
  Shield,
  Users,
  Wrench,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { formatRelative, humanize } from '@/lib/format';
import { StatCard } from '@/components/common/StatCard';
import { AssetStatusBadge, RequestStatusBadge } from '@/components/common/StatusBadge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';

const STATUS_COLORS: Record<string, string> = {
  AVAILABLE: '#10b981',
  ASSIGNED: '#0ea5e9',
  RESERVED: '#8b5cf6',
  PENDING_RETURN: '#f59e0b',
  UNDER_MAINTENANCE: '#f97316',
  DAMAGED: '#ef4444',
  RETIRED: '#94a3b8',
};

export default function Dashboard() {
  const { user, isAdmin, isSupervisor } = useAuth();
  const navigate = useNavigate();

  const { data, isLoading } = useQuery({
    queryKey: ['dashboard'],
    queryFn: () => api.get('/api/reports/dashboard'),
  });

  if (isLoading) {
    return (
      <div className="space-y-6">
        <div className="space-y-2">
          <Skeleton className="h-7 w-56" />
          <Skeleton className="h-4 w-80" />
        </div>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {Array.from({ length: 8 }).map((_, i) => (
            <Skeleton key={i} className="h-28 rounded-xl" />
          ))}
        </div>
      </div>
    );
  }

  const stats = data?.stats || {};

  // ---- Admin / Super Admin Dashboard ----
  if (isAdmin) {
    const statusData = (data?.charts?.statusDistribution || []).map((x: any) => ({
      name: humanize(x.status),
      raw: x.status,
      value: x.count,
    }));
    const categoryData = (data?.charts?.categoryDistribution || []).filter((x: any) => x.count > 0);

    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Welcome back, {user?.fullName?.split(' ')[0]}</h1>
            <p className="text-sm text-muted-foreground">Real-time overview of your organization's IT assets, requests, and activity.</p>
          </div>
          <div className="flex items-center gap-2">
            <Button variant="outline" size="sm" onClick={() => navigate('/requests')}>
              <ClipboardList className="h-4 w-4" /> Review Requests
            </Button>
            <Button size="sm" onClick={() => navigate('/assets')}>
              <Laptop className="h-4 w-4" /> Manage Assets
            </Button>
          </div>
        </div>

        {/* KPI Grid */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <StatCard label="Total Assets" value={stats.totalAssets ?? 0} icon={Package} tone="primary" onClick={() => navigate('/assets')} />
          <StatCard label="Available" value={stats.availableAssets ?? 0} icon={CheckCircle2} tone="success" onClick={() => navigate('/assets?status=AVAILABLE')} />
          <StatCard label="Assigned" value={stats.assignedAssets ?? 0} icon={Laptop} tone="info" onClick={() => navigate('/assets?status=ASSIGNED')} />
          <StatCard label="Maintenance" value={stats.underMaintenance ?? 0} icon={Wrench} tone="warning" onClick={() => navigate('/assets?status=UNDER_MAINTENANCE')} />
          <StatCard label="Active Users" value={stats.totalUsers ?? 0} icon={Users} tone="default" onClick={() => navigate('/users')} />
          <StatCard label="Supervisors" value={stats.totalSupervisors ?? 0} icon={Shield} tone="purple" onClick={() => navigate('/users?role=SUPERVISOR')} />
          <StatCard label="Pending Requests" value={stats.pendingAssetRequests ?? 0} icon={ClipboardList} tone="warning" onClick={() => navigate('/requests')} />
          <StatCard label="Reassignments" value={stats.pendingReassignments ?? 0} icon={RefreshCw} tone="danger" onClick={() => navigate('/requests?type=REASSIGNMENT')} />
        </div>

        {/* Charts */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <Card className="lg:col-span-2">
            <CardHeader>
              <CardTitle>Inventory by Category</CardTitle>
              <CardDescription>Distribution of registered assets across categories</CardDescription>
            </CardHeader>
            <CardContent className="h-72">
              {categoryData.length === 0 ? (
                <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
                  No assets registered yet. Add your first asset to populate charts.
                </div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={categoryData} margin={{ top: 8, right: 12, left: -12, bottom: 8 }}>
                    <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" vertical={false} />
                    <XAxis dataKey="name" tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }} axisLine={false} tickLine={false} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11, fill: 'hsl(var(--muted-foreground))' }} axisLine={false} tickLine={false} />
                    <Tooltip
                      contentStyle={{
                        backgroundColor: 'hsl(var(--popover))',
                        border: '1px solid hsl(var(--border))',
                        borderRadius: '8px',
                        fontSize: '12px',
                      }}
                    />
                    <Bar dataKey="count" fill="hsl(var(--primary))" radius={[6, 6, 0, 0]} maxBarSize={44} />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle>Status Breakdown</CardTitle>
              <CardDescription>Current fleet lifecycle state</CardDescription>
            </CardHeader>
            <CardContent className="h-72 flex flex-col">
              {statusData.length === 0 ? (
                <div className="flex flex-1 items-center justify-center text-sm text-muted-foreground">No status data yet</div>
              ) : (
                <>
                  <div className="flex-1 min-h-0">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie data={statusData} dataKey="value" nameKey="name" innerRadius={52} outerRadius={78} paddingAngle={3}>
                          {statusData.map((entry: any) => (
                            <Cell key={entry.raw} fill={STATUS_COLORS[entry.raw] || '#64748b'} />
                          ))}
                        </Pie>
                        <Tooltip
                          contentStyle={{
                            backgroundColor: 'hsl(var(--popover))',
                            border: '1px solid hsl(var(--border))',
                            borderRadius: '8px',
                            fontSize: '12px',
                          }}
                        />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                  <div className="grid grid-cols-2 gap-x-3 gap-y-1.5 pt-2 text-xs">
                    {statusData.map((s: any) => (
                      <div key={s.raw} className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-1.5 truncate text-muted-foreground">
                          <span className="h-2 w-2 rounded-full shrink-0" style={{ backgroundColor: STATUS_COLORS[s.raw] || '#64748b' }} />
                          {s.name}
                        </span>
                        <span className="font-semibold tabular-nums">{s.value}</span>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </CardContent>
          </Card>
        </div>

        {/* Lower tables */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle>Recently Added Assets</CardTitle>
              <Button variant="ghost" size="sm" onClick={() => navigate('/assets')} className="text-xs">
                View all <ArrowRight className="h-3 w-3" />
              </Button>
            </CardHeader>
            <CardContent className="space-y-3">
              {(data?.recentlyAddedAssets || []).length === 0 ? (
                <p className="text-sm text-muted-foreground py-4 text-center">No assets added yet</p>
              ) : (
                data.recentlyAddedAssets.map((a: any) => (
                  <div
                    key={a.id}
                    onClick={() => navigate(`/assets/${a.id}`)}
                    className="flex items-center justify-between gap-2 rounded-lg p-2 -mx-2 hover:bg-muted/60 cursor-pointer transition-colors"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium truncate">{a.name}</p>
                      <p className="text-xs text-muted-foreground font-mono">{a.assetCode} · {a.category?.name}</p>
                    </div>
                    <AssetStatusBadge status={a.status} />
                  </div>
                ))
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle>Recent Assignments</CardTitle>
              <Button variant="ghost" size="sm" onClick={() => navigate('/deployments')} className="text-xs">
                Monitor <ArrowRight className="h-3 w-3" />
              </Button>
            </CardHeader>
            <CardContent className="space-y-3">
              {(data?.recentlyAssigned || []).length === 0 ? (
                <p className="text-sm text-muted-foreground py-4 text-center">No assignments yet</p>
              ) : (
                data.recentlyAssigned.map((d: any) => (
                  <div
                    key={d.id}
                    onClick={() => navigate(`/assets/${d.asset?.id}`)}
                    className="flex items-center justify-between gap-2 rounded-lg p-2 -mx-2 hover:bg-muted/60 cursor-pointer transition-colors"
                  >
                    <div className="min-w-0">
                      <p className="text-sm font-medium truncate">{d.asset?.name}</p>
                      <p className="text-xs text-muted-foreground truncate">
                        {d.employee?.fullName} · <span className="font-mono">{d.asset?.assetCode}</span>
                      </p>
                    </div>
                    <span className="text-xs text-muted-foreground shrink-0">{d.duration?.formatted}</span>
                  </div>
                ))
              )}
            </CardContent>
          </Card>

          <Card>
            <CardHeader className="flex flex-row items-center justify-between">
              <CardTitle>Recent Activity</CardTitle>
              <Button variant="ghost" size="sm" onClick={() => navigate('/audit-logs')} className="text-xs">
                Audit log <ArrowRight className="h-3 w-3" />
              </Button>
            </CardHeader>
            <CardContent className="space-y-3">
              {(data?.recentActivities || []).length === 0 ? (
                <p className="text-sm text-muted-foreground py-4 text-center">No activity logged yet</p>
              ) : (
                data.recentActivities.slice(0, 5).map((log: any) => (
                  <div key={log.id} className="space-y-0.5 text-sm">
                    <p className="leading-snug line-clamp-2">{log.summary}</p>
                    <p className="text-xs text-muted-foreground">
                      {log.actor?.fullName || 'System'} · {formatRelative(log.createdAt)}
                    </p>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>
      </div>
    );
  }

  // ---- Supervisor Dashboard ----
  if (isSupervisor) {
    return (
      <div className="space-y-6">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold tracking-tight">Supervisor Overview</h1>
            <p className="text-sm text-muted-foreground">
              Monitoring Mode:{' '}
              <span className="font-semibold text-foreground">{humanize(data?.monitoringMode || user?.monitoringMode)}</span>
            </p>
          </div>
          <Button size="sm" onClick={() => navigate('/requests')}>
            <ClipboardList className="h-4 w-4" /> Approval Queue ({stats.pendingApprovals || 0})
          </Button>
        </div>

        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <StatCard label="Pending Approvals" value={stats.pendingApprovals ?? 0} icon={AlertTriangle} tone="warning" onClick={() => navigate('/requests')} />
          <StatCard label="Monitored Members" value={stats.teamMembers ?? 0} icon={Users} tone="primary" onClick={() => navigate('/users')} />
          <StatCard label="Available Assets" value={stats.availableAssets ?? 0} icon={CheckCircle2} tone="success" onClick={() => navigate('/assets?status=AVAILABLE')} />
          <StatCard label="My Assigned Assets" value={stats.myAssets ?? 0} icon={Laptop} tone="info" onClick={() => navigate('/assets')} />
        </div>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle>Active Scoped Deployments</CardTitle>
              <CardDescription>Assets currently held by employees within your visibility scope</CardDescription>
            </div>
            <Button variant="outline" size="sm" onClick={() => navigate('/deployments')}>
              View all <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </CardHeader>
          <CardContent>
            {(data?.recentDeployments || []).length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">No active deployments in your scope.</p>
            ) : (
              <div className="divide-y">
                {data.recentDeployments.map((d: any) => (
                  <div
                    key={d.id}
                    onClick={() => navigate(`/assets/${d.asset?.id}`)}
                    className="flex items-center justify-between py-3 px-2 -mx-2 rounded-lg hover:bg-muted/50 cursor-pointer"
                  >
                    <div>
                      <p className="text-sm font-medium">
                        {d.asset?.name} <span className="font-mono text-xs text-muted-foreground">{d.asset?.assetCode}</span>
                      </p>
                      <p className="text-xs text-muted-foreground">Held by {d.employee?.fullName}</p>
                    </div>
                    <div className="flex items-center gap-2 text-xs text-muted-foreground">
                      <Clock className="h-3.5 w-3.5" />
                      {d.duration?.formatted}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    );
  }

  // ---- Employee Portal Dashboard ----
  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Hello, {user?.fullName?.split(' ')[0]}</h1>
          <p className="text-sm text-muted-foreground">Browse company assets, submit requests, and track your assigned equipment.</p>
        </div>
        <div className="flex gap-2">
          <Button variant="outline" size="sm" onClick={() => navigate('/messages')}>
            Message Supervisor
          </Button>
          <Button size="sm" onClick={() => navigate('/assets')}>
            <Package className="h-4 w-4" /> Request Asset
          </Button>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard label="My Assets" value={stats.myAssetsCount ?? 0} icon={Laptop} tone="primary" />
        <StatCard label="Available to Request" value={stats.availableAssets ?? 0} icon={CheckCircle2} tone="success" onClick={() => navigate('/assets?status=AVAILABLE')} />
        <StatCard label="Open Requests" value={stats.openRequests ?? 0} icon={ClipboardList} tone="warning" onClick={() => navigate('/requests')} />
        <StatCard label="Company Catalog" value={stats.totalAssets ?? 0} icon={Activity} tone="info" onClick={() => navigate('/assets')} />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Card>
          <CardHeader>
            <CardTitle>Assets Assigned to Me</CardTitle>
            <CardDescription>Equipment currently deployed under your account</CardDescription>
          </CardHeader>
          <CardContent className="space-y-3">
            {(data?.myAssets || []).length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">You have no assets assigned yet.</p>
            ) : (
              data.myAssets.map((a: any) => (
                <div
                  key={a.id}
                  onClick={() => navigate(`/assets/${a.id}`)}
                  className="flex items-center justify-between gap-3 rounded-lg border p-3 hover:border-primary/40 cursor-pointer transition-colors"
                >
                  <div className="min-w-0">
                    <p className="font-medium text-sm truncate">{a.name}</p>
                    <p className="text-xs text-muted-foreground font-mono">
                      {a.assetCode} · {a.category?.name}
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <AssetStatusBadge status={a.status} />
                    {a.duration && <p className="mt-1 text-[11px] text-muted-foreground">{a.duration.formatted}</p>}
                  </div>
                </div>
              ))
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="flex flex-row items-center justify-between">
            <div>
              <CardTitle>Recent Requests</CardTitle>
              <CardDescription>Track approval and handover progress</CardDescription>
            </div>
            <Button variant="ghost" size="sm" onClick={() => navigate('/requests')} className="text-xs">
              View all <ArrowRight className="h-3 w-3" />
            </Button>
          </CardHeader>
          <CardContent className="space-y-3">
            {(data?.myRecentRequests || []).length === 0 ? (
              <p className="py-8 text-center text-sm text-muted-foreground">No requests submitted yet.</p>
            ) : (
              data.myRecentRequests.map((r: any) => (
                <div key={r.id} className="flex items-center justify-between gap-3 rounded-lg border p-3">
                  <div className="min-w-0">
                    <p className="text-sm font-medium truncate">{r.asset?.name}</p>
                    <p className="text-xs text-muted-foreground font-mono">
                      {r.referenceNumber} · {humanize(r.type)}
                    </p>
                  </div>
                  <RequestStatusBadge status={r.status} />
                </div>
              ))
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
