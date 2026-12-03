import crypto from 'node:crypto';
import { Kysely, Transaction } from 'kysely';
import { db } from '../../db';
import { Database, Shipment, User } from '../../db/types';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../../lib/errors';
import { canViewRawLocationHistory, driverForUser } from '../../lib/access';
import { logger } from '../../lib/logger';
import { pageMeta } from '../../lib/http';
import { trackingClient } from '../../integrations/tracking';
import { labelClient } from '../../integrations/labels';
import { createNotification } from '../notifications/notification.service';
import { assertTransition, ShipmentStatus } from './status-machine';

type Trx = Kysely<Database> | Transaction<Database>;

export interface ListShipmentFilters {
  page: number;
  pageSize: number;
  status?: ShipmentStatus;
  priority?: string;
  q?: string;
  delayed?: boolean;
  customerId?: string;
  driverId?: string;
  warehouseId?: string;
  from?: string;
  to?: string;
}

const shipmentSelect = [
  'shipments.id',
  'shipments.reference',
  'shipments.customer_id',
  'shipments.origin_warehouse_id',
  'shipments.recipient_name',
  'shipments.recipient_phone',
  'shipments.destination_address',
  'shipments.destination_city',
  'shipments.destination_lat',
  'shipments.destination_lng',
  'shipments.status',
  'shipments.priority',
  'shipments.weight_kg',
  'shipments.volume_m3',
  'shipments.pickup_window_start',
  'shipments.pickup_window_end',
  'shipments.delivery_window_start',
  'shipments.delivery_window_end',
  'shipments.promised_at',
  'shipments.assigned_driver_id',
  'shipments.assigned_vehicle_id',
  'shipments.route_plan_id',
  'shipments.is_delayed',
  'shipments.version',
  'shipments.notes',
  'shipments.created_at',
  'shipments.updated_at',
] as const;

export async function listShipments(user: User, filters: ListShipmentFilters) {
  let driverId: string | null = null;
  if (user.role === 'driver') {
    const driver = await driverForUser(user.id);
    if (!driver) return { items: [], meta: pageMeta(filters.page, filters.pageSize, 0) };
    driverId = driver.id;
  }

  let query: any = db
    .selectFrom('shipments')
    .innerJoin('users as customer', 'customer.id', 'shipments.customer_id')
    .leftJoin('drivers', 'drivers.id', 'shipments.assigned_driver_id')
    .leftJoin('users as driver_user', 'driver_user.id', 'drivers.user_id')
    .leftJoin('vehicles', 'vehicles.id', 'shipments.assigned_vehicle_id')
    .select(shipmentSelect)
    .select([
      'customer.full_name as customer_name',
      'driver_user.full_name as driver_name',
      'vehicles.plate_number as vehicle_plate',
      (eb: any) => eb.fn.countAll().over().as('total_count'),
    ]);

  if (user.role === 'customer') query = query.where('shipments.customer_id', '=', user.id);
  if (user.role === 'driver') query = query.where('shipments.assigned_driver_id', '=', driverId);
  if (user.role === 'warehouse_operator') {
    if (!user.warehouse_id) {
      return { items: [], meta: pageMeta(filters.page, filters.pageSize, 0) };
    }
    query = query.where('shipments.origin_warehouse_id', '=', user.warehouse_id);
  }

  if (filters.status) query = query.where('shipments.status', '=', filters.status);
  if (filters.priority) query = query.where('shipments.priority', '=', filters.priority);
  if (filters.delayed !== undefined) query = query.where('shipments.is_delayed', '=', filters.delayed);
  if (filters.customerId) query = query.where('shipments.customer_id', '=', filters.customerId);
  if (filters.driverId) query = query.where('shipments.assigned_driver_id', '=', filters.driverId);
  if (filters.warehouseId) {
    query = query.where('shipments.origin_warehouse_id', '=', filters.warehouseId);
  }
  if (filters.from) query = query.where('shipments.created_at', '>=', new Date(filters.from));
  if (filters.to) query = query.where('shipments.created_at', '<=', new Date(filters.to));
  if (filters.q) {
    const term = `%${filters.q.trim()}%`;
    query = query.where((eb: any) =>
      eb.or([
        eb('shipments.reference', 'ilike', term),
        eb('shipments.recipient_name', 'ilike', term),
        eb('shipments.destination_city', 'ilike', term),
        eb('shipments.destination_address', 'ilike', term),
      ]),
    );
  }

  const rows = await query
    .orderBy('shipments.created_at', 'desc')
    .limit(filters.pageSize)
    .offset((filters.page - 1) * filters.pageSize)
    .execute();

  const total = Number(rows[0]?.total_count ?? 0);
  return {
    items: rows.map(({ total_count, ...row }: any) => row),
    meta: pageMeta(filters.page, filters.pageSize, total),
  };
}

