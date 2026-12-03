'use client';

import { useEffect, useState } from 'react';
import { ApiError, shipmentsApi, usersApi, warehousesApi, type UserSummary } from '@/lib/api';
import type { Warehouse } from '@/lib/types';
import { ErrorBanner } from './ui';

function localInput(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(
    date.getHours(),
  )}:${pad(date.getMinutes())}`;
}

function iso(value: string): string {
  return new Date(value).toISOString();
}

const defaults = () => {
  const now = Date.now();
  return {
    pickupStart: localInput(new Date(now + 60 * 60 * 1000)),
    pickupEnd: localInput(new Date(now + 2 * 60 * 60 * 1000)),
    deliveryStart: localInput(new Date(now + 3 * 60 * 60 * 1000)),
    deliveryEnd: localInput(new Date(now + 5 * 60 * 60 * 1000)),
  };
};

export function CreateShipmentForm({
  onCreated,
  onClose,
}: {
  onCreated: () => void;
  onClose: () => void;
}) {
  const [customers, setCustomers] = useState<UserSummary[]>([]);
  const [warehouses, setWarehouses] = useState<Warehouse[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [form, setForm] = useState({
    customerId: '',
    originWarehouseId: '',
    recipientName: '',
    recipientPhone: '',
    destinationAddress: '',
    destinationCity: 'Bengaluru',
    destinationLat: '12.97',
    destinationLng: '77.64',
    priority: 'standard',
    weightKg: '50',
    volumeM3: '0.5',
    notes: '',
    ...defaults(),
  });

  useEffect(() => {
    void usersApi
      .list({ role: 'customer' })
      .then((result) => setCustomers(result.data))
      .catch(() => setCustomers([]));
    void warehousesApi
      .list({ pageSize: 100 })
      .then((result) => {
        setWarehouses(result.data);
        if (result.data[0]) {
          setForm((current) => ({ ...current, originWarehouseId: result.data[0].id }));
        }
      })
      .catch(() => setWarehouses([]));
  }, []);

  function update<K extends keyof typeof form>(key: K, value: string) {
    setForm((current) => ({ ...current, [key]: value }));
  }

  async function handleSubmit(event: React.FormEvent) {
    event.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      await shipmentsApi.create({
        customerId: form.customerId,
        originWarehouseId: form.originWarehouseId,
        recipientName: form.recipientName,
        recipientPhone: form.recipientPhone,
        destinationAddress: form.destinationAddress,
        destinationCity: form.destinationCity,
        destinationLat: Number(form.destinationLat),
        destinationLng: Number(form.destinationLng),
        priority: form.priority,
        weightKg: Number(form.weightKg),
        volumeM3: Number(form.volumeM3),
        pickupWindowStart: iso(form.pickupStart),
        pickupWindowEnd: iso(form.pickupEnd),
        deliveryWindowStart: iso(form.deliveryStart),
        deliveryWindowEnd: iso(form.deliveryEnd),
        ...(form.notes ? { notes: form.notes } : {}),
      });
      onCreated();
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Could not create the shipment.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-40 flex items-start justify-center overflow-y-auto bg-slate-900/40 p-4">
      <div className="my-8 w-full max-w-3xl rounded-2xl bg-white shadow-xl">
        <div className="flex items-center justify-between border-b border-slate-200 px-6 py-4">
          <div>
            <h2 className="text-lg font-bold text-slate-900">Create shipment</h2>
            <p className="text-xs text-slate-500">
              Capacity and delivery windows are validated before dispatch.
            </p>
          </div>
          <button type="button" className="btn-ghost" onClick={onClose}>
            Close
          </button>
        </div>

        <form className="space-y-5 p-6" onSubmit={handleSubmit}>
          <ErrorBanner message={error} onDismiss={() => setError(null)} />

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="customerId">
                Customer
              </label>
              <select
                id="customerId"
                className="input"
                required
                value={form.customerId}
                onChange={(event) => update('customerId', event.target.value)}
              >
                <option value="">Select a customer…</option>
                {customers.map((customer) => (
                  <option key={customer.id} value={customer.id}>
                    {customer.full_name} · {customer.email}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="label" htmlFor="originWarehouseId">
                Origin warehouse
              </label>
              <select
                id="originWarehouseId"
                className="input"
                required
                value={form.originWarehouseId}
                onChange={(event) => update('originWarehouseId', event.target.value)}
              >
                <option value="">Select a warehouse…</option>
                {warehouses.map((warehouse) => (
                  <option key={warehouse.id} value={warehouse.id}>
                    {warehouse.name} ({warehouse.code})
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="recipientName">
                Recipient name
              </label>
              <input
                id="recipientName"
                className="input"
                required
                value={form.recipientName}
                onChange={(event) => update('recipientName', event.target.value)}
              />
            </div>
            <div>
              <label className="label" htmlFor="recipientPhone">
                Recipient phone
              </label>
              <input
                id="recipientPhone"
                className="input"
                required
                value={form.recipientPhone}
                onChange={(event) => update('recipientPhone', event.target.value)}
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <label className="label" htmlFor="destinationAddress">
                Destination address
              </label>
              <input
                id="destinationAddress"
                className="input"
                required
                value={form.destinationAddress}
                onChange={(event) => update('destinationAddress', event.target.value)}
              />
            </div>
            <div>
              <label className="label" htmlFor="destinationCity">
                City
              </label>
              <input
                id="destinationCity"
                className="input"
                required
                value={form.destinationCity}
                onChange={(event) => update('destinationCity', event.target.value)}
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-4">
            <div>
              <label className="label" htmlFor="destinationLat">
                Latitude
              </label>
              <input
                id="destinationLat"
                className="input"
                type="number"
                step="0.0001"
                required
                value={form.destinationLat}
                onChange={(event) => update('destinationLat', event.target.value)}
              />
            </div>
            <div>
              <label className="label" htmlFor="destinationLng">
                Longitude
              </label>
              <input
                id="destinationLng"
                className="input"
                type="number"
                step="0.0001"
                required
                value={form.destinationLng}
                onChange={(event) => update('destinationLng', event.target.value)}
              />
            </div>
            <div>
              <label className="label" htmlFor="weightKg">
                Weight (kg)
              </label>
              <input
                id="weightKg"
                className="input"
                type="number"
                min="0.1"
                step="0.1"
                required
                value={form.weightKg}
                onChange={(event) => update('weightKg', event.target.value)}
              />
            </div>
            <div>
              <label className="label" htmlFor="volumeM3">
                Volume (m³)
              </label>
              <input
                id="volumeM3"
                className="input"
                type="number"
                min="0.1"
                step="0.1"
                required
                value={form.volumeM3}
                onChange={(event) => update('volumeM3', event.target.value)}
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="label" htmlFor="priority">
                Priority
              </label>
              <select
                id="priority"
                className="input"
                value={form.priority}
                onChange={(event) => update('priority', event.target.value)}
              >
                <option value="standard">Standard</option>
                <option value="express">Express</option>
                <option value="same_day">Same day</option>
              </select>
            </div>
            <div>
              <label className="label" htmlFor="notes">
                Notes
              </label>
              <input
                id="notes"
                className="input"
                value={form.notes}
                onChange={(event) => update('notes', event.target.value)}
              />
            </div>
          </div>

          <fieldset className="grid gap-4 sm:grid-cols-2">
            <legend className="label">Pickup window</legend>
            <div>
              <label className="label" htmlFor="pickupStart">
                Start
              </label>
              <input
                id="pickupStart"
                className="input"
                type="datetime-local"
                required
                value={form.pickupStart}
                onChange={(event) => update('pickupStart', event.target.value)}
              />
            </div>
            <div>
              <label className="label" htmlFor="pickupEnd">
                End
              </label>
              <input
                id="pickupEnd"
                className="input"
                type="datetime-local"
                required
                value={form.pickupEnd}
                onChange={(event) => update('pickupEnd', event.target.value)}
              />
            </div>
          </fieldset>

          <fieldset className="grid gap-4 sm:grid-cols-2">
            <legend className="label">Delivery window</legend>
            <div>
              <label className="label" htmlFor="deliveryStart">
                Start
              </label>
              <input
                id="deliveryStart"
                className="input"
                type="datetime-local"
                required
                value={form.deliveryStart}
                onChange={(event) => update('deliveryStart', event.target.value)}
              />
            </div>
            <div>
              <label className="label" htmlFor="deliveryEnd">
                End
              </label>
              <input
                id="deliveryEnd"
                className="input"
                type="datetime-local"
                required
                value={form.deliveryEnd}
                onChange={(event) => update('deliveryEnd', event.target.value)}
              />
            </div>
          </fieldset>

          <div className="flex justify-end gap-2 border-t border-slate-200 pt-4">
            <button type="button" className="btn-secondary" onClick={onClose}>
              Cancel
            </button>
            <button type="submit" className="btn-primary" disabled={submitting}>
              {submitting ? 'Creating…' : 'Create shipment'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
