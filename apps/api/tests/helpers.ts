import bcrypt from 'bcryptjs';
import crypto from 'node:crypto';
import { sql } from 'kysely';
import { db } from '../src/db';
import { User } from '../src/db/types';
import { signAccessToken } from '../src/modules/auth/tokens';

const TABLES = [
  'job_failures',
  'idempotency_keys',
  'webhook_events',
  'notifications',
  'maintenance_records',
  'delivery_proofs',
  'shipment_status_history',
  'vehicle_positions',
  'tracking_events',
  'route_stops',
  'route_plans',
  'shipment_stops',
  'shipping_labels',
  'shipments',
  'drivers',
  'vehicles',
  'warehouses',
  'refresh_tokens',
  'users',
];

export async function resetDatabase(): Promise<void> {
  await sql`TRUNCATE TABLE ${sql.join(
    TABLES.map((table) => sql.table(table)),
    sql`, `,
  )} CASCADE`.execute(db);
}

export const PASSWORD = 'Password123!';

export interface Fixture {
  users: {
    admin: User;
    dispatcher: User;
    driver1: User;
    driver2: User;
    driver3: User;
    warehouse: User;
    customer1: User;
    customer2: User;
  };
  warehouses: { hub: any; west: any };
  vehicles: { van1: any; truck: any; van2: any; reefer: any };
  drivers: { driver1: any; driver2: any; driver3: any };
  shipments: {
    pending1: any;
    heavy: any;
    assigned: any;
    inTransit: any;
    delivered: any;
    cancelled: any;
    failed: any;
  };
}

const hours = (value: number) => new Date(Date.now() + value * 3_600_000);
const days = (value: number) => new Date(Date.now() + value * 86_400_000).toISOString().slice(0, 10);

