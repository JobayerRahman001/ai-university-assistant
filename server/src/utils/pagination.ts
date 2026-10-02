import type { Request } from 'express';

export interface PageMeta {
  page: number;
  limit: number;
  total: number;
  totalPages: number;
}

export function parsePagination(req: Request, defaultLimit = 20, maxLimit = 100): { page: number; limit: number; offset: number } {
  const page = Math.max(1, Math.floor(Number(req.query.page) || 1));
  const rawLimit = Math.floor(Number(req.query.limit) || defaultLimit);
  const limit = Math.min(Math.max(1, rawLimit), maxLimit);
  return { page, limit, offset: (page - 1) * limit };
}

export function pageMeta(page: number, limit: number, total: number): PageMeta {
  return { page, limit, total, totalPages: Math.max(1, Math.ceil(total / limit)) };
}
