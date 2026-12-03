import { Router } from 'express';
import { z } from 'zod';
import { db } from '../../db';
import { asyncHandler, ConflictError, NotFoundError } from '../../lib/errors';
import { ok, pageMeta } from '../../lib/http';
import { idParam, paginationQuery, validate } from '../../lib/validate';
import { authenticate, requireRoles } from '../auth/auth.routes';
import { publishNotification, queueStatusCounts } from '../notifications/notification.service';

export const notificationRouter = Router();
notificationRouter.use(authenticate);

notificationRouter.get(
  '/',
  requireRoles('dispatcher', 'fleet_admin'),
  validate({
    query: paginationQuery.extend({
      status: z.enum(['queued', 'sending', 'sent', 'failed', 'dead_letter']).optional(),
      shipmentId: z.string().uuid().optional(),
    }),
  }),
  asyncHandler(async (_req, res) => {
    const { page, pageSize, status, shipmentId } = res.locals.query;
    let query: any = db
      .selectFrom('notifications')
      .leftJoin('shipments', 'shipments.id', 'notifications.shipment_id')
      .selectAll('notifications')
      .select([
        'shipments.reference',
        (eb: any) => eb.fn.countAll().over().as('total_count'),
      ]);
    if (status) query = query.where('notifications.status', '=', status);
    if (shipmentId) query = query.where('notifications.shipment_id', '=', shipmentId);
    const rows = await query
      .orderBy('notifications.created_at', 'desc')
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

notificationRouter.get(
  '/stats',
  requireRoles('dispatcher', 'fleet_admin'),
  asyncHandler(async (_req, res) => {
    ok(res, await queueStatusCounts());
  }),
);

notificationRouter.post(
  '/:id/retry',
  requireRoles('fleet_admin'),
  validate({ params: idParam }),
  asyncHandler(async (req, res) => {
    const row = await db
      .selectFrom('notifications')
      .selectAll()
      .where('id', '=', req.params.id)
      .executeTakeFirst();
    if (!row) throw new NotFoundError('Notification');
    if (row.status === 'sent') throw new ConflictError('Notification was already sent');
    const updated = await db
      .updateTable('notifications')
      .set({
        status: 'queued',
        attempts: 0,
        last_error: null,
        next_attempt_at: null,
      })
      .where('id', '=', row.id)
      .returningAll()
      .executeTakeFirstOrThrow();
    await publishNotification(updated.id);
    ok(res, updated);
  }),
);