export async function seedFixture(): Promise<Fixture> {
  const passwordHash = bcrypt.hashSync(PASSWORD, 4);

  const userRows = await Promise.all(
    [
      ['admin@test.local', 'Test Admin', 'fleet_admin', null, null],
      ['dispatcher@test.local', 'Test Dispatcher', 'dispatcher', null, null],
      ['driver1@test.local', 'Test Driver One', 'driver', '+919800000001', null],
      ['driver2@test.local', 'Test Driver Two', 'driver', '+919800000002', null],
      ['driver3@test.local', 'Test Driver Three', 'driver', '+919800000003', null],
      ['warehouse@test.local', 'Test Warehouse', 'warehouse_operator', null, null],
      ['customer1@test.local', 'Test Customer One', 'customer', '+919811111111', null],
      ['customer2@test.local', 'Test Customer Two', 'customer', '+919822222222', null],
    ].map(([email, name, role, phone, warehouseId]) =>
      db
        .insertInto('users')
        .values({
          email: email as string,
          password_hash: passwordHash,
          full_name: name as string,
          role: role as any,
          phone: phone as string | null,
          warehouse_id: warehouseId as string | null,
        })
        .returningAll()
        .executeTakeFirstOrThrow(),
    ),
  );
  const [admin, dispatcher, driverUser1, driverUser2, driverUser3, warehouseUser, customer1, customer2] =
    userRows;

  const hub = await db
    .insertInto('warehouses')
    .values({
      name: 'Test Central Hub',
      code: 'TST-HUB',
      address_line: '1 Test Hub Road',
      city: 'Bengaluru',
      lat: 12.97,
      lng: 77.60,
      timezone: 'Asia/Kolkata',
    })
    .returningAll()
    .executeTakeFirstOrThrow();

  const west = await db
    .insertInto('warehouses')
    .values({
      name: 'Test West Depot',
      code: 'TST-WEST',
      address_line: '2 Test West Road',
      city: 'Bengaluru',
      lat: 12.95,
      lng: 77.50,
      timezone: 'Asia/Kolkata',
    })
    .returningAll()
    .executeTakeFirstOrThrow();

  await db.updateTable('users').set({ warehouse_id: hub.id }).where('id', '=', warehouseUser.id).execute();

  const van1 = await db
    .insertInto('vehicles')
    .values({
      warehouse_id: hub.id,
      plate_number: 'TST-VAN-1',
      vehicle_type: 'van',
      capacity_weight_kg: 500,
      capacity_volume_m3: 4.5,
      status: 'in_use',
      odometer_km: 10_000,
      insurance_expires_on: days(200),
    })
    .returningAll()
    .executeTakeFirstOrThrow();

  const truck = await db
    .insertInto('vehicles')
    .values({
      warehouse_id: hub.id,
      plate_number: 'TST-TRUCK-1',
      vehicle_type: 'truck',
      capacity_weight_kg: 2000,
      capacity_volume_m3: 15,
      status: 'in_use',
      odometer_km: 50_000,
      insurance_expires_on: days(200),
    })
    .returningAll()
    .executeTakeFirstOrThrow();

  const van2 = await db
    .insertInto('vehicles')
    .values({
      warehouse_id: hub.id,
      plate_number: 'TST-VAN-2',
      vehicle_type: 'van',
      capacity_weight_kg: 800,
      capacity_volume_m3: 6,
      status: 'available',
      odometer_km: 5_000,
      insurance_expires_on: days(200),
    })
    .returningAll()
    .executeTakeFirstOrThrow();

  const reefer = await db
    .insertInto('vehicles')
    .values({
      warehouse_id: west.id,
      plate_number: 'TST-REEFER-1',
      vehicle_type: 'refrigerated_truck',
      capacity_weight_kg: 1500,
      capacity_volume_m3: 10,
      status: 'available',
      odometer_km: 20_000,
      insurance_expires_on: days(200),
    })
    .returningAll()
    .executeTakeFirstOrThrow();

  const driver1 = await db
    .insertInto('drivers')
    .values({
      user_id: driverUser1.id,
      warehouse_id: hub.id,
      license_number: 'TST-DL-1',
      license_expires_on: days(400),
      phone: '+919800000001',
      status: 'on_duty',
      current_vehicle_id: van1.id,
    })
    .returningAll()
    .executeTakeFirstOrThrow();

  const driver2 = await db
    .insertInto('drivers')
    .values({
      user_id: driverUser2.id,
      warehouse_id: hub.id,
      license_number: 'TST-DL-2',
      license_expires_on: days(400),
      phone: '+919800000002',
      status: 'on_duty',
      current_vehicle_id: truck.id,
    })
    .returningAll()
    .executeTakeFirstOrThrow();

  const driver3 = await db
    .insertInto('drivers')
    .values({
      user_id: driverUser3.id,
      warehouse_id: hub.id,
      license_number: 'TST-DL-3',
      license_expires_on: days(400),
      phone: '+919800000003',
      status: 'available',
      current_vehicle_id: null,
    })
    .returningAll()
    .executeTakeFirstOrThrow();

  let reference = 800_001;
  const insertShipment = async (values: Record<string, unknown>) => {
    const shipment = await db
      .insertInto('shipments')
      .values({
        reference: `RS-2026-${reference++}`,
        customer_id: customer1.id,
        created_by: dispatcher.id,
        origin_warehouse_id: hub.id,
        recipient_name: 'Test Recipient',
        recipient_phone: '+919833333333',
        destination_address: '42 Test Avenue',
        destination_city: 'Bengaluru',
        destination_lat: 12.98,
        destination_lng: 77.64,
        priority: 'standard',
        weight_kg: 100,
        volume_m3: 1,
        pickup_window_start: hours(-1),
        pickup_window_end: hours(1),
        delivery_window_start: hours(1),
        delivery_window_end: hours(3),
        promised_at: hours(3),
        ...values,
      } as any)
      .returningAll()
      .executeTakeFirstOrThrow();

    await db
      .insertInto('shipment_stops')
      .values([
        {
          shipment_id: shipment.id,
          sequence: 1,
          stop_type: 'pickup',
          address: '1 Test Hub Road',
          lat: hub.lat,
          lng: hub.lng,
          window_start: shipment.pickup_window_start,
          window_end: shipment.pickup_window_end,
        },
        {
          shipment_id: shipment.id,
          sequence: 2,
          stop_type: 'delivery',
          address: shipment.destination_address,
          lat: shipment.destination_lat,
          lng: shipment.destination_lng,
          window_start: shipment.delivery_window_start,
          window_end: shipment.delivery_window_end,
        },
      ])
      .execute();
    return shipment;
  };

  const pending1 = await insertShipment({
    priority: 'express',
    promised_at: hours(2),
  });
  const heavy = await insertShipment({
    weight_kg: 900,
    volume_m3: 5,
    promised_at: hours(4),
  });
  const assigned = await insertShipment({
    status: 'assigned',
    assigned_driver_id: driver1.id,
    assigned_vehicle_id: van1.id,
    promised_at: hours(1),
  });
  const inTransit = await insertShipment({
    customer_id: customer2.id,
    status: 'in_transit',
    assigned_driver_id: driver2.id,
    assigned_vehicle_id: truck.id,
    weight_kg: 500,
    volume_m3: 3,
    promised_at: hours(0.5),
    is_delayed: true,
    delay_notified_at: new Date(),
  });
  const delivered = await insertShipment({
    customer_id: customer2.id,
    origin_warehouse_id: west.id,
    status: 'delivered',
    weight_kg: 50,
    promised_at: hours(-2),
    created_at: hours(-6),
    updated_at: hours(-3),
  });
  const cancelled = await insertShipment({
    status: 'cancelled',
    promised_at: hours(1),
  });
  const failed = await insertShipment({
    customer_id: customer2.id,
    status: 'failed',
    promised_at: hours(-1),
  });

  await db
    .insertInto('shipment_status_history')
    .values([
      { shipment_id: delivered.id, from_status: 'in_transit', to_status: 'delivered', reason: 'Delivered', changed_by: dispatcher.id },
      { shipment_id: cancelled.id, from_status: 'pending', to_status: 'cancelled', reason: 'Customer cancelled', changed_by: dispatcher.id },
      { shipment_id: failed.id, from_status: 'pending', to_status: 'failed', reason: 'Recipient unavailable', changed_by: dispatcher.id },
    ])
    .execute();

  await db
    .insertInto('delivery_proofs')
    .values({
      shipment_id: delivered.id,
      proof_type: 'photo',
      file_url: 'https://proofs.test.local/delivered.jpg',
      recipient_name: 'Test Recipient',
      captured_by: driverUser3.id,
      captured_at: hours(-3),
    })
    .execute();

  const eventId = crypto.randomUUID();
  await db
    .insertInto('tracking_events')
    .values({
      event_id: eventId,
      vehicle_id: truck.id,
      driver_id: driver2.id,
      shipment_id: inTransit.id,
      lat: 12.975,
      lng: 77.68,
      speed_kph: 32,
      heading_deg: 90,
      accuracy_m: 6,
      recorded_at: hours(-0.05),
      source: 'simulated',
    })
    .execute();
  await db
    .insertInto('vehicle_positions')
    .values({
      vehicle_id: truck.id,
      event_id: eventId,
      lat: 12.975,
      lng: 77.68,
      speed_kph: 32,
      heading_deg: 90,
      accuracy_m: 6,
      recorded_at: hours(-0.05),
    })
    .execute();

  await db
    .insertInto('notifications')
    .values([
      {
        user_id: customer1.id,
        shipment_id: pending1.id,
        channel: 'email',
        template: 'shipment_created',
        payload: { reference: pending1.reference },
        status: 'queued',
        dedupe_key: `test-created:${pending1.id}`,
      },
      {
        user_id: customer2.id,
        shipment_id: inTransit.id,
        channel: 'sms',
        template: 'shipment_delayed',
        payload: { reference: inTransit.reference },
        status: 'failed',
        attempts: 2,
        dedupe_key: `test-delayed:${inTransit.id}`,
        last_error: 'Provider timeout',
      },
    ])
    .execute();

  return {
    users: {
      admin,
      dispatcher,
      driver1: driverUser1,
      driver2: driverUser2,
      driver3: driverUser3,
      warehouse: warehouseUser,
      customer1,
      customer2,
    },
    warehouses: { hub, west },
    vehicles: { van1, truck, van2, reefer },
    drivers: { driver1, driver2, driver3 },
    shipments: { pending1, heavy, assigned, inTransit, delivered, cancelled, failed },
  };
}

export function bearer(user: User): Record<string, string> {
  return { Authorization: `Bearer ${signAccessToken(user)}` };
}

export function futureIso(hoursFromNow: number): string {
  return new Date(Date.now() + hoursFromNow * 3_600_000).toISOString();
}
