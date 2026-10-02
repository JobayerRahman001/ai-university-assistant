import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { verifyToken } from '../utils/jwt.js';
import { unauthorized, forbidden } from '../utils/errors.js';
import type { Role } from '../types.js';

export function requireAuth(req: Request, _res: Response, next: NextFunction): void {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    next(unauthorized());
    return;
  }
  try {
    const payload = verifyToken(header.slice('Bearer '.length));
    req.user = { id: payload.sub, role: payload.role, name: payload.name, email: payload.email ?? '' };
    next();
  } catch {
    next(unauthorized('Session expired or invalid. Please sign in again.'));
  }
}

export function requireRole(...roles: Role[]): RequestHandler {
  return (req, _res, next) => {
    if (!req.user) {
      next(unauthorized());
      return;
    }
    if (!roles.includes(req.user.role)) {
      next(forbidden());
      return;
    }
    next();
  };
}
