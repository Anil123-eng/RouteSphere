'use client';

import Link from 'next/link';
import { useState } from 'react';
import { shipmentsApi } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { formatDateTime, relativeTime } from '@/lib/format';
import { useApi } from '@/lib/useApi';
import { CreateShipmentForm } from '@/components/CreateShipmentForm';
import { StatusBadge } from '@/components/StatusBadge';
import { ErrorBanner, EmptyState, PageHeader, Pagination, Spinner } from '@/components/ui';

const STATUSES = ['pending', 'assigned', 'in_transit', 'delivered', 'failed', 'cancelled'];
const PRIORITIES = ['standard', 'express', 'same_day'];

export default function ShipmentsPage() {
  const { user } = useAuth();
  const canCreate = user?.role === 'dispatcher' || user?.role === 'fleet_admin';
  const [page, setPage] = useState(1);
  const [status, setStatus] = useState('');
  const [priority, setPriority] = useState('');
  const [delayed, setDelayed] = useState(false);
  const [q, setQ] = useState('');
  const [search, setSearch] = useState('');
  const [showCreate, setShowCreate] = useState(false);

  const shipments = useApi(
    () =>
      shipmentsApi.list({
        page,
        pageSize: 20,
        status: status || undefined,
        priority: priority || undefined,
        delayed: delayed ? 'true' : undefined,
        q: search || undefined,
      }),
    [page, status, priority, delayed, search],
  );

  const rows = shipments.data?.data ?? [];
  const meta = shipments.data?.meta;

  function applySearch(event: React.FormEvent) {
    event.preventDefault();
    setPage(1);
    setSearch(q.trim());
  }

  return (
    <div>
      <PageHeader
        title="Shipments"
        description="Track every consignment from creation through proof of delivery."
        actions={
          canCreate ? (
            <button type="button" className="btn-primary" onClick={() => setShowCreate(true)}>
              New shipment
            </button>
          ) : null
        }
      />

      <ErrorBanner message={shipments.error} />

      <div className="card mb-4 p-4">
        <form className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5" onSubmit={applySearch}>
          <div>
            <label className="label" htmlFor="q">
              Search
            </label>
            <input
              id="q"
              className="input"
              placeholder="Reference, address, recipient…"
              value={q}
              onChange={(event) => setQ(event.target.value)}
            />
          </div>
          <div>
            <label className="label" htmlFor="status">
              Status
            </label>
            <select
              id="status"
              className="input"
              value={status}
              onChange={(event) => {
                setStatus(event.target.value);
                setPage(1);
              }}
            >
              <option value="">All</option>
              {STATUSES.map((value) => (
                <option key={value} value={value}>
                  {value.replace('_', ' ')}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="priority">
              Priority
            </label>
            <select
              id="priority"
              className="input"
              value={priority}
              onChange={(event) => {
                setPriority(event.target.value);
                setPage(1);
              }}
            >
              <option value="">All</option>
              {PRIORITIES.map((value) => (
                <option key={value} value={value}>
                  {value.replace('_', ' ')}
                </option>
              ))}
            </select>
          </div>
          <div className="flex items-end">
            <label className="flex items-center gap-2 pb-2 text-sm text-slate-600">
              <input
                type="checkbox"
                className="h-4 w-4 rounded border-slate-300 text-brand-600"
                checked={delayed}
                onChange={(event) => {
                  setDelayed(event.target.checked);
                  setPage(1);
                }}
              />
              Delayed only
            </label>
          </div>
          <div className="flex items-end">
            <button type="submit" className="btn-secondary w-full">
              Apply
            </button>
          </div>
        </form>
      </div>

      <div className="card overflow-hidden">
        {shipments.loading ? (
          <div className="p-6">
            <Spinner label="Loading shipments…" />
          </div>
        ) : rows.length === 0 ? (
          <div className="p-6">
            <EmptyState
              title="No shipments match these filters"
              description="Try clearing the filters or create a new shipment."
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="table-base">
              <thead>
                <tr>
                  <th>Reference</th>
                  <th>Recipient</th>
                  <th>Destination</th>
                  <th>Status</th>
                  <th>Priority</th>
                  <th>Promised</th>
                  <th>Updated</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td className="font-mono text-xs font-semibold text-slate-900">
                      <Link href={`/shipments/${row.id}`} className="hover:text-brand-700">
                        {row.reference}
                      </Link>
                    </td>
                    <td>
                      <p className="font-medium text-slate-800">{row.recipient_name}</p>
                      <p className="text-xs text-slate-500">{row.recipient_phone}</p>
                    </td>
                    <td>
                      <p className="font-medium text-slate-800">{row.destination_city}</p>
                      <p className="max-w-[16rem] truncate text-xs text-slate-500">
                        {row.destination_address}
                      </p>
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
                    <td className="text-xs text-slate-500">{formatDateTime(row.updated_at)}</td>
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

      {showCreate ? (
        <CreateShipmentForm onClose={() => setShowCreate(false)} onCreated={shipments.reload} />
      ) : null}
    </div>
  );
}
