'use client';

import Link from 'next/link';
import { useAuth } from '@/lib/auth';
import { shipmentsApi, fleetApi, trackingApi } from '@/lib/api';
import { formatDateTime, percent, relativeTime } from '@/lib/format';
import { useApi } from '@/lib/useApi';
import { MapCanvas } from '@/components/MapCanvas';
import { StatusBadge } from '@/components/StatusBadge';
import { ErrorBanner, PageHeader, Spinner, StatCard } from '@/components/ui';

const OPS_ROLES = ['fleet_admin', 'dispatcher', 'warehouse_operator'];

export default function DashboardPage() {
  const { user } = useAuth();
  const isOps = Boolean(user && OPS_ROLES.includes(user.role));

  const shipments = useApi(() => shipmentsApi.list({ pageSize: 8 }), []);
  const ops = useApi(async () => {
    if (!isOps) return null;
    const [analytics, overview, report] = await Promise.allSettled([
      shipmentsApi.analytics(),
      fleetApi.overview(),
      trackingApi.fleetReport(),
    ]);
    return {
      analytics: analytics.status === 'fulfilled' ? analytics.value.data : null,
      overview: overview.status === 'fulfilled' ? overview.value.data : null,
      report: report.status === 'fulfilled' ? report.value.data : null,
    };
  }, [isOps]);

  const analytics = ops.data?.analytics ?? null;
  const overview = ops.data?.overview ?? null;
  const report = ops.data?.report ?? null;
  const rows = shipments.data?.data ?? [];
  const active = analytics
    ? analytics.shipments.total -
      (analytics.shipments.byStatus.delivered ?? 0) -
      (analytics.shipments.byStatus.cancelled ?? 0)
    : null;

  const mapPoints =
    report?.positions
      .filter((position) => position.lat !== null && position.lng !== null)
      .map((position) => ({
        id: position.vehicle_id,
        lat: Number(position.lat),
        lng: Number(position.lng),
        label: position.plate_number,
        status: position.moving ? 'moving' : 'idle',
        kind: 'vehicle' as const,
      })) ?? [];

  return (
    <div>
      <PageHeader
        title={`Good ${greeting()}, ${(user?.full_name ?? user?.fullName ?? 'there').split(' ')[0]}`}
        description="Live operational picture across shipments, drivers and the fleet."
        actions={
          <>
            <Link href="/track" className="btn-secondary">
              Public tracking
            </Link>
            {isOps ? (
              <Link href="/shipments" className="btn-primary">
                New shipment
              </Link>
            ) : null}
          </>
        }
      />

      <ErrorBanner message={shipments.error ?? ops.error} />

      {isOps ? (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              label="Active shipments"
              value={analytics ? active : '—'}
              hint={analytics ? `${analytics.shipments.total} total in system` : 'Loading…'}
            />
            <StatCard
              label="In transit"
              value={analytics?.shipments.byStatus.in_transit ?? '—'}
              hint="Moving between pickup and delivery"
            />
            <StatCard
              label="Delayed"
              value={analytics?.shipments.delayed ?? '—'}
              tone={(analytics?.shipments.delayed ?? 0) > 0 ? 'danger' : 'positive'}
              hint="Past promised time and still open"
            />
            <StatCard
              label="On-time rate"
              value={analytics ? percent(analytics.shipments.onTimeRate) : '—'}
              tone="positive"
              hint="Delivered before promised time"
            />
          </div>

          <div className="mt-6 grid gap-6 xl:grid-cols-3">
            <div className="card card-pad xl:col-span-2">
              <div className="mb-3 flex items-center justify-between">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">Fleet map</h2>
                  <p className="text-xs text-slate-500">
                    Latest trusted position per vehicle · refreshed from the tracking service
                  </p>
                </div>
                <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-semibold text-slate-600">
                  {report?.moving_vehicles ?? 0} moving
                </span>
              </div>
              <MapCanvas points={mapPoints} height={340} />
            </div>

            <div className="card card-pad">
              <h2 className="text-sm font-semibold text-slate-900">Fleet health</h2>
              <dl className="mt-4 space-y-3 text-sm">
                <Row label="Total vehicles" value={report?.total_vehicles ?? overview?.positions.length ?? '—'} />
                <Row label="Moving now" value={report?.moving_vehicles ?? '—'} />
                <Row label="Idle" value={report?.idle_vehicles ?? '—'} />
                <Row label="Stale positions" value={report?.stale_positions ?? '—'} />
                <Row label="Events last hour" value={report?.events_last_hour ?? '—'} />
                <Row
                  label="Average speed"
                  value={report ? `${report.average_speed_kph.toFixed(1)} km/h` : '—'}
                />
                <Row label="Open maintenance" value={overview?.openMaintenance ?? '—'} />
              </dl>
              <p className="mt-4 rounded-lg bg-slate-50 p-3 text-xs text-slate-500">
                Stale means no trusted fix in the last 10 minutes. Out-of-order or implausible
                fixes never overwrite the latest position.
              </p>
            </div>
          </div>
        </>
      ) : (
        <div className="grid gap-4 sm:grid-cols-3">
          <StatCard label="Your shipments" value={rows.length} />
          <StatCard
            label="In transit"
            value={rows.filter((row) => row.status === 'in_transit').length}
          />
          <StatCard
            label="Delivered"
            value={rows.filter((row) => row.status === 'delivered').length}
            tone="positive"
          />
        </div>
      )}

      <div className="mt-6 card">
        <div className="flex items-center justify-between px-5 py-4">
          <div>
            <h2 className="text-sm font-semibold text-slate-900">Recent shipments</h2>
            <p className="text-xs text-slate-500">Scoped to what your role is allowed to see.</p>
          </div>
          <Link href="/shipments" className="text-sm font-semibold text-brand-700 hover:underline">
            View all
          </Link>
        </div>
        {shipments.loading ? (
          <div className="p-5">
            <Spinner />
          </div>
        ) : rows.length === 0 ? (
          <p className="px-5 py-10 text-center text-sm text-slate-500">No shipments yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="table-base">
              <thead>
                <tr>
                  <th>Reference</th>
                  <th>Destination</th>
                  <th>Status</th>
                  <th>Priority</th>
                  <th>Promised</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td className="font-mono text-xs font-semibold text-slate-900">{row.reference}</td>
                    <td>
                      <p className="font-medium text-slate-800">{row.destination_city}</p>
                      <p className="text-xs text-slate-500">{row.destination_address}</p>
                    </td>
                    <td>
                      <StatusBadge status={row.status} />
                    </td>
                    <td className="capitalize">{row.priority.replace('_', ' ')}</td>
                    <td>
                      <span className={row.is_delayed ? 'font-semibold text-rose-600' : ''}>
                        {relativeTime(row.promised_at)}
                      </span>
                    </td>
                    <td className="text-right">
                      <Link
                        href={`/shipments/${row.id}`}
                        className="text-sm font-semibold text-brand-700 hover:underline"
                      >
                        Open
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <p className="mt-4 text-xs text-slate-400">
        Snapshot generated {formatDateTime(new Date())} · positions are projected from trusted GPS
        events only.
      </p>
    </div>
  );
}

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-3 border-b border-slate-100 pb-2 last:border-0">
      <dt className="text-slate-500">{label}</dt>
      <dd className="font-semibold tabular-nums text-slate-900">{value}</dd>
    </div>
  );
}

function greeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'morning';
  if (hour < 18) return 'afternoon';
  return 'evening';
}
