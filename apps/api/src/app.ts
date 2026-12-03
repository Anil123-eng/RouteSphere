import crypto from 'node:crypto';
import cors from 'cors';
import express, { NextFunction, Request, Response } from 'express';
import helmet from 'helmet';
import pinoHttp from 'pino-http';
import client from 'prom-client';
import { sql } from 'kysely';
import fs from 'node:fs';
import path from 'node:path';
import YAML from 'yaml';
import swaggerUi from 'swagger-ui-express';
import { env } from './config/env';
import { db } from './db';
import { logger } from './lib/logger';
import { errorHandler, notFoundHandler } from './lib/errors';
import { authRouter } from './modules/auth/auth.routes';
import { shipmentRouter, publicRouter } from './modules/shipments/shipment.routes';
import { fleetRouter } from './modules/fleet/fleet.routes';
import { warehouseRouter } from './modules/warehouses/warehouse.routes';
import { routeRouter } from './modules/routes/route.routes';
import { trackingRouter } from './modules/tracking/tracking.routes';
import { integrationRouter } from './modules/integrations/integration.routes';
import { notificationRouter } from './modules/notifications/notification.routes';
import { webhookRouter } from './modules/webhooks/webhook.routes';
import { loginLimiter, publicTrackingLimiter } from './middleware/rateLimit';
import { getRedisConnection } from './queue/queues';

client.collectDefaultMetrics({ prefix: 'routesphere_' });
const httpDuration = new client.Histogram({
  name: 'routesphere_http_request_duration_seconds',
  help: 'HTTP request duration in seconds',
  labelNames: ['method', 'route', 'status'],
  buckets: [0.01, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5],
});

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.use((req: Request, res: Response, next: NextFunction) => {
    const requestId = req.header('x-request-id') || crypto.randomUUID();
    res.locals.requestId = requestId;
    res.setHeader('x-request-id', requestId);
    next();
  });

  app.use(
    pinoHttp({
      logger,
      autoLogging: !env.isTest,
      customProps: (_req, res) => ({ requestId: res.locals.requestId }),
      serializers: {
        req: (req) => ({ method: req.method, url: req.url }),
        res: (res) => ({ statusCode: res.statusCode }),
      },
    }),
  );

  app.use(helmet());
  app.use(
    cors({
      origin: (origin, callback) => {
        if (!origin || env.corsOrigins.includes(origin)) return callback(null, true);
        return callback(null, false);
      },
      credentials: false,
      exposedHeaders: ['x-request-id'],
    }),
  );

  app.use(
    express.json({
      limit: '1mb',
      verify: (req, _res, buf) => {
        (req as any).rawBody = Buffer.from(buf);
      },
    }),
  );

  app.use((req: Request, res: Response, next: NextFunction) => {
    const start = process.hrtime.bigint();
    res.on('finish', () => {
      const seconds = Number(process.hrtime.bigint() - start) / 1e9;
      httpDuration
        .labels(req.method, req.route?.path ?? req.path, String(res.statusCode))
        .observe(seconds);
    });
    next();
  });

  app.get('/health/live', (_req, res) => {
    res.json({ status: 'ok', service: 'routesphere-api', uptimeSeconds: Math.round(process.uptime()) });
  });

  app.get('/health/ready', async (_req, res) => {
    const checks: Record<string, string> = { database: 'ok', redis: 'ok' };
    try {
      await sql`select 1`.execute(db);
    } catch {
      checks.database = 'down';
    }
    if (!env.isTest) {
      try {
        await getRedisConnection().ping();
      } catch {
        checks.redis = 'degraded';
      }
    }
    const ready = checks.database === 'ok';
    res.status(ready ? 200 : 503).json({ status: ready ? 'ready' : 'not_ready', checks });
  });

  app.get('/metrics', async (_req, res) => {
    res.setHeader('content-type', client.register.contentType);
    res.end(await client.register.metrics());
  });

  // Webhooks are public but HMAC-verified and idempotent.
  app.use('/webhooks', webhookRouter);

  app.use('/api/v1/auth', loginLimiter, authRouter);
  app.use('/api/v1/public', publicTrackingLimiter, publicRouter);
  app.use('/api/v1/shipments', shipmentRouter);
  app.use('/api/v1/fleet', fleetRouter);
  app.use('/api/v1/warehouses', warehouseRouter);
  app.use('/api/v1/routes', routeRouter);
  app.use('/api/v1/tracking', trackingRouter);
  app.use('/api/v1/integrations', integrationRouter);
  app.use('/api/v1/notifications', notificationRouter);

  const openApiCandidates = [
    path.resolve(process.cwd(), 'docs/openapi.yaml'),
    path.resolve(process.cwd(), '../../docs/openapi.yaml'),
    path.resolve(__dirname, '../../../docs/openapi.yaml'),
  ];
  const openApiPath = openApiCandidates.find((candidate) => fs.existsSync(candidate));
  if (openApiPath) {
    const spec = YAML.parse(fs.readFileSync(openApiPath, 'utf8'));
    app.get('/api/openapi.yaml', (_req, res) => res.type('yaml').send(fs.readFileSync(openApiPath)));
    app.use('/api/docs', swaggerUi.serve, swaggerUi.setup(spec));
  }

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
