'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { warehousesApi } from '@/lib/api';
import { formatDateTime, relativeTime } from '@/lib/format';
import { useApi } from '@/lib/useApi';
import { StatusBadge } from '@/components/StatusBadge';
import { ErrorBanner, PageHeader, Spinner, StatCard } from '@/components/ui';

export default function WarehousePage() {
  const warehouses = useApi(() => warehousesApi.list({ pageSize: 100 }), []);
  const [selectedId, setSelectedId] = useState('');

  useEffect(() => {
    if (!selectedId && warehouses.data?.data[0]) {
      setSelectedId(warehouses.data.data[0].id);
    }
  }, [warehouses.data, selectedId]);

  const overview = useApi(
    async () => {
      if (!selectedId) return null;
      return (await warehousesApi.overview(selectedId)).data;
    },
    [selectedId],
  );

  const data = overview.data;

  return (
    <div>
      <PageHeader
        title="Warehouse operations"
        description="Inbound and outbound workload, vehicle mix and open maintenance per depot."
        actions={
          warehouses.data?.data.length ? (
            <select
              className="input max-w-xs"
              aria-label="Select warehouse"
              value={selectedId}
              onChange={(event) => setSelectedId(event.target.value)}
            >
              {warehouses.data.data.map((warehouse) => (
                <option key={warehouse.id} value={warehouse.id}>
                  {warehouse.name} ({warehouse.code})
                </option>
              ))}
            </select>
          ) : null
        }
      />

      <ErrorBanner message={warehouses.error ?? overview.error} />

      {warehouses.loading || overview.loading ? (
        <Spinner label="Loading warehouse data…" />
      ) : !data ? (
        <p className="text-sm text-slate-500">No warehouses configured.</p>
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              label="Pending dispatch"
              value={data.shipmentsByStatus.pending ?? 0}
              tone="warning"
            />
            <StatCard
              label="In transit"
              value={data.shipmentsByStatus.in_transit ?? 0}
            />
            <StatCard
              label="Delivered"
              value={data.shipmentsByStatus.delivered ?? 0}
              tone="positive"
            />
            <StatCard label="Open maintenance" value={data.openMaintenance} />
          </div>

          <div className="mt-6 grid gap-6 xl:grid-cols-2">
            <section className="card">
              <div className="flex items-center justify-between px-5 py-4">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">Inbound / to dispatch</h2>
                  <p className="text-xs text-slate-500">Pending and assigned pickups</p>
                </div>
                <span className="text-xs font-semibold text-slate-500">{data.inbound.length}</span>
              </div>
              {data.inbound.length === 0 ? (
                <p className="px-5 pb-6 text-sm text-slate-500">Nothing waiting at this depot.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="table-base">
                    <thead>
                      <tr>
                        <th>Reference</th>
                        <th>Destination</th>
                        <th>Status</th>
                        <th>Pickup</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.inbound.map((row) => (
                        <tr key={row.id}>
                          <td className="font-mono text-xs">
                            <Link href={`/shipments/${row.id}`} className="hover:text-brand-700">
                              {row.reference}
                            </Link>
                          </td>
                          <td>{row.destination_city}</td>
                          <td>
                            <StatusBadge status={row.status} />
                          </td>
                          <td className="text-xs text-slate-500">
                            {formatDateTime(row.pickup_window_start)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            <section className="card">
              <div className="flex items-center justify-between px-5 py-4">
                <div>
                  <h2 className="text-sm font-semibold text-slate-900">Outbound / on the road</h2>
                  <p className="text-xs text-slate-500">Shipments currently in transit</p>
                </div>
                <span className="text-xs font-semibold text-slate-500">{data.outbound.length}</span>
              </div>
              {data.outbound.length === 0 ? (
                <p className="px-5 pb-6 text-sm text-slate-500">No vehicles out right now.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="table-base">
                    <thead>
                      <tr>
                        <th>Reference</th>
                        <th>Destination</th>
                        <th>Promised</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.outbound.map((row) => (
                        <tr key={row.id}>
                          <td className="font-mono text-xs">
                            <Link href={`/shipments/${row.id}`} className="hover:text-brand-700">
                              {row.reference}
                            </Link>
                          </td>
                          <td>{row.destination_city}</td>
                          <td className={row.is_delayed ? 'text-xs font-semibold text-rose-600' : 'text-xs text-slate-500'}>
                            {relativeTime(row.promised_at)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>

          <section className="card card-pad mt-6">
            <h2 className="text-sm font-semibold text-slate-900">Vehicle availability</h2>
            <div className="mt-4 grid gap-3 sm:grid-cols-4">
              {['available', 'in_use', 'maintenance', 'retired'].map((status) => (
                <div key={status} className="rounded-lg border border-slate-200 p-3">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                    {status.replace('_', ' ')}
                  </p>
                  <p className="mt-1 text-2xl font-bold tabular-nums text-slate-900">
                    {data.vehiclesByStatus[status] ?? 0}
                  </p>
                </div>
              ))}
            </div>
          </section>
        </>
      )}
    </div>
  );
}
