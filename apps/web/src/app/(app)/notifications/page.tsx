'use client';

import { useState } from 'react';
import { ApiError, notificationsApi } from '@/lib/api';
import { formatDateTime, titleCase } from '@/lib/format';
import { useApi } from '@/lib/useApi';
import { StatusBadge } from '@/components/StatusBadge';
import { EmptyState, ErrorBanner, PageHeader, Pagination, Spinner, StatCard } from '@/components/ui';

const STATUSES = ['queued', 'sending', 'sent', 'failed', 'dead_letter'];

export default function NotificationsPage() {
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const notifications = useApi(
    () => notificationsApi.list({ page, pageSize: 20, status: status || undefined }),
    [page, status],
  );
  const stats = useApi(() => notificationsApi.stats(), []);

  const rows = notifications.data?.data ?? [];
  const meta = notifications.data?.meta;
  const counts = stats.data?.data ?? {};

  async function retry(id: string) {
    setBusy(id);
    setError(null);
    try {
      await notificationsApi.retry(id);
      notifications.reload();
      stats.reload();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not retry the notification.');
    } finally {
      setBusy(null);
    }
  }

  return (
    <div>
      <PageHeader
        title="Notifications"
        description="Transactional outbox with BullMQ retries, dedupe keys and dead-letter handling."
      />

      <ErrorBanner message={error ?? notifications.error ?? stats.error} onDismiss={() => setError(null)} />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        {STATUSES.map((value) => (
          <StatCard
            key={value}
            label={titleCase(value)}
            value={counts[value] ?? 0}
            tone={
              value === 'failed' || value === 'dead_letter'
                ? 'danger'
                : value === 'sent'
                  ? 'positive'
                  : value === 'queued'
                    ? 'warning'
                    : 'default'
            }
          />
        ))}
      </div>

      <div className="card mt-6 overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
          <h2 className="text-sm font-semibold text-slate-900">Delivery log</h2>
          <select
            className="input max-w-[12rem]"
            aria-label="Filter by status"
            value={status}
            onChange={(event) => {
              setStatus(event.target.value);
              setPage(1);
            }}
          >
            <option value="">All statuses</option>
            {STATUSES.map((value) => (
              <option key={value} value={value}>
                {titleCase(value)}
              </option>
            ))}
          </select>
        </div>

        {notifications.loading ? (
          <div className="p-5">
            <Spinner />
          </div>
        ) : rows.length === 0 ? (
          <div className="p-5">
            <EmptyState title="No notifications" description="Notification activity will appear here." />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="table-base">
              <thead>
                <tr>
                  <th>Template</th>
                  <th>Shipment</th>
                  <th>Channel</th>
                  <th>Status</th>
                  <th>Attempts</th>
                  <th>Last error</th>
                  <th>Created</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td className="text-xs font-semibold text-slate-800">{row.template}</td>
                    <td className="font-mono text-xs">{row.reference ?? '—'}</td>
                    <td className="capitalize">{row.channel}</td>
                    <td>
                      <StatusBadge status={row.status} />
                    </td>
                    <td className="tabular-nums">{row.attempts}</td>
                    <td className="max-w-[14rem] truncate text-xs text-rose-600">
                      {row.last_error ?? '—'}
                    </td>
                    <td className="text-xs text-slate-500">{formatDateTime(row.created_at)}</td>
                    <td className="text-right">
                      {['failed', 'dead_letter'].includes(row.status) ? (
                        <button
                          type="button"
                          className="text-sm font-semibold text-brand-700 hover:underline"
                          disabled={busy === row.id}
                          onClick={() => retry(row.id)}
                        >
                          {busy === row.id ? 'Retrying…' : 'Retry'}
                        </button>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {meta ? (
          <div className="border-t border-slate-100 px-4">
            <Pagination
              page={meta.page}
              totalPages={meta.totalPages}
              total={meta.total}
              onPage={setPage}
            />
          </div>
        ) : null}
      </div>
    </div>
  );
}
