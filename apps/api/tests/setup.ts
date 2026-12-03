process.env.NODE_ENV = 'test';
process.env.DATABASE_URL =
  process.env.TEST_DATABASE_URL ??
  'postgresql://routesphere:routesphere_dev_password@localhost:55435/routesphere_test';
process.env.JWT_ACCESS_SECRET = 'test-access-secret-at-least-32-characters-long';
process.env.JWT_REFRESH_SECRET = 'test-refresh-secret-at-least-32-characters-long';
process.env.TRACKING_API_KEY = 'test-tracking-key';
process.env.ROUTING_API_KEY = 'test-routing-key';
process.env.LOG_LEVEL = 'silent';
process.env.NOTIFICATION_WEBHOOK_SECRET = 'test-webhook-secret';

jest.setTimeout(30_000);

afterAll(async () => {
  const { closeDb } = await import('../src/db');
  const { closeQueues } = await import('../src/queue/queues');
  await closeQueues();
  await closeDb();
});
