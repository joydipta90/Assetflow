import { Badge, BadgeProps } from '@/components/ui/badge';
import { humanize } from '@/lib/format';

const ASSET_STATUS_MAP: Record<string, { label: string; variant: BadgeProps['variant']; dot: string }> = {
  AVAILABLE: { label: 'Available', variant: 'success', dot: 'bg-emerald-500' },
  RESERVED: { label: 'Reserved', variant: 'purple', dot: 'bg-violet-500' },
  ASSIGNED: { label: 'Assigned', variant: 'info', dot: 'bg-sky-500' },
  PENDING_RETURN: { label: 'Pending Return', variant: 'warning', dot: 'bg-amber-500' },
  UNDER_MAINTENANCE: { label: 'Maintenance', variant: 'warning', dot: 'bg-orange-500' },
  DAMAGED: { label: 'Damaged', variant: 'danger', dot: 'bg-rose-500' },
  RETIRED: { label: 'Retired', variant: 'muted', dot: 'bg-slate-400' },
};

const REQUEST_STATUS_MAP: Record<string, { label: string; variant: BadgeProps['variant'] }> = {
  SUBMITTED: { label: 'Submitted', variant: 'secondary' },
  PENDING_SUPERVISOR_APPROVAL: { label: 'Pending Supervisor', variant: 'warning' },
  SUPERVISOR_APPROVED: { label: 'Supervisor Approved', variant: 'info' },
  PENDING_ADMIN_APPROVAL: { label: 'Pending Admin', variant: 'purple' },
  APPROVED: { label: 'Approved', variant: 'success' },
  ALLOCATION_IN_PROGRESS: { label: 'Allocation in Progress', variant: 'info' },
  COMPLETED: { label: 'Completed', variant: 'success' },
  REJECTED: { label: 'Rejected', variant: 'danger' },
  CANCELLED: { label: 'Cancelled', variant: 'muted' },
};

const ROLE_MAP: Record<string, { label: string; variant: BadgeProps['variant'] }> = {
  SUPER_ADMIN: { label: 'Super Admin', variant: 'purple' },
  ADMIN: { label: 'Admin', variant: 'info' },
  SUPERVISOR: { label: 'Supervisor', variant: 'warning' },
  EMPLOYEE: { label: 'Employee', variant: 'secondary' },
};

export function AssetStatusBadge({ status }: { status: string }) {
  const cfg = ASSET_STATUS_MAP[status] || { label: humanize(status), variant: 'muted', dot: 'bg-slate-400' };
  return (
    <Badge variant={cfg.variant}>
      <span className={`h-1.5 w-1.5 rounded-full ${cfg.dot}`} />
      {cfg.label}
    </Badge>
  );
}

export function RequestStatusBadge({ status }: { status: string }) {
  const cfg = REQUEST_STATUS_MAP[status] || { label: humanize(status), variant: 'muted' };
  return <Badge variant={cfg.variant}>{cfg.label}</Badge>;
}

export function RoleBadge({ role }: { role: string }) {
  const cfg = ROLE_MAP[role] || { label: humanize(role), variant: 'secondary' };
  return <Badge variant={cfg.variant}>{cfg.label}</Badge>;
}

export function PriorityBadge({ priority }: { priority: string }) {
  const map: Record<string, BadgeProps['variant']> = {
    LOW: 'muted',
    NORMAL: 'secondary',
    HIGH: 'warning',
    URGENT: 'danger',
  };
  return <Badge variant={map[priority] || 'secondary'}>{humanize(priority)}</Badge>;
}

export function DeploymentStatusBadge({ status }: { status: string }) {
  const map: Record<string, BadgeProps['variant']> = {
    ACTIVE: 'success',
    PENDING_RETURN: 'warning',
    RETURNED: 'muted',
    REASSIGNED: 'info',
  };
  return <Badge variant={map[status] || 'secondary'}>{humanize(status)}</Badge>;
}