export async function getShipmentRow(id: string): Promise<Shipment> {
  const shipment = await db.selectFrom('shipments').selectAll().where('id', '=', id).executeTakeFirst();
  if (!shipment) throw new NotFoundError('Shipment');
  return shipment;
}

export async function getShipmentDetail(id: string) {
  const row: any = await db
    .selectFrom('shipments')
    .innerJoin('users as customer', 'customer.id', 'shipments.customer_id')
    .leftJoin('drivers', 'drivers.id', 'shipments.assigned_driver_id')
    .leftJoin('users as driver_user', 'driver_user.id', 'drivers.user_id')
    .leftJoin('vehicles', 'vehicles.id', 'shipments.assigned_vehicle_id')
    .leftJoin('warehouses', 'warehouses.id', 'shipments.origin_warehouse_id')
    .select(shipmentSelect)
    .select([
      'customer.full_name as customer_name',
      'customer.email as customer_email',
      'driver_user.full_name as driver_name',
      'driver_user.phone as driver_phone',
      'vehicles.plate_number as vehicle_plate',
      'warehouses.name as origin_warehouse_name',
    ])
    .where('shipments.id', '=', id)
    .executeTakeFirst();

  if (!row) throw new NotFoundError('Shipment');

  const [stops, history, proof, routePlan, routeStops, label, position] = await Promise.all([
    db.selectFrom('shipment_stops').selectAll().where('shipment_id', '=', id).orderBy('sequence').execute(),
    db
      .selectFrom('shipment_status_history')
      .leftJoin('users', 'users.id', 'shipment_status_history.changed_by')
      .select([
        'shipment_status_history.id',
        'shipment_status_history.from_status',
        'shipment_status_history.to_status',
        'shipment_status_history.reason',
        'shipment_status_history.metadata',
        'shipment_status_history.created_at',
        'users.full_name as changed_by_name',
      ])
      .where('shipment_id', '=', id)
      .orderBy('shipment_status_history.created_at', 'desc')
      .execute(),
    db.selectFrom('delivery_proofs').selectAll().where('shipment_id', '=', id).executeTakeFirst(),
    db.selectFrom('route_plans').selectAll().where('shipment_id', '=', id).orderBy('created_at', 'desc').executeTakeFirst(),
    db
      .selectFrom('route_stops')
      .selectAll()
      .where('route_plan_id', 'in', (eb) =>
        eb.selectFrom('route_plans').select('id').where('shipment_id', '=', id),
      )
      .orderBy('sequence')
      .execute(),
    db.selectFrom('shipping_labels').selectAll().where('shipment_id', '=', id).executeTakeFirst(),
    row.assigned_vehicle_id
      ? db
          .selectFrom('vehicle_positions')
          .selectAll()
          .where('vehicle_id', '=', row.assigned_vehicle_id)
          .executeTakeFirst()
      : Promise.resolve(undefined),
  ]);

  return { ...row, stops, history, proof, routePlan, routeStops, label, latestPosition: position ?? null };
}

function generateReference(): string {
  const year = new Date().getUTCFullYear();
  return `RS-${year}-${crypto.randomInt(100000, 999999)}`;
}

export interface CreateShipmentInput {
  customerId: string;
  originWarehouseId: string;
  recipientName: string;
  recipientPhone: string;
  destinationAddress: string;
  destinationCity: string;
  destinationLat: number;
  destinationLng: number;
  priority: 'standard' | 'express' | 'same_day';
  weightKg: number;
  volumeM3: number;
  pickupWindowStart: string;
  pickupWindowEnd: string;
  deliveryWindowStart: string;
  deliveryWindowEnd: string;
  promisedAt?: string;
  notes?: string;
}

