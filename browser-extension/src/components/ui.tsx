import React from 'react';
import { Loader2 } from 'lucide-react';

export function Spinner({ className = 'h-4 w-4' }: { className?: string }) {
  return <Loader2 className={`animate-spin ${className}`} />;
}

export function StatusPill({ status }: { status: string }) {
  const colors: Record<string, string> = {
    AVAILABLE: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/25',
    ASSIGNED: 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/25',
    RESERVED: 'bg-violet-500/15 text-violet-700 dark:text-violet-300 border-violet-500/25',
    PENDING_RETURN: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/25',
    UNDER_MAINTENANCE: 'bg-orange-500/15 text-orange-700 dark:text-orange-300 border-orange-500/25',
    DAMAGED: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/25',
    RETIRED: 'bg-slate-500/15 text-slate-600 dark:text-slate-400 border-slate-500/25',
    PENDING_SUPERVISOR_APPROVAL: 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/25',
    PENDING_ADMIN_APPROVAL: 'bg-violet-500/15 text-violet-700 dark:text-violet-300 border-violet-500/25',
    ALLOCATION_IN_PROGRESS: 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/25',
    COMPLETED: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/25',
    APPROVED: 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/25',
    REJECTED: 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/25',
    CANCELLED: 'bg-slate-500/15 text-slate-600 dark:text-slate-400 border-slate-500/25',
  };
  const label = status
    .replace(/_/g, ' ')
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());

  return (
    <span
      className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-medium whitespace-nowrap ${
        colors[status] || 'bg-slate-500/10 text-slate-600 dark:text-slate-300 border-slate-500/20'
      }`}
    >
      {label}
    </span>
  );
}

export function RolePill({ role }: { role: string }) {
  const map: Record<string, { label: string; cls: string }> = {
    SUPER_ADMIN: { label: 'Super Admin', cls: 'bg-violet-500/15 text-violet-700 dark:text-violet-300' },
    ADMIN: { label: 'Admin', cls: 'bg-sky-500/15 text-sky-700 dark:text-sky-300' },
    SUPERVISOR: { label: 'Supervisor', cls: 'bg-amber-500/15 text-amber-700 dark:text-amber-300' },
    EMPLOYEE: { label: 'Employee', cls: 'bg-slate-500/15 text-slate-700 dark:text-slate-300' },
  };
  const cfg = map[role] || { label: role, cls: 'bg-slate-500/15 text-slate-600' };
  return (
    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-semibold ${cfg.cls}`}>
      {cfg.label}
    </span>
  );
}

export function formatShortDate(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

export function formatShortTime(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
}
