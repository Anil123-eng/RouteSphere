import { db } from '../db';
import { logger } from '../lib/logger';
import { notificationProvider, NotificationMessage } from '../integrations/notifications';

export interface NotificationProvider {
  send(message: NotificationMessage): Promise<{ providerMessageId: string; provider: string }>;
}

/**
 * One delivery attempt. Callers (BullMQ) own retry scheduling. The row is
 * marked `sending` before the provider call, so a crash leaves an auditable
 * state rather than a silent loss. Dedupe keys make provider calls safe to retry.
 */
export async function processNotification(
  notificationId: string,
  provider: NotificationProvider = notificationProvider,
) {
  const row = await db
    .selectFrom('notifications')
    .leftJoin('users', 'users.id', 'notifications.user_id')
    .leftJoin('shipments', 'shipments.id', 'notifications.shipment_id')
    .select([
      'notifications.id',
      'notifications.channel',
      'notifications.template',
      'notifications.payload',
      'notifications.status',
      'notifications.attempts',
      'notifications.dedupe_key',
      'users.email as user_email',
      'shipments.reference',
    ])
    .where('notifications.id', '=', notificationId)
    .executeTakeFirst();

  if (!row) throw new Error(`Notification ${notificationId} not found`);
  if (row.status === 'sent') return { status: 'skipped', reason: 'already_sent' };

  await db
    .updateTable('notifications')
    .set({ status: 'sending', attempts: row.attempts + 1 })
    .where('id', '=', notificationId)
    .execute();

  const payload = (row.payload ?? {}) as Record<string, unknown>;
  const message: NotificationMessage = {
    to: row.user_email ?? String(payload.to ?? 'ops@routesphere.test'),
    channel: row.channel,
    template: row.template,
    payload: { ...payload, reference: row.reference },
    dedupeKey: row.dedupe_key,
  };

  try {
    const result = await provider.send(message);
    await db
      .updateTable('notifications')
      .set({
        status: 'sent',
        provider_message_id: result.providerMessageId,
        sent_at: new Date(),
        last_error: null,
        next_attempt_at: null,
      })
      .where('id', '=', notificationId)
      .execute();
    return { status: 'sent', providerMessageId: result.providerMessageId };
  } catch (error) {
    const messageText = error instanceof Error ? error.message : 'Unknown provider error';
    await db
      .updateTable('notifications')
      .set({
        status: 'failed',
        last_error: messageText.slice(0, 500),
        next_attempt_at: new Date(Date.now() + 30_000),
      })
      .where('id', '=', notificationId)
      .execute();
    logger.warn({ notificationId, err: error }, 'notification attempt failed');
    throw error;
  }
}

export async function markDeadLetter(notificationId: string, error: string) {
  await db
    .updateTable('notifications')
    .set({ status: 'dead_letter', last_error: error.slice(0, 500) })
    .where('id', '=', notificationId)
    .execute();
}
