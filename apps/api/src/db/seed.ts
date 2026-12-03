import crypto from 'node:crypto';
import { sql } from 'kysely';
import { db } from './index';
import { hashPassword } from '../modules/auth/auth.service';
import { logger } from '../lib/logger';

const hoursFromNow = (hours: number) => new Date(Date.now() + hours * 3_600_000);
const daysFromNow = (days: number) => {
  const date = new Date(Date.now() + days * 86_400_000);
  return date.toISOString().slice(0, 10);
};

async function seed() {
  logger.info('seeding RouteSphere demo data');
  const password = await hashPassword('Password123!');

  await db.transaction().execute(async (trx) => {
    await sql`TRUNCATE TABLE job_failures, idempotency_keys, webhook_events, notifications,
        maintenance_records, delivery_proofs, shipment_status_history, vehicle_positions,
        tracking_events, route_stops, route_plans, shipment_stops, shipping_labels, shipments,
        drivers, vehicles, warehouses, refresh_tokens, users CASCADE`.execute(trx);

    const [admin, dispatcher, driverUser1, driverUser2, driverUser3, warehouseUser, customer1, customer2] =
      await Promise.all(
        [
          ['admin@routesphere.test', 'Asha Rao', 'fleet_admin', null],
          ['dispatcher@routesphere.test', 'Dev Mehta', 'dispatcher', null],
          ['driver@routesphere.test', 'Ravi Kumar', 'driver', '+919800000001'],
          ['driver2@routesphere.test', 'Sana Iqbal', 'driver', '+919800000002'],
          ['driver3@routesphere.test', 'Arjun Nair', 'driver', '+919800000003'],
          ['warehouse@routesphere.test', 'Meera Shah', 'warehouse_operator', null],
          ['customer@routesphere.test', 'Nisha Verma', 'customer', '+919811111111'],
          ['customer2@routesphere.test', 'Rahul Bose', 'customer', '+919822222222'],
        ].map(([email, fullName, role, phone]) =>
          trx
            .insertInto('users')
            .values({
              email: email!,
              password_hash: password,
              full_name: fullName!,
              role: role as any,
              phone: phone as string | null,
            })
            .returningAll()
            .executeTakeFirstOrThrow(),
        ),
      );

    const [hub, whitefield, electronicCity] = await Promise.all(
      [
        ['Bengaluru Central Hub', 'BLR-HUB', '14 MG Road', 'Bengaluru', 12.9756, 77.6068],
        ['Whitefield Depot', 'BLR-WFD', '88 ITPL Main Road', 'Bengaluru', 12.9698, 77.75],
        ['Electronic City Depot', 'BLR-EC', '21 Hosur Road', 'Bengaluru', 12.8452, 77.6602],
      ].map(([name, code, address, city, lat, lng]) =>
        trx
          .insertInto('warehouses')
          .values({
            name: name as string,
            code: code as string,
            address_line: address as string,
            city: city as string,
            lat: lat as number,
            lng: lng as number,
            timezone: 'Asia/Kolkata',
          })
          .returningAll()
          .executeTakeFirstOrThrow(),
      ),
    );

    await trx
      .updateTable('users')
      .set({ warehouse_id: hub.id })
      .where('id', '=', warehouseUser.id)
      .execute();

    const [van, truck, reefer, bike] = await Promise.all(
      [
        ['KA01AB1234', 'van', 750, 4.5, hub.id, 'available', 42100],
        ['KA01CD5678', 'truck', 3500, 18, hub.id, 'in_use', 88120],
        ['KA01EF9012', 'refrigerated_truck', 2200, 12, whitefield.id, 'available', 51200],
        ['KA01GH3456', 'motorcycle', 40, 0.2, electronicCity.id, 'maintenance', 18400],
      ].map(([plate, type, weight, volume, warehouseId, status, odo]) =>
        trx
          .insertInto('vehicles')
          .values({
            plate_number: plate as string,
            vehicle_type: type as any,
            capacity_weight_kg: weight as number,
            capacity_volume_m3: volume as number,
            warehouse_id: warehouseId as string,
            status: status as any,
            odometer_km: odo as number,
            insurance_expires_on: daysFromNow(300),
          })
          .returningAll()
          .executeTakeFirstOrThrow(),
      ),
    );

    const [driver1, driver2, driver3] = await Promise.all(
      [
        [driverUser1.id, hub.id, 'KA-DL-1001', 'available', van.id],
        [driverUser2.id, hub.id, 'KA-DL-1002', 'on_duty', truck.id],
        [driverUser3.id, whitefield.id, 'KA-DL-1003', 'available', reefer.id],
      ].map(([userId, warehouseId, license, status, vehicleId]) =>
        trx
          .insertInto('drivers')
          .values({
            user_id: userId as string,
            warehouse_id: warehouseId as string,
            license_number: license as string,
            license_expires_on: daysFromNow(500),
            phone: '+91980000000' + Math.floor(Math.random() * 9),
            status: status as any,
            current_vehicle_id: vehicleId as string,
          })
          .returningAll()
          .executeTakeFirstOrThrow(),
      ),
    );

    const shipmentRows = [
      {
        reference: 'RS-2026-100001',
        customer_id: customer1.id,
        created_by: dispatcher.id,
        origin_warehouse_id: hub.id,
        recipient_name: 'Priya Menon',
        recipient_phone: '+919833333331',
        destination_address: '100 Feet Road, Indiranagar',
        destination_city: 'Bengaluru',
        destination_lat: 12.9784,
        destination_lng: 77.6408,
        status: 'pending',
        priority: 'express',
        weight_kg: 120,
        volume_m3: 1.2,
        pickup_window_start: hoursFromNow(1),
        pickup_window_end: hoursFromNow(3),
        delivery_window_start: hoursFromNow(3),
        delivery_window_end: hoursFromNow(6),
        promised_at: hoursFromNow(6),
        notes: 'Call on arrival. Fragile electronics.',
      },
      {
        reference: 'RS-2026-100002',
        customer_id: customer1.id,
        created_by: dispatcher.id,
        origin_warehouse_id: hub.id,
        recipient_name: 'Kiran Shetty',
        recipient_phone: '+919833333332',
        destination_address: '5th Block, Koramangala',
        destination_city: 'Bengaluru',
        destination_lat: 12.9352,
        destination_lng: 77.6245,
        status: 'assigned',
        priority: 'same_day',
        weight_kg: 220,
        volume_m3: 1.8,
        pickup_window_start: hoursFromNow(-1),
        pickup_window_end: hoursFromNow(1),
        delivery_window_start: hoursFromNow(1),
        delivery_window_end: hoursFromNow(3),
        promised_at: hoursFromNow(3),
        assigned_driver_id: driver1.id,
        assigned_vehicle_id: van.id,
        notes: 'Leave with security if unavailable.',
      },
      {
        reference: 'RS-2026-100003',
        customer_id: customer2.id,
        created_by: dispatcher.id,
        origin_warehouse_id: hub.id,
        recipient_name: 'Ananya Rao',
        recipient_phone: '+919833333333',
        destination_address: 'ITPL Main Road, Whitefield',
        destination_city: 'Bengaluru',
        destination_lat: 12.9698,
        destination_lng: 77.75,
        status: 'in_transit',
        priority: 'express',
        weight_kg: 640,
        volume_m3: 3.2,
        pickup_window_start: hoursFromNow(-3),
        pickup_window_end: hoursFromNow(-2),
        delivery_window_start: hoursFromNow(-1),
        delivery_window_end: hoursFromNow(1),
        promised_at: hoursFromNow(-0.5),
        assigned_driver_id: driver2.id,
        assigned_vehicle_id: truck.id,
        is_delayed: true,
        delay_notified_at: new Date(),
        notes: 'Customer requested gate 3 entry.',
      },
      {
        reference: 'RS-2026-100004',
        customer_id: customer2.id,
        created_by: dispatcher.id,
        origin_warehouse_id: whitefield.id,
        recipient_name: 'Vikram Das',
        recipient_phone: '+919833333334',
        destination_address: 'HSR Layout Sector 2',
        destination_city: 'Bengaluru',
        destination_lat: 12.9121,
        destination_lng: 77.6446,
        status: 'delivered',
        priority: 'standard',
        weight_kg: 85,
        volume_m3: 0.9,
        pickup_window_start: hoursFromNow(-8),
        pickup_window_end: hoursFromNow(-7),
        delivery_window_start: hoursFromNow(-6),
        delivery_window_end: hoursFromNow(-4),
        promised_at: hoursFromNow(-4),
        assigned_driver_id: driver3.id,
        assigned_vehicle_id: reefer.id,
        created_at: hoursFromNow(-10),
        updated_at: hoursFromNow(-5),
      },
      {
        reference: 'RS-2026-100005',
        customer_id: customer1.id,
        created_by: dispatcher.id,
        origin_warehouse_id: whitefield.id,
        recipient_name: 'Sneha Kulkarni',
        recipient_phone: '+919833333335',
        destination_address: 'Phoenix Marketcity, Mahadevapura',
        destination_city: 'Bengaluru',
        destination_lat: 12.9959,
        destination_lng: 77.697,
        status: 'pending',
        priority: 'standard',
        weight_kg: 45,
        volume_m3: 0.4,
        pickup_window_start: hoursFromNow(2),
        pickup_window_end: hoursFromNow(4),
        delivery_window_start: hoursFromNow(4),
        delivery_window_end: hoursFromNow(8),
        promised_at: hoursFromNow(8),
      },
      {
        reference: 'RS-2026-100006',
        customer_id: customer2.id,
        created_by: dispatcher.id,
        origin_warehouse_id: electronicCity.id,
        recipient_name: 'Mohit Jain',
        recipient_phone: '+919833333336',
        destination_address: 'Jayanagar 4th Block',
        destination_city: 'Bengaluru',
        destination_lat: 12.925,
        destination_lng: 77.5838,
        status: 'failed',
        priority: 'standard',
        weight_kg: 30,
        volume_m3: 0.3,
        pickup_window_start: hoursFromNow(-6),
        pickup_window_end: hoursFromNow(-5),
        delivery_window_start: hoursFromNow(-4),
        delivery_window_end: hoursFromNow(-2),
        promised_at: hoursFromNow(-2),
        notes: 'Recipient unavailable; reschedule requested.',
      },
      {
        reference: 'RS-2026-100007',
        customer_id: customer1.id,
        created_by: dispatcher.id,
        origin_warehouse_id: hub.id,
        recipient_name: 'Farah Khan',
        recipient_phone: '+919833333337',
        destination_address: 'Malleshwaram 8th Cross',
        destination_city: 'Bengaluru',
        destination_lat: 13.0035,
        destination_lng: 77.5709,
        status: 'cancelled',
        priority: 'standard',
        weight_kg: 15,
        volume_m3: 0.2,
        pickup_window_start: hoursFromNow(-2),
        pickup_window_end: hoursFromNow(-1),
        delivery_window_start: hoursFromNow(0),
        delivery_window_end: hoursFromNow(2),
        promised_at: hoursFromNow(2),
      },
    ];

    const shipments: any[] = [];
    for (const row of shipmentRows) {
      const inserted = await trx.insertInto('shipments').values(row as any).returningAll().executeTakeFirstOrThrow();
      shipments.push(inserted);
      await trx
        .insertInto('shipment_stops')
        .values([
          {
            shipment_id: inserted.id,
            sequence: 1,
            stop_type: 'pickup',
            address: `${inserted.reference} pickup`,
            lat: 12.9756,
            lng: 77.6068,
            window_start: inserted.pickup_window_start,
            window_end: inserted.pickup_window_end,
            status: ['in_transit', 'delivered'].includes(inserted.status) ? 'completed' : 'pending',
            completed_at: ['in_transit', 'delivered'].includes(inserted.status) ? hoursFromNow(-2) : null,
          },
          {
            shipment_id: inserted.id,
            sequence: 2,
            stop_type: 'delivery',
            address: inserted.destination_address,
            lat: inserted.destination_lat,
            lng: inserted.destination_lng,
            window_start: inserted.delivery_window_start,
            window_end: inserted.delivery_window_end,
            status: inserted.status === 'delivered' ? 'completed' : 'pending',
            completed_at: inserted.status === 'delivered' ? hoursFromNow(-5) : null,
          },
        ])
        .execute();
      await trx
        .insertInto('shipment_status_history')
        .values({
          shipment_id: inserted.id,
          from_status: null,
          to_status: 'pending',
          reason: 'Shipment created',
          changed_by: dispatcher.id,
        })
        .execute();
    }

    const [s1, s2, s3, s4, , s6, s7] = shipments;

    await trx.updateTable('drivers').set({ status: 'on_duty' }).where('id', '=', driver1.id).execute();
    await trx.updateTable('vehicles').set({ status: 'in_use' }).where('id', '=', van.id).execute();

    await trx
      .insertInto('shipment_status_history')
      .values([
        { shipment_id: s2.id, from_status: 'pending', to_status: 'assigned', reason: 'Assigned to Ravi Kumar', changed_by: dispatcher.id },
        { shipment_id: s3.id, from_status: 'pending', to_status: 'assigned', reason: 'Assigned to Sana Iqbal', changed_by: dispatcher.id },
        { shipment_id: s3.id, from_status: 'assigned', to_status: 'in_transit', reason: 'Driver started delivery', changed_by: driverUser2.id },
        { shipment_id: s4.id, from_status: 'assigned', to_status: 'in_transit', reason: 'Driver started delivery', changed_by: driverUser3.id },
        { shipment_id: s4.id, from_status: 'in_transit', to_status: 'delivered', reason: 'Proof of delivery captured', changed_by: driverUser3.id },
        { shipment_id: s6.id, from_status: 'pending', to_status: 'failed', reason: 'Recipient unavailable', changed_by: dispatcher.id },
        { shipment_id: s7.id, from_status: 'pending', to_status: 'cancelled', reason: 'Customer cancelled order', changed_by: dispatcher.id },
      ])
      .execute();

    await trx
      .insertInto('delivery_proofs')
      .values({
        shipment_id: s4.id,
        proof_type: 'photo',
        file_url: 'https://proofs.sandbox.routesphere.local/RS-2026-100004/doorstep.jpg',
        recipient_name: 'Vikram Das',
        captured_by: driverUser3.id,
        captured_at: hoursFromNow(-5),
        notes: 'Handed to recipient at reception.',
      })
      .execute();

    const route = await trx
      .insertInto('route_plans')
      .values({
        shipment_id: s3.id,
        vehicle_id: truck.id,
        driver_id: driver2.id,
        status: 'active',
        algorithm: 'nearest_neighbor+2opt',
        total_distance_km: 18.4,
        total_duration_min: 42,
        planned_start_at: hoursFromNow(-2),
        created_by: dispatcher.id,
      })
      .returningAll()
      .executeTakeFirstOrThrow();

    await trx
      .insertInto('route_stops')
      .values([
        {
          route_plan_id: route.id,
          sequence: 1,
          stop_type: 'pickup',
          shipment_id: s3.id,
          address: 'Bengaluru Central Hub, 14 MG Road',
          lat: 12.9756,
          lng: 77.6068,
          demand_weight_kg: 640,
          eta_at: hoursFromNow(-2),
          status: 'completed',
        },
        {
          route_plan_id: route.id,
          sequence: 2,
          stop_type: 'delivery',
          shipment_id: s3.id,
          address: s3.destination_address,
          lat: s3.destination_lat,
          lng: s3.destination_lng,
          demand_weight_kg: 0,
          distance_from_prev_km: 18.4,
          duration_from_prev_min: 42,
          eta_at: hoursFromNow(0.25),
          status: 'pending',
        },
      ])
      .execute();

    await trx
      .updateTable('shipments')
      .set({ route_plan_id: route.id })
      .where('id', '=', s3.id)
      .execute();

    await trx
      .insertInto('shipping_labels')
      .values({
        shipment_id: s2.id,
        carrier: 'RouteSphere Sandbox Logistics',
        tracking_number: 'RSS100002123',
        label_url: 'https://labels.sandbox.routesphere.local/RS-2026-100002.pdf',
        provider: 'sandbox-mock',
      })
      .execute();

    const events = [
      { vehicle_id: truck.id, driver_id: driver2.id, shipment_id: s3.id, lat: 12.9756, lng: 77.6068, speed: 0, minutesAgo: 25 },
      { vehicle_id: truck.id, driver_id: driver2.id, shipment_id: s3.id, lat: 12.9781, lng: 77.641, speed: 28, minutesAgo: 14 },
      { vehicle_id: truck.id, driver_id: driver2.id, shipment_id: s3.id, lat: 12.9805, lng: 77.682, speed: 34, minutesAgo: 6 },
      { vehicle_id: van.id, driver_id: driver1.id, shipment_id: s2.id, lat: 12.9611, lng: 77.6012, speed: 12, minutesAgo: 3 },
    ];
    for (const event of events) {
      const eventId = crypto.randomUUID();
      const recordedAt = new Date(Date.now() - event.minutesAgo * 60_000);
      await trx
        .insertInto('tracking_events')
        .values({
          event_id: eventId,
          vehicle_id: event.vehicle_id,
          driver_id: event.driver_id,
          shipment_id: event.shipment_id,
          lat: event.lat,
          lng: event.lng,
          speed_kph: event.speed,
          heading_deg: 90,
          accuracy_m: 6,
          recorded_at: recordedAt,
          source: 'simulated',
        })
        .execute();
      await trx
        .insertInto('vehicle_positions')
        .values({
          vehicle_id: event.vehicle_id,
          event_id: eventId,
          lat: event.lat,
          lng: event.lng,
          speed_kph: event.speed,
          heading_deg: 90,
          accuracy_m: 6,
          recorded_at: recordedAt,
        })
        .onConflict((oc) =>
          oc.column('vehicle_id').doUpdateSet({
            event_id: eventId,
            lat: event.lat,
            lng: event.lng,
            speed_kph: event.speed,
            heading_deg: 90,
            accuracy_m: 6,
            recorded_at: recordedAt,
          }),
        )
        .execute();
    }

    await trx
      .insertInto('maintenance_records')
      .values({
        vehicle_id: bike.id,
        maintenance_type: 'preventive',
        description: '10,000 km service and brake inspection',
        status: 'scheduled',
        scheduled_at: hoursFromNow(24),
        odometer_km: 18400,
        cost_cents: 450000,
        vendor: 'Bengaluru Two Wheeler Care',
        created_by: admin.id,
      })
      .execute();

    await trx
      .insertInto('notifications')
      .values([
        {
          user_id: customer1.id,
          shipment_id: s1.id,
          channel: 'email',
          template: 'shipment_created',
          payload: { reference: s1.reference },
          status: 'sent',
          attempts: 1,
          dedupe_key: `shipment-created:${s1.id}`,
          sent_at: hoursFromNow(-0.5),
        },
        {
          user_id: customer2.id,
          shipment_id: s3.id,
          channel: 'sms',
          template: 'shipment_delayed',
          payload: { reference: s3.reference, status: 'in_transit' },
          status: 'failed',
          attempts: 2,
          dedupe_key: `shipment-delayed:${s3.id}:demo`,
          last_error: 'Provider timeout after 2500ms',
        },
        {
          user_id: customer2.id,
          shipment_id: s4.id,
          channel: 'email',
          template: 'shipment_delivered',
          payload: { reference: s4.reference },
          status: 'sent',
          attempts: 1,
          dedupe_key: `shipment-status:${s4.id}:demo`,
          sent_at: hoursFromNow(-5),
        },
      ])
      .execute();

    logger.info(
      {
        users: 8,
        shipments: shipments.length,
        warehouses: 3,
        vehicles: 4,
        trackingEvents: events.length,
      },
      'seed complete',
    );
    logger.info('demo login: dispatcher@routesphere.test / Password123!');
    logger.info('demo tracking: RS-2026-100003 with phone last four 3333');
  });

  await db.destroy();
}

seed().catch(async (error) => {
  logger.error({ err: error }, 'seed failed');
  await db.destroy();
  process.exit(1);
});
