import { Router } from 'express';
import { z } from 'zod';
import { db } from '../../db';
import { asyncHandler, AppError } from '../../lib/errors';
import { logger } from '../../lib/logger';
import { verifyWebhookSignature } from '../../integrations/notifications';

const payloadSchema = z.object({
  id: z.string().min(1).max(200),
  status: z.enum(['delivered', 'failed', 'bounced']),
  notificationId: z.string().uuid().optional(),
  error: z.string().max(500).optional(),
});

export const webhookRouter = Router();

webhookRouter.post(
  '/notifications',
  asyncHandler(async (req, res) => {
    const rawBody = (req as any).rawBody as Buffer | undefined;
    const signature = req.header('x-routesphere-signature');
    const valid = rawBody ? verifyWebhookSignature(rawBody, signature) : false;
    const parsed = payloadSchema.safeParse(req.body);

    if (!parsed.success) {
      throw new AppError(422, 'INVALID_WEBHOOK_PAYLOAD', 'Webhook payload is invalid');
    }

    if (!valid) {
      await db
        .insertInto('webhook_events')
        .values({
          provider: 'notification-provider',
          external_id: parsed.data.id,
          payload: req.body,
          signature_valid: false,
          status: 'failed',
          error: 'Invalid signature',
        })
        .onConflict((oc) => oc.columns(['provider', 'external_id']).doNothing())
        .execute();
      logger.warn({ externalId: parsed.data.id }, 'rejected webhook with invalid signature');
      throw new AppError(401, 'INVALID_SIGNATURE', 'Webhook signature verification failed');
    }

    const inserted = await db
      .insertInto('webhook_events')
      .values({
        provider: 'notification-provider',
        external_id: parsed.data.id,
        payload: req.body,
        signature_valid: true,
      })
      .onConflict((oc) => oc.columns(['provider', 'external_id']).doNothing())
      .returning('id')
      .executeTakeFirst();

    if (!inserted) {
      res.status(200).json({ data: { received: true, duplicate: true } });
      return;
    }

    await db.transaction().execute(async (trx) => {
      let query: any = trx.updateTable('notifications').set({
        status: parsed.data.status === 'delivered' ? 'sent' : 'failed',
        ...(parsed.data.status === 'delivered' ? { sent_at: new Date() } : {}),
        ...(parsed.data.error ? { last_error: parsed.data.error } : {}),
      });
      if (parsed.data.notificationId) {
        query = query.where('id', '=', parsed.data.notificationId);
      } else {
        query = query.where('provider_message_id', '=', parsed.data.id);
      }
      await query.execute();

      await trx
        .updateTable('webhook_events')
        .set({ status: 'processed', processed_at: new Date() })
        .where('id', '=', inserted.id)
        .execute();
    });

    res.status(200).json({ data: { received: true, duplicate: false } });
  }),
);
