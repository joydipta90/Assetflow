import { LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';

export function StatCard({
  label,
  value,
  subtext,
  icon: Icon,
  tone = 'default',
  onClick,
}: {
  label: string;
  value: number | string;
  subtext?: string;
  icon: LucideIcon;
  tone?: 'default' | 'primary' | 'success' | 'warning' | 'info' | 'danger' | 'purple';
  onClick?: () => void;
}) {
  const tones = {
    default: 'bg-muted text-muted-foreground',
    primary: 'bg-primary/10 text-primary',
    success: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
    warning: 'bg-amber-500/10 text-amber-600 dark:text-amber-400',
    info: 'bg-sky-500/10 text-sky-600 dark:text-sky-400',
    danger: 'bg-rose-500/10 text-rose-600 dark:text-rose-400',
    purple: 'bg-violet-500/10 text-violet-600 dark:text-violet-400',
  };

  return (
    <div
      onClick={onClick}
      className={cn(
        'group relative rounded-xl border bg-card p-5 transition-all hover:border-primary/30 hover:shadow-sm',
        onClick && 'cursor-pointer'
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium uppercase tracking-wider text-muted-foreground">{label}</p>
          <p className="mt-2 text-2xl font-bold tracking-tight tabular-nums">{value}</p>
          {subtext && <p className="mt-1 text-xs text-muted-foreground truncate">{subtext}</p>}
        </div>
        <div className={cn('flex h-9 w-9 shrink-0 items-center justify-center rounded-lg', tones[tone])}>
          <Icon className="h-4.5 w-4.5" />
        </div>
      </div>
    </div>
  );
}