export async function createShipment(input: CreateShipmentInput, actor: User) {
  const warehouse = await db
    .selectFrom('warehouses')
    .selectAll()
    .where('id', '=', input.originWarehouseId)
    .where('is_active', '=', true)
    .executeTakeFirst();
  if (!warehouse) throw new ValidationError('Origin warehouse is not available');

  let reference = generateReference();
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const exists = await db
      .selectFrom('shipments')
      .select('id')
      .where('reference', '=', reference)
      .executeTakeFirst();
    if (!exists) break;
    reference = generateReference();
  }

  const shipment = await db.transaction().execute(async (trx) => {
    const inserted = await trx
      .insertInto('shipments')
      .values({
        reference,
        customer_id: input.customerId,
        created_by: actor.id,
        origin_warehouse_id: input.originWarehouseId,
        recipient_name: input.recipientName,
        recipient_phone: input.recipientPhone,
        destination_address: input.destinationAddress,
        destination_city: input.destinationCity,
        destination_lat: input.destinationLat,
        destination_lng: input.destinationLng,
        priority: input.priority,
        weight_kg: input.weightKg,
        volume_m3: input.volumeM3,
        pickup_window_start: input.pickupWindowStart,
        pickup_window_end: input.pickupWindowEnd,
        delivery_window_start: input.deliveryWindowStart,
        delivery_window_end: input.deliveryWindowEnd,
        promised_at: input.promisedAt ?? input.deliveryWindowEnd,
        notes: input.notes ?? null,
      })
      .returningAll()
      .executeTakeFirstOrThrow();

    await trx
      .insertInto('shipment_stops')
      .values([
        {
          shipment_id: inserted.id,
          sequence: 1,
          stop_type: 'pickup',
          address: warehouse.address_line,
          lat: warehouse.lat,
          lng: warehouse.lng,
          window_start: input.pickupWindowStart,
          window_end: input.pickupWindowEnd,
        },
        {
          shipment_id: inserted.id,
          sequence: 2,
          stop_type: 'delivery',
          address: input.destinationAddress,
          lat: input.destinationLat,
          lng: input.destinationLng,
          window_start: input.deliveryWindowStart,
          window_end: input.deliveryWindowEnd,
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
        changed_by: actor.id,
      })
      .execute();

    await createNotification(trx, {
      userId: input.customerId,
      shipmentId: inserted.id,
      template: 'shipment_created',
      payload: { reference, recipientName: input.recipientName },
      dedupeKey: `shipment-created:${inserted.id}`,
    });

    return inserted;
  });

  return getShipmentDetail(shipment.id);
}

export async function updateShipment(
  id: string,
  patch: Record<string, unknown>,
  expectedVersion: number,
  actor: User,
) {
  const current = await getShipmentRow(id);
  if (current.version !== expectedVersion) {
    throw new ConflictError('Shipment was modified by another user. Reload and try again.', {
      currentVersion: current.version,
    });
  }
  if (['delivered', 'cancelled'].includes(current.status)) {
    throw new ConflictError('Completed shipments cannot be edited');
  }

  const updated = await db
    .updateTable('shipments')
    .set({ ...patch, version: current.version + 1 })
    .where('id', '=', id)
    .where('version', '=', expectedVersion)
    .returningAll()
    .executeTakeFirst();

  if (!updated) throw new ConflictError('Shipment was modified concurrently. Reload and try again.');
  await db
    .insertInto('shipment_status_history')
    .values({
      shipment_id: id,
      from_status: current.status,
      to_status: current.status,
      reason: 'Shipment details updated',
      changed_by: actor.id,
    })
    .execute();
  return getShipmentDetail(id);
}

