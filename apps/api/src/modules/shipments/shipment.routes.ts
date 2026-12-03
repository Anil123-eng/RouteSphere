import { Router } from 'express';
import { z } from 'zod';
import { authenticate, requireRoles } from '../auth/auth.routes';
import { idParam, paginationQuery, validate } from '../../lib/validate';
import { asyncHandler } from '../../lib/errors';
import { created, ok } from '../../lib/http';
import { idempotency } from '../../middleware/idempotency';
import {
  analyticsSummary,
  assignShipment,
  cancelShipment,
  captureProof,
  changeStatus,
  createLabel,
  createShipment,
  getShipmentDetail,
  getShipmentTracking,
  listShipments,
  publicTrack,
  updateShipment,
} from './shipment.service';
import { assertCanViewShipment } from '../../lib/access';

const iso = z.string().datetime({ offset: true }).or(z.string().datetime());

const createSchema = z
  .object({
    customerId: z.string().uuid(),
    originWarehouseId: z.string().uuid(),
    recipientName: z.string().min(2).max(120),
    recipientPhone: z.string().min(6).max(30),
    destinationAddress: z.string().min(5).max(300),
    destinationCity: z.string().min(2).max(100),
    destinationLat: z.number().min(-90).max(90),
    destinationLng: z.number().min(-180).max(180),
    priority: z.enum(['standard', 'express', 'same_day']).default('standard'),
    weightKg: z.number().positive().max(50_000),
    volumeM3: z.number().positive().max(500),
    pickupWindowStart: iso,
    pickupWindowEnd: iso,
    deliveryWindowStart: iso,
    deliveryWindowEnd: iso,
    promisedAt: iso.optional(),
    notes: z.string().max(1000).optional(),
  })
  .superRefine((value, ctx) => {
    if (new Date(value.pickupWindowStart) >= new Date(value.pickupWindowEnd)) {
      ctx.addIssue({ code: 'custom', path: ['pickupWindowEnd'], message: 'Pickup window end must be after start' });
    }
    if (new Date(value.deliveryWindowStart) >= new Date(value.deliveryWindowEnd)) {
      ctx.addIssue({ code: 'custom', path: ['deliveryWindowEnd'], message: 'Delivery window end must be after start' });
    }
    if (new Date(value.pickupWindowEnd) > new Date(value.deliveryWindowEnd)) {
      ctx.addIssue({ code: 'custom', path: ['deliveryWindowEnd'], message: 'Pickup must finish before delivery window ends' });
    }
  });

const patchSchema = z
  .object({
    version: z.number().int().min(1),
    recipientName: z.string().min(2).max(120).optional(),
    recipientPhone: z.string().min(6).max(30).optional(),
    destinationAddress: z.string().min(5).max(300).optional(),
    destinationCity: z.string().min(2).max(100).optional(),
    destinationLat: z.number().min(-90).max(90).optional(),
    destinationLng: z.number().min(-180).max(180).optional(),
    priority: z.enum(['standard', 'express', 'same_day']).optional(),
    notes: z.string().max(1000).nullable().optional(),
    promisedAt: iso.optional(),
  })
  .strict();

const listSchema = paginationQuery.extend({
  status: z.enum(['pending', 'assigned', 'in_transit', 'delivered', 'failed', 'cancelled']).optional(),
  priority: z.enum(['standard', 'express', 'same_day']).optional(),
  q: z.string().max(100).optional(),
  delayed: z
    .enum(['true', 'false'])
    .transform((value) => value === 'true')
    .optional(),
  customerId: z.string().uuid().optional(),
  driverId: z.string().uuid().optional(),
  warehouseId: z.string().uuid().optional(),
  from: iso.optional(),
  to: iso.optional(),
});

const assignSchema = z.object({ driverId: z.string().uuid(), vehicleId: z.string().uuid() });

const statusSchema = z.object({
  status: z.enum(['pending', 'assigned', 'in_transit', 'delivered', 'failed', 'cancelled']),
  reason: z.string().max(500).optional(),
  version: z.number().int().min(1),
});

