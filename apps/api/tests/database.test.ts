import crypto from 'node:crypto';
import { sql } from 'kysely';
import { db, pool } from '../src/db';
import { resetDatabase, seedFixture, Fixture } from './helpers';

let fx: Fixture;

beforeEach(async () => {
  await resetDatabase();
  fx = await seedFixture();
});

describe('database integrity and concurrency guarantees', () => {
  it('rejects duplicate GPS event ids', async () => {
    const eventId = crypto.randomUUID();
    const values = {
      event_id: eventId,
      vehicle_id: fx.vehicles.truck.id,
      shipment_id: fx.shipments.inTransit.id,
      lat: 12.97,
      lng: 77.61,
      speed_kph: 20,
      recorded_at: new Date(),
    };
    await db.insertInto('tracking_events').values(values).execute();
    await expect(
      db.insertInto('tracking_events').values({ ...values, lat: 12.98 }).execute(),
    ).rejects.toMatchObject({ code: '23505' });
  });

  it('rejects impossible coordinates at the database boundary', async () => {
    await expect(
      db
        .insertInto('tracking_events')
        .values({
          event_id: crypto.randomUUID(),
          vehicle_id: fx.vehicles.truck.id,
          lat: 123,
          lng: 77.61,
          recorded_at: new Date(),
        })
        .execute(),
    ).rejects.toMatchObject({ code: '23514' });
  });

  it('enforces the shipment state machine in the database', async () => {
    await expect(
      db
        .updateTable('shipments')
        .set({ status: 'delivered' })
        .where('id', '=', fx.shipments.pending1.id)
        .execute(),
    ).rejects.toMatchObject({ code: '23514' });

    const unchanged = await db
      .selectFrom('shipments')
      .select('status')
      .where('id', '=', fx.shipments.pending1.id)
      .executeTakeFirstOrThrow();
    expect(unchanged.status).toBe('pending');
  });

  it('requires driver and vehicle for active shipments', async () => {
    await expect(
      db
        .insertInto('shipments')
        .values({
          reference: 'RS-2026-777777',
          customer_id: fx.users.customer1.id,
          created_by: fx.users.dispatcher.id,
          origin_warehouse_id: fx.warehouses.hub.id,
          recipient_name: 'No Driver',
          recipient_phone: '+919800000000',
          destination_address: 'Nowhere',
          destination_city: 'Bengaluru',
          destination_lat: 12.9,
          destination_lng: 77.5,
          status: 'assigned',
          priority: 'standard',
          weight_kg: 1,
          volume_m3: 1,
          pickup_window_start: new Date(),
          pickup_window_end: new Date(Date.now() + 3_600_000),
          delivery_window_start: new Date(Date.now() + 3_600_000),
          delivery_window_end: new Date(Date.now() + 7_200_000),
          promised_at: new Date(Date.now() + 7_200_000),
        })
        .execute(),
    ).rejects.toMatchObject({ code: '23514' });
  });

  it('prevents one driver being active on two shipments', async () => {
    await expect(
      db
        .insertInto('shipments')
        .values({
          reference: 'RS-2026-777778',
          customer_id: fx.users.customer1.id,
          created_by: fx.users.dispatcher.id,
          origin_warehouse_id: fx.warehouses.hub.id,
          recipient_name: 'Double Booked',
          recipient_phone: '+919800000000',
          destination_address: 'Double Road',
          destination_city: 'Bengaluru',
          destination_lat: 12.9,
          destination_lng: 77.5,
          status: 'assigned',
          priority: 'standard',
          weight_kg: 1,
          volume_m3: 1,
          pickup_window_start: new Date(),
          pickup_window_end: new Date(Date.now() + 3_600_000),
          delivery_window_start: new Date(Date.now() + 3_600_000),
          delivery_window_end: new Date(Date.now() + 7_200_000),
          promised_at: new Date(Date.now() + 7_200_000),
          assigned_driver_id: fx.drivers.driver1.id,
          assigned_vehicle_id: fx.vehicles.van2.id,
        })
        .execute(),
    ).rejects.toMatchObject({ code: '23505' });
  });

  it('rejects foreign keys that do not exist', async () => {
    await expect(
      db
        .insertInto('shipments')
        .values({
          reference: 'RS-2026-777779',
          customer_id: crypto.randomUUID(),
          created_by: fx.users.dispatcher.id,
          origin_warehouse_id: fx.warehouses.hub.id,
          recipient_name: 'Ghost',
          recipient_phone: '+919800000000',
          destination_address: 'Ghost Road',
          destination_city: 'Bengaluru',
          destination_lat: 12.9,
          destination_lng: 77.5,
          priority: 'standard',
          weight_kg: 1,
          volume_m3: 1,
          pickup_window_start: new Date(),
          pickup_window_end: new Date(Date.now() + 3_600_000),
          delivery_window_start: new Date(Date.now() + 3_600_000),
          delivery_window_end: new Date(Date.now() + 7_200_000),
          promised_at: new Date(Date.now() + 7_200_000),
        })
        .execute(),
    ).rejects.toMatchObject({ code: '23503' });
  });

  it('never regresses the latest-position projection with an older event', async () => {
    const newerEvent = crypto.randomUUID();
    const olderEvent = crypto.randomUUID();
    const now = new Date();
    const older = new Date(now.getTime() - 3_600_000);

    await db
      .insertInto('tracking_events')
      .values([
        {
          event_id: newerEvent,
          vehicle_id: fx.vehicles.truck.id,
          lat: 12.99,
          lng: 77.70,
          speed_kph: 30,
          recorded_at: now,
        },
        {
          event_id: olderEvent,
          vehicle_id: fx.vehicles.truck.id,
          lat: 12.10,
          lng: 77.10,
          speed_kph: 30,
          recorded_at: older,
        },
      ])
      .execute();

    await sql`
      INSERT INTO vehicle_positions (vehicle_id, event_id, lat, lng, speed_kph, recorded_at)
      VALUES (${fx.vehicles.truck.id}, ${newerEvent}, 12.99, 77.70, 30, ${now})
      ON CONFLICT (vehicle_id) DO UPDATE SET
        event_id = EXCLUDED.event_id, lat = EXCLUDED.lat, lng = EXCLUDED.lng,
        recorded_at = EXCLUDED.recorded_at
      WHERE EXCLUDED.recorded_at > vehicle_positions.recorded_at
    `.execute(db);

    await sql`
      INSERT INTO vehicle_positions (vehicle_id, event_id, lat, lng, speed_kph, recorded_at)
      VALUES (${fx.vehicles.truck.id}, ${olderEvent}, 12.10, 77.10, 30, ${older})
      ON CONFLICT (vehicle_id) DO UPDATE SET
        event_id = EXCLUDED.event_id, lat = EXCLUDED.lat, lng = EXCLUDED.lng,
        recorded_at = EXCLUDED.recorded_at
      WHERE EXCLUDED.recorded_at > vehicle_positions.recorded_at
    `.execute(db);

    const position = await db
      .selectFrom('vehicle_positions')
      .selectAll()
      .where('vehicle_id', '=', fx.vehicles.truck.id)
      .executeTakeFirstOrThrow();
    expect(position.event_id).toBe(newerEvent);
    expect(position.lat).toBeCloseTo(12.99);
  });

  it('rolls back multi-step transactions atomically', async () => {
    await expect(
      db.transaction().execute(async (trx) => {
        await trx
          .insertInto('users')
          .values({
            email: 'rollback@test.local',
            password_hash: 'x',
            full_name: 'Rollback User',
            role: 'dispatcher',
          })
          .execute();
        throw new Error('force rollback');
      }),
    ).rejects.toThrow('force rollback');

    const count = await db
      .selectFrom('users')
      .select((eb) => eb.fn.countAll<number>().as('count'))
      .where('email', '=', 'rollback@test.local')
      .executeTakeFirstOrThrow();
    expect(Number(count.count)).toBe(0);
  });

  it('has the indexes required for dispatch and tracking queries', async () => {
    const result = await pool.query<{ indexname: string }>(
      `SELECT indexname FROM pg_indexes WHERE schemaname = 'public'`,
    );
    const names = result.rows.map((row) => row.indexname);
    expect(names).toEqual(
      expect.arrayContaining([
        'shipments_active_driver_uq',
        'shipments_active_vehicle_uq',
        'shipments_status_promised_idx',
        'tracking_events_vehicle_recorded_idx',
        'tracking_events_shipment_recorded_idx',
        'vehicle_positions_recorded_idx',
        'notifications_status_next_idx',
      ]),
    );
  });
});
