import { createServer } from 'node:http';
import { createApp } from './app';
import { env } from './config/env';
import { logger } from './lib/logger';
import { closeDb } from './db';
import { closeQueues } from './queue/queues';

const app = createApp();
const server = createServer(app);

server.listen(env.port, () => {
  logger.info({ port: env.port, env: env.nodeEnv }, 'RouteSphere API listening');
});

async function shutdown(signal: string) {
  logger.info({ signal }, 'shutting down API');
  server.close(async () => {
    await Promise.allSettled([closeQueues(), closeDb()]);
    process.exit(0);
  });
  // Force-exit if in-flight requests do not drain in 10 seconds.
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('unhandledRejection', (reason) => {
  logger.error({ reason }, 'unhandled promise rejection');
});
