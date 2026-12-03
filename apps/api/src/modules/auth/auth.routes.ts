import express, { NextFunction, Request, Response } from 'express';
import { z } from 'zod';
import { db } from '../../db';
import { AppError, asyncHandler } from '../../lib/errors';
import { created, noContent, ok } from '../../lib/http';
import { validate } from '../../lib/validate';
import { login, logout, refresh, toPublicUser } from './auth.service';
import { verifyAccessToken } from './tokens';

const loginSchema = z.object({
  email: z.string().email().max(320),
  password: z.string().min(8).max(128),
});

const refreshSchema = z.object({ refreshToken: z.string().min(20).max(500) });

export const authenticate = asyncHandler(
  async (req: Request, res: Response, next: NextFunction) => {
    const header = req.headers.authorization;
    if (!header?.startsWith('Bearer ')) {
      throw new AppError(401, 'UNAUTHENTICATED', 'A valid Bearer token is required');
    }
    let claims;
    try {
      claims = verifyAccessToken(header.slice(7));
    } catch {
      throw new AppError(401, 'INVALID_TOKEN', 'Access token is invalid or expired');
    }

    const user = await db
      .selectFrom('users')
      .selectAll()
      .where('id', '=', claims.sub)
      .executeTakeFirst();

    if (!user || !user.is_active) {
      throw new AppError(401, 'ACCOUNT_DISABLED', 'Account is not available');
    }

    res.locals.user = user;
    next();
  },
);

export const requireRoles =
  (...roles: string[]) =>
  (_req: Request, res: Response, next: NextFunction) => {
    const user = res.locals.user;
    if (!user) return next(new AppError(401, 'UNAUTHENTICATED', 'Authentication required'));
    if (!roles.includes(user.role)) {
      return next(new AppError(403, 'FORBIDDEN', 'Your role cannot perform this action'));
    }
    next();
  };

export const authRouter = express.Router();

authRouter.post(
  '/login',
  validate({ body: loginSchema }),
  asyncHandler(async (req: Request, res: Response) => {
    const result = await login(req.body.email, req.body.password, {
      userAgent: req.headers['user-agent'],
      ip: req.ip,
    });
    ok(res, result);
  }),
);

authRouter.post(
  '/refresh',
  validate({ body: refreshSchema }),
  asyncHandler(async (req: Request, res: Response) => {
    const result = await refresh(req.body.refreshToken);
    ok(res, result);
  }),
);

authRouter.post(
  '/logout',
  validate({ body: refreshSchema }),
  asyncHandler(async (req: Request, res: Response) => {
    await logout(req.body.refreshToken);
    noContent(res);
  }),
);

authRouter.get(
  '/me',
  authenticate,
  asyncHandler(async (_req: Request, res: Response) => {
    ok(res, toPublicUser(res.locals.user));
  }),
);

authRouter.get(
  '/users',
  authenticate,
  requireRoles('dispatcher', 'fleet_admin', 'warehouse_operator'),
  validate({
    query: z.object({
      role: z
        .enum(['dispatcher', 'driver', 'warehouse_operator', 'customer', 'fleet_admin'])
        .optional(),
      q: z.string().max(100).optional(),
    }),
  }),
  asyncHandler(async (_req: Request, res: Response) => {
    const { role, q } = res.locals.query as { role?: string; q?: string };
    let query = db
      .selectFrom('users')
      .select(['id', 'email', 'full_name', 'role', 'phone', 'is_active'])
      .where('is_active', '=', true);
    if (role) query = query.where('role', '=', role as never);
    if (q) query = query.where('full_name', 'ilike', `%${q}%`);
    const rows = await query.orderBy('full_name').limit(100).execute();
    ok(res, rows);
  }),
);

authRouter.post(
  '/signup',
  validate({
    body: z.object({
      email: z.string().email(),
      password: z.string().min(8).max(128),
      fullName: z.string().min(2).max(120),
      role: z.enum(['customer', 'driver']).default('customer'),
      phone: z.string().max(30).optional(),
    }),
  }),
  asyncHandler(async (req: Request, res: Response) => {
    const { hashPassword } = await import('./auth.service');
    const existing = await db
      .selectFrom('users')
      .select('id')
      .where('email', '=', req.body.email.toLowerCase())
      .executeTakeFirst();
    if (existing) {
      throw new AppError(409, 'EMAIL_IN_USE', 'An account with this email already exists');
    }
    const inserted = await db
      .insertInto('users')
      .values({
        email: req.body.email.toLowerCase(),
        password_hash: await hashPassword(req.body.password),
        full_name: req.body.fullName,
        role: req.body.role,
        phone: req.body.phone ?? null,
      })
      .returningAll()
      .executeTakeFirstOrThrow();
    created(res, toPublicUser(inserted));
  }),
);

authRouter.post(
  '/register',
  authenticate,
  requireRoles('fleet_admin'),
  validate({
    body: z.object({
      email: z.string().email(),
      password: z.string().min(8).max(128),
      fullName: z.string().min(2).max(120),
      role: z.enum(['dispatcher', 'driver', 'warehouse_operator', 'customer', 'fleet_admin']),
      phone: z.string().max(30).optional(),
    }),
  }),
  asyncHandler(async (req: Request, res: Response) => {
    const { hashPassword } = await import('./auth.service');
    const inserted = await db
      .insertInto('users')
      .values({
        email: req.body.email.toLowerCase(),
        password_hash: await hashPassword(req.body.password),
        full_name: req.body.fullName,
        role: req.body.role,
        phone: req.body.phone ?? null,
      })
      .returningAll()
      .executeTakeFirstOrThrow();
    created(res, toPublicUser(inserted));
  }),
);