export async function assignShipment(
  shipmentId: string,
  input: { driverId: string; vehicleId: string },
  actor: User,
) {
  return db.transaction().execute(async (trx) => {
    const shipment = await trx
      .selectFrom('shipments')
      .selectAll()
      .where('id', '=', shipmentId)
      .forUpdate()
      .executeTakeFirst();
    if (!shipment) throw new NotFoundError('Shipment');
    if (shipment.status !== 'pending') {
      throw new ConflictError(`Shipment is ${shipment.status} and cannot be assigned`);
    }

    const driver = await trx
      .selectFrom('drivers')
      .innerJoin('users', 'users.id', 'drivers.user_id')
      .select([
        'drivers.id',
        'drivers.warehouse_id',
        'drivers.status',
        'drivers.license_expires_on',
        'users.is_active',
        'users.full_name',
      ])
      .where('drivers.id', '=', input.driverId)
      .forUpdate()
      .executeTakeFirst();
    if (!driver) throw new ValidationError('Driver not found');
    if (!driver.is_active) throw new ValidationError('Driver account is disabled');
    if (['suspended', 'off_duty'].includes(driver.status)) {
      throw new ConflictError(`Driver is ${driver.status}`);
    }
    if (new Date(driver.license_expires_on).getTime() < Date.now()) {
      throw new ValidationError('Driver licence has expired');
    }

    const vehicle = await trx
      .selectFrom('vehicles')
      .selectAll()
      .where('id', '=', input.vehicleId)
      .forUpdate()
      .executeTakeFirst();
    if (!vehicle) throw new ValidationError('Vehicle not found');
    if (['maintenance', 'retired'].includes(vehicle.status)) {
      throw new ConflictError(`Vehicle is ${vehicle.status}`);
    }
    if (vehicle.warehouse_id !== driver.warehouse_id) {
      throw new ValidationError('Driver and vehicle belong to different warehouses');
    }
    if (
      vehicle.insurance_expires_on &&
      new Date(vehicle.insurance_expires_on).getTime() < Date.now()
    ) {
      throw new ValidationError('Vehicle insurance has expired');
    }
    if (shipment.weight_kg > vehicle.capacity_weight_kg) {
      throw new ValidationError(
        `Shipment weight ${shipment.weight_kg}kg exceeds vehicle capacity ${vehicle.capacity_weight_kg}kg`,
      );
    }
    if (shipment.volume_m3 > vehicle.capacity_volume_m3) {
      throw new ValidationError(
        `Shipment volume ${shipment.volume_m3}m3 exceeds vehicle capacity ${vehicle.capacity_volume_m3}m3`,
      );
    }

    await trx
      .updateTable('shipments')
      .set({
        assigned_driver_id: driver.id,
        assigned_vehicle_id: vehicle.id,
        status: 'assigned',
        version: shipment.version + 1,
      })
      .where('id', '=', shipment.id)
      .execute();

    await trx
      .updateTable('drivers')
      .set({ status: 'on_duty', current_vehicle_id: vehicle.id })
      .where('id', '=', driver.id)
      .execute();

    await trx.updateTable('vehicles').set({ status: 'in_use' }).where('id', '=', vehicle.id).execute();

    await trx
      .insertInto('shipment_status_history')
      .values({
        shipment_id: shipment.id,
        from_status: shipment.status,
        to_status: 'assigned',
        reason: `Assigned to ${driver.full_name} (${vehicle.plate_number})`,
        changed_by: actor.id,
        metadata: { driverId: driver.id, vehicleId: vehicle.id },
      })
      .execute();

    await createNotification(trx, {
      userId: shipment.customer_id,
      shipmentId: shipment.id,
      template: 'shipment_assigned',
      payload: { reference: shipment.reference, driver: driver.full_name },
      dedupeKey: `shipment-assigned:${shipment.id}:${shipment.version + 1}`,
    });

    return shipment.id;
  });
}

async function releaseResources(trx: Trx, shipment: Shipment): Promise<void> {
  if (shipment.assigned_driver_id) {
    await trx
      .updateTable('drivers')
      .set({ status: 'available', current_vehicle_id: null })
      .where('id', '=', shipment.assigned_driver_id)
      .execute();
  }
  if (shipment.assigned_vehicle_id) {
    await trx
      .updateTable('vehicles')
      .set({ status: 'available' })
      .where('id', '=', shipment.assigned_vehicle_id)
      .where('status', '=', 'in_use')
      .execute();
  }
}

