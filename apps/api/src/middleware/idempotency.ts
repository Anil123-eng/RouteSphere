import crypto from 'node:crypto';
import { NextFunction, Request, Response } from 'express';
import { db } from '../db';
import { AppError, ConflictError } from '../lib/errors';
import { asyncHandler } from '../lib/errors';

const hashRequest = (req: Request) =>
  crypto
    .createHash('sha256')
    .update(JSON.stringify({ method: req.method, path: req.originalUrl, body: req.body }))
    .digest('hex');

/**
 * Idempotency-Key support for unsafe endpoints that must not double-apply.
 * A key is scoped to the authenticated user. Identical replays return the
 * original status/body; a different payload with the same key is rejected.
 */
export const idempotency = asyncHandler(
  async (req: Request, res: Response, next: NextFunction) => {
    const key = req.header('Idempotency-Key');
    if (!key) return next();
    if (key.length < 8 || key.length > 200) {
      throw new AppError(422, 'INVALID_IDEMPOTENCY_KEY', 'Idempotency-Key must be 8-200 characters');
    }
    const user = res.locals.user;
    if (!user) throw new AppError(401, 'UNAUTHENTICATED', 'Authentication required');
    const requestHash = hashRequest(req);

    const existing = await db
      .selectFrom('idempotency_keys')
      .selectAll()
      .where('user_id', '=', user.id)
      .where('idempotency_key', '=', key)
      .executeTakeFirst();

    if (existing) {
      if (existing.request_hash !== requestHash) {
        throw new ConflictError('Idempotency-Key was already used with a different request');
      }
      if (existing.response_status !== null && existing.response_body !== null) {
        res.status(existing.response_status).json(existing.response_body);
        return;
      }
      throw new ConflictError('A request with this Idempotency-Key is still in progress');
    }

    const inserted = await db
      .insertInto('idempotency_keys')
      .values({
        user_id: user.id,
        idempotency_key: key,
        method: req.method,
        path: req.originalUrl,
        request_hash: requestHash,
      })
      .onConflict((oc) => oc.columns(['user_id', 'idempotency_key']).doNothing())
      .returning('id')
      .executeTakeFirst();

    if (!inserted) {
      throw new ConflictError('A request with this Idempotency-Key is still in progress');
    }

    const originalJson = res.json.bind(res);
    let persisted = false;
    res.json = ((body: unknown) => {
      if (!persisted && res.statusCode < 400) {
        persisted = true;
        // Delay the response until the replay record is durable, otherwise a
        // client retry arriving immediately could see "in progress".
        db.updateTable('idempotency_keys')
          .set({ response_status: res.statusCode, response_body: body as any })
          .where('id', '=', inserted.id)
          .execute()
          .catch(() => undefined)
          .finally(() => originalJson(body));
        return res;
      }
      return originalJson(body);
    }) as Response['json'];

    res.on('finish', () => {
      if (res.statusCode >= 400) {
        db.deleteFrom('idempotency_keys')
          .where('id', '=', inserted.id)
          .execute()
          .catch(() => undefined);
      }
    });

    next();
  },
);
