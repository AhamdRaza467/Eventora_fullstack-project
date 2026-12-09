import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';
import type { Request, Response } from 'express';
import { AppException } from '../errors/app.exception.js';
import { ErrorCode } from '../errors/error-codes.js';
import type { ApiErrorEnvelope } from '../interfaces/api-response.interface.js';

interface PostgresDriverError {
  code?: string;
  constraint?: string;
}

function extractDriverError(exception: unknown): PostgresDriverError | null {
  if (typeof exception !== 'object' || exception === null) {
    return null;
  }
  const maybeQueryError = exception as {
    driverError?: unknown;
    code?: unknown;
    constraint?: unknown;
  };
  if (
    typeof maybeQueryError.driverError === 'object' &&
    maybeQueryError.driverError !== null
  ) {
    const driver = maybeQueryError.driverError as {
      code?: unknown;
      constraint?: unknown;
    };
    return {
      code: typeof driver.code === 'string' ? driver.code : undefined,
      constraint:
        typeof driver.constraint === 'string' ? driver.constraint : undefined,
    };
  }
  if (typeof maybeQueryError.code === 'string') {
    return {
      code: maybeQueryError.code,
      constraint:
        typeof maybeQueryError.constraint === 'string'
          ? maybeQueryError.constraint
          : undefined,
    };
  }
  return null;
}

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();
    const request = ctx.getRequest<Request>();

    const body = this.mapException(exception, request);
    response.status(body.statusCode).json(body);
  }

  private mapException(exception: unknown, request: Request): ApiErrorEnvelope {
    const safePath = request.path ?? '/';

    if (exception instanceof AppException) {
      return {
        statusCode: exception.getStatus(),
        error: exception.errorCode,
        message: exception.message,
        ...(exception.details ? { details: exception.details } : {}),
      };
    }

    if (exception instanceof ThrottlerException) {
      return {
        statusCode: HttpStatus.TOO_MANY_REQUESTS,
        error: ErrorCode.RATE_LIMITED,
        message: 'Too many requests. Please try again later.',
      };
    }

    if (exception instanceof HttpException) {
      return this.mapHttpException(exception);
    }

    const pgError = extractDriverError(exception);
    if (pgError?.code) {
      return this.mapPostgresError(pgError, request.method, safePath);
    }

    const summary =
      exception instanceof Error ? exception.name : 'UnknownError';
    this.logger.error(
      `Unhandled error (${summary}) on ${request.method} ${safePath}`,
    );
    return {
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      error: ErrorCode.INTERNAL_ERROR,
      message: 'An unexpected error occurred.',
    };
  }

  private mapHttpException(exception: HttpException): ApiErrorEnvelope {
    const statusCode = exception.getStatus();
    const raw = exception.getResponse();

    if (typeof raw === 'object' && raw !== null) {
      const obj = raw as Record<string, unknown>;
      if (
        typeof obj.error === 'string' &&
        /^[A-Z0-9_]+$/.test(obj.error) &&
        typeof obj.message === 'string'
      ) {
        return {
          statusCode,
          error: obj.error,
          message: obj.message,
          ...(typeof obj.details === 'object' && obj.details !== null
            ? { details: obj.details as Record<string, unknown> }
            : {}),
        };
      }
    }

    let message = exception.message;
    if (typeof raw === 'string') {
      message = raw;
    } else if (typeof raw === 'object' && raw !== null) {
      const rawMsg = (raw as { message?: unknown }).message;
      if (typeof rawMsg === 'string') {
        message = rawMsg;
      } else if (Array.isArray(rawMsg)) {
        const joined = rawMsg.filter((m): m is string => typeof m === 'string').join('; ');
        if (joined) {
          message = joined;
        }
      }
    }

    let error: string = ErrorCode.INTERNAL_ERROR;
    if (statusCode === HttpStatus.BAD_REQUEST) {
      error = ErrorCode.VALIDATION_FAILED;
    } else if (statusCode === HttpStatus.UNAUTHORIZED) {
      error = ErrorCode.UNAUTHORIZED;
    } else if (statusCode === HttpStatus.FORBIDDEN) {
      error = ErrorCode.FORBIDDEN;
    } else if (statusCode === HttpStatus.NOT_FOUND) {
      error = 'NOT_FOUND';
    } else if (statusCode === HttpStatus.CONFLICT) {
      error = ErrorCode.INVALID_TRANSITION;
    } else if (statusCode === HttpStatus.TOO_MANY_REQUESTS) {
      error = ErrorCode.RATE_LIMITED;
    } else if (statusCode === HttpStatus.SERVICE_UNAVAILABLE) {
      error = ErrorCode.SERVICE_BUSY;
    }

    return {
      statusCode,
      error,
      message,
    };
  }

  private mapPostgresError(
    pgError: PostgresDriverError,
    method: string,
    safePath: string,
  ): ApiErrorEnvelope {
    const { code, constraint } = pgError;

    if (code === 'EV409') {
      return {
        statusCode: HttpStatus.CONFLICT,
        error: ErrorCode.INVALID_TRANSITION,
        message: 'The current state does not allow this action.',
      };
    }

    if (code === '23505') {
      const mapped = this.mapUniqueConstraint(constraint);
      return {
        statusCode: HttpStatus.CONFLICT,
        error: mapped.error,
        message: mapped.message,
      };
    }

    if (code === '23514') {
      if (
        constraint === 'ck_ticket_types_within_capacity' ||
        constraint === 'ck_events_capacity_covers_ticket_types'
      ) {
        return {
          statusCode: HttpStatus.CONFLICT,
          error: ErrorCode.CAPACITY_EXCEEDED,
          message: 'Ticket type quantities exceed event capacity.',
        };
      }
      if (constraint === 'ck_ticket_types_sold') {
        return {
          statusCode: HttpStatus.CONFLICT,
          error: ErrorCode.QUANTITY_BELOW_SOLD,
          message: 'Ticket type quantity cannot be less than sold tickets.',
        };
      }
      if (constraint === 'ck_order_attendees_complete') {
        this.logger.error(
          `Service invariant ck_order_attendees_complete violated on ${method} ${safePath}`,
        );
        return {
          statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
          error: ErrorCode.INTERNAL_ERROR,
          message: 'An unexpected error occurred.',
        };
      }
      return {
        statusCode: HttpStatus.CONFLICT,
        error: ErrorCode.INVALID_TRANSITION,
        message: 'The operation violates a state constraint.',
      };
    }

    if (code === '23503') {
      this.logger.warn(
        `Foreign key constraint violated on ${method} ${safePath}`,
      );
      return {
        statusCode: HttpStatus.CONFLICT,
        error: ErrorCode.INVALID_TRANSITION,
        message: 'Resource is referenced by existing records.',
      };
    }

    if (code === '40P01' || code === '55P03' || code === '57014') {
      this.logger.warn(
        `Database contention/timeout (${code}) on ${method} ${safePath}`,
      );
      return {
        statusCode: HttpStatus.SERVICE_UNAVAILABLE,
        error: ErrorCode.SERVICE_BUSY,
        message: 'The service is temporarily busy. Please try again.',
      };
    }

    if (code === '42501') {
      this.logger.error(
        `Database privilege error on ${method} ${safePath}`,
      );
      return {
        statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
        error: ErrorCode.INTERNAL_ERROR,
        message: 'An unexpected error occurred.',
      };
    }

    this.logger.error(
      `Unhandled database error (${code}) on ${method} ${safePath}`,
    );
    return {
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      error: ErrorCode.INTERNAL_ERROR,
      message: 'An unexpected error occurred.',
    };
  }

  private mapUniqueConstraint(constraint?: string): {
    error: ErrorCode;
    message: string;
  } {
    switch (constraint) {
      case 'uq_organizations_slug':
        return {
          error: ErrorCode.SLUG_TAKEN,
          message: 'An organization with this slug already exists.',
        };
      case 'uq_users_email':
        return {
          error: ErrorCode.EMAIL_TAKEN,
          message: 'An account with this email already exists.',
        };
      case 'uq_ticket_types_event_name':
        return {
          error: ErrorCode.DUPLICATE_TICKET_TYPE,
          message: 'A ticket type with this name already exists for the event.',
        };
      case 'uq_scanner_assignments_active':
        return {
          error: ErrorCode.ALREADY_ASSIGNED,
          message:
            'This user already has an active scanner assignment for the event.',
        };
      case 'uq_payments_order':
        return {
          error: ErrorCode.PAYMENT_ALREADY_STARTED,
          message: 'A payment has already been started for this order.',
        };
      default:
        if (constraint?.startsWith('uq_support_open_')) {
          return {
            error: ErrorCode.CONVERSATION_ALREADY_ACTIVE,
            message: 'An unresolved support conversation already exists.',
          };
        }
        return {
          error: ErrorCode.INVALID_TRANSITION,
          message: 'Resource conflicts with existing data.',
        };
    }
  }
}
