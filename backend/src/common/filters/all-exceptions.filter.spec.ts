import {
  ForbiddenException,
  HttpStatus,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';
import { AllExceptionsFilter } from './all-exceptions.filter.js';
import { AppException } from '../errors/app.exception.js';
import { ErrorCode } from '../errors/error-codes.js';

function createMockHost(path = '/api/v1/test', url = '/api/v1/test?token=secret123') {
  const json = vi.fn();
  const status = vi.fn().mockReturnValue({ json });
  const response = { status };
  const request = { method: 'GET', path, url };

  const host = {
    switchToHttp: () => ({
      getResponse: () => response,
      getRequest: () => request,
    }),
  } as unknown as Parameters<AllExceptionsFilter['catch']>[1];

  return { host, status, json };
}

describe('AllExceptionsFilter', () => {
  const filter = new AllExceptionsFilter();
  let errorSpy: ReturnType<typeof vi.spyOn>;
  let warnSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    errorSpy = vi.spyOn(Logger.prototype, 'error').mockImplementation(() => undefined);
    warnSpy = vi.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('formats AppException using the standard error envelope', () => {
    const { host, status, json } = createMockHost();
    filter.catch(
      new AppException(
        HttpStatus.CONFLICT,
        ErrorCode.PAYMENT_STILL_PENDING,
        'Payment in progress.',
        { orderId: 'order-1' },
      ),
      host,
    );

    expect(status).toHaveBeenCalledWith(409);
    expect(json).toHaveBeenCalledWith({
      statusCode: 409,
      error: ErrorCode.PAYMENT_STILL_PENDING,
      message: 'Payment in progress.',
      details: { orderId: 'order-1' },
    });
  });

  it('maps standard Nest HttpExceptions including 401, 403, and 404 accurately', () => {
    const notFound = createMockHost();
    filter.catch(new NotFoundException('Cannot GET /api/v1/unknown'), notFound.host);
    expect(notFound.status).toHaveBeenCalledWith(404);
    expect(notFound.json).toHaveBeenCalledWith({
      statusCode: 404,
      error: 'NOT_FOUND',
      message: 'Cannot GET /api/v1/unknown',
    });

    const unauth = createMockHost();
    filter.catch(new UnauthorizedException('Unauthorized'), unauth.host);
    expect(unauth.status).toHaveBeenCalledWith(401);
    expect(unauth.json).toHaveBeenCalledWith({
      statusCode: 401,
      error: ErrorCode.UNAUTHORIZED,
      message: 'Unauthorized',
    });

    const forbidden = createMockHost();
    filter.catch(new ForbiddenException('Forbidden resource'), forbidden.host);
    expect(forbidden.status).toHaveBeenCalledWith(403);
    expect(forbidden.json).toHaveBeenCalledWith({
      statusCode: 403,
      error: ErrorCode.FORBIDDEN,
      message: 'Forbidden resource',
    });
  });

  it('maps ThrottlerException to 429 RATE_LIMITED', () => {
    const { host, status, json } = createMockHost();
    filter.catch(new ThrottlerException(), host);

    expect(status).toHaveBeenCalledWith(429);
    expect(json).toHaveBeenCalledWith({
      statusCode: 429,
      error: ErrorCode.RATE_LIMITED,
      message: 'Too many requests. Please try again later.',
    });
  });

  it('maps PostgreSQL EV409 trigger error to 409 INVALID_TRANSITION', () => {
    const { host, status, json } = createMockHost();
    filter.catch({ driverError: { code: 'EV409' } }, host);

    expect(status).toHaveBeenCalledWith(409);
    expect(json).toHaveBeenCalledWith({
      statusCode: 409,
      error: ErrorCode.INVALID_TRANSITION,
      message: 'The current state does not allow this action.',
    });
  });

  it('maps PostgreSQL unique constraint violations to API error codes', () => {
    const slug = createMockHost();
    filter.catch(
      { driverError: { code: '23505', constraint: 'uq_organizations_slug' } },
      slug.host,
    );
    expect(slug.status).toHaveBeenCalledWith(409);
    expect(slug.json).toHaveBeenCalledWith({
      statusCode: 409,
      error: ErrorCode.SLUG_TAKEN,
      message: 'An organization with this slug already exists.',
    });

    const email = createMockHost();
    filter.catch(
      { driverError: { code: '23505', constraint: 'uq_users_email' } },
      email.host,
    );
    expect(email.status).toHaveBeenCalledWith(409);
    expect(email.json).toHaveBeenCalledWith({
      statusCode: 409,
      error: ErrorCode.EMAIL_TAKEN,
      message: 'An account with this email already exists.',
    });
  });

  it('maps PostgreSQL check and foreign-key constraints cleanly', () => {
    const cap = createMockHost();
    filter.catch(
      { driverError: { code: '23514', constraint: 'ck_ticket_types_within_capacity' } },
      cap.host,
    );
    expect(cap.status).toHaveBeenCalledWith(409);
    expect(cap.json).toHaveBeenCalledWith({
      statusCode: 409,
      error: ErrorCode.CAPACITY_EXCEEDED,
      message: 'Ticket type quantities exceed event capacity.',
    });

    const sold = createMockHost();
    filter.catch(
      { driverError: { code: '23514', constraint: 'ck_ticket_types_sold' } },
      sold.host,
    );
    expect(sold.status).toHaveBeenCalledWith(409);
    expect(sold.json).toHaveBeenCalledWith({
      statusCode: 409,
      error: ErrorCode.QUANTITY_BELOW_SOLD,
      message: 'Ticket type quantity cannot be less than sold tickets.',
    });

    const fk = createMockHost();
    filter.catch({ driverError: { code: '23503', constraint: 'fk_orders_event' } }, fk.host);
    expect(fk.status).toHaveBeenCalledWith(409);
    expect(fk.json).toHaveBeenCalledWith({
      statusCode: 409,
      error: ErrorCode.INVALID_TRANSITION,
      message: 'Resource is referenced by existing records.',
    });
    expect(warnSpy).toHaveBeenCalledTimes(1);
    expect(warnSpy.mock.calls[0]?.[0]).not.toContain('fk_orders_event');
  });

  it('maps ck_order_attendees_complete and 42501 privilege errors to 500 INTERNAL_ERROR', () => {
    const attendees = createMockHost();
    filter.catch(
      { driverError: { code: '23514', constraint: 'ck_order_attendees_complete' } },
      attendees.host,
    );
    expect(attendees.status).toHaveBeenCalledWith(500);
    expect(attendees.json).toHaveBeenCalledWith({
      statusCode: 500,
      error: ErrorCode.INTERNAL_ERROR,
      message: 'An unexpected error occurred.',
    });

    const priv = createMockHost();
    filter.catch({ driverError: { code: '42501' } }, priv.host);
    expect(priv.status).toHaveBeenCalledWith(500);
    expect(priv.json).toHaveBeenCalledWith({
      statusCode: 500,
      error: ErrorCode.INTERNAL_ERROR,
      message: 'An unexpected error occurred.',
    });
  });

  it('maps deadlock and lock/statement timeout SQLSTATEs to 503 SERVICE_BUSY', () => {
    for (const code of ['40P01', '55P03', '57014']) {
      const { host, status, json } = createMockHost();
      filter.catch({ driverError: { code } }, host);
      expect(status).toHaveBeenCalledWith(503);
      expect(json).toHaveBeenCalledWith({
        statusCode: 503,
        error: ErrorCode.SERVICE_BUSY,
        message: 'The service is temporarily busy. Please try again.',
      });
    }
  });

  it('sanitizes unhandled errors and logs request.path without query string', () => {
    const { host, status, json } = createMockHost(
      '/api/v1/test',
      '/api/v1/test?token=supersecret&otp=123456',
    );
    filter.catch(new Error('SELECT * FROM users WHERE password_hash=secret'), host);

    expect(status).toHaveBeenCalledWith(500);
    expect(json).toHaveBeenCalledWith({
      statusCode: 500,
      error: ErrorCode.INTERNAL_ERROR,
      message: 'An unexpected error occurred.',
    });
    expect(errorSpy).toHaveBeenCalledTimes(1);
    const logged = String(errorSpy.mock.calls[0]?.[0] ?? '');
    expect(logged).toContain('/api/v1/test');
    expect(logged).not.toContain('supersecret');
    expect(logged).not.toContain('123456');
    expect(logged).not.toContain('password_hash');
  });
});
