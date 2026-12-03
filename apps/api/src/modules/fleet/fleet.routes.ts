import { Router } from 'express';
import { z } from 'zod';
import { db } from '../../db';
import { asyncHandler, ConflictError, NotFoundError, ValidationError } from '../../lib/errors';
import { created, ok, pageMeta } from '../../lib/http';
import { idParam, paginationQuery, validate } from '../../lib/validate';
import { authenticate, requireRoles } from '../auth/auth.routes';

const vehicleSchema = z.object({
  warehouseId: z.string().uuid(),
  plateNumber: z.string().min(3).max(20),
  vehicleType: z.enum(['van', 'truck', 'refrigerated_truck', 'motorcycle']),
  capacityWeightKg: z.number().positive().max(50_000),
  capacityVolumeM3: z.number().positive().max(500),
  odometerKm: z.number().min(0).optional(),
  insuranceExpiresOn: z.string().date().optional(),
});

const vehiclePatchSchema = z
  .object({
    status: z.enum(['available', 'in_use', 'maintenance', 'retired']).optional(),
    odometerKm: z.number().min(0).optional(),
    capacityWeightKg: z.number().positive().max(50_000).optional(),
    capacityVolumeM3: z.number().positive().max(500).optional(),
    insuranceExpiresOn: z.string().date().nullable().optional(),
  })
  .strict();

const driverSchema = z.object({
  userId: z.string().uuid(),
  warehouseId: z.string().uuid(),
  licenseNumber: z.string().min(4).max(40),
  licenseExpiresOn: z.string().date(),
  phone: z.string().min(6).max(30),
});

const driverPatchSchema = z
  .object({
    status: z.enum(['available', 'on_duty', 'off_duty', 'suspended']).optional(),
    currentVehicleId: z.string().uuid().nullable().optional(),
    phone: z.string().min(6).max(30).optional(),
  })
  .strict();

const maintenanceSchema = z.object({
  vehicleId: z.string().uuid(),
  maintenanceType: z.enum(['preventive', 'repair', 'inspection', 'tyres', 'other']),
  description: z.string().min(3).max(1000),
  scheduledAt: z.string().datetime({ offset: true }).or(z.string().datetime()),
  odometerKm: z.number().min(0).optional(),
  costCents: z.number().int().min(0).optional(),
  vendor: z.string().max(120).optional(),
});

export const fleetRouter = Router();
fleetRouter.use(authenticate);

fleetRouter.get(
  '/vehicles',
  requireRoles('dispatcher', 'fleet_admin', 'warehouse_operator'),
  validate({
    query: paginationQuery.extend({
      status: z.enum(['available', 'in_use', 'maintenance', 'retired']).optional(),
      warehouseId: z.string().uuid().optional(),
      q: z.string().max(50).optional(),
    }),
  }),
  asyncHandler(async (_req, res) => {
    const { page, pageSize, status, warehouseId, q } = res.locals.query;
    let query: any = db
      .selectFrom('vehicles')
      .innerJoin('warehouses', 'warehouses.id', 'vehicles.warehouse_id')
      .selectAll('vehicles')
      .select([
        'warehouses.name as warehouse_name',
        (eb: any) => eb.fn.countAll().over().as('total_count'),
      ]);
    if (status) query = query.where('vehicles.status', '=', status);
    if (warehouseId) query = query.where('vehicles.warehouse_id', '=', warehouseId);
    if (q) query = query.where('vehicles.plate_number', 'ilike', `%${q}%`);
    const rows = await query
      .orderBy('vehicles.plate_number')
      .limit(pageSize)
      .offset((page - 1) * pageSize)
      .execute();
    const total = Number(rows[0]?.total_count ?? 0);
    ok(
      res,
      rows.map(({ total_count, ...row }: any) => row),
      pageMeta(page, pageSize, total),
    );
  }),
);

fleetRouter.post(
  '/vehicles',
  requireRoles('fleet_admin'),
  validate({ body: vehicleSchema }),
  asyncHandler(async (req, res) => {
    const body = req.body;
    const inserted = await db
      .insertInto('vehicles')
      .values({
        warehouse_id: body.warehouseId,
        plate_number: body.plateNumber,
        vehicle_type: body.vehicleType,
        capacity_weight_kg: body.capacityWeightKg,
        capacity_volume_m3: body.capacityVolumeM3,
        odometer_km: body.odometerKm ?? 0,
        insurance_expires_on: body.insuranceExpiresOn ?? null,
      })
      .returningAll()
      .executeTakeFirstOrThrow();
    created(res, inserted);
  }),
);

