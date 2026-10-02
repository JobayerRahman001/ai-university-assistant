export class AppError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export const badRequest = (msg = 'Invalid request', code = 'BAD_REQUEST') => new AppError(400, code, msg);
export const unauthorized = (msg = 'Authentication required', code = 'UNAUTHORIZED') => new AppError(401, code, msg);
export const forbidden = (msg = 'You do not have permission to perform this action', code = 'FORBIDDEN') =>
  new AppError(403, code, msg);
export const notFound = (msg = 'Resource not found', code = 'NOT_FOUND') => new AppError(404, code, msg);
export const conflict = (msg: string, code = 'CONFLICT') => new AppError(409, code, msg);
export const unprocessable = (msg: string, code = 'UNPROCESSABLE') => new AppError(422, code, msg);
export const serviceUnavailable = (msg: string, code = 'SERVICE_UNAVAILABLE') => new AppError(503, code, msg);
