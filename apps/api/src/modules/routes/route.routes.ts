import { Router } from 'express';
import { z } from 'zod';
import { db } from '../../db';
import { AppError, asyncHandler, NotFoundError, ValidationError } from '../../lib/errors';
import { created, ok } from '../../lib/http';
import { idParam, validate } from '../../lib/validate';
import { authenticate, requireRoles } from '../auth/auth.routes';
import { routingClient } from '../../integrations/routing';
import { getShipmentDetail, getShipmentRow } from '../shipments/shipment.service';

const optimizeSchema = z.object({
  shipmentId: z.string().uuid(),
  vehicleId: z.string().uuid().optional(),
  driverId: z.string().uuid().optional(),
  averageSpeedKph: z.number().min(10).max(120).optional(),
});

export const routeRouter = Router();
routeRouter.use(authenticate);
routeRouter.use(requireRoles('dispatcher', 'fleet_admin'));

routeRouter.post(
  '/optimize',
  validate({ body: optimizeSchema }),
  asyncHandler(async (req, res) => {
    const shipment = await getShipmentRow(req.body.shipmentId);
    if (['delivered', 'cancelled'].includes(shipment.status)) {
      throw new ValidationError(`Cannot plan a route for a ${shipment.status} shipment`);
    }
    const vehicleId = req.body.vehicleId ?? shipment.assigned_vehicle_id;
    const driverId = req.body.driverId ?? shipment.assigned_driver_id;
    if (!vehicleId || !driverId) {
      throw new ValidationError('A vehicle and driver must be selected before route planning');
    }

    const [vehicle, warehouse, stops] = await Promise.all([
      db.selectFrom('vehicles').selectAll().where('id', '=', vehicleId).executeTakeFirst(),
      db
        .selectFrom('warehouses')
        .selectAll()
        .where('id', '=', shipment.origin_warehouse_id)
        .executeTakeFirst(),
      db
        .selectFrom('shipment_stops')
        .selectAll()
        .where('shipment_id', '=', shipment.id)
        .orderBy('sequence')
        .execute(),
    ]);
    if (!vehicle) throw new ValidationError('Vehicle not found');
    if (!warehouse) throw new ValidationError('Origin warehouse not found');

    let result: Record<string, any>;
    try {
      result = await routingClient.optimize({
        depot: { lat: warehouse.lat, lng: warehouse.lng, address: warehouse.address_line },
        stops: stops.map((stop) => ({
          id: stop.id,
          address: stop.address,
          lat: stop.lat,
          lng: stop.lng,
          demandWeightKg: stop.stop_type === 'pickup' ? shipment.weight_kg : 0,
          windowStart: new Date(stop.window_start).toISOString(),
          windowEnd: new Date(stop.window_end).toISOString(),
          serviceMinutes: 15,
        })),
        vehicle: {
          capacityWeightKg: vehicle.capacity_weight_kg,
          maxStops: 12,
        },
        options: { returnToDepot: false, averageSpeedKph: req.body.averageSpeedKph },
      });
    } catch {
      throw new AppError(
        503,
        'ROUTE_SERVICE_UNAVAILABLE',
        'Route optimization is temporarily unavailable. Please retry shortly.',
      );
    }

    if (Array.isArray(result.unassigned) && result.unassigned.length > 0) {
      throw new ValidationError('No feasible route fits the vehicle capacity and delivery windows', {
        unassigned: result.unassigned,
      });
    }
    if (!Array.isArray(result.stops) || result.stops.length !== stops.length) {
      throw new AppError(502, 'ROUTE_PROVIDER_ERROR', 'Route service returned an incomplete plan');
    }

    const stopById = new Map(stops.map((stop) => [stop.id, stop]));
    const plan = await db.transaction().execute(async (trx) => {
      const inserted = await trx
        .insertInto('route_plans')
        .values({
          shipment_id: shipment.id,
          vehicle_id: vehicleId,
          driver_id: driverId,
          algorithm: result.algorithm ?? 'nearest_neighbor+2opt',
          total_distance_km: Number(result.totalDistanceKm ?? 0),
          total_duration_min: Math.round(Number(result.totalDurationMin ?? 0)),
          planned_start_at: new Date(),
          created_by: res.locals.user.id,
        })
        .returningAll()
        .executeTakeFirstOrThrow();

      for (const [index, routed] of result.stops.entries()) {
        const stop = stopById.get(routed.id);
        if (!stop) continue;
        await trx
          .insertInto('route_stops')
          .values({
            route_plan_id: inserted.id,
            sequence: index + 1,
            stop_type: stop.stop_type,
            shipment_id: shipment.id,
            address: stop.address,
            lat: stop.lat,
            lng: stop.lng,
            demand_weight_kg: stop.stop_type === 'pickup' ? shipment.weight_kg : 0,
            window_start: stop.window_start,
            window_end: stop.window_end,
            eta_at: routed.etaAt ? new Date(routed.etaAt) : null,
            distance_from_prev_km: Number(routed.distanceFromPrevKm ?? 0),
            duration_from_prev_min: Math.round(Number(routed.durationFromPrevMin ?? 0)),
          })
          .execute();
      }

      await trx
        .updateTable('shipments')
        .set({ route_plan_id: inserted.id, version: shipment.version + 1 })
        .where('id', '=', shipment.id)
        .execute();

      return inserted;
    });

    created(res, { plan, optimization: result });
  }),
);

routeRouter.get(
  '/:id',
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    const plan = await db
      .selectFrom('route_plans')
      .selectAll()
      .where('id', '=', req.params.id)
      .executeTakeFirst();
    if (!plan) throw new NotFoundError('Route plan');
    const [stops, shipment] = await Promise.all([
      db
        .selectFrom('route_stops')
        .selectAll()
        .where('route_plan_id', '=', plan.id)
        .orderBy('sequence')
        .execute(),
      getShipmentDetail(plan.shipment_id),
    ]);
    ok(res, { plan, stops, shipment });
  }),
);
