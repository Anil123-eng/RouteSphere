import { db } from '../db';
import { createNotification } from '../modules/notifications/notification.service';
import { logger } from '../lib/logger';

/**
 * Finds shipments whose promise time has passed and which are not terminal.
 * The UPDATE is atomic and guarded by is_delayed = false, so concurrent workers
 * cannot double-notify. The unique dedupe key is a second safety net.
 */
export async function detectDelayedShipments(now: Date = new Date()) {
  const delayed = await db
    .updateTable('shipments')
    .set({ is_delayed: true, delay_notified_at: now })
    .where('promised_at', '<', now)
    .where('status', 'not in', ['delivered', 'cancelled'])
    .where('is_delayed', '=', false)
    .returningAll()
    .execute();

  for (const shipment of delayed) {
    await createNotification(db, {
      userId: shipment.customer_id,
      shipmentId: shipment.id,
      template: 'shipment_delayed',
      payload: {
        reference: shipment.reference,
        promisedAt: shipment.promised_at,
        status: shipment.status,
      },
      dedupeKey: `shipment-delayed:${shipment.id}:${new Date(shipment.promised_at).toISOString()}`,
    });
  }

  if (delayed.length > 0) {
    logger.warn({ count: delayed.length }, 'shipments marked delayed');
  }
  return delayed;
}
