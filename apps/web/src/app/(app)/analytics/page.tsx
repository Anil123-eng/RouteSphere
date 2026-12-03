'use client';

import { shipmentsApi, trackingApi } from '@/lib/api';
import { percent } from '@/lib/format';
import { useApi } from '@/lib/useApi';
import { ErrorBanner, PageHeader, Spinner, StatCard } from '@/components/ui';
import { StatusBadge } from '@/components/StatusBadge';

const STATUS_ORDER = ['pending', 'assigned', 'in_transit', 'delivered', 'failed', 'cancelled'];

export default function AnalyticsPage() {
  const analytics = useApi(() => shipmentsApi.analytics(), []);
  const report = useApi(() => trackingApi.fleetReport(), []);

  const summary = analytics.data?.data ?? null;
  const fleet = report.data?.data ?? null;

  return (
    <div>
      <PageHeader
        title="Analytics"
        description="Throughput, on-time performance and live fleet health across the network."
      />

      <ErrorBanner message={analytics.error ?? report.error} />

      {analytics.loading ? (
        <Spinner label="Calculating analytics…" />
      ) : !summary ? (
        <p className="text-sm text-slate-500">No analytics available.</p>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard label="Total shipments" value={summary.shipments.total} />
            <StatCard
              label="Delivered"
              value={summary.shipments.byStatus.delivered ?? 0}
              tone="positive"
            />
            <StatCard
              label="Delayed (open)"
              value={summary.shipments.delayed}
              tone={summary.shipments.delayed > 0 ? 'danger' : 'positive'}
            />
            <StatCard
              label="On-time rate"
              value={percent(summary.shipments.onTimeRate)}
              tone="positive"
              hint="Delivered at or before promised time"
            />
          </div>

          <div className="mt-6 grid gap-6 xl:grid-cols-2">
            <section className="card card-pad">
              <h2 className="mb-4 text-sm font-semibold text-slate-900">Shipments by status</h2>
              <div className="space-y-3">
                {STATUS_ORDER.map((status) => {
                  const count = summary.shipments.byStatus[status] ?? 0;
                  const ratio = summary.shipments.total
                    ? Math.round((count / summary.shipments.total) * 100)
                    : 0;
                  return (
                    <div key={status}>
                      <div className="mb-1 flex items-center justify-between text-sm">
                        <StatusBadge status={status} />
                        <span className="tabular-nums text-slate-600">
                          {count} · {ratio}%
                        </span>
                      </div>
                      <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                        <div
                          className="h-full rounded-full bg-brand-500"
                          style={{ width: `${ratio}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>

            <section className="card card-pad">
              <h2 className="mb-4 text-sm font-semibold text-slate-900">Shipments by warehouse</h2>
              {summary.byWarehouse.length === 0 ? (
                <p className="text-sm text-slate-500">No warehouse activity yet.</p>
              ) : (
                <div className="space-y-3">
                  {summary.byWarehouse.map((row) => {
                    const max = Math.max(...summary.byWarehouse.map((item) => item.count), 1);
                    return (
                      <div key={row.name}>
                        <div className="mb-1 flex items-center justify-between text-sm">
                          <span className="text-slate-700">{row.name}</span>
                          <span className="tabular-nums text-slate-600">{row.count}</span>
                        </div>
                        <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                          <div
                            className="h-full rounded-full bg-emerald-500"
                            style={{ width: `${Math.round((row.count / max) * 100)}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>

          <section className="card card-pad mt-6">
            <h2 className="mb-4 text-sm font-semibold text-slate-900">Live fleet health</h2>
            {report.loading ? (
              <Spinner label="Reading tracking service…" />
            ) : !fleet ? (
              <p className="text-sm text-slate-500">
                Tracking service is unavailable; fleet health cannot be shown.
              </p>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <Metric label="Total vehicles" value={fleet.total_vehicles} />
                <Metric label="Moving now" value={fleet.moving_vehicles} tone="text-indigo-600" />
                <Metric label="Idle" value={fleet.idle_vehicles} tone="text-amber-600" />
                <Metric label="Stale fixes" value={fleet.stale_positions} tone="text-rose-600" />
                <Metric label="Events last hour" value={fleet.events_last_hour} />
                <Metric label="Delayed shipments" value={fleet.delayed_shipments} tone="text-rose-600" />
                <Metric
                  label="Average speed"
                  value={`${fleet.average_speed_kph.toFixed(1)} km/h`}
                />
                <Metric label="Generated" value={new Date(fleet.generated_at).toLocaleTimeString()} />
              </div>
            )}
          </section>

          <p className="mt-4 text-xs text-slate-400">
            On-time rate is null until at least one shipment has been delivered. Delay detection
            runs as a scheduled job and is idempotent per shipment.
          </p>
        </>
      )}
    </div>
  );
}

function Metric({
  label,
  value,
  tone = 'text-slate-900',
}: {
  label: string;
  value: React.ReactNode;
  tone?: string;
}) {
  return (
    <div className="rounded-lg border border-slate-200 p-4">
      <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">{label}</p>
      <p className={`mt-1 text-2xl font-bold tabular-nums ${tone}`}>{value}</p>
    </div>
  );
}
