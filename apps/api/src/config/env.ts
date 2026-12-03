import dotenv from 'dotenv';
import path from 'node:path';

dotenv.config({ path: path.resolve(process.cwd(), '.env'), quiet: true });
dotenv.config({ path: path.resolve(process.cwd(), '../../.env'), quiet: true });

const int = (value: string | undefined, fallback: number) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
};

export const env = {
  nodeEnv: process.env.NODE_ENV ?? 'development',
  isTest: process.env.NODE_ENV === 'test',
  port: int(process.env.PORT ?? process.env.API_PORT, 4000),
  databaseUrl:
    process.env.DATABASE_URL ??
    'postgresql://routesphere:routesphere_dev_password@localhost:55435/routesphere',
  redisUrl: process.env.REDIS_URL ?? 'redis://localhost:6380',
  corsOrigins: (process.env.CORS_ORIGINS ?? 'http://localhost:3000')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean),
  jwtAccessSecret: process.env.JWT_ACCESS_SECRET ?? 'dev-only-access-secret-change-me-32-chars-min',
  jwtRefreshSecret: process.env.JWT_REFRESH_SECRET ?? 'dev-only-refresh-secret-change-me-32-chars',
  accessTokenTtl: process.env.ACCESS_TOKEN_TTL ?? '15m',
  refreshTokenTtlDays: int(process.env.REFRESH_TOKEN_TTL_DAYS, 7),
  logLevel: process.env.LOG_LEVEL ?? (process.env.NODE_ENV === 'test' ? 'silent' : 'info'),
  trackingServiceUrl: process.env.TRACKING_SERVICE_URL ?? 'http://localhost:8001',
  routingServiceUrl: process.env.ROUTING_SERVICE_URL ?? 'http://localhost:8002',
  trackingApiKey: process.env.TRACKING_API_KEY ?? 'dev-tracking-key-change-me',
  routingApiKey: process.env.ROUTING_API_KEY ?? 'dev-routing-key-change-me',
  internalApiKey: process.env.INTERNAL_API_KEY ?? 'dev-internal-key-change-me',
  mapsProviderUrl: process.env.MAPS_PROVIDER_URL ?? '',
  mapsProviderKey: process.env.MAPS_PROVIDER_KEY ?? '',
  notificationProviderUrl: process.env.NOTIFICATION_PROVIDER_URL ?? '',
  notificationProviderKey: process.env.NOTIFICATION_PROVIDER_KEY ?? '',
  notificationWebhookSecret:
    process.env.NOTIFICATION_WEBHOOK_SECRET ?? 'dev-webhook-secret-change-me',
  labelProviderUrl: process.env.LABEL_PROVIDER_URL ?? '',
  labelProviderKey: process.env.LABEL_PROVIDER_KEY ?? '',
  integrationTimeoutMs: int(process.env.INTEGRATION_TIMEOUT_MS, 2500),
  integrationMaxRetries: int(process.env.INTEGRATION_MAX_RETRIES, 2),
};

export type AppEnv = typeof env;
