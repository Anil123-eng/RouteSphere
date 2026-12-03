import crypto from 'node:crypto';
import { env } from '../config/env';
import { fetchJson } from './http';

export interface NotificationMessage {
  to: string;
  channel: 'email' | 'sms' | 'push';
  template: string;
  payload: Record<string, unknown>;
  dedupeKey: string;
}

export const notificationProvider = {
  async send(message: NotificationMessage): Promise<{ providerMessageId: string; provider: string }> {
    if (!env.notificationProviderUrl) {
      return {
        providerMessageId: `sandbox-${crypto.createHash('sha1').update(message.dedupeKey).digest('hex').slice(0, 16)}`,
        provider: 'sandbox-mock',
      };
    }
    const result = await fetchJson<{ id: string }>(
      `${env.notificationProviderUrl.replace(/\/$/, '')}/messages`,
      {
        method: 'POST',
        body: JSON.stringify(message),
        headers: { authorization: `Bearer ${env.notificationProviderKey}` },
        idempotencyKey: message.dedupeKey,
      },
    );
    return { providerMessageId: result.id, provider: 'notification-provider' };
  },
};

export function verifyWebhookSignature(rawBody: Buffer, signature: string | undefined): boolean {
  if (!signature) return false;
  const expected = crypto
    .createHmac('sha256', env.notificationWebhookSecret)
    .update(rawBody)
    .digest('hex');
  const provided = signature.startsWith('sha256=') ? signature.slice(7) : signature;
  const a = Buffer.from(expected);
  const b = Buffer.from(provided);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
