'use client';

import Link from 'next/link';
import { useEffect, useState } from 'react';
import { publicApi } from '@/lib/api';
import { formatDateTime, formatDistance, formatMinutes, relativeTime, titleCase } from '@/lib/format';
import { useApi } from '@/lib/useApi';
import { StatusBadge } from './StatusBadge';
import { ErrorBanner, Spinner } from './ui';

export function PublicTrackingView({
  initialReference = '',
  initialPhone = '',
  autoLoad = false,
}: {
  initialReference?: string;
  initialPhone?: string;
  autoLoad?: boolean;
}) {
  const [reference, setReference] = useState(initialReference);
  const [phone, setPhone] = useState(initialPhone);
  const [query, setQuery] = useState<{ reference: string; phone: string } | null>(
    autoLoad && initialReference && initialPhone
      ? { reference: initialReference, phone: initialPhone }
      : null,
  );

  const tracking = useApi(
    async () => {
      if (!query) return null;
      return (await publicApi.track(query.reference, query.phone)).data;
    },
    [query?.reference, query?.phone],
  );

  useEffect(() => {
    setReference(initialReference);
    setPhone(initialPhone);
  }, [initialReference, initialPhone]);

  function submit(event: React.FormEvent) {
    event.preventDefault();
    setQuery({ reference: reference.trim().toUpperCase(), phone: phone.trim() });
  }

  const data = tracking.data;
  const timeline = data ? [...data.timeline].reverse() : [];

  return (
    <div className="mx-auto w-full max-w-2xl">
      <div className="card card-pad">
        <h1 className="text-xl font-bold text-slate-900">Track your delivery</h1>
        <p className="mt-1 text-sm text-slate-500">
          Enter your reference and the last four digits of the recipient phone number. We never
          expose full contact details on the public page.
        </p>
        <form className="mt-5 grid gap-3 sm:grid-cols-[1fr_10rem_auto]" onSubmit={submit}>
          <div>
            <label className="label" htmlFor="reference">
              Reference
            </label>
            <input
              id="reference"
              className="input font-mono"
              placeholder="RS-2026-100003"
              value={reference}
              onChange={(event) => setReference(event.target.value)}
              required
            />
          </div>
          <div>
            <label className="label" htmlFor="phone">
              Phone last 4
            </label>
            <input
              id="phone"
              className="input"
              placeholder="3333"
              inputMode="numeric"
              maxLength={4}
              value={phone}
              onChange={(event) => setPhone(event.target.value)}
              required
            />
          </div>
          <div className="flex items-end">
            <button type="submit" className="btn-primary w-full">
              Track
            </button>
          </div>
        </form>
        <p className="mt-3 text-xs text-slate-400">
          Demo: <span className="font-mono">RS-2026-100003</span> with phone last four{' '}
          <span className="font-mono">3333</span>.
        </p>
      </div>

      {tracking.error ? (
        <div className="mt-4">
          <ErrorBanner message={tracking.error} />
        </div>
      ) : null}

      {tracking.loading ? (
        <div className="mt-6 flex justify-center">
          <Spinner label="Looking up your delivery…" />
        </div>
      ) : data ? (
        <div className="mt-6 space-y-4">
          <div className="card card-pad">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <p className="font-mono text-xs font-semibold text-slate-500">{data.reference}</p>
                <h2 className="mt-1 text-2xl font-bold text-slate-900">
                  {titleCase(data.status)}
                </h2>
                <p className="text-sm text-slate-500">
                  To {data.destinationCity} · {data.recipientName}
                </p>
              </div>
              <div className="flex flex-col items-end gap-2">
                <StatusBadge status={data.status} />
                {data.isDelayed ? (
                  <span className="rounded-full bg-rose-50 px-2.5 py-0.5 text-xs font-semibold text-rose-700 ring-1 ring-inset ring-rose-200">
                    Delayed
                  </span>
                ) : null}
              </div>
            </div>

            <dl className="mt-5 grid gap-4 sm:grid-cols-3">
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                  Promised
                </dt>
                <dd className="text-sm text-slate-800">{formatDateTime(data.promisedAt)}</dd>
                <dd className="text-xs text-slate-500">{relativeTime(data.promisedAt)}</dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                  Estimated arrival
                </dt>
                <dd className="text-sm text-slate-800">
                  {data.eta ? formatMinutes(data.eta.etaMinutes) : '—'}
                </dd>
                <dd className="text-xs text-slate-500">
                  {data.eta ? `${data.eta.confidence} confidence` : 'Waiting for a live fix'}
                </dd>
              </div>
              <div>
                <dt className="text-xs font-semibold uppercase tracking-wide text-slate-400">
                  Distance remaining
                </dt>
                <dd className="text-sm text-slate-800">
                  {data.eta ? formatDistance(data.eta.distanceKm) : '—'}
                </dd>
              </div>
            </dl>

            {data.latestPosition ? (
              <p className="mt-4 rounded-lg bg-slate-50 p-3 text-xs text-slate-500">
                Last known location {Number(data.latestPosition.lat).toFixed(4)},{' '}
                {Number(data.latestPosition.lng).toFixed(4)} · updated{' '}
                {formatDateTime(data.latestPosition.recordedAt)}
              </p>
            ) : null}
          </div>

          <div className="card card-pad">
            <h3 className="mb-4 text-sm font-semibold text-slate-900">Delivery timeline</h3>
            {timeline.length === 0 ? (
              <p className="text-sm text-slate-500">No updates yet.</p>
            ) : (
              <ol className="space-y-4">
                {timeline.map((entry, index) => (
                  <li key={`${entry.to_status}-${index}`} className="flex gap-3">
                    <span className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full bg-brand-500" />
                    <div>
                      <p className="text-sm font-semibold text-slate-800">
                        {titleCase(entry.to_status)}
                      </p>
                      <p className="text-xs text-slate-500">
                        {formatDateTime(entry.created_at)}
                        {entry.reason ? ` · ${entry.reason}` : ''}
                      </p>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </div>

          <p className="text-center text-xs text-slate-400">
            Need help? Contact the sender with your reference. ·{' '}
            <Link href="/login" className="text-brand-700 hover:underline">
              Staff sign in
            </Link>
          </p>
        </div>
      ) : null}
    </div>
  );
}
