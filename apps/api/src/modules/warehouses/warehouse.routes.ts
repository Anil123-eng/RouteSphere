import { Router } from 'express';
import { z } from 'zod';
import { db } from '../../db';
import { asyncHandler, NotFoundError } from '../../lib/errors';
import { created, ok, pageMeta } from '../../lib/http';
import { idParam, paginationQuery, validate } from '../../lib/validate';
import { authenticate, requireRoles } from '../auth/auth.routes';

const warehouseSchema = z.object({
  name: z.string().min(2).max(120),
  code: z.string().min(2).max(20).regex(/^[A-Z0-9-]+$/, 'Use uppercase letters, digits and dashes'),
  addressLine: z.string().min(5).max(300),
  city: z.string().min(2).max(100),
  country: z.string().length(2).default('IN'),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  timezone: z.string().max(60).default('UTC'),
});

export const warehouseRouter = Router();
warehouseRouter.use(authenticate);

warehouseRouter.get(
  '/',
  requireRoles('dispatcher', 'fleet_admin', 'warehouse_operator'),
  validate({
    query: paginationQuery.extend({
      q: z.string().max(80).optional(),
      active: z.enum(['true', 'false']).optional(),
    }),
  }),
  asyncHandler(async (_req, res) => {
    const { page, pageSize, q, active } = res.locals.query;
    let query: any = db
      .selectFrom('warehouses')
      .selectAll()
      .select((eb: any) => eb.fn.countAll().over().as('total_count'));
    if (q) query = query.where('name', 'ilike', `%${q}%`);
    if (active !== undefined) query = query.where('is_active', '=', active === 'true');
    const rows = await query
      .orderBy('name')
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

warehouseRouter.post(
  '/',
  requireRoles('fleet_admin'),
  validate({ body: warehouseSchema }),
  asyncHandler(async (req, res) => {
    const body = req.body;
    const inserted = await db
      .insertInto('warehouses')
      .values({
        name: body.name,
        code: body.code,
        address_line: body.addressLine,
        city: body.city,
        country: body.country,
        lat: body.lat,
        lng: body.lng,
        timezone: body.timezone,
      })
      .returningAll()
      .executeTakeFirstOrThrow();
    created(res, inserted);
  }),
);

warehouseRouter.get(
  '/:id',
  requireRoles('dispatcher', 'fleet_admin', 'warehouse_operator'),
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    const row = await db
      .selectFrom('warehouses')
      .selectAll()
      .where('id', '=', req.params.id)
      .executeTakeFirst();
    if (!row) throw new NotFoundError('Warehouse');
    ok(res, row);
  }),
);

warehouseRouter.get(
  '/:id/overview',
  requireRoles('warehouse_operator', 'dispatcher', 'fleet_admin'),
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    const warehouse = await db
      .selectFrom('warehouses')
      .selectAll()
      .where('id', '=', req.params.id)
      .executeTakeFirst();
    if (!warehouse) throw new NotFoundError('Warehouse');

    const [byStatus, inbound, outbound, vehicles, openMaintenance] = await Promise.all([
      db
        .selectFrom('shipments')
        .select(['status', (eb) => eb.fn.countAll<number>().as('count')])
        .where('origin_warehouse_id', '=', req.params.id)
        .groupBy('status')
        .execute(),
      db
        .selectFrom('shipments')
        .selectAll()
        .where('origin_warehouse_id', '=', req.params.id)
        .where('status', 'in', ['pending', 'assigned'])
        .orderBy('pickup_window_start')
        .limit(10)
        .execute(),
      db
        .selectFrom('shipments')
        .selectAll()
        .where('origin_warehouse_id', '=', req.params.id)
        .where('status', '=', 'in_transit')
        .orderBy('promised_at')
        .limit(10)
        .execute(),
      db
        .selectFrom('vehicles')
        .select(['status', (eb) => eb.fn.countAll<number>().as('count')])
        .where('warehouse_id', '=', req.params.id)
        .groupBy('status')
        .execute(),
      db
        .selectFrom('maintenance_records')
        .innerJoin('vehicles', 'vehicles.id', 'maintenance_records.vehicle_id')
        .select((eb) => eb.fn.countAll<number>().as('count'))
        .where('vehicles.warehouse_id', '=', req.params.id)
        .where('maintenance_records.status', 'in', ['scheduled', 'in_progress'])
        .executeTakeFirst(),
    ]);

    ok(res, {
      warehouse,
      shipmentsByStatus: Object.fromEntries(byStatus.map((row) => [row.status, Number(row.count)])),
      inbound,
      outbound,
      vehiclesByStatus: Object.fromEntries(vehicles.map((row) => [row.status, Number(row.count)])),
      openMaintenance: Number(openMaintenance?.count ?? 0),
    });
  }),
);
