import { NextFunction, Request, Response } from 'express';
import { z, ZodTypeAny } from 'zod';

interface Schemas {
  body?: ZodTypeAny;
  query?: ZodTypeAny;
  params?: ZodTypeAny;
}

/**
 * Validates every untrusted input at the HTTP boundary. Parsed values replace
 * the raw request data so downstream services only see coerced, typed values.
 */
export const validate =
  (schemas: Schemas) => (req: Request, res: Response, next: NextFunction) => {
    try {
      if (schemas.params) req.params = schemas.params.parse(req.params) as any;
      if (schemas.query) res.locals.query = schemas.query.parse(req.query);
      if (schemas.body) req.body = schemas.body.parse(req.body);
      next();
    } catch (error) {
      next(error);
    }
  };

export const idParam = z.object({ id: z.string().uuid('A valid UUID is required') });

export const paginationQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export const dateString = z
  .string()
  .datetime({ offset: true, message: 'Must be an ISO-8601 timestamp' })
  .or(z.string().datetime({ message: 'Must be an ISO-8601 timestamp' }));
