'use client';

import { useEffect, useState } from 'react';
import { ApiError, fleetApi, warehousesApi } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import {
  formatCurrencyFromCents,
  formatDate,
  formatDateTime,
  titleCase,
} from '@/lib/format';
import { useApi } from '@/lib/useApi';
import { StatusBadge } from '@/components/StatusBadge';
import { ErrorBanner, PageHeader, Spinner, StatCard } from '@/components/ui';
import type { Warehouse } from '@/lib/types';

const DRIVER_STATUSES = ['available', 'on_duty', 'off_duty', 'suspended'];

export default function FleetPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'fleet_admin';
  const canDispatch = isAdmin || user?.role === 'dispatcher';

  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [showVehicle, setShowVehicle] = useState(false);
  const [maintenanceFor, setMaintenanceFor] = useState<string | null>(null);

  const overview = useApi(() => fleetApi.overview(), []);
  const vehicles = useApi(() => fleetApi.vehicles({ pageSize: 100 }), []);
  const drivers = useApi(() => fleetApi.drivers({ pageSize: 100 }), []);
  const maintenance = useApi(() => fleetApi.maintenance({ pageSize: 100 }), []);
  const warehouses = useApi(() => warehousesApi.list({ pageSize: 100 }), []);

  function refreshAll() {
    overview.reload();
    vehicles.reload();
    drivers.reload();
    maintenance.reload();
  }

  async function updateDriver(id: string, status: string) {
    setBusy(id);
    setError(null);
    try {
      await fleetApi.updateDriver(id, { status });
      drivers.reload();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not update the driver.');
    } finally {
      setBusy(null);
    }
  }

  async function completeMaintenance(id: string) {
    setBusy(id);
    setError(null);
    try {
      await fleetApi.completeMaintenance(id, {});
      refreshAll();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not complete maintenance.');
    } finally {
      setBusy(null);
    }
  }

  const vehicleRows = vehicles.data?.data ?? [];
  const driverRows = drivers.data?.data ?? [];
  const maintenanceRows = maintenance.data?.data ?? [];

  return (
    <div>
      <PageHeader
        title="Fleet"
        description="Vehicles, drivers and maintenance. Assignment is blocked while a vehicle is in maintenance."
        actions={
          isAdmin ? (
            <button type="button" className="btn-primary" onClick={() => setShowVehicle(true)}>
              Add vehicle
            </button>
          ) : null
        }
      />

      <ErrorBanner
        message={error ?? overview.error ?? vehicles.error ?? drivers.error ?? maintenance.error}
        onDismiss={() => setError(null)}
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Vehicles" value={vehicleRows.length} />
        <StatCard
          label="Available"
          value={vehicleRows.filter((row) => row.status === 'available').length}
          tone="positive"
        />
        <StatCard
          label="On duty drivers"
          value={driverRows.filter((row) => row.status === 'on_duty').length}
        />
        <StatCard
          label="Open maintenance"
          value={overview.data?.data.openMaintenance ?? '—'}
          tone={(overview.data?.data.openMaintenance ?? 0) > 0 ? 'warning' : 'default'}
        />
      </div>

      <section className="card mt-6">
        <div className="flex items-center justify-between px-5 py-4">
          <h2 className="text-sm font-semibold text-slate-900">Vehicles</h2>
          <span className="text-xs text-slate-500">{vehicleRows.length} total</span>
        </div>
        {vehicles.loading ? (
          <div className="p-5">
            <Spinner />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="table-base">
              <thead>
                <tr>
                  <th>Plate</th>
                  <th>Type</th>
                  <th>Capacity</th>
                  <th>Status</th>
                  <th>Odometer</th>
                  <th>Insurance</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {vehicleRows.map((vehicle) => (
                  <tr key={vehicle.id}>
                    <td className="font-mono text-xs font-semibold">{vehicle.plate_number}</td>
                    <td className="capitalize">{vehicle.vehicle_type.replace('_', ' ')}</td>
                    <td>
                      {Number(vehicle.capacity_weight_kg)} kg / {Number(vehicle.capacity_volume_m3)} m³
                    </td>
                    <td>
                      <StatusBadge status={vehicle.status} />
                    </td>
                    <td className="tabular-nums">{Number(vehicle.odometer_km).toLocaleString()} km</td>
                    <td className="text-xs">{formatDate(vehicle.insurance_expires_on)}</td>
                    <td className="text-right">
                      {canDispatch && vehicle.status !== 'in_use' ? (
                        <button
                          type="button"
                          className="text-sm font-semibold text-brand-700 hover:underline"
                          onClick={() => setMaintenanceFor(vehicle.id)}
                        >
                          Schedule service
                        </button>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card mt-6">
        <div className="flex items-center justify-between px-5 py-4">
          <h2 className="text-sm font-semibold text-slate-900">Drivers</h2>
          <span className="text-xs text-slate-500">{driverRows.length} total</span>
        </div>
        {drivers.loading ? (
          <div className="p-5">
            <Spinner />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="table-base">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Phone</th>
                  <th>Warehouse</th>
                  <th>Licence expires</th>
                  <th>Vehicle</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {driverRows.map((driver) => (
                  <tr key={driver.id}>
                    <td>
                      <p className="font-medium text-slate-800">{driver.full_name}</p>
                      <p className="text-xs text-slate-500">{driver.email}</p>
                    </td>
                    <td>{driver.phone}</td>
                    <td className="text-xs">{driver.warehouse_name}</td>
                    <td className="text-xs">{formatDate(driver.license_expires_on)}</td>
                    <td className="text-xs">{driver.vehicle_plate ?? '—'}</td>
                    <td>
                      {canDispatch ? (
                        <select
                          className="input py-1 text-xs"
                          aria-label={`Status for ${driver.full_name}`}
                          value={driver.status}
                          disabled={busy === driver.id}
                          onChange={(event) => updateDriver(driver.id, event.target.value)}
                        >
                          {DRIVER_STATUSES.map((status) => (
                            <option key={status} value={status}>
                              {titleCase(status)}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <StatusBadge status={driver.status} />
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card mt-6">
        <div className="flex items-center justify-between px-5 py-4">
          <h2 className="text-sm font-semibold text-slate-900">Maintenance</h2>
          <span className="text-xs text-slate-500">{maintenanceRows.length} records</span>
        </div>
        {maintenance.loading ? (
          <div className="p-5">
            <Spinner />
          </div>
        ) : maintenanceRows.length === 0 ? (
          <p className="px-5 pb-6 text-sm text-slate-500">No maintenance records yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="table-base">
              <thead>
                <tr>
                  <th>Vehicle</th>
                  <th>Type</th>
                  <th>Description</th>
                  <th>Scheduled</th>
                  <th>Cost</th>
                  <th>Status</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {maintenanceRows.map((record) => (
                  <tr key={record.id}>
                    <td className="font-mono text-xs">{record.plate_number}</td>
                    <td className="capitalize">{record.maintenance_type}</td>
                    <td className="max-w-[16rem] truncate text-xs">{record.description}</td>
                    <td className="text-xs">{formatDateTime(record.scheduled_at)}</td>
                    <td className="text-xs">{formatCurrencyFromCents(record.cost_cents)}</td>
                    <td>
                      <StatusBadge status={record.status} />
                    </td>
                    <td className="text-right">
                      {canDispatch && ['scheduled', 'in_progress'].includes(record.status) ? (
                        <button
                          type="button"
                          className="text-sm font-semibold text-brand-700 hover:underline"
                          disabled={busy === record.id}
                          onClick={() => completeMaintenance(record.id)}
                        >
                          {busy === record.id ? 'Completing…' : 'Complete'}
                        </button>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {showVehicle ? (
        <VehicleModal
          warehouses={warehouses.data?.data ?? []}
          onClose={() => setShowVehicle(false)}
          onDone={() => {
            setShowVehicle(false);
            refreshAll();
          }}
        />
      ) : null}

      {maintenanceFor ? (
        <MaintenanceModal
          vehicleId={maintenanceFor}
          onClose={() => setMaintenanceFor(null)}
          onDone={() => {
            setMaintenanceFor(null);
            refreshAll();
          }}
        />
      ) : null}
    </div>
  );
}

function VehicleModal({
  warehouses,
  onClose,
  onDone,
}: {
  warehouses: Warehouse[];
  onClose: () => void;
  onDone: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [form, setForm] = useState({
    warehouseId: warehouses[0]?.id ?? '',
    plateNumber: '',
    vehicleType: 'van',
    capacityWeightKg: '500',
    capacityVolumeM3: '4',
    odometerKm: '0',
    insuranceExpiresOn: '',
  });

  useEffect(() => {
    if (!form.warehouseId && warehouses[0]) {
      setForm((current) => ({ ...current, warehouseId: warehouses[0].id }));
    }
  }, [warehouses, form.warehouseId]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await fleetApi.createVehicle({
        warehouseId: form.warehouseId,
        plateNumber: form.plateNumber,
        vehicleType: form.vehicleType,
        capacityWeightKg: Number(form.capacityWeightKg),
        capacityVolumeM3: Number(form.capacityVolumeM3),
        odometerKm: Number(form.odometerKm),
        ...(form.insuranceExpiresOn ? { insuranceExpiresOn: form.insuranceExpiresOn } : {}),
      });
      onDone();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not create the vehicle.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal title="Add vehicle" onClose={onClose}>
      <form className="space-y-4" onSubmit={submit}>
        <ErrorBanner message={error} />
        <div>
          <label className="label" htmlFor="v-warehouse">
            Warehouse
          </label>
          <select
            id="v-warehouse"
            className="input"
            value={form.warehouseId}
            onChange={(event) => setForm({ ...form, warehouseId: event.target.value })}
            required
          >
            {warehouses.map((warehouse) => (
              <option key={warehouse.id} value={warehouse.id}>
                {warehouse.name}
              </option>
            ))}
          </select>
        </div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="v-plate">
              Plate number
            </label>
            <input
              id="v-plate"
              className="input"
              value={form.plateNumber}
              onChange={(event) => setForm({ ...form, plateNumber: event.target.value })}
              required
            />
          </div>
          <div>
            <label className="label" htmlFor="v-type">
              Type
            </label>
            <select
              id="v-type"
              className="input"
              value={form.vehicleType}
              onChange={(event) => setForm({ ...form, vehicleType: event.target.value })}
            >
              <option value="van">Van</option>
              <option value="truck">Truck</option>
              <option value="refrigerated_truck">Refrigerated truck</option>
              <option value="motorcycle">Motorcycle</option>
            </select>
          </div>
          <div>
            <label className="label" htmlFor="v-weight">
              Capacity weight (kg)
            </label>
            <input
              id="v-weight"
              className="input"
              type="number"
              min="1"
              value={form.capacityWeightKg}
              onChange={(event) => setForm({ ...form, capacityWeightKg: event.target.value })}
              required
            />
          </div>
          <div>
            <label className="label" htmlFor="v-volume">
              Capacity volume (m³)
            </label>
            <input
              id="v-volume"
              className="input"
              type="number"
              min="0.1"
              step="0.1"
              value={form.capacityVolumeM3}
              onChange={(event) => setForm({ ...form, capacityVolumeM3: event.target.value })}
              required
            />
          </div>
          <div>
            <label className="label" htmlFor="v-odometer">
              Odometer (km)
            </label>
            <input
              id="v-odometer"
              className="input"
              type="number"
              min="0"
              value={form.odometerKm}
              onChange={(event) => setForm({ ...form, odometerKm: event.target.value })}
            />
          </div>
          <div>
            <label className="label" htmlFor="v-insurance">
              Insurance expires
            </label>
            <input
              id="v-insurance"
              className="input"
              type="date"
              value={form.insuranceExpiresOn}
              onChange={(event) => setForm({ ...form, insuranceExpiresOn: event.target.value })}
            />
          </div>
        </div>
        <ModalActions onClose={onClose} submitting={submitting} label="Add vehicle" />
      </form>
    </Modal>
  );
}

function MaintenanceModal({
  vehicleId,
  onClose,
  onDone,
}: {
  vehicleId: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [form, setForm] = useState({
    maintenanceType: 'preventive',
    description: 'Scheduled preventive service',
    scheduledAt: new Date(Date.now() + 86_400_000).toISOString().slice(0, 16),
    odometerKm: '',
    cost: '',
    vendor: '',
  });

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await fleetApi.scheduleMaintenance({
        vehicleId,
        maintenanceType: form.maintenanceType,
        description: form.description,
        scheduledAt: new Date(form.scheduledAt).toISOString(),
        ...(form.odometerKm ? { odometerKm: Number(form.odometerKm) } : {}),
        ...(form.cost ? { costCents: Math.round(Number(form.cost) * 100) } : {}),
        ...(form.vendor ? { vendor: form.vendor } : {}),
      });
      onDone();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not schedule maintenance.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Modal title="Schedule maintenance" onClose={onClose}>
      <form className="space-y-4" onSubmit={submit}>
        <ErrorBanner message={error} />
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="label" htmlFor="m-type">
              Type
            </label>
            <select
              id="m-type"
              className="input"
              value={form.maintenanceType}
              onChange={(event) => setForm({ ...form, maintenanceType: event.target.value })}
            >
              {['preventive', 'repair', 'inspection', 'tyres', 'other'].map((type) => (
                <option key={type} value={type}>
                  {titleCase(type)}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="label" htmlFor="m-when">
              Scheduled at
            </label>
            <input
              id="m-when"
              className="input"
              type="datetime-local"
              value={form.scheduledAt}
              onChange={(event) => setForm({ ...form, scheduledAt: event.target.value })}
              required
            />
          </div>
        </div>
        <div>
          <label className="label" htmlFor="m-description">
            Description
          </label>
          <input
            id="m-description"
            className="input"
            value={form.description}
            onChange={(event) => setForm({ ...form, description: event.target.value })}
            required
          />
        </div>
        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <label className="label" htmlFor="m-odometer">
              Odometer (km)
            </label>
            <input
              id="m-odometer"
              className="input"
              type="number"
              min="0"
              value={form.odometerKm}
              onChange={(event) => setForm({ ...form, odometerKm: event.target.value })}
            />
          </div>
          <div>
            <label className="label" htmlFor="m-cost">
              Cost (₹)
            </label>
            <input
              id="m-cost"
              className="input"
              type="number"
              min="0"
              value={form.cost}
              onChange={(event) => setForm({ ...form, cost: event.target.value })}
            />
          </div>
          <div>
            <label className="label" htmlFor="m-vendor">
              Vendor
            </label>
            <input
              id="m-vendor"
              className="input"
              value={form.vendor}
              onChange={(event) => setForm({ ...form, vendor: event.target.value })}
            />
          </div>
        </div>
        <ModalActions onClose={onClose} submitting={submitting} label="Schedule" />
      </form>
    </Modal>
  );
}

function Modal({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="fixed inset-0 z-40 flex items-start justify-center overflow-y-auto bg-slate-900/40 p-4">
      <div className="my-10 w-full max-w-lg rounded-2xl bg-white p-6 shadow-xl">
        <div className="mb-4 flex items-center justify-between">
          <h2 className="text-lg font-bold text-slate-900">{title}</h2>
          <button type="button" className="btn-ghost" onClick={onClose}>
            Close
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function ModalActions({
  onClose,
  submitting,
  label,
}: {
  onClose: () => void;
  submitting: boolean;
  label: string;
}) {
  return (
    <div className="flex justify-end gap-2 pt-2">
      <button type="button" className="btn-secondary" onClick={onClose}>
        Cancel
      </button>
      <button type="submit" className="btn-primary" disabled={submitting}>
        {submitting ? 'Saving…' : label}
      </button>
    </div>
  );
}