async function applyStatusChange(
  trx: Trx,
  shipment: Shipment,
  to: ShipmentStatus,
  actor: User,
  reason: string,
  metadata: Record<string, unknown> = {},
): Promise<void> {
  assertTransition(shipment.status as ShipmentStatus, to);

  await trx
    .updateTable('shipments')
    .set({
      status: to,
      version: shipment.version + 1,
      ...(to === 'delivered' ? { is_delayed: false } : {}),
    })
    .where('id', '=', shipment.id)
    .execute();

  if (to === 'in_transit') {
    await trx
      .updateTable('shipment_stops')
      .set({ status: 'completed', completed_at: new Date() })
      .where('shipment_id', '=', shipment.id)
      .where('stop_type', '=', 'pickup')
      .execute();
    await trx
      .updateTable('route_plans')
      .set({ status: 'active' })
      .where('shipment_id', '=', shipment.id)
      .execute();
  }
  if (to === 'delivered') {
    await trx
      .updateTable('shipment_stops')
      .set({ status: 'completed', completed_at: new Date() })
      .where('shipment_id', '=', shipment.id)
      .where('stop_type', '=', 'delivery')
      .execute();
    await trx
      .updateTable('route_plans')
      .set({ status: 'completed' })
      .where('shipment_id', '=', shipment.id)
      .execute();
  }
  if (['delivered', 'failed', 'cancelled'].includes(to)) {
    await releaseResources(trx, shipment);
    if (to === 'cancelled') {
      await trx
        .updateTable('route_plans')
        .set({ status: 'cancelled' })
        .where('shipment_id', '=', shipment.id)
        .execute();
    }
  }

  await trx
    .insertInto('shipment_status_history')
    .values({
      shipment_id: shipment.id,
      from_status: shipment.status,
      to_status: to,
      reason,
      changed_by: actor.id,
      metadata,
    })
    .execute();

  await createNotification(trx, {
    userId: shipment.customer_id,
    shipmentId: shipment.id,
    template: `shipment_${to}`,
    payload: { reference: shipment.reference, status: to },
    dedupeKey: `shipment-status:${shipment.id}:${shipment.version + 1}`,
  });
}

export async function changeStatus(
  shipmentId: string,
  input: { status: ShipmentStatus; reason?: string; version: number },
  actor: User,
) {
  await db.transaction().execute(async (trx) => {
    const shipment = await trx
      .selectFrom('shipments')
      .selectAll()
      .where('id', '=', shipmentId)
      .forUpdate()
      .executeTakeFirst();
    if (!shipment) throw new NotFoundError('Shipment');
    if (shipment.version !== input.version) {
      throw new ConflictError('Shipment was modified by another user. Reload and try again.', {
        currentVersion: shipment.version,
      });
    }

    if (actor.role === 'driver') {
      const driver = await driverForUser(actor.id);
      if (!driver || shipment.assigned_driver_id !== driver.id) {
        throw new ForbiddenError('Drivers may only update shipments assigned to them');
      }
      if (!['in_transit', 'delivered', 'failed'].includes(input.status)) {
        throw new ForbiddenError('Drivers may only start, complete or fail a delivery');
      }
    } else if (!['dispatcher', 'fleet_admin'].includes(actor.role)) {
      throw new ForbiddenError('Your role cannot change shipment status');
    }

    // Reject impossible transitions before evaluating downstream prerequisites.
    assertTransition(shipment.status as ShipmentStatus, input.status);

    if (input.status === 'delivered') {
      const proof = await trx
        .selectFrom('delivery_proofs')
        .select('id')
        .where('shipment_id', '=', shipmentId)
        .executeTakeFirst();
      if (!proof) {
        throw new ValidationError('Proof of delivery must be captured before marking delivered');
      }
    }

    await applyStatusChange(
      trx,
      shipment,
      input.status,
      actor,
      input.reason ?? `Status changed to ${input.status}`,
    );
  });

  return getShipmentDetail(shipmentId);
}

export async function cancelShipment(shipmentId: string, reason: string, actor: User) {
  await db.transaction().execute(async (trx) => {
    const shipment = await trx
      .selectFrom('shipments')
      .selectAll()
      .where('id', '=', shipmentId)
      .forUpdate()
      .executeTakeFirst();
    if (!shipment) throw new NotFoundError('Shipment');
    if (['delivered', 'cancelled'].includes(shipment.status)) {
      throw new ConflictError(`Shipment is already ${shipment.status}`);
    }
    await applyStatusChange(trx, shipment, 'cancelled', actor, reason);
  });
  return getShipmentDetail(shipmentId);
}

