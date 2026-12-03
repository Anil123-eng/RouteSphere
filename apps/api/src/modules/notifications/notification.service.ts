import crypto from 'node:crypto';
import { Kysely } from 'kysely';
import { db } from '../../db';
import { Database } from '../../db/types';
import { logger } from '../../lib/logger';
import { getNotificationQueue } from '../../queue/queues';

type Executor = Kysely<Database> | any;

export interface NotificationInput {
  userId?: string | null;
  shipmentId?: string | null;
  channel?: 'email' | 'sms' | 'push';
  template: string;
  payload?: Record<string, unknown>;
  dedupeKey: string;
}

/**
 * Transactional outbox: the notification row is written with the business
 * change. Queue publication is best-effort; the worker also sweeps queued rows,
 * so a Redis outage cannot lose notifications.
 */
export async function createNotification(
  executor: Executor,
  input: NotificationInput,
): Promise<string | null> {
  const row = await executor
    .insertInto('notifications')
    .values({
      user_id: input.userId ?? null,
      shipment_id: input.shipmentId ?? null,
      channel: input.channel ?? 'email',
      template: input.template,
      payload: input.payload ?? {},
      dedupe_key: input.dedupeKey,
    })
    .onConflict((oc: any) => oc.column('dedupe_key').doNothing())
    .returning('id')
    .executeTakeFirst();

  if (!row) return null;
  void publishNotification(row.id);
  return row.id;
}

export async function publishNotification(id: string): Promise<void> {
  try {
    const queue = getNotificationQueue();
    if (!queue) return;
    await queue.add(
      'send-notification',
      { notificationId: id },
      {
        jobId: `notification-${id}`,
        attempts: 5,
        backoff: { type: 'exponential', delay: 2_000 },
        removeOnComplete: 500,
        removeOnFail: 1_000,
      },
    );
  } catch (error) {
    logger.warn({ err: error, notificationId: id }, 'notification queue unavailable; outbox retained');
  }
}

export function notificationDedupeKey(parts: Array<string | null | undefined>): string {
  return crypto.createHash('sha256').update(parts.filter(Boolean).join(':')).digest('hex');
}

export async function queueStatusCounts() {
  const rows = await db
    .selectFrom('notifications')
    .select(['status', (eb) => eb.fn.countAll<number>().as('count')])
    .groupBy('status')
    .execute();
  return Object.fromEntries(rows.map((row) => [row.status, Number(row.count)]));
}
