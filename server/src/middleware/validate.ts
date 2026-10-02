import type { NextFunction, RequestHandler, Response, Request } from 'express';
import { ZodError, type ZodTypeAny } from 'zod';
import { unprocessable } from '../utils/errors.js';

function formatZodError(err: ZodError): string {
  const first = err.issues[0];
  const path = first.path.join('.');
  return path ? `${path}: ${first.message}` : first.message;
}

export function validateBody(schema: ZodTypeAny): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction) => {
    try {
      req.body = schema.parse(req.body);
      next();
    } catch (err) {
      if (err instanceof ZodError) next(unprocessable(formatZodError(err)));
      else next(err);
    }
  };
}

export function validateQuery(schema: ZodTypeAny): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction) => {
    try {
      Object.assign(req.query, schema.parse(req.query));
      next();
    } catch (err) {
      if (err instanceof ZodError) next(unprocessable(formatZodError(err)));
      else next(err);
    }
  };
}

export function validateParams(schema: ZodTypeAny): RequestHandler {
  return (req: Request, _res: Response, next: NextFunction) => {
    try {
      Object.assign(req.params, schema.parse(req.params));
      next();
    } catch (err) {
      if (err instanceof ZodError) next(unprocessable(formatZodError(err)));
      else next(err);
    }
  };
}
