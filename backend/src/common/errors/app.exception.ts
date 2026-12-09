import { HttpException, type HttpStatus } from '@nestjs/common';
import type { ErrorCode } from './error-codes.js';

export interface AppErrorPayload {
  error: ErrorCode;
  message: string;
  details?: Record<string, unknown>;
}

export class AppException extends HttpException {
  readonly errorCode: ErrorCode;
  readonly details?: Record<string, unknown>;

  constructor(
    statusCode: HttpStatus,
    errorCode: ErrorCode,
    message: string,
    details?: Record<string, unknown>,
  ) {
    super(
      details ? { error: errorCode, message, details } : { error: errorCode, message },
      statusCode,
    );
    this.errorCode = errorCode;
    this.details = details;
  }
}
