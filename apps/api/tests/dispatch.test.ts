import request from 'supertest';
import { createApp } from '../src/app';
import { db } from '../src/db';
import { detectDelayedShipments } from '../src/jobs/delayed';
import { processNotification } from '../src/jobs/notification.processor';
import { bearer, futureIso, resetDatabase, seedFixture, Fixture } from './helpers';

const app = createApp();
let fx: Fixture;

beforeEach(async () => {
  await resetDatabase();
  fx = await seedFixture();
});

describe('dispatch engine and concurrency', () => {
  it('allows only one of two concurrent assignments of the same shipment', async () => {
    const [first, second] = await Promise.all([
      request(app)
        .post(`/api/v1/shipments/${fx.shipments.pending1.id}/assign`)
        .set(bearer(fx.users.dispatcher))
        .send({ driverId: fx.drivers.driver3.id, vehicleId: fx.vehicles.van2.id }),
      request(app)
        .post(`/api/v1/shipments/${fx.shipments.pending1.id}/assign`)
        .set(bearer(fx.users.admin))
        .send({ driverId: fx.drivers.driver3.id, vehicleId: fx.vehicles.van2.id }),
    ]);
    const statuses = [first.status, second.status].sort();
    expect(statuses).toEqual([200, 409]);

    const active = await db
      .selectFrom('shipments')
      .select(['assigned_driver_id', 'status'])
      .where('id', '=', fx.shipments.pending1.id)
      .executeTakeFirstOrThrow();
    expect(active.status).toBe('assigned');
    expect(active.assigned_driver_id).toBe(fx.drivers.driver3.id);
  });

  it('prevents a driver and vehicle being double-booked under concurrency', async () => {
    const created = await request(app)
      .post('/api/v1/shipments')
      .set(bearer(fx.users.dispatcher))
      .send({
        customerId: fx.users.customer1.id,
        originWarehouseId: fx.warehouses.hub.id,
        recipientName: 'Second Recipient',
        recipientPhone: '+919855555555',
        destinationAddress: '88 Parallel Road',
        destinationCity: 'Bengaluru',
        destinationLat: 12.95,
        destinationLng: 77.62,
        priority: 'standard',
        weightKg: 50,
        volumeM3: 0.5,
        pickupWindowStart: futureIso(1),
        pickupWindowEnd: futureIso(2),
        deliveryWindowStart: futureIso(3),
        deliveryWindowEnd: futureIso(5),
      });
    expect(created.status).toBe(201);

    const [first, second] = await Promise.all([
      request(app)
        .post(`/api/v1/shipments/${fx.shipments.pending1.id}/assign`)
        .set(bearer(fx.users.dispatcher))
        .send({ driverId: fx.drivers.driver3.id, vehicleId: fx.vehicles.van2.id }),
      request(app)
        .post(`/api/v1/shipments/${created.body.data.id}/assign`)
        .set(bearer(fx.users.dispatcher))
        .send({ driverId: fx.drivers.driver3.id, vehicleId: fx.vehicles.van2.id }),
    ]);
    const statuses = [first.status, second.status].sort();
    expect(statuses).toEqual([200, 409]);

    const active = await db
      .selectFrom('shipments')
      .select((eb) => eb.fn.countAll<number>().as('count'))
      .where('assigned_driver_id', '=', fx.drivers.driver3.id)
      .where('status', 'in', ['assigned', 'in_transit'])
      .executeTakeFirstOrThrow();
    expect(Number(active.count)).toBe(1);
  });

  it('replays an idempotent assignment without applying it twice', async () => {
    const key = 'assignment-key-0001';
    const first = await request(app)
      .post(`/api/v1/shipments/${fx.shipments.pending1.id}/assign`)
      .set(bearer(fx.users.dispatcher))
      .set('Idempotency-Key', key)
      .send({ driverId: fx.drivers.driver3.id, vehicleId: fx.vehicles.van2.id });
    expect(first.status).toBe(200);

    const replay = await request(app)
      .post(`/api/v1/shipments/${fx.shipments.pending1.id}/assign`)
      .set(bearer(fx.users.dispatcher))
      .set('Idempotency-Key', key)
      .send({ driverId: fx.drivers.driver3.id, vehicleId: fx.vehicles.van2.id });
    expect(replay.status).toBe(200);
    expect(replay.body.data.version).toBe(first.body.data.version);

    const conflict = await request(app)
      .post(`/api/v1/shipments/${fx.shipments.pending1.id}/assign`)
      .set(bearer(fx.users.dispatcher))
      .set('Idempotency-Key', key)
      .send({ driverId: fx.drivers.driver1.id, vehicleId: fx.vehicles.van1.id });
    expect(conflict.status).toBe(409);

    const history = await db
      .selectFrom('shipment_status_history')
      .select((eb) => eb.fn.countAll<number>().as('count'))
      .where('shipment_id', '=', fx.shipments.pending1.id)
      .where('to_status', '=', 'assigned')
      .executeTakeFirstOrThrow();
    expect(Number(history.count)).toBe(1);
  });

  it('detects delayed shipments once and enqueues a deduplicated notification', async () => {
    const late = await db
      .insertInto('shipments')
      .values({
        reference: 'RS-2026-899999',
        customer_id: fx.users.customer1.id,
        created_by: fx.users.dispatcher.id,
        origin_warehouse_id: fx.warehouses.hub.id,
        recipient_name: 'Late Recipient',
        recipient_phone: '+919866666666',
        destination_address: 'Late Road',
        destination_city: 'Bengaluru',
        destination_lat: 12.96,
        destination_lng: 77.61,
        status: 'pending',
        priority: 'standard',
        weight_kg: 10,
        volume_m3: 0.1,
        pickup_window_start: new Date(Date.now() - 7_200_000),
        pickup_window_end: new Date(Date.now() - 5_400_000),
        delivery_window_start: new Date(Date.now() - 5_400_000),
        delivery_window_end: new Date(Date.now() - 3_600_000),
        promised_at: new Date(Date.now() - 3_600_000),
      })
      .returningAll()
      .executeTakeFirstOrThrow();

    const firstRun = await detectDelayedShipments();
    expect(firstRun.map((row) => row.id)).toContain(late.id);

    const secondRun = await detectDelayedShipments();
    expect(secondRun).toHaveLength(0);

    const notification = await db
      .selectFrom('notifications')
      .selectAll()
      .where('shipment_id', '=', late.id)
      .where('template', '=', 'shipment_delayed')
      .execute();
    expect(notification).toHaveLength(1);
    expect(notification[0].status).toBe('queued');
  });

  it('retries notification delivery and records attempts', async () => {
    const failed = await db
      .selectFrom('notifications')
      .selectAll()
      .where('status', '=', 'failed')
      .executeTakeFirstOrThrow();

    await db.updateTable('notifications').set({ attempts: 0 }).where('id', '=', failed.id).execute();

    let calls = 0;
    const provider = {
      async send() {
        calls += 1;
        if (calls < 3) throw new Error('provider timeout');
        return { providerMessageId: 'msg-123', provider: 'test' };
      },
    };

    await expect(processNotification(failed.id, provider)).rejects.toThrow('provider timeout');
    await expect(processNotification(failed.id, provider)).rejects.toThrow('provider timeout');
    const sent = await processNotification(failed.id, provider);
    expect(sent.status).toBe('sent');
    expect(calls).toBe(3);

    const row = await db
      .selectFrom('notifications')
      .selectAll()
      .where('id', '=', failed.id)
      .executeTakeFirstOrThrow();
    expect(row.status).toBe('sent');
    expect(row.attempts).toBe(3);
    expect(row.provider_message_id).toBe('msg-123');

    const replay = await processNotification(failed.id, provider);
    expect(replay).toEqual({ status: 'skipped', reason: 'already_sent' });
    expect(calls).toBe(3);
  });
});
