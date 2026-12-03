import { Queue } from 'bullmq';
import IORedis from 'ioredis';
import { env } from '../config/env';

let connection: IORedis | null = null;
let notificationQueue: Queue | null = null;

export function getRedisConnection(): IORedis {
  if (!connection) {
    connection = new IORedis(env.redisUrl, {
      maxRetriesPerRequest: null,
      enableReadyCheck: false,
      lazyConnect: true,
    });
    connection.on('error', () => {
      // Errors are handled by callers; avoid noisy unhandled event crashes.
    });
  }
  return connection;
}

export function getNotificationQueue(): Queue | null {
  if (env.isTest) return null;
  if (!notificationQueue) {
    notificationQueue = new Queue('notifications', { connection: getRedisConnection() });
  }
  return notificationQueue;
}

export async function closeQueues(): Promise<void> {
  await notificationQueue?.close();
  notificationQueue = null;
  if (connection) {
    await connection.quit().catch(() => undefined);
    connection = null;
  }
}
