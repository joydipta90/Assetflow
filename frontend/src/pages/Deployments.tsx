import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { useNavigate } from 'react-router-dom';
import { Activity, Clock, Download, Search } from 'lucide-react';
import { api } from '@/lib/api';
import { useAuth } from '@/context/AuthContext';
import { formatDateTime, humanize } from '@/lib/format';
import { DeploymentStatusBadge } from '@/components/common/StatusBadge';
import { EmptyState } from '@/components/common/EmptyState';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';

export default function Deployments() {
  const { user, isSupervisor, hasPermission } = useAuth();
  const navigate = useNavigate();

  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('ALL');

  const query = new URLSearchParams({
    limit: '50',
    ...(search ? { search } : {}),
    ...(status !== 'ALL' ? { status } : {}),
  }).toString();

  const { data, isLoading } = useQuery({
    queryKey: ['deployments', query],
    queryFn: () => api.get(`/api/deployments?${query}`),
  });

  const items = data?.items || [];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="text-2xl font-bold tracking-tight">Deployment Monitor</h1>
            {isSupervisor && (
              <Badge variant={user?.monitoringMode === 'GLOBAL' ? 'success' : 'warning'}>
                {humanize(user?.monitoringMode)} Scope
              </Badge>
            )}
          </div>
          <p className="text-sm text-muted-foreground">
            Track active assignments, preserved historical handovers, and exact deployment durations.
          </p>
        </div>
        {hasPermission('reports.view') && (
          <div className="flex gap-2">
            <a href="/api/reports/export/deployments?format=csv">
              <Button variant="outline" size="sm"><Download className="h-4 w-4" /> CSV</Button>
            </a>
            <a href="/api/reports/export/deployments?format=xlsx">
              <Button variant="outline" size="sm"><Download className="h-4 w-4" /> Excel</Button>
            </a>
          </div>
        )}
      </div>

      <Card className="p-3.5 flex flex-col sm:flex-row gap-2.5">
        <div className="relative flex-1">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
          <Input
            className="pl-9"
            placeholder="Search by Asset ID, asset name, employee, or department..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
        </div>
        <Select value={status} onValueChange={setStatus}>
          <SelectTrigger className="w-full sm:w-[180px]"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="ALL">All Records</SelectItem>
            <SelectItem value="ACTIVE">Active</SelectItem>
            <SelectItem value="PENDING_RETURN">Pending Return</SelectItem>
            <SelectItem value="REASSIGNED">Reassigned (History)</SelectItem>
            <SelectItem value="RETURNED">Returned (History)</SelectItem>
          </SelectContent>
        </Select>
      </Card>

      {isLoading ? (
        <Card className="p-8 text-center text-sm text-muted-foreground">Loading deployments...</Card>
      ) : items.length === 0 ? (
        <EmptyState
          icon={Activity}
          title="No deployment records"
          description="Assignment and reassignment records within your visibility scope will appear here."
        />
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b bg-muted/50 text-left text-xs uppercase tracking-wider text-muted-foreground">
                <tr>
                  <th className="px-4 py-3">Asset</th>
                  <th className="px-4 py-3">Employee</th>
                  <th className="px-4 py-3 hidden md:table-cell">Department</th>
                  <th className="px-4 py-3">Deployed</th>
                  <th className="px-4 py-3 hidden lg:table-cell">Returned</th>
                  <th className="px-4 py-3">Duration</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {items.map((d: any) => (
                  <tr
                    key={d.id}
                    onClick={() => navigate(`/assets/${d.asset?.id}`)}
                    className="cursor-pointer hover:bg-muted/40 transition-colors"
                  >
                    <td className="px-4 py-3.5">
                      <p className="font-medium">{d.asset?.name}</p>
                      <p className="text-xs font-mono text-primary">{d.asset?.assetCode}</p>
                    </td>
                    <td className="px-4 py-3.5">
                      <p className="font-medium">{d.employee?.fullName}</p>
                      <p className="text-xs text-muted-foreground">{d.employee?.employeeId || '—'}</p>
                    </td>
                    <td className="px-4 py-3.5 hidden md:table-cell text-xs text-muted-foreground">
                      {d.departmentSnapshot || d.employee?.department?.name || '—'}
                    </td>
                    <td className="px-4 py-3.5 text-xs whitespace-nowrap">{formatDateTime(d.deployedAt)}</td>
                    <td className="px-4 py-3.5 hidden lg:table-cell text-xs whitespace-nowrap">
                      {d.returnedAt ? formatDateTime(d.returnedAt) : <span className="text-emerald-600 font-medium">Present</span>}
                    </td>
                    <td className="px-4 py-3.5 whitespace-nowrap">
                      <span className="inline-flex items-center gap-1 text-xs font-semibold">
                        <Clock className="h-3.5 w-3.5 text-primary" />
                        {d.duration?.formatted}
                      </span>
                      <p className="text-[11px] text-muted-foreground">{d.duration?.totalDays} total days</p>
                    </td>
                    <td className="px-4 py-3.5"><DeploymentStatusBadge status={d.status} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </div>
  );
}
