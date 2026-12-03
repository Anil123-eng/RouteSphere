import { Queue, Worker } from 'bullmq';
import { env } from './config/env';
import { db } from './db';
import { logger } from './lib/logger';
import { getRedisConnection } from './queue/queues';
import { detectDelayedShipments } from './jobs/delayed';
import { markDeadLetter, processNotification } from './jobs/notification.processor';

const connection = getRedisConnection();

const notificationWorker = new Worker(
  'notifications',
  async (job) => {
    if (job.name !== 'send-notification') return;
    await processNotification(job.data.notificationId);
  },
  { connection, concurrency: 5 },
);

notificationWorker.on('failed', async (job, error) => {
  if (!job) return;
  logger.error({ jobId: job.id, err: error }, 'notification job failed');
  const attempts = job.opts.attempts ?? 1;
  if (job.attemptsMade >= attempts) {
    await markDeadLetter(job.data.notificationId, error.message);
    await db
      .insertInto('job_failures')
      .values({
        queue: 'notifications',
        job_name: job.name,
        job_id: job.id ?? null,
        payload: job.data,
        error: error.message.slice(0, 2000),
        attempts: job.attemptsMade,
        status: 'open',
      })
      .execute();
  }
});

notificationWorker.on('completed', (job) => {
  logger.info({ jobId: job.id }, 'notification job completed');
});

const dispatchQueue = new Queue('dispatch-jobs', { connection });
const dispatchWorker = new Worker(
  'dispatch-jobs',
  async (job) => {
    if (job.name === 'detect-delayed') {
      const delayed = await detectDelayedShipments();
      return { delayed: delayed.length };
    }
    if (job.name === 'sweep-outbox') {
      const queued = await db
        .selectFrom('notifications')
        .select('id')
        .where('status', '=', 'queued')
        .orderBy('created_at')
        .limit(100)
        .execute();
      const { publishNotification } = await import('./modules/notifications/notification.service');
      for (const row of queued) await publishNotification(row.id);
      return { republished: queued.length };
    }
  },
  { connection, concurrency: 1 },
);

dispatchWorker.on('failed', async (job, error) => {
  logger.error({ jobId: job?.id, err: error }, 'dispatch job failed');
  if (job) {
    await db
      .insertInto('job_failures')
      .values({
        queue: 'dispatch-jobs',
        job_name: job.name,
        job_id: job.id ?? null,
        payload: job.data,
        error: error.message.slice(0, 2000),
        attempts: job.attemptsMade,
      })
      .execute();
  }
});

async function main() {
  await dispatchQueue.upsertJobScheduler(
    'delayed-sweep',
    { every: 60_000 },
    { name: 'detect-delayed', opts: { removeOnComplete: 100, removeOnFail: 100 } },
  );
  await dispatchQueue.upsertJobScheduler(
    'outbox-sweep',
    { every: 120_000 },
    { name: 'sweep-outbox', opts: { removeOnComplete: 100, removeOnFail: 100 } },
  );
  logger.info({ env: env.nodeEnv }, 'RouteSphere worker started');
}

async function shutdown(signal: string) {
  logger.info({ signal }, 'worker shutting down');
  await Promise.allSettled([
    notificationWorker.close(),
    dispatchWorker.close(),
    dispatchQueue.close(),
  ]);
  await db.destroy();
  process.exit(0);
}

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));

main().catch(async (error) => {
  logger.error({ err: error }, 'worker failed to start');
  await shutdown('startup-error');
});
