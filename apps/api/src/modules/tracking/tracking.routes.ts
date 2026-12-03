import { Router } from 'express';
import { z } from 'zod';
import { db } from '../../db';
import { AppError, asyncHandler, ForbiddenError, NotFoundError } from '../../lib/errors';
import { ok } from '../../lib/http';
import { idParam, validate } from '../../lib/validate';
import { authenticate, requireRoles } from '../auth/auth.routes';
import { trackingClient } from '../../integrations/tracking';
import { getShipmentTracking } from '../shipments/shipment.service';
import { driverForUser } from '../../lib/access';

export const trackingRouter = Router();
trackingRouter.use(authenticate);

/**
 * The Python services serialise camelCase (pydantic alias generator). The
 * Express API exposes snake_case everywhere else, so normalise the fleet
 * report at the boundary rather than leaking two conventions to clients.
 */
function normaliseFleetReport(raw: Record<string, any>) {
  return {
    generated_at: raw.generatedAt,
    vehicles: raw.vehicles ?? {},
    total_vehicles: raw.totalVehicles ?? 0,
    moving_vehicles: raw.movingVehicles ?? 0,
    idle_vehicles: raw.idleVehicles ?? 0,
    stale_positions: raw.stalePositions ?? 0,
    events_last_hour: raw.eventsLastHour ?? 0,
    delayed_shipments: raw.delayedShipments ?? 0,
    average_speed_kph: raw.averageSpeedKph ?? 0,
    positions: (raw.positions ?? []).map((position: Record<string, any>) => ({
      vehicle_id: position.vehicleId,
      plate_number: position.plateNumber,
      status: position.status,
      lat: position.lat,
      lng: position.lng,
      speed_kph: position.speedKph,
      recorded_at: position.recordedAt,
      age_seconds: position.ageSeconds,
      moving: position.moving,
    })),
  };
}

trackingRouter.get(
  '/fleet-report',
  requireRoles('dispatcher', 'fleet_admin', 'warehouse_operator'),
  asyncHandler(async (_req, res) => {
    try {
      ok(res, normaliseFleetReport(await trackingClient.fleetReport()));
    } catch {
      throw new AppError(
        503,
        'TRACKING_UNAVAILABLE',
        'Tracking service is temporarily unavailable. Please retry shortly.',
      );
    }
  }),
);

trackingRouter.get(
  '/vehicles/:vehicleId/position',
  validate({ params: z.object({ vehicleId: z.string().uuid() }) }),
  asyncHandler(async (req, res) => {
    const user = res.locals.user;
    if (user.role === 'driver') {
      const driver = await driverForUser(user.id);
      const active = driver
        ? await db
            .selectFrom('shipments')
            .select('assigned_vehicle_id')
            .where('assigned_driver_id', '=', driver.id)
            .where('status', 'in', ['assigned', 'in_transit'])
            .executeTakeFirst()
        : undefined;
      if (!driver || (driver.current_vehicle_id !== req.params.vehicleId && active?.assigned_vehicle_id !== req.params.vehicleId)) {
        throw new ForbiddenError('Drivers may only view their own vehicle position');
      }
    } else if (!['dispatcher', 'fleet_admin', 'warehouse_operator'].includes(user.role)) {
      throw new ForbiddenError('Your role cannot view live vehicle positions');
    }

    const position = await db
      .selectFrom('vehicle_positions')
      .selectAll()
      .where('vehicle_id', '=', req.params.vehicleId)
      .executeTakeFirst();
    if (!position) throw new NotFoundError('Vehicle position');
    ok(res, position);
  }),
);

trackingRouter.get(
  '/shipments/:id/eta',
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    ok(res, await getShipmentTracking(req.params.id, res.locals.user, false));
  }),
);
