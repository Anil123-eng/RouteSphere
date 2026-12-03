import { classNames, titleCase } from '@/lib/format';

const PALETTE: Record<string, string> = {
  pending: 'bg-amber-50 text-amber-700 ring-amber-200',
  assigned: 'bg-sky-50 text-sky-700 ring-sky-200',
  in_transit: 'bg-indigo-50 text-indigo-700 ring-indigo-200',
  delivered: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  failed: 'bg-rose-50 text-rose-700 ring-rose-200',
  cancelled: 'bg-slate-100 text-slate-600 ring-slate-200',
  available: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  in_use: 'bg-indigo-50 text-indigo-700 ring-indigo-200',
  maintenance: 'bg-amber-50 text-amber-700 ring-amber-200',
  retired: 'bg-slate-100 text-slate-600 ring-slate-200',
  on_duty: 'bg-sky-50 text-sky-700 ring-sky-200',
  off_duty: 'bg-slate-100 text-slate-600 ring-slate-200',
  suspended: 'bg-rose-50 text-rose-700 ring-rose-200',
  queued: 'bg-amber-50 text-amber-700 ring-amber-200',
  sending: 'bg-sky-50 text-sky-700 ring-sky-200',
  sent: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  dead_letter: 'bg-rose-100 text-rose-800 ring-rose-200',
  scheduled: 'bg-sky-50 text-sky-700 ring-sky-200',
  in_progress: 'bg-indigo-50 text-indigo-700 ring-indigo-200',
  completed: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  low: 'bg-rose-50 text-rose-700 ring-rose-200',
  medium: 'bg-amber-50 text-amber-700 ring-amber-200',
  high: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
};

export function statusTone(status: string | null | undefined): string {
  if (!status) return 'bg-slate-100 text-slate-600 ring-slate-200';
  return PALETTE[status] ?? 'bg-slate-100 text-slate-600 ring-slate-200';
}

export function StatusBadge({
  status,
  className,
}: {
  status: string | null | undefined;
  className?: string;
}) {
  return (
    <span
      data-testid="status-badge"
      className={classNames(
        'inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset',
        statusTone(status),
        className,
      )}
    >
      {titleCase(status)}
    </span>
  );
}