export async function captureProof(
  shipmentId: string,
  input: {
    proofType: 'photo' | 'signature' | 'otp' | 'document';
    fileUrl?: string;
    signatureData?: string;
    otpCode?: string;
    recipientName: string;
    notes?: string;
  },
  actor: User,
) {
  await db.transaction().execute(async (trx) => {
    const shipment = await trx
      .selectFrom('shipments')
      .selectAll()
      .where('id', '=', shipmentId)
      .forUpdate()
      .executeTakeFirst();
    if (!shipment) throw new NotFoundError('Shipment');

    if (actor.role === 'driver') {
      const driver = await driverForUser(actor.id);
      if (!driver || shipment.assigned_driver_id !== driver.id) {
        throw new ForbiddenError('Drivers may only deliver shipments assigned to them');
      }
    } else if (!['dispatcher', 'fleet_admin'].includes(actor.role)) {
      throw new ForbiddenError('Your role cannot capture proof of delivery');
    }

    if (!['assigned', 'in_transit'].includes(shipment.status)) {
      throw new ConflictError(`Proof cannot be captured for a ${shipment.status} shipment`);
    }

    const existing = await trx
      .selectFrom('delivery_proofs')
      .select('id')
      .where('shipment_id', '=', shipmentId)
      .executeTakeFirst();
    if (existing) throw new ConflictError('Proof of delivery already exists for this shipment');

    if (input.proofType === 'otp' && !input.otpCode) {
      throw new ValidationError('An OTP code is required for OTP proof');
    }

    await trx
      .insertInto('delivery_proofs')
      .values({
        shipment_id: shipmentId,
        proof_type: input.proofType,
        file_url: input.fileUrl ?? null,
        signature_data: input.signatureData ?? null,
        otp_code_hash:
          input.proofType === 'otp' && input.otpCode
            ? crypto.createHash('sha256').update(input.otpCode).digest('hex')
            : null,
        otp_verified: input.proofType === 'otp',
        recipient_name: input.recipientName,
        notes: input.notes ?? null,
        captured_by: actor.id,
      })
      .execute();

    await applyStatusChange(trx, shipment, 'delivered', actor, 'Proof of delivery captured', {
      proofType: input.proofType,
    });
  });

  return getShipmentDetail(shipmentId);
}

export async function getShipmentTracking(
  shipmentId: string,
  user: User,
  includeHistory: boolean,
) {
  const shipment = await getShipmentRow(shipmentId);
  const { assertCanViewShipment } = await import('../../lib/access');
  await assertCanViewShipment(shipment, user);

  if (includeHistory && !canViewRawLocationHistory(user)) {
    throw new ForbiddenError('Raw location history is restricted to dispatch and fleet roles');
  }
  if (includeHistory && user.role === 'driver') {
    const driver = await driverForUser(user.id);
    if (!driver || shipment.assigned_driver_id !== driver.id) {
      throw new ForbiddenError('Drivers may only view history for their own shipment');
    }
  }

  const position = shipment.assigned_vehicle_id
    ? await db
        .selectFrom('vehicle_positions')
        .selectAll()
        .where('vehicle_id', '=', shipment.assigned_vehicle_id)
        .executeTakeFirst()
    : undefined;

  let eta: unknown = null;
  let trackingWarning: string | null = null;
  try {
    eta = await trackingClient.eta(shipment.id);
  } catch (error) {
    trackingWarning = 'Live ETA is temporarily unavailable';
    logger.warn({ err: error, shipmentId }, 'tracking service ETA unavailable');
  }

  const events = includeHistory
    ? await db
        .selectFrom('tracking_events')
        .selectAll()
        .where('shipment_id', '=', shipment.id)
        .orderBy('recorded_at', 'desc')
        .limit(100)
        .execute()
    : undefined;

  return {
    shipmentId: shipment.id,
    reference: shipment.reference,
    status: shipment.status,
    isDelayed: shipment.is_delayed,
    promisedAt: shipment.promised_at,
    destination: {
      city: shipment.destination_city,
      address: shipment.destination_address,
      lat: shipment.destination_lat,
      lng: shipment.destination_lng,
    },
    latestPosition: position
      ? {
          lat: position.lat,
          lng: position.lng,
          speedKph: position.speed_kph,
          headingDeg: position.heading_deg,
          accuracyM: position.accuracy_m,
          recordedAt: position.recorded_at,
        }
      : null,
    eta,
    trackingWarning,
    ...(events ? { events } : {}),
  };
}

