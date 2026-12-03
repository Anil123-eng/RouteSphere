import { Router } from 'express';
import { z } from 'zod';
import { asyncHandler, AppError } from '../../lib/errors';
import { ok } from '../../lib/http';
import { validate } from '../../lib/validate';
import { authenticate, requireRoles } from '../auth/auth.routes';
import { mapsClient } from '../../integrations/maps';
import { env } from '../../config/env';

export const integrationRouter = Router();

integrationRouter.get(
  '/status',
  asyncHandler(async (_req, res) => {
    ok(res, {
      maps: env.mapsProviderUrl ? 'configured' : 'sandbox-deterministic',
      notifications: env.notificationProviderUrl ? 'configured' : 'sandbox-mock',
      labels: env.labelProviderUrl ? 'configured' : 'sandbox-mock',
      tracking: env.trackingServiceUrl,
      routing: env.routingServiceUrl,
    });
  }),
);

integrationRouter.post(
  '/geocode',
  authenticate,
  requireRoles('dispatcher', 'fleet_admin', 'warehouse_operator'),
  validate({ body: z.object({ address: z.string().min(3).max(300) }) }),
  asyncHandler(async (req, res) => {
    try {
      ok(res, await mapsClient.geocode(req.body.address));
    } catch (error: any) {
      throw new AppError(
        502,
        'MAPS_PROVIDER_ERROR',
        'Geocoding provider is unavailable. Please retry or enter coordinates manually.',
        { retryable: error?.retryable ?? true },
      );
    }
  }),
);
