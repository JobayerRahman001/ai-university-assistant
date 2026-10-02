import type { Request, RequestHandler, Response } from 'express';
import { ZodError } from 'zod';
import { AppError } from '../utils/errors.js';
import { logger } from '../utils/logger.js';
import { config } from '../config.js';

export function notFoundHandler(req: Request, res: Response): void {
  res.status(404).json({ error: { code: 'NOT_FOUND', message: `Route ${req.method} ${req.path} does not exist` } });
}

export function errorHandler(err: unknown, req: Request, res: Response, _next: unknown): void {
  if (err instanceof AppError) {
    res.status(err.status).json({ error: { code: err.code, message: err.message } });
    return;
  }
  if (err instanceof ZodError) {
    res.status(422).json({ error: { code: 'UNPROCESSABLE', message: 'Validation failed' } });
    return;
  }
  logger.error(`Unhandled error on ${req.method} ${req.path}`, err instanceof Error ? err.stack : String(err));
  res.status(500).json({
    error: {
      code: 'INTERNAL_ERROR',
      message: 'Something went wrong on our side. Please try again.',
      ...(config.env === 'development' && err instanceof Error ? { detail: err.message } : {}),
    },
  });
}