fleetRouter.patch(
  '/vehicles/:id',
  requireRoles('fleet_admin'),
  validate({ params: idParam, body: vehiclePatchSchema }),
  asyncHandler(async (req, res) => {
    const patch: any = {};
    if (req.body.status) patch.status = req.body.status;
    if (req.body.odometerKm !== undefined) patch.odometer_km = req.body.odometerKm;
    if (req.body.capacityWeightKg !== undefined) patch.capacity_weight_kg = req.body.capacityWeightKg;
    if (req.body.capacityVolumeM3 !== undefined) patch.capacity_volume_m3 = req.body.capacityVolumeM3;
    if (req.body.insuranceExpiresOn !== undefined) {
      patch.insurance_expires_on = req.body.insuranceExpiresOn;
    }
    const updated = await db
      .updateTable('vehicles')
      .set(patch)
      .where('id', '=', req.params.id)
      .returningAll()
      .executeTakeFirst();
    if (!updated) throw new NotFoundError('Vehicle');
    ok(res, updated);
  }),
);

fleetRouter.get(
  '/drivers',
  requireRoles('dispatcher', 'fleet_admin', 'warehouse_operator'),
  validate({
    query: paginationQuery.extend({
      status: z.enum(['available', 'on_duty', 'off_duty', 'suspended']).optional(),
      warehouseId: z.string().uuid().optional(),
    }),
  }),
  asyncHandler(async (_req, res) => {
    const { page, pageSize, status, warehouseId } = res.locals.query;
    let query: any = db
      .selectFrom('drivers')
      .innerJoin('users', 'users.id', 'drivers.user_id')
      .innerJoin('warehouses', 'warehouses.id', 'drivers.warehouse_id')
      .leftJoin('vehicles', 'vehicles.id', 'drivers.current_vehicle_id')
      .select([
        'drivers.id',
        'drivers.user_id',
        'drivers.warehouse_id',
        'drivers.license_number',
        'drivers.license_expires_on',
        'drivers.phone',
        'drivers.status',
        'drivers.current_vehicle_id',
        'users.full_name',
        'users.email',
        'warehouses.name as warehouse_name',
        'vehicles.plate_number as vehicle_plate',
        (eb: any) => eb.fn.countAll().over().as('total_count'),
      ]);
    if (status) query = query.where('drivers.status', '=', status);
    if (warehouseId) query = query.where('drivers.warehouse_id', '=', warehouseId);
    const rows = await query
      .orderBy('users.full_name')
      .limit(pageSize)
      .offset((page - 1) * pageSize)
      .execute();
    const total = Number(rows[0]?.total_count ?? 0);
    ok(
      res,
      rows.map(({ total_count, ...row }: any) => row),
      pageMeta(page, pageSize, total),
    );
  }),
);

fleetRouter.post(
  '/drivers',
  requireRoles('fleet_admin'),
  validate({ body: driverSchema }),
  asyncHandler(async (req, res) => {
    const user = await db
      .selectFrom('users')
      .select(['id', 'role'])
      .where('id', '=', req.body.userId)
      .executeTakeFirst();
    if (!user) throw new ValidationError('User not found');
    if (user.role !== 'driver') throw new ValidationError('User must have the driver role');
    const inserted = await db
      .insertInto('drivers')
      .values({
        user_id: req.body.userId,
        warehouse_id: req.body.warehouseId,
        license_number: req.body.licenseNumber,
        license_expires_on: req.body.licenseExpiresOn,
        phone: req.body.phone,
      })
      .returningAll()
      .executeTakeFirstOrThrow();
    created(res, inserted);
  }),
);

fleetRouter.patch(
  '/drivers/:id',
  requireRoles('fleet_admin', 'dispatcher'),
  validate({ params: idParam, body: driverPatchSchema }),
  asyncHandler(async (req, res) => {
    const patch: any = {};
    if (req.body.status) patch.status = req.body.status;
    if (req.body.phone) patch.phone = req.body.phone;
    if (req.body.currentVehicleId !== undefined) patch.current_vehicle_id = req.body.currentVehicleId;
    const updated = await db
      .updateTable('drivers')
      .set(patch)
      .where('id', '=', req.params.id)
      .returningAll()
      .executeTakeFirst();
    if (!updated) throw new NotFoundError('Driver');
    ok(res, updated);
  }),
);

fleetRouter.get(
  '/maintenance',
  requireRoles('dispatcher', 'fleet_admin', 'warehouse_operator'),
  validate({
    query: paginationQuery.extend({
      vehicleId: z.string().uuid().optional(),
      status: z.enum(['scheduled', 'in_progress', 'completed', 'cancelled']).optional(),
    }),
  }),
  asyncHandler(async (_req, res) => {
    const { page, pageSize, vehicleId, status } = res.locals.query;
    let query: any = db
      .selectFrom('maintenance_records')
      .innerJoin('vehicles', 'vehicles.id', 'maintenance_records.vehicle_id')
      .selectAll('maintenance_records')
      .select([
        'vehicles.plate_number',
        (eb: any) => eb.fn.countAll().over().as('total_count'),
      ]);
    if (vehicleId) query = query.where('maintenance_records.vehicle_id', '=', vehicleId);
    if (status) query = query.where('maintenance_records.status', '=', status);
    const rows = await query
      .orderBy('maintenance_records.scheduled_at', 'desc')
      .limit(pageSize)
      .offset((page - 1) * pageSize)
      .execute();
    const total = Number(rows[0]?.total_count ?? 0);
    ok(
      res,
      rows.map(({ total_count, ...row }: any) => row),
      pageMeta(page, pageSize, total),
    );
  }),
);