export async function publicTrack(reference: string, phone: string) {
  const shipment = await db
    .selectFrom('shipments')
    .selectAll()
    .where('reference', '=', reference.trim().toUpperCase())
    .executeTakeFirst();

  const digits = phone.replace(/\D/g, '');
  const recipientDigits = shipment?.recipient_phone.replace(/\D/g, '') ?? '';
  if (!shipment || digits.length < 4 || !recipientDigits.endsWith(digits.slice(-4))) {
    throw new NotFoundError('Shipment');
  }

  const [position, history] = await Promise.all([
    shipment.assigned_vehicle_id
      ? db
          .selectFrom('vehicle_positions')
          .selectAll()
          .where('vehicle_id', '=', shipment.assigned_vehicle_id)
          .executeTakeFirst()
      : Promise.resolve(undefined),
    db
      .selectFrom('shipment_status_history')
      .select(['to_status', 'reason', 'created_at'])
      .where('shipment_id', '=', shipment.id)
      .orderBy('created_at', 'desc')
      .limit(20)
      .execute(),
  ]);

  let eta: unknown = null;
  try {
    eta = await trackingClient.eta(shipment.id);
  } catch {
    eta = null;
  }

  return {
    reference: shipment.reference,
    status: shipment.status,
    isDelayed: shipment.is_delayed,
    destinationCity: shipment.destination_city,
    recipientName: shipment.recipient_name.replace(/(?<=.).(?=.* )/g, '*'),
    promisedAt: shipment.promised_at,
    latestPosition: position
      ? { lat: position.lat, lng: position.lng, recordedAt: position.recorded_at }
      : null,
    eta,
    timeline: history,
  };
}

export async function createLabel(shipmentId: string) {
  const existing = await db
    .selectFrom('shipping_labels')
    .selectAll()
    .where('shipment_id', '=', shipmentId)
    .executeTakeFirst();
  if (existing) return existing;

  const shipment = await getShipmentRow(shipmentId);
  if (shipment.status === 'cancelled') throw new ConflictError('Cannot label a cancelled shipment');

  const label = await labelClient.createLabel({
    shipmentId,
    reference: shipment.reference,
    recipientName: shipment.recipient_name,
    destinationCity: shipment.destination_city,
  });

  const inserted = await db
    .insertInto('shipping_labels')
    .values({
      shipment_id: shipmentId,
      carrier: label.carrier,
      tracking_number: label.trackingNumber,
      label_url: label.labelUrl,
      provider: label.provider,
    })
    .onConflict((oc) => oc.column('shipment_id').doNothing())
    .returningAll()
    .executeTakeFirst();

  if (!inserted) {
    return db
      .selectFrom('shipping_labels')
      .selectAll()
      .where('shipment_id', '=', shipmentId)
      .executeTakeFirstOrThrow();
  }
  return inserted;
}

export async function analyticsSummary() {
  const [statusRows, delayed, onTime, fleet, warehouseRows] = await Promise.all([
    db
      .selectFrom('shipments')
      .select(['status', (eb) => eb.fn.countAll<number>().as('count')])
      .groupBy('status')
      .execute(),
    db
      .selectFrom('shipments')
      .select((eb) => eb.fn.countAll<number>().as('count'))
      .where('is_delayed', '=', true)
      .where('status', 'not in', ['delivered', 'cancelled'])
      .executeTakeFirst(),
    db
      .selectFrom('shipments')
      .select((eb) => eb.fn.countAll<number>().as('count'))
      .where('status', '=', 'delivered')
      .where((eb) => eb('updated_at', '<=', eb.ref('promised_at')))
      .executeTakeFirst(),
    db
      .selectFrom('vehicles')
      .select(['status', (eb) => eb.fn.countAll<number>().as('count')])
      .groupBy('status')
      .execute(),
    db
      .selectFrom('shipments')
      .innerJoin('warehouses', 'warehouses.id', 'shipments.origin_warehouse_id')
      .select([
        'warehouses.name',
        (eb) => eb.fn.countAll<number>().as('count'),
      ])
      .groupBy('warehouses.name')
      .execute(),
  ]);

  const total = statusRows.reduce((sum, row) => sum + Number(row.count), 0);
  const delivered = Number(statusRows.find((row) => row.status === 'delivered')?.count ?? 0);
  const deliveredOnTime = Number(onTime?.count ?? 0);

  return {
    shipments: {
      total,
      byStatus: Object.fromEntries(statusRows.map((row) => [row.status, Number(row.count)])),
      delayed: Number(delayed?.count ?? 0),
      onTimeRate: delivered === 0 ? null : Math.round((deliveredOnTime / delivered) * 1000) / 10,
    },
    fleet: {
      byStatus: Object.fromEntries(fleet.map((row) => [row.status, Number(row.count)])),
    },
    byWarehouse: warehouseRows.map((row) => ({ name: row.name, count: Number(row.count) })),
  };
}
