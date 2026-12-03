'use client';

import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import {
  ApiError,
  fleetApi,
  routesApi,
  shipmentsApi,
} from '@/lib/api';
import { useAuth } from '@/lib/auth';
import {
  formatDateTime,
  formatDistance,
  formatMinutes,
  relativeTime,
  titleCase,
} from '@/lib/format';
import { useApi } from '@/lib/useApi';
import { MapCanvas, type MapPoint } from '@/components/MapCanvas';
import { StatusBadge } from '@/components/StatusBadge';
import { ErrorBanner, PageHeader, Spinner } from '@/components/ui';
import type { ShipmentDetail } from '@/lib/types';

const OPS_ROLES = ['fleet_admin', 'dispatcher', 'warehouse_operator'];
const DISPATCH_ROLES = ['fleet_admin', 'dispatcher'];

export default function ShipmentDetailPage() {
  const params = useParams<{ id: string }>();
  const id = params.id;
  const { user } = useAuth();
  const role = user?.role ?? 'customer';
  const canDispatch = DISPATCH_ROLES.includes(role);
  const canViewHistory = OPS_ROLES.includes(role);
  const canDeliver = canDispatch || role === 'driver';

  const [actionError, setActionError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [showProof, setShowProof] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [showCancel, setShowCancel] = useState(false);
  const [driverId, setDriverId] = useState('');
  const [vehicleId, setVehicleId] = useState('');

  const detail = useApi(() => shipmentsApi.get(id), [id]);
  const tracking = useApi(() => shipmentsApi.tracking(id, canViewHistory), [id, canViewHistory]);
  const fleet = useApi(
    async () => {
      if (!canDispatch) return null;
      const [drivers, vehicles] = await Promise.all([
        fleetApi.drivers({ pageSize: 100 }),
        fleetApi.vehicles({ pageSize: 100 }),
      ]);
      return { drivers: drivers.data, vehicles: vehicles.data };
    },
    [canDispatch],
  );

  const shipment = detail.data?.data ?? null;

  useEffect(() => {
    if (!shipment) return;
    setDriverId((current) => current || shipment.assigned_driver_id || '');
    setVehicleId((current) => current || shipment.assigned_vehicle_id || '');
  }, [shipment]);

  const mapPoints = useMemo(() => {
    if (!shipment) return [];
    const points: MapPoint[] = [
      {
        id: 'destination',
        lat: Number(shipment.destination_lat),
        lng: Number(shipment.destination_lng),
        label: 'Destination',
        kind: 'destination',
      },
    ];
    const position = tracking.data?.data?.latestPosition ?? shipment.latestPosition;
    if (position) {
      points.push({
        id: 'vehicle',
        lat: Number(position.lat),
        lng: Number(position.lng),
        label: 'Vehicle',
        kind: 'vehicle' as const,
      });
    }
    return points;
  }, [shipment, tracking.data]);

  async function run(key: string, action: () => Promise<unknown>) {
    setBusy(key);
    setActionError(null);
    try {
      await action();
      detail.reload();
      tracking.reload();
    } catch (error) {
      setActionError(error instanceof ApiError ? error.message : 'Action failed. Please retry.');
    } finally {
      setBusy(null);
    }
  }

  if (detail.loading) {
    return (
      <div className="p-6">
        <Spinner label="Loading shipment…" />
      </div>
    );
  }

  if (detail.error || !shipment) {
    return (
      <div>
        <PageHeader title="Shipment" />
        <ErrorBanner message={detail.error ?? 'Shipment not found'} />
        <Link href="/shipments" className="btn-secondary">
          Back to shipments
        </Link>
      </div>
    );
  }

  const isTerminal = ['delivered', 'cancelled'].includes(shipment.status);
  const canCaptureProof =
    canDeliver && ['assigned', 'in_transit'].includes(shipment.status) && !shipment.proof;
  const trackingView = tracking.data?.data ?? null;
  const eta = trackingView?.eta ?? null;

  return (
    <div>
      <PageHeader
        title={shipment.reference}
        description={`${shipment.recipient_name} · ${shipment.destination_city}`}
        actions={
          <>
            <Link href="/shipments" className="btn-secondary">
              Back
            </Link>
            {canDispatch ? (
              <button
                type="button"
                className="btn-secondary"
                disabled={busy !== null}
                onClick={() =>
                  run('label', async () => {
                    await shipmentsApi.label(shipment.id);
                  })
                }
              >
                {busy === 'label' ? 'Creating label…' : 'Create label'}
              </button>
            ) : null}
            {canDispatch && !isTerminal ? (
              <button
                type="button"
                className="btn-danger"
                disabled={busy !== null}
                onClick={() => setShowCancel(true)}
              >
                Cancel shipment
              </button>
            ) : null}
          </>
        }
      />

      <div className="mb-4 flex flex-wrap items-center gap-2">
        <StatusBadge status={shipment.status} />
        <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-semibold capitalize text-slate-600">
          {shipment.priority.replace('_', ' ')}
        </span>
        {shipment.is_delayed ? (
          <span className="rounded-full bg-rose-50 px-2.5 py-0.5 text-xs font-semibold text-rose-700 ring-1 ring-inset ring-rose-200">
            Delayed
          </span>
        ) : null}
        {shipment.proof ? (
          <span className="rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-200">
            Proof captured
          </span>
        ) : null}
        <span className="text-xs text-slate-500">Version {shipment.version}</span>
      </div>

      <ErrorBanner message={actionError} onDismiss={() => setActionError(null)} />

      <div className="grid gap-6 xl:grid-cols-3">
        <div className="space-y-6 xl:col-span-2">
          <section className="card card-pad">
            <h2 className="mb-4 text-sm font-semibold text-slate-900">Consignment</h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <InfoRow label="Recipient" value={shipment.recipient_name} />
              <InfoRow label="Phone" value={shipment.recipient_phone} />
              <InfoRow label="Destination" value={shipment.destination_address} />
              <InfoRow label="City" value={shipment.destination_city} />
              <InfoRow label="Weight" value={`${Number(shipment.weight_kg)} kg`} />
              <InfoRow label="Volume" value={`${Number(shipment.volume_m3)} m³`} />
              <InfoRow label="Pickup window" value={`${formatDateTime(shipment.pickup_window_start)} → ${formatDateTime(shipment.pickup_window_end)}`} />
              <InfoRow label="Delivery window" value={`${formatDateTime(shipment.delivery_window_start)} → ${formatDateTime(shipment.delivery_window_end)}`} />
              <InfoRow label="Promised" value={`${formatDateTime(shipment.promised_at)} (${relativeTime(shipment.promised_at)})`} />
              <InfoRow label="Created" value={formatDateTime(shipment.created_at)} />
              {shipment.notes ? <InfoRow label="Notes" value={shipment.notes} /> : null}
            </div>
          </section>

          <section className="card card-pad">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">Stops</h2>
              <span className="text-xs text-slate-500">{shipment.stops.length} stops</span>
            </div>
            <ol className="space-y-3">
              {shipment.stops.map((stop) => (
                <li key={stop.id} className="flex items-start gap-3 rounded-lg border border-slate-200 p-3">
                  <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full bg-slate-100 text-xs font-bold text-slate-700">
                    {stop.sequence}
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold capitalize text-slate-800">
                      {stop.stop_type}
                    </p>
                    <p className="truncate text-sm text-slate-600">{stop.address}</p>
                    <p className="text-xs text-slate-500">
                      {formatDateTime(stop.window_start)} → {formatDateTime(stop.window_end)}
                    </p>
                  </div>
                </li>
              ))}
            </ol>
          </section>

          {shipment.routePlan ? (
            <section className="card card-pad">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-900">Optimized route</h2>
                <span className="text-xs text-slate-500">{shipment.routePlan.algorithm}</span>
              </div>
              <div className="mb-3 flex flex-wrap gap-4 text-sm text-slate-600">
                <span>{formatDistance(shipment.routePlan.total_distance_km)}</span>
                <span>{formatMinutes(shipment.routePlan.total_duration_min)}</span>
                <span>Planned {formatDateTime(shipment.routePlan.planned_start_at)}</span>
              </div>
              <ol className="space-y-2">
                {shipment.routeStops.map((stop) => (
                  <li key={stop.id} className="flex items-center justify-between gap-3 rounded border border-slate-100 px-3 py-2 text-sm">
                    <span className="font-medium text-slate-800">
                      {stop.sequence}. {stop.address}
                    </span>
                    <span className="text-xs text-slate-500">
                      {formatDistance(stop.distance_from_prev_km)} · ETA {formatDateTime(stop.eta_at)}
                    </span>
                  </li>
                ))}
              </ol>
            </section>
          ) : null}

          {canViewHistory ? (
            <section className="card card-pad">
              <div className="mb-3 flex items-center justify-between">
                <h2 className="text-sm font-semibold text-slate-900">Raw GPS history</h2>
                <span className="text-xs text-slate-500">
                  Trusted fixes only update the live position
                </span>
              </div>
              {tracking.loading ? (
                <Spinner label="Loading GPS events…" />
              ) : (trackingView?.events?.length ?? 0) === 0 ? (
                <p className="text-sm text-slate-500">No GPS events recorded for this shipment.</p>
              ) : (
                <div className="max-h-72 overflow-auto">
                  <table className="table-base">
                    <thead>
                      <tr>
                        <th>Recorded</th>
                        <th>Latitude</th>
                        <th>Longitude</th>
                        <th>Speed</th>
                        <th>Source</th>
                        <th>Flag</th>
                      </tr>
                    </thead>
                    <tbody>
                      {trackingView?.events?.map((event) => (
                        <tr key={event.id}>
                          <td className="text-xs">{formatDateTime(event.recorded_at)}</td>
                          <td className="tabular-nums">{Number(event.lat).toFixed(5)}</td>
                          <td className="tabular-nums">{Number(event.lng).toFixed(5)}</td>
                          <td className="tabular-nums">{Number(event.speed_kph).toFixed(1)}</td>
                          <td className="capitalize">{event.source.replace('_', ' ')}</td>
                          <td>
                            {event.is_anomaly ? (
                              <span className="text-xs font-semibold text-rose-600">
                                {event.anomaly_reason}
                              </span>
                            ) : (
                              <span className="text-xs text-slate-400">ok</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          ) : null}

          <section className="card card-pad">
            <h2 className="mb-3 text-sm font-semibold text-slate-900">Status history</h2>
            <Timeline entries={shipment.history} />
          </section>
        </div>

        <div className="space-y-6">
          <section className="card card-pad">
            <h2 className="mb-3 text-sm font-semibold text-slate-900">Live tracking</h2>
            <MapCanvas points={mapPoints} height={220} emptyLabel="No trusted position yet" />
            <div className="mt-4 space-y-2 text-sm">
              <InfoRow
                label="Last fix"
                value={
                  trackingView?.latestPosition
                    ? formatDateTime(trackingView.latestPosition.recordedAt)
                    : shipment.latestPosition
                      ? formatDateTime(shipment.latestPosition.recorded_at)
                      : '—'
                }
              />
              <InfoRow
                label="ETA"
                value={
                  eta
                    ? `${formatMinutes(eta.etaMinutes)} · ${eta.confidence} confidence`
                    : '—'
                }
              />
              <InfoRow label="Distance left" value={eta ? formatDistance(eta.distanceKm) : '—'} />
              {trackingView?.trackingWarning ? (
                <p className="rounded bg-amber-50 p-2 text-xs text-amber-700">
                  {trackingView.trackingWarning}
                </p>
              ) : null}
            </div>
          </section>

          <section className="card card-pad">
            <h2 className="mb-3 text-sm font-semibold text-slate-900">Assignment</h2>
            <div className="space-y-2 text-sm">
              <InfoRow
                label="Driver"
                value={
                  fleet.data?.drivers.find((driver) => driver.id === shipment.assigned_driver_id)
                    ?.full_name ?? (shipment.assigned_driver_id ? 'Assigned' : 'Unassigned')
                }
              />
              <InfoRow
                label="Vehicle"
                value={
                  fleet.data?.vehicles.find((vehicle) => vehicle.id === shipment.assigned_vehicle_id)
                    ?.plate_number ?? (shipment.assigned_vehicle_id ? 'Assigned' : 'Unassigned')
                }
              />
            </div>

            {canDispatch && !isTerminal ? (
              <div className="mt-4 space-y-3 border-t border-slate-100 pt-4">
                <div>
                  <label className="label" htmlFor="assignDriver">
                    Driver
                  </label>
                  <select
                    id="assignDriver"
                    className="input"
                    value={driverId}
                    onChange={(event) => setDriverId(event.target.value)}
                  >
                    <option value="">Select driver…</option>
                    {fleet.data?.drivers.map((driver) => (
                      <option key={driver.id} value={driver.id}>
                        {driver.full_name} · {titleCase(driver.status)}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="label" htmlFor="assignVehicle">
                    Vehicle
                  </label>
                  <select
                    id="assignVehicle"
                    className="input"
                    value={vehicleId}
                    onChange={(event) => setVehicleId(event.target.value)}
                  >
                    <option value="">Select vehicle…</option>
                    {fleet.data?.vehicles.map((vehicle) => (
                      <option key={vehicle.id} value={vehicle.id}>
                        {vehicle.plate_number} · {titleCase(vehicle.status)}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    className="btn-primary"
                    disabled={!driverId || !vehicleId || busy !== null}
                    onClick={() =>
                      run('assign', () =>
                        shipmentsApi.assign(shipment.id, { driverId, vehicleId }),
                      )
                    }
                  >
                    {busy === 'assign' ? 'Assigning…' : 'Assign'}
                  </button>
                  <button
                    type="button"
                    className="btn-secondary"
                    disabled={busy !== null || !shipment.assigned_vehicle_id}
                    onClick={() =>
                      run('route', () => routesApi.optimize({ shipmentId: shipment.id }))
                    }
                  >
                    {busy === 'route' ? 'Optimizing…' : 'Optimize route'}
                  </button>
                </div>
              </div>
            ) : null}
          </section>

          <section className="card card-pad">
            <h2 className="mb-3 text-sm font-semibold text-slate-900">Delivery actions</h2>
            {shipment.proof ? (
              <div className="space-y-1 text-sm text-slate-600">
                <p>
                  <span className="font-semibold capitalize">{shipment.proof.proof_type}</span> proof
                  captured {formatDateTime(shipment.proof.captured_at)}
                </p>
                <p>Recipient: {shipment.proof.recipient_name}</p>
                {shipment.proof.file_url ? (
                  <a
                    className="text-brand-700 hover:underline"
                    href={shipment.proof.file_url}
                    target="_blank"
                    rel="noreferrer"
                  >
                    View proof file
                  </a>
                ) : null}
              </div>
            ) : (
              <p className="text-sm text-slate-500">
                No proof captured yet. Proof is required before a shipment can be delivered.
              </p>
            )}

            <div className="mt-4 flex flex-wrap gap-2">
              {canDeliver && shipment.status === 'assigned' ? (
                <button
                  type="button"
                  className="btn-primary"
                  disabled={busy !== null}
                  onClick={() =>
                    run('start', () =>
                      shipmentsApi.changeStatus(shipment.id, {
                        status: 'in_transit',
                        version: shipment.version,
                      }),
                    )
                  }
                >
                  {busy === 'start' ? 'Starting…' : 'Start transit'}
                </button>
              ) : null}
              {canCaptureProof ? (
                <button
                  type="button"
                  className="btn-primary"
                  disabled={busy !== null}
                  onClick={() => setShowProof(true)}
                >
                  Capture proof &amp; deliver
                </button>
              ) : null}
              {canDeliver && ['assigned', 'in_transit'].includes(shipment.status) ? (
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={busy !== null}
                  onClick={() =>
                    run('fail', () =>
                      shipmentsApi.changeStatus(shipment.id, {
                        status: 'failed',
                        version: shipment.version,
                        reason: 'Marked failed from control tower',
                      }),
                    )
                  }
                >
                  Mark failed
                </button>
              ) : null}
            </div>
          </section>

          {shipment.label ? (
            <section className="card card-pad">
              <h2 className="mb-2 text-sm font-semibold text-slate-900">Shipping label</h2>
              <p className="text-sm text-slate-600">Carrier: {shipment.label.carrier}</p>
              <p className="font-mono text-sm text-slate-800">{shipment.label.tracking_number}</p>
              <p className="mt-2 text-xs text-slate-500">
                Sandbox label provider unless a real provider URL is configured.
              </p>
            </section>
          ) : null}
        </div>
      </div>

      {showProof ? (
        <ProofModal
          shipment={shipment}
          onClose={() => setShowProof(false)}
          onDone={() => {
            setShowProof(false);
            detail.reload();
            tracking.reload();
          }}
        />
      ) : null}

      {showCancel ? (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/40 p-4">
          <div className="w-full max-w-md rounded-2xl bg-white p-6 shadow-xl">
            <h2 className="text-lg font-bold text-slate-900">Cancel shipment</h2>
            <p className="mt-1 text-sm text-slate-500">
              The shipment becomes terminal and any assigned resources are released.
            </p>
            <label className="label mt-4" htmlFor="cancelReason">
              Reason
            </label>
            <input
              id="cancelReason"
              className="input"
              value={cancelReason}
              onChange={(event) => setCancelReason(event.target.value)}
              placeholder="Customer changed plans"
            />
            <div className="mt-5 flex justify-end gap-2">
              <button type="button" className="btn-secondary" onClick={() => setShowCancel(false)}>
                Keep shipment
              </button>
              <button
                type="button"
                className="btn-danger"
                disabled={cancelReason.trim().length < 3 || busy !== null}
                onClick={async () => {
                  await run('cancel', () => shipmentsApi.cancel(shipment.id, cancelReason.trim()));
                  setShowCancel(false);
                }}
              >
                {busy === 'cancel' ? 'Cancelling…' : 'Confirm cancel'}
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function InfoRow({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="flex flex-col gap-0.5">
      <span className="text-xs font-semibold uppercase tracking-wide text-slate-400">{label}</span>
      <span className="text-sm text-slate-800">{value}</span>
    </div>
  );
}

function Timeline({ entries }: { entries: ShipmentDetail['history'] }) {
  if (entries.length === 0) {
    return <p className="text-sm text-slate-500">No status changes recorded yet.</p>;
  }
  return (
    <ol className="space-y-3">
      {entries.map((entry) => (
        <li key={entry.id} className="flex gap-3">
          <span className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full bg-brand-500" />
          <div>
            <p className="text-sm font-medium text-slate-800">
              {entry.from_status ? `${titleCase(entry.from_status)} → ` : ''}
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
  );
}

function ProofModal({
  shipment,
  onClose,
  onDone,
}: {
  shipment: ShipmentDetail;
  onClose: () => void;
  onDone: () => void;
}) {
  const [proofType, setProofType] = useState<'photo' | 'signature' | 'otp'>('photo');
  const [fileUrl, setFileUrl] = useState('https://proofs.routesphere.test/proof.jpg');
  const [otpCode, setOtpCode] = useState('');
  const [signatureData, setSignatureData] = useState('');
  const [recipientName, setRecipientName] = useState(shipment.recipient_name);
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await shipmentsApi.proof(shipment.id, {
        proofType,
        recipientName,
        ...(proofType === 'photo' ? { fileUrl } : {}),
        ...(proofType === 'otp' ? { otpCode } : {}),
        ...(proofType === 'signature' ? { signatureData } : {}),
        ...(notes ? { notes } : {}),
      });
      onDone();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not capture proof.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center bg-slate-900/40 p-4">
      <div className="w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl">
        <h2 className="text-lg font-bold text-slate-900">Proof of delivery</h2>
        <p className="mt-1 text-sm text-slate-500">
          Capturing proof marks {shipment.reference} as delivered.
        </p>
        <form className="mt-4 space-y-4" onSubmit={submit}>
          <ErrorBanner message={error} />
          <div>
            <label className="label" htmlFor="proofType">
              Proof type
            </label>
            <select
              id="proofType"
              className="input"
              value={proofType}
              onChange={(event) => setProofType(event.target.value as typeof proofType)}
            >
              <option value="photo">Photo</option>
              <option value="signature">Signature</option>
              <option value="otp">OTP</option>
            </select>
          </div>
          {proofType === 'photo' ? (
            <div>
              <label className="label" htmlFor="fileUrl">
                File URL
              </label>
              <input
                id="fileUrl"
                className="input"
                value={fileUrl}
                onChange={(event) => setFileUrl(event.target.value)}
                required
              />
              <p className="mt-1 text-xs text-slate-500">
                Uploads are not configured in this demo; supply a URL to a stored image.
              </p>
            </div>
          ) : null}
          {proofType === 'signature' ? (
            <div>
              <label className="label" htmlFor="signatureData">
                Signature data
              </label>
              <textarea
                id="signatureData"
                className="input"
                rows={3}
                value={signatureData}
                onChange={(event) => setSignatureData(event.target.value)}
                required
              />
            </div>
          ) : null}
          {proofType === 'otp' ? (
            <div>
              <label className="label" htmlFor="otpCode">
                OTP code
              </label>
              <input
                id="otpCode"
                className="input"
                value={otpCode}
                onChange={(event) => setOtpCode(event.target.value)}
                required
              />
              <p className="mt-1 text-xs text-slate-500">
                OTP verification is a sandbox stub in this demo.
              </p>
            </div>
          ) : null}
          <div>
            <label className="label" htmlFor="proofRecipient">
              Recipient name
            </label>
            <input
              id="proofRecipient"
              className="input"
              value={recipientName}
              onChange={(event) => setRecipientName(event.target.value)}
              required
            />
          </div>
          <div>
            <label className="label" htmlFor="proofNotes">
              Notes
            </label>
            <input
              id="proofNotes"
              className="input"
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" className="btn-secondary" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn-primary" disabled={submitting}>
              {submitting ? 'Capturing…' : 'Confirm delivery'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
