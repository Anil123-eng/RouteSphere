import { NextFunction, Request, Response } from 'express';
import { ZodError } from 'zod';
import { logger } from './logger';

export class AppError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'AppError';
  }
}

export class NotFoundError extends AppError {
  constructor(resource: string) {
    super(404, 'NOT_FOUND', `${resource} not found`);
  }
}

export class ForbiddenError extends AppError {
  constructor(message = 'You do not have access to this resource') {
    super(403, 'FORBIDDEN', message);
  }
}

export class ConflictError extends AppError {
  constructor(message: string, details?: unknown) {
    super(409, 'CONFLICT', message, details);
  }
}

export class ValidationError extends AppError {
  constructor(message: string, details?: unknown) {
    super(422, 'VALIDATION_ERROR', message, details);
  }
}

export const asyncHandler =
  (fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>) =>
  (req: Request, res: Response, next: NextFunction) => {
    Promise.resolve(fn(req, res, next)).catch(next);
  };

const pgError = (error: any): AppError | null => {
  switch (error?.code) {
    case '23505':
      return new AppError(409, 'DUPLICATE', 'A record with these values already exists', {
        constraint: error.constraint,
      });
    case '23503':
      return new AppError(409, 'REFERENCE_ERROR', 'A referenced record does not exist', {
        constraint: error.constraint,
      });
    case '23514':
    case '22P02':
      return new AppError(422, 'CONSTRAINT_VIOLATION', 'The supplied data violates a business rule');
    case '40001':
    case '40P01':
      return new AppError(
        409,
        'CONCURRENT_UPDATE',
        'The record was changed concurrently. Retry the request.',
      );
    default:
      return null;
  }
};

export const errorHandler = (
  error: unknown,
  req: Request,
  res: Response,
  _next: NextFunction,
): void => {
  const requestId = res.locals.requestId ?? req.headers['x-request-id'];
  let appError: AppError;

  if (error instanceof AppError) {
    appError = error;
  } else if (error instanceof SyntaxError && 'body' in (error as any)) {
    appError = new AppError(400, 'INVALID_JSON', 'Request body is not valid JSON');
  } else if ((error as any)?.type === 'entity.too.large') {
    appError = new AppError(413, 'PAYLOAD_TOO_LARGE', 'Request body is too large');
  } else if (error instanceof ZodError) {
    appError = new AppError(422, 'VALIDATION_ERROR', 'Request validation failed', {
      issues: error.issues.map((issue) => ({
        path: issue.path.join('.'),
        message: issue.message,
        code: issue.code,
      })),
    });
  } else {
    appError =
      pgError(error) ??
      new AppError(500, 'INTERNAL_ERROR', 'An unexpected error occurred. Please try again.');
  }

  if (appError.status >= 500) {
    logger.error(
      { err: error, requestId, method: req.method, path: req.path },
      'unhandled request error',
    );
  } else {
    logger.warn(
      { code: appError.code, requestId, method: req.method, path: req.path },
      appError.message,
    );
  }

  res.status(appError.status).json({
    error: {
      code: appError.code,
      message: appError.message,
      ...(appError.details !== undefined ? { details: appError.details } : {}),
      requestId,
    },
  });
};

export const notFoundHandler = (req: Request, res: Response): void => {
  res.status(404).json({
    error: {
      code: 'ROUTE_NOT_FOUND',
      message: `No route for ${req.method} ${req.path}`,
      requestId: res.locals.requestId,
    },
  });
};