const proofSchema = z
  .object({
    proofType: z.enum(['photo', 'signature', 'otp', 'document']),
    fileUrl: z.string().url().max(1000).optional(),
    signatureData: z.string().max(500_000).optional(),
    otpCode: z.string().min(4).max(10).optional(),
    recipientName: z.string().min(2).max(120),
    notes: z.string().max(1000).optional(),
  })
  .superRefine((value, ctx) => {
    if ((value.proofType === 'photo' || value.proofType === 'document') && !value.fileUrl) {
      ctx.addIssue({ code: 'custom', path: ['fileUrl'], message: 'A file URL is required' });
    }
    if (value.proofType === 'signature' && !value.signatureData) {
      ctx.addIssue({ code: 'custom', path: ['signatureData'], message: 'Signature data is required' });
    }
    if (value.proofType === 'otp' && !value.otpCode) {
      ctx.addIssue({ code: 'custom', path: ['otpCode'], message: 'OTP code is required' });
    }
  });

export const shipmentRouter = Router();
shipmentRouter.use(authenticate);

shipmentRouter.get(
  '/',
  validate({ query: listSchema }),
  asyncHandler(async (_req, res) => {
    const result = await listShipments(res.locals.user, res.locals.query);
    ok(res, result.items, result.meta);
  }),
);

shipmentRouter.post(
  '/',
  requireRoles('dispatcher', 'fleet_admin'),
  validate({ body: createSchema }),
  asyncHandler(async (req, res) => {
    const result = await createShipment(req.body, res.locals.user);
    created(res, result);
  }),
);

shipmentRouter.get(
  '/analytics/summary',
  requireRoles('dispatcher', 'fleet_admin', 'warehouse_operator'),
  asyncHandler(async (_req, res) => {
    ok(res, await analyticsSummary());
  }),
);

shipmentRouter.get(
  '/:id',
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    const detail = await getShipmentDetail(req.params.id);
    await assertCanViewShipment(detail as any, res.locals.user);
    ok(res, detail);
  }),
);

shipmentRouter.patch(
  '/:id',
  requireRoles('dispatcher', 'fleet_admin'),
  validate({ params: idParam, body: patchSchema }),
  asyncHandler(async (req, res) => {
    const { version, ...patch } = req.body;
    ok(res, await updateShipment(req.params.id, patch, version, res.locals.user));
  }),
);

shipmentRouter.post(
  '/:id/assign',
  requireRoles('dispatcher', 'fleet_admin'),
  validate({ params: idParam, body: assignSchema }),
  idempotency,
  asyncHandler(async (req, res) => {
    await assignShipment(req.params.id, req.body, res.locals.user);
    ok(res, await getShipmentDetail(req.params.id));
  }),
);

shipmentRouter.post(
  '/:id/status',
  requireRoles('driver', 'dispatcher', 'fleet_admin'),
  validate({ params: idParam, body: statusSchema }),
  asyncHandler(async (req, res) => {
    ok(res, await changeStatus(req.params.id, req.body, res.locals.user));
  }),
);

shipmentRouter.post(
  '/:id/cancel',
  requireRoles('dispatcher', 'fleet_admin'),
  validate({ params: idParam, body: z.object({ reason: z.string().min(3).max(500) }) }),
  asyncHandler(async (req, res) => {
    ok(res, await cancelShipment(req.params.id, req.body.reason, res.locals.user));
  }),
);

shipmentRouter.post(
  '/:id/proof',
  requireRoles('driver', 'dispatcher', 'fleet_admin'),
  validate({ params: idParam, body: proofSchema }),
  idempotency,
  asyncHandler(async (req, res) => {
    ok(res, await captureProof(req.params.id, req.body, res.locals.user));
  }),
);

shipmentRouter.get(
  '/:id/tracking',
  validate({
    params: idParam,
    query: z.object({ includeHistory: z.enum(['true', 'false']).default('false') }),
  }),
  asyncHandler(async (req, res) => {
    ok(
      res,
      await getShipmentTracking(
        req.params.id,
        res.locals.user,
        res.locals.query.includeHistory === 'true',
      ),
    );
  }),
);

shipmentRouter.post(
  '/:id/label',
  requireRoles('dispatcher', 'fleet_admin'),
  validate({ params: idParam }),
  idempotency,
  asyncHandler(async (req, res) => {
    created(res, await createLabel(req.params.id));
  }),
);

export const publicRouter = Router();

publicRouter.get(
  '/track/:reference',
  validate({
    params: z.object({ reference: z.string().regex(/^RS-\d{4}-\d{6}$/i, 'Invalid tracking reference') }),
    query: z.object({ phone: z.string().min(4).max(30) }),
  }),
  asyncHandler(async (req, res) => {
    ok(res, await publicTrack(req.params.reference, res.locals.query.phone));
  }),
);
