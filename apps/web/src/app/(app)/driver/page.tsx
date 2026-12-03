'use client';

import Link from 'next/link';
import { useState } from 'react';
import { ApiError, shipmentsApi } from '@/lib/api';
import { formatDateTime, relativeTime } from '@/lib/format';
import { useApi } from '@/lib/useApi';
import { StatusBadge } from '@/components/StatusBadge';
import { EmptyState, ErrorBanner, PageHeader, Spinner, StatCard } from '@/components/ui';

export default function DriverPage() {
  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const shipments = useApi(() => shipmentsApi.list({ pageSize: 50 }), []);

  const rows = shipments.data?.data ?? [];
  const active = rows.filter((row) => ['assigned', 'in_transit'].includes(row.status));
  const completed = rows.filter((row) => ['delivered', 'failed', 'cancelled'].includes(row.status));

  async function startTransit(id: string, version: number) {
    setBusy(id);
    setActionError(null);
    try {
      await shipmentsApi.changeStatus(id, { status: 'in_transit', version });
      shipments.reload();
    } catch (error) {
      setActionError(error instanceof ApiError ? error.message : 'Could not start transit.');
    } finally {
      setBusy(null);
    }
  }

  return (
    <div>
      <PageHeader
        title="Driver tasks"
        description="Your assigned deliveries, in priority order. Proof is required to close a delivery."
      />

      <ErrorBanner message={shipments.error ?? actionError} onDismiss={() => setActionError(null)} />

      <div className="mb-6 grid gap-4 sm:grid-cols-3">
        <StatCard label="Active tasks" value={active.length} />
        <StatCard
          label="In transit"
          value={rows.filter((row) => row.status === 'in_transit').length}
        />
        <StatCard
          label="Completed"
          value={rows.filter((row) => row.status === 'delivered').length}
          tone="positive"
        />
      </div>

      {shipments.loading ? (
        <Spinner label="Loading your tasks…" />
      ) : active.length === 0 ? (
        <EmptyState
          title="No active deliveries"
          description="When dispatch assigns you a shipment it will appear here."
        />
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {active.map((shipment) => (
            <article key={shipment.id} className="card card-pad">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="font-mono text-xs font-semibold text-slate-500">
                    {shipment.reference}
                  </p>
                  <h2 className="mt-1 text-lg font-bold text-slate-900">
                    {shipment.recipient_name}
                  </h2>
                  <p className="text-sm text-slate-600">{shipment.destination_address}</p>
                  <p className="text-sm text-slate-500">{shipment.destination_city}</p>
                </div>
                <StatusBadge status={shipment.status} />
              </div>

              <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                    Recipient phone
                  </dt>
                  <dd className="text-slate-800">{shipment.recipient_phone}</dd>
                </div>
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                    Promised
                  </dt>
                  <dd className={shipment.is_delayed ? 'font-semibold text-rose-600' : 'text-slate-800'}>
                    {relativeTime(shipment.promised_at)}
                  </dd>
                </div>
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                    Weight
                  </dt>
                  <dd className="text-slate-800">{Number(shipment.weight_kg)} kg</dd>
                </div>
                <div>
                  <dt className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                    Delivery window
                  </dt>
                  <dd className="text-slate-800">{formatDateTime(shipment.delivery_window_end)}</dd>
                </div>
              </dl>

              <div className="mt-4 flex flex-wrap gap-2">
                {shipment.status === 'assigned' ? (
                  <button
                    type="button"
                    className="btn-primary"
                    disabled={busy !== null}
                    onClick={() => startTransit(shipment.id, shipment.version)}
                  >
                    {busy === shipment.id ? 'Starting…' : 'Start transit'}
                  </button>
                ) : null}
                <Link href={`/shipments/${shipment.id}`} className="btn-secondary">
                  {shipment.status === 'in_transit' ? 'Capture proof & deliver' : 'Open details'}
                </Link>
              </div>
            </article>
          ))}
        </div>
      )}

      {completed.length > 0 ? (
        <div className="mt-8">
          <h2 className="mb-3 text-sm font-semibold text-slate-900">Recently closed</h2>
          <div className="card overflow-hidden">
            <table className="table-base">
              <thead>
                <tr>
                  <th>Reference</th>
                  <th>Recipient</th>
                  <th>Status</th>
                  <th>Promised</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {completed.map((row) => (
                  <tr key={row.id}>
                    <td className="font-mono text-xs">{row.reference}</td>
                    <td>{row.recipient_name}</td>
                    <td>
                      <StatusBadge status={row.status} />
                    </td>
                    <td className="text-xs text-slate-500">{formatDateTime(row.promised_at)}</td>
                    <td className="text-right">
                      <Link
                        href={`/shipments/${row.id}`}
                        className="text-sm font-semibold text-brand-700 hover:underline"
                      >
                        View
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : null}
    </div>
  );
}