fleetRouter.post(
  '/maintenance',
  requireRoles('fleet_admin', 'dispatcher'),
  validate({ body: maintenanceSchema }),
  asyncHandler(async (req, res) => {
    const body = req.body;
    const record = await db.transaction().execute(async (trx) => {
      const vehicle = await trx
        .selectFrom('vehicles')
        .selectAll()
        .where('id', '=', body.vehicleId)
        .forUpdate()
        .executeTakeFirst();
      if (!vehicle) throw new ValidationError('Vehicle not found');
      if (vehicle.status === 'in_use') {
        throw new ConflictError('Vehicle is currently in use and cannot be scheduled for maintenance');
      }
      const inserted = await trx
        .insertInto('maintenance_records')
        .values({
          vehicle_id: body.vehicleId,
          maintenance_type: body.maintenanceType,
          description: body.description,
          scheduled_at: body.scheduledAt,
          odometer_km: body.odometerKm ?? null,
          cost_cents: body.costCents ?? null,
          vendor: body.vendor ?? null,
          created_by: res.locals.user.id,
        })
        .returningAll()
        .executeTakeFirstOrThrow();
      await trx
        .updateTable('vehicles')
        .set({ status: 'maintenance' })
        .where('id', '=', body.vehicleId)
        .where('status', '=', 'available')
        .execute();
      return inserted;
    });
    created(res, record);
  }),
);

fleetRouter.patch(
  '/maintenance/:id/complete',
  requireRoles('fleet_admin', 'dispatcher'),
  validate({
    params: idParam,
    body: z.object({ odometerKm: z.number().min(0).optional(), costCents: z.number().int().min(0).optional() }),
  }),
  asyncHandler(async (req, res) => {
    const record = await db.transaction().execute(async (trx) => {
      const existing = await trx
        .selectFrom('maintenance_records')
        .selectAll()
        .where('id', '=', req.params.id)
        .forUpdate()
        .executeTakeFirst();
      if (!existing) throw new NotFoundError('Maintenance record');
      if (existing.status === 'completed') throw new ConflictError('Maintenance is already completed');
      if (existing.status === 'cancelled') throw new ConflictError('Maintenance was cancelled');
      const updated = await trx
        .updateTable('maintenance_records')
        .set({
          status: 'completed',
          completed_at: new Date(),
          odometer_km: req.body.odometerKm ?? existing.odometer_km,
          cost_cents: req.body.costCents ?? existing.cost_cents,
        })
        .where('id', '=', req.params.id)
        .returningAll()
        .executeTakeFirstOrThrow();
      await trx
        .updateTable('vehicles')
        .set({
          status: 'available',
          ...(req.body.odometerKm !== undefined ? { odometer_km: req.body.odometerKm } : {}),
        })
        .where('id', '=', existing.vehicle_id)
        .where('status', '=', 'maintenance')
        .execute();
      return updated;
    });
    ok(res, record);
  }),
);

fleetRouter.get(
  '/overview',
  requireRoles('dispatcher', 'fleet_admin', 'warehouse_operator'),
  asyncHandler(async (_req, res) => {
    const [vehicles, drivers, maintenance, positions] = await Promise.all([
      db.selectFrom('vehicles').select(['status', (eb) => eb.fn.countAll<number>().as('count')]).groupBy('status').execute(),
      db.selectFrom('drivers').select(['status', (eb) => eb.fn.countAll<number>().as('count')]).groupBy('status').execute(),
      db
        .selectFrom('maintenance_records')
        .select((eb) => eb.fn.countAll<number>().as('count'))
        .where('status', 'in', ['scheduled', 'in_progress'])
        .executeTakeFirst(),
      db
        .selectFrom('vehicles')
        .leftJoin('vehicle_positions', 'vehicle_positions.vehicle_id', 'vehicles.id')
        .select([
          'vehicles.id',
          'vehicles.plate_number',
          'vehicles.status',
          'vehicle_positions.lat',
          'vehicle_positions.lng',
          'vehicle_positions.recorded_at',
        ])
        .execute(),
    ]);
    ok(res, {
      vehicles: Object.fromEntries(vehicles.map((row) => [row.status, Number(row.count)])),
      drivers: Object.fromEntries(drivers.map((row) => [row.status, Number(row.count)])),
      openMaintenance: Number(maintenance?.count ?? 0),
      positions,
    });
  }),
);
